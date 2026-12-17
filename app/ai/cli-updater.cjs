// v1.0.9 / v1.0.10: Automatic, SHA-512-verified CLI updater for bundled AI CLIs (OpenAI Codex, Claude Code).
//
// Why this exists:
// - `charles-update-*.zip` never ships `node_modules/` (hundreds of MB of binaries), so users who
//   update Charles through the in-app updater used to stay pinned on whatever `codex.exe` /
//   `claude.exe` originally came with their installer.
// - OpenAI's Codex backend filters newly released models by `minimal_client_version` (the binary's
//   own version), and Claude Code validates newer model IDs/flags in the CLI.
// - On every startup (and periodically while running), Charles checks npm's `latest` metadata for
//   each CLI. If a newer stable X.Y.Z version is available, Charles downloads the official Windows
//   tarball from `https://registry.npmjs.org/` (with safe redirect checks, HTTP Range resume across
//   restarts, and a per-chunk stall timeout), verifies its exact SHA-512 integrity hash, unpacks it
//   safely into `<userData>/providers/cli/<kind>/v-<version>/` (strict path/type/size checks, no
//   shell, no visible console window, EPERM/EBUSY retry for Windows Defender), validates the PE
//   header, and atomically updates `current.json`. `resolveCli()` always picks whichever executable
//   (managed vs bundled) has the higher semver, while still honoring `CHARLES_CODEX_EXE`.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const ALLOWED_HOST = 'registry.npmjs.org';
const PLAIN_SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const SAFE_VERSION_TAG = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9._-]+)?$/i;
const MAX_META_JSON_BYTES = 2 * 1024 * 1024;
const MAX_COMPRESSED_BYTES = 600 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 1024 * 1024 * 1024;
const MAX_FILES = 2000;
const MAX_TAR_META_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 5;
const DEFAULT_STALL_MS = 60 * 1000;
// In-memory only: avoids hammering npm within the same session, while a fresh restart always retries.
const IN_MEMORY_BACKOFF_MS = 5 * 60 * 1000;

const inFlight = new Map();
const recentFailures = new Map();

function parseSemver(v) {
  const m = PLAIN_SEMVER.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function winTriple(arch) {
  if (arch === 'x64') return 'x86_64-pc-windows-msvc';
  if (arch === 'arm64') return 'aarch64-pc-windows-msvc';
  return null;
}

function kindConfig(kind, arch = process.arch) {
  const triple = winTriple(arch);
  if (!triple) return null;
  if (kind === 'codex') {
    const optPkg = `@openai/codex-win32-${arch}`;
    return {
      kind: 'codex',
      metaPkg: '@openai/codex',
      optPkg,
      allowedPkgs: new Set(['@openai/codex', optPkg]),
      allowedTarballPrefix: '/@openai/',
      bundledPkgRel: path.join('node_modules', '@openai', 'codex', 'package.json'),
      bundledExeRel: path.join('node_modules', '@openai', `codex-win32-${arch}`, 'vendor', triple, 'bin', 'codex.exe'),
      tarExeRel: path.join('vendor', triple, 'bin', 'codex.exe'),
      fallbackPlatformSpec: (ver) => ({ pkg: '@openai/codex', ver: `${ver}-win32-${arch}` }),
    };
  }
  if (kind === 'claude') {
    const optPkg = `@anthropic-ai/claude-code-win32-${arch}`;
    return {
      kind: 'claude',
      metaPkg: '@anthropic-ai/claude-code',
      optPkg,
      allowedPkgs: new Set(['@anthropic-ai/claude-code', optPkg]),
      allowedTarballPrefix: '/@anthropic-ai/',
      bundledPkgRel: path.join('node_modules', '@anthropic-ai', 'claude-code', 'package.json'),
      bundledExeRel: path.join('node_modules', '@anthropic-ai', `claude-code-win32-${arch}`, 'claude.exe'),
      tarExeRel: 'claude.exe',
      fallbackPlatformSpec: (ver) => ({ pkg: optPkg, ver }),
    };
  }
  return null;
}

function isFile(file) {
  try {
    return !!file && fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function validPeHeader(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(4096);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      if (n < 64 || buf[0] !== 0x4d || buf[1] !== 0x5a) return false;
      const off = buf.readUInt32LE(0x3c);
      return off > 0 && off + 6 <= n && buf[off] === 0x50 && buf[off + 1] === 0x45 && buf[off + 2] === 0 && buf[off + 3] === 0;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function readBundledInfo(kind, root, arch = process.arch) {
  const cfg = kindConfig(kind, arch);
  if (!cfg || !root) return { version: null, exe: null };
  let version = null;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, cfg.bundledPkgRel), 'utf8'));
    if (parseSemver(pkg?.version)) version = pkg.version.trim();
  } catch {}
  const exe = path.join(root, cfg.bundledExeRel);
  return { version, exe: isFile(exe) ? exe : null };
}

