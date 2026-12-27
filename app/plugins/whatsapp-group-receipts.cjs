// v1.3.3: who of a group really got, read or played a message the user sent. As in WhatsApp itself
// (https://faq.whatsapp.com/665923838265756): "delivered", "read" and "played" each need every member at the
// time of sending; the message is where its slowest member is. Until that is proven it is only "sent".
//
// Members are matched by address, never by counting receipts, and one receipt speaks for one member at most.
// GOWA v10.9.0: GET /group/info has no members, only participant_count; GET /group/participants lists them as
// { jid, phone_number (digits or ""), lid }. Whatever makes that list doubtful (incomplete, hidden members,
// somebody joined or left around the sending) leaves the message at "sent". Kept in memory only.
const MAX_MESSAGES = 2000;
const MAX_ACKS = 100000; // receipts remembered over all messages
const MAX_MEMBERS = 2000;
const MAX_ALIASES = 20000;
const MAX_GROUPS = 100;
const MAX_CHANGES = 50; // per group
const ROSTER_FRESH = 15 * 60000; // joins and leaves are reported, so a list stays right for a while
const ROSTER_RETRY = 60000;
const ROSTER_LATE = 60000; // a list read this long after the message says nothing about it
const MARGIN = 2000; // WhatsApp's times are whole seconds
const RANK = { delivered: 2, read: 3, played: 4 };
const OWN = -1; // the user's place in a roster's index
const kindOf = (jid) => jid.slice(jid.indexOf('@'));

/** A member's address without its device; hosted (business) devices are the same person. */
function personJid(value, bareJid) {
  const jid = bareJid(String(value || '').replace(/@hosted\.lid$/i, '@lid').replace(/@hosted$/i, '@s.whatsapp.net'));
  return /^\d+@(s\.whatsapp\.net|lid)$/.test(jid) ? jid : '';
}

/** A "group.participants" join / leave or "group.joined" webhook → { accounts, device, group, at } or null. */
function parseMembership(body, bareJid) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const p = json?.payload;
  if (!p || typeof p !== 'object' || typeof p.chat_id !== 'string' || !/^[\d-]{1,100}@g\.us$/.test(p.chat_id)) return null;
  if (json.event !== 'group.joined' && !(json.event === 'group.participants' && ['join', 'leave'].includes(p.type))) return null;
  const named = [json.device_jid, json.device_id].filter((v) => typeof v === 'string' && v).map(bareJid);
  return {
    accounts: named.filter((v) => v.endsWith('@s.whatsapp.net')),
    device: typeof json.device_id === 'string' && !json.device_id.includes('@') ? json.device_id : '',
    group: p.chat_id,
    at: Date.parse(json.timestamp) || 0,
  };
}

/** The other members, each as the list of their addresses, or null when the list cannot be trusted. */
function parseRoster(info, list, me, bareJid) {
  const rows = Array.isArray(list?.data) ? list.data : null;
  if (!me || !rows || rows.length > MAX_MEMBERS) return null;
  // the group's own size: a community may show an ordinary member only some of the others
  if (info?.participant_count !== rows.length) return null;
  if (list.pagination?.total !== undefined && list.pagination.total !== rows.length) return null;
  if (info.is_incognito === true || info.is_parent === true || (info.is_announce === true && info.is_default_sub_group === true)) return null;
  const members = [];
  const seen = new Set();
  let own = null;
  for (const row of rows) {
    const phone = /^\d+$/.test(String(row?.phone_number || '')) ? `${row.phone_number}@s.whatsapp.net` : '';
    const jids = [...new Set([row?.jid, row?.lid, phone].map((v) => personJid(v, bareJid)).filter(Boolean))];
    // nobody has two numbers or two LIDs, and nobody is listed twice: then somebody else is missing
    if (!jids.length || new Set(jids.map(kindOf)).size !== jids.length || jids.some((j) => seen.has(j))) return null;
    for (const j of jids) seen.add(j);
    if (jids.includes(`${me}@s.whatsapp.net`)) own = jids;
    else members.push(jids);
  }
  // without the user's own row, one of the "others" may be the user under an unknown address
  return own && members.length ? { members, own } : null;
}

