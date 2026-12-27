// v1.3.3: what a WhatsApp group is (description, members, community) and which groups the account is in.
// Read only: nothing here joins, leaves or changes a group (whatsapp-group-manage.cjs does).
//
// GOWA v10.9.0: GET /user/my/groups lists the joined groups and communities without saying which is which;
// is_parent, linked_parent_jid and is_default_sub_group come only from GET /group/info, one group at a time.
// Groups of a community the user has not joined cannot be listed: every child returned here is a joined one.
//
// `s` is the panel's state of one session (one account between start and stop). What was read hangs on it, so
// it goes away with the session. The gateway's own error texts never leave this file; a member's address leaves
// it only as the opaque `id` that management actions are asked with.
const GROUP = /^[\d-]{1,100}@g\.us$/;
const MAX_GROUPS = 1000;
const MAX_MEMBERS = 5000;
const MAX_DETAILS = 20;
const MAX_FACES = 60;
const MAX_ANSWER = 8 * 1024 * 1024;
const LANES = 2; // /group/info at the same time: each one is a question to WhatsApp itself
const JOINED_FRESH = 5 * 60000;
const JOINED_RETRY = 60000;
const KIND_FRESH = 60 * 60000; // a group hardly ever moves to another community
const KIND_RETRY = 5 * 60000;
const DETAIL_FRESH = 60000;
const PARTIAL_FRESH = 10000;
const PAUSE = 60000; // WhatsApp said "too many", or did not answer
const DIRECTORY_WAIT = 4000;
const CHILDREN_WAIT = 10000;
const AVATAR_WAIT = 3000;

const caches = new WeakMap(); // the panel's session state → what was read in it

function fail(message, code) {
  return Object.assign(Error(message), { code });
}
const clean = (value, max) => String(value ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, max);
const digits = (value) => /^\d{5,20}$/.exec(String(value ?? '').split('@')[0].split(':')[0])?.[0] || '';
const phoneIn = (jid) => (/@s\.whatsapp\.net$/.test(String(jid)) ? digits(jid) : '');
const byName = (a, b) => a.name.localeCompare(b.name, 'tr');
function remember(map, key, value, max) {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value);
}
/** True when `work` ended within `ms`. It goes on either way; how it ended is not asked. */
async function endsWithin(work, ms) {
  let timer;
  const ended = await Promise.race([
    work.then(() => true, () => true),
    new Promise((r) => (timer = setTimeout(r, ms, false))),
  ]);
  clearTimeout(timer);
  return ended;
}

// ── the session ───────────────────────────────────────────────────────────────
function check(live, s) {
  if (live.settings?.groups !== true) {
    caches.delete(s);
    throw fail('Grup sohbetleri kapalı.', 'NO_CHAT');
  }
  if (live.link !== 'connected') throw fail('WhatsApp bağlı değil.', 'NOT_CONNECTED');
  if (s.account !== live.me || s.generation !== live.photoGeneration) {
    caches.delete(s);
    throw fail('WhatsApp oturumu değişti.', 'NOT_CONNECTED');
  }
}
function cacheOf(live, s) {
  check(live, s);
  let c = caches.get(s);
  if (!c) {
    c = { joined: null, joinedUntil: 0, joinedError: null, joining: null, kinds: new Map(), asking: new Map(), versions: new Map(), filling: null, telling: false, pausedUntil: 0, details: new Map(), faces: new Map() };
    caches.set(s, c);
  }
  return c;
}
/** One read. An answer that arrives after the session ended or groups were turned off is dropped. */
async function get(live, s, route, timeout) {
  check(live, s);
  let r;
  try {
    r = await live.api('GET', route, null, { timeout, max: MAX_ANSWER });
  } catch (e) {
    check(live, s);
    if (e?.name === 'AbortError' || e?.name === 'TimeoutError') throw Object.assign(fail('WhatsApp köprüsü zamanında yanıt vermedi.', 'TIMEOUT'), { busy: true });
    if (e?.status === 429 || /rate-overlimit|\b429\b/i.test(String(e?.message))) throw Object.assign(fail('WhatsApp şu an çok fazla istek aldı; biraz sonra yeniden dene.', 'BUSY'), { busy: true });
    if ((e?.status === 404 || e?.status === 405) && !e.code) throw fail('Kurulu WhatsApp köprüsü grup bilgilerini desteklemiyor; daha yeni bir köprü sürümü gerekiyor.', 'UNSUPPORTED');
    throw fail('Grup bilgisi alınamadı; artık bu grubun üyesi olmayabilirsin.', 'GROUP_INFO');
  }
  check(live, s);
  return r;
}
const query = (jid) => '?group_id=' + encodeURIComponent(jid);

