// The WhatsApp panel in the island: the chat list, conversations and sending, all through the one
// session the user linked in Settings (whatsapp-live.cjs, the GOWA gateway on 127.0.0.1). There is no
// second WhatsApp Web login. Everything here lives in memory and goes away when the gateway stops.
//
// Routes follow GOWA's OpenAPI (10.9). An older gateway without a mute, unread, block or delete route
// answers 404 without a code, which becomes a clear "not supported" error instead of a silent success.
const { isPerson, isGroup, bareJid, messageTime, parseMessages, mediaText, mediaLabel, attachmentName, photoType, localPhotoRoute, unreadOf } = require('./whatsapp-live.cjs');

const { groupInfo, groupDetail, groupDirectory } = require('./whatsapp-group-info.cjs');
const { groupManage } = require('./whatsapp-group-manage.cjs');
const PAGE = 100; // GOWA's largest page
const MAX_CHATS = 300;
const PREVIEWS = 40; // chats whose last message is read for the list
const AVATARS = 12; // new profile pictures asked for per list
const MESSAGES = 60;
const PHOTOS = 8; // pictures fetched per opened conversation
const PHOTO_WAIT = 2500; // the rest arrive with the next refresh
const MB = 1000 * 1000;
const MAX_AUDIO = 24 * 1024 * 1024;
const OVERLAY = 30000; // a change made here wins over the gateway's database this long
const EDIT_WINDOW = 15 * 60000; // WhatsApp's own limit for editing a message
const CONTACT_FRESH = 60000;
const VOICE_KINDS = ['audio', 'ptt'];
const PHOTO_KINDS = ['image', 'sticker'];
const SIZE = { image: 20 * MB, video: 50 * MB, file: 50 * MB, audio: 16 * MB, voice: 16 * MB, sticker: 5 * MB };
const LABEL = { image: 'Fotoğraf', video: 'Video', file: 'Belge', audio: 'Sesli mesaj', voice: 'Sesli mesaj', sticker: 'Çıkartma' };
const KIND = { file: 'document', voice: 'ptt' };
const MUTE = { '8h': 28800, '1w': 604800, always: 0, 28800: 28800, 604800: 604800, 0: 0 };

const states = new WeakMap(); // WhatsAppLive → what the panel remembers of this session

function stateOf(live) {
  let s = states.get(live);
  // stop() and logout() raise photoGeneration: another account must not see the last one's chats
  if (!s || s.generation !== live.photoGeneration || s.account !== live.me) {
    s = { account: live.me, generation: live.photoGeneration, known: new Map(), direct: new Map(), changes: new Map(), last: new Map(), images: new Map(), retry: new Map(), files: new Map(), loading: new Map(), faces: new Map(), outbox: new Map(), overlay: new Map(), contacts: new Map(), edits: live.edits, flags: null, listing: null };
    states.set(live, s);
  }
  return s;
}
function fail(message, code) {
  const e = Error(message);
  if (code) e.code = code;
  return e;
}
function remember(map, key, value, max) {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value);
}
/** Runs `work` over `items`, a few at a time. One that fails does not stop the others. */
async function each(items, size, work) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      while (queue.length) {
        try {
          await work(queue.shift());
        } catch {}
      }
    }),
  );
}
const clean = (value, max) => String(value ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, max);
const labelOf = (m) => (m.kind === 'call' ? 'Gelen arama' : m.media);

/** The gateway's own words → what the user can do about it. */
function explain(live, e, { sending = false } = {}) {
  const text = String(e?.message || '');
  if ((e?.status === 404 || e?.status === 405) && !e.code) {
    const v = live.settings?.version;
    return fail(`Kurulu WhatsApp köprüsü${v ? ` (${v})` : ''} bu işlemi desteklemiyor; daha yeni bir köprü sürümü gerekiyor.`, 'UNSUPPORTED');
  }
  if (/ffmpeg|cwebp|webpmux/i.test(text)) return fail('Bu tür için bilgisayarda ffmpeg gerekiyor. Bunun yerine “dosya” olarak gönderebilirsin.', 'NEEDS_FFMPEG');
  // no answer does not mean it was not sent: sending again could write twice
  if (sending && (e?.name === 'AbortError' || e?.name === 'TimeoutError' || e?.status === 504))
    return fail('WhatsApp’tan yanıt gelmedi; gönderilmiş olabilir. Yeniden göndermeden önce sohbeti kontrol et.', 'UNCERTAIN');
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return fail('WhatsApp köprüsü zamanında yanıt vermedi.', 'TIMEOUT');
  return e instanceof Error ? e : fail('WhatsApp işlemi tamamlanamadı.');
}
async function call(live, method, route, body, options = {}) {
  const { sending, ...rest } = options;
  try {
    return await live.api(method, route, body, rest);
  } catch (e) {
    throw explain(live, e, { sending });
  }
}

// ── chats ─────────────────────────────────────────────────────────────────────
const allowed = (live, jid) => (isGroup(jid) ? /@g\.us$/.test(jid) && live.settings.groups === true : isPerson(jid));

