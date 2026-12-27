// v0.8.8: WhatsApp messages in Charles (Ayarlar → Eklentiler → WhatsApp → "Mesajlar Charles'ta").
//
// WhatsApp has no API for personal accounts. Charles uses GOWA, the open-source WhatsApp Web
// multi-device gateway (github.com/aldinokemal/go-whatsapp-web-multidevice, MIT): on the user's
// click Charles downloads GOWA's Windows build from its GitHub release, checks it against the
// SHA-256 GOWA publishes, keeps it in %APPDATA%\Charles\whatsapp and starts it on this computer
// only (127.0.0.1, a random port, a random password). The user links it like WhatsApp Web, by
// scanning a QR code. New messages come back to Charles through a signed webhook, also on
// 127.0.0.1. Messages are kept in memory only: nothing about them is written to disk or a log.
//
// Unofficial: WhatsApp may restrict accounts that automate. Charles only answers chats that wrote
// to the user, only when the user presses send, a few messages a minute at most.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { Receipts, parseReceipt } = require('./whatsapp-receipts.cjs');
const { GroupReceipts, parseMembership, parseRoster } = require('./whatsapp-group-receipts.cjs');

const RELEASE_API = 'https://api.github.com/repos/aldinokemal/go-whatsapp-web-multidevice/releases/latest';
const EXE = 'charles-whatsapp-gateway.exe';
const MAX_ZIP = 150 * 1024 * 1024;
const MAX_BODY = 4 * 1024 * 1024;
// v0.8.11: photos are fetched from the gateway (base64) and kept in memory only
const MAX_PHOTO = 24 * 1024 * 1024;
const PHOTO_KINDS = ['image', 'sticker'];

function photoType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// GOWA 9.x returns file_url/file_path, not inline Base64. Never fetch a CDN or
// arbitrary URL with the local bridge credentials, and never read a disk path.
function localPhotoRoute(metadata, port) {
  const base = new URL(`http://127.0.0.1:${port}`);
  for (const value of [metadata?.file_url, metadata?.file_path]) {
    if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)) continue;
    let input = value.replace(/\\/g, '/');
    if (input.startsWith('statics/')) input = '/' + input;
    try {
      const url = new URL(input, base);
      if (url.hostname === 'localhost') url.hostname = base.hostname;
      if (url.origin !== base.origin || url.username || url.password || !url.pathname.startsWith('/statics/')) continue;
      const parts = url.pathname.split('/').map(decodeURIComponent);
      if (parts.some(p => p === '.' || p === '..' || /[\\/\x00-\x1f\x7f]/.test(p))) continue;
      return url.pathname + url.search;
    } catch {}
  }
  return null;
}

async function limitedBody(res, max) {
  if (Number(res.headers?.get?.('content-length') || 0) > max) throw Error('WhatsApp köprüsünün yanıtı çok büyük.');
  if (!res.body?.getReader) {
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > max) throw Error('WhatsApp köprüsünün yanıtı çok büyük.');
    return bytes;
  }
  const reader = res.body.getReader(), parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { await reader.cancel(); throw Error('WhatsApp köprüsünün yanıtı çok büyük.'); }
      parts.push(Buffer.from(value));
    }
    return Buffer.concat(parts, size);
  } finally { reader.releaseLock(); }
}
const DEVICE = 'charles';
const SEND_LIMIT = [8, 60000]; // messages per minute
// v1.2.4: message ids remembered while Charles runs, so none is notified twice. Busy groups pass a thousand
// in a day, and a forgotten one comes again when the gateway repeats its history.
const SEEN_MAX = 20000;
const MUTE_RETRIES = 6; // tries to read whether a chat is muted while the gateway writes its database
const RECONNECT_AFTER = 30000; // a paired account may take this long to connect by itself
const UNLOCK_RETRIES = 12; // × 250 ms, for the program file of a gateway that has just ended
const DEFAULT_REPLIES = ['Tamam, bakıyorum', 'Birazdan döneceğim', 'Teşekkürler', 'Şimdi müsait değilim'];
const MEDIA = {
  image: 'Fotoğraf',
  video: 'Video',
  video_note: 'Video',
  audio: 'Sesli mesaj',
  ptt: 'Sesli mesaj',
  document: 'Belge',
  sticker: 'Çıkartma',
  location: 'Konum',
  live_location: 'Konum',
  contact: 'Kişi',
  contacts_array: 'Kişi',
  poll: 'Anket',
};

const isGroup = (jid) => /@g\.us$/.test(jid) || /@(newsletter|broadcast)$/.test(jid);
const isPerson = (jid) => /^[0-9A-Za-z.:_-]{3,64}@(s\.whatsapp\.net|lid|c\.us)$/.test(jid);
const now = () => Date.now();
/** The phone number of an account's jid ("90555…:12@s.whatsapp.net" → "90555…"). */
const phoneOf = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

/** The GOWA zip for Windows x64 and its checksums file in a release's asset list. */
function pickAssets(assets, os = 'windows', arch = process.arch === 'arm64' ? 'arm64' : 'amd64') {
  const list = Array.isArray(assets) ? assets : [];
  const zip = list.find((a) => typeof a?.name === 'string' && a.name.startsWith('whatsapp_') && a.name.endsWith(`_${os}_${arch}.zip`));
  const sums = list.find((a) => a?.name === `checksums-${os}.txt`) || list.find((a) => a?.name === 'checksums.txt');
  return zip ? { zip, sums: sums || null } : null;
}
/** SHA-256 (lowercase hex) of `name` in a "<hex>  <name>" checksums file, else GitHub's digest. */
function expectedHash(name, checksums, digest) {
  for (const line of String(checksums || '').split(/\r?\n/)) {
    const [hash, file] = line.trim().split(/\s+/);
    if (file === name && /^[0-9a-f]{64}$/i.test(hash || '')) return hash.toLowerCase();
  }
  const m = /^sha256:([0-9a-f]{64})$/i.exec(String(digest || ''));
  return m ? m[1].toLowerCase() : null;
}
/** The binary inside GOWA's zip: "windows-amd64.exe" (or a whatsapp.exe), never anything else. */
function binaryEntry(names, os = 'windows', arch = 'amd64') {
  const base = (n) => n.split('/').pop();
  const wanted = [`${os}-${arch}.exe`, `${os}-${arch}`, 'whatsapp.exe'];
  for (const w of wanted) {
    const hit = names.find((n) => !n.endsWith('/') && base(n) === w);
    if (hit) return hit;
  }
  return null;
}

function messageTime(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return 0;
  const n = Number(value);
  if (Number.isFinite(n)) return n <= 0 ? 0 : n < 1e12 ? n * 1000 : n;
  return typeof value === 'string' ? Math.max(0, Date.parse(value) || 0) : 0;
}
function replyContext(source) {
  let ctx = source.context_metadata || source;
  if (typeof ctx === 'string') {
    try { ctx = JSON.parse(ctx); } catch { return {}; }
  }
  if (!ctx?.replied_to_id) return {};
  return { replyId: String(ctx.replied_to_id).slice(0, 128),
    ...(ctx.quoted_body ? { quoted: String(ctx.quoted_body).slice(0, 300) } : {}) };
}
function mediaText(kind, text) {
  const value = String(text || '').slice(0, 4000);
  return kind === 'image' && /^🖼\uFE0F?\s*Image$/iu.test(value.trim()) ? '' : value;
}

