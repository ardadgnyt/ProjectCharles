'use strict';
// v1.3.0: encrypted profile backup (Ayarlar → Hesap → Profil yedeği). Pure core: no electron here,
// Windows encryption (safeStorage / DPAPI) is passed in.
//
// File:    MAGIC | u32 header length | header JSON | AES-256-GCM(gzip(payload)) | GCM tag
//          The whole prefix (magic, length, header) is the AAD of the body. A random data key
//          encrypts the body; the header has one "slot" per secret (password, recovery key) with
//          that key wrapped by scrypt(secret, salt). A wrong secret fails on the small slot, so it
//          is told apart from a damaged body.
// Payload: CPAY | u32 manifest length | manifest JSON | blobs. Blob names come from a fixed
//          allowlist; a name from the file is never used as a path.
// Restore: stageRestore() builds the final files in <userData>/restore-pending/ while Charles
//          runs; applyPendingRestore() puts them in place at the next start, before any store
//          is opened, after moving the present files to restore-backup-<time>.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
// off the main thread: a large history must not freeze the window during an automatic backup
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const MAGIC = Buffer.from('CHRLBAK1', 'latin1');
const PAYLOAD_MAGIC = Buffer.from('CPAY', 'latin1');
const FORMAT = 1;
const PAYLOAD_FORMAT = 1;
const MIN_PASSWORD = 10;
const DEFAULT_KDF = { name: 'scrypt', N: 2 ** 17, r: 8, p: 1 };
// a file cannot ask for more than this: N 2^15…2^18, r 8…16, at most 256 MiB, p 1…4
const KDF_LIMITS = { minN: 2 ** 15, maxN: 2 ** 18, minR: 8, maxR: 16, maxP: 4, maxMem: 256 * 1024 * 1024 };
const MAX_HEADER = 16 * 1024;
const MAX_PLAIN = 768 * 1024 * 1024;
const MAX_FILE = MAX_PLAIN + 8 * 1024 * 1024;
const MAX_MANIFEST = 64 * 1024 * 1024;
const MAX_JSON_FILE = 8 * 1024 * 1024;
const MAX_IMAGE = 32 * 1024 * 1024;
const MAX_IMAGES_TOTAL = 256 * 1024 * 1024;

const HISTORY_FILE = 'charles-history.sqlite';
const TEAMS_FILE = 'subagent-teams.json';
const LOCAL_RESTORE_FILE = 'profile-local-restore.json';
const PENDING_DIR = 'restore-pending';
const JOURNAL_FILE = 'restore-journal.json';
const IMAGE_DIR = 'history-images';
const IMAGE_NAME = /^[0-9a-f]{40}\.(png|jpg|webp|gif)$/;
const CHATS_BLOB = 'chats.sqlite';

// Settings: explicit files and fields. Window places, usage counters, voice samples, the
// permission mode and search folders stay on each PC.
const COMPANION_SETTINGS = ['language', 'side', 'height', 'city', 'observeApps', 'aiSuggestions', 'lowMemory', 'claudeSubagentEffort', 'assistant', 'setup', 'wakeEnabled'];
const COMPANION_DASHBOARD = ['workspaceDash', 'workspaceHome'];
const DISPLAY_SETTINGS = ['defaultModel', 'startupModel', 'sound', 'micOff', 'volume', 'spotifyLyrics', 'showStrip', 'stripOnDesktop', 'autoHide', 'hideSeconds', 'autoClose', 'closeSeconds'];
const PERSONAL_LOCAL_ONLY = ['access', 'internet', 'searchRoots', 'onboarded'];
const WHOLE_SETTINGS_FILES = ['shortcuts.json'];
// { secret: base64(DPAPI(text)), ...fields } files; only with include.keys === true
const SECRET_FILES = ['plugins.enc.json', 'speech.enc.json', 'speech-microsoft.enc.json', 'gemini-live.enc.json', 'evren.enc.json', 'services.enc.json'];
// targets restore may write (relative to userData); images are checked by IMAGE_NAME
const TARGETS = new Set([HISTORY_FILE, TEAMS_FILE, LOCAL_RESTORE_FILE, 'companion.json', 'display.json', 'personal.json', ...WHOLE_SETTINGS_FILES, ...SECRET_FILES]);
const INCLUDE_KEYS = ['chats', 'projects', 'dashboard', 'settings', 'teams', 'modules', 'keys'];
const SECTION_KEYS = ['projects', 'folders', 'teams', 'dashboard', 'settings', 'modules', 'keys', 'local'];
// renderer localStorage keys that may travel with a backup (see profile-sync-card.ts)
const LOCAL_KEYS = ['charles-side-panel', 'charles-subagents-panel-compact'];
const LOCAL_PREFIXES = ['charles-effort:'];

function fail(message, code) {
  const e = Error(message);
  e.code = code;
  return e;
}

// ── Encryption ────────────────────────────────────────────────────────────────────────────────

function checkPassword(password) {
  if (typeof password !== 'string' || [...password.normalize('NFC')].length < MIN_PASSWORD)
    throw fail(`Parola en az ${MIN_PASSWORD} karakter olmalı.`, 'weak_password');
  if (password.length > 1024) throw fail('Parola çok uzun.', 'weak_password');
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 160 random bits as 8 groups of 4 Crockford base32 characters (no I, L, O, U). */
function generateRecoveryKey() {
  const bytes = crypto.randomBytes(20);
  let bits = 0,
    value = 0,
    out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return out.match(/.{4}/g).join('-');
}
function normalizeRecoveryKey(text) {
  const clean = String(text || '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{32}$/.test(clean) ? clean : null;
}
function isRecoveryKey(text) {
  return normalizeRecoveryKey(text) !== null;
}

function kdfAllowed(kdf, testKdf) {
  if (!kdf || kdf.name !== 'scrypt') return false;
  const { N, r, p } = kdf;
  if (![N, r, p].every(Number.isSafeInteger)) return false;
  if (N & (N - 1)) return false; // power of two
  const minN = testKdf ? 2 ** 10 : KDF_LIMITS.minN;
  if (N < minN || N > KDF_LIMITS.maxN) return false;
  if (r < (testKdf ? 1 : KDF_LIMITS.minR) || r > KDF_LIMITS.maxR) return false;
  if (p < 1 || p > KDF_LIMITS.maxP) return false;
  return 128 * N * r <= KDF_LIMITS.maxMem;
}
function deriveKey(secret, salt, kdf) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(secret, salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 128 * kdf.N * kdf.r + 32 * 1024 * 1024 }, (e, key) =>
      e ? reject(e) : resolve(key),
    ),
  );
}
function slotSecret(kind, secret) {
  return kind === 'recovery' ? normalizeRecoveryKey(secret) : String(secret).normalize('NFC');
}
async function makeSlot(kind, secret, dataKey, kdf) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const kek = await deriveKey(slotSecret(kind, secret), salt, kdf);
  const c = crypto.createCipheriv('aes-256-gcm', kek, iv);
  c.setAAD(Buffer.from('charles-slot:' + kind));
  const data = Buffer.concat([c.update(dataKey), c.final()]);
  return { kind, salt: salt.toString('base64'), iv: iv.toString('base64'), data: data.toString('base64'), tag: c.getAuthTag().toString('base64') };
}

