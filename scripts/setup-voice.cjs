// Pinned upstream downloads; no API keys, services or registry changes.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');

const PIPER_ZIP_SHA = 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea';
const PIPER_TR_ONNX_SHA = 'c4090e21a40edddb604eb7bc1083231970a90f24cbee5b0c75c819934c5fd7f4';
const PIPER_TR_JSON_SHA = 'd08d74c70c60d35d5c9ca54d867636815909fbf974b969f320aaa66027b5eafe';
const PIPER_EN_ONNX_SHA = '789c6c875726e627ddee93d51d8727859abe9c091c3d141591f4b83c2072e988';
const PIPER_EN_JSON_SHA = 'af60f177b6b550f3d7a302720c0fb89e7f94a82b5dca464775ef63b1c69ba09a';

async function download(url, destination, hash) {
  if (
    fs.existsSync(destination) &&
    crypto.createHash('sha256').update(fs.readFileSync(destination)).digest('hex') === hash
  )
    return;
  const response = await fetch(url);
  if (!response.ok) throw Error(`Download HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (crypto.createHash('sha256').update(data).digest('hex') !== hash)
    throw Error(`Download SHA-256 mismatch for ${path.basename(destination)}`);
  fs.writeFileSync(destination, data);
}

(async () => {
  const { unzipSync } = require('fflate');
  const cache = path.join(root, 'tools', 'voice-setup');
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(path.join(root, 'models'), { recursive: true });
  // The CPU runtime travels in app/ so older updaters install it with the rest of Charles.
  const cpuZip = path.join(cache, 'wake-cpu.zip');
  await download(
    'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip',
    cpuZip,
    '49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a',
  );
  const cpuDir = path.join(root, 'app/voice/whisper-cpu');
  fs.mkdirSync(cpuDir, { recursive: true });
  const cpu = unzipSync(fs.readFileSync(cpuZip), {
    filter: ({ name }) => /^Release\/(ggml[\w-]*\.dll|whisper\.dll|whisper-cli\.exe)$/i.test(name),
  });
  if (!cpu['Release/whisper-cli.exe']) throw Error('Whisper CPU paketi eksik.');
  for (const [name, bytes] of Object.entries(cpu)) fs.writeFileSync(path.join(cpuDir, path.basename(name)), bytes);
  await download(
    'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin?download=true',
    path.join(root, 'models/ggml-tiny.bin'),
    'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
  );
  if (process.argv.includes('--wake-only')) return;
  // Ship VAD under app/ so existing installations get it in the incremental update too.
  await download(
    'https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v6.2.0.bin?download=true',
    path.join(root, 'app/voice/ggml-silero-v6.2.0.bin'),
    '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987',
  );
  await download(
    'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin?download=true',
    path.join(root, 'models/ggml-small.bin'),
    '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
  );

  // Built-in offline Piper TTS (CPU ONNX runtime + MIT Turkish Cem & Public Domain English John voices)
  const piperZip = path.join(cache, 'piper_windows_amd64.zip');
  await download(
    'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip',
    piperZip,
    PIPER_ZIP_SHA,
  );
  const piperDir = path.join(root, 'app/voice/piper');
  const piperModels = path.join(piperDir, 'models');
  fs.mkdirSync(piperModels, { recursive: true });
  const piperFiles = unzipSync(fs.readFileSync(piperZip), {
    filter: ({ name }) => {
      if (!name.startsWith('piper/') || name.endsWith('/')) return false;
      const rel = name.slice('piper/'.length);
      if (/^(?:libtashkeel_model\.ort|pkgconfig\/)/i.test(rel)) return false;
      return /^(?:piper\.exe|piper_phonemize\.dll|espeak-ng\.dll|onnxruntime\.dll|onnxruntime_providers_shared\.dll|espeak-ng-data\/.+)$/i.test(rel);
    },
  });
  if (!piperFiles['piper/piper.exe']) throw Error('Piper CPU paketi eksik.');
  for (const [name, bytes] of Object.entries(piperFiles)) {
    const out = path.join(piperDir, name.slice('piper/'.length));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, bytes);
  }

  const trOnnxCache = path.join(cache, 'tr_TR-cem-high.onnx');
  const trJsonCache = path.join(cache, 'tr_TR-cem-high.onnx.json');
  const enOnnxCache = path.join(cache, 'en_US-john-medium.onnx');
  const enJsonCache = path.join(cache, 'en_US-john-medium.onnx.json');
  await download(
    'https://huggingface.co/dcx514ai/piper_tts_turkish_high/resolve/95fff7948c913efe905b42081dd913aa250d6bec/last.onnx?download=true',
    trOnnxCache,
    PIPER_TR_ONNX_SHA,
  );
  await download(
    'https://huggingface.co/dcx514ai/piper_tts_turkish_high/resolve/95fff7948c913efe905b42081dd913aa250d6bec/last.onnx.json?download=true',
    trJsonCache,
    PIPER_TR_JSON_SHA,
  );
  await download(
    'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/john/medium/en_US-john-medium.onnx?download=true',
    enOnnxCache,
    PIPER_EN_ONNX_SHA,
  );
  await download(
    'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/john/medium/en_US-john-medium.onnx.json?download=true',
    enJsonCache,
    PIPER_EN_JSON_SHA,
  );

  fs.copyFileSync(trOnnxCache, path.join(piperModels, 'tr_TR-cem-high.onnx'));
  // Strip unused multi-codepoint English diphthong keys so C++ piper.exe 1.2 loads the Turkish config cleanly.
  const rawTrCfg = JSON.parse(fs.readFileSync(trJsonCache, 'utf8'));
  const cleanTrCfg = {
    ...rawTrCfg,
    phoneme_id_map: Object.fromEntries(Object.entries(rawTrCfg.phoneme_id_map).filter(([k]) => [...k].length === 1)),
  };
  fs.writeFileSync(path.join(piperModels, 'tr_TR-cem-high.onnx.json'), JSON.stringify(cleanTrCfg, null, 2));
  fs.copyFileSync(enOnnxCache, path.join(piperModels, 'en_US-john-medium.onnx'));
  fs.copyFileSync(enJsonCache, path.join(piperModels, 'en_US-john-medium.onnx.json'));

  console.log('Yerel ses modelleri ve Dahili Piper TTS hazır.');
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