function managedRoot(userData, kind) {
  if (!userData) return null;
  return path.join(userData, 'providers', 'cli', kind);
}

function isInsideDir(parent, target) {
  const base = path.resolve(parent);
  const full = path.resolve(target);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  return full.toLowerCase().startsWith(prefix.toLowerCase());
}

function readManagedInfo(kind, userData, arch = process.arch) {
  const dir = managedRoot(userData, kind);
  const cfg = kindConfig(kind, arch);
  if (!dir || !cfg) return { version: null, exe: null, dirName: null };
  try {
    const raw = fs.readFileSync(path.join(dir, 'current.json'), 'utf8');
    if (raw.length > 16384) return { version: null, exe: null, dirName: null };
    const data = JSON.parse(raw);
    const version = parseSemver(data?.version) ? String(data.version).trim() : null;
    if (!version) return { version: null, exe: null, dirName: null };
    if (data.arch && data.arch !== arch) return { version: null, exe: null, dirName: null };
    const exe = typeof data.exe === 'string' && path.isAbsolute(data.exe)
      ? path.resolve(data.exe)
      : path.resolve(dir, `v-${version}`, cfg.tarExeRel);
    if (!isInsideDir(dir, exe) || !isFile(exe)) return { version: null, exe: null, dirName: null };
    const rel = path.relative(dir, exe);
    const dirName = rel.split(/[\\/]/)[0] || `v-${version}`;
    return { version, exe, dirName };
  } catch {
    return { version: null, exe: null, dirName: null };
  }
}

/**
 * Picks the highest-version valid executable for `kind` ('codex' | 'claude') between the bundled
 * install under `root` and Charles' managed auto-updated copy under `userData/providers/cli/<kind>`.
 */
function resolveCli(kind, { root, userData = null, platform = process.platform, arch = process.arch } = {}) {
  if (platform !== 'win32') return { exe: null, version: null, source: 'unsupported' };
  const bundled = readBundledInfo(kind, root, arch);
  const managed = readManagedInfo(kind, userData, arch);
  if (managed.exe && (!bundled.exe || compareSemver(managed.version, bundled.version) > 0)) {
    return { exe: managed.exe, version: managed.version, source: 'managed', dirName: managed.dirName };
  }
  if (bundled.exe) {
    return { exe: bundled.exe, version: bundled.version, source: 'bundled', dirName: null };
  }
  if (managed.exe) {
    return { exe: managed.exe, version: managed.version, source: 'managed', dirName: managed.dirName };
  }
  return { exe: null, version: null, source: 'missing', dirName: null };
}

function assertAllowedNpmUrl(rawUrl, requiredPrefix = '/') {
  let u;
  try {
    u = new URL(String(rawUrl || ''));
  } catch {
    throw new Error('Geçersiz paket adresi.');
  }
  if (u.protocol !== 'https:' || u.hostname !== ALLOWED_HOST || u.username || u.password || u.port) {
    throw new Error('Yalnızca resmi npm kayıt adresi kabul edilir.');
  }
  if (!u.pathname.startsWith(requiredPrefix)) {
    throw new Error('Beklenmeyen paket yolu.');
  }
  return u.href;
}

