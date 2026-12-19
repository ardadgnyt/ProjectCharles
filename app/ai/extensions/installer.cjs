'use strict';
// v1.1.8: Optional on-demand downloader & runtime manager for downloadable AI extensions.
//
// Downloads run ONLY when the user explicitly clicks "İndir" in Settings -> AI Eklentileri.
// Files live inside %APPDATA%\Charles\ai-tools\<id>\ and can be cleanly removed anytime.
// Every GitHub Release archive is verified over HTTPS with a strict byte limit, SHA-256
// checksum verification, and path-traversal-safe extraction.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { unzipSync } = require('fflate');

const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;
// Hashes are for the unmodified files in the npm typescript@5.9.3 tarball
// and the graphifyy 0.9.131 universal wheel published on PyPI.
const TS_VERSION = '5.9.3';
const TS_FILES = {
  'LICENSE.txt': 'a7d00bfd54525bc694b6e32f64c7ebcf5e6b7ae3657be5cc12767bce74654a47',
  'lib/typescript.js': '3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675',
};
const GRAPH_VERSION = '0.9.131';
const GRAPH_WHEEL = 'https://files.pythonhosted.org/packages/7e/e4/32c580eed5f1e4fc88eb69830201633c544d68852415542ba7c38bd689e7/graphifyy-0.9.131-py3-none-any.whl';
const GRAPH_SHA = '98e332a6fa186c24e631c084f8d3525c87f5d429b5f6cc6ccd168a04ab8b24b0';
const ALLOWED_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'files.pythonhosted.org',
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const RELEASES = {
  ast_grep: {
    api: 'https://api.github.com/repos/ast-grep/ast-grep/releases/latest',
    assetMatch: (name) => /^app-x86_64-pc-windows-msvc\.zip$/i.test(name),
    binaryMatch: (entry) => /(^|\/)(sg|ast-grep)\.exe$/i.test(entry),
    binaryName: 'sg.exe',
  },
  uv: {
    api: 'https://api.github.com/repos/astral-sh/uv/releases/latest',
    assetMatch: (name) => /^uv-x86_64-pc-windows-msvc\.zip$/i.test(name),
    binaryMatch: (entry) => /(^|\/)uv\.exe$/i.test(entry),
    binaryName: 'uv.exe',
  },
};

function isAllowedUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    return ALLOWED_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function safeEntryPath(entryName) {
  const norm = String(entryName || '').replace(/\\/g, '/');
  if (!norm || norm.startsWith('/') || /^[A-Za-z]:/.test(norm) || /[\0\r\n]/.test(norm)) return null;
  const parts = norm.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..')) return null;
  return parts.join('/');
}

function parseExpectedSha256(assetName, checksumText, githubDigest) {
  for (const line of String(checksumText || '').split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m && path.posix.basename(m[2].trim()) === assetName) return m[1].toLowerCase();
  }
  const d = /^sha256:([0-9a-f]{64})$/i.exec(String(githubDigest || '').trim());
  return d ? d[1].toLowerCase() : null;
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function dirSizeBytes(dir) {
  let total = 0;
  const walk = (d) => {
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {}
      }
    }
  };
  walk(dir);
  return total;
}

function runSubprocess(exe, args, { cwd, env, timeoutMs = 300000, onData = null, signal = null, spawnFn = spawn } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnFn(exe, args, {
        cwd,
        env: { ...process.env, ...(env || {}), NO_COLOR: '1' },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      return reject(e);
    }
    let out = '';
    let err = '';
    let settled = false;
    const finish = (error, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      if (error) reject(error);
      else resolve({ code, out, err });
    };
    const onAbort = () => {
      try {
        child.kill();
      } catch {}
      finish(Object.assign(Error('Kurulum iptal edildi.'), { name: 'AbortError' }));
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish(Error('Kurulum zaman aşımına uğradı.'));
    }, timeoutMs);
    child.stdout?.on('data', (chunk) => {
      const s = chunk.toString('utf8');
      if (out.length < 200000) out += s;
      onData?.(s);
    });
    child.stderr?.on('data', (chunk) => {
      const s = chunk.toString('utf8');
      if (err.length < 200000) err += s;
      onData?.(s);
    });
    child.on('error', (e) => finish(e));
    child.on('close', (code) => finish(null, code ?? 1));
  });
}

