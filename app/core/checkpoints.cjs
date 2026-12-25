// v1.3.0: Shadow Checkpoints — undo for file changes the AI made in folders that are not Git repositories.
//
// The AI connections (Claude CLI, Antigravity CLI, Codex) write files themselves and Charles hears about
// a step only through item events, often after the write. So a light baseline of the working folder(s)
// is taken at turn start (content-addressed blobs, sha256) and compared after every finished step.
// A file Charles could not back up (too large, excluded, locked, over the totals) is never claimed as
// restorable; without a complete baseline an unknown file is never called "created", so a restore can
// never delete it.
'use strict';
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { readStore, writeStore } = require('./store.cjs');
const { blockedWorkspace } = require('./explicit-workspace.cjs');

const MB = 1024 * 1024;
const DEFAULT_LIMITS = {
  fileBytes: 5 * MB,
  maxFiles: 4000,
  totalBytes: 150 * MB,
  // entries listed per folder (protected or not) before the baseline counts as incomplete
  maxEntries: 50000,
  scanMs: 20000,
  concurrency: 4,
  // a prune after a turn ends, at most every 10 minutes
  autoPrune: true,
};
const DEFAULT_SETTINGS = { enabled: true, maxMB: 500, maxDays: 14 };
const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  '.next',
  '.nuxt',
  '.turbo',
  '.parcel-cache',
  '.gradle',
  'target',
]);
const ID_RE = /^cp-[a-z0-9]+-[a-f0-9]{8}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const TEMP_RE = /^\.charles-restore-[a-f0-9]+\.tmp$/;
const RETRY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const win = process.platform === 'win32';
const key = (p) => (win ? p.toLowerCase() : p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = () => new Promise((r) => setImmediate(r));

/** Runs fn over items with at most n at a time. */
async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (i < items.length) {
      const k = i++;
      await fn(items[k], k);
    }
  });
  await Promise.all(workers);
}

async function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      return await fsp.rename(from, to);
    } catch (e) {
      if (i >= 4 || !RETRY.has(e?.code)) throw e;
      await sleep(25 * (i + 1));
    }
  }
}

async function writeJsonAtomic(file, value) {
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(value), 'utf8');
  try {
    await renameRetry(tmp, file);
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {});
    throw e;
  }
}

/** true when `child` is `parent` or inside it (both resolved). */
function inside(parent, child, allowEqual = true) {
  const a = key(path.resolve(parent)).replace(/[\\/]+$/, '');
  const b = key(path.resolve(child)).replace(/[\\/]+$/, '');
  if (a === b) return allowEqual;
  return b.startsWith(a + path.sep) || (win && b.startsWith(a + '/'));
}

function validMeta(m) {
  return (
    m &&
    typeof m === 'object' &&
    typeof m.id === 'string' &&
    ID_RE.test(m.id) &&
    typeof m.chatId === 'string' &&
    Array.isArray(m.dirs) &&
    m.dirs.every((d) => typeof d === 'string') &&
    Array.isArray(m.files) &&
    m.files.every((f) => f && typeof f.path === 'string' && ['modified', 'created', 'deleted'].includes(f.change))
  );
}

function summary(m) {
  return {
    id: m.id,
    timestamp: m.timestamp,
    chatId: m.chatId,
    turnId: m.turnId ?? null,
    stepId: m.stepId ?? null,
    operationType: m.operationType || '',
    label: m.label || '',
    dirs: [...m.dirs],
    count: m.files.length,
    restorable: m.files.filter((f) => f.restorable).length,
    restored: !!m.restored,
    restoredAt: m.restoredAt || null,
    undoId: m.undoId || null,
    undoOf: m.undoOf || null,
    files: m.files.map((f) => ({ path: f.path, change: f.change, restorable: !!f.restorable, size: f.size ?? 0 })),
  };
}

