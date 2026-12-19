// Local Whisper speech-to-text (GPU-first warm server with automatic CPU fallback) and Windows TTS.
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

const MAX_WAVE = 1920044;
const SERVER_IDLE_MS = 45 * 1000;
const SERVER_READY_MS = 15000;
const TR_NATURAL_PROMPT = 'Spotify aç. YouTube aç. Chrome aç. Discord aç. WhatsApp aç. Charles dinliyor.';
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

function defaultPrompt(language, wakeOnly = false, forCli = false) {
  if (wakeOnly) return '';
  if (String(language || '').toLowerCase() === 'tr') return forCli ? TR_CLI_PROMPT : TR_NATURAL_PROMPT;
  return '';
}

// With the Vulkan build even -ng probes the display adapters. Prefer the
// dedicated CPU executable for Low usage mode and for GPU fallback.
function whisperCli(root, cpuOnly) {
  const cpu = path.join(root, 'app/voice/whisper-cpu/whisper-cli.exe');
  return cpuOnly && fs.existsSync(cpu) ? cpu : path.join(root, 'tools/whisper/whisper-cli.exe');
}

function backgroundPriority(child) {
  if (child.pid) {
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  }
}
function hasGpuBackend(root) {
  if (process.env.CHARLES_WHISPER_CPU === '1') return false;
  const dir = path.join(root, 'tools/whisper');
  return fs.existsSync(path.join(dir, 'ggml-vulkan.dll')) || fs.existsSync(path.join(dir, 'ggml-cuda.dll'));
}

function parseBackendLog(text) {
  if (!/using (?:Vulkan|CUDA)\d* backend/i.test(text)) return { backend: 'cpu', device: 'CPU' };
  const vk = /ggml_vulkan:\s*0\s*=\s*([^\r\n|]+)/i.exec(text);
  if (vk) return { backend: 'vulkan', device: vk[1].trim() };
  const cu = /ggml_cuda_init:[^\r\n]*Device 0:\s*([^\r\n,]+)/i.exec(text);
  if (cu) return { backend: 'cuda', device: cu[1].trim() };
  return { backend: 'cpu', device: 'CPU' };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
    s.on('error', reject);
  });
}

// Shared warm whisper-server.exe pool per (root, model, gpu) so chat dictation
// and push-to-talk share one loaded model in VRAM/RAM without duplication.
const serverPool = new Map();
const gpuBrokenRoots = new Set();

function stopServerEntry(entry) {
  if (!entry) return;
  clearTimeout(entry.idleTimer);
  entry.idleTimer = null;
  if (serverPool.get(entry.key) === entry) serverPool.delete(entry.key);
  try {
    entry.child?.kill();
  } catch {}
}

let serverGeneration = 0;
function shutdownServers() {
  serverGeneration++;
  for (const entry of [...serverPool.values()]) stopServerEntry(entry);
}

