#!/usr/bin/env node
// v0.8.0: builds the in-place update package for GitHub Releases.
//
//   npm run release:pack                 → release/charles-update-<version>.zip (+ .sha256)
//   npm run release:pack -- <out-dir>    → the same files in <out-dir>
//   npm run release:pack -- --with tools/cursor   (also ship an extra folder; rarely needed)
//
// The zip holds only the app files: app/, dist/, public/, package.json, package-lock.json,
// LICENSE, README.md, CHANGELOG.md. Upload BOTH files to the GitHub release; Charles downloads
// the .zip, checks it against the .sha256 and swaps the files (app/core/updater.cjs).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { zipSync } = require('fflate');

const ROOT = path.resolve(__dirname, '..');
const BASE = ['Charles.exe', 'src', 'test', 'docs', 'DEVELOPMENT.md', 'LICENSE-ASSETS.md', 'app', 'dist', 'public', 'package.json', 'package-lock.json', 'LICENSE', 'README.md', 'CHANGELOG.md', 'setup', 'scripts', 'Start-Charles.cmd', 'licenses', 'THIRD-PARTY-NOTICES.md'];
// never shipped, wherever they are
const SKIP = /(^|\/)(\.git|node_modules|releases|whisper-tools|_update|_setup|dist-setup|_to_delete|__pycache__|graphify-out|history-images|history-videos|\.qa|probe\.exe|ExplorerMenu\.lib|\.DS_Store|Thumbs\.db)(\/|$)|(^|\/)(\.env(\..*)?|Charles-creator\.json|charles-install\.json|charles-manifest\.json|personal\.json|companion\.json|charles-history\.(json|sqlite)[^/]*|preferences\.json|subagents\.json(\.bak|\.tmp(-a)?)?|mcp-(?:servers|permissions|metrics)\.json(\.bak|\.tmp(-a)?|\.corrupt-[^/]*)?|[^/]*\.enc\.json(\.bak|\.tmp(-a)?|\.corrupt-[^/]*)?|[^/]*\.key|[^/]*\.pem|[^/]*\.log)$|^Microsoft\/Windows\/PowerShell\/ModuleAnalysisCache$/i;

function collect(rel, out) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return;
  const st = fs.lstatSync(abs);
  if (st.isSymbolicLink()) return;
  const name = rel.split(path.sep).join('/');
  if (/^(tools|node_modules)\//.test(name) && /\.(old|bak|download)$/i.test(name)) return;
  if (/^(release|modules-bundled|modules\/download|tools\/download|tools\/whisper|tools\/voice-setup)(\/|$)/i.test(name)) return;
  if (SKIP.test(name) || ['docs/GITHUB.md', 'docs/VERIFICATION-v0.4.4.md'].includes(name)) return;
  if (st.isDirectory()) for (const f of fs.readdirSync(abs).sort()) collect(path.join(rel, f), out);
  else out.set(name, fs.readFileSync(abs));
}