/**
 * Encrypts a payload Buffer. options: { recoveryKey, createdAt, deviceId, deviceName, appVersion }.
 * options.testKdf (small scrypt N) exists for the unit tests only; no file or IPC value reaches it.
 */
async function encrypt(payload, password, options = {}) {
  if (!Buffer.isBuffer(payload)) throw Error('Geçersiz yedek içeriği.');
  if (payload.length > MAX_PLAIN) throw Error('Yedek çok büyük (en fazla 768 MB).');
  checkPassword(password);
  const kdf = options.testKdf ? { name: 'scrypt', ...options.testKdf } : { ...DEFAULT_KDF };
  if (!kdfAllowed(kdf, !!options.testKdf)) throw Error('Geçersiz anahtar türetme ayarı.');
  const report = typeof options.onProgress === 'function' ? options.onProgress : null;
  report?.(0.05);
  const gz = await gzip(payload, { level: 6 });
  report?.(0.45);
  const dataKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const slots = [await makeSlot('password', password, dataKey, kdf)];
  report?.(options.recoveryKey ? 0.68 : 0.85);
  if (options.recoveryKey) {
    if (!isRecoveryKey(options.recoveryKey)) throw Error('Kurtarma anahtarı geçersiz.');
    slots.push(await makeSlot('recovery', options.recoveryKey, dataKey, kdf));
    report?.(0.88);
  }
  const header = {
    v: FORMAT,
    kdf,
    slots,
    iv: iv.toString('base64'),
    createdAt: Number(options.createdAt) || Date.now(),
    deviceId: String(options.deviceId || '').slice(0, 64),
    deviceName: String(options.deviceName || '').slice(0, 64),
    appVersion: String(options.appVersion || '').slice(0, 32),
    size: payload.length,
    gz: gz.length,
  };
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(headerBuf.length);
  const prefix = Buffer.concat([MAGIC, len, headerBuf]);
  const c = crypto.createCipheriv('aes-256-gcm', dataKey, iv);
  c.setAAD(prefix);
  const body = Buffer.concat([c.update(gz), c.final()]);
  report?.(1);
  return Buffer.concat([prefix, body, c.getAuthTag()]);
}

const b64 = (value, size) => {
  if (typeof value !== 'string' || value.length > 200) return null;
  const buf = Buffer.from(value, 'base64');
  return size(buf.length) ? buf : null;
};

/** Reads and checks the header without a password (what the file says about itself). */
function inspect(buffer, options = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < MAGIC.length + 4 || !buffer.subarray(0, MAGIC.length).equals(MAGIC))
    throw fail('Bu dosya bir Charles profil yedeği değil.', 'not_backup');
  if (buffer.length > MAX_FILE) throw fail('Yedek dosyası çok büyük.', 'damaged');
  const len = buffer.readUInt32BE(MAGIC.length);
  if (len < 2 || len > MAX_HEADER || MAGIC.length + 4 + len > buffer.length) throw fail('Yedek dosyası bozuk (başlık okunamadı).', 'damaged');
  let header;
  try {
    header = JSON.parse(buffer.subarray(MAGIC.length + 4, MAGIC.length + 4 + len).toString('utf8'));
  } catch {
    throw fail('Yedek dosyası bozuk (başlık okunamadı).', 'damaged');
  }
  if (!header || typeof header !== 'object' || !Number.isSafeInteger(header.v)) throw fail('Yedek dosyası bozuk (başlık okunamadı).', 'damaged');
  if (header.v > FORMAT) throw fail('Bu yedek Charles’ın daha yeni bir sürümüyle oluşturulmuş. Önce Charles’ı güncelle.', 'newer_format');
  if (header.v !== FORMAT) throw fail('Yedek dosyası bozuk (bilinmeyen biçim).', 'damaged');
  if (!kdfAllowed(header.kdf, !!options.allowTestKdf))
    throw fail('Yedekteki anahtar türetme ayarları güvenli sınırların dışında; dosya açılmadı.', 'kdf_bounds');
  const slots = Array.isArray(header.slots) ? header.slots : [];
  const kinds = new Set();
  const parsed = [];
  for (const s of slots.slice(0, 2)) {
    const salt = b64(s?.salt, (n) => n >= 16 && n <= 64);
    const iv = b64(s?.iv, (n) => n === 12);
    const data = b64(s?.data, (n) => n === 32);
    const tag = b64(s?.tag, (n) => n === 16);
    if (!['password', 'recovery'].includes(s?.kind) || kinds.has(s.kind) || !salt || !iv || !data || !tag)
      throw fail('Yedek dosyası bozuk (anahtar bilgisi geçersiz).', 'damaged');
    kinds.add(s.kind);
    parsed.push({ kind: s.kind, salt, iv, data, tag });
  }
  const iv = b64(header.iv, (n) => n === 12);
  if (!parsed.length || slots.length > 2 || !iv) throw fail('Yedek dosyası bozuk (anahtar bilgisi geçersiz).', 'damaged');
  if (!Number.isSafeInteger(header.size) || header.size < 0 || header.size > MAX_PLAIN || !Number.isSafeInteger(header.gz) || header.gz < 1)
    throw fail('Yedek dosyası bozuk (boyut bilgisi geçersiz).', 'damaged');
  const start = MAGIC.length + 4 + len;
  if (buffer.length !== start + header.gz + 16) throw fail('Yedek dosyası eksik veya bozuk.', 'damaged');
  return {
    header,
    slots: parsed,
    iv,
    prefix: buffer.subarray(0, start),
    body: buffer.subarray(start, start + header.gz),
    tag: buffer.subarray(start + header.gz),
    info: {
      createdAt: Number(header.createdAt) || 0,
      deviceId: String(header.deviceId || '').slice(0, 64),
      deviceName: String(header.deviceName || '').slice(0, 64),
      appVersion: String(header.appVersion || '').slice(0, 32),
      size: header.size,
      hasRecoveryKey: kinds.has('recovery'),
    },
  };
}

/** Returns { payload: Buffer, info }. secret = the password or the recovery key. */
async function decrypt(buffer, secret, options = {}) {
  const report = typeof options.onProgress === 'function' ? options.onProgress : null;
  const file = inspect(buffer, options);
  report?.(0.1);
  if (typeof secret !== 'string' || !secret) throw fail('Parola gerekli.', 'wrong_password');
  const order = [...file.slots].sort((a, b) => (isRecoveryKey(secret) ? (a.kind === 'recovery' ? -1 : 1) : a.kind === 'password' ? -1 : 1));
  let dataKey = null;
  for (const slot of order) {
    const text = slotSecret(slot.kind, secret);
    if (!text) continue;
    try {
      const kek = await deriveKey(text, slot.salt, file.header.kdf);
      const d = crypto.createDecipheriv('aes-256-gcm', kek, slot.iv);
      d.setAAD(Buffer.from('charles-slot:' + slot.kind));
      d.setAuthTag(slot.tag);
      dataKey = Buffer.concat([d.update(slot.data), d.final()]);
      break;
    } catch {}
  }
  if (!dataKey) throw fail('Parola veya kurtarma anahtarı yanlış.', 'wrong_password');
  report?.(0.55);
  let gz;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', dataKey, file.iv);
    d.setAAD(file.prefix);
    d.setAuthTag(file.tag);
    gz = Buffer.concat([d.update(file.body), d.final()]);
  } catch {
    throw fail('Yedek dosyası bozuk ya da değiştirilmiş; hiçbir şey geri yüklenmedi.', 'damaged');
  }
  report?.(0.78);
  let payload;
  try {
    // the header (authenticated above) bounds the output: no decompression bomb
    payload = await gunzip(gz, { maxOutputLength: Math.max(1, file.header.size) });
  } catch {
    throw fail('Yedek dosyası bozuk (içerik açılamadı).', 'damaged');
  }
  if (payload.length !== file.header.size) throw fail('Yedek dosyası bozuk (içerik boyutu tutmuyor).', 'damaged');
  report?.(1);
  return { payload, info: file.info };
}