async function getWarmServer(root, modelRel, useGpu, lowMemory = false, active = () => true) {
  const exe = path.join(root, 'tools/whisper/whisper-server.exe');
  const modelPath = path.join(root, modelRel);
  if (!fs.existsSync(exe) || !fs.existsSync(modelPath)) return null;
  const key = `${root}|${modelRel}|${useGpu ? 'gpu' : 'cpu'}`;
  const wake = modelRel === 'models/ggml-tiny.bin';
  const existing = serverPool.get(key);
  if (existing && existing.child && existing.child.exitCode === null) {
    existing.idleTimer?.refresh();
    await existing.ready;
    return existing;
  }

  if (existing) stopServerEntry(existing);
  const generation = serverGeneration;
  const port = await freePort();
  if (generation !== serverGeneration || !active()) return null;
  if (serverPool.has(key)) return getWarmServer(root, modelRel, useGpu, lowMemory, active);
  const threads = wake ? '2' : String(Math.max(2, Math.min(8, os.cpus().length - 1)));
  const args = ['-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '-t', threads];
  if (!useGpu) args.push('-ng');

  const t0 = Date.now();
  const child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  if (wake) backgroundPriority(child);
  const entry = {
    key,
    child,
    port,
    url: `http://127.0.0.1:${port}`,
    useGpu,
    backend: useGpu ? 'gpu' : 'cpu',
    device: useGpu ? 'GPU' : 'CPU',
    loadMs: 0,
    logs: '',
    idleTimer: null,
    ready: null,
  };
  child.once('error', (e) => { entry.failure = e; });
  child.stdout.on('data', (d) => (entry.logs = (entry.logs + d).slice(-4000)));
  child.stderr.on('data', (d) => (entry.logs = (entry.logs + d).slice(-4000)));
  child.once('exit', () => {
    if (serverPool.get(key) === entry) stopServerEntry(entry);
  });

  entry.ready = (async () => {
    const deadline = Date.now() + SERVER_READY_MS;
    while (Date.now() < deadline) {
      if (entry.failure) throw entry.failure;
      if (child.exitCode !== null || child.killed)
        throw Error('whisper-server exited early: ' + entry.logs.slice(-400));
      try {
        const res = await fetch(entry.url + '/', { signal: AbortSignal.timeout(1500) });
        await res.body?.cancel();
        if (res.status < 500) {
          entry.loadMs = Date.now() - t0;
          const info = parseBackendLog(entry.logs);
          entry.backend = useGpu ? info.backend : 'cpu';
          entry.device = useGpu ? info.device : 'CPU';
          return entry;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 60));
    }
    stopServerEntry(entry);
    throw Error('whisper-server startup timeout');
  })();

  serverPool.set(key, entry);
  // The wake model lives only while listening. Reloading Vulkan at the next
  // sound after each quiet interval causes repeated display-driver stalls.
  if (!wake || lowMemory) {
    entry.idleTimer = setTimeout(() => stopServerEntry(entry), lowMemory ? 10000 : SERVER_IDLE_MS);
    entry.idleTimer.unref?.();
  }
  try {
    await entry.ready;
    return entry;
  } catch (e) {
    stopServerEntry(entry);
    throw e;
  }
}

/** v1.2.0: applies whisper-tools/ shipped in an in-place update ZIP into tools/whisper/. */
function migrateWhisperTools(root) {
  const staged = path.join(root, 'whisper-tools');
  if (!fs.existsSync(staged)) return false;
  const dest = path.join(root, 'tools', 'whisper');
  try {
    shutdownServers();
    fs.mkdirSync(dest, { recursive: true });
    // Remove stale old CPU-only ISA DLLs that may mismatch the updated ggml.dll ABI
    for (const old of fs.readdirSync(dest)) {
      if (/^ggml-cpu-[a-z0-9]+\.dll$/i.test(old)) {
        try { fs.unlinkSync(path.join(dest, old)); } catch {}
      }
    }
    for (const name of fs.readdirSync(staged)) {
      const from = path.join(staged, name);
      if (fs.statSync(from).isFile()) fs.copyFileSync(from, path.join(dest, name));
    }
    fs.rmSync(staged, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

class Voice {
  constructor(root, userData, wakeOnly = false, options = {}) {
    this.root = root;
    this.dir = path.join(userData, 'voice-temp');
    this.job = null;
    this.stopVersion = 0;
    this.wakeOnly = Boolean(wakeOnly);
    this.model = wakeOnly ? 'models/ggml-tiny.bin' : 'models/ggml-small.bin';
    this.language = wakeOnly ? 'en' : 'auto';
    this.getLanguage = typeof options.language === 'function' ? options.language : null;
    this.cpuOnly = typeof options.cpuOnly === 'function' ? options.cpuOnly : () => false;
    this.lowMemory = typeof options.lowMemory === 'function' ? options.lowMemory : () => false;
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
    return (
      (fs.existsSync(whisperCli(this.root, true)) ||
        (!this.wakeOnly && fs.existsSync(path.join(this.root, 'tools/whisper/whisper-server.exe')))) &&
      fs.existsSync(path.join(this.root, this.model))
    );
  }

  prewarm() {
    if (this.wakeOnly || this.cpuOnly() || this.lowMemory() || !hasGpuBackend(this.root) || gpuBrokenRoots.has(this.root)) return;
    // Overlap loading with recording without blocking the microphone.
    return getWarmServer(this.root, this.model, true).catch(() => null);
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
      if (this.wakeOnly || this.cpuOnly()) backgroundPriority(child);
      const job = { child, cancelled: false, abort: () => child.kill() };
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

  async inferViaServer(wavBuffer, { language, prompt, useGpu }) {
    const t0 = Date.now();
    const version = this.stopVersion;
    const wasWarm = !!serverPool.get(`${this.root}|${this.model}|${useGpu ? 'gpu' : 'cpu'}`)?.loadMs;
    // Reserve this Voice while startup is pending, including cold starts.
    const startup = { cancelled: false };
    this.job = startup;
    let entry;
    try {
      entry = await getWarmServer(this.root, this.model, useGpu, this.lowMemory(),
        () => version === this.stopVersion && !this.cpuOnly());
    } finally {
      if (this.job === startup) this.job = null;
    }
    if (version !== this.stopVersion) throw Error('Ses işlemi iptal edildi.');
    if (!entry) return null;
    if (useGpu && entry.backend === 'cpu') {
      stopServerEntry(entry);
      throw Error('GPU arka ucu etkinleşmedi.');
    }

    const ac = new AbortController();
    const job = { cancelled: false, abort: () => ac.abort() };
    this.job = job;
    const timer = setTimeout(() => ac.abort(), 120000);
    try {
      const fd = new FormData();
      fd.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'clip.wav');
      fd.append('language', language);
      fd.append('response_format', 'json');
      fd.append('temperature', '0.0');
      if (prompt) fd.append('prompt', prompt);
      const tInfer = Date.now();
      const res = await fetch(entry.url + '/inference', { method: 'POST', body: fd, signal: ac.signal });
      if (!res.ok) throw Error(`whisper-server HTTP ${res.status}`);
      const payload = await res.json();
      if (typeof payload.text !== 'string') throw Error('Whisper yanıtı geçersiz.');
      const inferMs = Date.now() - tInfer;
      this.lastMetrics = {
        backend: entry.backend,
        device: entry.device,
        mode: 'server',
        warm: wasWarm,
        loadMs: wasWarm ? 0 : entry.loadMs,
        inferMs,
        totalMs: Date.now() - t0,
        model: this.model,
      };
      return String(payload?.text || '');
    } catch (e) {
      if (job.cancelled) throw Error('Ses işlemi iptal edildi.');
      throw e;
    } finally {
      clearTimeout(timer);
      if (this.job === job) this.job = null;
    }
  }

  async inferViaCli(wavBuffer, { language, prompt, useGpu }) {
    const t0 = Date.now();
    fs.mkdirSync(this.dir, { recursive: true });
    const prefix = path.join(this.dir, randomUUID());
    const file = prefix + '.wav';
    fs.writeFileSync(file, wavBuffer);
    const light = this.cpuOnly();
    const threads = this.wakeOnly
      ? (light || os.availableParallelism() <= 4 ? '1' : '2')
      : String(light ? 2 : Math.max(2, Math.min(8, os.availableParallelism() - 1)));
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
      '-t',
      threads,
    ];
    if (!useGpu) args.push('-ng');
    if (prompt) args.push('--prompt', prompt);
    try {
      const stderr = await this.run(whisperCli(this.root, !useGpu), args);
      const text = fs.readFileSync(prefix + '.txt', 'utf8');
      const loadM = /load time\s*=\s*([\d.]+)\s*ms/i.exec(stderr || '');
      const totalM = /total time\s*=\s*([\d.]+)\s*ms/i.exec(stderr || '');
      const info = useGpu ? parseBackendLog(stderr || '') : { backend: 'cpu', device: 'CPU' };
      const totalMs = Date.now() - t0;
      this.lastMetrics = {
        backend: info.backend,
        device: info.device,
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
    const version = this.stopVersion;
    const b = validateWave(value, max);

    const rawLang = language || (this.getLanguage ? this.getLanguage() : this.language) || 'auto';
    const lang = ['tr', 'en', 'de', 'fr', 'es', 'zh', 'auto'].includes(rawLang) ? rawLang : 'tr';
    const serverHint = prompt !== null ? String(prompt) : defaultPrompt(lang, this.wakeOnly, false);
    const cliHint = prompt !== null ? String(prompt) : defaultPrompt(lang, this.wakeOnly, true);
    // A tiny wake clip used to initialise Vulkan and reload the GPU model every few seconds.
    const tryGpu = !this.cpuOnly() && hasGpuBackend(this.root) && !gpuBrokenRoots.has(this.root) &&
      !(this.wakeOnly && this.wakeGpuFailed);
    // Only Low usage forces CPU. Low memory avoids keeping Small loaded, and
    // keeps Tiny just long enough for a burst of consecutive wake checks.
    const useGpuServer =
      tryGpu && (this.wakeOnly || !this.lowMemory()) &&
      fs.existsSync(path.join(this.root, 'tools/whisper/whisper-server.exe'));

    let rawText = null;
    if (useGpuServer) {
      try {
        rawText = await this.inferViaServer(b, { language: lang, prompt: serverHint, useGpu: true });
      } catch (e) {
        if (e.message === 'Ses işlemi iptal edildi.') throw e;
        if (this.stopVersion !== version) throw Error('Ses işlemi iptal edildi.');
        // Never retry a failed wake server by starting Vulkan for each clip.
        if (this.wakeOnly && !this.cpuOnly()) {
          this.wakeGpuFailed = true;
          stopServerEntry(serverPool.get(this.root + '|' + this.model + '|gpu'));
        }
      }
    }

    if (rawText === null) {
      if (tryGpu && !this.wakeOnly && !this.cpuOnly() && !gpuBrokenRoots.has(this.root)) {
        try {
          rawText = await this.inferViaCli(b, { language: lang, prompt: cliHint, useGpu: true });
        } catch (e) {
          if (e.message === 'Ses işlemi iptal edildi.') throw e;
          gpuBrokenRoots.add(this.root);
          rawText = await this.inferViaCli(b, { language: lang, prompt: cliHint, useGpu: false });
        }
      } else {
        rawText = await this.inferViaCli(b, { language: lang, prompt: cliHint, useGpu: false });
      }
    }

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
    this.stopVersion++;
    if (this.wakeOnly) stopServerEntry(serverPool.get(this.root + '|' + this.model + '|gpu'));
    if (this.job) {
      this.job.cancelled = true;
      try {
        this.job.abort?.();
      } catch {}
    }
  }
}

module.exports = {
  Voice,
  validateWave,
  speechText,
  shutdownServers,
  migrateWhisperTools,
  defaultPrompt,
  hasGpuBackend,
  whisperCli,
  TR_NATURAL_PROMPT,
};
