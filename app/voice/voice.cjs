// Local Whisper uses the standalone CPU build for every clip. Windows handles text-to-speech.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

const MAX_WAVE = 1920044;
const TR_CLI_PROMPT = 'Spotify ac. YouTube ac. Chrome ac. Discord ac. WhatsApp ac. Charles.';
// Names help the multilingual model spell foreign brands. Avoid priming it
// with a complete executable instruction or a positive confirmation.
const ASSISTANT_HINT = 'Spotify, YouTube, Discord, Chrome, WhatsApp, Steam, Charles.';

// Active-frame acoustic check for unvoiced breath/hiss clips so trailing silence never skews RMS/ZCR.
function isLikelyBreathNoise(wavBuffer) {
  const sampleCount = (wavBuffer.length - 44) / 2;
  if (sampleCount <= 0) return true;
  const seconds = sampleCount / 16000;
  if (seconds > 3.5) return false;
  const frameLen = 1024; // 64 ms at 16 kHz
  let activeFrames = 0;
  let voicedFrames = 0;
  let maxActiveRms = 0;
  let activeZcrSum = 0;
  for (let start = 0; start + 256 <= sampleCount; start += frameLen) {
    const len = Math.min(frameLen, sampleCount - start);
    let sumSq = 0;
    let crossings = 0;
    let prev = wavBuffer.readInt16LE(44 + start * 2) / 32768;
    sumSq += prev * prev;
    for (let j = 1; j < len; j++) {
      const cur = wavBuffer.readInt16LE(44 + (start + j) * 2) / 32768;
      sumSq += cur * cur;
      if ((cur >= 0 && prev < 0) || (cur < 0 && prev >= 0)) crossings++;
      prev = cur;
    }
    const rms = Math.sqrt(sumSq / len);
    const zcr = crossings / Math.max(1, len - 1);
    if (rms >= 0.012) {
      activeFrames++;
      if (rms > maxActiveRms) maxActiveRms = rms;
      activeZcrSum += zcr;
      if (zcr <= 0.28) voicedFrames++;
    }
  }
  if (activeFrames === 0) return true;
  if (voicedFrames >= 1) return false;
  const meanActiveZcr = activeZcrSum / activeFrames;
  // Every active frame is high-ZCR unvoiced noise/breath with modest amplitude.
  return meanActiveZcr > 0.34 && maxActiveRms < 0.055;
}

function validateWave(value, max = MAX_WAVE) {
  if (!(value instanceof Uint8Array)) throw Error('Geçersiz ses kaydı.');
  const b = Buffer.from(value);
  if (
    b.length < 6444 ||
    b.length > max ||
    b.toString('ascii', 0, 4) !== 'RIFF' ||
    b.toString('ascii', 8, 12) !== 'WAVE' ||
    b.toString('ascii', 12, 16) !== 'fmt ' ||
    b.readUInt32LE(16) !== 16 ||
    b.readUInt16LE(20) !== 1 ||
    b.readUInt16LE(22) !== 1 ||
    b.readUInt32LE(24) !== 16000 ||
    b.readUInt32LE(28) !== 32000 ||
    b.readUInt16LE(32) !== 2 ||
    b.readUInt16LE(34) !== 16 ||
    b.toString('ascii', 36, 40) !== 'data' ||
    b.readUInt32LE(40) !== b.length - 44 ||
    b.readUInt32LE(4) !== b.length - 8 ||
    b.length % 2
  )
    throw Error('Ses kaydı 16 kHz mono PCM olmalı ve en fazla 60 saniye sürmeli.');
  let sum = 0;
  for (let i = 44; i < b.length; i += 2) sum += (b.readInt16LE(i) / 32768) ** 2;
  if (Math.sqrt(sum / ((b.length - 44) / 2)) < 0.002)
    throw Error('Ses duyulamadı. Mikrofonunu kontrol edip yeniden dene.');
  return b;
}