function pack({ outDir = path.join(ROOT, 'release'), extra = [] } = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (!fs.existsSync(path.join(ROOT, 'Charles.exe'))) throw Error('Charles.exe missing: build the release on Windows.');
  // v1.0.4: Charles.exe must be built from this setup/CharlesLauncher.cs: the host number it sets
  // has to be the one app/main.cjs expects, or every start hands over to the launcher once more
  {
    const cs = fs.readFileSync(path.join(ROOT, 'setup', 'CharlesLauncher.cs'), 'utf8');
    const stamp = /"(host-v\d+):"/.exec(cs)?.[1];
    const host = /EnvironmentVariables\["CHARLES_HOST"\] = "(\d+)";/.exec(cs)?.[1];
    const exe = fs.readFileSync(path.join(ROOT, 'Charles.exe'));
    const has = (s) => exe.includes(Buffer.from(s, 'utf16le'));
    if (!stamp || !host || !has(stamp + ':') ||!fs.readFileSync(path.join(ROOT, 'app', 'main.cjs'), 'utf8').includes(`process.env.CHARLES_HOST !== '${host}'`))
      throw Error('Charles.exe is older than setup/CharlesLauncher.cs (or app/main.cjs expects another host): run `npm run build` again.');
  }
  if (!fs.existsSync(path.join(ROOT, 'app', 'system', 'charles-helper.exe'))) throw Error('charles-helper.exe missing: run scripts/build-helper.ps1.');
  if (!fs.existsSync(path.join(ROOT, 'dist', 'renderer.js')))
    throw Error('dist/ is missing: run `npm run build` first. / dist/ yok: önce `npm run build` çalıştır.');
  // v0.9.9: never ship a dist/ built before the version was raised (v0.9.8 showed "v0.9.7 Beta")
  const label = /-/.test(pkg.version) ? 'v' + pkg.version.replace(/^(\d+\.\d+\.\d+)-([a-z]+).*$/i, (_, n, t) => n + ' ' + (t === 'rc' ? 'Release Candidate' : t[0].toUpperCase() + t.slice(1))) : 'v' + pkg.version + ' Stable';
  if (!fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8').includes('>' + label + '<'))
    throw Error('dist/ is older than package.json (' + label + '): run `npm run build` again.');
  for (const e of extra)
    if (!/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(e) || e.split('/').includes('..'))
      throw Error('Invalid --with path / Geçersiz --with yolu: ' + e);
  const files = new Map();
  // The installed 0.8.0 updater swaps whole top-level directories. Ship complete roots
  // even when --with names a child, so tools/download never replaces the other tools.
  for (const rel of replacementRoots([...BASE, ...extra])) collect(rel, files);
  // v0.9.5: transport the complete QS runtime under its own update root so old
  // updaters never remove tools/cursor, antigravity or whisper. At next launch
  // quickshare-runtime.cjs installs this directory into tools/quickshare.
  if (fs.existsSync(path.join(ROOT, 'app/files/quickshare-multidrop.cjs'))) {
    const qs = new Map();
    collect(path.join('tools', 'quickshare'), qs);
    if (!qs.has('tools/quickshare/python/python.exe') || !qs.has('tools/quickshare/bridge.py'))
      throw Error('Quick Share çalışma ortamı eksik; scripts/setup-quickshare.py çalıştırılmalı.');
    for (const [name, data] of qs) files.set('quickshare-tools/' + name.slice('tools/quickshare/'.length), data);
  }
  // v0.8.5: yt-dlp / FFmpeg for Charles Download. Updaters up to 0.8.4 replace whole top-level
  // folders, so the tools travel as download-tools/ and Charles moves them into tools/download
  // on its first start (app/modules/download/bridge.cjs → migrateTools).
  const toolDir = path.join(ROOT, 'tools', 'download');
  if (fs.existsSync(path.join(toolDir, 'yt-dlp.exe')) && fs.existsSync(path.join(toolDir, 'ffmpeg.exe')))
    for (const f of fs.readdirSync(toolDir).sort()) {
      const abs = path.join(toolDir, f);
      if (fs.statSync(abs).isFile() && /^(yt-dlp\.exe|ffmpeg\.exe|versions\.json)$/i.test(f)) files.set('download-tools/' + f, fs.readFileSync(abs));
    }
  else if (process.env.CHARLES_RELEASE_NEEDS_TOOLS === '1') throw Error('tools/download (yt-dlp.exe, ffmpeg.exe) missing.');
  const voice = 'app/voice/whisper-cpu/';
  const vad = files.get('app/voice/ggml-silero-v6.2.0.bin');
  if (!vad || !files.has('licenses/SILERO-VAD.txt') ||
      crypto.createHash('sha256').update(vad).digest('hex') !== '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987')
    throw Error('Missing or invalid Silero VAD model or license. Run npm run setup:voice.');
  for (const f of ['whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll']) {
    if (!files.has(voice + f)) throw Error('Missing CPU speech runtime: ' + f + '. Run npm run setup:voice.');
  }
  for (const f of files.keys()) {
    if (f.startsWith(voice) && !/^(whisper-cli\.exe|whisper\.dll|ggml(?:-base|-cpu-[a-z0-9]+)?\.dll)$/i.test(f.slice(voice.length)))
      throw Error('Unexpected file in CPU speech runtime: ' + f);
  }
  const piper = 'app/voice/piper/';
  if (!files.has('licenses/PIPER-LICENSE.txt')) throw Error('Missing licenses/PIPER-LICENSE.txt.');
  for (const f of [
    'piper.exe',
    'piper_phonemize.dll',
    'espeak-ng.dll',
    'onnxruntime.dll',
    'onnxruntime_providers_shared.dll',
    'models/tr_TR-cem-high.onnx',
    'models/tr_TR-cem-high.onnx.json',
    'models/en_US-john-medium.onnx',
    'models/en_US-john-medium.onnx.json',
  ]) {
    if (!files.has(piper + f)) throw Error('Missing Built-in Piper TTS asset: ' + f + '. Run npm run setup:voice.');
  }
  const piperChecksums = [
    ['models/tr_TR-cem-high.onnx', 'c4090e21a40edddb604eb7bc1083231970a90f24cbee5b0c75c819934c5fd7f4'],
    ['models/en_US-john-medium.onnx', '789c6c875726e627ddee93d51d8727859abe9c091c3d141591f4b83c2072e988'],
  ];
  for (const [relModel, expected] of piperChecksums) {
    if (crypto.createHash('sha256').update(files.get(piper + relModel)).digest('hex') !== expected) {
      throw Error('Built-in Piper model checksum mismatch: ' + relModel);
    }
  }
  if (!files.has('package.json')) throw Error('package.json missing / package.json yok');
  const entries = {};
  // stored without compression for files that are compressed already, deflate for the rest
  for (const [name, data] of files) entries[name] = [data, { level: /\.(png|jpe?g|webp|ico|mp3|ogg|wav|zip|woff2?|gz|onnx)$/i.test(name) ? 0 : name.startsWith('download-tools/') ? 1 : 6, mtime: new Date('2026-01-01T00:00:00Z') }];
  const zip = zipSync(entries);
  fs.mkdirSync(outDir, { recursive: true });
  const name = `charles-update-${pkg.version}.zip`;
  const zipPath = path.join(outDir, name);
  fs.writeFileSync(zipPath, zip);
  const hash = crypto.createHash('sha256').update(zip).digest('hex');
  fs.writeFileSync(zipPath + '.sha256', `${hash}  ${name}\n`);
  return { zipPath, shaPath: zipPath + '.sha256', hash, files: files.size, bytes: zip.length, version: pkg.version };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const extra = [];
  let outDir;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--with') extra.push(String(args[++i] || '').replace(/\\/g, '/').replace(/\/+$/, ''));
    else outDir = path.resolve(args[i]);
  }
  try {
    const r = pack({ outDir, extra });
    console.log(`${path.relative(process.cwd(), r.zipPath)}  (${r.files} files, ${(r.bytes / 1048576).toFixed(1)} MB)`);
    console.log(`SHA-256 ${r.hash}`);
    console.log('Upload both files to the GitHub release. / İki dosyayı da GitHub sürümüne yükle.');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

function replacementRoots(paths) {
  return [...new Set(paths.map(p => p.split('/')[0]))];
}

module.exports = { pack, BASE, SKIP, replacementRoots };