/** The same person under the phone number and the LID: jid → the other one. */
function twins(pairs) {
  const map = new Map();
  for (const p of Array.isArray(pairs) ? pairs : []) {
    const lid = String(p?.lid || '').split('@')[0].split(':')[0];
    const pn = String(p?.pn || '').split('@')[0].split(':')[0];
    if (!lid || !pn) continue;
    map.set(lid + '@lid', pn + '@s.whatsapp.net');
    map.set(pn + '@s.whatsapp.net', lid + '@lid');
  }
  return map;
}
function readFlags(live, s) {
  const flags = live.chatFlags();
  if (!flags.unavailable || !s.flags) s.flags = { ...flags, twins: twins(flags.pairs) };
  return s.flags; // while the database is locked: the last ones read
}
function liveChats(live, s, jid) {
  return [live.chats.get(jid), live.chats.get(s.flags?.twins.get(jid))].filter(Boolean)
    .sort((a, b) => (b.messages.at(-1)?.at || 0) - (a.messages.at(-1)?.at || 0));
}
function liveChat(live, s, jid) {
  return liveChats(live, s, jid)[0] || null;
}
function nameOf(s, jid, ...names) {
  const own = names.map((n) => clean(n, 80)).find((n) => n && !/@(lid|g\.us|s\.whatsapp\.net)$/.test(n) && n !== jid.split('@')[0]);
  if (own) return own;
  if (isGroup(jid)) return 'WhatsApp grubu';
  const phone = jid.endsWith('@lid') ? s.flags?.twins.get(jid) : jid;
  return phone ? '+' + phone.split('@')[0] : 'WhatsApp kişisi';
}
function lineOf(m, group) {
  const body = m.text || (m.kind === 'document' && m.file) || labelOf(m) || '';
  return (group && !m.mine && m.name ? `${m.name}: ${body}` : body).slice(0, 300);
}
/** Every chat the gateway stores, newest first, without channels, statuses and unwanted groups. */
async function storedChats(live) {
  // Group activity and history sync can update chats.last_message_time without a message.
  // The indexed lookup also finds active chats beyond the REST page limit.
  const history = live.historyQuery?.((db, device) => db.prepare(`
    SELECT c.jid, c.name, c.archived, last.timestamp AS last, last.rowid AS seq
    FROM chats c LEFT JOIN messages last ON last.rowid=(
      SELECT m.rowid FROM messages m WHERE m.device_id=c.device_id AND m.chat_jid=c.jid
      ORDER BY m.timestamp DESC, m.rowid DESC LIMIT 1)
    WHERE c.device_id=?`).all(device));
  if (history?.length) return history.map((c) => ({
    jid: bareJid(c.jid), name: c.name, archived: !!c.archived, at: messageTime(c.last), seq: c.seq || 0,
  })).filter((c) => allowed(live, c.jid));
  const found = [];
  for (let offset = 0; offset < MAX_CHATS; offset += PAGE) {
    const r = await call(live, 'GET', `/chats?limit=${PAGE}&offset=${offset}`);
    const rows = Array.isArray(r?.data) ? r.data : [];
    for (const row of rows) {
      const jid = bareJid(row?.jid);
      if (allowed(live, jid)) found.push({ jid, name: row.name, at: messageTime(row.last_message_time), archived: row.archived === true });
    }
    if (rows.length < PAGE) break;
  }
  return found;
}
async function refreshChats(live, s) {
  const stored = await storedChats(live);
  const flags = readFlags(live, s);
  const known = new Map();
  stored.sort((a, b) => b.at - a.at || (b.seq || 0) - (a.seq || 0) || a.jid.localeCompare(b.jid));
  for (const row of stored) {
    const other = flags.twins.get(row.jid);
    if (known.has(row.jid) || known.has(other)) continue; // newest first: the older half of the same person
    known.set(row.jid, row);
  }
  if (live.settings.groups) {
    for (const entry of s.directory || []) {
      if (!allowed(live, entry.jid)) continue;
      const stored = known.get(entry.jid);
      known.set(entry.jid, { at: 0, ...stored, ...entry, name: entry.name || stored?.name, directoryOnly: !stored });
    }
  } else s.directory = null;
  s.known = known;
  includeLiveChats(live, s);
  return known;
}
function includeLiveChats(live, s) {
  const { known, flags } = s;
  // a chat that wrote a moment ago may not be stored yet
  for (const c of live.chats.values())
    if (allowed(live, c.jid) && !known.has(c.jid) && !known.has(flags.twins.get(c.jid))) known.set(c.jid, { jid: c.jid, name: c.name, at: 0, archived: false });
}
async function lastMessage(live, s, row) {
  const old = s.last.get(row.jid);
  if (old && old.at === row.at && old.seq === row.seq && !live.removed.has(old.message?.id)) return;
  const r = await live.api('GET', `/chat/${encodeURIComponent(row.jid)}/messages?limit=1`, null, { timeout: 6000 });
  s.last.set(row.jid, { at: row.at, seq: row.seq, message: parseMessages(r).at(-1) || null });
}
function faces(live, s, rows) {
  if (s.facing) return;
  const wanted = rows
    .filter((r) => !liveChat(live, s, r.jid)?.avatar)
    .map((r) => {
      let face = s.faces.get(r.jid);
      if (!face) s.faces.set(r.jid, (face = { jid: r.jid }));
      const phone = r.jid.endsWith('@lid') && s.flags.twins.get(r.jid);
      if (phone) face.avatarJid = phone.split('@')[0];
      return face;
    })
    .filter((f) => !(f.avatarUntil > Date.now()))
    .slice(0, AVATARS);
  if (!wanted.length) return;
  // not awaited: the list never waits for pictures, they are there at the next refresh
  s.facing = each(wanted, 2, (f) => live.loadAvatar(f)).finally(() => (s.facing = null));
}
const overlayOf = (s, jid) => {
  const o = s.overlay.get(jid);
  if (o && o.until > Date.now()) return o.set;
  s.overlay.delete(jid);
  return {};
};
function forgetUnread(s, jid) {
  const o = s.overlay.get(jid);
  if (o) delete o.set.unread;
}
function summary(live, s, row) {
  const linked = liveChats(live, s, row.jid);
  const c = linked[0];
  const group = isGroup(row.jid);
  const last = [s.last.get(row.jid)?.message, c?.messages.at(-1), s.outbox.get(row.jid)?.at(-1)].map((m) => (live.removed.has(m?.id) ? null : withChanges(s, row, m))).filter(Boolean).sort((a, b) => a.at - b.at).at(-1);
  const has = (set) => !!set && set.has(row.jid);
  return {
    chat: row.jid,
    name: nameOf(s, row.jid, group ? row.name || c?.name : c?.name || row.name),
    group,
    ...(row.community ? { community: true } : {}),
    ...(row.announcement ? { announcement: true } : {}),
    ...(row.parent ? { parent: row.parent } : {}),
    avatar: c?.avatar || s.faces.get(row.jid)?.avatar || null,
    text: last ? lineOf(last, group) : '',
    at: row.seq ? Math.max(row.at, last?.at || 0) : last?.at || row.at || 0,
    unread: linked.reduce((n, item) => n + (item.unread || 0), 0),
    archived: row.archived || has(s.flags?.archived),
    pinned: has(s.flags?.pinned),
    muted: has(s.flags?.muted),
    ...overlayOf(s, row.jid),
  };
}
async function list(live, s) {
  if (live.link !== 'connected') {
    return ['connecting', 'starting', 'error'].includes(live.link)
      ? { connected: false, reconnecting: true, chats: [] }
      : { connected: false, chats: [] };
  }
  // the panel may ask again before the last answer: both get the same one
  s.listing ||= (async () => {
    const rows = [...(await refreshChats(live, s)).values()];
    const top = [...rows].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, PREVIEWS);
    await each(top, 6, (row) => lastMessage(live, s, row));
    faces(live, s, top);
    // A new conversation may have arrived while the first page of previews was loading.
    includeLiveChats(live, s);
    const chats = [...s.known.values()].map((row) => summary(live, s, row))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
    // turned off or logged out while it was read
    if (live.link === 'connected' && s.account === live.me && s.generation === live.photoGeneration) return { connected: true, chats };
    return ['connecting', 'starting', 'error'].includes(live.link) && s.account === live.me && s.generation === live.photoGeneration
      ? { connected: false, reconnecting: true, chats: [] }
      : { connected: false, chats: [] };
  })().finally(() => (s.listing = null));
  return s.listing;
}
/** Only a chat of this account: one the gateway stores or that wrote to the user. */
async function resolve(live, s, value) {
  if (live.link !== 'connected') throw fail('WhatsApp bağlı değil.', 'NOT_CONNECTED');
  const jid = bareJid(typeof value === 'string' ? value.slice(0, 128) : '');
  if (!allowed(live, jid)) throw fail('Sohbet bulunamadı.', 'NO_CHAT');
  const find = () => {
    const other = s.flags?.twins.get(jid);
    return s.known.get(jid) || s.known.get(other) || s.direct.get(jid) || s.direct.get(other);
  };
  const row = find() || (await refreshChats(live, s), find());
  if (!row) throw fail('Sohbet bulunamadı.', 'NO_CHAT');
  return row;
}

