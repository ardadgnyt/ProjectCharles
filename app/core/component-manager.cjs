// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// v1.3.0: Ayarlar → "İsteğe bağlı bileşenler". One list of the large parts of Charles, with their real size on
// disk, and a download / remove button only where that is safe.
//
// What is in the list, and why (checked against the repository, v1.3.0):
// - AI extensions ast-grep, Graphify, Derin sembol motoru (app/ai/extensions/installer.cjs): downloaded on a click
//   into %APPDATA%\Charles\ai-tools\<id>, over HTTPS from fixed hosts, with a size limit and SHA-256 (the TypeScript
//   files and the Graphify wheel have fixed hashes; ast-grep and uv take the SHA-256 GitHub publishes for the
//   release asset). Download goes through that installer; removal through this file.
// - uv (ai-tools\_runtime): comes with Graphify; removable, not downloadable on its own.
// - Local models + llama.cpp (app/ai/local-models.cjs): every file has a fixed URL, size and SHA-256 there, but a
//   model is chosen and downloaded on its own card (Ayarlar → AI Modelleri). Removal goes through LocalModels, which
//   refuses a model that is answering.
// - Managed Codex / Claude Code (app/ai/cli-updater.cjs, providers\cli): Charles keeps them current by itself and
//   would download them again at the next start, so they are shown but not removable here.
// - WhatsApp gateway (app/plugins/whatsapp-live.cjs, whatsapp\gateway): the gateway runs in that folder and keeps the
//   linked WhatsApp session there, so removing it would unlink the account. Shown, removed only from its own card.
// - Voice (app/voice/whisper-cpu, app/voice/piper, models\) and the download tools (tools\download): part of the
//   install. scripts/package.py and scripts/release-pack.cjs refuse to build without them, so they are shown with
//   their size and never removed.
//
// Components of the generic kind (`source: { url, sha256, bytes, hosts }`) are downloaded by this file itself:
// HTTPS only, the catalogue's fixed URL and hosts only (redirects too), a size limit, SHA-256 over the whole file,
// resumable from a .part file of the same source, and installed with one rename from a staging folder. No entry of
// the v1.3.0 catalogue has such a source: none has a URL / hash / size proven in this repository, so none is offered
// for download that way. A component without a verified source is never downloadable.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const ID_RE = /^[a-z0-9_]{1,40}$/;
const MAX_REDIRECTS = 5;
const STATE_FILE = 'components-state.json';

/** Bytes of a file or folder; links and junctions are not followed. */
function dirSizeBytes(target) {
  if (!target) return 0;
  let total = 0;
  const walk = (p) => {
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      return;
    }
    if (st.isSymbolicLink()) return;
    if (st.isFile()) {
      total += st.size;
      return;
    }
    if (!st.isDirectory()) return;
    let entries = [];
    try {
      entries = fs.readdirSync(p);
    } catch {
      return;
    }
    for (const e of entries) walk(path.join(p, e));
  };
  walk(target);
  return total;
}

/** The same without blocking the main process (Graphify's venv holds thousands of files). */
async function dirSize(target) {
  if (!target) return 0;
  let st;
  try {
    st = await fs.promises.lstat(target);
  } catch {
    return 0;
  }
  if (st.isSymbolicLink()) return 0;
  if (st.isFile()) return st.size;
  if (!st.isDirectory()) return 0;
  let entries = [];
  try {
    entries = await fs.promises.readdir(target);
  } catch {
    return 0;
  }
  let total = 0;
  for (const e of entries) total += await dirSize(path.join(target, e));
  return total;
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
}

/**
 * kind:
 *  'ai-extension'  download through AiExtensionInstaller, removal here (folder ai-tools\<extId>)
 *  'folder'        a folder of %APPDATA%\Charles (dir), removable when `removable`
 *  'local-models'  LocalModels: removal per model, download on its own card
 *  'install'       parts of the installation folder (rootDirs), size only
 *  'fixed'         generic download from `source` (none in v1.3.0, see above)
 */