// ── Payload container ─────────────────────────────────────────────────────────────────────────

function validBlobName(name) {
  return name === CHATS_BLOB || (typeof name === 'string' && name.startsWith('images/') && IMAGE_NAME.test(name.slice(7)));
}
const sha = (alg, buf) => crypto.createHash(alg).update(buf).digest('hex');

/** { meta, sections, blobs: Map<name, Buffer> } → Buffer */
function pack(payload) {
  const blobs = [...(payload.blobs || new Map()).entries()];
  for (const [name] of blobs) if (!validBlobName(name)) throw Error('Geçersiz yedek bölümü.');
  const manifest = {
    format: PAYLOAD_FORMAT,
    meta: payload.meta || {},
    sections: payload.sections || {},
    blobs: blobs.map(([name, buf]) => ({ name, size: buf.length, sha256: sha('sha256', buf) })),
  };
  const json = Buffer.from(JSON.stringify(manifest), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(json.length);
  return Buffer.concat([PAYLOAD_MAGIC, len, json, ...blobs.map(([, buf]) => buf)]);
}

/** Buffer → { meta, sections, blobs }. Everything is checked; unknown parts are dropped. */
function unpack(buffer) {
  const bad = (why) => fail('Yedeğin içeriği bozuk (' + why + ').', 'damaged');
  if (!Buffer.isBuffer(buffer) || buffer.length < 8 || !buffer.subarray(0, 4).equals(PAYLOAD_MAGIC)) throw bad('tanınmayan içerik');
  const len = buffer.readUInt32BE(4);
  if (len > MAX_MANIFEST || 8 + len > buffer.length) throw bad('içerik listesi');
  let m;
  try {
    m = JSON.parse(buffer.subarray(8, 8 + len).toString('utf8'));
  } catch {
    throw bad('içerik listesi');
  }
  if (!m || typeof m !== 'object' || !Number.isSafeInteger(m.format)) throw bad('içerik listesi');
  if (m.format > PAYLOAD_FORMAT) throw fail('Bu yedek Charles’ın daha yeni bir sürümüyle oluşturulmuş. Önce Charles’ı güncelle.', 'newer_format');
  if (m.format !== PAYLOAD_FORMAT || !Array.isArray(m.blobs) || m.blobs.length > 50000) throw bad('içerik listesi');
  const blobs = new Map();
  let offset = 8 + len;
  for (const b of m.blobs) {
    if (!b || !validBlobName(b.name) || blobs.has(b.name) || !Number.isSafeInteger(b.size) || b.size < 0 || offset + b.size > buffer.length)
      throw bad('bölüm');
    const data = buffer.subarray(offset, offset + b.size);
    offset += b.size;
    if (sha('sha256', data) !== b.sha256) throw bad('bölüm özeti');
    // a picture's name is the SHA-1 of its bytes (sessions.cjs storeImage)
    if (b.name !== CHATS_BLOB && sha('sha1', data) !== b.name.slice(7, 47)) throw bad('resim');
    blobs.set(b.name, data);
  }
  if (offset !== buffer.length) throw bad('fazladan veri');
  const sections = {};
  const src = m.sections && typeof m.sections === 'object' ? m.sections : {};
  for (const key of SECTION_KEYS) if (src[key] !== undefined) sections[key] = src[key];
  const meta = m.meta && typeof m.meta === 'object' ? m.meta : {};
  return { meta, sections, blobs };
}

// ── Profile files ─────────────────────────────────────────────────────────────────────────────

function readJson(file) {
  for (const candidate of [file, file + '.bak']) {
    try {
      const st = fs.statSync(candidate);
      if (!st.isFile() || st.size > MAX_JSON_FILE) continue;
      const value = JSON.parse(fs.readFileSync(candidate, 'utf8').replace(/^\uFEFF/, ''));
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {}
  }
  return null;
}
function pick(source, keys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const k of keys) if (Object.hasOwn(source, k) && source[k] !== undefined) out[k] = source[k];
  return out;
}
function omit(source, keys) {
  const out = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) return out;
  for (const [k, v] of Object.entries(source)) if (!keys.includes(k)) out[k] = v;
  return out;
}
function plainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
}
function jsonSize(v) {
  try {
    return Buffer.byteLength(JSON.stringify(v));
  } catch {
    return Infinity;
  }
}
function normalizeInclude(include) {
  const src = plainObject(include) || {};
  const out = {};
  for (const k of INCLUDE_KEYS) out[k] = k === 'keys' ? src.keys === true : src[k] !== false;
  return out;
}
function cleanLocal(value) {
  const src = plainObject(value);
  if (!src) return null;
  const out = {};
  let total = 0,
    count = 0;
  for (const [k, v] of Object.entries(src)) {
    if (typeof k !== 'string' || k.length > 120 || typeof v !== 'string' || v.length > 2000) continue;
    const allowed = LOCAL_KEYS.includes(k) || LOCAL_PREFIXES.some((p) => k.startsWith(p) && /^[\w:.\-]+$/.test(k));
    if (!allowed) continue;
    total += k.length + v.length;
    if (total > 64 * 1024 || ++count > 100) break;
    out[k] = v;
  }
  return out;
}
function openDb(file, readOnly = false) {
  const { DatabaseSync } = require('node:sqlite');
  if (readOnly) {
    try {
      return new DatabaseSync(file, { readOnly: true });
    } catch {}
  }
  return new DatabaseSync(file);
}
const quote = (text) => "'" + String(text).replace(/'/g, "''") + "'";
function tempDir(base) {
  try {
    fs.mkdirSync(base, { recursive: true });
    return fs.mkdtempSync(path.join(base, 'backup-tmp-'));
  } catch {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'charles-backup-'));
  }
}
function rm(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {}
}
function writeFileDurable(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'w');
  try {
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** A consistent copy of the chat history, even while Charles has it open (VACUUM INTO). */
function snapshotHistory(userData, dir) {
  const src = path.join(userData, HISTORY_FILE);
  if (!fs.existsSync(src)) return null;
  const dest = path.join(dir, 'snapshot-' + crypto.randomUUID() + '.sqlite');
  const db = openDb(src, true);
  try {
    db.exec('PRAGMA busy_timeout=5000');
    db.exec('VACUUM INTO ' + quote(dest));
  } finally {
    db.close();
  }
  return dest;
}
function historyInfo(file, { requireState = false } = {}) {
  const db = openDb(file, true);
  try {
    const v = db.prepare('PRAGMA user_version').get().user_version;
    if (v > 1) throw fail('Yedekteki sohbet geçmişi Charles’ın daha yeni bir sürümüne ait.', 'newer_format');
    if (v !== 1) throw fail('Yedekteki sohbet geçmişi tanınmadı.', 'damaged');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const t of ['state', 'rooms', 'events', 'timeline']) if (!tables.has(t)) throw fail('Yedekteki sohbet geçmişi eksik.', 'damaged');
    const check = db.prepare('PRAGMA integrity_check').get();
    if (Object.values(check || {})[0] !== 'ok') throw fail('Yedekteki sohbet geçmişi bozuk.', 'damaged');
    const row = db.prepare('SELECT body FROM state WHERE id=1').get();
    if (!row && requireState) throw fail('Yedekteki sohbet geçmişi eksik.', 'damaged');
    let state = {};
    if (row) {
      try {
        state = plainObject(JSON.parse(row.body)) || {};
      } catch {
        throw fail('Yedekteki sohbet geçmişi bozuk.', 'damaged');
      }
    }
    const rooms = db.prepare('SELECT id, meta FROM rooms').all();
    return { state, rooms };
  } finally {
    db.close();
  }
}
function writeState(file, state) {
  const db = openDb(file);
  try {
    db.prepare('INSERT INTO state VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(JSON.stringify(state));
  } finally {
    db.close();
  }
}
function emptyHistory(dir) {
  const sub = fs.mkdtempSync(path.join(dir, 'empty-'));
  const { HistoryDB } = require('../ai/history-db.cjs');
  new HistoryDB(sub).close();
  return path.join(sub, HISTORY_FILE);
}
function collectImages(userData, blobs) {
  const dir = path.join(userData, IMAGE_DIR);
  let total = 0,
    skipped = 0;
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => IMAGE_NAME.test(n)).sort();
  } catch {
    return { count: 0, skipped: 0 };
  }
  for (const name of names) {
    try {
      const file = path.join(dir, name);
      const st = fs.statSync(file);
      if (!st.isFile() || st.size > MAX_IMAGE || total + st.size > MAX_IMAGES_TOTAL) {
        skipped++;
        continue;
      }
      const data = fs.readFileSync(file);
      if (sha('sha1', data) !== name.slice(0, 40)) {
        skipped++;
        continue;
      }
      total += data.length;
      blobs.set('images/' + name, data);
    } catch {
      skipped++;
    }
  }
  return { count: blobs.size - (blobs.has(CHATS_BLOB) ? 1 : 0), skipped };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