class AiExtensionInstaller extends EventEmitter {
  constructor(dataDir, { fetcher = globalThis.fetch, spawnFn = spawn, allowLocalMock = false } = {}) {
    super();
    this.root = path.join(dataDir, 'ai-tools');
    this.runtimeDir = path.join(this.root, '_runtime');
    this.fetcher = fetcher;
    this.spawnFn = spawnFn;
    this.allowLocalMock = allowLocalMock;
    this.activeJobs = new Map();
    fs.mkdirSync(this.root, { recursive: true });
  }

  toolDir(id) {
    if (!/^[a-z0-9_]+$/.test(String(id || ''))) throw Error('Geçersiz eklenti kimliği.');
    return path.join(this.root, id);
  }

  metaPath(id) {
    return path.join(this.toolDir(id), 'install.json');
  }

  readMeta(id) {
    try {
      return JSON.parse(fs.readFileSync(this.metaPath(id), 'utf8'));
    } catch {
      return null;
    }
  }

  emitProgress(id, stage, percent, message) {
    this.emit('progress', {
      id,
      stage,
      percent: Math.max(0, Math.min(100, Math.round(Number(percent) || 0))),
      message: String(message || ''),
    });
  }

  binaryPath(id) {
    if (id === 'ast_grep') {
      const p = path.join(this.toolDir('ast_grep'), 'sg.exe');
      return fs.existsSync(p) ? p : '';
    }
    if (id === 'graphify') {
      const candidates = [
        path.join(this.toolDir('graphify'), 'venv', 'Scripts', 'graphify.exe'),
        path.join(this.toolDir('graphify'), 'venv', 'bin', 'graphify'),
      ];
      for (const c of candidates) if (fs.existsSync(c)) return c;
      return '';
    }
    if (id === 'lsp_symbols') {
      const tsPkg = path.join(this.toolDir('lsp_symbols'), 'node_modules', 'typescript', 'lib', 'typescript.js');
      return fs.existsSync(tsPkg) ? tsPkg : '';
    }
    if (id === 'uv') {
      const p = path.join(this.runtimeDir, 'uv.exe');
      return fs.existsSync(p) ? p : '';
    }
    return '';
  }

  status(id) {
    const meta = this.readMeta(id);
    const bin = this.binaryPath(id);
    if (!bin) {
      return { installed: false, version: '', bytes: 0, path: '' };
    }
    return {
      installed: true,
      version: String(meta?.version || ''),
      bytes: Number(meta?.bytes) || dirSizeBytes(this.toolDir(id)),
      path: bin,
    };
  }