// ── joined groups and what they are ───────────────────────────────────────────
async function joinedGroups(live, s, c) {
  if (c.joinedUntil > Date.now()) {
    if (c.joined) return c.joined;
    throw c.joinedError;
  }
  c.joining ||= (async () => {
    try {
      const r = await get(live, s, '/user/my/groups', 8000);
      if (!Array.isArray(r?.data)) throw fail('Grup listesi okunamadı.', 'GROUP_INFO');
      const rows = new Map();
      for (const g of r.data) {
        const jid = String(g?.jid || '').toLowerCase();
        if (GROUP.test(jid) && rows.size < MAX_GROUPS) rows.set(jid, { jid, name: clean(g.name, 100) });
      }
      c.joined = [...rows.values()];
      c.joinedUntil = Date.now() + JOINED_FRESH;
      for (const jid of c.kinds.keys()) if (!rows.has(jid)) c.kinds.delete(jid);
    } catch (e) {
      check(live, s);
      c.joinedError = e;
      c.joinedUntil = Date.now() + JOINED_RETRY;
      if (!c.joined) throw e; // otherwise the last list still stands
    }
    return c.joined;
  })().finally(() => (c.joining = null));
  return c.joining;
}
function parseInfo(r, jid) {
  if (!r || typeof r !== 'object' || String(r.jid || '').toLowerCase() !== jid) throw fail('Grup bilgisi okunamadı.', 'GROUP_INFO');
  const community = r.is_parent === true;
  const parent = String(r.linked_parent_jid || '').toLowerCase();
  const created = Date.parse(r.created_at);
  return {
    name: clean(r.name, 100),
    description: r.topic_deleted === true ? '' : clean(r.topic, 4096),
    createdAt: created > 0 ? created : null,
    owners: [r.owner_jid, r.owner_pn].map((v) => String(v || '').toLowerCase()).filter(Boolean),
    community,
    announcement: !community && r.is_default_sub_group === true,
    parent: !community && parent !== jid && GROUP.test(parent) ? parent : '',
    locked: r.is_locked === true,
    announceOnly: r.is_announce === true,
    membersAdd: r.member_add_mode === 'all_member_add', // the other value is 'admin_add'
    count: Number.isSafeInteger(r.participant_count) && r.participant_count > 0 ? r.participant_count : 0,
  };
}
/** A group's own settings, at most `age` old. Two callers share one question. */
async function infoOf(live, s, c, jid, age) {
  const old = c.kinds.get(jid);
  if (old?.info && Date.now() - old.at < age) return old.info;
  if (!c.asking.has(jid)) {
    const version = c.versions.get(jid);
    const job = (async () => {
      try {
        const info = parseInfo(await get(live, s, '/group/info' + query(jid), 10000), jid);
        // an answer asked for before a change made here is not kept
        if (c.versions.get(jid) === version) remember(c.kinds, jid, { info, at: Date.now(), until: Date.now() + KIND_FRESH }, MAX_GROUPS + 100);
        return info;
      } catch (e) {
        check(live, s);
        if (e.busy) c.pausedUntil = Date.now() + PAUSE;
        const last = c.kinds.get(jid);
        remember(c.kinds, jid, { info: last?.info || null, at: last?.at || 0, until: Date.now() + KIND_RETRY }, MAX_GROUPS + 100);
        throw e;
      }
    })().finally(() => c.asking.get(jid) === job && c.asking.delete(jid));
    c.asking.set(jid, job);
  }
  return c.asking.get(jid);
}
/** Reads what each joined group is, a few at a time. Never rejects. */
function fillKinds(live, s, c) {
  const paused = () => c.pausedUntil > Date.now();
  if (c.filling) return c.filling;
  const queue = paused() ? [] : c.joined.filter((g) => !(c.kinds.get(g.jid)?.until > Date.now()));
  if (!queue.length) return Promise.resolve();
  c.filling = Promise.all(
    Array.from({ length: LANES }, async () => {
      while (queue.length && !paused()) {
        try {
          await infoOf(live, s, c, queue.shift().jid, 0);
        } catch {
          try {
            check(live, s);
          } catch {
            return;
          }
        }
      }
    }),
  ).finally(() => (c.filling = null));
  return c.filling;
}
function nameOf(c, jid, other = 'WhatsApp grubu') {
  return c.kinds.get(jid)?.info?.name || c.joined?.find((g) => g.jid === jid)?.name || other;
}
const parentOf = (c, jid) => ({ chat: jid, name: nameOf(c, jid, 'Topluluk') });