async function collectImagesAsync(userData, blobs, onProgress = null) {
  const dir = path.join(userData, IMAGE_DIR);
  let total = 0,
    skipped = 0;
  let names = [];
  try {
    names = (await fs.promises.readdir(dir)).filter((n) => IMAGE_NAME.test(n)).sort();
  } catch {
    onProgress?.(1);
    return { count: 0, skipped: 0 };
  }
  if (!names.length) {
    onProgress?.(1);
    return { count: 0, skipped: 0 };
  }
  let lastReported = -1;
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    try {
      const file = path.join(dir, name);
      const st = await fs.promises.stat(file);
      if (!st.isFile() || st.size > MAX_IMAGE || total + st.size > MAX_IMAGES_TOTAL) {
        skipped++;
      } else {
        const data = await fs.promises.readFile(file);
        if (sha('sha1', data) !== name.slice(0, 40)) {
          skipped++;
        } else {
          total += data.length;
          blobs.set('images/' + name, data);
        }
      }
    } catch {
      skipped++;
    }
    const frac = (i + 1) / names.length;
    if (frac - lastReported >= 0.04 || i === names.length - 1) {
      lastReported = frac;
      onProgress?.(frac);
    }
    if (i % 8 === 7) await tick();
  }
  return { count: blobs.size - (blobs.has(CHATS_BLOB) ? 1 : 0), skipped };
}
function readModules(userData) {
  const v = readJson(path.join(userData, 'modules.json'));
  const out = [];
  for (const [id, m] of Object.entries(plainObject(v?.modules) || {}).slice(0, 200)) {
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id) || !plainObject(m)) continue;
    out.push({
      id,
      ...(typeof m.version === 'string' ? { version: m.version.slice(0, 40) } : {}),
      ...(typeof m.name === 'string' ? { name: m.name.slice(0, 80) } : {}),
    });
  }
  return out;
}

/**
 * Collects what the user chose. Returns { meta, sections, blobs } (pack() makes the Buffer).
 * Secrets are read only with include.keys === true; they are decrypted with DPAPI and live only
 * inside the encrypted payload.
 */
function collect({ userData, include, safeStorage = null, local = null, appVersion = '', deviceId = '', deviceName = '', now = Date.now() } = {}) {
  if (typeof userData !== 'string' || !userData) throw Error('Profil klasörü bilinmiyor.');
  const inc = normalizeInclude(include);
  const sections = {};
  const blobs = new Map();
  const counts = {};
  if (inc.chats || inc.projects) {
    const dir = tempDir(userData);
    try {
      const snap = snapshotHistory(userData, dir);
      if (snap) {
        const { state, rooms } = historyInfo(snap);
        if (inc.projects) sections.projects = Array.isArray(state.projects) ? state.projects.slice(0, 100) : [];
        if (inc.chats) {
          if (!inc.projects) writeState(snap, { ...state, projects: [] });
          blobs.set(CHATS_BLOB, fs.readFileSync(snap));
          sections.folders = Array.isArray(state.folders) ? state.folders : [];
          counts.rooms = rooms.length;
          const images = collectImages(userData, blobs);
          counts.images = images.count;
          if (images.skipped) counts.imagesSkipped = images.skipped;
        }
        if (inc.projects) counts.projects = sections.projects.length;
      }
    } finally {
      rm(dir);
    }
  }
  const companion = readJson(path.join(userData, 'companion.json'));
  if (inc.dashboard) sections.dashboard = pick(companion, COMPANION_DASHBOARD);
  if (inc.settings) {
    const files = {
      'companion.json': pick(companion, COMPANION_SETTINGS),
      'display.json': pick(readJson(path.join(userData, 'display.json')), DISPLAY_SETTINGS),
    };
    const personal = readJson(path.join(userData, 'personal.json'));
    if (personal) files['personal.json'] = omit(personal, PERSONAL_LOCAL_ONLY);
    for (const name of WHOLE_SETTINGS_FILES) {
      const v = readJson(path.join(userData, name));
      if (v) files[name] = v;
    }
    sections.settings = files;
  }
  if (inc.teams) {
    const teams = readJson(path.join(userData, TEAMS_FILE));
    if (teams) {
      sections.teams = teams;
      counts.teams = Array.isArray(teams.teams) ? teams.teams.length : 0;
    }
  }
  if (inc.modules) sections.modules = readModules(userData);
  if (inc.keys) {
    if (!safeStorage?.isEncryptionAvailable?.()) throw Error('Windows şifrelemesi kullanılamıyor; API anahtarları yedeğe eklenemez.');
    const keys = {};
    for (const name of SECRET_FILES) {
      const v = readJson(path.join(userData, name));
      if (!v || typeof v.secret !== 'string') continue;
      try {
        const value = safeStorage.decryptString(Buffer.from(v.secret, 'base64'));
        keys[name] = { fields: omit(v, ['secret']), value: String(value) };
      } catch {}
    }
    sections.keys = keys;
  }
  const cleanedLocal = cleanLocal(local);
  if (cleanedLocal && Object.keys(cleanedLocal).length) sections.local = cleanedLocal;
  return {
    meta: {
      kind: 'charles-profile',
      createdAt: now,
      appVersion: String(appVersion || '').slice(0, 32),
      deviceId: String(deviceId || '').slice(0, 64),
      deviceName: String(deviceName || '').slice(0, 64),
      include: inc,
      counts,
    },
    sections,
    blobs,
  };
}

