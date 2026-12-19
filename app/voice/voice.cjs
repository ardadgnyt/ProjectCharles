// Local Whisper uses the standalone CPU build for every clip. Windows handles text-to-speech.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

const MAX_WAVE = 1920044;
const TR_CLI_PROMPT = 'Spotify ac. YouTube ac. Chrome ac. Discord ac. WhatsApp ac. Charles.';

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
      // Wake checks are recurring background work. Never change the priority of Charles itself.
      if (exe === whisperCli(this.root)) backgroundPriority(child);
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

  async inferViaCli(wavBuffer, { language, prompt }) {
    const t0 = Date.now();
    fs.mkdirSync(this.dir, { recursive: true });
    const prefix = path.join(this.dir, randomUUID());
    const file = prefix + '.wav';
    fs.writeFileSync(file, wavBuffer);
    // A continuous wake listener should leave headroom for the foreground application.
    const threads = this.wakeOnly ? '1' : '2';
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
    if (prompt) args.push('--prompt', prompt);
    try {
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
  async transcribe(value, { max = MAX_WAVE, empty = false, language = null, prompt = null } = {}) {
    if (!this.available()) throw Error('Yerel ses modeli bulunamadı. Ses kurulumunu çalıştır.');
    if (this.job) throw Error('Ses işlemi zaten çalışıyor.');
    const started = Date.now();
    const b = validateWave(value, max);

    const rawLang = language || (this.getLanguage ? this.getLanguage() : this.language) || 'auto';
    const lang = ['tr', 'en', 'de', 'fr', 'es', 'zh', 'auto'].includes(rawLang) ? rawLang : 'tr';
    const hint = prompt === null ? (lang === 'tr' && !this.wakeOnly ? TR_CLI_PROMPT : '') : String(prompt);
    const rawText = await this.inferViaCli(b, { language: lang, prompt: hint });
    this.lastMetrics.totalMs = Date.now() - started;
    const text = String(rawText || '')
      .trim()
      .replace(/\[.*?\]/g, '')
      .trim()
      .replace(/^(Spotify|YouTube|Chrome|Discord|WhatsApp) ac([.!?]?)$/i, lang === 'tr' ? '$1 aç$2' : '$&');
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

module.exports = { Voice, validateWave, speechText, whisperCli };