function resolvePlatformSpec(cfg, meta, latestVersion) {
  const raw = meta?.optionalDependencies?.[cfg.optPkg];
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const alias = /^npm:(@[a-z0-9._-]+\/[a-z0-9._-]+)@([0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9._-]+)?)$/i.exec(trimmed);
    if (alias && cfg.allowedPkgs.has(alias[1]) && SAFE_VERSION_TAG.test(alias[2])) {
      return { pkg: alias[1], ver: alias[2] };
    }
    if (SAFE_VERSION_TAG.test(trimmed) && cfg.allowedPkgs.has(cfg.optPkg)) {
      return { pkg: cfg.optPkg, ver: trimmed };
    }
  }
  return cfg.fallbackPlatformSpec(latestVersion);
}

function parseIntegrity(integrity) {
  const m = /^sha512-([A-Za-z0-9+/=]{80,100})$/.exec(String(integrity || '').trim());
  if (!m) throw new Error('Paket SHA-512 doğrulama bilgisi eksik.');
  const expected = Buffer.from(m[1], 'base64');
  if (expected.length !== 64) throw new Error('Geçersiz SHA-512 doğrulama uzunluğu.');
  return expected;
}

function sha512File(file) {
  const hash = crypto.createHash('sha512');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest();
}

async function fetchSafe(url, { requiredPrefix = '/', headers = {}, fetchImpl, signal } = {}) {
  let current = assertAllowedNpmUrl(url, requiredPrefix);
  let res = null;
  for (let hop = 0; ; hop++) {
    res = await fetchImpl(current, {
      headers,
      redirect: 'manual',
      signal,
    });
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    if (hop >= MAX_REDIRECTS) throw new Error('Çok fazla yönlendirme.');
    const loc = res.headers?.get?.('location') || '';
    const next = new URL(loc, current).toString();
    current = assertAllowedNpmUrl(next, requiredPrefix);
    try {
      await res.body?.cancel?.();
    } catch {}
  }
  if (res.type === 'opaqueredirect' || res.status === 0) {
    res = await fetchImpl(current, { headers, redirect: 'follow', signal });
  }
  if (res.url) assertAllowedNpmUrl(res.url, requiredPrefix);
  return res;
}