// Never expose a sender's path, control characters or text-direction overrides as a filename.
function attachmentName(source) {
  const raw = source?.filename || source?.file_name || source?.fileName || source?.FileName;
  const file = typeof raw === 'string' && raw.split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 255);
  return file && !/^\.+$/.test(file) ? { file } : {};
}
/** A GOWA message webhook, including optional reply context. */
function parseWebhook(body) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  if (!json || json.event !== 'message' || !json.payload || typeof json.payload !== 'object') return null;
  const p = json.payload;
  const id = typeof p.id === 'string' ? p.id : '';
  const chat = typeof p.chat_id === 'string' ? p.chat_id : '';
  if (!id || !chat) return null;
  const media = Object.keys(MEDIA).find((k) => p[k] !== undefined && p[k] !== null) || null;
  const caption = media && p[media] && typeof p[media] === 'object' ? String(p[media].caption || '') : '';
  // A replay without a trustworthy time cannot establish that it is new.
  const at = messageTime(p.timestamp);
  // v0.8.9: a group message is recognised by every hint the gateway gives, not only chat_id
  const group =
    /@g\.us$/.test(chat) ||
    p.is_group === true ||
    /@g\.us$/.test(String(p.chat_jid || p.group_jid || '')) ||
    / in \S+@g\.us$/.test(String(p.from || ''));
  return {
    group,
    id: id.slice(0, 128),
    chat: (group && !/@g\.us$/.test(chat) ? String(p.chat_jid || p.group_jid || String(p.from || '').split(' in ')[1] || chat) : chat).slice(0, 128),
    from: String(p.from || chat).slice(0, 128),
    name: String(p.sender_display_name || p.from_name || '').slice(0, 80),
    text: mediaText(media, p.body) || mediaText(media, caption),
    media: media ? MEDIA[media] : null,
    kind: media || null,
    ...(media ? attachmentName(p[media]) : {}),
    at: Number.isFinite(at) ? at : 0,
    mine: p.is_from_me === true,
    ...replyContext(p),
    ...((p.is_muted === true || p.muted === true || p.is_archived === true || p.archived === true) ? { silent: true } : {}),
  };
}
// A linked device may report 123.0:7@lid or 905:3@c.us instead of the bare chat JID.
function bareJid(value) {
  return String(value || '').trim().toLowerCase()
    .replace(/(?:\.\d+)?(?::\d+)?@(?:c\.us|s\.whatsapp\.net)$/, '@s.whatsapp.net')
    .replace(/(?:\.\d+)?(?::\d+)?@lid$/, '@lid');
}
/** v0.9.13: muted / archived / pinned chats from whatsmeow_chat_settings rows ({ chat_jid, muted, archived, pinned }). */
function chatFlagsFrom(rows) {
  const muted = new Set();
  const archived = new Set();
  const pinned = new Set();
  const on = (v) => v === 1 || v === true || v === 1n || v === '1';
  for (const r of Array.isArray(rows) ? rows : []) {
    const jid = bareJid(r?.chat_jid);
    if (!jid) continue;
    if (on(r.muted)) muted.add(jid);
    if (on(r.archived)) archived.add(jid);
    if (on(r.pinned)) pinned.add(jid);
  }
  return { muted, archived, pinned };
}
/** v0.9.13: a muted chat stored as 123@lid is also 905…@s.whatsapp.net (and the other way). */
function addLinkedJids(set, pairs) {
  const byLid = new Map(), byPn = new Map();
  for (const p of Array.isArray(pairs) ? pairs : []) {
    const lid = String(p?.lid || '').split('@')[0].split(':')[0];
    const pn = String(p?.pn || '').split('@')[0].split(':')[0];
    if (lid && pn) {
      byLid.set(lid, pn);
      byPn.set(pn, lid);
    }
  }
  for (const jid of [...set]) {
    const [user, server] = jid.split('@');
    if (server === 'lid' && byLid.has(user)) set.add(byLid.get(user) + '@s.whatsapp.net');
    if (server === 's.whatsapp.net' && byPn.has(user)) set.add(byPn.get(user) + '@lid');
  }
  return set;
}
/** Stored messages of a chat (GET /chat/{jid}/messages) → the same shape, oldest first. */
function parseMessages(results) {
  const list = Array.isArray(results?.data) ? results.data : [];
  return list
    .filter((m) => m && typeof m.id === 'string' && typeof m.chat_jid === 'string')
    .map((m) => ({
      id: m.id.slice(0, 128),
      chat: m.chat_jid.slice(0, 128),
      from: String(m.sender_jid || m.chat_jid).slice(0, 128),
      name: String(m.sender_display_name || '').slice(0, 80),
      text: mediaText(m.media_type, m.content),
      media: m.media_type ? MEDIA[m.media_type] || 'Ek' : null,
      kind: m.media_type || null,
      ...(m.media_type ? attachmentName(m) : {}),
      at: messageTime(m.timestamp),
      ...replyContext(m),
      ...(m.reactions?.length ? { reactions: parseReactions(m.reactions) } : {}),
      mine: m.is_from_me === true,
    }))
    .sort((a, b) => a.at - b.at);
}
/**
 * v1.3.3: the messages a read receipt is due for, newest first. The gateway's receipt names one message,
 * so each unread one needs its own; a missed call is stored like a message but cannot be read.
 */
