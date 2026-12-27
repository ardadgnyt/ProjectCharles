// v1.3.3: a chat's (group or person) photos, videos, documents and links, from the whole
// synced history.
// Read only: nothing is downloaded, marked as read or sent. A preview is returned only when the panel has it.
//
// A message deleted for everyone leaves GOWA's table, and one deleted here is dropped by withChanges.
const { LinkifyIt } = require('linkify-it');
const { bareJid, isPerson, messageTime, parseMessages } = require('./whatsapp-live.cjs');

const links = new LinkifyIt({ fuzzyEmail: false, fuzzyLink: true }); // as in src/island/whatsapp.ts
const GROUP = /^[\d-]{1,100}@g\.us$/;
const LIBRARY = ['image', 'video', 'video_note', 'document'];
const PAGE = 100; // messages per answer, and GOWA's largest page
const BATCH = 300; // rows that may match, read at once
const SCAN = 2000; // stored messages looked at in one go: the database is read on the main thread
const ROUNDS = 20; // goes per answer; after that `next` carries on where it stopped
const REQUESTS = 10; // the same for the slower way through the gateway
const RECENT = 2 * 60000; // a live message this new may not be stored yet; an older one was deleted
const NAMES = 8; // unknown senders asked for per answer
const RETRY = 80;

const senders = new WeakMap(); // the panel's session state → sender → name
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(message, code) {
  return Object.assign(Error(message), { code });
}
/** Where the last answer stopped: "d<rowid>.<stored time>" (database) or "r<offset>.<ms>" (gateway). */
function parseCursor(value) {
  if (value == null || value === '') return null;
  const m = typeof value === 'string' && /^([dr])(\d{1,15})\.([\d:.+ TZ-]{1,40})$/.exec(value);
  const at = m && messageTime(m[3]);
  // the upper bound keeps toISOString from throwing
  if (!m || !(at > 0 && at < 8e15)) throw fail('Geçersiz arşiv sayfası.', 'BAD_CURSOR');
  return m[1] === 'd' ? { seq: Number(m[2]), ts: m[3] } : { offset: Number(m[2]), anchor: at };
}
const cursorOf = (p) => (p.ts != null ? `d${p.seq}.${p.ts}` : `r${p.offset}.${p.anchor}`);

/** The next stored messages that may belong here, newest first, and where to go on (null: the end). */
function readHistory(live, jid, from) {
  return live.historyQuery?.((db, device) => {
    const where = `device_id=? AND chat_jid=?${from ? ' AND (timestamp, rowid) < (?, ?)' : ''}`;
    const values = [device, jid, ...(from ? [from.ts, from.seq] : [])];
    const order = 'ORDER BY timestamp DESC, rowid DESC';
    // answered from the index alone, so a long chat without links never costs more than SCAN rows
    const edge = db.prepare(`SELECT timestamp AS ts, rowid AS seq FROM messages WHERE ${where} ${order} LIMIT 1 OFFSET ${SCAN - 1}`).get(...values);
    const rows = db.prepare(`
      SELECT rowid AS seq, timestamp AS ts, id, chat_jid, sender AS sender_jid, substr(content,1,4000) AS content,
        media_type, filename, is_from_me FROM messages
      WHERE ${where}${edge ? ' AND (timestamp, rowid) >= (?, ?)' : ''} AND COALESCE(media_type,'')<>'call' AND (
        media_type IN (${LIBRARY.map(() => '?').join()}) OR instr(content,'.')>0 OR instr(content,'//')>0)
      ${order} LIMIT ${BATCH}`).all(...values, ...(edge ? [edge.ts, edge.seq] : []), ...LIBRARY);
    const last = rows.length === BATCH ? rows.at(-1) : edge;
    return { rows, next: last ? { ts: String(last.ts), seq: Number(last.seq) } : null };
  }) || null;
}

/**
 * One page of the chat's library, newest first: { messages, next?, partial? }.
 * args.cursor: `next` of the page before. A page may be short, even empty, while `next` is there: that many
 * messages were looked at without finding more. partial: the history could not be read, only what arrived
 * while Charles was running is here.
 */
