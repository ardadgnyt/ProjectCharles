// v1.3.3: what WhatsApp really reported about the messages the user sent (GOWA's "message.ack" webhook,
// docs/webhook-payload.md of v10.9.0). GOWA stores no such state and its history has no field for it, so
// a message Charles saw neither being sent nor acknowledged has no status: it is never guessed.
// Kept in memory only, limited, and only for the account that is linked now. A group's messages are here
// too, with what whatsapp-group-receipts.cjs concludes from its members' receipts.
const RANK = { sent: 1, delivered: 2, read: 3, played: 4 };
const MAX = 5000;
const MAX_IDS = 1000;

/**
 * A "message.ack" webhook → { accounts, device, chats, from, status, ids } or null. whatsmeow's own name for
 * "delivered" is the empty string. "sender", "read-self", "played-self", "retry"… say nothing about the
 * recipient, and neither does a receipt without a type.
 */
function parseReceipt(body, bareJid) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const p = json?.payload;
  if (json?.event !== 'message.ack' || !p || typeof p !== 'object') return null;
  const status = p.receipt_type === '' ? 'delivered' : p.receipt_type;
  if (!['delivered', 'read', 'played'].includes(status)) return null;
  const jids = (...values) => [...new Set(values.filter((v) => typeof v === 'string' && v && v.length <= 128).map(bareJid))];
  const ids = [...new Set((Array.isArray(p.ids) ? p.ids : []).filter((id) => typeof id === 'string' && id && id.length <= 128))].slice(0, MAX_IDS);
  const chats = jids(p.chat_id, p.chat_lid);
  const from = jids(p.from, p.from_lid, p.sender_alt);
  if (!ids.length || !chats.length || !from.length) return null;
  // 9.x and automatically made devices may give the account's jid as device_id
  const named = jids(json.device_jid, json.device_id);
  return {
    accounts: named.filter((v) => v.endsWith('@s.whatsapp.net')),
    device: typeof json.device_id === 'string' && !json.device_id.includes('@') ? json.device_id : '',
    chats,
    from,
    status,
    ...(typeof json.timestamp === 'string' && Date.parse(json.timestamp) > 0 ? { at: Date.parse(json.timestamp) } : {}),
    ids,
  };
}

class Receipts {
  constructor(max = MAX) {
    this.max = max;
    this.times = new Map();
    this.map = new Map(); // "chat\nid" → status
  }
  clear() {
    this.map.clear();
    this.times.clear();
  }
  /** The furthest status known for the message under any of the chat's addresses, else undefined. */
  get(chats, id) {
    let best;
    for (const chat of chats) {
      const status = chat && this.map.get(`${chat}\n${id}`);
      if (status && !(RANK[best] >= RANK[status])) best = status;
    }
    return best;
  }
  /** Repeated and late receipts never take a status back. True when something new was learned. */
  set(chats, id, status, at) {
    const old = this.get(chats, id);
    const best = RANK[old] >= RANK[status] ? old : status;
    for (const chat of chats) {
      if (!chat) continue;
      const key = `${chat}\n${id}`;
      this.map.delete(key);
      this.map.set(key, best);
      if (at > 0 && status !== 'sent') {
        const times = this.times.get(key) || {};
        times[status] = Math.min(at, times[status] || at);
        this.times.set(key, times);
      }
    }
    while (this.map.size > this.max) this.drop(this.map.keys().next().value);
    return best !== old;
  }
  drop(key) {
    this.map.delete(key);
    this.times.delete(key);
  }
  timestamps(chats, id) {
    const result = {};
    for (const chat of chats) {
      const times = this.times.get(chat + '\n' + id);
      for (const [status, at] of Object.entries(times || {})) result[status] = Math.min(at, result[status] || at);
    }
    return result;
  }
  /** Takes a status back to at most `status`: it turned out that nobody could know more. True when it did. */
  limit(chats, id, status) {
    if (!(RANK[this.get(chats, id)] > RANK[status])) return false;
    for (const chat of chats) if (chat) {
      const key = chat + '\n' + id;
      this.map.set(key, status);
      this.times.delete(key);
    }
    return true;
  }
  /** Forgets the chats `test(jid)` names. */
  forget(test) {
    for (const key of [...this.map.keys()]) if (test(key.slice(0, key.indexOf('\n')))) this.drop(key);
  }
}

module.exports = { Receipts, parseReceipt };