const CATALOG = Object.freeze([
  {
    id: 'ast_grep',
    kind: 'ai-extension',
    extId: 'ast_grep',
    name: 'ast-grep',
    purpose: 'Kodda yapısal arama yapan AI eklentisi.',
    downloadable: true,
    removable: true,
  },
  {
    id: 'graphify',
    kind: 'ai-extension',
    extId: 'graphify',
    name: 'Graphify',
    purpose: 'Projeden bilgi grafiği çıkaran AI eklentisi; kendi Python ortamını kurar.',
    downloadable: true,
    removable: true,
  },
  {
    id: 'lsp_symbols',
    kind: 'ai-extension',
    extId: 'lsp_symbols',
    name: 'Derin sembol motoru',
    purpose: 'TypeScript ve JavaScript sembollerini izleyen AI eklentisi.',
    downloadable: true,
    removable: true,
  },
  {
    id: 'uv_runtime',
    kind: 'folder',
    dir: ['ai-tools', '_runtime'],
    base: ['ai-tools'],
    name: 'uv',
    purpose: 'Graphify kurulurken kullanılan Python ortamı aracı.',
    downloadable: false,
    downloadNote: 'Graphify ile birlikte iner.',
    removable: true,
    busyWith: ['graphify'],
  },
  {
    id: 'local_models',
    kind: 'local-models',
    dir: ['local-models'],
    name: 'Yerel modeller ve llama.cpp',
    purpose: 'Bu bilgisayarda çalışan modeller ve onları çalıştıran llama.cpp.',
    downloadable: false,
    downloadNote: 'Modeller “Sansürsüz yerel modeller” kartından tek tek indirilir.',
    removable: true,
  },
  {
    id: 'managed_cli',
    kind: 'folder',
    dir: ['providers', 'cli'],
    name: 'Güncel Codex ve Claude Code',
    purpose: 'Charles’ın kendiliğinden güncel tuttuğu Codex ve Claude Code kopyaları.',
    downloadable: false,
    removable: false,
    removeNote: 'Charles bunları kendisi günceller; silinirse bir sonraki açılışta yeniden iner.',
  },
  {
    id: 'whatsapp_gateway',
    kind: 'folder',
    dir: ['whatsapp', 'gateway'],
    name: 'WhatsApp ağ geçidi',
    purpose: 'WhatsApp mesajlarını Charles’a getiren yerel ağ geçidi.',
    downloadable: false,
    downloadNote: 'WhatsApp kartından kurulur.',
    removable: false,
    removeNote: 'Bağlı WhatsApp oturumu da bu klasörde; yalnızca WhatsApp kartından kaldırılır.',
  },
  {
    id: 'voice',
    kind: 'install',
    rootDirs: [['app', 'voice', 'whisper-cpu'], ['app', 'voice', 'piper'], ['models']],
    name: 'Ses motorları',
    purpose: 'Whisper konuşma tanıma, Piper sesleri ve konuşma modelleri.',
    downloadable: false,
    removable: false,
    removeNote: 'Kurulumun parçası; kurulum ve güncelleme paketleri bu dosyalar olmadan oluşturulmaz.',
  },
  {
    id: 'download_tools',
    kind: 'install',
    rootDirs: [['tools', 'download']],
    name: 'yt-dlp ve FFmpeg',
    purpose: 'Charles Download ve dönüştürücünün kullandığı araçlar.',
    downloadable: false,
    removable: false,
    removeNote: 'Kurulumun parçası; güncellemeyle birlikte gelir.',
  },
]);

function sameSource(a, b) {
  return !!a && !!b && a.url === b.url && a.sha256 === b.sha256 && Number(a.bytes) === Number(b.bytes);
}

/** A generic source is verified only with an https URL, a 64-hex SHA-256, a positive size and its hosts. */
function verifiedSource(source) {
  if (!source || typeof source !== 'object') return false;
  if (!/^[0-9a-f]{64}$/.test(String(source.sha256 || ''))) return false;
  if (/^0+$/.test(source.sha256)) return false;
  if (!(Number.isSafeInteger(source.bytes) && source.bytes > 0)) return false;
  if (!Array.isArray(source.hosts) || !source.hosts.length) return false;
  return hostAllowed(source.url, source.hosts);
}

function hostAllowed(rawUrl, hosts) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    return hosts.some((x) => (x.startsWith('.') ? h.endsWith(x) && h.length > x.length : h === x));
  } catch {
    return false;
  }
}