async function groupLibrary(live, s, row, args, helpers) {
  const { messagesOf, withChanges, currentSession, labelOf, call } = helpers;
  const check = () => currentSession(live, s, row);
  const jid = String(row?.jid || '');
  const group = GROUP.test(jid);
  if (!group && !isPerson(jid)) throw fail('Sohbet bulunamadı.', 'NO_CHAT');
  check();
  if (row.community) throw fail('Topluluk içinden bir grup seçin.');
  const start = parseCursor(args?.cursor);
  const route = `/chat/${encodeURIComponent(jid)}/messages`;
  const names = senders.get(s) || new Map();
  senders.set(s, names);

  /** A message as it is now, when it belongs in the library. */
  const take = (m) => {
    const now = m && withChanges(s, row, m);
    if (!now || now.kind === 'call') return null;
    if (!LIBRARY.includes(now.kind) && !(now.text && links.test(now.text))) return null;
    // parseMessages already removes paths, direction overrides and control characters.
    return now.kind === 'document' && now.file && !now.text ? { ...now, text: now.file } : now;
  };
  const found = []; // { m, at: where this message is }
  let next = start; // null: from the newest one, or, after reading, the end
  let readable = true;

  // ── GOWA's database ──
  let stored = false;
  if (!start || start.ts != null) {
    for (let round = 0; round < ROUNDS; round++) {
      if (round) {
        await pause(0); // the window stays responsive during a long search
        check();
      }
      let part = readHistory(live, jid, next);
      if (!part && live.historyQuery) {
        await pause(RETRY); // the gateway may be writing
        check();
        part = readHistory(live, jid, next);
      }
      if (!part) break; // what was found so far still counts; `next` is where it stopped
      stored = true;
      for (const raw of part.rows) {
        const m = take(parseMessages({ data: [{ ...raw, timestamp: raw.ts, is_from_me: !!raw.is_from_me }] })[0]);
        if (m) found.push({ m, at: { ts: String(raw.ts), seq: Number(raw.seq) } });
        if (found.length > PAGE) break;
      }
      next = part.next;
      if (found.length > PAGE || !next) break;
    }
  }

  // ── or its REST pages, when the database cannot be read ──
  if (!stored) {
    let offset = start?.offset || 0;
    // new messages must not move the pages: everything is counted from this moment back
    let anchor = start ? start.anchor || messageTime(start.ts) + 1 : 0;
    try {
      for (let n = 0; n < REQUESTS; n++) {
        const until = anchor ? `&end_time=${encodeURIComponent(new Date(anchor).toISOString())}` : '';
        const r = await call(live, 'GET', `${route}?limit=${PAGE}&offset=${offset}${until}`, null, { timeout: 15000 });
        check();
        const rows = Array.isArray(r?.data) ? r.data : [];
        anchor ||= messageTime(rows[0]?.timestamp) + 1;
        rows.forEach((raw, i) => {
          const m = take(parseMessages({ data: [raw] })[0]);
          if (m) found.push({ m, at: { offset: offset + i + 1, anchor } });
        });
        offset += rows.length;
        next = rows.length < PAGE ? null : { offset, anchor };
        if (found.length > PAGE || !next) break;
      }
    } catch (e) {
      check();
      const unknown = (row.directoryOnly || row.direct) && e.status === 404; // a group nobody wrote in yet
      if (unknown) next = null;
      else if (!found.length) {
        if (start) throw e; // the same cursor may be tried again
        readable = false;
        next = null;
      }
    }
  }
  if (found.length > PAGE) {
    found.length = PAGE;
    next = found.at(-1).at;
  }
  const messages = found.map(({ m }) => m);

  // ── what arrived a moment ago (first page only) ──
  if (!start) {
    let latest = [];
    try {
      latest = await messagesOf(live, s, row, PAGE);
    } catch (e) {
      check();
      if (!readable) throw e;
    }
    check();
    const ids = new Set(messages.map((m) => m.id));
    // anything not newer than the end of this page comes with a later one
    const oldest = next && messages.length ? messages.at(-1).at : 0;
    for (const m of latest) {
      if (m.name && !m.mine) names.set(bareJid(m.from), m.name);
      const fresh = !readable || (m.at > Date.now() - RECENT && m.at > oldest);
      const item = fresh && !ids.has(m.id) && take(m);
      if (item) messages.unshift(item);
    }
    messages.sort((a, b) => b.at - a.at);
  }

  // ── names: the database only has addresses ──
  const unknown = new Map();
  for (const m of messages) {
    const from = bareJid(m.from);
    if (!group || m.mine || !isPerson(from)) continue; // a person's chat has its own name
    if (m.name) names.set(from, m.name);
    else if (!names.has(from) && !unknown.has(from)) unknown.set(from, m);
  }
  const queue = [...unknown.values()].filter((m) => m.at > 0).slice(0, NAMES);
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    for (let m; (m = queue.shift()); ) {
      try {
        const time = (ms) => encodeURIComponent(new Date(ms).toISOString());
        const r = await call(live, 'GET', `${route}?limit=20&start_time=${time(m.at)}&end_time=${time(m.at + 1)}`, null, { timeout: 4000 });
        for (const x of parseMessages(r)) if (x.name && !x.mine) names.set(bareJid(x.from), x.name);
      } catch {
        return; // a number is shown instead
      }
    }
  }));
  check();
  while (names.size > 5000) names.delete(names.keys().next().value);
  const nameOf = (m) => {
    if (m.mine) return '';
    const from = group ? bareJid(m.from) : jid;
    const known = group ? m.name || names.get(from) : [row.name, m.name].find((n) => n && !String(n).includes('@'));
    if (known) return known;
    // a LID is an internal number, never shown as a phone number
    const phone = /^(\d+)@s\.whatsapp\.net$/.exec((from.endsWith('@lid') && s.flags?.twins?.get(from)) || from);
    return phone ? '+' + phone[1] : 'WhatsApp kişisi';
  };
  const shown = new Map((live.chats?.get(jid)?.messages || []).filter((m) => m.image).map((m) => [m.id, m.image]));
  return {
    messages: messages.map((m) => {
      const image = m.image || s.images.get(`${jid}\n${m.id}`) || shown.get(m.id);
      return {
        id: m.id,
        text: m.text || '',
        kind: m.kind || null,
        media: labelOf(m) || null, // a general label ("Belge"), not the file name
        ...(m.file ? { file: m.file } : {}),
        ...(image ? { image } : {}),
        at: m.at,
        mine: !!m.mine,
        name: nameOf(m),
      };
    }),
    ...(next ? { next: cursorOf(next) } : {}),
    ...(readable ? {} : { partial: true }),
  };
}

module.exports = { groupLibrary };