class CheckpointStore {
  constructor({ userData, limits = {}, onChange = null, now = null, env = process.env } = {}) {
    if (!userData) throw Error('CheckpointStore: userData gerekli');
    this.userData = path.resolve(userData);
    this.root = path.join(this.userData, 'checkpoints');
    this.blobDir = path.join(this.root, 'blobs');
    this.metaDir = path.join(this.root, 'meta');
    this.settingsFile = path.join(this.root, 'settings.json');
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.onChange = typeof onChange === 'function' ? onChange : null;
    this.now = typeof now === 'function' ? now : Date.now;
    this.env = env;
    /** id -> metadata */
    this.metas = new Map();
    this.loaded = null;
    /** chatId\0turnId -> turn state */
    this.turns = new Map();
    /** path key -> { size, mtimeMs, hash }: unchanged files of an earlier baseline are not read again */
    this.known = new Map();
    this.restoring = Promise.resolve();
    /** blobs chosen by a running scan or restore but not yet named by a turn or a record: gc keeps them */
    this.pins = new Set();
    this.holders = 0;
    this.lastPrune = 0;
    this._settings = null;
  }

  /** Runs fn while everything it pins stays safe from gc. */
  async hold(fn) {
    this.holders++;
    try {
      return await fn();
    } finally {
      if (--this.holders === 0) this.pins.clear();
    }
  }

  // ── storage ────────────────────────────────────────────────────────────────────────────────────
  load() {
    if (!this.loaded) this.loaded = this._load();
    return this.loaded;
  }
  async _load() {
    await fsp.mkdir(this.metaDir, { recursive: true });
    await fsp.mkdir(this.blobDir, { recursive: true });
    let names = [];
    try {
      names = await fsp.readdir(this.metaDir);
    } catch {}
    for (const name of names) {
      const file = path.join(this.metaDir, name);
      if (name.endsWith('.tmp')) {
        await fsp.unlink(file).catch(() => {});
        continue;
      }
      if (!name.endsWith('.json')) continue;
      try {
        const m = JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
        if (!validMeta(m) || m.id + '.json' !== name) throw Error('invalid');
        this.metas.set(m.id, m);
      } catch {
        // a broken record is kept aside, never used and never fatal
        await renameRetry(file, file + '.corrupt-' + this.now()).catch(() => {});
      }
    }
  }
  blobPath(hash) {
    if (!HASH_RE.test(String(hash || ''))) throw Error('Geçersiz yedek kimliği');
    return path.join(this.blobDir, hash.slice(0, 2), hash);
  }
  async hasBlob(hash) {
    if (!hash || !HASH_RE.test(hash)) return false;
    try {
      await fsp.access(this.blobPath(hash));
      return true;
    } catch {
      return false;
    }
  }
  async storeBuffer(buf) {
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    const file = this.blobPath(hash);
    this.pins.add(hash);
    if (await this.hasBlob(hash)) return hash;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
    await fsp.writeFile(tmp, buf);
    try {
      await renameRetry(tmp, file);
    } catch (e) {
      await fsp.unlink(tmp).catch(() => {});
      if (!(await this.hasBlob(hash))) throw e;
    }
    return hash;
  }
  async saveMeta(m) {
    await fsp.mkdir(this.metaDir, { recursive: true });
    await writeJsonAtomic(path.join(this.metaDir, m.id + '.json'), m);
    this.metas.set(m.id, m);
  }
  async dropMeta(id) {
    this.metas.delete(id);
    await fsp.unlink(path.join(this.metaDir, id + '.json')).catch(() => {});
  }
  newId() {
    return 'cp-' + Math.max(0, Math.floor(this.now())).toString(36) + '-' + crypto.randomBytes(4).toString('hex');
  }
  emit(m) {
    try {
      this.onChange?.({ chatId: m.chatId, checkpoint: summary(m) });
    } catch {}
  }

  // ── settings ───────────────────────────────────────────────────────────────────────────────────
  getSettings() {
    if (!this._settings) {
      let v = null;
      try {
        v = readStore(this.settingsFile).value;
      } catch {}
      this._settings = CheckpointStore.validSettings(v || {});
    }
    return { ...this._settings };
  }
  setSettings(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Geçersiz ayar');
    const next = CheckpointStore.validSettings({ ...this.getSettings(), ...value });
    writeStore(this.settingsFile, next);
    this._settings = next;
    return { ...next };
  }
  static validSettings(v) {
    const int = (x, min, max, d) => {
      const n = Math.round(Number(x));
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
    };
    return {
      enabled: typeof v.enabled === 'boolean' ? v.enabled : DEFAULT_SETTINGS.enabled,
      maxMB: int(v.maxMB, 50, 20000, DEFAULT_SETTINGS.maxMB),
      maxDays: int(v.maxDays, 1, 365, DEFAULT_SETTINGS.maxDays),
    };
  }