async function fetchJson(url, fetchImpl, timeoutMs = 20000) {
  const res = await fetchSafe(url, {
    requiredPrefix: '/',
    headers: { accept: 'application/json', 'user-agent': 'ProjectCharles-CLIUpdater' },
    fetchImpl,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_META_JSON_BYTES) throw new Error('Metadata çok büyük.');
  return JSON.parse(text);
}

/**
 * Downloads `url` into `partFile` with HTTP Range resume across restarts and a per-chunk stall
 * timeout. Verifies exact SHA-512 of the completed file before returning. Keeps `partFile` on
 * transient network interruptions so the next launch resumes; deletes `partFile` on hash mismatch.
 */
async function downloadAndVerify(
  url,
  requiredPrefix,
  expectedSha512,
  partFile,
  fetchImpl,
  { stallMs = DEFAULT_STALL_MS, onNote = () => {} } = {},
) {
  assertAllowedNpmUrl(url, requiredPrefix);

  // If a prior run already finished downloading this exact tarball, reuse it after SHA-512 check.
  let existingSize = 0;
  try {
    const st = fs.statSync(partFile);
    if (st.isFile() && st.size > 0 && st.size <= MAX_COMPRESSED_BYTES) {
      const digest = sha512File(partFile);
      if (crypto.timingSafeEqual(digest, expectedSha512)) {
        onNote(`reused verified tarball (${st.size} B)`);
        return { bytes: st.size, resumed: true, reused: true };
      }
      existingSize = st.size;
    } else if (st.isFile() && st.size > MAX_COMPRESSED_BYTES) {
      fs.rmSync(partFile, { force: true });
    }
  } catch {}

  const runDownload = async (resumeFrom) => {
    const controller = new AbortController();
    let stallTimer = setTimeout(() => controller.abort(new Error('İndirme zaman aşımına uğradı.')), stallMs);
    const bumpStall = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => controller.abort(new Error('İndirme zaman aşımına uğradı.')), stallMs);
    };
    const headers = { 'user-agent': 'ProjectCharles-CLIUpdater' };
    if (resumeFrom > 0) headers.range = `bytes=${resumeFrom}-`;

    try {
      const res = await fetchSafe(url, {
        requiredPrefix,
        headers,
        fetchImpl,
        signal: controller.signal,
      });

      if (res.status === 416 && resumeFrom > 0) {
        try {
          await res.body?.cancel?.();
        } catch {}
        fs.rmSync(partFile, { force: true });
        return { retryFromZero: true };
      }
      if (!res.ok && res.status !== 206) throw new Error(`Tarball HTTP ${res.status}`);
      if (!res.body) throw new Error('Boş indirme akışı.');

      let append = false;
      if (res.status === 206 && resumeFrom > 0) {
        const cr = String(res.headers?.get?.('content-range') || '');
        if (!cr || cr.startsWith(`bytes ${resumeFrom}-`)) {
          append = true;
          onNote(`resuming download from ${resumeFrom} B`);
        }
      }

      const cl = Number(res.headers?.get?.('content-length') || 0);
      if (cl > 0 && (append ? resumeFrom + cl : cl) > MAX_COMPRESSED_BYTES) {
        throw new Error('Paket boyutu sınırı aşıldı.');
      }

      let total = append ? resumeFrom : 0;
      const fd = fs.openSync(partFile, append ? 'a' : 'w');
      try {
        if (typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bumpStall();
            const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
            total += buf.length;
            if (total > MAX_COMPRESSED_BYTES) {
              try {
                await reader.cancel();
              } catch {}
              throw new Error('Paket boyutu sınırı aşıldı.');
            }
            fs.writeSync(fd, buf);
          }
        } else {
          for await (const chunk of res.body) {
            bumpStall();
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            total += buf.length;
            if (total > MAX_COMPRESSED_BYTES) throw new Error('Paket boyutu sınırı aşıldı.');
            fs.writeSync(fd, buf);
          }
        }
      } finally {
        fs.closeSync(fd);
      }
      return { retryFromZero: false, bytes: total, resumed: append };
    } finally {
      clearTimeout(stallTimer);
    }
  };

  let dl = await runDownload(existingSize);
  if (dl.retryFromZero) {
    dl = await runDownload(0);
  }

  const actual = sha512File(partFile);
  if (!crypto.timingSafeEqual(actual, expectedSha512)) {
    try {
      fs.rmSync(partFile, { force: true });
    } catch {}
    throw new Error('SHA-512 doğrulaması başarısız.');
  }
  return { bytes: dl.bytes, resumed: dl.resumed, reused: false };
}

// ── Streaming, hardened USTAR/PAX/GNU-LongName .tgz extractor ─────────────────────────────────────
function readString(buf, start, len) {
  let end = start;
  const max = start + len;
  while (end < max && buf[end] !== 0) end++;
  return buf.toString('utf8', start, end);
}

function readTarSize(buf, start, len) {
  if (buf[start] & 0x80) {
    let val = BigInt(buf[start] & 0x7f);
    for (let i = start + 1; i < start + len; i++) {
      val = (val << 8n) | BigInt(buf[i]);
    }
    const num = Number(val);
    if (!Number.isSafeInteger(num) || num < 0) throw new Error('Geçersiz tar boyutu.');
    return num;
  }
  const raw = readString(buf, start, len).trim();
  if (!raw) return 0;
  if (!/^[0-7]+$/.test(raw)) throw new Error('Geçersiz sekizlik tar boyutu.');
  const num = parseInt(raw, 8);
  if (!Number.isSafeInteger(num) || num < 0) throw new Error('Geçersiz tar boyutu.');
  return num;
}

function parsePaxRecords(buf) {
  const out = {};
  let i = 0;
  while (i < buf.length) {
    const sp = buf.indexOf(0x20, i);
    if (sp <= i) break;
    const recLen = parseInt(buf.toString('ascii', i, sp), 10);
    if (!Number.isFinite(recLen) || recLen <= 0 || i + recLen > buf.length) break;
    const body = buf.toString('utf8', sp + 1, i + recLen).replace(/\n$/, '');
    const eq = body.indexOf('=');
    if (eq > 0) out[body.slice(0, eq)] = body.slice(eq + 1);
    i += recLen;
  }
  return out;
}