// ── a conversation ────────────────────────────────────────────────────────────
/** Stored messages, what arrived meanwhile and what was just sent, each once, oldest first. */
async function messagesOf(live, s, row, limit = MESSAGES) {
  const recent = () => liveChats(live, s, row.jid).flatMap((c) => c.messages);
  let stored = [];
  try {
    stored = parseMessages(await call(live, 'GET', `/chat/${encodeURIComponent(row.jid)}/messages?limit=${limit}`));
  } catch (e) {
    if (!recent().length && !s.outbox.has(row.jid) && !((row.direct || row.directoryOnly) && e.status === 404)) throw e; // a new chat may not be stored yet
  }
  const incoming = recent(); // re-read after the request: receive() replaces the array
  const ids = new Set(stored.map((m) => m.id));
  const mine = new Set(stored.filter((m) => m.mine).map((m) => m.text));
  const missing = (m) => !ids.has(m.id) && !(m.mine && m.id.startsWith('me-') && mine.has(m.text));
  const sentHere = s.outbox.get(row.jid) || [];
  const outbox = sentHere.filter(missing);
  if (outbox.length) s.outbox.set(row.jid, outbox);
  else s.outbox.delete(row.jid);
  const all = stored.map((m) => {
    const local = incoming.find((x) => x.id === m.id) || sentHere.find((x) => x.id === m.id);
    return local ? { ...local, ...m, at: m.at || local.at, text: m.text || local.text, reactions: m.reactions } : m;
  });
  for (const m of [...incoming, ...outbox])
    if (missing(m) && !all.some((x) => x.id === m.id)) all.push(m);
  // REST sorts equal seconds by message id. Preserve actual local arrival order for bursts.
  const sequence = new Map();
  if (new Set(all.map((m) => m.at)).size < all.length) {
    live.historyQuery?.((db, device) => {
      const rows = db.prepare('SELECT id, rowid AS seq FROM messages WHERE device_id=? AND chat_jid=? ORDER BY timestamp DESC, rowid DESC LIMIT ?').all(device, row.jid, limit);
      for (const m of rows) sequence.set(m.id, m.seq);
    });
  }
  const order = (m) => sequence.get(m.id) ?? Number.MAX_SAFE_INTEGER;
  return all.filter((m) => !live.removed.has(m.id)).map((m) => withChanges(s, row, m)).filter(Boolean).sort((a, b) => a.at - b.at || order(a) - order(b)).slice(-limit);
}
async function pictures(live, s, row, messages, fast) {
  const c = live.chats.get(row.jid) || { jid: row.jid, messages: [] };
  const key = (m) => row.jid + '\n' + m.id;
  const current = () => s.generation === live.photoGeneration && s.account === live.me && live.link === 'connected' && allowed(live, row.jid);
  const pending = s.loadingImages ||= new Set();
  const wanted = messages.filter((m) => PHOTO_KINDS.includes(m.kind) && !m.image && !s.images.has(key(m)) && !(s.retry.get(key(m)) > Date.now())).slice(-PHOTOS).filter((m) => !pending.has(key(m)));
  if (!wanted.length) return;
  for (const m of wanted) pending.add(key(m));
  const work = each(wanted.reverse(), 3, async (m) => {
    try {
      if (!current()) return;
      const copy = { id: m.id, kind: m.kind };
      if (await live.photo(c, copy)) {
        if (!current()) return;
        remember(s.images, key(m), copy.image, 150);
        // A fast update may have superseded the original request while media was downloading.
        live.emit('chat-change');
      } else remember(s.retry, key(m), Date.now() + 60000, 500);
    } finally {
      pending.delete(key(m));
    }
  });
  if (fast) return;
  let timer;
  await Promise.race([work, new Promise((r) => (timer = setTimeout(r, PHOTO_WAIT)))]);
  clearTimeout(timer);
}
// Older gateways did not include a filename column. Keep their media and quotes accessible.
function historyMediaStatement(db, fields) {
  const query = 'SELECT ' + fields;
  const from = ' FROM messages WHERE device_id=? AND chat_jid=? AND id=?';
  try { return db.prepare(query + ', filename' + from); }
  catch (err) {
    if (!/no such column: filename/i.test(err.message)) throw err;
    return db.prepare(query + from);
  }
}
function quotedMessages(live, row, messages) {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const missing = messages.filter((m) => m.replyId && !byId.has(m.replyId));
  if (missing.length) live.historyQuery?.((db, device) => {
    const get = historyMediaStatement(db, 'substr(content,1,300) AS text, is_from_me AS mine, media_type AS kind');
    for (const m of missing) {
      const original = get.get(device, row.jid, m.replyId);
      if (original) byId.set(m.replyId, { ...original, ...attachmentName(original), media: mediaLabel(original.kind), text: mediaText(original.kind, original.text) });
    }
  });
  return (m) => {
    if (!m.replyId) return {};
    const original = byId.get(m.replyId);
    const name = original?.mine ? 'Siz' : original?.name || (original && !isGroup(row.jid) ? row.name : '') || 'Yanıt';
    const text = original?.text || (original?.kind === 'document' && original.file) || mediaText(original?.kind, m.quoted) || (original && labelOf(original)) || 'Mesaj geçmişte bulunamadı';
    return { quote: { name, text: text.slice(0, 300) } };
  };
}
/** Everybody's reaction to a message, one per person, the user's own last. */
function reactionsOf(live, s, row, m) {
  const people = new Map();
  let own = live.ownReaction([row.jid, s.flags?.twins.get(row.jid)], m.id);
  for (const r of m.reactions || []) {
    // the same person may be stored under the phone number and the LID
    const jid = (r.from.endsWith('@lid') && s.flags?.twins.get(r.from)) || r.from;
    if (r.mine || (live.me && jid === live.me + '@s.whatsapp.net')) {
      if (!own || r.at > own.at) own = r;
    } else if (!(people.get(jid)?.at > r.at)) people.set(jid, { ...r, name: nameOf(s, jid, r.name) });
  }
  const all = [...people.values()].sort((a, b) => a.at - b.at).map(({ emoji, name }) => ({ emoji, name, mine: false }));
  if (own?.emoji) all.push({ emoji: own.emoji, name: 'Siz', mine: true });
  return all.length ? { reactions: all } : {};
}
async function conversation(live, s, row, args) {
  const messages = await messagesOf(live, s, row);
  await pictures(live, s, row, messages, args?.fast);
  const quote = quotedMessages(live, row, messages);
  const { chat, name, group, avatar, unread, archived, pinned, muted } = summary(live, s, row);
  const last = messages.at(-1);
  const chats = [row.jid, s.flags?.twins.get(row.jid)];
  const details = (m) => {
    const author = groupAuthor(s, row, m);
    const times = m.mine && live.receipts?.timestamps?.(chats, m.id);
    return {
      ...(author ? { author: author.number || m.name || 'Kişi' } : {}),
      ...(m.pinned ? { pinned: true } : {}),
      ...(m.edited ? { edited: true } : {}),
      ...(times && Object.keys(times).length ? { times } : {}),
    };
  };
  const status = (m) => live.statusOf(chats, m); // undefined: not known, never guessed
  return {
    chat,
    name,
    group,
    ...(row.parent ? { parent: row.parent } : {}),
    ...(row.announcement ? { announcement: true } : {}),
    avatar,
    unread,
    archived,
    pinned,
    muted,
    last: last?.id || null,
    text: last ? lineOf(last, group) : '',
    at: last?.at || row.at || 0,
    messages: messages.map((m) => ({
      id: m.id,
      text: m.text,
      ...(m.file ? { file: m.file } : {}),
      kind: m.kind || null,
      media: labelOf(m) || null,
      image: m.image || s.images.get(`${row.jid}\n${m.id}`) || null,
      at: m.at,
      mine: m.mine,
      name: m.name,
      ...quote(m),
      ...details(m),
      ...reactionsOf(live, s, row, m),
      ...(status(m) ? { status: status(m) } : {}),
    })),
  };
}
async function read(live, s, row) {
  forgetUnread(s, row.jid);
  const messages = await messagesOf(live, s, row, 20);
  const [last, ...earlier] = unreadOf(messages, liveChats(live, s, row.jid).reduce((n, item) => n + item.unread, 0));
  for (const item of liveChats(live, s, row.jid)) item.unread = 0;
  const mark = (m) => call(live, 'POST', `/message/${encodeURIComponent(m.id)}/read`, { phone: row.jid });
  if (last) await mark(last);
  await each(earlier, 3, mark);
  return { ok: true };
}

// ── sending ───────────────────────────────────────────────────────────────────
/** since: when the request began. WhatsApp took the message between then and now. */
function sent(live, s, row, r, message, since) {
  const c = liveChat(live, s, row.jid);
  if (c) c.unread = 0;
  forgetUnread(s, row.jid);
  const at = Date.now();
  const id = clean(r?.message_id, 128) || null;
  if (id && s.generation === live.photoGeneration) live.markSent(row.jid, id, since ?? at, at);
  const m = { id: id || 'me-' + at, chat: row.jid, from: 'me', name: '', text: '', media: null, kind: null, at, mine: true, ...message };
  s.outbox.set(row.jid, [...(s.outbox.get(row.jid) || []), m].slice(-20));
  return { id };
}
async function send(live, s, row, args) {
  const text = String(args.text ?? '').trim();
  let r;
  try {
    const replyId = await replyTo(live, s, row, args);
    currentSession(live, s, row);
    r = await live.send(row.jid, text, replyId); // checks the text and the limit
  } catch (e) {
    throw explain(live, e, { sending: true });
  }
  currentSession(live, s, row);
  if (args.replyId && r.id) remember(s.changes, row.jid + '\n' + r.id, { replyId: args.replyId }, 2000);
  // live.send adds it to a chat it knows
  if (live.chats.has(row.jid)) {
    forgetUnread(s, row.jid);
    return { id: r.id };
  }
  return sent(live, s, row, { message_id: r.id }, { text });
}
async function post(live, route, body, options) {
  live.countSend();
  return call(live, 'POST', route, body, { timeout: 30000, ...options, sending: true });
}

