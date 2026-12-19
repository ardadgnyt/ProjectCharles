// Pinned upstream downloads; no API keys, services or registry changes.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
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
    throw Error('Download SHA-256 mismatch');
  fs.writeFileSync(destination, data);
}
(async () => {
  const cache = path.join(root, 'tools', 'voice-setup');
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(path.join(root, 'models'), { recursive: true });
  // The Vulkan CLI enumerates adapters even with -ng. Keep the CPU binaries
  // isolated from the GPU DLLs and inside app/ so an update carries them too.
  const cpuZip = path.join(cache, 'wake-cpu.zip');
  await download(
    'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip',
    cpuZip,
    '49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a',
  );
  const cpuDir = path.join(root, 'app/voice/whisper-cpu');
  fs.mkdirSync(cpuDir, { recursive: true });
  const cpu = require('fflate').unzipSync(fs.readFileSync(cpuZip), {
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
  const zip = path.join(cache, 'whisper.zip'),
    unpack = path.join(cache, 'unpacked'),
    dest = path.join(root, 'tools/whisper');
  await download(
    'https://github.com/lemonade-sdk/whisper.cpp-rocm/releases/download/v1.8.4/whisper-v1.8.4-windows-vulkan-x64.zip',
    zip,
    'e0d20a0f92e31b98adc0faf71172efc810b701e6391a9d858ca045bff26f77cd',
  );
  execFileSync(
    path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32/WindowsPowerShell/v1.0/powershell.exe',
    ),
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Expand-Archive -LiteralPath $env:CHARLES_VOICE_ZIP -DestinationPath $env:CHARLES_VOICE_UNPACK -Force',
    ],
    {
      windowsHide: true,
      env: { ...process.env, CHARLES_VOICE_ZIP: zip, CHARLES_VOICE_UNPACK: unpack },
    },
  );
  fs.mkdirSync(dest, { recursive: true });
  const srcDir = fs.existsSync(path.join(unpack, 'Release')) ? path.join(unpack, 'Release') : unpack;
  for (const name of fs.readdirSync(srcDir))
    if (
      (name.startsWith('ggml') && name.endsWith('.dll')) ||
      name === 'whisper.dll' ||
      name === 'whisper-cli.exe' ||
      name === 'whisper-server.exe'
    )
      fs.copyFileSync(path.join(srcDir, name), path.join(dest, name));
  await download(
    'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin?download=true',
    path.join(root, 'models/ggml-small.bin'),
    '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
  );
  console.log('Yerel ses modeli hazır.');
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