function sanitizeTarPath(rawName, destDir) {
  let s = String(rawName || '').replace(/\0+$/, '');
  if (!s || /[\x00-\x1f]/.test(s)) throw new Error('Güvensiz arşiv yolu.');
  s = s.replace(/\\/g, '/');
  if (s.startsWith('/') || s.includes(':')) throw new Error(`Güvensiz arşiv yolu: ${s.slice(0, 80)}`);
  while (s.startsWith('./')) s = s.slice(2);
  if (s === 'package' || s === 'package/') return null;
  if (s.startsWith('package/')) s = s.slice('package/'.length);
  s = s.replace(/\/+$/, '');
  if (!s) return null;
  const parts = s.split('/');
  for (const part of parts) {
    if (!part || part === '.' || part === '..') throw new Error(`Güvensiz arşiv yolu: ${s.slice(0, 80)}`);
  }
  const target = path.resolve(destDir, ...parts);
  if (!isInsideDir(destDir, target)) throw new Error(`Güvensiz arşiv yolu: ${s.slice(0, 80)}`);
  return target;
}

function waitDrain(stream) {
  return new Promise((resolve, reject) => {
    const onDrain = () => {
      stream.off('error', onErr);
      resolve();
    };
    const onErr = (err) => {
      stream.off('drain', onDrain);
      reject(err);
    };
    stream.once('drain', onDrain);
    stream.once('error', onErr);
  });
}