  async fetchChecked(url, { maxBytes = MAX_ARCHIVE_BYTES, onProgress = null, signal = null } = {}) {
    if (!this.allowLocalMock && !isAllowedUrl(url)) {
      throw Error('Güvenlik nedeniyle yalnızca resmî HTTPS indirme adreslerine izin verilir.');
    }
    let res;
    for (let hop = 0; hop <= 5; hop++) {
      res = await this.fetcher(url, {
        redirect: 'manual',
        signal,
        headers: { 'User-Agent': 'ProjectCharles/1.1.8', Accept: 'application/vnd.github+json, application/octet-stream, */*' },
      });
      if (![301, 302, 303, 307, 308].includes(res?.status)) break;
      await res.body?.cancel?.();
      const next = res.headers.get('location');
      if (!next) throw Error('Yönlendirme adresi eksik.');
      url = new URL(next, url).href;
      if (!this.allowLocalMock && !isAllowedUrl(url)) throw Error('Yönlendirilen indirme adresi izinli alan adları dışında.');
    }
    if (!res || !res.ok) throw Error(`İndirme başarısız oldu (HTTP ${res?.status || 'hata'}).`);
    if (res.url && !this.allowLocalMock && !isAllowedUrl(res.url)) {
      throw Error('Yönlendirilen indirme adresi izinli alan adları dışında.');
    }
    const total = Number(res.headers?.get?.('content-length') || 0);
    if (total > maxBytes) throw Error('İndirilecek dosya boyut sınırını aşıyor.');
    if (!res.body?.getReader) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) throw Error('İndirilecek dosya boyut sınırını aşıyor.');
      onProgress?.(buf.length, buf.length);
      return buf;
    }
    const reader = res.body.getReader();
    const parts = [];
    let received = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        if (received > maxBytes) {
          await reader.cancel();
          throw Error('İndirilecek dosya boyut sınırını aşıyor.');
        }
        parts.push(Buffer.from(value));
        onProgress?.(received, total || received);
      }
      return Buffer.concat(parts, received);
    } finally {
      reader.releaseLock();
    }
  }

  async downloadGitHubBinary(releaseKey, destDir, progressId, { signal = null, releaseApiOverride = null } = {}) {
    const spec = RELEASES[releaseKey];
    if (!spec) throw Error('Bilinmeyen indirme paketi.');
    this.emitProgress(progressId, 'checking', 8, 'Sürüm bilgisi kontrol ediliyor…');
    const relBuf = await this.fetchChecked(releaseApiOverride || spec.api, { maxBytes: 4 * 1024 * 1024, signal });
    const release = JSON.parse(relBuf.toString('utf8'));
    const assets = Array.isArray(release?.assets) ? release.assets : [];
    const asset = assets.find((a) => typeof a?.name === 'string' && spec.assetMatch(a.name));
    if (!asset?.browser_download_url) throw Error('Windows x64 paketi sürüm dosyalarında bulunamadı.');

    // Look for checksum asset or GitHub release asset digest
    let checksumText = '';
    const sumAsset = assets.find((a) => typeof a?.name === 'string' && /(sha256|checksum)/i.test(a.name) && (a.name.includes(asset.name) || /checksums?\.txt$/i.test(a.name)));
    if (sumAsset?.browser_download_url) {
      try {
        checksumText = (await this.fetchChecked(sumAsset.browser_download_url, { maxBytes: 512 * 1024, signal })).toString('utf8');
      } catch {}
    }
    const expected = parseExpectedSha256(asset.name, checksumText, asset.digest);
    if (!expected) {
      throw Error('SHA-256 doğrulama özeti bulunamadığı için indirme güvenlik amacıyla durduruldu.');
    }

    this.emitProgress(progressId, 'downloading', 20, `${asset.name} indiriliyor…`);
    const archive = await this.fetchChecked(asset.browser_download_url, {
      maxBytes: MAX_ARCHIVE_BYTES,
      signal,
      onProgress: (got, tot) => {
        const pct = tot ? 20 + Math.round((got / tot) * 55) : 45;
        this.emitProgress(progressId, 'downloading', pct, `${asset.name} indiriliyor…`);
      },
    });

    this.emitProgress(progressId, 'verifying', 80, 'SHA-256 bütünlüğü doğrulanıyor…');
    const actual = sha256Hex(archive);
    if (actual !== expected) {
      throw Error('İndirilen dosyanın SHA-256 doğrulaması başarısız oldu.');
    }

    this.emitProgress(progressId, 'extracting', 88, 'Dosya güvenle çıkarılıyor…');
    const entries = unzipSync(new Uint8Array(archive.buffer, archive.byteOffset, archive.length));
    let matchedName = null;
    for (const rawName of Object.keys(entries)) {
      const clean = safeEntryPath(rawName);
      if (!clean) throw Error('Arşivde güvenli olmayan dosya yolu tespit edildi.');
      if (!matchedName && spec.binaryMatch(clean)) matchedName = rawName;
    }
    if (!matchedName) throw Error('Beklenen yürütülebilir dosya arşiv içinde bulunamadı.');

    fs.mkdirSync(destDir, { recursive: true });
    const targetFile = path.join(destDir, spec.binaryName);
    const tmpFile = targetFile + '.tmp';
    fs.writeFileSync(tmpFile, Buffer.from(entries[matchedName]));
    fs.renameSync(tmpFile, targetFile);
    return {
      version: String(release.tag_name || release.name || '').replace(/^v/i, ''),
      binary: targetFile,
      sha256: actual,
      bytes: fs.statSync(targetFile).size,
    };
  }

  async ensureUv(progressId, { signal = null } = {}) {
    const existing = this.binaryPath('uv');
    if (existing) return existing;
    this.emitProgress(progressId, 'runtime', 10, 'İzole Python çalışma ortamı (uv) indiriliyor…');
    const res = await this.downloadGitHubBinary('uv', this.runtimeDir, progressId, { signal });
    return res.binary;
  }

  async install(id, { signal = null, releaseApiOverride = null } = {}) {
    if (this.activeJobs.has(id)) return this.activeJobs.get(id);
    const job = this._install(id, { signal, releaseApiOverride }).finally(() => {
      this.activeJobs.delete(id);
    });
    this.activeJobs.set(id, job);
    return job;
  }

  async _install(id, { signal = null, releaseApiOverride = null } = {}) {
    const dir = this.toolDir(id);
    try {
      if (id === 'ast_grep') {
        const res = await this.downloadGitHubBinary('ast_grep', dir, id, { signal, releaseApiOverride });
        const meta = { id, version: res.version, sha256: res.sha256, bytes: dirSizeBytes(dir), installedAt: Date.now() };
        fs.writeFileSync(this.metaPath(id), JSON.stringify(meta, null, 2));
        this.emitProgress(id, 'done', 100, 'Kurulum tamamlandı.');
        return this.status(id);
      }

      if (id === 'graphify') {
        const uv = await this.ensureUv(id, { signal });
        fs.mkdirSync(dir, { recursive: true });
        const venvDir = path.join(dir, 'venv');
        this.emitProgress(id, 'installing', 45, 'İzole Python ortamı hazırlanıyor…');
        const v1 = await runSubprocess(uv, ['venv', venvDir, '--python', '3.12', '--allow-existing'], {
          cwd: dir,
          signal,
          spawnFn: this.spawnFn,
        });
        if (v1.code !== 0) throw Error('İzole Python ortamı oluşturulamadı: ' + (v1.err || v1.out).slice(-240));
        this.emitProgress(id, 'installing', 70, 'Graphify paketi kuruluyor…');
        const wheel = path.join(dir, path.posix.basename(GRAPH_WHEEL));
        const bytes = await this.fetchChecked(GRAPH_WHEEL, { signal, maxBytes: 32 * 1024 * 1024 });
        if (sha256Hex(bytes) !== GRAPH_SHA) throw Error('Graphify SHA-256 doğrulaması başarısız oldu.');
        fs.writeFileSync(wheel, bytes);
        try {
          const v2 = await runSubprocess(uv, ['pip', 'install', '--python', path.join(venvDir, 'Scripts', 'python.exe'), wheel], {
            cwd: dir,
            signal,
            spawnFn: this.spawnFn,
          });
          if (v2.code !== 0 || !this.binaryPath(id)) throw Error('Graphify paketi kurulamadı: ' + (v2.err || v2.out).slice(-240));
        } finally {
          fs.rmSync(wheel, { force: true });
        }
        const meta = { id, version: GRAPH_VERSION, sha256: GRAPH_SHA, bytes: dirSizeBytes(dir), installedAt: Date.now() };
        fs.writeFileSync(this.metaPath(id), JSON.stringify(meta, null, 2));
        this.emitProgress(id, 'done', 100, 'Kurulum tamamlandı.');
        return this.status(id);
      }

      if (id === 'lsp_symbols') {
        // Only the standalone parser is used. No system npm or compiler CLI required.
        const dest = path.join(dir, 'node_modules', 'typescript');
        fs.mkdirSync(path.join(dest, 'lib'), { recursive: true });
        for (const [file, hash] of Object.entries(TS_FILES)) {
          const url = 'https://cdn.jsdelivr.net/npm/typescript@' + TS_VERSION + '/' + file;
          const data = await this.fetchChecked(url, {
            signal, maxBytes: 12 * 1024 * 1024,
            onProgress: (got, total) => this.emitProgress(id, 'downloading',
              file === 'LICENSE.txt' ? 5 : 10 + Math.min(80, Math.round(80 * got / (total || 9112572))),
              'Derin TypeScript/JS sembol motoru kuruluyor…'),
          });
          if (sha256Hex(data) !== hash) throw Error('TypeScript SHA-256 doğrulaması başarısız oldu.');
          const target = path.join(dest, file);
          fs.writeFileSync(target + '.tmp', data);
          fs.renameSync(target + '.tmp', target);
        }
        const meta = { id, version: TS_VERSION, sha256: TS_FILES['lib/typescript.js'], bytes: dirSizeBytes(dir), installedAt: Date.now() };
        fs.writeFileSync(this.metaPath(id), JSON.stringify(meta, null, 2));
        this.emitProgress(id, 'done', 100, 'Kurulum tamamlandı.');
        return this.status(id);
      }

      throw Error('Bu eklenti zaten yerleşik; ayrıca indirme gerekmiyor.');
    } catch (e) {
      this.emitProgress(id, 'error', 0, e?.message || 'Kurulum başarısız oldu.');
      throw e;
    }
  }

  uninstall(id) {
    const dir = this.toolDir(id);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
    return this.status(id);
  }
}

module.exports = {
  AiExtensionInstaller,
  isAllowedUrl,
  safeEntryPath,
  parseExpectedSha256,
  sha256Hex,
  RELEASES,
};