  // ── folders ────────────────────────────────────────────────────────────────────────────────────
  /** true when dir or one of its parents holds .git (a folder, or a file for worktrees/submodules). */
  isGitFolder(dir) {
    let d = path.resolve(String(dir || ''));
    for (let i = 0; i < 64; i++) {
      if (fs.existsSync(path.join(d, '.git'))) return true;
      const up = path.dirname(d);
      if (up === d) return false;
      d = up;
    }
    return false;
  }
  /** The folders a turn may watch: existing, real, not Git, not a root, system or Charles folder, not nested. */
  async eligibleDirs(dirs) {
    const out = [];
    for (const raw of (Array.isArray(dirs) ? dirs : [dirs]).slice(0, 12)) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      let real;
      try {
        const abs = path.resolve(raw);
        const st = await fsp.lstat(abs);
        if (!st.isDirectory() || st.isSymbolicLink()) continue;
        real = await fsp.realpath(abs);
      } catch {
        continue;
      }
      if (path.parse(real).root === real || path.parse(real).root === real + path.sep) continue;
      if (blockedWorkspace(real, { env: this.env, userData: this.userData })) continue;
      if (inside(this.userData, real) || inside(real, this.userData)) continue;
      if (this.isGitFolder(real)) continue;
      out.push(real);
    }
    // a folder inside another one adds nothing
    return out.filter((d, i) => !out.some((o, j) => j !== i && (inside(o, d, false) || (key(o) === key(d) && j < i))));
  }

  /**
   * Lists one folder (never following links) and gives every file a hash where it can be backed up.
   * prev: the earlier state of this folder (its hashes are reused for unchanged files).
   */
  async scan(dir, prev, deadline) {
    const L = this.limits;
    const files = new Map();
    const dirs = new Set();
    let complete = true;
    let seen = 0;
    const listed = [];
    const stack = [''];
    while (stack.length) {
      if (Date.now() > deadline || seen > L.maxEntries) {
        complete = false;
        break;
      }
      const rel = stack.pop();
      let entries;
      try {
        entries = await fsp.readdir(path.join(dir, rel), { withFileTypes: true });
      } catch (e) {
        // a folder that vanished is simply gone; one we may not read leaves the picture incomplete
        if (e?.code !== 'ENOENT') complete = false;
        continue;
      }
      for (const ent of entries) {
        if (++seen % 200 === 0) await tick();
        const r = rel ? path.join(rel, ent.name) : ent.name;
        if (ent.isSymbolicLink()) continue; // links and junctions are never followed nor claimed
        if (ent.isDirectory()) {
          if (EXCLUDED_DIRS.has(ent.name.toLowerCase())) continue;
          dirs.add(r);
          stack.push(r);
        } else if (ent.isFile()) {
          if (TEMP_RE.test(ent.name)) continue;
          listed.push(r);
        }
      }
    }
    // 1) sizes and times (vanished files drop out)
    const stats = new Array(listed.length);
    await pool(listed, L.concurrency, async (r, i) => {
      try {
        const st = await fsp.lstat(path.join(dir, r));
        if (st.isFile()) stats[i] = st;
      } catch {}
    });
    // 2) which files fit the totals, decided in a fixed order so two scans agree: files already
    // protected in the previous state first, then the listing order
    const order = listed.map((_, i) => i).filter((i) => stats[i]);
    order.sort((a, b) => (prev?.get(listed[b])?.hash ? 1 : 0) - (prev?.get(listed[a])?.hash ? 1 : 0) || a - b);
    let budgetFiles = 0;
    let budgetBytes = 0;
    const toHash = [];
    for (const i of order) {
      const r = listed[i];
      const st = stats[i];
      const entry = { size: st.size, mtimeMs: st.mtimeMs, hash: null, reason: null };
      files.set(r, entry);
      if (st.size > L.fileBytes) entry.reason = 'too-large';
      else if (budgetFiles + 1 > L.maxFiles || budgetBytes + st.size > L.totalBytes) entry.reason = 'limit';
      else {
        budgetFiles++;
        budgetBytes += st.size;
        toHash.push(r);
      }
    }
    // 3) hashes: reused for unchanged files, read and kept as blobs for the others
    await pool(toHash, L.concurrency, async (r) => {
      const abs = path.join(dir, r);
      const entry = files.get(r);
      if (Date.now() > deadline) return void (entry.reason = 'timeout');
      const before = prev?.get(r);
      const cached = before?.hash ? before : this.known.get(key(abs));
      const same = cached && cached.hash && cached.size === entry.size && cached.mtimeMs === entry.mtimeMs;
      if (same) this.pins.add(cached.hash);
      if (same && (cached === before || (await this.hasBlob(cached.hash)))) {
        entry.hash = cached.hash;
        return;
      }
      try {
        const buf = await fsp.readFile(abs);
        entry.size = buf.length;
        entry.hash = await this.storeBuffer(buf);
        if (this.known.size > 200000) this.known.clear();
        this.known.set(key(abs), { size: entry.size, mtimeMs: entry.mtimeMs, hash: entry.hash });
      } catch (e) {
        if (e?.code === 'ENOENT') files.delete(r);
        else entry.reason = 'locked';
      }
    });
    return { files, dirs, complete };
  }

  // ── turns ──────────────────────────────────────────────────────────────────────────────────────
  turnKey(chatId, turnId) {
    return String(chatId) + '\0' + String(turnId);
  }
  /** Takes the baseline of every eligible folder. Returns { dirs, complete } or null when nothing is watched. */
  async beginTurn({ chatId, turnId, dirs } = {}) {
    if (!chatId || turnId === undefined || turnId === null) return null;
    if (!this.getSettings().enabled) return null;
    const k = this.turnKey(chatId, turnId);
    const turn = { chatId: String(chatId), turnId: String(turnId), states: [], queue: null, lastStepId: null };
    let resolveReady;
    turn.queue = new Promise((r) => (resolveReady = r));
    this.turns.set(k, turn);
    try {
      await this.load();
      const list = await this.eligibleDirs(dirs);
      const deadline = Date.now() + this.limits.scanMs;
      await this.hold(async () => {
        for (const dir of list) {
          const s = await this.scan(dir, null, deadline);
          turn.states.push({ dir, ...s });
        }
      });
      if (!turn.states.length) this.turns.delete(k);
      return turn.states.length ? { dirs: turn.states.map((s) => s.dir), complete: turn.states.every((s) => s.complete) } : null;
    } catch {
      this.turns.delete(k);
      return null;
    } finally {
      resolveReady();
    }
  }

  /** Compares with the current state; when files changed a checkpoint is written. Returns its summary or null. */
  recordStep({ chatId, turnId, stepId = null, operationType = '', label = '' } = {}) {
    const turn = this.turns.get(this.turnKey(chatId, turnId));
    if (!turn) return Promise.resolve(null);
    if (stepId !== null && stepId !== undefined) turn.lastStepId = String(stepId);
    const run = turn.queue.then(() => this.hold(() => this._record(turn, { stepId, operationType, label })));
    turn.queue = run.catch(() => null);
    return run.catch(() => null);
  }
  async _record(turn, { stepId, operationType, label }) {
    if (!turn.states.length) return null;
    const deadline = Date.now() + this.limits.scanMs;
    const files = [];
    const createdDirs = [];
    for (const state of turn.states) {
      for (const e of state.files.values()) if (e.hash) this.pins.add(e.hash);
      const cur = await this.scan(state.dir, state.files, deadline);
      const abs = (r) => path.join(state.dir, r);
      for (const [r, e] of cur.files) {
        const b = state.files.get(r);
        if (!b) {
          // without a complete baseline an unknown file may have been there before: never "created"
          if (!state.complete) continue;
          files.push({ path: abs(r), change: 'created', beforeHash: null, afterHash: e.hash, size: e.size, restorable: !!e.hash });
          continue;
        }
        const changed = b.hash && e.hash ? b.hash !== e.hash : b.size !== e.size || b.mtimeMs !== e.mtimeMs;
        if (!changed) continue;
        files.push({ path: abs(r), change: 'modified', beforeHash: b.hash, afterHash: e.hash, size: e.size, restorable: !!(b.hash && e.hash) });
      }
      if (cur.complete) {
        for (const [r, b] of state.files)
          if (!cur.files.has(r)) files.push({ path: abs(r), change: 'deleted', beforeHash: b.hash, afterHash: null, size: b.size, restorable: !!b.hash });
        if (state.complete) for (const d of cur.dirs) if (!state.dirs.has(d)) createdDirs.push(abs(d));
      }
      // the baseline moves forward; an incomplete scan keeps what it could not see
      if (cur.complete) {
        state.files = cur.files;
        state.dirs = cur.dirs;
      } else {
        for (const [r, e] of cur.files) state.files.set(r, e);
        for (const d of cur.dirs) state.dirs.add(d);
      }
      state.complete = cur.complete;
    }
    if (!files.length) return null;
    for (const f of files) if (f.beforeHash) this.pins.add(f.beforeHash);
    const m = {
      id: this.newId(),
      timestamp: this.now(),
      chatId: turn.chatId,
      turnId: turn.turnId,
      stepId: stepId === null || stepId === undefined ? turn.lastStepId : String(stepId),
      operationType: String(operationType || '').slice(0, 60),
      label: String(label || '').slice(0, 200),
      dirs: turn.states.map((s) => s.dir),
      files,
      createdDirs,
      restored: false,
    };
    await this.saveMeta(m);
    this.emit(m);
    return summary(m);
  }

  /** One last comparison for changes not yet attributed, then the turn's memory is freed. */
  async endTurn({ chatId, turnId } = {}) {
    const k = this.turnKey(chatId, turnId);
    const turn = this.turns.get(k);
    if (!turn) return null;
    const last = await this.recordStep({ chatId, turnId, stepId: null, operationType: 'turn-end' });
    this.turns.delete(k);
    if (this.limits.autoPrune !== false && this.now() - this.lastPrune > 10 * 60 * 1000) {
      this.lastPrune = this.now();
      this.prune().catch(() => {});
    }
    return last;
  }

  // ── reading ────────────────────────────────────────────────────────────────────────────────────
  async list(chatId) {
    await this.load();
    return [...this.metas.values()]
      .filter((m) => m.chatId === String(chatId))
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(summary);
  }
  async info(id) {
    await this.load();
    const m = this.metas.get(String(id));
    return m ? summary(m) : null;
  }
  /** The file as it is now: { exists, link, hash (null when it cannot be read or is too large), size }. */
  async current(file, store = false) {
    let st;
    try {
      st = await fsp.lstat(file);
    } catch (e) {
      return e?.code === 'ENOENT' ? { exists: false } : { exists: true, hash: null, size: 0 };
    }
    if (st.isSymbolicLink()) return { exists: true, link: true, hash: null, size: 0 };
    if (!st.isFile()) return { exists: true, dir: true, hash: null, size: 0 };
    if (st.size > this.limits.fileBytes) return { exists: true, hash: null, size: st.size };
    try {
      const buf = await fsp.readFile(file);
      const hash = store ? await this.storeBuffer(buf) : crypto.createHash('sha256').update(buf).digest('hex');
      return { exists: true, hash, size: buf.length };
    } catch (e) {
      return e?.code === 'ENOENT' ? { exists: false } : { exists: true, hash: null, size: st.size };
    }
  }
  /**
   * The file's place, checked: inside one of the recorded folders after realpath (no `..`, no link or
   * junction leading out), and not itself a link. Returns the real folder or null.
   */
  async safeTarget(dirs, file) {
    const abs = path.resolve(String(file || ''));
    const dir = dirs.find((d) => inside(d, abs, false));
    if (!dir) return null;
    let realDir;
    try {
      realDir = await fsp.realpath(dir);
    } catch {
      return null;
    }
    let up = path.dirname(abs);
    for (let i = 0; i < 256; i++) {
      try {
        const real = await fsp.realpath(up);
        return inside(realDir, real) ? realDir : null;
      } catch (e) {
        if (e?.code !== 'ENOENT') return null;
      }
      const next = path.dirname(up);
      if (next === up || !inside(dir, next)) return null;
      up = next;
    }
    return null;
  }
  statusOf(m, f, cur, blobOk) {
    if (!f.restorable) return 'unprotected';
    if (m.restored) return 'already-restored';
    if (f.change === 'created') {
      if (!cur.exists) return 'already-restored';
      return cur.hash && cur.hash === f.afterHash ? 'ready' : 'changed-since';
    }
    if (!blobOk) return 'missing-backup';
    if (cur.exists && cur.hash && cur.hash === f.beforeHash) return 'already-restored';
    if (f.change === 'modified') return cur.exists && cur.hash === f.afterHash ? 'ready' : 'changed-since';
    return cur.exists ? 'changed-since' : 'ready';
  }
  async preview(id) {
    await this.load();
    const m = this.metas.get(String(id));
    if (!m) throw Error('Geri alma noktası bulunamadı.');
    const files = [];
    await pool(m.files, this.limits.concurrency, async (f, i) => {
      const safe = await this.safeTarget(m.dirs, f.path);
      const cur = safe ? await this.current(f.path) : { exists: false };
      const blobOk = f.change === 'created' || (await this.hasBlob(f.beforeHash));
      let status = safe ? this.statusOf(m, f, cur, blobOk) : 'unprotected';
      if (cur.link) status = 'unprotected';
      files[i] = { path: f.path, change: f.change, size: f.size ?? 0, status };
    });
    return { ...summary(m), files };
  }

  // ── restore ────────────────────────────────────────────────────────────────────────────────────
  restore(id, opts = {}) {
    const run = this.restoring.then(() => this.hold(() => this._restore(String(id), opts || {})));
    this.restoring = run.catch(() => null);
    return run;
  }
  async _restore(id, { force = false } = {}) {
    await this.load();
    const m = this.metas.get(id);
    if (!m) throw Error('Geri alma noktası bulunamadı.');
    if (m.restored) throw Error('Bu adım zaten geri alındı.');
    // the record itself may be pruned while this runs
    for (const f of m.files) for (const x of [f.beforeHash, f.afterHash]) if (x) this.pins.add(x);
    const forced = force === true;
    const skipped = [];
    const plan = [];
    for (const f of m.files) {
      const safe = await this.safeTarget(m.dirs, f.path);
      if (!safe) {
        skipped.push({ path: f.path, reason: 'outside' });
        continue;
      }
      if (!f.restorable) {
        skipped.push({ path: f.path, reason: 'unprotected' });
        continue;
      }
      // the present content is read and kept as a blob, so this restore can be undone
      const cur = await this.current(f.path, true);
      if (cur.link || cur.dir) {
        skipped.push({ path: f.path, reason: 'not-a-file' });
        continue;
      }
      if (f.change === 'created') {
        if (!cur.exists) continue;
        // a created file goes only while it is exactly what the step wrote, `force` or not
        if (cur.hash && cur.hash === f.afterHash) plan.push({ f, cur, action: 'remove' });
        else skipped.push({ path: f.path, reason: 'changed-since' });
        continue;
      }
      if (!(await this.hasBlob(f.beforeHash))) {
        skipped.push({ path: f.path, reason: 'missing-backup' });
        continue;
      }
      if (cur.exists && cur.hash === f.beforeHash) continue;
      if (cur.exists && !cur.hash) {
        skipped.push({ path: f.path, reason: 'unreadable' });
        continue;
      }
      const expected = f.change === 'modified' ? cur.exists && cur.hash === f.afterHash : !cur.exists;
      if (!expected && !forced) {
        skipped.push({ path: f.path, reason: 'changed-since' });
        continue;
      }
      plan.push({ f, cur, action: 'write' });
    }
    const undoEntry = (p) =>
      p.action === 'remove'
        ? { path: p.f.path, change: 'deleted', beforeHash: p.cur.hash, afterHash: null, size: p.cur.size, restorable: true }
        : p.cur.exists
          ? { path: p.f.path, change: 'modified', beforeHash: p.cur.hash, afterHash: p.f.beforeHash, size: p.f.size ?? 0, restorable: true }
          : { path: p.f.path, change: 'created', beforeHash: null, afterHash: p.f.beforeHash, size: p.f.size ?? 0, restorable: true };
    let undo = null;
    if (plan.length) {
      // written before anything is touched: a crash halfway still leaves the way back
      undo = {
        id: this.newId(),
        timestamp: this.now(),
        chatId: m.chatId,
        turnId: m.turnId ?? null,
        stepId: m.stepId ?? null,
        operationType: 'restore',
        label: m.label || '',
        dirs: [...m.dirs],
        files: plan.map(undoEntry),
        createdDirs: [],
        restored: false,
        undoOf: m.id,
      };
      await this.saveMeta(undo);
    }
    const restored = [];
    const removed = [];
    const done = [];
    for (const p of plan) {
      const file = p.f.path;
      try {
        if (p.action === 'remove') {
          if (!(await this.safeTarget(m.dirs, file))) throw Object.assign(Error('outside'), { reason: 'outside' });
          await fsp.unlink(file);
          removed.push(file);
        } else {
          await this.mkdirsSafe(m.dirs, path.dirname(file), undo.createdDirs);
          if (!(await this.safeTarget(m.dirs, file))) throw Object.assign(Error('outside'), { reason: 'outside' });
          const tmp = path.join(path.dirname(file), '.charles-restore-' + crypto.randomBytes(6).toString('hex') + '.tmp');
          await fsp.copyFile(this.blobPath(p.f.beforeHash), tmp);
          try {
            await renameRetry(tmp, file);
          } catch (e) {
            await fsp.unlink(tmp).catch(() => {});
            throw e;
          }
          restored.push(file);
        }
        done.push(p);
      } catch (e) {
        skipped.push({ path: file, reason: e?.reason || (RETRY.has(e?.code) ? 'locked' : 'failed') });
      }
    }
    // folders the step itself made go only when they are empty now
    const made = (Array.isArray(m.createdDirs) ? m.createdDirs : []).slice().sort((a, b) => b.length - a.length);
    for (const d of made) {
      if (!m.dirs.some((root) => inside(root, d, false))) continue;
      try {
        const st = await fsp.lstat(d);
        if (!st.isDirectory() || st.isSymbolicLink()) continue;
        if (!(await this.safeTarget(m.dirs, path.join(d, 'x')))) continue;
        await fsp.rmdir(d);
      } catch {}
    }
    if (undo) {
      if (done.length) {
        undo.files = done.map(undoEntry);
        await this.saveMeta(undo);
        this.emit(undo);
      } else {
        await this.dropMeta(undo.id);
        undo = null;
      }
    }
    // marked restored when something was put back or nothing is left that a later (forced) try could do
    const later = skipped.some((s) => ['changed-since', 'locked', 'failed'].includes(s.reason));
    if (!done.length && later) return { restored, removed, skipped, undoId: null };
    m.restored = true;
    m.restoredAt = this.now();
    m.undoId = undo?.id || null;
    await this.saveMeta(m);
    // undoing a restore gives the original step its button back
    if (m.undoOf && this.metas.has(m.undoOf)) {
      const orig = this.metas.get(m.undoOf);
      orig.restored = false;
      orig.restoredAt = null;
      orig.undoId = null;
      await this.saveMeta(orig);
      this.emit(orig);
    }
    this.emit(m);
    return { restored, removed, skipped, undoId: undo?.id || null };
  }
  /** mkdir -p that checks every new folder stays inside the recorded folders; notes the folders it made. */
  async mkdirsSafe(dirs, dir, made) {
    const missing = [];
    let d = path.resolve(dir);
    for (let i = 0; i < 256; i++) {
      try {
        const st = await fsp.lstat(d);
        if (!st.isDirectory() || st.isSymbolicLink()) throw Object.assign(Error('not a folder'), { reason: 'outside' });
        break;
      } catch (e) {
        if (e?.reason) throw e;
        if (e?.code !== 'ENOENT') throw e;
      }
      if (!dirs.some((root) => inside(root, d, false))) throw Object.assign(Error('outside'), { reason: 'outside' });
      missing.unshift(d);
      d = path.dirname(d);
    }
    for (const m of missing) {
      if (!(await this.safeTarget(dirs, path.join(m, 'x')))) throw Object.assign(Error('outside'), { reason: 'outside' });
      await fsp.mkdir(m);
      made.push(m);
    }
  }

  // ── housekeeping ───────────────────────────────────────────────────────────────────────────────
  activeHashes() {
    const out = new Set(this.pins);
    for (const t of this.turns.values()) for (const s of t.states) for (const e of s.files.values()) if (e.hash) out.add(e.hash);
    return out;
  }
  referenced() {
    const refs = new Map();
    for (const m of this.metas.values())
      for (const f of m.files)
        for (const h of [f.beforeHash, f.afterHash]) if (h) refs.set(h, (refs.get(h) || 0) + 1);
    return refs;
  }
  async blobs() {
    const out = new Map();
    let subs = [];
    try {
      subs = await fsp.readdir(this.blobDir);
    } catch {
      return out;
    }
    for (const sub of subs) {
      let names = [];
      try {
        names = await fsp.readdir(path.join(this.blobDir, sub));
      } catch {
        continue;
      }
      for (const n of names) {
        const file = path.join(this.blobDir, sub, n);
        try {
          const st = await fsp.stat(file);
          out.set(n, { file, size: st.size, tmp: !HASH_RE.test(n) });
        } catch {}
      }
      await tick();
    }
    return out;
  }
  /**
   * Removes blobs nothing refers to any more (nor a turn that is running). What is in use is read again
   * for every group and the group is deleted without a pause, so a scan of another chat cannot pick a
   * blob between the check and the delete.
   */
  async gc() {
    let freed = 0;
    const all = [...(await this.blobs())];
    for (let i = 0; i < all.length; i += 200) {
      const refs = this.referenced();
      const active = this.activeHashes();
      for (const [n, b] of all.slice(i, i + 200)) {
        // a .tmp may be a write that is still going on
        if (b.tmp ? this.holders > 0 : refs.has(n) || active.has(n)) continue;
        try {
          fs.unlinkSync(b.file);
          freed += b.size;
        } catch {}
      }
      await tick();
    }
    return freed;
  }
  /** Old checkpoints first, until the store fits maxBytes and nothing is older than maxDays. */
  async prune({ maxBytes, maxDays } = {}) {
    await this.load();
    const s = this.getSettings();
    const limit = Number.isFinite(maxBytes) ? maxBytes : s.maxMB * MB;
    const days = Number.isFinite(maxDays) ? maxDays : s.maxDays;
    const cutoff = this.now() - days * 24 * 3600 * 1000;
    let dropped = 0;
    for (const m of [...this.metas.values()])
      if (!(m.timestamp >= cutoff)) {
        await this.dropMeta(m.id);
        dropped++;
      }
    await this.gc();
    const blobs = await this.blobs();
    let total = [...blobs.values()].reduce((a, b) => a + b.size, 0);
    if (total > limit) {
      const refs = this.referenced();
      const active = this.activeHashes();
      const old = [...this.metas.values()].sort((a, b) => a.timestamp - b.timestamp);
      let left = total;
      for (const m of old) {
        if (left <= limit) break;
        await this.dropMeta(m.id);
        dropped++;
        for (const f of m.files)
          for (const h of [f.beforeHash, f.afterHash]) {
            if (!h) continue;
            const n = (refs.get(h) || 1) - 1;
            refs.set(h, n);
            if (n > 0 || active.has(h) || !blobs.has(h)) continue;
            left -= blobs.get(h).size;
            blobs.delete(h);
          }
      }
      total -= await this.gc();
    }
    return { dropped, bytes: total };
  }
  async usage() {
    await this.load();
    let bytes = 0;
    for (const b of (await this.blobs()).values()) bytes += b.size;
    let oldest = null;
    for (const m of this.metas.values()) if (oldest === null || m.timestamp < oldest) oldest = m.timestamp;
    return { bytes, count: this.metas.size, oldest };
  }
  async clear() {
    await this.load();
    for (const id of [...this.metas.keys()]) await this.dropMeta(id);
    this.known.clear();
    await this.gc();
    return this.usage();
  }
  async forgetChat(chatId) {
    await this.load();
    const c = String(chatId);
    for (const k of [...this.turns.keys()]) if (this.turns.get(k).chatId === c) this.turns.delete(k);
    for (const m of [...this.metas.values()]) if (m.chatId === c) await this.dropMeta(m.id);
    await this.gc();
  }
}

module.exports = { CheckpointStore, DEFAULT_LIMITS, DEFAULT_SETTINGS, EXCLUDED_DIRS, ID_RE };