async function extractTgzSafe(tgzFile, destDir, { maxFiles = MAX_FILES, maxUnpackedBytes = MAX_UNPACKED_BYTES } = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  const gunzip = zlib.createGunzip();
  const src = fs.createReadStream(tgzFile);
  src.on('error', (err) => gunzip.destroy(err));
  src.pipe(gunzip);

  let carry = Buffer.alloc(0);
  let state = 'header';
  let remaining = 0;
  let padAfter = 0;
  let metaKind = '';
  let metaChunks = [];
  let outStream = null;
  let nextPax = null;
  let nextLongName = null;
  let zeroBlocks = 0;
  let fileCount = 0;
  let unpackedBytes = 0;

  const closeOut = () =>
    new Promise((resolve, reject) => {
      if (!outStream) return resolve();
      const s = outStream;
      outStream = null;
      const onDone = () => {
        s.off('error', onErr);
        resolve();
      };
      const onErr = (err) => {
        s.off('finish', onDone);
        reject(err);
      };
      s.once('error', onErr);
      s.end(onDone);
    });

  const writeOut = async (slice) => {
    if (!outStream.write(slice)) {
      await waitDrain(outStream);
    }
  };

  try {
    for await (const rawChunk of gunzip) {
      if (state === 'done') continue;
      let buf = carry.length ? Buffer.concat([carry, rawChunk]) : rawChunk;
      carry = Buffer.alloc(0);
      let off = 0;

      while (off < buf.length && state !== 'done') {
        if (state === 'header') {
          if (buf.length - off < 512) {
            carry = buf.subarray(off);
            break;
          }
          const hdr = buf.subarray(off, off + 512);
          off += 512;

          let allZero = true;
          for (let i = 0; i < 512; i++) {
            if (hdr[i] !== 0) {
              allZero = false;
              break;
            }
          }
          if (allZero) {
            zeroBlocks++;
            if (zeroBlocks >= 2) state = 'done';
            continue;
          }
          zeroBlocks = 0;

          const type = String.fromCharCode(hdr[156]);
          let size = readTarSize(hdr, 124, 12);
          const prefix = readString(hdr, 345, 155);
          const baseName = readString(hdr, 0, 100);
          let name = prefix ? `${prefix}/${baseName}` : baseName;

          if (type === 'x' || type === 'L') {
            if (size > MAX_TAR_META_BYTES) throw new Error('Tar üstbilgi sınırı aşıldı.');
            metaKind = type;
            metaChunks = [];
            remaining = size;
            padAfter = (512 - (size % 512)) % 512;
            state = remaining > 0 ? 'meta' : padAfter > 0 ? 'pad' : 'header';
            continue;
          }
          if (type === 'g') {
            remaining = size;
            padAfter = (512 - (size % 512)) % 512;
            state = remaining > 0 ? 'skip' : padAfter > 0 ? 'pad' : 'header';
            continue;
          }

          if (nextLongName !== null) {
            name = nextLongName;
            nextLongName = null;
          }
          if (nextPax !== null) {
            if (typeof nextPax.path === 'string' && nextPax.path) name = nextPax.path;
            if (typeof nextPax.size === 'string' && /^\d+$/.test(nextPax.size)) {
              const pSize = Number(nextPax.size);
              if (!Number.isSafeInteger(pSize) || pSize < 0) throw new Error('Geçersiz PAX boyutu.');
              size = pSize;
            }
            nextPax = null;
          }

          const isFileType = type === '0' || type === '\0';
          const isDirType = type === '5';
          if (!isFileType && !isDirType) {
            throw new Error(`İzin verilmeyen tar kayıt türü: ${type}`);
          }

          const target = sanitizeTarPath(name, destDir);
          padAfter = (512 - (size % 512)) % 512;

          if (isDirType) {
            if (target) fs.mkdirSync(target, { recursive: true });
            remaining = size;
            state = remaining > 0 ? 'skip' : padAfter > 0 ? 'pad' : 'header';
            continue;
          }

          fileCount++;
          if (fileCount > maxFiles) throw new Error('Arşiv dosya sayısı sınırı aşıldı.');
          unpackedBytes += size;
          if (unpackedBytes > maxUnpackedBytes) throw new Error('Açılan arşiv boyutu sınırı aşıldı.');

          if (!target) {
            remaining = size;
            state = remaining > 0 ? 'skip' : padAfter > 0 ? 'pad' : 'header';
            continue;
          }

          fs.mkdirSync(path.dirname(target), { recursive: true });
          outStream = fs.createWriteStream(target);
          remaining = size;
          if (remaining === 0) {
            await closeOut();
            state = padAfter > 0 ? 'pad' : 'header';
          } else {
            state = 'file';
          }
          continue;
        }

        if (state === 'file') {
          const take = Math.min(remaining, buf.length - off);
          await writeOut(buf.subarray(off, off + take));
          off += take;
          remaining -= take;
          if (remaining === 0) {
            await closeOut();
            state = padAfter > 0 ? 'pad' : 'header';
          }
          continue;
        }

        if (state === 'meta') {
          const take = Math.min(remaining, buf.length - off);
          metaChunks.push(Buffer.from(buf.subarray(off, off + take)));
          off += take;
          remaining -= take;
          if (remaining === 0) {
            const metaBuf = Buffer.concat(metaChunks);
            metaChunks = [];
            if (metaKind === 'x') nextPax = parsePaxRecords(metaBuf);
            else if (metaKind === 'L') nextLongName = metaBuf.toString('utf8').replace(/\0+$/, '');
            state = padAfter > 0 ? 'pad' : 'header';
          }
          continue;
        }

        if (state === 'skip') {
          const take = Math.min(remaining, buf.length - off);
          off += take;
          remaining -= take;
          if (remaining === 0) state = padAfter > 0 ? 'pad' : 'header';
          continue;
        }

        if (state === 'pad') {
          const take = Math.min(padAfter, buf.length - off);
          off += take;
          padAfter -= take;
          if (padAfter === 0) state = 'header';
          continue;
        }
      }
    }
    await closeOut();
    if (state === 'file' || state === 'meta' || remaining > 0) {
      throw new Error('Arşiv beklenmedik biçimde sonlandı.');
    }
    return { files: fileCount, bytes: unpackedBytes };
  } catch (e) {
    src.destroy();
    gunzip.destroy();
    if (outStream) outStream.destroy();
    throw e;
  }
}

