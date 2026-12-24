'use strict';
// Local voice assistant speech output:
// - Built-in offline Piper TTS (CPU ONNX, MIT/Public Domain TR+EN voices, default & automatic fallback)
// - Microsoft William Multilingual (official Azure AI Speech REST API, en-AU-WilliamMultilingualNeural for TR & EN)
// - Google TTS (Fenrir default via Gemini Flash-Lite TTS)
// All three engines stream signed 16-bit LE mono PCM through Web Audio (<audio>) so Chromium WebRTC AEC,
// output level metering, Slime animation, and barge-in work consistently without self-echo loops.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const { readStore, writeStore } = require('../core/store.cjs');

const GOOGLE_VOICES = require('../../public/google-voices.json');
const GOOGLE_NAMES = GOOGLE_VOICES.map((row) => row[0]);
const DEFAULT_GOOGLE_VOICE = GOOGLE_NAMES.includes('Fenrir') ? 'Fenrir' : GOOGLE_NAMES[0] || 'Fenrir';
const GOOGLE_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const MICROSOFT_VOICE = 'en-AU-WilliamMultilingualNeural';
const MICROSOFT_VOICE_LABEL = 'Microsoft William Multilingual';
const DEFAULT_MICROSOFT_REGION = 'westeurope';
const MICROSOFT_REGIONS = [
  'westeurope',
  'germanywestcentral',
  'swedencentral',
  'northeurope',
  'francecentral',
  'uksouth',
  'eastus',
  'eastus2',
  'westus2',
  'australiaeast',
  'southeastasia',
];

const PIPER_VOICES = {
  tr: [
    {
      id: 'tr_TR-cem-high',
      name: 'Cem · Türkçe (Dahili)',
      file: 'tr_TR-cem-high.onnx',
      config: 'tr_TR-cem-high.onnx.json',
      sampleRate: 24000,
    },
  ],
  en: [
    {
      id: 'en_US-john-medium',
      name: 'John · English (Built-in)',
      file: 'en_US-john-medium.onnx',
      config: 'en_US-john-medium.onnx.json',
      sampleRate: 22050,
    },
  ],
};

const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const POWERSHELL = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32/WindowsPowerShell/v1.0/powershell.exe',
);

function sample(lang) {
  return lang === 'en'
    ? 'Hi, I am Charles. How do I sound?'
    : 'Merhaba, ben Charles. Sesim nasıl geliyor?';
}