const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Is `target` strictly inside `base` (no traversal), as written? */
function inside(base, target) {
  const rel = path.relative(base, target);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

class ComponentManager extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.userData   %APPDATA%\Charles
   * @param {string} [o.root]     the installation folder (sizes of its parts only)
   * @param {object} [o.aiExtInstaller]  AiExtensionInstaller
   * @param {object} [o.localModels]     LocalModels (agent.providers.local)
   * @param {(id: string) => boolean} [o.inUse]  extra "is it running" check of the host
   * @param {Function} [o.fetcher]  fetch (tests)
   * @param {object[]} [o.catalog]  another catalogue (tests)
   * Events: 'progress' { id, stage, percent, message }, 'changed' { id }.
   */
  constructor({ root = '', userData, aiExtInstaller = null, localModels = null, inUse = null, fetcher = globalThis.fetch, catalog = CATALOG } = {}) {
    super();
    if (!userData) throw Error('userData klasörü gerekli.');
    this.root = root ? path.resolve(root) : '';
    this.userData = path.resolve(userData);
    this.aiExtInstaller = aiExtInstaller;
    this.localModels = localModels;
    this.inUseHook = typeof inUse === 'function' ? inUse : null;
    this.fetcher = fetcher;
    this.catalog = catalog;
    for (const c of catalog) if (!ID_RE.test(c.id)) throw Error('Geçersiz bileşen kimliği: ' + c.id);
    this.home = path.join(this.userData, 'components');
    this.jobs = new Map(); // id → promise (install or remove)
    this.progress = new Map(); // id → the last progress event
    if (aiExtInstaller?.on) {
      aiExtInstaller.on('progress', (ev) => {
        const spec = this.catalog.find((c) => c.extId && c.extId === ev?.id);
        if (spec) this.report(spec.id, ev.stage, ev.percent, ev.message);
      });
    }
    this.recover();
  }

  spec(id) {
    const spec = this.catalog.find((c) => c.id === String(id || ''));
    if (!spec) throw Error('Bilinmeyen isteğe bağlı bileşen.');
    return spec;
  }

  report(id, stage, percent, message) {
    const ev = { id, stage: String(stage || ''), percent: Math.max(0, Math.min(100, Math.round(Number(percent) || 0))), message: String(message || '') };
    if (stage === 'done' || stage === 'error') this.progress.delete(id);
    else this.progress.set(id, ev);
    this.emit('progress', ev);
  }

  // ── where things are ────────────────────────────────────────────────────────────────────
  /** The folder that may be removed, and the allowlisted folder it must stay inside. */
  folderOf(spec) {
    if (spec.kind === 'ai-extension') return { dir: path.join(this.userData, 'ai-tools', spec.extId), base: path.join(this.userData, 'ai-tools') };
    if (spec.kind === 'fixed') return { dir: path.join(this.home, spec.id), base: this.home };
    if (spec.dir) return { dir: path.join(this.userData, ...spec.dir), base: path.join(this.userData, ...(spec.base || spec.dir.slice(0, -1))) };
    return null;
  }

  pathsOf(spec) {
    if (spec.kind === 'install') return this.root ? spec.rootDirs.map((p) => path.join(this.root, ...p)) : [];
    const f = this.folderOf(spec);
    return f ? [f.dir] : [];
  }

  // ── state ───────────────────────────────────────────────────────────────────────────────
  busy(spec) {
    if (this.jobs.has(spec.id)) return 'job';
    if (spec.kind === 'ai-extension' && this.aiExtInstaller?.activeJobs?.has?.(spec.extId)) return 'job';
    for (const other of spec.busyWith || []) {
      const o = this.catalog.find((c) => c.id === other);
      if (o && this.busy(o)) return 'job';
    }
    if (spec.kind === 'local-models' && (this.localModels?.jobs?.size || this.localModels?.users)) return 'in-use';
    if (this.inUseHook) {
      try {
        if (this.inUseHook(spec.id)) return 'in-use';
      } catch {}
    }
    return '';
  }

  async status(id) {
    const spec = this.spec(id);
    const paths = this.pathsOf(spec);
    let bytes = 0;
    for (const p of paths) bytes += await dirSize(p);
    let installed = bytes > 0;
    let version = '';
    if (spec.kind === 'ai-extension' && this.aiExtInstaller) {
      try {
        const st = this.aiExtInstaller.status(spec.extId);
        installed = !!st.installed;
        version = String(st.version || '');
      } catch {}
    } else if (spec.kind === 'local-models' && this.localModels) {
      try {
        const ready = this.localModels.ready ? this.localModels.ready() : [];
        installed = ready.length > 0;
      } catch {}
    } else if (spec.kind === 'fixed') {
      const meta = this.readMeta(spec.id);
      installed = !!meta && bytes > 0;
      version = String(meta?.version || '');
    }
    const busy = this.busy(spec);
    const partial = spec.kind === 'fixed' ? this.partBytes(spec) : 0;
    const downloadable = spec.kind === 'fixed' ? verifiedSource(spec.source) : !!spec.downloadable && (spec.kind !== 'ai-extension' || !!this.aiExtInstaller);
    const removable = !!spec.removable && (spec.kind !== 'local-models' || !!this.localModels);
    return {
      id: spec.id,
      name: spec.name,
      purpose: spec.purpose,
      kind: spec.kind,
      state: busy === 'job' ? 'busy' : installed ? 'installed' : bytes > 0 || partial > 0 ? 'partial' : 'missing',
      inUse: busy === 'in-use',
      bytes,
      sizeText: formatBytes(bytes),
      version,
      downloadable,
      downloadNote: spec.downloadNote || '',
      removable,
      removeNote: spec.removeNote || '',
      downloadBytes: spec.kind === 'fixed' && verifiedSource(spec.source) ? spec.source.bytes : null,
      progress: this.progress.get(spec.id) || null,
    };
  }

  async list() {
    const items = [];
    for (const spec of this.catalog) items.push(await this.status(spec.id));
    return { items, totalBytes: items.reduce((s, i) => s + i.bytes, 0) };
  }

  // ── install ─────────────────────────────────────────────────────────────────────────────
  async install(id, opts = {}) {
    const spec = this.spec(id);
    if (this.busy(spec)) return Promise.reject(Error('Bu bileşenle ilgili bir işlem zaten sürüyor.'));
    let work;
    if (spec.kind === 'ai-extension') {
      if (!this.aiExtInstaller) return Promise.reject(Error('AI eklenti kurucusu hazır değil.'));
      work = async () => {
        await this.aiExtInstaller.install(spec.extId, { signal: opts.signal || null });
      };
    } else if (spec.kind === 'fixed') {
      if (!verifiedSource(spec.source)) return Promise.reject(Error('Bu bileşenin doğrulanmış bir indirme kaynağı yok.'));
      work = () => this.installFixed(spec, opts);
    } else {
      return Promise.reject(Error(spec.downloadNote || 'Bu bileşen buradan indirilemez.'));
    }
    return this.run(spec, work);
  }

  async run(spec, work) {
    const job = (async () => {
      try {
        await work();
      } finally {
        this.jobs.delete(spec.id);
        this.progress.delete(spec.id);
        this.emit('changed', { id: spec.id });
      }
      return this.status(spec.id);
    })();
    this.jobs.set(spec.id, job);
    return job;
  }

  metaPath(id) {
    return path.join(this.home, id, 'component.json');
  }
  readMeta(id) {
    try {
      return JSON.parse(fs.readFileSync(this.metaPath(id), 'utf8'));
    } catch {
      return null;
    }
  }
  partFile(spec) {
    return path.join(this.home, '.partial', spec.id + '.part');
  }
  partBytes(spec) {
    try {
      return fs.statSync(this.partFile(spec)).size;
    } catch {
      return 0;
    }
  }

  async installFixed(spec, { signal = null } = {}) {
    const src = spec.source;
    const file = path.basename(String(spec.file || new URL(src.url).pathname.split('/').pop() || spec.id));
    if (!file || file === '.' || file === '..') throw Error('Geçersiz bileşen dosya adı.');
    fs.mkdirSync(path.join(this.home, '.partial'), { recursive: true });
    const part = this.partFile(spec);
    await this.fetchToPart(spec, part, signal);
    this.report(spec.id, 'verifying', 92, 'SHA-256 doğrulanıyor…');
    const hash = await new Promise((resolve, reject) => {
      const h = crypto.createHash('sha256');
      fs.createReadStream(part)
        .on('data', (d) => h.update(d))
        .on('error', reject)
        .on('end', () => resolve(h.digest('hex')));
    });
    if (hash !== src.sha256) {
      fs.rmSync(part, { force: true });
      fs.rmSync(part + '.json', { force: true });
      throw Error('İndirilen dosyanın SHA-256 doğrulaması başarısız oldu.');
    }
    this.report(spec.id, 'installing', 96, 'Kuruluyor…');
    const stage = path.join(this.home, `.stage-${spec.id}`);
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    fs.renameSync(part, path.join(stage, file));
    fs.rmSync(part + '.json', { force: true });
    fs.writeFileSync(path.join(stage, 'component.json'), JSON.stringify({ id: spec.id, version: String(spec.version || ''), sha256: src.sha256, bytes: src.bytes, file, installedAt: Date.now() }, null, 2));
    this.swapIn(spec, stage);
    this.report(spec.id, 'done', 100, 'Kurulum tamamlandı.');
  }

  /** Staging → target with one rename; an old copy goes aside first and comes back if the rename fails. */
  swapIn(spec, stage) {
    const target = path.join(this.home, spec.id);
    let aside = '';
    if (fs.existsSync(target)) {
      this.assertSafe(target, this.home);
      aside = path.join(this.home, `.trash-swap-${spec.id}-${crypto.randomBytes(4).toString('hex')}`);
      fs.renameSync(target, aside);
    }
    try {
      fs.renameSync(stage, target);
    } catch (e) {
      if (aside) fs.renameSync(aside, target);
      throw e;
    }
    if (aside) this.dropTrash(aside);
  }

  /** One file to <id>.part: resumes a .part of the same source, otherwise starts again. */
  async fetchToPart(spec, part, signal) {
    const src = spec.source;
    const metaFile = part + '.json';
    let have = 0;
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      if (sameSource(meta, src)) have = fs.statSync(part).size;
    } catch {}
    if (have > src.bytes) have = 0;
    if (!have) {
      fs.rmSync(part, { force: true });
      fs.writeFileSync(metaFile, JSON.stringify({ url: src.url, sha256: src.sha256, bytes: src.bytes }));
    }
    if (have === src.bytes) return;
    let url = src.url;
    let res;
    for (let hop = 0; ; hop++) {
      if (!hostAllowed(url, src.hosts)) throw Error('Güvenlik nedeniyle yalnızca katalogdaki HTTPS adreslerine izin verilir.');
      res = await this.fetcher(url, { redirect: 'manual', signal, headers: { 'User-Agent': 'ProjectCharles', ...(have ? { Range: `bytes=${have}-` } : {}) } });
      if (![301, 302, 303, 307, 308].includes(res?.status)) break;
      await res.body?.cancel?.();
      if (hop >= MAX_REDIRECTS) throw Error('Çok fazla yönlendirme.');
      const next = res.headers?.get?.('location');
      if (!next) throw Error('Yönlendirme adresi eksik.');
      url = new URL(next, url).href;
    }
    if (have && res.status === 206) {
      const range = /^bytes (\d+)-/.exec(String(res.headers?.get?.('content-range') || ''));
      if (!range || Number(range[1]) !== have) {
        await res.body?.cancel?.();
        fs.rmSync(part, { force: true });
        throw Error('Sunucu kaldığı yerden devam etmeyi doğru yanıtlamadı; indirme baştan başlayacak.');
      }
    } else if (res.status === 200) {
      if (have) fs.rmSync(part, { force: true });
      have = 0;
    } else {
      await res?.body?.cancel?.();
      throw Error('İndirme başarısız oldu. Sunucu dosyayı vermedi.');
    }
    const length = Number(res.headers?.get?.('content-length') || 0);
    if (length && have + length !== src.bytes) {
      await res.body?.cancel?.();
      throw Error('Sunucunun bildirdiği boyut katalogdakiyle aynı değil.');
    }
    const out = fs.openSync(part, have ? 'a' : 'w');
    let got = have;
    try {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (got > src.bytes) {
          await reader.cancel();
          throw Error('İndirilen dosya beklenenden büyük.');
        }
        fs.writeSync(out, Buffer.from(value.buffer, value.byteOffset, value.length));
        this.report(spec.id, 'downloading', Math.round((got / src.bytes) * 90), 'İndiriliyor…');
      }
      fs.fsyncSync(out);
    } catch (e) {
      fs.closeSync(out);
      if (got > src.bytes) {
        fs.rmSync(part, { force: true });
        fs.rmSync(metaFile, { force: true });
      }
      throw e;
    }
    fs.closeSync(out);
    if (got !== src.bytes) throw Error('İndirme yarım kaldı; yeniden denenince kaldığı yerden devam eder.');
  }

  // ── remove ──────────────────────────────────────────────────────────────────────────────
  async remove(id) {
    const spec = this.spec(id);
    if (!spec.removable) return Promise.reject(Error(spec.removeNote || 'Bu bileşen buradan kaldırılamaz.'));
    const busy = this.busy(spec);
    if (busy === 'job') return Promise.reject(Error('Bu bileşenle ilgili bir işlem zaten sürüyor.'));
    if (busy === 'in-use') return Promise.reject(Error('Bileşen şu anda kullanılıyor. İş bitince yeniden dene.'));
    if (spec.kind === 'local-models') {
      if (!this.localModels) return Promise.reject(Error('Yerel modeller hazır değil.'));
      return this.run(spec, async () => {
        const lm = this.localModels;
        for (const m of lm.models || []) {
          if (lm.arrived(m) > 0) await lm.remove(m.id);
        }
        this.report(spec.id, 'done', 100, 'Kaldırıldı.');
      });
    }
    const f = this.folderOf(spec);
    if (!f) return Promise.reject(Error('Bu bileşen buradan kaldırılamaz.'));
    return this.run(spec, async () => {
      await this.removeFolder(f.dir, f.base);
      if (spec.kind === 'fixed') {
        fs.rmSync(this.partFile(spec), { force: true });
        fs.rmSync(this.partFile(spec) + '.json', { force: true });
      }
      this.report(spec.id, 'done', 100, 'Kaldırıldı.');
    });
  }

  /**
   * Throws unless `target` is strictly inside `base`, `base` inside %APPDATA%\Charles, and no part of the way
   * (base included) is a link or junction: what is removed is exactly the folder that was named.
   */
  assertSafe(target, base) {
    const t = path.resolve(target);
    const b = path.resolve(base);
    if (!(same(b, this.userData) || inside(this.userData, b)) || !inside(b, t)) throw Error('Güvenli olmayan bileşen yolu reddedildi.');
    let p = this.userData;
    for (const seg of path.relative(this.userData, t).split(path.sep)) {
      p = path.join(p, seg);
      let st;
      try {
        st = fs.lstatSync(p);
      } catch {
        return false; // not there: nothing to remove
      }
      if (st.isSymbolicLink()) throw Error('Bağlantı (junction/symlink) içeren bileşen yolu reddedildi.');
    }
    const real = fs.realpathSync.native(t);
    const realHome = fs.realpathSync.native(this.userData);
    if (!same(real, path.join(realHome, path.relative(this.userData, t)))) throw Error('Güvenli olmayan bileşen yolu reddedildi.');
    return true;
  }

  /** Renames the folder aside first (fails cleanly while a file in it is open), then deletes the copy. */
  async removeFolder(dir, base) {
    if (!this.assertSafe(dir, base)) return;
    const aside = path.join(base, `.trash-remove-${path.basename(dir)}-${crypto.randomBytes(4).toString('hex')}`);
    try {
      fs.renameSync(dir, aside);
    } catch (e) {
      if (['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) throw Error('Bileşenin bir dosyası şu anda açık. Kullanan işlem bitince yeniden dene.');
      throw e;
    }
    await this.dropTrash(aside);
  }

  /** Without blocking the main process: Graphify's Python environment holds thousands of files. */
  async dropTrash(dir) {
    try {
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // left for recover() at the next start
    }
  }

  /**
   * After a crash: staging folders go, a copy set aside by a removal goes, a copy set aside by an install whose
   * new folder never arrived comes back. .part files stay, so the next download goes on from there.
   */
  recover() {
    const drops = [];
    const bases = new Set([this.home, path.join(this.userData, 'ai-tools')]);
    for (const spec of this.catalog) {
      const f = spec.removable ? this.folderOf(spec) : null;
      if (f && inside(this.userData, f.base)) bases.add(f.base);
    }
    for (const base of bases) {
      let names = [];
      try {
        names = fs.readdirSync(base);
      } catch {
        continue;
      }
      for (const name of names) {
        const full = path.join(base, name);
        try {
          if (fs.lstatSync(full).isSymbolicLink()) continue;
          const swap = /^\.trash-swap-([a-z0-9_]+)-[0-9a-f]{8}$/.exec(name);
          if (/^\.stage-[a-z0-9_]+$/.test(name) || /^\.trash-remove-.+-[0-9a-f]{8}$/.test(name)) drops.push(this.dropTrash(full));
          else if (swap) {
            const target = path.join(base, swap[1]);
            if (fs.existsSync(target)) drops.push(this.dropTrash(full));
            else fs.renameSync(full, target);
          }
        } catch {}
      }
    }
    this.recovering = Promise.all(drops);
  }
}

module.exports = { CATALOG, ComponentManager, dirSizeBytes, dirSize, formatBytes, verifiedSource, hostAllowed };