async function renameWithRetry(src, dest, { tries = 15, delayMs = 300 } = {}) {
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(src, dest);
      return;
    } catch (e) {
      if (i >= tries - 1 || !['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) throw e;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    try {
      fs.rmSync(file, { force: true });
    } catch {}
    fs.renameSync(tmp, file);
  }
}

function cleanupOldVersions(baseDir, keepDirName, keepPartName = '') {
  try {
    for (const entry of fs.readdirSync(baseDir)) {
      if (entry === keepDirName || entry === keepPartName || entry === 'current.json' || entry === 'state.json') continue;
      if (entry.startsWith('v-') || entry.startsWith('.tmp-') || entry.endsWith('.tgz') || entry.endsWith('.tgz.part')) {
        try {
          fs.rmSync(path.join(baseDir, entry), { recursive: true, force: true });
        } catch {}
      }
    }
  } catch {}
}

function appendLog(userData, line, logFn = null) {
  const stamped = new Date().toISOString() + ' ' + line;
  try {
    if (typeof logFn === 'function') {
      logFn(stamped);
      return;
    }
    if (!userData) return;
    const dir = path.join(userData, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'cli-update.log'), stamped + '\n');
  } catch {}
}

function describeError(e) {
  const parts = [String(e?.message || e)];
  const code = e?.cause?.code || e?.code;
  if (code && !parts[0].includes(String(code))) parts.push(`code=${code}`);
  return parts.join(' ').slice(0, 220);
}

/**
 * Checks npm for a newer stable Windows CLI package for `kind` ('codex' | 'claude').
 * Downloads (resuming across restarts), SHA-512 verifies, extracts safely into
 * `<userData>/providers/cli/<kind>/v-<ver>`, validates PE header, retries rename on Defender locks,
 * and atomically updates `current.json`.
 */