function summary(output, en) {
  const cleaned = String(output || '')
    .replace(/```[\s\S]*?(?:```|$)/g, en ? ' Code block is on screen. ' : ' Kod bölümü ekranda. ')
    .replace(/^\s*at\s+\S.*$/gm, ' ')
    .replace(/https?:\/\/\S+/g, en ? ' link ' : ' bağlantı ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_#>`~|]/g, '')
    // Emoji and pictographs would be read out by name ("meridyenli yerküre").
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, (c) => (/[©®™]/.test(c) ? c : ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return en ? 'See details on screen.' : 'Ayrıntılar ekranda.';
  if (cleaned.length <= 720) return cleaned;
  const cut = cleaned.slice(0, 720);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return (lastStop > 240 ? cut.slice(0, lastStop + 1) : cut.trim()) +
    (en ? ' See the panel for details.' : ' Ayrıntılar panelde.');
}

function escapeXml(text) {
  return String(text || '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildMicrosoftSsml(text, lang = 'tr') {
  const safe = escapeXml(text);
  const inner = lang === 'en' ? safe : `<lang xml:lang="tr-TR">${safe}</lang>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-AU"><voice name="${MICROSOFT_VOICE}">${inner}</voice></speak>`;
}

function sanitizeError(err, key = '', en = false, allowFallback = true) {
  let text = String(err?.message || err || '');
  if (key) text = text.split(key).join('[redacted]');
  text = text
    .replace(/(?:AIza[A-Za-z0-9_-]+|AQ\.[A-Za-z0-9._~-]+)/g, '[redacted]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[redacted]');
  const suffix = (trFallback, enFallback) => (allowFallback ? (en ? ' ' + enFallback : ' ' + trFallback) : '');
  if (/legacy.*migrat|henüz Google TTS’ye taşınmadı|henuz Google TTS'ye tasinmadi/i.test(text))
    return (
      (en
        ? 'Legacy Gemini Live key has not been migrated to Google TTS yet. Migrate it or enter a new key first.'
        : 'Eski Gemini Live anahtarı henüz Google TTS’ye taşınmadı. Önce anahtarı taşı veya yeni bir anahtar gir.') +
      suffix('Dahili Piper TTS kullanılıyor.', 'Using Built-in Piper TTS.')
    );
  if (/decrypt|okunamıyor|cannot be read/i.test(text))
    return (
      (en
        ? 'Saved Google TTS key cannot be read in this Windows profile. Enter the key again.'
        : 'Kayıtlı Google TTS anahtarı bu Windows profilinde okunamıyor. Anahtarı yeniden gir.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/API_KEY_INVALID|API key not valid|invalid api key|401|unauthenticated/i.test(text))
    return (
      (en ? 'Google TTS API key was rejected.' : 'Google TTS API anahtarı reddedildi.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/RESOURCE_EXHAUSTED|quota|429/i.test(text))
    return (
      (en ? 'Google TTS quota is exhausted.' : 'Google TTS kotası dolu.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/403|permission|forbidden/i.test(text))
    return (
      (en ? 'Google TTS access was denied for this API key.' : 'Bu API anahtarıyla Google TTS erişimi reddedildi.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/404|not found|not supported/i.test(text))
    return (
      (en ? 'Google TTS model is currently unavailable for this key.' : 'Google TTS modeli bu anahtar için kullanılamıyor.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/not configured|kayıtlı değil/i.test(text))
    return (
      (en ? 'Google TTS API key is not configured.' : 'Google TTS API anahtarı kayıtlı değil.') +
      suffix('Dahili Piper TTS kullanılıyor.', 'Using Built-in Piper TTS.')
    );
  if (/ENOTFOUND|ECONN|network|fetch|socket|offline|timeout|timed out/i.test(text))
    return (
      (en ? 'Could not reach Google TTS.' : 'Google TTS sunucusuna ulaşılamadı.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  return (
    (en ? 'Google TTS unavailable.' : 'Google TTS kullanılamıyor.') +
    suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
  );
}

function sanitizeMicrosoftError(err, key = '', en = false, allowFallback = true) {
  let text = String(err?.message || err || '');
  if (key) text = text.split(key).join('[redacted]');
  text = text.replace(/\b[a-f0-9]{32}\b/gi, '[redacted]');
  const suffix = (trFallback, enFallback) => (allowFallback ? (en ? ' ' + enFallback : ' ' + trFallback) : '');
  if (/decrypt|okunamıyor|cannot be read/i.test(text))
    return (
      (en
        ? 'Saved Microsoft Speech key cannot be read in this Windows profile. Enter the key again.'
        : 'Kayıtlı Microsoft Speech anahtarı bu Windows profilinde okunamıyor. Anahtarı yeniden gir.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/401|403|unauthori|forbidden|invalid.*key|access denied/i.test(text))
    return (
      (en
        ? 'Microsoft Speech API key or region was rejected. Check Settings → Voice Assistant.'
        : 'Microsoft Speech anahtarı veya bölgesi reddedildi. Ayarlar → Sesli Asistan’dan kontrol et.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/429|quota|too many requests|limit|exhausted/i.test(text))
    return (
      (en
        ? 'Microsoft William Multilingual quota is exhausted.'
        : 'Microsoft William Multilingual kullanım hakkı doldu.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  if (/not configured|kayıtlı değil/i.test(text))
    return (
      (en ? 'Microsoft Speech key is not configured.' : 'Microsoft Speech anahtarı kayıtlı değil.') +
      suffix('Dahili Piper TTS kullanılıyor.', 'Using Built-in Piper TTS.')
    );
  if (/ENOTFOUND|ECONN|network|fetch|socket|offline|timeout|timed out|region/i.test(text))
    return (
      (en
        ? 'Could not reach Microsoft Speech service. Check region and internet connection.'
        : 'Microsoft Speech sunucusuna ulaşılamadı. Bölgeyi ve internet bağlantını kontrol et.') +
      suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
    );
  return (
    (en ? 'Microsoft William Multilingual unavailable.' : 'Microsoft William Multilingual kullanılamıyor.') +
    suffix('Dahili Piper TTS’ye geçiliyor.', 'Falling back to Built-in Piper TTS.')
  );
}

/** Strips a RIFF/WAVE header if the server sends WAV instead of raw L16 PCM. */
function unpackAudioChunk(raw, fallbackRate = 24000) {
  if (
    raw.length > 44 &&
    raw.toString('ascii', 0, 4) === 'RIFF' &&
    raw.toString('ascii', 8, 12) === 'WAVE'
  ) {
    const rate = raw.readUInt32LE(24) || fallbackRate;
    let off = 12;
    while (off + 8 <= raw.length) {
      const id = raw.toString('ascii', off, off + 4);
      const size = raw.readUInt32LE(off + 4);
      if (id === 'data') {
        return { pcm: raw.subarray(off + 8, Math.min(raw.length, off + 8 + size)), sampleRate: rate };
      }
      off += 8 + size + (size % 2);
    }
    return { pcm: raw.subarray(44), sampleRate: rate };
  }
  return { pcm: raw, sampleRate: fallbackRate };
}

async function googleSynth(key, text, voice, lang, signal, onChunk) {
  const { GoogleGenAI } = require('@google/genai');
  const client = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: 'v1beta' } });
  const chosenVoice = GOOGLE_NAMES.includes(voice) ? voice : DEFAULT_GOOGLE_VOICE;
  const stream = await client.interactions.create(
    {
      model: GOOGLE_TTS_MODEL,
      input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
      response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: 24000 },
      generation_config: {
        speech_config: [{ voice: chosenVoice, language: lang === 'en' ? 'en-US' : 'tr-TR' }],
      },
      stream: true,
      store: false,
    },
    { signal, maxRetries: 0 },
  );
  let bytes = 0;
  let carry = Buffer.alloc(0);
  const emit = (pcm, sampleRate) => {
    const combined = carry.length ? Buffer.concat([carry, pcm]) : pcm;
    const even = combined.length - (combined.length % 2);
    carry = even < combined.length ? Buffer.from(combined.subarray(even)) : Buffer.alloc(0);
    if (!even) return;
    const slice = combined.subarray(0, even);
    bytes += slice.length;
    if (bytes > MAX_AUDIO_BYTES) throw Error('Audio output exceeded size limit.');
    onChunk(slice, sampleRate);
  };
  for await (const e of stream) {
    signal?.throwIfAborted?.();
    if (e.event_type === 'error') throw Error(e.error?.message || 'Google TTS error');
    if (e.event_type === 'step.delta' && e.delta?.type === 'audio' && e.delta.data) {
      const raw = Buffer.from(e.delta.data, 'base64');
      const { pcm, sampleRate } = unpackAudioChunk(raw, e.delta.sample_rate || 24000);
      if (!pcm.length) continue;
      emit(pcm, sampleRate);
    } else if (e.event_type === 'interaction.completed' && !bytes) {
      const out = e.interaction?.output_audio?.data || e.output_audio?.data;
      if (typeof out === 'string' && out) {
        const raw = Buffer.from(out, 'base64');
        const { pcm, sampleRate } = unpackAudioChunk(raw, 24000);
        if (pcm.length) emit(pcm, sampleRate);
      }
    }
  }
  if (!bytes) throw Error('Google TTS returned empty audio.');
}

/** "West Europe", "(Europe) West Europe" or the resource's endpoint address → "westeurope". */
function azureRegion(value) {
  const text = String(value || '').trim().toLowerCase();
  const host = /([a-z0-9]+)\.(?:api\.cognitive|tts\.speech|stt\.speech)\.microsoft\.com/.exec(text);
  return host ? host[1] : text.replace(/\([^)]*\)/g, '').replace(/\s+/g, '');
}

// Longer than any region and shorter than a key: a key pasted into the region box never becomes a host name.
const AZURE_REGION = /^[a-z][a-z0-9]{1,23}$/;

async function microsoftSynth(key, region, text, lang, signal, onChunk, fetchImpl = globalThis.fetch) {
  const normRegion = String(region || '').trim().toLowerCase();
  if (!AZURE_REGION.test(normRegion)) throw Error('Invalid Azure Speech region.');
  const url = `https://${normRegion}.tts.speech.microsoft.com/cognitiveservices/v1`;
  const ssml = buildMicrosoftSsml(text, lang);
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'raw-24khz-16bit-mono-pcm',
      'User-Agent': 'ProjectCharles',
    },
    body: ssml,
    signal,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw Error(`HTTP ${res.status} ${String(detail || res.statusText || '').slice(0, 240)}`.trim());
  }
  let bytes = 0;
  let carry = Buffer.alloc(0);
  const emit = (chunkBuf) => {
    const combined = carry.length ? Buffer.concat([carry, chunkBuf]) : chunkBuf;
    const even = combined.length - (combined.length % 2);
    carry = even < combined.length ? Buffer.from(combined.subarray(even)) : Buffer.alloc(0);
    if (!even) return;
    const slice = combined.subarray(0, even);
    bytes += slice.length;
    if (bytes > MAX_AUDIO_BYTES) throw Error('Audio output exceeded size limit.');
    onChunk(slice, 24000);
  };

  if (res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
    for await (const piece of res.body) {
      signal?.throwIfAborted?.();
      emit(Buffer.from(piece));
    }
  } else {
    const ab = await res.arrayBuffer();
    signal?.throwIfAborted?.();
    emit(Buffer.from(ab));
  }
  if (!bytes) throw Error('Microsoft TTS returned empty audio.');
}

async function piperSynth({ exe, espeakData, modelPath, configPath, sampleRate = 22050 }, text, signal, onChunk) {
  if (!exe || !fs.existsSync(exe) || !fs.existsSync(modelPath) || !fs.existsSync(configPath)) {
    const err = Error('Built-in Piper TTS binary or voice model is missing.');
    err.code = 'PIPER_MISSING';
    throw err;
  }
  let actualRate = sampleRate;
  try {
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (Number.isFinite(cfg?.audio?.sample_rate) && cfg.audio.sample_rate >= 8000) {
      actualRate = cfg.audio.sample_rate;
    }
  } catch {}

  const cleanText = String(text || '').replace(/[\r\n]+/g, ' ').trim();
  if (!cleanText) throw Error('Piper TTS received empty text.');

  return new Promise((resolve, reject) => {
    let settled = false;
    let bytes = 0;
    let carry = Buffer.alloc(0);
    let stderr = '';
    // piper.exe reads its arguments in the ANSI code page and crashes on a path such as C:\Users\Çağrı:
    // the files are named relative to its own folder, which is the working directory.
    const cwd = path.dirname(exe);
    const local = (file) => path.relative(cwd, file) || file;
    const args = ['--model', local(modelPath), '--config', local(configPath), '--output-raw'];
    if (espeakData && fs.existsSync(espeakData)) args.push('--espeak_data', local(espeakData));
    const child = spawn(exe, args, {
      cwd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (child.pid) {
      try { os.setPriority(child.pid, os.constants.priority.PRIORITY_NORMAL); } catch {}
    }

    const done = (err) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener?.('abort', onAbort);
      if (err) reject(err);
      else resolve({ bytes, sampleRate: actualRate });
    };

    const onAbort = () => {
      try { child.kill(); } catch {}
      done(signal?.reason || Object.assign(Error('Aborted'), { name: 'AbortError' }));
    };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener?.('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk) => {
      if (settled) return;
      const combined = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const even = combined.length - (combined.length % 2);
      carry = even < combined.length ? Buffer.from(combined.subarray(even)) : Buffer.alloc(0);
      if (!even) return;
      const pcm = combined.subarray(0, even);
      bytes += pcm.length;
      if (bytes > MAX_AUDIO_BYTES) {
        try { child.kill(); } catch {}
        return done(Error('Audio output exceeded size limit.'));
      }
      try {
        onChunk(pcm, actualRate);
      } catch (e) {
        try { child.kill(); } catch {}
        done(e);
      }
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < 1200) stderr += d.toString('utf8');
    });
    child.once('error', (err) => done(err));
    child.once('close', (code) => {
      if (settled) return;
      if (code !== 0) return done(Error(`Piper TTS failed (exit ${code}): ${stderr.trim().slice(0, 200)}`));
      if (!bytes) return done(Error('Piper TTS returned empty audio.'));
      done(null);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(Buffer.from(cleanText + '\n', 'utf8'));
  });
}

class Speech {
  constructor(dir, encryption, send = () => {}, synth = googleSynth, options = {}) {
    this.dir = dir;
    this.root = options.root || path.resolve(__dirname, '../..');
    this.piperDir = options.piperDir || path.join(this.root, 'app', 'voice', 'piper');
    this.file = path.join(dir, 'speech.enc.json');
    this.msFile = path.join(dir, 'speech-microsoft.enc.json');
    this.old = path.join(dir, 'gemini-live.enc.json');
    this.encryption = encryption;
    this.send = send;
    this.synth = synth || googleSynth;
    this.msSynth = options.msSynth || microsoftSynth;
    this.piperRunner = options.piperRunner || piperSynth;
    this.winRunner = options.winRunner || null;
    this.job = null;
    this.saving = false;
  }

  readRecord(file) {
    return readStore(file, (v) => v && typeof v === 'object' && typeof v.secret === 'string').value || null;
  }

  secret(file) {
    return this.readRecord(file)?.secret || '';
  }

  canDecrypt(file, minLen = 20) {
    const rec = this.readRecord(file);
    const raw = rec?.secret || '';
    if (!raw) return { exists: false, readable: false, record: null };
    try {
      const dec = this.encryption.decryptString(Buffer.from(raw, 'base64'));
      return { exists: true, readable: typeof dec === 'string' && dec.trim().length >= minLen, record: rec };
    } catch {
      return { exists: true, readable: false, record: rec };
    }
  }

  piperVoiceSpec(lang = 'tr', preferredId = '') {
    const code = lang === 'en' ? 'en' : 'tr';
    const list = PIPER_VOICES[code] || PIPER_VOICES.tr;
    const picked = list.find((v) => v.id === preferredId) || list[0];
    const exe = path.join(this.piperDir, 'piper.exe');
    const espeakData = path.join(this.piperDir, 'espeak-ng-data');
    const modelPath = path.join(this.piperDir, 'models', picked.file);
    const configPath = path.join(this.piperDir, 'models', picked.config);
    return { ...picked, exe, espeakData, modelPath, configPath };
  }

  piperAvailable(lang = null) {
    if (this.piperRunner !== piperSynth) return true;
    const langs = lang ? [lang === 'en' ? 'en' : 'tr'] : ['tr', 'en'];
    return langs.every((l) => {
      const spec = this.piperVoiceSpec(l);
      return fs.existsSync(spec.exe) && fs.existsSync(spec.modelPath) && fs.existsSync(spec.configPath);
    });
  }

  status() {
    const current = this.canDecrypt(this.file, 20);
    const msCurrent = this.canDecrypt(this.msFile, 16);
    const legacy = this.canDecrypt(this.old, 20);
    const msRegion =
      typeof msCurrent.record?.region === 'string' && /^[a-z0-9]{2,32}$/.test(msCurrent.record.region)
        ? msCurrent.record.region
        : DEFAULT_MICROSOFT_REGION;
    const errors = [];
    if (current.exists && !current.readable) {
      errors.push('Kayıtlı Google TTS anahtarı bu Windows profilinde okunamıyor. Anahtarı yeniden gir.');
    }
    if (msCurrent.exists && !msCurrent.readable) {
      errors.push('Kayıtlı Microsoft Speech anahtarı bu Windows profilinde okunamıyor. Anahtarı yeniden gir.');
    }
    return {
      configured: current.exists && current.readable,
      microsoftConfigured: msCurrent.exists && msCurrent.readable,
      microsoftRegion: msRegion,
      microsoftRegions: MICROSOFT_REGIONS,
      microsoftVoice: MICROSOFT_VOICE,
      microsoftVoiceLabel: MICROSOFT_VOICE_LABEL,
      piperAvailable: this.piperAvailable(),
      piperVoices: {
        tr: PIPER_VOICES.tr.map(({ id, name }) => ({ id, name })),
        en: PIPER_VOICES.en.map(({ id, name }) => ({ id, name })),
      },
      legacy: legacy.exists,
      legacyReadable: legacy.exists && legacy.readable,
      voices: GOOGLE_VOICES,
      names: GOOGLE_NAMES,
      defaultGoogleVoice: DEFAULT_GOOGLE_VOICE,
      model: GOOGLE_TTS_MODEL,
      ...(errors.length ? { error: errors.join(' ') } : {}),
    };
  }

  remove(file) {
    for (const suffix of ['.bak', '.tmp', '.tmp-a', '']) {
      try {
        fs.rmSync(file + suffix, { force: true });
      } catch {}
    }
  }

  async change({ action, key }, lang = 'tr') {
    const en = lang === 'en';
    if (this.saving) throw Error(en ? 'Please wait.' : 'Lütfen bekle.');
    this.saving = true;
    let rawKey = '';
    try {
      if (action === 'clear' || action === 'discard') {
        this.stop();
        this.remove(action === 'clear' ? this.file : this.old);
        return this.status();
      }
      if (action === 'migrate') {
        const legacyRaw = this.secret(this.old);
        if (!legacyRaw) {
          if (this.canDecrypt(this.file).readable) return this.status();
          throw Error(en ? 'No legacy Gemini Live key found.' : 'Taşınacak eski Gemini Live anahtarı bulunamadı.');
        }
        rawKey = String(this.encryption.decryptString(Buffer.from(legacyRaw, 'base64')) || '').trim();
      } else if (action === 'save') {
        rawKey = String(key || '').trim();
      } else {
        throw Error(en ? 'Invalid key action.' : 'Geçersiz anahtar işlemi.');
      }
      if (!this.encryption?.isEncryptionAvailable?.()) {
        throw Error(
          en
            ? 'Windows secure key storage is unavailable.'
            : 'Windows güvenli anahtar saklama kullanılamıyor.',
        );
      }
      if (typeof rawKey !== 'string' || !/^[\x21-\x7e]{20,4096}$/.test(rawKey)) {
        throw Error(
          en
            ? 'Invalid API key format. Copy the key again without spaces.'
            : 'Geçersiz API anahtarı biçimi. Boşluk olmadan tekrar kopyala.',
        );
      }
      await this.synth(rawKey, sample(lang), DEFAULT_GOOGLE_VOICE, lang, AbortSignal.timeout(20000), () => {});
      const secret = this.encryption.encryptString(rawKey).toString('base64');
      writeStore(this.file, { secret, model: GOOGLE_TTS_MODEL, updatedAt: Date.now() });
      if (action === 'migrate') this.remove(this.old);
      return this.status();
    } catch (e) {
      if (!rawKey && /^(?:Windows secure key storage|Windows güvenli anahtar|Taşınacak|No legacy|Invalid key action|Geçersiz anahtar işlemi)/i.test(e?.message || '')) throw e;
      if (/^(?:Invalid API key format|Geçersiz API anahtarı biçimi)/.test(e?.message || '')) throw e;
      throw Error(sanitizeError(e, rawKey, en, false));
    } finally {
      this.saving = false;
    }
  }

  async changeMicrosoft({ action, key, region }, lang = 'tr') {
    const en = lang === 'en';
    if (this.saving) throw Error(en ? 'Please wait.' : 'Lütfen bekle.');
    this.saving = true;
    let rawKey = '';
    try {
      if (action === 'clear') {
        this.stop();
        this.remove(this.msFile);
        return this.status();
      }
      if (action !== 'save') {
        throw Error(en ? 'Invalid key action.' : 'Geçersiz anahtar işlemi.');
      }
      rawKey = String(key || '').trim();
      const normRegion = azureRegion(region) || DEFAULT_MICROSOFT_REGION;
      if (!this.encryption?.isEncryptionAvailable?.()) {
        throw Error(
          en
            ? 'Windows secure key storage is unavailable.'
            : 'Windows güvenli anahtar saklama kullanılamıyor.',
        );
      }
      if (!AZURE_REGION.test(normRegion)) {
        throw Error(
          en
            ? 'Invalid Azure region. Example: westeurope, eastus, germanywestcentral.'
            : 'Geçersiz Azure bölgesi. Örnek: westeurope, eastus, germanywestcentral.',
        );
      }
      if (typeof rawKey !== 'string' || !/^[\x21-\x7e]{16,4096}$/.test(rawKey)) {
        throw Error(
          en
            ? 'Invalid API key format. Copy the Azure Speech key again without spaces.'
            : 'Geçersiz API anahtarı biçimi. Azure Speech anahtarını boşluk olmadan tekrar kopyala.',
        );
      }
      await this.msSynth(rawKey, normRegion, sample(lang), lang, AbortSignal.timeout(20000), () => {});
      const secret = this.encryption.encryptString(rawKey).toString('base64');
      writeStore(this.msFile, {
        secret,
        region: normRegion,
        voice: MICROSOFT_VOICE,
        updatedAt: Date.now(),
      });
      return this.status();
    } catch (e) {
      if (/^(?:Windows secure key storage|Windows güvenli anahtar|Invalid key action|Geçersiz anahtar işlemi|Invalid Azure region|Geçersiz Azure bölgesi|Invalid API key format|Geçersiz API anahtarı biçimi)/.test(e?.message || '')) {
        throw e;
      }
      throw Error(sanitizeMicrosoftError(e, rawKey, en, false));
    } finally {
      this.saving = false;
    }
  }

  async windows(lang = 'tr') {
    const code = lang === 'en' ? 'en' : 'tr';
    if (this.winRunner?.list) return this.winRunner.list(code);
    try {
      const script = fs.readFileSync(path.join(__dirname, 'voice.ps1'), 'utf8');
      const { stdout } = await promisify(execFile)(
        POWERSHELL,
        ['-NoProfile', '-NonInteractive', '-Command', `$listLanguage='${code}';\n` + script],
        { windowsHide: true, timeout: 10000, encoding: 'utf8' },
      );
      return String(stdout || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  async speakWindows(text, lang, name, signal) {
    if (this.winRunner?.speak) {
      return this.winRunner.speak({ text, language: lang, name, signal });
    }
    const script = fs.readFileSync(path.join(__dirname, 'voice.ps1'), 'utf8');
    const child = execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 120000, signal },
    );
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ text, language: lang, name: name || '' }));
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) =>
        code ? reject(Error('Selected Windows speech language is not installed.')) : resolve(),
      );
    });
  }

  stop() {
    if (this.job) {
      this.job.abort();
      this.job = null;
    }
  }

  async speak({ token, p, output, private: isPrivate = false }, forceLocal = false, { allowFallback = true } = {}) {
    this.stop();
    const job = (this.job = new AbortController());
    const lang = p?.language === 'en' ? 'en' : 'tr';
    const en = lang === 'en';
    const text = summary(output, en);
    const chosen = (engine) => p?.voices?.[lang + '-' + engine] || '';
    const localOnly = Boolean(forceLocal || isPrivate);
    let warning = '';

    // 1. Google TTS (cloud) -> automatic fallback to Built-in Piper TTS on any error/quota/offline
    //    (disabled during explicit voice preview so "Sesi dene" never masquerades Piper as Google)
    if (!localOnly && p?.engine === 'google') {
      let rawKey = '';
      try {
        const enc = this.secret(this.file);
        if (!enc) {
          if (!allowFallback && this.canDecrypt(this.old, 20).exists) {
            throw Error(
              en
                ? 'Legacy Gemini Live key has not been migrated to Google TTS yet.'
                : 'Eski Gemini Live anahtarı henüz Google TTS’ye taşınmadı.',
            );
          }
          throw Error(
            en
              ? 'Google TTS API key is not configured.'
              : 'Google TTS API anahtarı kayıtlı değil.',
          );
        }
        rawKey = String(this.encryption.decryptString(Buffer.from(enc, 'base64')) || '').trim();
        const voice = GOOGLE_NAMES.includes(chosen('google')) ? chosen('google') : DEFAULT_GOOGLE_VOICE;
        await this.synth(
          rawKey,
          text,
          voice,
          lang,
          AbortSignal.any([job.signal, AbortSignal.timeout(30000)]),
          (pcm, sampleRate = 24000) => {
            if (!job.signal.aborted && this.job === job) {
              this.send({ type: 'audio', token, pcm, sampleRate });
            }
          },
        );
        if (!job.signal.aborted && this.job === job) {
          this.send({ type: 'audio-end', token });
        }
        if (this.job === job) this.job = null;
        return { engine: 'google', token };
      } catch (e) {
        if (job.signal.aborted) throw e;
        this.send({ type: 'audio-reset', token });
        warning = sanitizeError(e, rawKey, en, allowFallback);
        if (!allowFallback) {
          if (this.job === job) this.job = null;
          throw Error(warning);
        }
      }
    }

    // 2. Microsoft William Multilingual (Azure Speech REST API) -> automatic fallback to Built-in Piper TTS
    if (!localOnly && p?.engine === 'microsoft') {
      let rawKey = '';
      try {
        const rec = this.readRecord(this.msFile);
        if (!rec?.secret)
          throw Error(
            en
              ? 'Microsoft Speech key is not configured.'
              : 'Microsoft Speech anahtarı kayıtlı değil.',
          );
        rawKey = String(this.encryption.decryptString(Buffer.from(rec.secret, 'base64')) || '').trim();
        const region =
          typeof rec.region === 'string' && /^[a-z0-9]{2,32}$/.test(rec.region)
            ? rec.region
            : DEFAULT_MICROSOFT_REGION;
        await this.msSynth(
          rawKey,
          region,
          text,
          lang,
          AbortSignal.any([job.signal, AbortSignal.timeout(30000)]),
          (pcm, sampleRate = 24000) => {
            if (!job.signal.aborted && this.job === job) {
              this.send({ type: 'audio', token, pcm, sampleRate });
            }
          },
        );
        if (!job.signal.aborted && this.job === job) {
          this.send({ type: 'audio-end', token });
        }
        if (this.job === job) this.job = null;
        return { engine: 'microsoft', token };
      } catch (e) {
        if (job.signal.aborted) throw e;
        this.send({ type: 'audio-reset', token });
        warning = sanitizeMicrosoftError(e, rawKey, en, allowFallback);
        if (!allowFallback) {
          if (this.job === job) this.job = null;
          throw Error(warning);
        }
      }
    }

    // 3. Built-in Piper TTS (default offline engine, local-only replies, and cloud fallback)
    job.signal.throwIfAborted();
    try {
      const spec = this.piperVoiceSpec(lang, chosen('piper'));
      await this.piperRunner(
        spec,
        text,
        AbortSignal.any([job.signal, AbortSignal.timeout(60000)]),
        (pcm, sampleRate = spec.sampleRate) => {
          if (!job.signal.aborted && this.job === job) {
            this.send({ type: 'audio', token, pcm, sampleRate });
          }
        },
      );
      if (!job.signal.aborted && this.job === job) {
        this.send({ type: 'audio-end', token });
      }
      if (this.job === job) this.job = null;
      return { engine: 'piper', token, ...(warning ? { fallback: 'piper', warning } : {}) };
    } catch (e) {
      if (job.signal.aborted) throw e;
      // Emergency fallback ONLY when Piper files are absent in an uninitialized dev checkout.
      if (e?.code === 'PIPER_MISSING') {
        this.send({ type: 'audio-reset', token });
        try {
          await this.speakWindows(text, lang, '', job.signal);
          const missingNote = en
            ? 'Built-in Piper model is not installed. Run voice setup.'
            : 'Dahili Piper ses modeli kurulu değil. Ses kurulumunu çalıştır.';
          return {
            engine: 'windows',
            token,
            fallback: 'windows',
            warning: warning ? `${warning} ${missingNote}` : missingNote,
          };
        } catch (winErr) {
          if (job.signal.aborted) throw winErr;
        } finally {
          if (this.job === job) this.job = null;
        }
      }
      if (this.job === job) this.job = null;
      const piperMsg = en
        ? 'Built-in Piper TTS failed to synthesize audio.'
        : 'Dahili Piper TTS ses üretemedi.';
      throw Error(warning ? `${warning} ${piperMsg}` : piperMsg);
    }
  }

  async preview({ engine = 'piper', voice = '', language = 'tr', token: requestedToken = '' } = {}) {
    const lang = language === 'en' ? 'en' : 'tr';
    const token =
      typeof requestedToken === 'string' && /^preview:[a-zA-Z0-9_-]{1,80}$/.test(requestedToken)
        ? requestedToken
        : 'preview:' + randomUUID();
    const eng = ['piper', 'microsoft', 'google'].includes(engine) ? engine : 'piper';
    const p = {
      language: lang,
      engine: eng,
      voices: { [lang + '-' + eng]: String(voice || '').slice(0, 160) },
    };
    // Preview ALWAYS uses the fixed sample phrase, never chat content, and never silently
    // falls back to Piper when a cloud engine is unconfigured, unmigrated, or fails.
    return this.speak({ token, p, output: sample(lang), private: false }, false, { allowFallback: false });
  }
}

module.exports = {
  Speech,
  sample,
  summary,
  escapeXml,
  buildMicrosoftSsml,
  sanitizeError,
  sanitizeMicrosoftError,
  unpackAudioChunk,
  googleSynth,
  microsoftSynth,
  piperSynth,
  GOOGLE_VOICES,
  GOOGLE_NAMES,
  DEFAULT_GOOGLE_VOICE,
  GOOGLE_TTS_MODEL,
  MICROSOFT_VOICE,
  MICROSOFT_VOICE_LABEL,
  MICROSOFT_REGIONS,
  DEFAULT_MICROSOFT_REGION,
  PIPER_VOICES,
};