/** Async version of collect() that yields to the event loop and reports 0..1 progress. */
async function collectAsync({ userData, include, safeStorage = null, local = null, appVersion = '', deviceId = '', deviceName = '', now = Date.now(), onProgress = null } = {}) {
  if (typeof userData !== 'string' || !userData) throw Error('Profil klasörü bilinmiyor.');
  const report = typeof onProgress === 'function' ? onProgress : null;
  report?.(0.05);
  await tick();
  const inc = normalizeInclude(include);
  const sections = {};
  const blobs = new Map();
  const counts = {};
  if (inc.chats || inc.projects) {
    const dir = tempDir(userData);
    try {
      const snap = snapshotHistory(userData, dir);
      report?.(0.2);
      await tick();
      if (snap) {
        const { state, rooms } = historyInfo(snap);
        if (inc.projects) sections.projects = Array.isArray(state.projects) ? state.projects.slice(0, 100) : [];
        if (inc.chats) {
          if (!inc.projects) writeState(snap, { ...state, projects: [] });
          blobs.set(CHATS_BLOB, await fs.promises.readFile(snap));
          sections.folders = Array.isArray(state.folders) ? state.folders : [];
          counts.rooms = rooms.length;
          report?.(0.32);
          const images = await collectImagesAsync(userData, blobs, (f) => report?.(0.32 + f * 0.53));
          counts.images = images.count;
          if (images.skipped) counts.imagesSkipped = images.skipped;
        }
        if (inc.projects) counts.projects = sections.projects.length;
      }
    } finally {
      rm(dir);
    }
  }
  report?.(0.88);
  await tick();
  const companion = readJson(path.join(userData, 'companion.json'));
  if (inc.dashboard) sections.dashboard = pick(companion, COMPANION_DASHBOARD);
  if (inc.settings) {
    const files = {
      'companion.json': pick(companion, COMPANION_SETTINGS),
      'display.json': pick(readJson(path.join(userData, 'display.json')), DISPLAY_SETTINGS),
    };
    const personal = readJson(path.join(userData, 'personal.json'));
    if (personal) files['personal.json'] = omit(personal, PERSONAL_LOCAL_ONLY);
    for (const name of WHOLE_SETTINGS_FILES) {
      const v = readJson(path.join(userData, name));
      if (v) files[name] = v;
    }
    sections.settings = files;
  }
  if (inc.teams) {
    const teams = readJson(path.join(userData, TEAMS_FILE));
    if (teams) {
      sections.teams = teams;
      counts.teams = Array.isArray(teams.teams) ? teams.teams.length : 0;
    }
  }
  if (inc.modules) sections.modules = readModules(userData);
  if (inc.keys) {
    if (!safeStorage?.isEncryptionAvailable?.()) throw Error('Windows şifrelemesi kullanılamıyor; API anahtarları yedeğe eklenemez.');
    const keys = {};
    for (const name of SECRET_FILES) {
      const v = readJson(path.join(userData, name));
      if (!v || typeof v.secret !== 'string') continue;
      try {
        const value = safeStorage.decryptString(Buffer.from(v.secret, 'base64'));
        keys[name] = { fields: omit(v, ['secret']), value: String(value) };
      } catch {}
    }
    sections.keys = keys;
  }
  const cleanedLocal = cleanLocal(local);
  if (cleanedLocal && Object.keys(cleanedLocal).length) sections.local = cleanedLocal;
  report?.(1);
  return {
    meta: {
      kind: 'charles-profile',
      createdAt: now,
      appVersion: String(appVersion || '').slice(0, 32),
      deviceId: String(deviceId || '').slice(0, 64),
      deviceName: String(deviceName || '').slice(0, 64),
      include: inc,
      counts,
    },
    sections,
    blobs,
  };
}

// ── Merge helpers ─────────────────────────────────────────────────────────────────────────────