class GroupReceipts {
  /**
   * receipts: the Receipts that hold each message's status. read(group) → parseRoster's answer.
   * pairs(jids) → the gateway's { lid, pn } rows. news(group): a status changed outside acknowledge().
   */
  constructor({ receipts, read, pairs = () => [], bareJid, news = () => {}, now = Date.now, maxMessages = MAX_MESSAGES, maxAcks = MAX_ACKS }) {
    Object.assign(this, { receipts, read, pairs, bareJid, news, now, maxMessages, maxAcks });
    this.session = 0;
    this.clear();
  }
  /** Another account, or WhatsApp was closed: lists still being read are dropped too. */
  clear() {
    this.session++;
    this.messages = new Map(); // "group\nid" → { group, id, acks: Map(addresses → { jids, rank }), roster, since, until, sent, unsure }
    this.acks = 0;
    this.aliases = new Map(); // phone jid ↔ lid jid
    this.changes = new Map(); // group → [{ from, to }]
    this.rosters = new Map(); // group → { promise, expires }
  }
  /** The connection was lost: joins may have been missed, so the next message reads the list again. */
  forgetRosters() {
    this.rosters.clear();
  }

  // ── who is who ──────────────────────────────────────────────────────────────
  learn(jids) {
    const phone = jids.find((j) => j.endsWith('@s.whatsapp.net'));
    const lid = jids.find((j) => j.endsWith('@lid'));
    if (!phone || !lid) return;
    for (const [a, b] of [[phone, lid], [lid, phone]]) {
      const old = this.aliases.get(a);
      if (old !== b && this.aliases.get(old) === a) this.aliases.delete(old);
      this.aliases.delete(a);
      this.aliases.set(a, b);
    }
    while (this.aliases.size > MAX_ALIASES) this.aliases.delete(this.aliases.keys().next().value);
  }
  /** Asks the gateway's own phone ↔ LID map about addresses whose other half is not known, all at once. */
  lookUp(jids) {
    const unknown = jids.filter((j) => !this.aliases.has(j));
    if (!unknown.length) return;
    try {
      for (const p of this.pairs(unknown) || []) this.learn([personJid(`${p?.pn}@s.whatsapp.net`, this.bareJid), personJid(`${p?.lid}@lid`, this.bareJid)]);
    } catch {}
  }
  /** The addresses with their other halves, as far as they are known. */
  widen(jids) {
    return [...new Set(jids.flatMap((j) => [j, this.aliases.get(j)]).filter(Boolean))];
  }
  /** Which address is whose: { index: Map(jid → member's number or OWN), people: [jids] }, null when two rows are one person. */
  indexOf({ own, members }) {
    const index = new Map();
    const people = members.map((jids) => this.widen(jids));
    for (const [i, jids] of [[OWN, this.widen(own)], ...people.entries()]) {
      for (const jid of jids) {
        if (index.has(jid)) return null;
        index.set(jid, i);
      }
    }
    return { index, people };
  }
  /** The one member a receipt's addresses belong to; undefined for the user, a stranger or contradicting addresses. */
  memberOf(jids, { index, people }) {
    const all = this.widen(jids);
    const found = new Set(all.filter((j) => index.has(j)).map((j) => index.get(j)));
    const [i] = found;
    if (found.size !== 1 || i === OWN) return undefined;
    // another number (or LID) than the member's own is somebody else's
    return all.some((j) => !index.has(j) && people[i].some((k) => kindOf(k) === kindOf(j))) ? undefined : i;
  }