function unreadOf(messages, unread) {
  return messages.filter((m) => !m.mine && m.kind !== 'call').slice(-Math.min(20, Math.max(1, unread || 0))).reverse();
}
/** The emoji reactions GOWA stored with a message, oldest first. */
function parseReactions(list) {
  return (Array.isArray(list) ? list : [])
    .filter((r) => r && typeof r.emoji === 'string' && r.emoji && typeof r.sender_jid === 'string')
    .map((r) => ({
      emoji: r.emoji.slice(0, 64),
      from: bareJid(r.sender_jid).slice(0, 128),
      name: String(r.sender_display_name || '').slice(0, 80),
      mine: r.is_from_me === true,
      at: messageTime(r.timestamp),
    }));
}
/** A "message.reaction" webhook. An empty emoji takes the reaction back. */
function parseReaction(body) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const p = json?.payload;
  if (json?.event !== 'message.reaction' || !p || typeof p !== 'object') return null;
  const jids = (...values) => [...new Set(values.filter((v) => typeof v === 'string' && v && v.length <= 128).map(bareJid))];
  const chats = jids(p.chat_id, p.chat_lid);
  const id = p.reacted_message_id;
  if (!chats.length || typeof id !== 'string' || !id || id.length > 128 || typeof p.reaction !== 'string') return null;
  return {
    accounts: jids(json.device_jid, json.device_id).filter((v) => v.endsWith('@s.whatsapp.net')),
    device: typeof json.device_id === 'string' && !json.device_id.includes('@') ? json.device_id : '',
    chats,
    id,
    emoji: p.reaction.slice(0, 64),
    mine: p.is_from_me === true,
    at: messageTime(p.timestamp),
  };
}
/** "message.revoked" (deleted for everyone) and "message.deleted" (deleted on the phone): the gateway drops the stored row. */
function parseRemoval(body) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const p = json?.payload;
  const id = json?.event === 'message.revoked' ? p?.revoked_message_id : json?.event === 'message.deleted' ? p?.deleted_message_id : null;
  if (typeof id !== 'string' || !id || id.length > 128) return null;
  return {
    accounts: [json.device_jid, json.device_id].filter((v) => typeof v === 'string').map(bareJid).filter((v) => v.endsWith('@s.whatsapp.net')),
    device: typeof json.device_id === 'string' && !json.device_id.includes('@') ? json.device_id : '',
    id,
  };
}
/** "message.edited": the new text of an earlier message (original_message_id); no message of its own. */
function parseEdit(body) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const p = json?.payload;
  if (json?.event !== 'message.edited' || !p || typeof p !== 'object') return null;
  const id = p.original_message_id;
  if (typeof id !== 'string' || !id || id.length > 128 || typeof p.body !== 'string' || !p.body) return null;
  return {
    accounts: [json.device_jid, json.device_id].filter((v) => typeof v === 'string').map(bareJid).filter((v) => v.endsWith('@s.whatsapp.net')),
    device: typeof json.device_id === 'string' && !json.device_id.includes('@') ? json.device_id : '',
    chat: String(p.chat_id || '').slice(0, 128),
    id,
    text: p.body.slice(0, 4000),
    at: messageTime(p.timestamp),
  };
}
function signature(body, secret) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
}
function sameSignature(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function cleanReplies(list) {
  if (!Array.isArray(list)) throw Error('Hızlı yanıtlar bir liste olmalı.');
  if (list.length > 8) throw Error('En fazla 8 hızlı yanıt olabilir.');
  return list.map((r) => {
    const t = String(r || '').trim();
    if (!t || t.length > 120) throw Error('Her hızlı yanıt 1–120 karakter olmalı.');
    return t;
  });
}
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = require('node:net').createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

class WhatsAppLive extends EventEmitter {
  /**
   * dir: %APPDATA%\Charles\whatsapp. fetch: global fetch (tests pass a fake). spawn: child_process.spawn.
   * unzip: (bytes) → { name: Uint8Array } (fflate.unzipSync). startedAt: when Charles was opened, not
   * the gateway: that starts seconds later, and a message sent in between is new.
   */
  constructor({ dir, startedAt = now(), fetch = globalThis.fetch, spawn = require('node:child_process').spawn, unzip = (b) => require('fflate').unzipSync(b), platform = process.platform, thumbnail = null }) {
    super();
    this.thumbnail = thumbnail; // v0.8.11: (bytes, type) → small data URL or null
    this.photoJobs = new Map();
    this.photoGeneration = 0;
    this.dir = dir;
    this.startedAt = startedAt; // only messages sent from here on are notified
    this.seen = new Set(); // ids of this run's messages: a restarted gateway repeats none of them
    this.fetchImpl = fetch;
    this.spawnImpl = spawn;
    this.unzip = unzip;
    this.platform = platform;
    this.file = path.join(dir, 'settings.json');
    this.settings = { enabled: false, groups: false, autoClose: false, quickReplies: [...DEFAULT_REPLIES], version: null };
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (saved && typeof saved === 'object') {
        this.settings.enabled = saved.enabled === true;
        this.settings.groups = saved.groups === true;
        this.settings.autoClose = saved.autoClose === true;
        if (typeof saved.version === 'string') this.settings.version = saved.version.slice(0, 40);
        try {
          this.settings.quickReplies = cleanReplies(saved.quickReplies);
        } catch {}
      }
    } catch {}
    this.link = 'off'; // off | installing | starting | qr | connecting | connected | error
    this.error = '';
    this.progress = '';
    this.qr = null; // data:image/png;base64,…
    this.me = '';
    this.waitingSince = 0; // since when a paired account has been waiting for its connection
    this.child = null;
    this.port = 0;
    this.auth = '';
    this.secret = '';
    this.server = null;
    this.chats = new Map(); // jid → { jid, name, messages: [], unread, wrote }
    this.sent = [];
    this.receipts = new Receipts(); // v1.3.3: what became of the messages the user sent
    this.groupReceipts = new GroupReceipts({
      receipts: this.receipts,
      bareJid,
      read: (jid) => this.groupMembers(jid),
      pairs: (jids) => this.chatFlags(jids).pairs,
      news: (jid) => this.emit('receipt', jid),
    });
    // The user's own reactions of this run: "chat\nid" → { emoji, at }. The gateway stores only the ones
    // given on another device, never those sent through it.
    this.ownReactions = new Map();
    this.removed = new Set(); // ids of messages taken back or deleted on the phone during this run
    this.hidden = new Set(); // ids deleted from Charles, this account only (it may be for this account alone)
    this.edits = new Map(); // id → { text, at } of messages edited while Charles runs, this account only
    this.pollTimer = null;
  }
  get binary() {
    return path.join(this.dir, 'gateway', EXE);
  }
  installed() {
    try {
      return fs.statSync(this.binary).isFile();
    } catch {
      return false;
    }
  }
  saveSettings() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.settings, null, 2));
  }
  state() {
    return {
      enabled: this.settings.enabled,
      installed: this.installed(),
      version: this.settings.version,
      link: this.link,
      error: this.error,
      progress: this.progress,
      qr: this.link === 'qr' ? this.qr : null,
      me: this.me,
      groups: this.settings.groups,
      autoClose: this.settings.autoClose,
      quickReplies: [...this.settings.quickReplies],
    };
  }
  changed() {
    this.emit('state', this.state());
  }
  configure(v) {
    if (!v || typeof v !== 'object') throw Error('Geçersiz WhatsApp ayarı.');
    if ('autoClose' in v) this.settings.autoClose = v.autoClose === true;
    if ('groups' in v) {
      this.settings.groups = v.groups === true;
      // turned off: the groups' messages go away at once
      if (!this.settings.groups) {
        for (const jid of [...this.chats.keys()]) if (isGroup(jid)) this.chats.delete(jid);
        this.groupReceipts.clear();
        this.receipts.forget(isGroup);
        this.forgetReactions(isGroup);
      }
    }
    if ('quickReplies' in v) this.settings.quickReplies = cleanReplies(v.quickReplies);
    this.saveSettings();
    this.changed();
    return this.state();
  }

  // ── install ─────────────────────────────────────────────────────────────────
  async get(url, accept, limit) {
    const res = await this.fetchImpl(url, { headers: { Accept: accept, 'User-Agent': 'Charles-WhatsApp' }, redirect: 'follow' });
    if (!res.ok) throw Error(`İndirme başarısız (${res.status}).`);
    const len = Number(res.headers?.get?.('content-length') || 0);
    if (len > limit) throw Error('İndirilen dosya beklenenden büyük.');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > limit) throw Error('İndirilen dosya beklenenden büyük.');
    return buf;
  }
  async install({ stage = false } = {}) {
    if (this.platform !== 'win32') throw Error('WhatsApp köprüsü şimdilik yalnızca Windows’ta kurulabiliyor.');
    if (this.installing) return this.installing;
    this.installing = (async () => {
      const before = this.link;
      this.link = 'installing';
      this.error = '';
      this.progress = 'Sürüm bilgisi alınıyor…';
      this.changed();
      try {
        const meta = JSON.parse((await this.get(RELEASE_API, 'application/vnd.github+json', MAX_BODY)).toString('utf8'));
        const picked = pickAssets(meta.assets);
        if (!picked) throw Error('Bu bilgisayar için WhatsApp köprüsü bulunamadı.');
        const sums = picked.sums ? (await this.get(picked.sums.browser_download_url, 'application/octet-stream', 256 * 1024)).toString('utf8') : '';
        const expected = expectedHash(picked.zip.name, sums, picked.zip.digest);
        if (!expected) throw Error('WhatsApp köprüsünün doğrulama özeti bulunamadı; kurulum yapılmadı.');
        if (picked.zip.size > MAX_ZIP) throw Error('İndirilen dosya beklenenden büyük.');
        this.progress = `İndiriliyor (${Math.max(1, Math.round((picked.zip.size || 0) / 1e6))} MB)…`;
        this.changed();
        const zip = await this.get(picked.zip.browser_download_url, 'application/octet-stream', picked.zip.size || MAX_ZIP);
        this.progress = 'Doğrulanıyor…';
        this.changed();
        if ((picked.zip.size && zip.length !== picked.zip.size) || crypto.createHash('sha256').update(zip).digest('hex') !== expected)
          throw Error('İndirilen dosya doğrulanamadı (SHA-256 uyuşmuyor); kurulum yapılmadı.');
        const files = this.unzip(new Uint8Array(zip));
        const entry = binaryEntry(Object.keys(files));
        if (!entry) throw Error('WhatsApp köprüsünün paketinde program bulunamadı.');
        const dir = path.dirname(this.binary);
        fs.mkdirSync(dir, { recursive: true });
        const version = String(meta.tag_name || '').replace(/^v/, '').slice(0, 40) || null;
        if (stage) {
          // A running Windows gateway locks its executable. Activate the verified
          // replacement at the next startup, without interrupting the paired device.
          const bytes = Buffer.from(files[entry]);
          const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
          fs.writeFileSync(this.binary + '.next', bytes);
          fs.writeFileSync(this.binary + '.next.json', JSON.stringify({ version, sha256 }));
          this.link = before;
          this.progress = '';
          return version;
        }
        await this.stop();
        const temp = this.binary + '.download';
        fs.writeFileSync(temp, Buffer.from(files[entry]));
        fs.renameSync(temp, this.binary);
        this.settings.version = version;
        this.saveSettings();
        this.progress = '';
        this.link = before === 'installing' ? 'off' : before;
        this.changed();
        return this.settings.version;
      } catch (e) {
        this.link = stage ? before : 'error';
        this.error = e.message;
        this.progress = '';
        this.changed();
        throw e;
      } finally {
        this.installing = null;
      }
    })();
    return this.installing;
  }

  // ── run ─────────────────────────────────────────────────────────────────────
  activateUpgrade() {
    const next = this.binary + '.next';
    if (this.child || !fs.existsSync(next + '.json') || !fs.existsSync(next)) return false;
    const { version, sha256 } = JSON.parse(fs.readFileSync(next + '.json', 'utf8'));
    if (!/^\d+\.\d+\.\d+$/.test(version) ||
        crypto.createHash('sha256').update(fs.readFileSync(next)).digest('hex') !== sha256)
      throw Error('Bekleyen WhatsApp güncellemesi doğrulanamadı.');
    if (this.installed()) fs.copyFileSync(this.binary, this.binary + '.previous');
    fs.renameSync(next, this.binary);
    this.settings.version = version;
    this.saveSettings();
    fs.unlinkSync(next + '.json');
    return true;
  }
  async enable(on) {
    // v1.2.4: turned on in Settings (a restart finds it on): what was sent before that is old
    if (on && !this.settings.enabled) this.startedAt = Math.floor(now() / 1000) * 1000;
    this.settings.enabled = !!on;
    this.saveSettings();
    if (on) await this.start();
    else await this.stop();
    return this.state();
  }
  async start() {
    if (!this.settings.enabled) return this.state();
    if (this.child) return this.state();
    if (!this.installed()) await this.install();
    this.link = 'starting';
    this.error = '';
    this.changed();
    this.killStale();
    // Windows keeps the program file locked for a moment after its process has ended
    for (let tries = 0; ; tries++) {
      try {
        this.activateUpgrade();
        break;
      } catch (e) {
        if (['EPERM', 'EBUSY', 'EACCES'].includes(e.code) && tries < UNLOCK_RETRIES) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        this.error = e.message;
        this.changed();
        break;
      }
    }
    if (!this.settings.enabled || this.child) return this.state(); // turned off or started while waiting
    this.secret = crypto.randomBytes(24).toString('hex');
    this.auth = 'charles:' + crypto.randomBytes(18).toString('hex');
    await this.listen();
    this.port = await freePort();
    const cwd = path.dirname(this.binary);
    const env = {
      ...process.env,
      APP_UI_ENABLED: 'false',
      APP_BASIC_AUTH: this.auth,
      // the QR code and downloaded media are served from /statics, by default without a password
      APP_STATICS_REQUIRE_AUTH: 'true',
      WHATSAPP_VOIP_ENABLED: 'false',
      WHATSAPP_WEBHOOK: `http://127.0.0.1:${this.server.address().port}/whatsapp`,
      WHATSAPP_WEBHOOK_SECRET: this.secret,
      // joins and leaves tell who had to read a group's message
      WHATSAPP_WEBHOOK_EVENTS: 'message,message.reaction,message.ack,message.revoked,message.deleted,message.edited,group.participants,group.joined',
      // delivered to a contact's linked device while the phone is off counts too (9.x ignores this)
      WHATSAPP_WEBHOOK_ALL_DEVICE_RECEIPTS: 'true',
      // channels and status updates never reach Charles
      WHATSAPP_WEBHOOK_IGNORE_JIDS: '@newsletter,status@broadcast',
    };
    const child = this.spawnImpl(this.binary, ['rest', '--host=127.0.0.1', `--port=${this.port}`, '--auto-download-media=false'], {
      cwd,
      env,
      windowsHide: true,
      stdio: 'ignore', // the gateway's own output may quote messages: it goes nowhere
    });
    this.child = child;
    try {
      fs.writeFileSync(path.join(cwd, 'gateway.pid'), String(child.pid || ''));
    } catch {}
    child.on('exit', () => {
      if (this.child !== child) return;
      this.child = null;
      if (this.settings.enabled && this.link !== 'off') {
        this.link = 'error';
        this.error = 'WhatsApp köprüsü kapandı. Yeniden bağlanmak için “Yeniden başlat”a bas.';
        this.changed();
      }
    });
    child.on('error', (e) => {
      this.link = 'error';
      this.error = 'WhatsApp köprüsü başlatılamadı: ' + e.message;
      this.changed();
    });
    try {
      await this.waitHealthy();
      await this.ensureDevice();
      await this.poll();
    } catch (e) {
      this.link = 'error';
      this.error = e.message;
      this.changed();
    }
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => void this.poll().catch(() => {}), 4000);
    this.pollTimer.unref?.();
    return this.state();
  }
  /** A gateway left running by a Charles that did not close properly holds its database. */
  killStale() {
    if (this.platform !== 'win32') return;
    const file = path.join(path.dirname(this.binary), 'gateway.pid');
    let pid = 0;
    try {
      pid = Number(fs.readFileSync(file, 'utf8')) || 0;
    } catch {}
    if (!pid) return;
    try {
      const out = require('node:child_process').execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      if (out.toLowerCase().includes(EXE)) process.kill(pid);
    } catch {}
  }
  async stop() {
    ++this.photoGeneration;
    for (const c of this.chats.values()) {
      delete c.avatar;
      delete c.avatarUntil;
      delete c.avatarJid;
    }
    this.photoJobs.clear();
    clearInterval(this.pollTimer);
    this.pollTimer = null;
    const child = this.child;
    this.child = null;
    if (child) {
      try {
        child.kill();
      } catch {}
      await new Promise((r) => setTimeout(r, 300));
    }
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    this.link = 'off';
    this.qr = null;
    this.chats.clear(); // messages are never kept beyond this
    this.clearReceipts();
    this.changed();
  }
  listen() {
    if (this.server) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        if (req.method !== 'POST' || req.url !== '/whatsapp') {
          res.writeHead(404).end();
          return;
        }
        const parts = [];
        let size = 0;
        req.on('data', (c) => {
          size += c.length;
          if (size > MAX_BODY) req.destroy();
          else parts.push(c);
        });
        req.on('end', () => {
          const body = Buffer.concat(parts);
          if (!sameSignature(req.headers['x-hub-signature-256'], signature(body, this.secret))) {
            res.writeHead(401).end();
            return;
          }
          res.writeHead(200).end('ok');
          const text = body.toString('utf8');
          const m = parseWebhook(text);
          if (m) return this.receive(m);
          const reaction = parseReaction(text);
          if (reaction) return this.reacted(reaction);
          const receipt = parseReceipt(text, bareJid);
          if (receipt) return this.acknowledge(receipt);
          const removal = parseRemoval(text);
          if (removal) return this.takenBack(removal);
          const edit = parseEdit(text);
          if (edit) return this.amended(edit);
          const membership = parseMembership(text, bareJid);
          if (membership) this.membersChanged(membership);
        });
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        this.server = server;
        resolve();
      });
    });
  }
  /** form: a FormData upload instead of the JSON body (fetch writes its own Content-Type with the boundary). */
  async api(method, route, body, { raw = false, timeout = 15000, max = MAX_BODY, form = null } = {}) {
    if (!this.port) throw Error('WhatsApp köprüsü çalışmıyor.');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await this.fetchImpl(`http://127.0.0.1:${this.port}${route}`, {
        method,
        headers: {
          Authorization: 'Basic ' + Buffer.from(this.auth).toString('base64'),
          'X-Device-Id': DEVICE,
          ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
        },
        body: form || (body ? JSON.stringify(body) : undefined),
        signal: ctrl.signal,
        redirect: 'error',
      });
      const buf = await limitedBody(res, max);
      if (raw) return { ok: res.ok, status: res.status, buf, type: res.headers?.get?.('content-type') || '' };
      let json = null;
      try {
        json = JSON.parse(buf.toString('utf8'));
      } catch {}
      if (!res.ok) {
        const e = Error(json?.message || `WhatsApp köprüsü hata verdi (${res.status}).`);
        e.code = json?.code;
        e.status = res.status;
        throw e;
      }
      return json?.results ?? json;
    } finally {
      clearTimeout(timer);
    }
  }
  async waitHealthy() {
    for (let i = 0; i < 60; i++) {
      try {
        const r = await this.api('GET', '/health', null, { raw: true, timeout: 2000 });
        if (r.ok) return;
      } catch {}
      if (!this.child) throw Error('WhatsApp köprüsü başlatılamadı.');
      await new Promise((r) => setTimeout(r, 500));
    }
    throw Error('WhatsApp köprüsü yanıt vermedi.');
  }
  async ensureDevice() {
    const list = await this.api('GET', '/devices');
    // GOWA 9.x answers with the list itself, 10.x with { data, pagination }
    const devices = Array.isArray(list) ? list : Array.isArray(list?.data) ? list.data : [];
    if (!devices.some((d) => d?.id === DEVICE)) {
      try {
        await this.api('POST', '/devices', { device_id: DEVICE });
      } catch (e) {
        if (e.status !== 409 && !/already exists/i.test(e.message)) throw e;
      }
    }
  }
  async poll() {
    if (!this.child || this.polling) return;
    this.polling = true;
    try {
      const s = await this.api('GET', `/devices/${DEVICE}/status`);
      if (s?.is_logged_in) {
        const was = this.link;
        const failed = !!this.error;
        this.link = s.is_connected ? 'connected' : 'connecting';
        if (!s.is_connected) this.groupReceipts.forgetRosters();
        this.qr = null;
        this.error = ''; // an earlier poll's error is over
        this.waitingSince = 0;
        if (s.jid) {
          const me = phoneOf(s.jid);
          if (this.me && this.me !== me) this.forgetAccount(); // another account was linked
          this.me = me;
        }
        else if (!this.me) {
          try {
            // GOWA 9.x only: 10.x has no /app/status, its device status names the account
            const st = await this.api('GET', '/app/status');
            this.me = phoneOf(st?.jid);
          } catch {}
        }
        if (was !== this.link || failed) this.changed();
        return;
      }
      if (s?.jid) {
        // A paired account that is still connecting. /login would cut that connection every 4 s, so the
        // gateway gets time; it does not retry a failed first connection itself, hence the reconnect.
        // No state is sent, for the same reason as SESSION_SAVED_ERROR below.
        this.waitingSince ||= now();
        if (now() - this.waitingSince >= RECONNECT_AFTER) {
          this.waitingSince = now();
          await this.api('POST', `/devices/${DEVICE}/reconnect`, null, { timeout: 45000 }).catch(() => {});
        }
        return;
      }
      this.waitingSince = 0;
      // not linked: a fresh QR code (they last ~30 s)
      if (this.link !== 'qr' || !this.qrUntil || now() > this.qrUntil) {
        const r = await this.api('GET', `/devices/${DEVICE}/login`, null, { timeout: 45000 });
        let pathName = '';
        try {
          pathName = new URL(String(r?.qr_link || '')).pathname; // the gateway's own path only
        } catch {}
        if (pathName && pathName !== '/') {
          const img = await this.api('GET', pathName, null, { raw: true });
          if (img.ok && img.buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
            this.qr = 'data:image/png;base64,' + img.buf.toString('base64');
        }
        this.qrUntil = now() + Math.max(10, Math.min(120, Number(r?.qr_duration) || 30)) * 1000 - 2000;
        this.link = 'qr';
        this.me = ''; // no account is linked: the next one may be another
        this.forgetAccount();
        this.changed();
      }
    } catch (e) {
      // v1.2.4: SESSION_SAVED_ERROR: the saved session is still connecting, usual at the first poll. No
      // state is sent for it: main.cjs takes every WhatsApp card away when the link is not "connected",
      // also those of new messages that came before this poll.
      if (e.code === 'ALREADY_LOGGED_IN' || e.code === 'SESSION_SAVED_ERROR') return;
      if (this.link !== 'error') {
        this.error = e.message;
        this.changed();
      }
    } finally {
      this.polling = false;
    }
  }
  async logout() {
    try {
      await this.api('POST', `/devices/${DEVICE}/logout`);
    } catch {}
    this.me = '';
    this.chats.clear();
    await this.stop();
    // the gateway's session of this account goes too, and the photos, videos and files it downloaded
    // (the gateway makes both folders again at its next start)
    for (const folder of ['storages', 'statics'])
      try {
        fs.rmSync(path.join(path.dirname(this.binary), folder), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      } catch {}
    this.settings.enabled = false;
    this.saveSettings();
    this.changed();
    return this.state();
  }

  // ── messages ────────────────────────────────────────────────────────────────
  receive(m) {
    // v0.8.9: groups (and channels / status) only when "Grup mesajlarını da göster" is on
    if (m.group || isGroup(m.chat) || !isPerson(m.chat)) {
      if (!this.settings.groups || !/@g\.us$/.test(m.chat)) return;
    }
    // Gateway history remains available through conversation(). Replays must never
    // change a live preview, unread count or trigger a delayed photo/avatar update.
    if (!Number.isFinite(m.at) || m.at < this.startedAt) return;
    // each message once, also after stop() cleared or conversation() replaced the chat's list
    if (this.seen.has(m.id)) return;
    this.seen.add(m.id);
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value);
    m.chat = bareJid(m.chat);
    if (m.mine) this.markSent(m.chat, m.id, m.at); // written on the phone
    let c = this.chats.get(m.chat);
    if (!c) {
      c = { jid: m.chat, name: '', messages: [], unread: 0, wrote: false };
      this.chats.set(m.chat, c);
    }
    if (c.messages.some((x) => x.id === m.id)) return;
    c.messages.push(m);
    c.messages.sort((a, b) => a.at - b.at);
    c.messages = c.messages.slice(-20);
    if (!m.mine) {
      if (!isGroup(m.chat) && m.name) c.name = m.name;
      c.unread++;
      c.wrote = true;
      // v0.9.13: muted or archived chats are kept (the chat still shows them) but never notify
      c.silent = !!m.silent;
      c.sender = m.from;
      this.announce(c, m);
    } else c.unread = 0; // answered on the phone
    // Panel invalidation is independent of notification/mute settings.
    this.emit('chat-change');
  }
  /**
   * v1.3.3: a receipt of a contact for messages the user sent. It may come before /send/message has
   * answered, so it is kept by id; only a message known to be the user's own ever shows it.
   */
  acknowledge(r) {
    if (!this.concerns(r)) return false;
    // The user's other devices report what the user read there. Only the others count.
    const own = new Set([this.me, ...r.accounts.map(phoneOf)]);
    const isOwn = (jid) => jid.endsWith('@s.whatsapp.net') && own.has(phoneOf(jid));
    if (r.from.some(isOwn)) return false;
    const group = r.chats.find((jid) => /@g\.us$/.test(jid));
    if (group) {
      if (!this.settings.groups || !this.groupReceipts.acknowledge(group, r.from, r.ids, r.status, isOwn, r.at)) return false;
      this.emit('receipt', group);
      return true;
    }
    if (!r.chats.every(isPerson)) return false;
    const chats = this.addresses(r.chats);
    if (!r.from.some((jid) => chats.includes(jid))) return false;
    let learned = false;
    for (const id of r.ids) learned = this.receipts.set(chats, id, r.status, r.at) || learned;
    if (learned) this.emit('receipt', r.chats[0]);
    return learned;
  }
  /** Somebody reacted, or took a reaction back: the open chat is read again. It is no new message. */
  reacted(r) {
    if (!this.concerns(r)) return;
    const group = !r.chats.every(isPerson);
    if (group && (!this.settings.groups || !r.chats.some((jid) => /@g\.us$/.test(jid)))) return;
    // given on another device: it replaces an older one sent from Charles
    if (r.mine) this.setOwnReaction(r.chats, r.id, r.emoji, r.at);
    this.emit('chat-change');
  }
  /** A message was deleted for everyone, or on the phone: the copy kept in memory goes too. */
  takenBack(r) {
    if (!this.concerns(r)) return;
    this.retract(r.id);
    this.emit('chat-change');
  }
  /** The kept copies of a removed message, and an open notification card that shows it. */
  retract(id, gone = this.removed) {
    gone.add(id);
    if (gone.size > 2000) gone.delete(gone.values().next().value);
    this.edits.delete(id);
    for (const c of this.chats.values()) {
      if (!c.messages.some((m) => m.id === id)) continue;
      if (c.unread && c.messages.filter((m) => !m.mine).slice(-c.unread).some((m) => m.id === id)) c.unread--;
      c.messages = c.messages.filter((m) => m.id !== id);
      this.refreshCard(c, { gone: [id], ...(c.messages.length ? {} : { text: 'Bu mesaj silindi', sender: '', media: null, image: null }) });
    }
  }
  /** Somebody edited a message. It is no new message: nothing is counted and no card is opened. */
  amended(r) {
    if (!this.concerns(r) || (/@g\.us$/.test(r.chat) && !this.settings.groups)) return;
    if (this.edits.get(r.id)?.at > r.at) return; // a late webhook
    this.edits.delete(r.id);
    this.edits.set(r.id, { text: r.text, at: r.at });
    if (this.edits.size > 2000) this.edits.delete(this.edits.keys().next().value);
    this.rewrite(r.id, r.text, true);
    this.emit('chat-change');
  }
  /** An edit made from Charles: the copies in memory follow it, and so does an earlier edit seen here. */
  amend(id, text) {
    const old = this.edits.get(id);
    if (old) this.edits.set(id, { text, at: Math.max(old.at, now()) });
    this.rewrite(id, text);
  }
  rewrite(id, text, edited = false) {
    for (const c of this.chats.values()) {
      const m = c.messages.find((x) => x.id === id);
      if (!m) continue;
      m.text = text;
      if (edited) m.edited = true;
      this.refreshCard(c, { amended: { id, text } });
    }
  }
  /** Only changes a card that is open ('update'). extra.gone / extra.amended: for the thread the card read. */
  refreshCard(c, extra) {
    if (isGroup(c.jid) && !this.settings.groups) return;
    this.emit('message', { ...this.preview(c), ...extra, at: now(), update: true });
  }
  setOwnReaction(chats, id, emoji, at) {
    if (this.ownReaction(chats, id)?.at > at) return; // a late webhook
    for (const chat of this.addresses(chats)) {
      const key = `${chat}\n${id}`;
      this.ownReactions.delete(key);
      this.ownReactions.set(key, { emoji, at });
    }
    while (this.ownReactions.size > 2000) this.ownReactions.delete(this.ownReactions.keys().next().value);
  }
  /** What this run knows about the user's reaction to a message; undefined: nothing, ask the gateway's list. */
  ownReaction(chats, id) {
    return chats.map((chat) => this.ownReactions.get(`${chat}\n${id}`)).filter(Boolean).sort((a, b) => b.at - a.at)[0];
  }
  forgetReactions(test) {
    for (const key of [...this.ownReactions.keys()]) if (test(key.slice(0, key.indexOf('\n')))) this.ownReactions.delete(key);
  }
  /** Whether a webhook is about this gateway device and the account that is linked now. */
  concerns(r) {
    if (this.link === 'off' || (r.device && r.device !== DEVICE)) return false;
    return !(this.me && r.accounts.some((jid) => phoneOf(jid) !== this.me));
  }
  /** Somebody joined or left a group: messages sent around then have no certain "everybody". */
  membersChanged(change) {
    if (!this.settings.groups || !this.concerns(change)) return;
    if (this.groupReceipts.changed(change.group, change.at)) this.emit('receipt', change.group);
  }
  /** The other members of a group as GOWA 10.x lists them, null when that list cannot be trusted. */
  async groupMembers(jid) {
    const query = '?group_id=' + encodeURIComponent(jid);
    const [info, list] = await Promise.all([this.api('GET', '/group/info' + query), this.api('GET', '/group/participants' + query, null, { timeout: 30000 })]);
    return parseRoster(info, list, this.me, bareJid);
  }
  /** WhatsApp's server took the user's message between `since` and `until`. */
  markSent(jid, id, since, until = since) {
    const chat = bareJid(jid);
    if (/@g\.us$/.test(chat) && this.settings.groups) this.groupReceipts.sent(chat, id, since, until);
    else this.receipts.set([chat], id, 'sent');
  }
  /** The phone unlinked this account: its chats must not show, or be answered, in the next one. */
  forgetAccount() {
    ++this.photoGeneration; // a download or send still running belongs to the last account
    this.photoJobs.clear();
    this.chats.clear();
    this.groups?.clear();
    this.clearReceipts();
  }
  clearReceipts() {
    this.receipts.clear();
    this.groupReceipts.clear();
    this.ownReactions.clear();
    this.edits.clear();
    this.hidden.clear();
  }
  /** A person's chat under the phone number and the LID, as far as the gateway knows both. */
  addresses(jids) {
    const set = new Set(jids.map(bareJid));
    if (set.size === 1 && isPerson([...set][0])) addLinkedJids(set, this.chatFlags([...set]).pairs);
    return [...set];
  }
  /** 'sent' | 'delivered' | 'read' | 'played' of the user's own message, undefined when not known. */
  statusOf(chats, m) {
    return m.mine ? this.receipts.get(chats, m.id) : undefined;
  }
  /**
   * Shows a new message. While the gateway's database is locked nobody can say whether the chat is muted:
   * it is asked again a moment later, instead of losing the message or notifying a muted chat.
   */
  announce(c, m, tries = 0) {
      if (c.silent) return;
      const quiet = this.silenced(m.chat, m.from);
      if (quiet === 'unknown') {
        if (tries >= MUTE_RETRIES) return;
        const before = this.photoGeneration;
        setTimeout(() => {
          // read or answered meanwhile, a newer message of this chat, or WhatsApp was closed
          if (before === this.photoGeneration && this.chats.get(c.jid) === c && c.unread && c.messages.filter((x) => !x.mine).at(-1)?.id === m.id) this.announce(c, m, tries + 1);
        }, 250 * (tries + 1)).unref?.();
        return;
      }
      if (quiet) return;
      const generation = this.photoGeneration;
      const refresh = () => {
        if (generation !== this.photoGeneration || c.silent || this.silenced(c.jid, c.sender)) return;
        if (isGroup(c.jid) && !this.settings.groups) return;
        this.emit('message', { ...this.preview(c), update: true });
      };
      if (PHOTO_KINDS.includes(m.kind)) void this.photo(c, m).then((ok) => ok && refresh());
      if (this.port && !(c.avatarUntil > now())) void this.loadAvatar(c).then((ok) => ok && refresh());
      // v0.8.9: a group shows as the group (its name), with who wrote in the line below
      if (isGroup(m.chat) && !c.name) void this.groupName(m.chat).then((name) => {
        if (name && !c.name) {
          c.name = name;
          refresh();
        }
      });
      this.emit('message', this.preview(c));
  }
  // Check current settings before every notification, including late photo updates.
  // Never apply a group member's personal mute to the group.
  silenced(jid, sender) {
    const ids = [bareJid(jid)];
    if (isPerson(jid) && isPerson(sender)) ids.push(bareJid(sender));
    const flags = this.chatFlags(ids);
    if (flags.unavailable) return 'unknown';
    return ids.some((id) => flags.muted.has(id) || flags.archived.has(id));
  }
  /** Without ids: every chat's flags and the whole LID ↔ phone map (`pairs`), for the chat list. */
  // Only the device linked to this session. A missing/locked/older cache falls back to REST.
  historyQuery(query) {
    if (this.link !== 'connected' || !this.me) return null;
    const file = path.join(path.dirname(this.binary), 'storages', 'chatstorage.db');
    if (!fs.existsSync(file)) return null;
    let db;
    try {
      const { DatabaseSync } = require('node:sqlite');
      db = new DatabaseSync(file, { readOnly: true });
      db.exec('PRAGMA busy_timeout = 30');
      const jid = db.prepare('SELECT jid FROM devices WHERE device_id = ?').get(DEVICE)?.jid;
      if (!jid || phoneOf(jid) !== this.me) return null;
      return query(db, jid);
    } catch {
      return null;
    } finally {
      db?.close();
    }
  }
  chatFlags(ids = []) {
    const flags = { muted: new Set(), archived: new Set(), pinned: new Set(), pairs: [] };
    const file = this.binary ? path.join(path.dirname(this.binary), 'storages', 'whatsapp.db') : '';
    if (file && fs.existsSync(file)) {
      let db = null;
      try {
        const { DatabaseSync } = require('node:sqlite');
        db = new DatabaseSync(file, { readOnly: true });
        db.exec('PRAGMA busy_timeout = 40');
        // v1.3.3: an older database has no pinned column; muted and archived must still be read from it
        const hasPinned = db.prepare('PRAGMA table_info(whatsmeow_chat_settings)').all().some((column) => column.name === 'pinned');
        // compared inside SQLite: "muted for ever" is a 64-bit number JavaScript cannot hold
        const rows = db
          .prepare(`SELECT chat_jid, CASE WHEN muted_until < 0 OR CASE WHEN muted_until >= 100000000000 THEN muted_until / 1000 ELSE muted_until END > ? THEN 1 ELSE 0 END AS muted, CASE WHEN archived THEN 1 ELSE 0 END AS archived, ${hasPinned ? 'CASE WHEN pinned THEN 1 ELSE 0 END' : '0'} AS pinned FROM whatsmeow_chat_settings`)
          .all(Math.floor(now() / 1000));
        Object.assign(flags, chatFlagsFrom(rows));
        // a person's chat may be stored under the phone number or the newer LID: both count
        try {
          // Match just the incoming chat and sender instead of reading the whole address book.
          const lookup = db.prepare('SELECT lid, pn FROM whatsmeow_lid_map WHERE lid = ? OR pn = ?');
          const pairs = ids.length ? [...new Set(ids)].filter(isPerson).flatMap((id) => {
            const user = id.split('@')[0];
            return lookup.all(user, user);
          }) : db.prepare('SELECT lid, pn FROM whatsmeow_lid_map').all();
          const chat = this.chats.get(ids[0]);
          if (chat) chat.avatarJid = pairs.find((p) => p.lid + '@lid' === ids[0])?.pn;
          flags.pairs = pairs;
          for (const set of [flags.muted, flags.archived, flags.pinned]) addLinkedJids(set, pairs);
        } catch {}
      } catch {
        // A locked database is not evidence of an unmuted chat: announce() asks again.
        return { ...flags, unavailable: true };
      } finally {
        try {
          db?.close();
        } catch {}
      }
    }
    return flags;
  }
  // The gateway returns a signed CDN URL. Never forward its Basic credentials
  // or let the notification renderer load remote content.
  async loadAvatar(c) {
    const generation = this.photoGeneration;
    const jid = bareJid(c.jid);
    c.avatarUntil = now() + 5 * 60000;
    delete c.avatar;
    try {
      const phone = c.avatarJid ? c.avatarJid + '@s.whatsapp.net' : jid;
      const info = await this.api('GET', '/user/avatar?is_preview=true&phone=' + encodeURIComponent(phone), null, { timeout: 6000 });
      if (generation !== this.photoGeneration) return false;
      const url = new URL(info?.url || info?.URL);
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !/(^|\.)(whatsapp\.net|whatsapp\.com|fbcdn\.net)$/i.test(url.hostname)) return false;
      const res = await this.fetchImpl(url.href, { redirect: 'error', signal: AbortSignal.timeout(6000) });
      if (!res.ok) return false;
      const bytes = await limitedBody(res, 512 * 1024);
      const type = photoType(bytes);
      if (!type || generation !== this.photoGeneration) return false;
      const avatar = this.thumbnail ? this.thumbnail(bytes, type) : 'data:' + type + ';base64,' + bytes.toString('base64');
      if (!avatar) return false;
      c.avatar = avatar;
      c.avatarUntil = now() + 30 * 60000;
      return true;
    } catch {
      return false; // hidden, missing, or offline: show initials
    }
  }
  /**
   * v0.8.11: the picture of a photo (or sticker) message as a small data URL, kept in memory
   * with the message. GOWA may store the original in its own statics directory;
   * Charles reads only the authenticated loopback URL and keeps the preview in memory.
   */
  async photo(c, m) {
    if (m.image) return true;
    if (m.photoRetryAt > now()) return false;
    const generation = this.photoGeneration;
    const key = `${c.jid}\n${m.id}`;
    let job = this.photoJobs.get(key);
    if (!job) {
      job = (async () => {
        const attempts = m.historySticker || m.historyPreview ? 1 : 3;
        for (let attempt = 0; attempt < attempts; attempt++) {
          if (generation !== this.photoGeneration) return null;
          try {
            const response = await this.api('GET', `/message/${encodeURIComponent(m.id)}/download?phone=${encodeURIComponent(c.jid)}`, null, { raw: true, timeout: m.historySticker ? 10000 : m.historyPreview ? 35000 : 30000, max: MAX_PHOTO }); // the gateway asks the phone for an old photo and waits up to 30 s
            if (!response.ok) throw Error('Fotoğraf henüz hazır değil.');
            let bytes = response.buf;
            if (!photoType(bytes)) {
              const json = JSON.parse(bytes.toString('utf8'));
              const metadata = json?.results ?? json;
              if (typeof metadata?.data === 'string') {
                const data = metadata.data.replace(/^data:[^,]*,/, '');
                if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) return null;
                bytes = Buffer.from(data, 'base64');
              } else {
                if (Number(metadata?.file_size || 0) > MAX_PHOTO) return null;
                const route = localPhotoRoute(metadata, this.port);
                if (!route) return null;
                const file = await this.api('GET', route, null, { raw: true, timeout: 30000, max: MAX_PHOTO });
                if (!file.ok) throw Error('Fotoğraf henüz hazır değil.');
                bytes = file.buf;
              }
            }
            const type = photoType(bytes);
            if (!type || bytes.length > MAX_PHOTO) return null;
            let small = null;
            try { if (m.kind !== 'sticker') small = this.thumbnail?.(bytes, type); } catch {}
            return small || (bytes.length <= 1.5 * 1024 * 1024 ? `data:${type};base64,${bytes.toString('base64')}` : null);
          } catch {
            if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
          }
        }
        return null;
      })();
      this.photoJobs.set(key, job);
      job.finally(() => { if (this.photoJobs.get(key) === job) this.photoJobs.delete(key); });
    }
    const image = await job;
    if (generation !== this.photoGeneration) return false;
    if (image) {
      m.image = image;
      // The conversation can have refreshed its stored-message objects while
      // downloading. Update that canonical copy as well as the webhook object.
      const current = c.messages?.find(x => x.id === m.id);
      if (current) current.image = image;
    } else m.photoRetryAt = now() + 5000;
    return Boolean(image);
  }
  /** v0.8.9: a group's subject (GOWA's group info), remembered while Charles runs. */
  async groupName(jid) {
    this.groups ||= new Map();
    if (this.groups.has(jid)) return this.groups.get(jid);
    let name = '';
    try {
      const r = await this.api('GET', `/group/info?group_id=${encodeURIComponent(jid)}`);
      name = String(r?.Name || r?.GroupName?.Name || r?.name || r?.subject || '').trim().slice(0, 80);
    } catch {}
    if (name) this.groups.set(jid, name);
    return name;
  }
  preview(c) {
    const last = [...c.messages].reverse().find((m) => !m.mine) || c.messages.at(-1);
    const group = isGroup(c.jid);
    const body = last ? last.text || (last.kind === 'document' && last.file) || last.media || '' : '';
    return {
      chat: c.jid,
      last: last?.id || null,
      name: c.name || (group ? 'WhatsApp grubu' : (last?.name ?? '') || '+' + c.jid.split('@')[0]),
      group,
      sender: group && last && !last.mine ? last.name || '+' + String(last.from || '').split('@')[0].split(':')[0] : '',
      text: group && last && !last.mine && (last.name || last.from) ? `${last.name || '+' + String(last.from).split('@')[0].split(':')[0]}: ${body}` : body,
      media: last?.media || null,
      avatar: c.avatar || null,
      image: last?.image || null,
      at: last?.at || now(),
      unread: c.unread,
    };
  }
  async conversation(jid) {
    const c = this.chats.get(jid);
    if (!c) throw Error('Sohbet bulunamadı.');
    try {
      const r = await this.api('GET', `/chat/${encodeURIComponent(jid)}/messages?limit=10`);
      const list = parseMessages(r).filter((x) => !this.removed.has(x.id) && !this.hidden.has(x.id));
      for (const x of list) {
        const edit = this.edits.get(x.id);
        if (edit) Object.assign(x, { text: edit.text, edited: true });
      }
      if (list.length) {
        // photos already fetched stay with their messages
        const old = new Map(c.messages.map((x) => [x.id, x]));
        for (const x of list) {
          const o = old.get(x.id);
          if (o?.image) x.image = o.image;
          if (o?.file && !x.file) x.file = o.file;
          if (o?.photoRetryAt) x.photoRetryAt = o.photoRetryAt;
        }
        // v1.2.4: a message that came while the list was read, or that the gateway has not stored yet, stays;
        // a reply sent from Charles without an id is the same one when the list has its text
        const listed = new Set(list.map((x) => x.id));
        const mine = new Set(list.filter((x) => x.mine).map((x) => x.text));
        const kept = c.messages.filter((x) => !listed.has(x.id) && !(x.mine && x.id.startsWith('me-') && mine.has(x.text)));
        c.messages = [...list, ...kept].sort((a, b) => a.at - b.at).slice(-20);
      }
    } catch {}
    if (isGroup(jid) && !c.name) c.name = await this.groupName(jid);
    // the photos of the last messages shown in the card (at most three new downloads)
    const shown = c.messages.slice(-10);
    // v1.3.3: the text does not wait for a slow photo; the card asks again for one that is `waiting`
    const waiting = new Set(shown.filter((x) => !x.mine && PHOTO_KINDS.includes(x.kind) && !x.image).slice(-3));
    if (waiting.size) {
      let timer;
      const jobs = [...waiting].map((x) => this.photo(c, x).finally(() => waiting.delete(x)));
      await Promise.race([Promise.all(jobs), new Promise((r) => (timer = setTimeout(r, 2500)))]);
      clearTimeout(timer);
    }
    const chats = this.addresses([jid]);
    return {
      ...this.preview(c),
      ...(waiting.size ? { waiting: true } : {}),
      messages: shown.map((m) => {
        const { id, text, media, image, at, mine, name } = m;
        const status = this.statusOf(chats, m);
        return { id, text, media, ...(m.kind ? { kind: m.kind } : {}), ...(m.file ? { file: m.file } : {}), image: image || null, at, mine, name, ...(m.edited ? { edited: true } : {}), ...(status ? { status } : {}) };
      }),
    };
  }
  async markRead(jid) {
    const c = this.chats.get(jid);
    if (!c) return false;
    const unread = unreadOf(c.messages, c.unread);
    c.unread = 0;
    for (const m of unread)
      try {
        await this.api('POST', `/message/${encodeURIComponent(m.id)}/read`, { phone: jid });
      } catch {}
    return true;
  }
  /** Sends `text` to a chat that wrote to the user (a reply), when the user pressed send. */
  async reply(jid, text) {
    const c = this.chats.get(jid);
    if (!c || !c.wrote) throw Error('Yalnızca sana yazan bir sohbete yanıt verilebilir.');
    return this.send(jid, text);
  }
  /** "WhatsApp'tan Ahmet'e … at" with a saved number: straight through the gateway. */
  async sendTo(phone, text) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!/^\d{8,16}$/.test(digits)) throw Error('Geçersiz telefon numarası.');
    return this.send(digits + '@s.whatsapp.net', text);
  }
  /** One limit for everything that is sent: text, files, polls, contacts. Returns the time counted. */
  countSend() {
    const t = now();
    this.sent = this.sent.filter((x) => t - x < SEND_LIMIT[1]);
    if (this.sent.length >= SEND_LIMIT[0]) throw Error('Çok hızlı mesaj gönderiliyor; bir dakika bekle.');
    this.sent.push(t);
    return t;
  }
  async send(jid, text, replyId) {
    if (this.link !== 'connected') throw Error('WhatsApp bağlı değil.');
    text = String(text || '').trim();
    if (!text) throw Error('Mesaj boş.');
    if (text.length > 4000) throw Error('Mesaj en fazla 4000 karakter olabilir.');
    const t = this.countSend();
    const generation = this.photoGeneration;
    const r = await this.api('POST', '/send/message', { phone: jid, message: text, ...(replyId ? { reply_message_id: replyId } : {}) }).catch((e) => {
      // no answer does not mean it was not sent: sending again could write twice
      if (e?.name === 'AbortError' || e?.name === 'TimeoutError' || e?.status === 504)
        throw Object.assign(Error('WhatsApp’tan yanıt gelmedi; gönderilmiş olabilir. Yeniden göndermeden önce sohbeti kontrol et.'), { code: 'UNCERTAIN' });
      throw e;
    });
    // the gateway answers with an id only after WhatsApp's server took the message
    if (r?.message_id && generation === this.photoGeneration) this.markSent(jid, String(r.message_id), t, now());
    const c = generation === this.photoGeneration && this.chats.get(jid);
    if (c) {
      c.unread = 0;
      c.messages.push({ id: String(r?.message_id || 'me-' + t), chat: jid, from: 'me', name: '', text, media: null, at: t, mine: true, ...(replyId ? { replyId } : {}) });
      c.messages = c.messages.slice(-20);
    }
    return { id: r?.message_id || null };
  }
}

module.exports = {
  WhatsAppLive,
  pickAssets,
  expectedHash,
  binaryEntry,
  parseWebhook,
  parseReaction,
  parseMessages,
  mediaText,
  mediaLabel: kind => MEDIA[kind],
  attachmentName,
  messageTime,
  chatFlagsFrom,
  addLinkedJids,
  bareJid,
  unreadOf,
  photoType,
  localPhotoRoute,
  signature,
  cleanReplies,
  isPerson,
  isGroup,
  DEFAULT_REPLIES,
  EXE,
};