function unionById(local, remote, max) {
  const out = [];
  const ids = new Set();
  for (const item of [...(Array.isArray(local) ? local : []), ...(Array.isArray(remote) ? remote : [])]) {
    if (!item || typeof item.id !== 'string' || ids.has(item.id)) continue;
    ids.add(item.id);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}
const copyName = (name) => (String(name || 'Sohbet').slice(0, 160) + ' (yedek kopyası)').trim();
function parseMeta(text) {
  try {
    return plainObject(JSON.parse(text)) || {};
  } catch {
    return {};
  }
}
function numericIds(rooms) {
  let max = 0;
  for (const r of rooms) {
    const n = Number(r.id);
    if (Number.isSafeInteger(n) && n <= 1e9 && n > max) max = n;
  }
  return max;
}

/**
 * Adds the rooms of remoteFile to baseFile. Same id: the newer updatedAt keeps the id, the other
 * version stays as a copy with a new id. Identical rooms are not copied twice.
 */
function mergeRooms(baseFile, remoteFile) {
  const db = openDb(baseFile);
  let added = 0,
    copies = 0;
  try {
    db.exec('PRAGMA foreign_keys=OFF');
    db.exec('ATTACH DATABASE ' + quote(remoteFile) + ' AS r');
    const local = new Map(db.prepare('SELECT id, meta, n FROM main.rooms').all().map((row) => [row.id, row]));
    const remote = db.prepare('SELECT id, meta, n FROM r.rooms ORDER BY rowid').all();
    const localState = parseMeta(db.prepare('SELECT body FROM main.state WHERE id=1').get()?.body || '{}');
    const remoteState = parseMeta(db.prepare('SELECT body FROM r.state WHERE id=1').get()?.body || '{}');
    const ids = new Set([...local.keys(), ...remote.map((r) => r.id)]);
    let counter = Math.max(Number(localState.counter) || 0, Number(remoteState.counter) || 0, numericIds([...local.values()]), numericIds(remote));
    const nextId = () => {
      let id;
      do id = String(++counter);
      while (ids.has(id));
      ids.add(id);
      return id;
    };
    const localGroups = new Set();
    for (const row of local.values())
      for (const b of Object.values(plainObject(parseMeta(row.meta).branches) || {})) if (typeof b?.group === 'string') localGroups.add(b.group);
    const groupMap = new Map();
    const remap = (meta, from, to, foreign) => {
      meta.id = to;
      const branches = plainObject(meta.branches);
      if (!branches) return meta;
      for (const b of Object.values(branches)) {
        if (!b || typeof b !== 'object') continue;
        if (b.variant === from) b.variant = to;
        if (foreign && typeof b.group === 'string' && localGroups.has(b.group)) {
          if (!groupMap.has(b.group)) groupMap.set(b.group, b.group + '~' + crypto.randomBytes(3).toString('hex'));
          b.group = groupMap.get(b.group);
        }
      }
      return meta;
    };
    const insertRoom = db.prepare('INSERT INTO main.rooms(id,meta,n,users) SELECT ?, ?, n, users FROM r.rooms WHERE id=?');
    const insertEvents = db.prepare(`INSERT OR IGNORE INTO main.events(hash,body,search,model,stamp)
      SELECT e.hash,e.body,e.search,e.model,e.stamp FROM r.timeline t JOIN r.events e ON e.id=t.event WHERE t.room=?`);
    const insertTimeline = db.prepare(`INSERT INTO main.timeline(room,seq,event,user_no)
      SELECT ?, t.seq, m.id, t.user_no FROM r.timeline t JOIN r.events e ON e.id=t.event JOIN main.events m ON m.hash=e.hash WHERE t.room=?`);
    const moveTimeline = db.prepare('UPDATE main.timeline SET room=? WHERE room=?');
    const moveRoom = db.prepare('UPDATE main.rooms SET id=?, meta=? WHERE id=?');
    const localHashes = db.prepare('SELECT e.hash FROM main.timeline t JOIN main.events e ON e.id=t.event WHERE t.room=? ORDER BY t.seq');
    const remoteHashes = db.prepare('SELECT e.hash FROM r.timeline t JOIN r.events e ON e.id=t.event WHERE t.room=? ORDER BY t.seq');
    const updateRoomFromRemote = db.prepare('UPDATE main.rooms SET meta=?, n=(SELECT n FROM r.rooms WHERE id=?), users=(SELECT users FROM r.rooms WHERE id=?) WHERE id=?');
    const deleteTimeline = db.prepare('DELETE FROM main.timeline WHERE room=?');
    const copyRemote = (src, dst, meta) => {
      insertRoom.run(dst, JSON.stringify(meta), src);
      insertEvents.run(src);
      insertTimeline.run(dst, src);
    };
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const rr of remote) {
        const rMeta = parseMeta(rr.meta);
        const lr = local.get(rr.id);
        if (!lr) {
          copyRemote(rr.id, rr.id, remap(rMeta, rr.id, rr.id, true));
          added++;
          continue;
        }
        if (lr.n === rr.n && lr.meta === rr.meta) continue;
        const lMeta = parseMeta(lr.meta);
        if (lr.n !== rr.n) {
          const lHashes = localHashes.all(lr.id).map((row) => row.hash);
          const rHashes = remoteHashes.all(rr.id).map((row) => row.hash);
          const minN = Math.min(lHashes.length, rHashes.length);
          let isPrefix = minN > 0;
          for (let i = 0; isPrefix && i < minN; i++) {
            const lh = Buffer.isBuffer(lHashes[i]) ? lHashes[i] : Buffer.from(lHashes[i]);
            const rh = Buffer.isBuffer(rHashes[i]) ? rHashes[i] : Buffer.from(rHashes[i]);
            if (!lh.equals(rh)) isPrefix = false;
          }
          if (isPrefix) {
            if (rr.n > lr.n && (Number(rMeta.updatedAt) || 0) >= (Number(lMeta.updatedAt) || 0)) {
              const meta = remap(rMeta, rr.id, lr.id, false);
              updateRoomFromRemote.run(JSON.stringify(meta), rr.id, rr.id, lr.id);
              insertEvents.run(rr.id);
              deleteTimeline.run(lr.id);
              insertTimeline.run(lr.id, rr.id);
              continue;
            }
            if (lr.n > rr.n && (Number(lMeta.updatedAt) || 0) >= (Number(rMeta.updatedAt) || 0)) {
              continue;
            }
          }
        }
        const copy = nextId();
        if ((Number(rMeta.updatedAt) || 0) > (Number(lMeta.updatedAt) || 0)) {
          // the local version becomes the copy, the newer one keeps the id
          const moved = remap(lMeta, lr.id, copy, false);
          moved.name = copyName(moved.name);
          moveTimeline.run(copy, lr.id);
          moveRoom.run(copy, JSON.stringify(moved), lr.id);
          copyRemote(rr.id, rr.id, remap(rMeta, rr.id, rr.id, true));
        } else {
          const meta = remap(rMeta, rr.id, copy, true);
          meta.name = copyName(meta.name);
          copyRemote(rr.id, copy, meta);
        }
        copies++;
      }
      const state = {
        ...localState,
        counter,
        folders: unionById(localState.folders, remoteState.folders, 500),
        projects: unionById(localState.projects, remoteState.projects, 100),
      };
      db.prepare('INSERT INTO main.state VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(JSON.stringify(state));
      if (db.prepare('PRAGMA main.foreign_key_check').get()) throw Error('Birleştirilen geçmiş doğrulanamadı.');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    db.exec('DETACH DATABASE r');
  } finally {
    db.close();
  }
  return { added, copies };
}

// ── Restore ───────────────────────────────────────────────────────────────────────────────────

function cleanTeams(value) {
  const v = plainObject(value);
  if (!v || jsonSize(v) > MAX_JSON_FILE) return null;
  const teams = (Array.isArray(v.teams) ? v.teams : []).filter(
    (t) => t && typeof t === 'object' && typeof t.id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(t.id) && typeof t.name === 'string',
  );
  return { ...v, teams: teams.slice(0, 500) };
}
function sidecars(name) {
  return name === HISTORY_FILE ? [name, name + '-wal', name + '-shm', name + '-journal'] : [name, name + '.bak', name + '.tmp', name + '.tmp-a'];
}

/**
 * Builds the restored files in <userData>/restore-pending/ (nothing of the profile changes yet).
 * mode 'replace': the backup's parts replace this PC's; 'merge' ("Yedek alarak birleştir"): union
 * of chats, projects and teams, this PC's settings stay.
 */
function stageRestore(payload, { userData, mode = 'replace', safeStorage = null, now = Date.now() } = {}) {
  if (typeof userData !== 'string' || !userData) throw Error('Profil klasörü bilinmiyor.');
  if (!['replace', 'merge'].includes(mode)) throw Error('Geçersiz geri yükleme türü.');
  if (!payload || !(payload.blobs instanceof Map) || !plainObject(payload.sections)) throw Error('Geçersiz yedek içeriği.');
  const { sections, blobs } = payload;
  const merge = mode === 'merge';
  const work = path.join(userData, PENDING_DIR + '.tmp-' + crypto.randomUUID());
  const files = [];
  const stage = (name, data, kind = 'replace') => {
    if (!(TARGETS.has(name) || (name.startsWith(IMAGE_DIR + '/') && IMAGE_NAME.test(name.slice(IMAGE_DIR.length + 1)))))
      throw Error('Geçersiz geri yükleme hedefi.');
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data), 'utf8');
    writeFileDurable(path.join(work, 'files', ...name.split('/')), buf);
    files.push({ name, kind, size: buf.length, sha256: sha('sha256', buf) });
  };
  let missing = [];
  fs.mkdirSync(work, { recursive: true });
  try {
    const tmp = path.join(work, 'tmp');
    fs.mkdirSync(tmp);
    // chats and projects → one history file
    const remoteBlob = blobs.get(CHATS_BLOB);
    const hasProjects = Array.isArray(sections.projects);
    if (remoteBlob || hasProjects) {
      let remoteFile = null;
      if (remoteBlob) {
        remoteFile = path.join(tmp, 'remote.sqlite');
        writeFileDurable(remoteFile, remoteBlob);
        historyInfo(remoteFile, { requireState: true });
        missing = pathsFromRooms(remoteFile);
      }
      const localSnap = snapshotHistory(userData, tmp);
      const localState = localSnap ? historyInfo(localSnap).state : {};
      let base;
      if (merge) {
        base = localSnap || (remoteFile ? copyTo(remoteFile, tmp) : emptyHistory(tmp));
        if (remoteFile && base !== remoteFile && localSnap) mergeRooms(base, remoteFile);
        if (hasProjects) {
          const state = historyInfo(base).state;
          writeState(base, { ...state, projects: unionById(state.projects, sections.projects, 100) });
        }
      } else {
        base = remoteFile ? copyTo(remoteFile, tmp) : localSnap || emptyHistory(tmp);
        const state = historyInfo(base).state;
        writeState(base, {
          ...state,
          counter: Math.max(Number(state.counter) || 0, Number(localState.counter) || 0),
          projects: hasProjects ? sections.projects.slice(0, 100) : Array.isArray(localState.projects) ? localState.projects : [],
        });
      }
      const db = openDb(base);
      try {
        if (db.prepare('PRAGMA foreign_key_check').get()) throw fail('Geri yüklenecek geçmiş doğrulanamadı.', 'damaged');
      } finally {
        db.close();
      }
      historyInfo(base);
      stage(HISTORY_FILE, fs.readFileSync(base));
    }
    for (const [name, data] of blobs) if (name !== CHATS_BLOB) stage(IMAGE_DIR + '/' + name.slice(7), data, 'add');
    // teams
    if (sections.teams !== undefined) {
      const remoteTeams = cleanTeams(sections.teams);
      if (!remoteTeams) throw fail('Yedekteki takımlar okunamadı.', 'damaged');
      if (merge) {
        const localTeams = cleanTeams(readJson(path.join(userData, TEAMS_FILE))) || { schemaVersion: 1, defaultSubagents: [], encourageSubagents: false, teams: [] };
        stage(TEAMS_FILE, { ...localTeams, teams: unionById(localTeams.teams, remoteTeams.teams, 500) });
      } else stage(TEAMS_FILE, remoteTeams);
    }
    // settings and dashboard: only when replacing; merge keeps this PC's settings
    if (!merge) {
      const settings = plainObject(sections.settings);
      const dashboard = plainObject(sections.dashboard);
      if (settings || dashboard) {
        const companion = readJson(path.join(userData, 'companion.json')) || {};
        stage('companion.json', {
          ...companion,
          ...(settings ? pick(plainObject(settings['companion.json']), COMPANION_SETTINGS) : {}),
          ...(dashboard ? pick(dashboard, COMPANION_DASHBOARD) : {}),
        });
      }
      if (settings) {
        const display = plainObject(settings['display.json']);
        if (display) stage('display.json', { ...(readJson(path.join(userData, 'display.json')) || {}), ...pick(display, DISPLAY_SETTINGS) });
        const personal = plainObject(settings['personal.json']);
        if (personal && jsonSize(personal) <= MAX_JSON_FILE) {
          const current = readJson(path.join(userData, 'personal.json')) || {};
          stage('personal.json', { ...omit(personal, PERSONAL_LOCAL_ONLY), ...pick(current, PERSONAL_LOCAL_ONLY) });
        }
        for (const name of WHOLE_SETTINGS_FILES) {
          const v = plainObject(settings[name]);
          if (v && jsonSize(v) <= MAX_JSON_FILE) stage(name, v);
        }
      }
    }
    // keys: re-encrypted with this PC's DPAPI; merge adds only the missing ones
    const keys = plainObject(sections.keys);
    if (keys && Object.keys(keys).length) {
      if (!safeStorage?.isEncryptionAvailable?.()) throw Error('Windows şifrelemesi kullanılamıyor; API anahtarları geri yüklenemez.');
      for (const name of SECRET_FILES) {
        const k = plainObject(keys[name]);
        if (!k || typeof k.value !== 'string' || k.value.length > 1024 * 1024) continue;
        if (merge && fs.existsSync(path.join(userData, name))) continue;
        stage(name, { ...omit(plainObject(k.fields) || {}, ['secret']), secret: Buffer.from(safeStorage.encryptString(k.value)).toString('base64') });
      }
    }
    const local = cleanLocal(sections.local);
    if (local && Object.keys(local).length) stage(LOCAL_RESTORE_FILE, local);
    if (!files.length) throw Error('Yedekte geri yüklenecek bir şey yok.');
    rm(tmp);
    const manifest = {
      format: 1,
      kind: 'charles-restore',
      mode,
      createdAt: now,
      source: { createdAt: Number(payload.meta?.createdAt) || 0, deviceName: String(payload.meta?.deviceName || '').slice(0, 64) },
      files,
    };
    writeFileDurable(path.join(work, 'manifest.json'), JSON.stringify(manifest));
    const pending = path.join(userData, PENDING_DIR);
    rm(pending);
    fs.renameSync(work, pending);
  } catch (e) {
    rm(work);
    throw e;
  }
  const teamMissing = pathsFromTeams(sections.teams);
  return { staged: true, mode, files: files.length, missing: dedupe([...missing, ...teamMissing]) };
}
function copyTo(file, dir) {
  const dest = path.join(dir, 'base-' + crypto.randomUUID() + '.sqlite');
  fs.copyFileSync(file, dest);
  return dest;
}