  // ── messages ────────────────────────────────────────────────────────────────
  message(group, id) {
    const key = `${group}\n${id}`;
    const m = this.messages.get(key) || { group, id, acks: new Map(), roster: null, since: 0, until: 0, sent: false, unsure: false };
    this.messages.delete(key);
    this.messages.set(key, m);
    return m;
  }
  trim() {
    while (this.messages.size > this.maxMessages || (this.acks > this.maxAcks && this.messages.size)) {
      const [key, m] = this.messages.entries().next().value;
      this.acks -= m.acks.size; // the status it has reached stays in this.receipts
      this.messages.delete(key);
    }
  }
  /** WhatsApp took the user's message between `since` and `until`. Nothing waits for the member list. */
  sent(group, id, since, until = since) {
    this.receipts.set([group], id, 'sent');
    const m = this.message(group, id);
    if (m.sent) return;
    Object.assign(m, { sent: true, since, until });
    this.trim();
    const session = this.session;
    void this.roster(group).then((roster) => {
      if (session !== this.session || this.messages.get(`${group}\n${id}`) !== m || m.unsure) return;
      if (!roster || roster.from - until > ROSTER_LATE) return this.doubt(m);
      m.since = Math.min(since, roster.from);
      m.until = Math.max(until, roster.to);
      if ((this.changes.get(group) || []).some((c) => this.touches(c, m))) return this.doubt(m);
      m.roster = roster;
      if (this.settle(m)) this.news(group);
    });
  }
  /** One read of the list for all messages that need it; also a failed one is not repeated at once. */
  roster(group) {
    const old = this.rosters.get(group);
    if (old && old.expires > this.now()) return old.promise;
    const session = this.session;
    const from = this.now();
    const entry = { expires: Infinity };
    entry.promise = (async () => {
      let found = null;
      let failed = false;
      try {
        found = await this.read(group);
      } catch {
        failed = true;
      }
      entry.expires = this.now() + (failed ? ROSTER_RETRY : ROSTER_FRESH);
      if (!found || session !== this.session) return null;
      const people = [found.own, ...found.members];
      for (const jids of people) this.learn(jids);
      this.lookUp(people.filter((jids) => jids.length === 1).flat());
      const who = this.indexOf(found);
      return who && { ...who, from, to: this.now() };
    })();
    this.rosters.delete(group);
    this.rosters.set(group, entry);
    while (this.rosters.size > MAX_GROUPS) this.rosters.delete(this.rosters.keys().next().value);
    return entry.promise;
  }
  /**
   * A receipt of one person, which may come before the message is known to be sent. True when a status rose.
   * isOwn(jid): the user's other devices are not "somebody else".
   */
  acknowledge(group, from, ids, status, isOwn, at) {
    const rank = RANK[status];
    const jids = [...new Set(from.map((v) => personJid(v, this.bareJid)).filter(Boolean))].sort();
    if (!rank || !jids.length) return false;
    if (jids.length === 1) this.lookUp(jids);
    if (this.widen(jids).some(isOwn)) return false;
    const key = jids.join(' ');
    let learned = false;
    for (const id of ids) {
      learned = this.receipts.set([group], id, 'sent') || learned; // one member's receipt proves no more
      const m = this.message(group, id);
      if (m.unsure) continue;
      const old = m.acks.get(key);
      const times = old?.times || {};
      if (at > 0) times[status] = Math.min(at, times[status] || at);
      if (old?.rank >= rank) {
        if (at > 0) this.settle(m);
        continue;
      }
      if (!old) this.acks++;
      m.acks.set(key, { jids, rank, times });
      learned = this.settle(m) || learned;
    }
    this.trim();
    return learned;
  }
  /** The message is as far as its slowest member; nothing is said while one has confirmed nothing. */
  settle(m) {
    if (!m.roster || m.unsure || m.acks.size < m.roster.people.length) return false;
    const ranks = new Map(); // member's number → rank
    for (const { jids, rank } of m.acks.values()) {
      const i = this.memberOf(jids, m.roster);
      if (i !== undefined) ranks.set(i, Math.max(rank, ranks.get(i) || 0));
    }
    if (ranks.size < m.roster.people.length) return false;
    let least = RANK.played;
    for (const rank of ranks.values()) least = Math.min(least, rank);
    const status = Object.keys(RANK).find((s) => RANK[s] === least);
    const changed = this.receipts.set([m.group], m.id, status);
    // Only report an exact group time if every member provided that specific receipt.
    for (const step of ['delivered', 'read', 'played']) {
      if (RANK[step] > least) continue;
      const times = new Map();
      for (const ack of m.acks.values()) {
        const i = this.memberOf(ack.jids, m.roster);
        const at = ack.times?.[step];
        if (i !== undefined && at) times.set(i, Math.min(at, times.get(i) || at));
      }
      if (times.size === m.roster.people.length) this.receipts.set([m.group], m.id, step, Math.max(...times.values()));
    }
    return changed;
  }

  // ── members come and go ─────────────────────────────────────────────────────
  touches(change, m) {
    return change.from <= m.until && change.to >= m.since;
  }
  /** Nobody can say who "everybody" was: at most "sent", for good. True when that took a status back. */
  doubt(m) {
    m.unsure = true;
    m.roster = null;
    this.acks -= m.acks.size;
    m.acks.clear();
    return this.receipts.limit([m.group], m.id, 'sent');
  }
  /** Somebody joined or left at `at` (WhatsApp's time, 0: unknown). True when a status had to go back. */
  changed(group, at) {
    this.rosters.delete(group);
    const arrived = this.now();
    // the two clocks may differ: anything between the event and its arrival counts
    const change = { from: at ? Math.min(at, arrived) - MARGIN : 0, to: Math.max(at, arrived) };
    const list = [...(this.changes.get(group) || []), change].slice(-MAX_CHANGES);
    this.changes.delete(group);
    this.changes.set(group, list);
    while (this.changes.size > MAX_GROUPS) this.changes.delete(this.changes.keys().next().value);
    let back = false;
    for (const m of this.messages.values()) if (m.group === group && m.sent && !m.unsure && this.touches(change, m)) back = this.doubt(m) || back;
    return back;
  }
}

module.exports = { GroupReceipts, parseMembership, parseRoster };