/**
 * The groups and communities the account is in: [{ jid, name, community, announcement, parent?, pending? }].
 * announcement: a community's own announcement group. pending: what the group is has not been read yet; the
 * rest is read in the background and 'chat-change' tells when it is there. [] while groups are turned off.
 */
async function groupDirectory(live, s) {
  if (live.settings?.groups !== true) {
    caches.delete(s);
    return [];
  }
  const c = cacheOf(live, s);
  await joinedGroups(live, s, c);
  const work = fillKinds(live, s, c);
  const ended = await endsWithin(work, DIRECTORY_WAIT);
  check(live, s);
  if (!ended && !c.telling) {
    c.telling = true;
    void work.then(() => {
      c.telling = false;
      check(live, s);
      live.emit?.('chat-change');
    }).catch(() => {});
  }
  return c.joined.map(({ jid }) => {
    const info = c.kinds.get(jid)?.info;
    return {
      jid,
      name: nameOf(c, jid),
      community: !!info?.community,
      announcement: !!info?.announcement,
      ...(info?.parent ? { parent: parentOf(c, info.parent) } : {}),
      ...(info ? {} : { pending: true }),
    };
  });
}

// ── one group ─────────────────────────────────────────────────────────────────
function parseMembers(list, info, me, twins) {
  const seen = new Set();
  const members = [];
  for (const m of list.slice(0, MAX_MEMBERS)) {
    const jid = String(m?.jid || '').toLowerCase();
    const lid = String(m?.lid || '').toLowerCase();
    const phone = digits(m?.phone_number) || phoneIn(jid);
    const key = phone || lid || jid;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // the account's own row may only carry a LID
    const self = !!me && (phone === me || [lid, jid].some((j) => digits(twins?.get(j)) === me));
    // a LID is an internal number, not a name and not a phone number
    const given = clean(m.display_name, 100);
    const name = /@(lid|s\.whatsapp\.net|g\.us)$/i.test(given) || (given && [lid, jid].some((j) => j.endsWith('@lid') && digits(j) === given)) ? '' : given;
    const owner = m.is_super_admin === true || info.owners.some((o) => o === jid || o === lid || (phone && phoneIn(o) === phone));
    members.push({
      id: phone ? phone + '@s.whatsapp.net' : jid || lid,
      me: self,
      name: self ? 'Siz' : name || (phone ? '+' + phone : 'WhatsApp kişisi'),
      phone: phone ? '+' + phone : '',
      admin: m.is_admin === true || m.is_super_admin === true,
      owner,
    });
  }
  return members.sort((a, b) => Number(b.owner) - Number(a.owner) || Number(b.admin) - Number(a.admin) || byName(a, b));
}
function ownerOf(info, members) {
  const phone = info.owners.map(phoneIn).find(Boolean);
  const found = phone ? members.find((m) => m.phone === '+' + phone) : members.find((m) => m.owner);
  return found?.name || (phone ? '+' + phone : '');
}
async function readDetail(live, s, c, jid, refresh) {
  const [info, list] = await Promise.all([
    infoOf(live, s, c, jid, refresh ? 0 : DETAIL_FRESH),
    get(live, s, '/group/participants' + query(jid), 20000).catch(() => null), // the rest is still worth showing
    joinedGroups(live, s, c).catch(() => null),
  ]);
  check(live, s);
  const listed = Array.isArray(list?.data);
  const members = listed ? parseMembers(list.data, info, live.me, s.flags?.twins) : [];
  const own = members.find((m) => m.me);
  let children = [];
  let waiting = false;
  if (info.community) {
    if (c.joined) await endsWithin(fillKinds(live, s, c), CHILDREN_WAIT);
    waiting = !c.joined || c.joined.some((g) => !c.kinds.get(g.jid)?.info);
    children = (c.joined || [])
      .filter((g) => c.kinds.get(g.jid)?.info?.parent === jid)
      .map((g) => ({ chat: g.jid, name: nameOf(c, g.jid), announcement: c.kinds.get(g.jid).info.announcement, joined: true }))
      .sort((a, b) => Number(b.announcement) - Number(a.announcement) || byName(a, b));
  } else if (info.parent && !nameOf(c, info.parent, '')) await infoOf(live, s, c, info.parent, KIND_FRESH).catch(() => {});
  check(live, s);
  return {
    chat: jid,
    name: nameOf(c, jid),
    description: info.description,
    createdAt: info.createdAt,
    owner: ownerOf(info, members),
    community: info.community,
    announcement: info.announcement,
    ...(info.parent ? { parent: parentOf(c, info.parent) } : {}),
    children,
    members,
    memberCount: info.count || members.length,
    ...(own ? { mine: { admin: own.admin, owner: own.owner } } : {}),
    locked: info.locked,
    announceOnly: info.announceOnly,
    canAdd: !info.community && !!own && (own.admin || info.membersAdd),
    ...(listed ? {} : { membersUnavailable: true }),
    ...(waiting ? { childrenPending: true } : {}),
  };
}
async function avatarOf(live, s, c, jid, community) {
  const shown = live.chats?.get(jid)?.avatar;
  if (shown) return shown;
  let face = c.faces.get(jid);
  if (!face) remember(c.faces, jid, (face = { jid }), MAX_FACES);
  if (!face.job && !(face.avatarUntil > Date.now())) {
    // a community's picture is asked for differently; everything else about loadAvatar stays the same
    const from = community ? Object.create(live, { api: { value: (method, route, ...rest) => live.api(method, route + (route.startsWith('/user/avatar?') ? '&is_community=true' : ''), ...rest) } }) : live;
    face.job = Promise.resolve(from.loadAvatar(face)).catch(() => false).finally(() => (face.job = null));
  }
  if (face.job) await endsWithin(face.job, AVATAR_WAIT);
  check(live, s);
  return face.avatar || null;
}