function readManifest(pending) {
  const file = path.join(pending, 'manifest.json');
  const st = fs.statSync(file);
  if (st.size > 4 * 1024 * 1024) throw Error('manifest');
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!m || m.format !== 1 || m.kind !== 'charles-restore' || !Array.isArray(m.files) || !m.files.length || m.files.length > 60000) throw Error('manifest');
  const names = new Set();
  for (const f of m.files) {
    const okName =
      typeof f?.name === 'string' && (TARGETS.has(f.name) || (f.name.startsWith(IMAGE_DIR + '/') && IMAGE_NAME.test(f.name.slice(IMAGE_DIR.length + 1))));
    if (!okName || names.has(f.name) || !['replace', 'add'].includes(f.kind) || (f.kind === 'add') !== f.name.startsWith(IMAGE_DIR + '/')) throw Error('manifest');
    names.add(f.name);
    const data = fs.readFileSync(path.join(pending, 'files', ...f.name.split('/')));
    if (data.length !== f.size || sha('sha256', data) !== f.sha256) throw Error('hash');
  }
  return m;
}
function writeJournal(userData, journal) {
  writeFileDurable(path.join(userData, JOURNAL_FILE), JSON.stringify(journal));
}
function rollback(userData, journal) {
  const backup = journal.backup;
  for (const step of [...(journal.steps || [])].reverse()) {
    const name = String(step?.name || '');
    // the journal is our own file, but its names are still checked before use
    const base = name.split('/')[0];
    const okName = TARGETS.has(name) || [...TARGETS].some((t) => sidecars(t).includes(name)) || (base === IMAGE_DIR && IMAGE_NAME.test(name.slice(IMAGE_DIR.length + 1)));
    if (!okName) continue;
    const target = path.join(userData, ...name.split('/'));
    try {
      if (step.t === 'placed' || step.t === 'add') rm(target);
      else if (step.t === 'moved') {
        const saved = path.join(backup, name);
        if (fs.existsSync(saved) && !fs.existsSync(target)) fs.renameSync(saved, target);
      }
    } catch {}
  }
}
function cleanupTemp(userData) {
  try {
    for (const n of fs.readdirSync(userData))
      if (n.startsWith('backup-tmp-') || n.startsWith(PENDING_DIR + '.tmp-')) rm(path.join(userData, n));
  } catch {}
}