function toBuffer(value) {
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  throw fail('Dosya okunamadı.');
}
const ascii = (b, from, to) => b.toString('latin1', from, to);
/** What the bytes are, whatever the page or the file name says. */
function videoType(b) {
  if (ascii(b, 4, 8) === 'ftyp') return ascii(b, 8, 12) === 'qt  ' ? null : 'video/mp4';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'AVI ') return 'video/x-msvideo';
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3 && b.subarray(0, 64).includes('matroska')) return 'video/x-matroska';
  return null;
}
function audioType(b) {
  if (ascii(b, 0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(b, 0, 3) === 'ID3') return 'audio/mpeg';
  if (ascii(b, 0, 4) === 'fLaC') return 'audio/flac';
  if (ascii(b, 0, 5) === '#!AMR') return 'audio/amr';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return 'audio/wav';
  if (ascii(b, 4, 8) === 'ftyp') return 'audio/mp4';
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (b.length > 2 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (b.length > 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return 'audio/mpeg';
  return null;
}
function fileName(value, fallback) {
  const name = clean(String(value ?? '').split(/[\\/]/).pop(), Infinity).replace(/[<>:"|?*\n\r\t]/g, '_').replace(/^\.+/, '');
  if (name.length <= 120) return name || fallback;
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(name)?.[0] || '';
  return name.slice(0, 120 - ext.length) + ext;
}
/** Checks an upload and gives the route, the form field, the type and the bytes the gateway takes. */
function prepare(args) {
  const kind = String(args.kind || '');
  if (!Object.hasOwn(SIZE, kind)) throw fail('Bu dosya türü gönderilemiyor.');
  let bytes = toBuffer(args.bytes);
  if (!bytes.length) throw fail('Dosya boş.');
  if (bytes.length > SIZE[kind]) throw fail(`Dosya çok büyük (en fazla ${SIZE[kind] / MB} MB).`);
  if (kind === 'image') {
    const type = photoType(bytes);
    if (type !== 'image/jpeg' && type !== 'image/png') throw fail('Fotoğraf JPG veya PNG olmalı; diğer türleri dosya olarak gönder.');
    return { kind, bytes, type, field: 'image', name: fileName(args.filename, type === 'image/png' ? 'foto.png' : 'foto.jpg') };
  }
  if (kind === 'sticker') {
    const type = photoType(bytes);
    if (!type) throw fail('Çıkartma PNG, JPG, GIF veya WebP olmalı.');
    return { kind, bytes, type, field: 'sticker', name: 'cikartma.' + type.split('/')[1] };
  }
  if (kind === 'video') {
    const type = videoType(bytes);
    if (!type) throw fail('Video MP4, MKV veya AVI olmalı; diğer türleri dosya olarak gönder.');
    return { kind, bytes, type, field: 'video', name: fileName(args.filename, 'video.mp4') };
  }
  if (kind === 'file') {
    const mime = String(args.mime || '').split(';')[0].trim().toLowerCase();
    const type = /^[a-z0-9][a-z0-9.+-]{0,63}\/[a-z0-9][a-z0-9.+-]{0,99}$/.test(mime) ? mime : 'application/octet-stream';
    return { kind, bytes, type, field: 'file', name: fileName(args.filename, 'dosya') };
  }
  let type = audioType(bytes);
  if (type === 'audio/webm') {
    bytes = webmToOgg(bytes); // what MediaRecorder writes; WhatsApp plays only Ogg
    type = 'audio/ogg';
  }
  if (!type) throw fail('Ses dosyası tanınmadı.');
  // without an extension the gateway looks at the bytes, not at Windows' file type list
  if (type === 'audio/ogg') return { kind, bytes, type, field: 'audio', name: 'ses' };
  if (type === 'audio/mp4') type = 'audio/m4a'; // the same format under the name the gateway knows
  const ext = { 'audio/mpeg': 'mp3', 'audio/m4a': 'm4a' }[type];
  return { kind, bytes, type, field: 'audio', name: fileName(args.filename, ext ? 'ses.' + ext : 'ses') };
}
async function media(live, s, row, args) {
  const file = prepare(args);
  const caption = ['image', 'video', 'file'].includes(file.kind) ? clean(args.caption, 1000) : '';
  const form = new FormData();
  form.append('phone', row.jid);
  if (caption) form.append('caption', caption);
  const replyId = await replyTo(live, s, row, args);
  currentSession(live, s, row);
  if (replyId) form.append('reply_message_id', replyId);
  if (file.kind === 'voice') form.append('ptt', 'true');
  form.append(file.field, new Blob([file.bytes], { type: file.type }), file.name);
  const since = Date.now();
  const r = await post(live, '/send/' + file.field, null, { form, timeout: 180000 });
  const image = file.kind === 'sticker'
    ? 'data:' + file.type + ';base64,' + file.bytes.toString('base64')
    : file.kind === 'image' && live.thumbnail ? live.thumbnail(file.bytes, file.type) : null;
  const result = sent(live, s, row, r, { text: caption || (file.kind === 'file' ? file.name : ''), media: LABEL[file.kind], ...(file.kind === 'file' ? { file: file.name } : {}), kind: KIND[file.kind] || file.kind, ...(image ? { image } : {}) }, since);
  if (replyId && result.id) remember(s.changes, row.jid + '\n' + result.id, { replyId }, 2000);
  if (image && result.id) remember(s.images, `${row.jid}\n${result.id}`, image, 150);
  return result;
}
async function poll(live, s, row, args) {
  const question = clean(args.question, 256);
  const options = (Array.isArray(args.options) ? args.options : []).map((o) => clean(o, 101)).filter(Boolean);
  if (!question || question.length > 255) throw fail('Anket sorusu 1–255 karakter olmalı.');
  if (options.length < 2 || options.length > 12) throw fail('Ankette 2–12 seçenek olmalı.');
  if (options.some((o) => o.length > 100)) throw fail('Her seçenek en fazla 100 karakter olabilir.');
  if (new Set(options).size !== options.length) throw fail('Anket seçenekleri birbirinden farklı olmalı.');
  const since = Date.now();
  const r = await post(live, '/send/poll', { phone: row.jid, question, options, max_answer: 1 });
  return sent(live, s, row, r, { text: question, media: 'Anket', kind: 'poll' }, since);
}
async function contact(live, s, row, args) {
  const name = clean(args.name, 80).replace(/\s+/g, ' ');
  const phone = String(args.phone || '').replace(/\D/g, '').replace(/^00/, '');
  if (!name) throw fail('Kişinin adı boş.');
  if (!/^[1-9]\d{7,14}$/.test(phone)) throw fail('Telefon numarasını ülke koduyla yaz (ör. 90…).');
  const since = Date.now();
  const r = await post(live, '/send/contact', { phone: row.jid, contact_name: name, contact_phone: phone });
  return sent(live, s, row, r, { text: name, media: 'Kişi', kind: 'contact' }, since);
}

function reactionEmoji(value) {
  const emoji = typeof value === 'string' ? value.trim() : null;
  if (emoji === '') return emoji; // takes the reaction back
  const one = emoji && emoji.length <= 64 && [...new Intl.Segmenter().segment(emoji)].length === 1;
  if (!one || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(emoji)) throw fail('Tepki tek bir emoji olmalı.');
  return emoji;
}
/** When WhatsApp's server took the reaction ("… (server timestamp: 2026-01-01 12:00:00 +0300 +03)"). */
function serverTime(r) {
  const m = /server timestamp: (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)? ([+-]\d\d)(\d\d)/.exec(String(r?.status || ''));
  return (m && Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`)) || Math.floor(Date.now() / 1000) * 1000;
}
/** Sets, changes or (with an empty emoji) takes back the user's reaction to a message. */
async function react(live, s, row, args) {
  const id = typeof args.id === 'string' ? args.id : '';
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(id) || id.startsWith('me-')) throw fail('Mesaj bulunamadı.');
  const emoji = reactionEmoji(args.emoji);
  const key = `${row.jid}\n${id}`;
  s.reacting ||= new Map(); // chat + message → the last one on its way: a quick change must not overtake it
  const work = (s.reacting.get(key) || Promise.resolve()).catch(() => {}).then(async () => {
    const m = (await messagesOf(live, s, row, PAGE)).find((x) => x.id === id);
    if (!m || m.kind === 'call') throw fail('Mesaj bulunamadı.');
    // the gateway takes a message it has not stored for the user's own and would react to the wrong one
    if (!m.mine && liveChats(live, s, row.jid).some((c) => c.messages.includes(m))) throw fail('Mesaj henüz hazır değil; biraz sonra yeniden dene.');
    // turned off or another account while it was looked up
    if (live.link !== 'connected' || s.generation !== live.photoGeneration || s.account !== live.me) throw fail('WhatsApp bağlı değil.', 'NOT_CONNECTED');
    const r = await post(live, `/message/${encodeURIComponent(id)}/reaction`, { phone: row.jid, emoji });
    // the gateway does not store what is sent through it
    if (s.generation === live.photoGeneration && s.account === live.me) live.setOwnReaction([row.jid], id, emoji, serverTime(r));
  });
  s.reacting.set(key, work);
  try {
    await work;
  } finally {
    if (s.reacting.get(key) === work) s.reacting.delete(key);
  }
  return { ok: true };
}

// ── listening ─────────────────────────────────────────────────────────────────
async function audio(live, s, row, args) {
  const id = String(args.id || '');
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(id)) throw fail('Mesaj bulunamadı.');
  // the message has to be a voice message of this chat, not any id the page sends
  const m = (await messagesOf(live, s, row, PAGE)).find((x) => x.id === id);
  if (!m || !VOICE_KINDS.includes(m.kind)) throw fail('Sesli mesaj bulunamadı.');
  const options = { raw: true, timeout: 45000, max: MAX_AUDIO };
  const answer = await call(live, 'GET', `/message/${encodeURIComponent(id)}/download?phone=${encodeURIComponent(row.jid)}`, null, options);
  let bytes = answer.buf;
  if (answer.ok && !audioType(bytes)) {
    let info = null;
    try {
      const json = JSON.parse(bytes.toString('utf8'));
      info = json?.results ?? json;
    } catch {}
    if (Number(info?.file_size || 0) > MAX_AUDIO) throw fail('Ses dosyası çok büyük.');
    // only the gateway's own /statics path: never a disk path or another server
    const route = localPhotoRoute(info, live.port);
    const file = route && (await call(live, 'GET', route, null, options));
    bytes = file?.ok ? file.buf : null;
  } else if (!answer.ok) bytes = null;
  const type = bytes && audioType(bytes);
  if (!type) throw fail('Sesli mesaj indirilemedi.');
  if (type === 'audio/amr') throw fail('Bu ses biçimi burada oynatılamıyor.');
  return `data:${type};base64,${bytes.toString('base64')}`;
}

/**
 * v1.3.3: the user really started an incoming voice message: tell its sender it was played. The gateway stores
 * voice notes as `audio` too, so both kinds count; a sound sent as a document does not. Once per message.
 */
async function played(live, s, row, args) {
  const id = typeof args.id === 'string' ? args.id : '';
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(id)) throw fail('Mesaj bulunamadı.');
  s.played ||= new Map(); // chat + message → the one receipt, on its way or sent
  const key = `${row.jid}\n${id}`;
  if (!s.played.has(key)) {
    const work = (async () => {
      const m = (await messagesOf(live, s, row, PAGE)).find((x) => x.id === id);
      const chats = [row.jid, s.flags?.twins.get(row.jid)];
      if (!m || m.mine || !VOICE_KINDS.includes(m.kind) || !chats.includes(bareJid(m.chat))) throw fail('Gelen sesli mesaj bulunamadı.');
      // turned off or another account while it was looked up
      if (live.link !== 'connected' || s.generation !== live.photoGeneration) throw fail('WhatsApp bağlı değil.', 'NOT_CONNECTED');
      await call(live, 'POST', `/message/${encodeURIComponent(id)}/played`, { phone: row.jid });
    })();
    remember(s.played, key, work, 500);
    // a failed one may be tried again the next time it is played
    work.catch(() => s.played.get(key) === work && s.played.delete(key));
  }
  await s.played.get(key);
  return { ok: true };
}

// Only act on messages from a resolved conversation. Never take the author, ownership,
// source content or a gateway path from the renderer.
function currentSession(live, s, row) {
  if (live.link !== 'connected' || s.generation !== live.photoGeneration || s.account !== live.me || !allowed(live, row.jid))
    throw fail('WhatsApp bağlı değil veya WhatsApp oturumu değişti.', 'NOT_CONNECTED');
}
function groupAuthor(s, row, m) {
  if (m.mine || !isGroup(row.jid)) return null;
  const from = bareJid(m.from);
  if (!isPerson(from)) return null;
  const phone = from.endsWith('@lid') ? s.flags?.twins.get(from) : from;
  const number = /^\d+@s\.whatsapp\.net$/.test(phone) ? '+' + phone.split('@')[0] : '';
  return { from, number };
}
function withChanges(s, row, m) {
  if (!m) return null;
  const amended = s.edits?.get(m.id); // edited on WhatsApp while Charles runs
  if (amended) m = { ...m, text: amended.text, edited: true };
  const change = s.changes.get(row.jid + '\n' + m.id);
  if (!change) return m;
  if (change.deleted) return null;
  const data = { ...m };
  if (change.editUntil > Date.now() && (m.text === change.original || change.earlier?.includes(m.text))) data.text = change.text;
  if (change.edited) data.edited = true;
  if (change.pinUntil != null) data.pinned = change.pinUntil > Date.now();
  if (change.replyId) data.replyId = change.replyId;
  return data;
}
async function targetMessage(live, s, row, id) {
  if (typeof id !== 'string' || !/^[\w.:-]{1,128}$/.test(id) || id.startsWith('me-') || id === '.' || id === '..')
    throw fail('Geçersiz mesaj.');
  const m = (await messagesOf(live, s, row, PAGE)).find((item) => item.id === id);
  currentSession(live, s, row);
  if (!m || m.kind === 'call' || ![row.jid, s.flags?.twins.get(row.jid)].includes(bareJid(m.chat)))
    throw fail('Bu sohbette mesaj bulunamadı.');
  return m;
}
async function replyTo(live, s, row, args) {
  if (args.replyId == null) return;
  const source = args.replyChat ? await resolve(live, s, args.replyChat) : row;
  const m = await targetMessage(live, s, source, args.replyId);
  if (row.jid !== source.jid) {
    const author = groupAuthor(s, source, m);
    if (!author || ![row.jid, s.flags?.twins.get(row.jid)].includes(author.from)) throw fail('Özel yanıt alıcısı değişti.');
  }
  return m.id;
}
/** A person picked in a group: their chat, opened here if this account has none yet. */
function privateChat(s, jid, name) {
  const known = s.known.get(jid) || s.known.get(s.flags?.twins.get(jid));
  if (known) return { chat: known.jid, name: nameOf(s, known.jid, known.name, name) };
  const person = { jid, name: nameOf(s, jid, name), at: 0, direct: true };
  remember(s.direct, jid, person, 50);
  return { chat: jid, name: person.name };
}
/** The same from the member list: only a current member of this group, never the user. */
async function privateMember(live, s, row, id) {
  if (!isGroup(row.jid)) throw fail('Grup bulunamadı.');
  const detail = await groupDetail(live, s, row, {});
  currentSession(live, s, row);
  const member = detail.members.find((x) => x.id === id && !x.me);
  if (!member) throw fail('Üye bu grupta bulunamadı.');
  return privateChat(s, member.id, member.name);
}
async function messageAction(live, s, row, args) {
  const { id, op } = args;
  if (!['private', 'pin', 'unpin', 'update', 'delete', 'revoke', 'forward'].includes(op))
    throw fail('Bilinmeyen mesaj işlemi.');
  if (op === 'private' && args.member != null) return privateMember(live, s, row, args.member);
  const m = await targetMessage(live, s, row, id);
  if (op === 'private') {
    const author = groupAuthor(s, row, m);
    if (!author) throw fail('Gönderen bulunamadı.');
    return privateChat(s, author.from, m.name);
  }
  const body = { phone: row.jid };
  const change = {};
  if (op === 'update' || op === 'revoke') {
    if (!m.mine) throw fail('Bu işlem sadece kendi mesajların için kullanılabilir.');
    if (op === 'update') {
      const text = typeof args.text === 'string' ? args.text.trim() : '';
      if (m.kind && !['text', 'image', 'document'].includes(m.kind)) throw fail('Bu mesaj düzenlenemiyor.');
      if (!text || text.length > (m.kind && m.kind !== 'text' ? 1000 : 4000)) throw fail('Mesaj boş veya çok uzun.');
      if (m.at > 0 && Date.now() - m.at > EDIT_WINDOW) throw fail('Mesaj yalnızca ilk 15 dakika içinde düzenlenebilir.');
      if (m.kind && m.kind !== 'text') body.media_type = m.kind;
      body.message = text;
      // the gateway may still hold any earlier text of an edit that is not stored yet
      const prior = s.changes.get(row.jid + '\n' + id);
      change.earlier = prior?.editUntil > Date.now() ? [...(prior.earlier || []), prior.original] : [];
      change.original = m.text;
      change.text = text;
      change.edited = true;
      change.editUntil = Date.now() + OVERLAY;
    }
  }
  if (op === 'pin') {
    if (![86400, 604800, 2592000].includes(args.duration)) throw fail('Geçersiz sabitleme süresi.');
    body.duration = args.duration;
    change.pinUntil = Date.now() + body.duration * 1000;
  }
  if (op === 'unpin') change.pinUntil = 0;
  const route = '/message/' + encodeURIComponent(id) + '/' + op;
  if (op === 'forward') {
    const dest = await resolve(live, s, args.to);
    if (dest.community) throw fail('Topluluk içinden bir grup seçin.');
    currentSession(live, s, row);
    currentSession(live, s, dest);
    const since = Date.now();
    const result = await post(live, route, { phone: dest.jid });
    currentSession(live, s, dest);
    return sent(live, s, dest, result, { text: m.text, kind: m.kind, media: m.media, ...(m.file ? { file: m.file } : {}) }, since);
  }
  await call(live, 'POST', route, body, { timeout: 30000 });
  currentSession(live, s, row);
  const key = row.jid + '\n' + id;
  if (op === 'delete' || op === 'revoke') {
    change.deleted = true;
    s.images.delete(key);
    live.retract(id, live.hidden); // an open notification card drops it too
    if (s.outbox.has(row.jid)) s.outbox.set(row.jid, s.outbox.get(row.jid).filter((x) => x.id !== id));
  }
  if (change.deleted || op === 'update') s.last.delete(row.jid);
  if (op === 'update') live.amend(id, change.text);
  remember(s.changes, key, change.deleted ? change : { ...s.changes.get(key), ...change }, 2000);
  return { ok: true };
}

// ── chat menu ─────────────────────────────────────────────────────────────────
async function chatAction(live, s, row, args) {
  const op = String(args.op || '');
  const chat = `/chat/${encodeURIComponent(row.jid)}`;
  const set = (values) => {
    s.overlay.set(row.jid, { until: Date.now() + OVERLAY, set: { ...overlayOf(s, row.jid), ...values } });
    return { ok: true };
  };
  if (op === 'archive' || op === 'unarchive') {
    await call(live, 'POST', chat + '/archive', { archived: op === 'archive' });
    return set({ archived: op === 'archive' });
  }
  if (op === 'pin' || op === 'unpin') {
    await call(live, 'POST', chat + '/pin', { pinned: op === 'pin' });
    return set({ pinned: op === 'pin' });
  }
  if (op === 'mute') {
    const duration = args.duration ?? 'always';
    if (!['string', 'number'].includes(typeof duration) || !Object.hasOwn(MUTE, duration)) throw fail('Sessize alma süresi 8 saat, 1 hafta veya her zaman olabilir.');
    await call(live, 'POST', chat + '/mute', { muted: true, duration_seconds: MUTE[duration] });
    return set({ muted: true });
  }
  if (op === 'unmute') {
    await call(live, 'POST', chat + '/mute', { muted: false });
    return set({ muted: false });
  }
  if (op === 'read') {
    const done = await read(live, s, row);
    // also takes away the phone's own "marked as unread" dot, where the gateway can
    await live.api('POST', chat + '/read', { read: true }).catch(() => {});
    return done;
  }
  if (op === 'unread') {
    await call(live, 'POST', chat + '/read', { read: false });
    return set({ unread: Math.max(1, liveChat(live, s, row.jid)?.unread || 0) });
  }
  if (op === 'block' || op === 'unblock') {
    if (isGroup(row.jid)) throw fail('Gruplar engellenemez.');
    try {
      await call(live, 'POST', '/user/' + op, { phone: row.jid });
    } finally {
      // also after an error: the change may have been made
      for (const jid of [row.jid, s.flags?.twins.get(row.jid)]) s.contacts.delete(jid);
    }
    return { ok: true };
  }
  if (op === 'delete') {
    await call(live, 'POST', chat + '/delete');
    const other = s.flags?.twins.get(row.jid);
    for (const jid of [row.jid, other]) {
      live.chats.delete(jid);
      for (const map of [s.known, s.direct, s.last, s.faces, s.outbox, s.overlay]) map.delete(jid);
    }
    live.forgetReactions((jid) => jid === row.jid || jid === other);
    for (const key of [...s.images.keys()]) if (key.startsWith(row.jid + '\n')) s.images.delete(key);
    return { ok: true };
  }
  // GOWA can only delete a whole chat: that must never happen in place of clearing it
  if (op === 'clear') throw fail('WhatsApp köprüsü sohbeti temizlemeyi desteklemiyor.', 'UNSUPPORTED');
  throw fail('Bilinmeyen sohbet işlemi.');
}

// Discover all distinct stickers in the linked account without opening chats or marking them read.
// Only load visible pages. Keys, source chats and message ids stay in the main process.
async function stickers(live, s, args) {
  if (live.link !== 'connected') throw fail('WhatsApp bağlı değil.');
  const offset = Math.max(0, Number.isSafeInteger(args?.offset) ? args.offset : 0);
  if (!offset || !s.stickers || s.groups !== live.settings.groups) {
    const rows = live.historyQuery?.((db, device) => db.prepare(`
      SELECT chat_jid, id, hex(file_sha256) AS hash FROM messages
      WHERE device_id=? AND media_type='sticker' ORDER BY timestamp DESC, id DESC`).all(device));
    if (!rows) throw fail('WhatsApp çıkartma geçmişi şu anda okunamıyor.');
    const seen = new Set();
    s.groups = live.settings.groups;
    s.stickers = rows.filter((m) => {
      if (!allowed(live, m.chat_jid) || !m.id || (m.hash && seen.has(m.hash))) return false;
      if (m.hash) seen.add(m.hash);
      return true;
    });
  }
  const page = s.stickers.slice(offset, offset + 12);
  const current = () => s.account === live.me && s.generation === live.photoGeneration && live.link === 'connected';
  const images = new Map();
  await each(page, 3, async (m) => {
    if (!current() || !allowed(live, m.chat_jid)) return;
    const key = m.chat_jid + '\n' + m.id;
    const copy = { id: m.id, kind: 'sticker', historySticker: true };
    if (!s.images.has(key) && await live.photo({ jid: m.chat_jid }, copy)) remember(s.images, key, copy.image, 150);
    if (s.images.has(key)) images.set(m, s.images.get(key));
  });
  if (!current() || s.groups !== live.settings.groups) throw fail('WhatsApp oturumu değişti.');
  return { images: page.map((m) => images.get(m)).filter(Boolean), total: s.stickers.length, next: offset + page.length, failed: page.length - images.size };
}

async function mediaMessage(live, s, row, id) {
  currentSession(live, s, row);
  if (typeof id !== 'string' || !/^[\w.:-]{1,128}$/.test(id) || ['.', '..'].includes(id) ||
      id.startsWith('me-') || live.removed.has(id) || live.hidden.has(id)) throw fail('Geçersiz mesaj.');
  const archived = live.historyQuery?.((db, device) =>
    historyMediaStatement(db, 'id, media_type AS kind')
      .get(device, row.jid, id));
  if (!archived) return targetMessage(live, s, row, id);
  const m = withChanges(s, row, { ...archived, ...attachmentName(archived) });
  if (!m) throw fail('Mesaj bulunamadı.');
  return m;
}

async function originalImage(live, s, row, args) {
  const m = await mediaMessage(live, s, row, args.id);
  if (!PHOTO_KINDS.includes(m.kind)) throw fail('Bu mesaj bir görsel değil.');
  const key = row.jid + '\n' + m.id;
  if (args.thumbnail) {
    if (s.images.has(key)) return s.images.get(key);
    if (s.retry.get(key) > Date.now()) return null;
    const copy = { id: m.id, kind: m.kind, historyPreview: true };
    const ok = await live.photo({ jid: row.jid }, copy);
    currentSession(live, s, row);
    if (!ok) {
      remember(s.retry, key, Date.now() + 60000, 500);
      return null;
    }
    remember(s.images, key, copy.image, 150);
    return copy.image;
  }
  const { bytes, type } = await downloadMedia(live, s, row, m);
  const thumb = live.thumbnail?.(bytes, type);
  if (thumb) remember(s.images, key, thumb, 150);
  s.retry.delete(key);
  return 'data:' + type + ';base64,' + bytes.toString('base64');
}

/** v1.3.3: the still picture, playing and saving of a video share a download that is still running. */
function downloadMedia(live, s, row, m) {
  if (!['video', 'video_note'].includes(m.kind)) return fetchMedia(live, s, row, m);
  const key = row.jid + '\n' + m.id;
  let job = s.loading.get(key);
  if (!job) {
    job = fetchMedia(live, s, row, m).finally(() => s.loading.delete(key));
    s.loading.set(key, job);
  }
  return job;
}

async function fetchMedia(live, s, row, m) {
  const photo = PHOTO_KINDS.includes(m.kind);
  const video = ['video', 'video_note'].includes(m.kind);
  const audio = ['audio', 'voice', 'ptt'].includes(m.kind);
  const document = ['file', 'document'].includes(m.kind);
  if (!photo && !video && !audio && !document) throw fail('Bu mesajda kaydedilebilir bir ek yok.');
  const max = photo ? 24 * 1024 * 1024 : 100 * 1024 * 1024;
  const url = '/message/' + encodeURIComponent(m.id) + '/download?phone=' + encodeURIComponent(row.jid);
  const options = { raw: true, max, timeout: 90000 };
  const failed = () => fail('WhatsApp eki indirilemedi.');
  const local = async (meta) => {
    const route = localPhotoRoute(meta, live.port);
    if (!route || (meta.message_id && meta.message_id !== m.id)) throw failed();
    if (Number(meta.file_size) > max) throw fail('Ek dosya boyutu sınırını aşıyor.');
    const file = await call(live, 'GET', route, null, options);
    currentSession(live, s, row);
    if (!file.ok || (Number(meta.file_size) > 0 && file.buf.length !== Number(meta.file_size))) throw failed();
    return file;
  };
  // v1.3.3: the gateway keeps a video it downloaded, so playing it after its still does not fetch it again
  const key = row.jid + '\n' + m.id;
  let meta = s.files.get(key);
  let file;
  if (meta) {
    try { file = await local(meta); } catch {
      currentSession(live, s, row);
      s.files.delete(key);
      meta = undefined;
    }
  }
  const kept = Boolean(file);
  file ||= await call(live, 'GET', url, null, options);
  currentSession(live, s, row);
  // v1.3.3: WhatsApp's servers drop old media; the gateway then asks the phone to upload it again
  if (!file.ok && /re-upload|no longer available|status code 4(03|04|10)/i.test(file.buf.toString('utf8', 0, 2000)))
    throw fail('Bu ek WhatsApp sunucularından silinmiş. Telefonun açık ve internete bağlıyken yeniden dene; telefondan da silindiyse indirilemez.', 'MEDIA_GONE');
  if (!file.ok) throw failed();
  if (!kept && file.buf.length < MB && (/json/i.test(file.type) || file.buf[0] === 123)) {
    let json;
    try { json = JSON.parse(file.buf.toString('utf8')); } catch {}
    meta = json?.results ?? json;
    if (photo && typeof meta?.data === 'string') {
      file.buf = Buffer.from(meta.data.replace(/^data:[^,]*,/, ''), 'base64');
    } else if (meta?.file_url || meta?.file_path) {
      file = await local(meta);
      if (video) remember(s.files, key, meta, 500);
    } else if (json?.code || json?.results || json?.error) throw failed();
    else meta = null;
  }
  const bytes = file.buf;
  if (!bytes.length || bytes.length > max) throw failed();
  const type = photo ? photoType(bytes) : audio ? audioType(bytes) || (ascii(bytes, 0, 4) === 'caff' ? 'audio/x-caf' : null) : video ? videoType(bytes) ||
    (ascii(bytes, 4, 12) === 'ftypqt  ' ? 'video/quicktime' : null) ||
    (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x1a45dfa3 ? 'video/webm' : null) : null;
  if (!document && !type) throw failed();
  const extensions = { 'video/quicktime': 'mov', 'audio/x-caf': 'caf', 'image/jpeg': 'jpg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'video/x-msvideo': 'avi', 'video/x-matroska': 'mkv' };
  const ext = type ? extensions[type] || type.split('/')[1] : '';
  const fallback = 'WhatsApp-' + m.id.replace(/[^\w.-]/g, '_');
  let name = fileName(m.file || meta?.filename, fallback).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[. ]+$/, '') || fallback;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) name = '_' + name;
  // a document can come without its extension ("Fatura", "Rapor v1.2"): the gateway's own copy has it
  const real = document && !/\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,10}$/i.test(name) && /\.(?!bin$)[a-z0-9]{1,10}$/i.exec(String(meta?.filename || ''))?.[0];
  if (real) name += real.toLowerCase();
  if (ext && !(ext === 'jpg' && /\.jpe?g$/i.test(name)) && !name.toLowerCase().endsWith('.' + ext))
    name = name.replace(/\.[a-z0-9]{1,10}$/i, '') + '.' + ext;
  return { name, bytes, type };
}

async function playVideo(live, s, row, args) {
  const m = await mediaMessage(live, s, row, args.id);
  if (!['video', 'video_note'].includes(m.kind)) throw fail('Bu mesajda video yok.');
  const { bytes, type } = await downloadMedia(live, s, row, m);
  s.retry.delete(row.jid + '\n' + m.id); // it is there now: its still can be drawn too
  return { bytes, type };
}

// v1.3.3: a video shows a still picture, like a photo. The page draws it (nothing here decodes a foreign video)
// and hands it back, so the video is fetched once a session.
async function videoImage(live, s, row, args) {
  const m = await mediaMessage(live, s, row, args.id);
  if (!['video', 'video_note'].includes(m.kind)) throw fail('Bu mesajda video yok.');
  const key = row.jid + '\n' + m.id;
  if (args.image === '') remember(s.retry, key, Date.now() + 60 * 60000, 500); // Chromium cannot show this one
  else if (args.image !== undefined) {
    if (typeof args.image !== 'string' || args.image.length > 400000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(args.image)) throw fail('Geçersiz önizleme.');
    remember(s.images, key, args.image, 150);
  }
  if (args.image !== undefined) return true;
  if (s.images.has(key)) return { image: s.images.get(key) };
  if (s.retry.get(key) > Date.now()) return null;
  try {
    const { bytes, type } = await downloadMedia(live, s, row, m);
    return { bytes, type };
  } catch {
    currentSession(live, s, row);
    remember(s.retry, key, Date.now() + 60000, 500);
    return null;
  }
}

async function imageBytes(live, args) {
  const s = stateOf(live);
  const row = await resolve(live, s, args.chat);
  const m = await mediaMessage(live, s, row, args.id);
  if (!PHOTO_KINDS.includes(m.kind)) throw fail('Bu mesaj bir görsel değil.');
  const { bytes } = await downloadMedia(live, s, row, m);
  currentSession(live, s, row);
  return bytes;
}

// Only the main process provides the destination picker. The page supplies a chat and message id.
async function saveMedia(live, args, choose) {
  const s = stateOf(live);
  const row = await resolve(live, s, args.chat);
  const m = await mediaMessage(live, s, row, args.id);
  const { name, bytes } = await downloadMedia(live, s, row, m);
  const dest = await choose(name);
  if (!dest) return false;
  // the file is here already: a short break in the connection must not lose it, another account must
  if (s.generation !== live.photoGeneration || s.account !== live.me) throw fail('WhatsApp bağlı değil veya WhatsApp oturumu değişti.', 'NOT_CONNECTED');
  try {
    await require('node:fs').promises.writeFile(dest, bytes);
  } catch {
    throw fail('Dosya kaydedilemedi. Klasörü ve boş alanı kontrol et.');
  }
  return true;
}

// ── a person ──────────────────────────────────────────────────────────────────
async function readContact(live, s, row) {
  const jid = encodeURIComponent(row.jid);
  const [info, blocklist] = await Promise.all([
    live.api('GET', '/user/info?phone=' + jid, null, { timeout: 8000 }).catch(() => null), // name and number are still worth showing
    live.api('GET', '/user/my/blocklist', null, { timeout: 8000 }).catch(() => null),
  ]);
  currentSession(live, s, row);
  const data = info?.data?.[0] || {};
  const twin = s.flags?.twins.get(row.jid);
  const resolved = /^\d{5,20}$/.exec(String(info?.resolved_phone || ''))?.[0];
  const number = /^(\d{5,20})@s\.whatsapp\.net$/.exec(row.jid.endsWith('@lid') ? twin || '' : row.jid)?.[1] || resolved || '';
  const phone = number ? '+' + number : '';
  let name = nameOf(s, row.jid, liveChat(live, s, row.jid)?.name, row.name, data.name);
  if (name === 'WhatsApp kişisi' && phone) name = phone;
  // only an entry WhatsApp marks active confirms a block; a listed one without the mark is unknown
  let blocked = null;
  if (Array.isArray(blocklist?.data)) {
    const mine = new Set([row.jid, twin, number && number + '@s.whatsapp.net', bareJid(info?.resolved_lid)].filter(Boolean));
    const hits = blocklist.data.filter((b) => [b?.lid, b?.pn].some((v) => v && mine.has(bareJid(v))));
    blocked = !hits.length ? false : hits.some((b) => b.active === true) ? true : null;
  }
  return {
    value: { chat: row.jid, name, phone, about: clean(data.status, 500), verifiedName: clean(data.verified_name, 100), blocked },
    complete: !!info && !!blocklist,
  };
}
async function contactAvatar(live, s, row) {
  const shown = liveChat(live, s, row.jid)?.avatar;
  if (shown) return shown;
  let face = s.faces.get(row.jid);
  if (!face) s.faces.set(row.jid, (face = { jid: row.jid }));
  const twin = row.jid.endsWith('@lid') && s.flags?.twins.get(row.jid);
  if (twin) face.avatarJid = twin.split('@')[0];
  if (!face.avatar && !(face.avatarUntil > Date.now())) face.job = Promise.resolve(live.loadAvatar(face)).catch(() => false).finally(() => (face.job = null));
  if (face.job) {
    let timer;
    await Promise.race([face.job, new Promise((r) => (timer = setTimeout(r, PHOTO_WAIT)))]);
    clearTimeout(timer);
  }
  return face.avatar || null;
}
/** One person: { chat, name, phone, about, verifiedName, avatar, blocked }. blocked null: not known. */
async function contactInfo(live, s, row, args) {
  if (isGroup(row.jid)) throw fail('Kişi bilgisi yalnızca birebir sohbetlerde gösterilir.');
  let d = s.contacts.get(row.jid);
  if (!d || (!d.running && (args.refresh === true || d.until <= Date.now()))) {
    d = { running: true, until: 0 };
    d.value = readContact(live, s, row);
    remember(s.contacts, row.jid, d, 50);
    const mine = d;
    d.value.then(
      (v) => Object.assign(mine, { running: false, until: Date.now() + (v.complete ? CONTACT_FRESH : CONTACT_FRESH / 6) }),
      () => s.contacts.get(row.jid) === mine && s.contacts.delete(row.jid),
    );
  }
  const { value } = await d.value;
  const avatar = await contactAvatar(live, s, row);
  currentSession(live, s, row);
  return { ...value, avatar };
}

// ── changing a group ──────────────────────────────────────────────────────────
async function manageGroup(live, s, row, args) {
  const result = await groupManage(live, s, row, args, () => currentSession(live, s, row));
  if (!result.ok || args.op === 'add') {
    if (args.op === 'add') live.emit('chat-change');
    return result;
  }
  if (args.op === 'leave') {
    // the stored history stays in the list, as on the phone; a group that was only in the directory goes
    s.directory = s.directory?.filter((g) => g.jid !== row.jid) || null;
    for (const map of [s.known, s.direct]) if (map.get(row.jid)?.directoryOnly) map.delete(row.jid);
    s.stickers = null;
  } else if (args.op === 'name') {
    const name = clean(args.value, 25);
    for (const g of [row, ...(s.directory || [])]) if (g.jid === row.jid) g.name = name;
    live.groups?.delete(row.jid);
    const c = live.chats.get(row.jid);
    if (c) c.name = name;
    s.overlay.set(row.jid, { until: Date.now() + OVERLAY, set: { ...overlayOf(s, row.jid), name } });
  }
  live.emit('chat-change');
  return result;
}

// ── a chat's library ──────────────────────────────────────────────────────────
async function groupLibrary(live, s, row, args) {
  const result = await require('./whatsapp-group-library.cjs').groupLibrary(live, s, row, args,
    { messagesOf, withChanges, currentSession, labelOf, call });
  currentSession(live, s, row);
  return result;
}

async function readGroupInfo(live, s, row, values) {
  const info = await groupInfo(live, s, row, values);
  currentSession(live, s, row);
  // Grant navigation only to the group relationships returned by the active account.
  const children = Array.isArray(info?.children) ? info.children.filter((c) => c.joined) : [];
  for (const group of [info?.parent, ...children]) {
    if (group && allowed(live, group.chat) && !s.known.has(group.chat))
      remember(s.direct, group.chat, { jid: group.chat, name: group.name, directoryOnly: true, at: 0 }, 100);
  }
  return info;
}

const ACTIONS = { contactInfo, groupManage: manageGroup, groupInfo: readGroupInfo, groupLibrary, originalImage, playVideo, videoImage, messageAction, conversation, read, send, react, media, audio, played, poll, contact, chatAction };

/** Everything the panel can ask for. `live` is the app's one WhatsAppLive. */
async function panelAction(live, action, args) {
  const s = stateOf(live);
  if (action === 'list') {
    if (args?.directory && live.link === 'connected' && live.settings.groups) {
      try { s.directory = await groupDirectory(live, s); }
      catch (err) {
        if (live.link !== 'connected' || s.account !== live.me || s.generation !== live.photoGeneration || !live.settings.groups) throw err;
        return { ...await list(live, s), directoryUnavailable: true };
      }
      if (s.listing) await s.listing;
    }
    return list(live, s);
  }
  if (action === 'stickers') return stickers(live, s, args);
  if (!Object.hasOwn(ACTIONS, action)) throw fail('Bilinmeyen WhatsApp işlemi.');
  const values = args && typeof args === 'object' ? args : {};
  const row = await resolve(live, s, values.chat);
  currentSession(live, s, row);
  if (row.community && !['chatAction', 'groupInfo'].includes(action)) throw fail('Topluluk içinden bir grup seçin.');
  return ACTIONS[action](live, s, row, values);
}

// ── WebM → Ogg ────────────────────────────────────────────────────────────────
// Chromium records Opus in WebM, WhatsApp plays Opus in Ogg. The sound itself is the same, so only the
// container is rewritten; no ffmpeg is needed.
const CRC = Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
function oggPage(packets, { type, granule, serial, sequence }) {
  const lacing = [];
  for (const p of packets) {
    for (let n = p.length; ; n -= 255) {
      lacing.push(Math.min(n, 255));
      if (n < 255) break;
    }
  }
  const head = Buffer.alloc(27);
  head.write('OggS', 0, 'latin1');
  head[5] = type;
  head.writeBigUInt64LE(BigInt(granule), 6);
  head.writeUInt32LE(serial, 14);
  head.writeUInt32LE(sequence, 18);
  head[26] = lacing.length;
  const page = Buffer.concat([head, Buffer.from(lacing), ...packets]);
  let crc = 0;
  for (const b of page) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ b) & 255]) >>> 0;
  page.writeUInt32LE(crc, 22);
  return page;
}
/** Samples (48 kHz) in an Opus packet, from its first byte (RFC 6716, 3.1). */
function opusSamples(p) {
  const config = p[0] >> 3;
  const frame = config < 12 ? [480, 960, 1920, 2880][config & 3] : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3];
  const code = p[0] & 3;
  return frame * (code === 0 ? 1 : code < 3 ? 2 : (p[1] || 0) & 63);
}
/** The Opus track of a WebM recording: { head, packets }. */
function webmOpus(b) {
  // containers are entered, not skipped: a recording's Segment and Clusters have no known size
  const enter = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0, 0xe1]);
  const tracks = [];
  const blocks = [];
  const vint = (at, keep) => {
    if (at >= b.length || !b[at]) return null;
    const length = Math.clz32(b[at]) - 23;
    if (at + length > b.length) return null;
    let value = keep ? b[at] : b[at] & (0xff >> length);
    let open = !keep && value === 0xff >> length;
    for (let i = 1; i < length; i++) {
      value = value * 256 + b[at + i];
      open &&= b[at + i] === 255;
    }
    return { value, length, open };
  };
  for (let at = 0; at < b.length; ) {
    const id = vint(at, true);
    const size = id && vint(at + id.length, false);
    if (!size) break;
    at += id.length + size.length;
    if (id.value === 0xae) tracks.push({});
    if (enter.has(id.value)) continue;
    if (size.open || at + size.value > b.length) break; // cut off: what came before it is whole
    const data = b.subarray(at, at + size.value);
    at += size.value;
    const track = tracks.at(-1);
    if (id.value === 0xd7 && track) track.number = data.length ? data.readUIntBE(0, Math.min(6, data.length)) : 0;
    else if (id.value === 0x86 && track) track.codec = data.toString('latin1').replace(/\0+$/, '');
    else if (id.value === 0x63a2 && track) track.head = data;
    else if (id.value === 0x9f && track) track.channels = data.at(-1);
    else if (id.value === 0xa3 || id.value === 0xa1) blocks.push(data);
  }
  const track = tracks.find((t) => t.codec === 'A_OPUS');
  if (!track) throw fail('Ses kaydı Opus biçiminde değil.');
  const packets = [];
  for (const block of blocks) {
    const number = block[0] & 0x80 ? block[0] & 0x7f : -1; // one byte: a recording has one or two tracks
    if (number !== track.number || block.length < 5) continue;
    if (block[3] & 0x06) throw fail('Ses kaydı okunamadı.');
    packets.push(block.subarray(4));
  }
  if (!packets.length) throw fail('Ses kaydı boş.');
  let head = track.head;
  if (!head || head.length < 19 || ascii(head, 0, 8) !== 'OpusHead') {
    head = Buffer.alloc(19);
    head.write('OpusHead', 0, 'latin1');
    head[8] = 1;
    head[9] = track.channels === 2 ? 2 : 1;
    head.writeUInt16LE(312, 10);
    head.writeUInt32LE(48000, 12);
  }
  return { head, packets };
}
function webmToOgg(bytes) {
  const { head, packets } = webmOpus(bytes);
  const serial = 0x43484152;
  const tags = Buffer.alloc(8 + 4 + 7 + 4);
  tags.write('OpusTags', 0, 'latin1');
  tags.writeUInt32LE(7, 8);
  tags.write('Charles', 12, 'latin1');
  let sequence = 0;
  let granule = 0;
  const pages = [oggPage([head], { type: 2, granule: 0, serial, sequence: sequence++ }), oggPage([tags], { type: 0, granule: 0, serial, sequence: sequence++ })];
  let group = [];
  let used = 0;
  packets.forEach((p, i) => {
    const need = Math.floor(p.length / 255) + 1;
    if (need > 255) throw fail('Ses kaydı okunamadı.');
    if (group.length && (used + need > 255 || group.length >= 50)) {
      pages.push(oggPage(group, { type: 0, granule, serial, sequence: sequence++ }));
      group = [];
      used = 0;
    }
    group.push(p);
    used += need;
    granule += opusSamples(p);
    if (i === packets.length - 1) pages.push(oggPage(group, { type: 4, granule, serial, sequence: sequence++ }));
  });
  return Buffer.concat(pages);
}

const panelChat = (live, chat) => resolve(live, stateOf(live), chat);
const knownChat = (live, chat) => stateOf(live).known.has(chat);
module.exports = { imageBytes, saveMedia, panelAction, panelChat, knownChat, webmToOgg, audioType, videoType };