/** What groupInfo tells, without the picture. The value is shared: copy before handing it out. */
async function groupDetail(live, s, row, args) {
  const c = cacheOf(live, s);
  const jid = String(row?.jid || '').toLowerCase();
  if (!GROUP.test(jid)) throw fail('Grup bulunamadı.', 'NO_CHAT');
  let d = c.details.get(jid);
  if (!d || (!d.running && (args?.refresh === true || d.until <= Date.now()))) {
    d = { running: true, until: 0 };
    d.value = readDetail(live, s, c, jid, args?.refresh === true);
    remember(c.details, jid, d, MAX_DETAILS);
    const mine = d;
    d.value.then(
      (v) => Object.assign(mine, { running: false, until: Date.now() + (v.membersUnavailable || v.childrenPending ? PARTIAL_FRESH : DETAIL_FRESH) }),
      () => c.details.get(jid) === mine && c.details.delete(jid),
    );
  }
  return d.value;
}
/**
 * One group the panel has resolved (row.jid). args.refresh: ask again instead of using the last minute's answer.
 * createdAt: ms or null. owner: a name or "+number", '' when unknown. phone: "+number" or ''.
 * mine: the account's own membership, absent when unknown. locked: only admins edit the group.
 * membersUnavailable / childrenPending: present when that list could not be read completely.
 */
async function groupInfo(live, s, row, args) {
  const value = await groupDetail(live, s, row, args);
  const avatar = await avatarOf(live, s, cacheOf(live, s), value.chat, value.community);
  return { ...structuredClone(value), avatar };
}
/** After a change made here: that group is read again. left: it is no longer one of the joined groups. */
function forgetGroup(s, jid, { left = false } = {}) {
  const c = caches.get(s);
  if (!c) return;
  c.versions.set(jid, (c.versions.get(jid) || 0) + 1);
  c.asking.delete(jid);
  c.details.delete(jid);
  const old = c.kinds.get(jid);
  if (old) c.kinds.set(jid, { ...old, at: 0, until: 0 });
  if (!left) return;
  c.kinds.delete(jid);
  c.details.clear(); // a community's page lists its groups
  c.joined = c.joined?.filter((g) => g.jid !== jid) || null;
  c.joinedUntil = 0;
}

module.exports = { groupInfo, groupDetail, groupDirectory, forgetGroup };