async function checkAndUpdate(
  kind,
  {
    root,
    userData,
    platform = process.platform,
    arch = process.arch,
    isBusy = () => false,
    fetchImpl = globalThis.fetch,
    now = Date.now(),
    force = false,
    log = null,
    verifyPe = true,
    stallMs = DEFAULT_STALL_MS,
  } = {},
) {
  if (platform !== 'win32') return { ok: false, skipped: 'unsupported-platform' };
  const cfg = kindConfig(kind, arch);
  if (!cfg) return { ok: false, skipped: 'unknown-kind' };
  if (!userData) return { ok: false, skipped: 'no-userdata' };
  if (typeof fetchImpl !== 'function') return { ok: false, skipped: 'no-fetch' };

  const lockKey = `${path.resolve(userData)}:${kind}`;
  if (inFlight.has(lockKey)) return { ok: false, skipped: 'running' };

  const task = (async () => {
    const baseDir = managedRoot(userData, kind);
    const stateFile = path.join(baseDir, 'state.json');
    let state = {};
    try {
      state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {};
    } catch {}

    const active = resolveCli(kind, { root, userData, platform, arch });
    let meta;
    try {
      meta = await fetchJson(`https://${ALLOWED_HOST}/${cfg.metaPkg}/latest`, fetchImpl, 20000);
    } catch (e) {
      const msg = describeError(e);
      appendLog(userData, `${kind} check failed: ${msg}`, log);
      return { ok: false, error: msg };
    }

    const latestVersion = parseSemver(meta?.version) ? String(meta.version).trim() : null;
    if (!latestVersion) {
      return { ok: false, skipped: 'non-stable-version' };
    }

    if (active.version && compareSemver(latestVersion, active.version) <= 0) {
      cleanupOldVersions(baseDir, active.source === 'managed' ? active.dirName : '');
      return { ok: true, updated: false, version: active.version, latest: latestVersion };
    }

    const memFail = recentFailures.get(lockKey);
    if (!force && memFail && memFail.version === latestVersion && now - memFail.at < IN_MEMORY_BACKOFF_MS) {
      return { ok: false, skipped: 'backoff', latest: latestVersion };
    }

    if (isBusy()) {
      return { ok: false, skipped: 'busy', latest: latestVersion };
    }

    const stamp = `${process.pid}-${now}`;
    const stageDir = path.join(baseDir, `.tmp-stage-${stamp}`);
    const partName = `pkg-${latestVersion}.tgz.part`;
    const partFile = path.join(baseDir, partName);
    let finalDir = path.join(baseDir, `v-${latestVersion}`);
    fs.mkdirSync(baseDir, { recursive: true });
    // Remove stale downloads for older versions before starting this version.
    cleanupOldVersions(baseDir, active.source === 'managed' ? active.dirName : '', partName);

    let extractedOk = false;
    try {
      const plat = resolvePlatformSpec(cfg, meta, latestVersion);
      if (!cfg.allowedPkgs.has(plat.pkg)) throw new Error('İzin verilmeyen platform paketi.');
      const platMeta = await fetchJson(`https://${ALLOWED_HOST}/${plat.pkg}/${plat.ver}`, fetchImpl, 20000);
      const tarballUrl = assertAllowedNpmUrl(platMeta?.dist?.tarball, cfg.allowedTarballPrefix);
      const expectedSha512 = parseIntegrity(platMeta?.dist?.integrity);

      await downloadAndVerify(tarballUrl, cfg.allowedTarballPrefix, expectedSha512, partFile, fetchImpl, {
        stallMs,
        onNote: (note) => appendLog(userData, `${kind} ${latestVersion}: ${note}`, log),
      });
      if (isBusy()) return { ok: false, skipped: 'busy', latest: latestVersion };

      await extractTgzSafe(partFile, stageDir);
      const stagedExe = path.join(stageDir, cfg.tarExeRel);
      if (!isFile(stagedExe)) throw new Error(`Beklenen dosya arşivde bulunamadı: ${cfg.tarExeRel}`);
      if (verifyPe && !validPeHeader(stagedExe)) throw new Error('Çıkarılan program geçerli bir Windows PE dosyası değil.');

      if (fs.existsSync(finalDir)) {
        try {
          fs.rmSync(finalDir, { recursive: true, force: true });
        } catch {}
      }
      if (fs.existsSync(finalDir)) {
        finalDir = path.join(baseDir, `v-${latestVersion}-${now}`);
      }
      await renameWithRetry(stageDir, finalDir);

      const finalExe = path.join(finalDir, cfg.tarExeRel);
      if (!isFile(finalExe)) throw new Error('Güncellenen program dosyası doğrulanamadı.');

      writeJsonAtomic(path.join(baseDir, 'current.json'), {
        kind,
        version: latestVersion,
        arch,
        exe: finalExe,
        updatedAt: now,
      });
      extractedOk = true;
      recentFailures.delete(lockKey);
      writeJsonAtomic(stateFile, { lastOkVersion: latestVersion, lastOkAt: now });
      cleanupOldVersions(baseDir, path.basename(finalDir));
      appendLog(userData, `${kind} updated ${active.version || 'none'} -> ${latestVersion}`, log);
      return { ok: true, updated: true, previous: active.version, version: latestVersion, exe: finalExe };
    } catch (e) {
      const msg = describeError(e);
      recentFailures.set(lockKey, { version: latestVersion, at: now });
      appendLog(userData, `${kind} update ${latestVersion} failed: ${msg}`, log);
      try {
        writeJsonAtomic(stateFile, { ...state, failedVersion: latestVersion, failedAt: now, lastError: msg });
      } catch {}
      return { ok: false, error: msg, latest: latestVersion };
    } finally {
      if (extractedOk) {
        try {
          fs.rmSync(partFile, { force: true });
        } catch {}
      }
      try {
        fs.rmSync(stageDir, { recursive: true, force: true });
      } catch {}
    }
  })();

  inFlight.set(lockKey, task);
  try {
    return await task;
  } finally {
    inFlight.delete(lockKey);
  }
}

function clearBackoff() {
  recentFailures.clear();
}

module.exports = {
  ALLOWED_HOST,
  parseSemver,
  compareSemver,
  resolveCli,
  checkAndUpdate,
  extractTgzSafe,
  validPeHeader,
  assertAllowedNpmUrl,
  sanitizeTarPath,
  parseIntegrity,
  renameWithRetry,
  clearBackoff,
};