/**
 * Called at start-up before any store opens. Puts a complete, verified staging in place; the
 * present files go to restore-backup-<time> first. A failed step rolls everything back; a broken
 * or partial staging is dropped without touching the profile.
 */
function applyPendingRestore({ userData, now = Date.now() } = {}) {
  if (typeof userData !== 'string' || !userData) return { applied: false };
  const journalFile = path.join(userData, JOURNAL_FILE);
  // a start that ended during an earlier apply: undo it first
  if (fs.existsSync(journalFile)) {
    let journal = null;
    try {
      journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    } catch {}
    if (journal && typeof journal.backup === 'string' && path.dirname(journal.backup) === userData && path.basename(journal.backup).startsWith('restore-backup-'))
      rollback(userData, journal);
    rm(journalFile);
    rm(path.join(userData, PENDING_DIR));
    cleanupTemp(userData);
    return { applied: false, rolledBack: true, error: 'Yarım kalan geri yükleme geri alındı; profilin önceki hâliyle açıldı.' };
  }
  cleanupTemp(userData);
  const pending = path.join(userData, PENDING_DIR);
  if (!fs.existsSync(pending)) return { applied: false };
  let manifest;
  try {
    manifest = readManifest(pending);
  } catch {
    rm(pending);
    return { applied: false, error: 'Bekleyen geri yükleme eksik ya da bozuk olduğu için yok sayıldı; profilin değişmedi.' };
  }
  let backup = path.join(userData, 'restore-backup-' + now);
  for (let i = 1; fs.existsSync(backup); i++) backup = path.join(userData, 'restore-backup-' + now + '-' + i);
  const journal = { backup, steps: [] };
  try {
    fs.mkdirSync(backup, { recursive: true });
    for (const f of manifest.files) {
      const parts = f.name.split('/');
      const staged = path.join(pending, 'files', ...parts);
      const target = path.join(userData, ...parts);
      if (f.kind === 'add') {
        if (fs.existsSync(target)) continue;
        journal.steps.push({ t: 'add', name: f.name });
        writeJournal(userData, journal);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.renameSync(staged, target);
        continue;
      }
      for (const side of sidecars(f.name)) {
        const from = path.join(userData, side);
        if (!fs.existsSync(from)) continue;
        journal.steps.push({ t: 'moved', name: side });
        writeJournal(userData, journal);
        fs.renameSync(from, path.join(backup, side));
      }
      journal.steps.push({ t: 'placed', name: f.name });
      writeJournal(userData, journal);
      fs.renameSync(staged, target);
    }
  } catch (e) {
    rollback(userData, journal);
    rm(journalFile);
    rm(pending);
    return { applied: false, rolledBack: true, error: 'Geri yükleme tamamlanamadı ve geri alındı: ' + String(e?.message || e).slice(0, 160) };
  }
  try {
    writeFileDurable(
      path.join(backup, 'restore-info.json'),
      JSON.stringify({ restoredAt: now, mode: manifest.mode, source: manifest.source, files: manifest.files.map((f) => f.name) }),
    );
  } catch {}
  rm(journalFile);
  rm(pending);
  return { applied: true, mode: manifest.mode, backup, files: manifest.files.length };
}

function hasPendingRestore(userData) {
  try {
    return fs.existsSync(path.join(userData, PENDING_DIR, 'manifest.json'));
  } catch {
    return false;
  }
}

// ── Missing folders ───────────────────────────────────────────────────────────────────────────

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const key = item.path.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= 200) break;
  }
  return out;
}
function absolute(p) {
  return typeof p === 'string' && p.length <= 1024 && (path.win32.isAbsolute(p) || path.isAbsolute(p));
}
function pathsFromRooms(file, exists = fs.existsSync) {
  const out = [];
  try {
    const db = openDb(file, true);
    try {
      for (const row of db.prepare('SELECT meta FROM rooms').all()) {
        const meta = parseMeta(row.meta);
        if (absolute(meta.cwd) && !exists(meta.cwd)) out.push({ kind: 'chat', name: String(meta.name || 'Sohbet').slice(0, 80), path: meta.cwd });
      }
    } finally {
      db.close();
    }
  } catch {}
  return out;
}
function pathsFromTeams(value, exists = fs.existsSync) {
  const out = [];
  try {
    for (const t of Array.isArray(value?.teams) ? value.teams : []) {
      for (const p of [...(Array.isArray(t?.folders) ? t.folders : []), ...(Array.isArray(t?.referenceFiles) ? t.referenceFiles : [])])
        if (absolute(p) && !exists(p)) out.push({ kind: 'team', name: String(t.name || 'Takım').slice(0, 80), path: p });
    }
  } catch {}
  return out;
}

/**
 * Folders of chats (project folders) and teams that do not exist on this PC. source: an unpacked
 * payload, or { userData } for the current profile. Never throws.
 */
function findMissingPaths(source, options = {}) {
  const exists = options.exists || ((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
  try {
    if (source?.blobs instanceof Map) {
      const out = [];
      const blob = source.blobs.get(CHATS_BLOB);
      if (blob) {
        let dir = null;
        try {
          dir = tempDir(options.tempDir || os.tmpdir());
          const file = path.join(dir, 'paths.sqlite');
          fs.writeFileSync(file, blob);
          out.push(...pathsFromRooms(file, exists));
        } catch {
        } finally {
          if (dir) rm(dir);
        }
      }
      out.push(...pathsFromTeams(source.sections?.teams, exists));
      return dedupe(out);
    }
    if (typeof source?.userData === 'string') {
      const out = [];
      const file = path.join(source.userData, HISTORY_FILE);
      if (fs.existsSync(file)) out.push(...pathsFromRooms(file, exists));
      out.push(...pathsFromTeams(readJson(path.join(source.userData, TEAMS_FILE)), exists));
      return dedupe(out);
    }
  } catch {}
  return [];
}

module.exports = {
  encrypt,
  decrypt,
  inspect,
  pack,
  unpack,
  collect,
  collectAsync,
  stageRestore,
  applyPendingRestore,
  hasPendingRestore,
  findMissingPaths,
  generateRecoveryKey,
  isRecoveryKey,
  checkPassword,
  cleanLocal,
  normalizeInclude,
  MIN_PASSWORD,
  SECRET_FILES,
  LOCAL_KEYS,
  LOCAL_PREFIXES,
  LOCAL_RESTORE_FILE,
  PENDING_DIR,
  DEFAULT_KDF,
};