function speechText(text) {
  if (typeof text !== 'string') throw Error('Geçersiz metin.');
  return text
    .replace(/```[\s\S]*?```/g, ' Kod bölümü ekranda. ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' bağlantı ')
    .replace(/[*_`#>|~]/g, '')
    .slice(0, 6000)
    .trim();
}

// In-place updates can leave the older runtime in tools/whisper. Never fall back
// to it, even if the dedicated CPU package is missing or damaged.
function whisperCli(root) {
  return path.join(root, 'app', 'voice', 'whisper-cpu', 'whisper-cli.exe');
}

function backgroundPriority(child) {
  if (child.pid) {
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  }
}

class Voice {
  constructor(root, userData, wakeOnly = false, options = {}) {
    this.root = root;
    this.dir = path.join(userData, 'voice-temp');
    this.job = null;
    this.wakeOnly = Boolean(wakeOnly);
    this.model = wakeOnly ? 'models/ggml-tiny.bin' : 'models/ggml-small.bin';
    this.language = wakeOnly ? 'en' : 'auto';
    this.getLanguage = typeof options.language === 'function' ? options.language : null;
    this.lastMetrics = {
      backend: 'cpu',
      device: 'CPU',
      mode: 'cli',
      warm: false,
      loadMs: 0,
      inferMs: 0,
      totalMs: 0,
      model: this.model,
    };
  }

  available() {
    return fs.existsSync(whisperCli(this.root)) && fs.existsSync(path.join(this.root, this.model));
  }

  diagnostics() {
    return { ...this.lastMetrics };
  }

  run(exe, args, options = {}) {
    if (this.job) throw Error('Önce mevcut ses işlemini durdur.');
    return new Promise((resolve, reject) => {
      const child = spawn(exe, args, {
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'pipe'],
        ...options,
      });
      // Only recurring background wake checks run below normal priority; active voice commands stay responsive.
      if (this.wakeOnly && exe === whisperCli(this.root)) backgroundPriority(child);
      const job = { child, cancelled: false };
      this.job = job;
      let stderr = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, 300000);
      child.stderr.on('data', (b) => {
        stderr = (stderr + b).slice(-16384);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(options.input || '');
      const finish = (error) => {
        clearTimeout(timer);
        if (this.job === job) this.job = null;
        if (job.cancelled) reject(Error('Ses işlemi iptal edildi.'));
        else if (timedOut) reject(Error('Ses işlemi zaman aşımına uğradı.'));
        else if (error) reject(error);
        else resolve(stderr);
      };
      child.once('error', finish);
      child.once('close', (code) =>
        finish(code !== 0 ? Error('Ses işlemi tamamlanamadı. ' + stderr.slice(-500)) : null),
      );
    });
  }

  async inferViaCli(wavBuffer, { language, prompt, assistant = false }) {
    const t0 = Date.now();
    fs.mkdirSync(this.dir, { recursive: true });
    const prefix = path.join(this.dir, randomUUID());
    const file = prefix + '.wav';

    // A continuous wake listener should leave headroom for the foreground application.
    const threads = this.wakeOnly ? '1' : assistant
      ? String(Math.min(6, Math.max(2, os.availableParallelism() - 1))) : '2';
    const args = [
      '-m',
      path.join(this.root, this.model),
      '-f',
      file,
      '-l',
      language,
      '-otxt',
      '-of',
      prefix,
      '-nt',
      '-ng',
      '-t',
      threads,
    ];
    if (assistant) {
      // Whisper normally encodes 30 seconds even for a one-second command.
      // Use Silero VAD + dynamic audio context + non-speech suppression for fast, breath-resistant CPU decoding.
      const seconds = (wavBuffer.length - 44) / 32000;
      const context = Math.min(1500, Math.max(384, Math.ceil((seconds + 1.5) * 50)));
      const vad = path.join(this.root, 'app/voice/ggml-silero-v6.2.0.bin');
      if (!fs.existsSync(vad)) throw Error('Konuşma algılama modeli bulunamadı. Ses kurulumunu çalıştır.');
      args.push(
        '--vad', '-vm', vad, '-vt', '0.50', '-vspd', '120', '-vsd', '350', '-vp', '250',
        '-ac', String(context), '-bs', '2', '-bo', '1', '-nf', '-sns', '-nth', '0.65',
      );
    }
    if (prompt) args.push('--prompt', prompt);
    try {
      fs.writeFileSync(file, wavBuffer);
      const stderr = await this.run(whisperCli(this.root), args);
      const text = fs.readFileSync(prefix + '.txt', 'utf8');
      const loadM = /load time\s*=\s*([\d.]+)\s*ms/i.exec(stderr || '');
      const totalM = /total time\s*=\s*([\d.]+)\s*ms/i.exec(stderr || '');
      const totalMs = Date.now() - t0;
      this.lastMetrics = {
        backend: 'cpu',
        device: 'CPU',
        mode: 'cli',
        warm: false,
        loadMs: loadM ? Math.round(Number(loadM[1])) : 0,
        inferMs: Math.max(0, Math.round(Number(totalM?.[1] ?? totalMs) - Number(loadM?.[1] || 0))),
        totalMs,
        model: this.model,
      };
      return text;
    } finally {
      for (const f of [file, prefix + '.txt'])
        try {
          fs.unlinkSync(f);
        } catch {}
    }
  }

  // `empty: true` (the wake check) returns '' for a clip without words instead of throwing
  async transcribe(value, { max = MAX_WAVE, empty = false, language = null, prompt = null, assistant = false } = {}) {
    if (!this.available()) throw Error('Yerel ses modeli bulunamadı. Ses kurulumunu çalıştır.');
    if (this.job) throw Error('Ses işlemi zaten çalışıyor.');
    const started = Date.now();
    const b = validateWave(value, max);
    if (assistant && isLikelyBreathNoise(b)) {
      this.lastMetrics = { ...this.lastMetrics, loadMs: 0, inferMs: 0, totalMs: Date.now() - started };
      return '';
    }

    const rawLang = language || (this.getLanguage ? this.getLanguage() : this.language) || 'auto';
    const lang = ['tr', 'en', 'de', 'fr', 'es', 'zh', 'auto'].includes(rawLang) ? rawLang : 'tr';
    const hint = prompt === null ? (assistant ? ASSISTANT_HINT : lang === 'tr' && !this.wakeOnly ? TR_CLI_PROMPT : '') : String(prompt);
    const rawText = await this.inferViaCli(b, { language: lang, prompt: hint, assistant });
    this.lastMetrics.totalMs = Date.now() - started;
    const text = String(rawText || '')
      .trim()
      .replace(/\[.*?\]/g, '')
      .replace(/\((?:nefes(?: sesi| alıp verme)?|gürültü|alkış|sessizlik|müzik(?: sesi)?|araba sesi|öksürük|iç çekme|breathing|sigh|cough|music|noise|silence|applause|inaudible|laughter)\)/giu, '')
      .trim()
      .replace(/^(Spotify|YouTube|Chrome|Discord|WhatsApp|Steam) ac([.!?]?)$/i, lang === 'tr' ? '$1 aç$2' : '$&');
    if (assistant) {
      // Blank captions, common noise annotations and prompt echoes should
      // never become a chat message or trigger an action.
      const normalizedHint = ASSISTANT_HINT.toLowerCase().replace(/[^a-z0-9]/g, '');
      const normalizedOut = text.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (text === ASSISTANT_HINT ||
          (normalizedOut.length >= 12 && normalizedHint.includes(normalizedOut) && text.includes(',')) ||
          !/[\p{L}\p{N}]/u.test(text) ||
          /^[(（]?(?:nefes(?: sesi| alıp verme)?|gürültü|alkış|sessizlik|müzik(?: sesi)?|araba sesi|öksürük|iç çekme|breathing|sigh|cough|music|noise|silence|applause|inaudible)[)）.!? ]*$/iu.test(text) ||
          /^(?:altyaz[ıi]\s*[:.]?\s*m\.?\s*k\.?|izlediğiniz için teşekkürler|abone olmayı unutmayın|thanks? for watching|thank you for watching|please subscribe|amara\.org|you|bye)[.!… ]*$/iu.test(text))
        return '';
      // Whisper can repeat a short sentence until its token budget runs out.
      const repeated = /^(.{2,100}?[.!?])(?:\s*\1){2,}/iu.exec(text);
      if (repeated && text.length > 80) return '';
    }
    if (!text && !empty) throw Error('Konuşma anlaşılamadı. Yeniden deneyebilirsin.');
    return text;
  }

  async speak(value, language = 'tr') {
    const text = speechText(value);
    if (!text) return;
    const script = fs.readFileSync(path.join(__dirname, 'voice.ps1'), 'utf8');
    await this.run(
      path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32/WindowsPowerShell/v1.0/powershell.exe',
      ),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { input: JSON.stringify({ text, language }) },
    );
  }

  stop() {
    if (this.job) {
      this.job.cancelled = true;
      try {
        this.job.child.kill();
      } catch {}
    }
  }
}

module.exports = { Voice, validateWave, speechText, whisperCli, isLikelyBreathNoise };
