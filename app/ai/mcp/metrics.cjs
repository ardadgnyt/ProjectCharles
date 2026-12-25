// v1.2.6: how often each tool ran, how long it took and what it cost. Only numbers and names, only
// on this computer: no arguments, no results, nothing is sent anywhere. Temporary chats and a
// switched-off setting leave no trace at all.
'use strict';

const { EventEmitter } = require('node:events');
const path = require('node:path');
const { readStore, writeStore } = require('../../core/store.cjs');
const { ERROR_CODES, INTERNAL_SERVER_META, canonicalToolId } = require('./contracts.cjs');
const { cleanLine, writePurged } = require('./store.cjs');

// 2 (v1.3.1): queueMs no longer holds the time the user took to answer an approval card.
const SCHEMA_VERSION = 2;
const METRICS_FILE = 'mcp-metrics.json';
const MAX_RECORDS = 2000;
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;
const WRITE_DELAY_MS = 5000;
const STATUSES = ['success', 'error', 'denied', 'cancelled', 'timeout'];

// A tool name the model made up is counted under this one; what it wrote is never stored.
const UNKNOWN_TOOL = 'unknown_tool';

// Stopped by the user: that says nothing about the server.
const CANCEL_CODES = new Set([ERROR_CODES.CANCELLED, ERROR_CODES.APPROVAL_CANCELLED]);

// With these answers the tool itself never ran: the permission, the arguments, the sign-in or the
// connection was refused first. Such a call is counted, but it has no execution time.
const NEVER_RAN = new Set([
  ERROR_CODES.PERMISSION_DENIED,
  ERROR_CODES.APPROVAL_CANCELLED,
  ERROR_CODES.SCHEMA_INVALID,
  ERROR_CODES.CIRCUIT_OPEN,
  ERROR_CODES.AUTH_REQUIRED,
  ERROR_CODES.INVALID_CONFIG,
  ERROR_CODES.CONNECTION_REFUSED,
  ERROR_CODES.PROTOCOL_MISMATCH,
]);

// Charles's own services have one name, whichever part of the app reports the call.
const INTERNAL_NAMES = new Map(INTERNAL_SERVER_META.map(({ id, name }) => [id, name]));

const amount = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

/** Rough size of a text for a model: about four characters per token, as for the tool schemas. */
const textTokens = (text) => (typeof text === 'string' ? Math.ceil(text.length / 4) : 0);

function statusOf({ status, errorCode }) {
  if (status === 'success' || status === 'ok') return 'success';
  if (errorCode === ERROR_CODES.PERMISSION_DENIED) return 'denied';
  if (CANCEL_CODES.has(errorCode)) return 'cancelled';
  if (errorCode === ERROR_CODES.TIMEOUT) return 'timeout';
  return STATUSES.includes(status) ? status : 'error';
}

/**
 * Asks the permission manager, and tells how long an approval card was open meanwhile. That is the
 * user's time: it belongs neither to the queue nor to the tool.
 */
async function authorizeTimed(pm, req) {
  const asked = Date.now();
  const answer = pm.authorize(req);
  // A card opens at once, before `authorize` starts to wait.
  const card = pm.pendingApprovals
    ? pm.pendingApprovals().some(({ callId }) => callId === req.callId)
    : !pm.getLevel || pm.getLevel(req) === 'ask';
  const decision = await answer;
  return { decision, approvalMs: card ? Date.now() - asked : 0 };
}

/** Did the tool itself run? Records from before v1.3.1 do not say: a refused one lasted 0 ms. */
function ranOf(raw, status) {
  if (status === 'denied' || (status !== 'success' && NEVER_RAN.has(raw.errorCode))) return false;
  if (typeof raw.executed === 'boolean') return raw.executed;
  return status === 'success' || amount(raw.durationMs) > 0;
}

/** The value that `share` of the sorted list does not exceed (nearest rank); null for an empty list. */
function percentile(sorted, share) {
  return sorted.length ? sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] : null;
}

/** One row of numbers for a group of calls. Times are null when no call can tell them. */
function aggregate(records) {
  const count = (status) => records.filter((record) => record.status === status).length;
  const sum = (key, from = records) => from.reduce((total, record) => total + record[key], 0);
  const average = (key, from) => (from.length ? Math.round(sum(key, from) / from.length) : null);
  const ran = records.filter((record) => record.executed);
  // A cancelled call ended when the user stopped it, so its length says nothing about the tool.
  const times = ran
    .filter((record) => record.status !== 'cancelled')
    .map((record) => record.durationMs)
    .sort((a, b) => a - b);
  return {
    calls: records.length,
    executed: ran.length,
    success: count('success'),
    errors: count('error'),
    denied: count('denied'),
    cancelled: count('cancelled'),
    timeouts: count('timeout'),
    retries: sum('retries'),
    // Three waits that are never mixed: for the tool's turn, for the user's answer, for the tool.
    avgQueueMs: average(
      'queueMs',
      ran.filter((record) => record.queueMs !== null),
    ),
    avgApprovalMs: average(
      'approvalMs',
      records.filter((record) => record.approvalMs > 0),
    ),
    p50Ms: percentile(times, 0.5),
    p95Ms: percentile(times, 0.95),
    // Never added up either: what a provider reported, and our own estimates.
    measuredTokens: sum('measuredTokens'),
    estimatedSchemaTokens: sum('estimatedSchemaTokens'),
    estimatedResultTokens: sum('estimatedResultTokens'),
    searchTurnsSaved: sum('searchTurnsSaved'),
  };
}

/** A checked record, also for what was read from disk; null when it is unusable. */
function cleanRecord(raw, at) {
  const serverId = cleanLine(raw?.serverId, 64);
  const toolName = cleanLine(raw?.toolName, 128);
  if (!serverId || !toolName || !Number.isFinite(at)) return null;
  const status = statusOf(raw);
  const executed = ranOf(raw, status);
  return {
    at,
    serverId,
    serverName: INTERNAL_NAMES.get(serverId) || cleanLine(raw.serverName, 80) || serverId,
    provider: cleanLine(raw.provider, 60) || 'bilinmiyor',
    toolName,
    status,
    executed,
    queueMs: Number.isFinite(raw.queueMs) ? amount(raw.queueMs) : null, // null: not known
    approvalMs: amount(raw.approvalMs),
    durationMs: executed ? amount(raw.durationMs) : 0,
    retries: amount(raw.retries),
    measuredTokens: amount(raw.measuredTokens),
    estimatedSchemaTokens: amount(raw.estimatedSchemaTokens),
    estimatedResultTokens: amount(raw.estimatedResultTokens),
    searchTurnsSaved: amount(raw.searchTurnsSaved),
  };
}

const readable = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.records));

/** Emits 'change' with `{ reason: 'record' | 'clear' | 'toggle' }` when `summary()` is different. */
class ToolMetricsStore extends EventEmitter {
  constructor(directory, options = {}) {
    super();
    const given = directory && typeof directory === 'object' ? directory : { ...options, dir: directory };
    const dir = given.dir || given.userData;
    if (!dir) throw Error('MCP istatistik klasörü verilmedi.');
    this.file = path.join(dir, METRICS_FILE);
    this.now = given.now || Date.now;
    this.writeDelayMs = given.writeDelayMs ?? WRITE_DELAY_MS;
    this.records = [];
    this.updatedAt = null;
    this.warnings = [];
    this.timer = null;
    this.lastWrite = 0;
    this.dirty = false; // something is not on disk yet
    let stored = null;
    try {
      const { value, warning } = readStore(this.file, readable);
      stored = value;
      if (warning) this.warnings.push(warning);
    } catch (error) {
      this.warnings.push(`${METRICS_FILE} okunamadı (${error?.code || 'bilinmeyen hata'}).`);
    }
    this.enabled = typeof given.enabled === 'boolean' ? given.enabled : stored?.enabled !== false;
    this.updatedAt = Number.isFinite(stored?.updatedAt) ? stored.updatedAt : null;
    // Before version 2 the queue time held the user's thinking time too, and the two cannot be
    // told apart any more: those calls still count, their queue time does not.
    const mixedQueue = !(stored?.schemaVersion >= 2);
    this.records = (stored?.records || [])
      .map((raw) => cleanRecord(mixedQueue && raw ? { ...raw, queueMs: null } : raw, raw?.at))
      .filter(Boolean);
    this.prune();
  }

  /** Off = nothing new is recorded. What is there stays until `clear`. */
  setEnabled(enabled) {
    const next = enabled === true;
    if (next !== this.enabled) {
      this.enabled = next;
      this.dirty = true;
      this.write();
      this.changed('toggle');
    }
    return this.enabled;
  }

  clear() {
    this.stopTimer();
    this.records = [];
    this.updatedAt = null;
    this.dirty = true; // until the disk has it too: a failed write is tried again by `flush`
    try {
      // Purged: the old numbers must not come back from the backup file.
      writePurged(this.file, this.content());
      this.dirty = false;
      this.warnings = []; // the damaged copy they speak of is gone as well
    } finally {
      this.changed('clear');
    }
  }

  /**
   * One finished call, however many attempts it took. `executed: false` says that the tool never
   * started; `approvalMs` is the time an approval card was open. Returns true when it was recorded.
   */
  recordCall(call = {}) {
    if (!this.enabled || !call || call.temporary === true) return false;
    const record = cleanRecord(call, this.now());
    if (!record) return false;
    this.records.push(record);
    this.updatedAt = record.at;
    this.dirty = true;
    this.prune();
    this.schedule();
    this.changed('record');
    return true;
  }

  /** For an open statistics page. A listener that fails must not cost a tool its answer. */
  changed(reason) {
    try {
      this.emit('change', { reason });
    } catch {}
  }

  prune() {
    const before = this.records.length;
    const oldest = this.now() - KEEP_MS;
    if (this.records.some((record) => record.at < oldest)) {
      this.records = this.records.filter((record) => record.at >= oldest);
    }
    if (this.records.length > MAX_RECORDS) this.records = this.records.slice(-MAX_RECORDS);
    // What is too old leaves the file as well, at the latest when the app closes.
    if (this.records.length !== before) this.dirty = true;
  }

  summary() {
    this.prune();
    const groups = (keyOf, names) => {
      const map = new Map();
      for (const record of this.records) {
        const key = keyOf(record);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(record);
      }
      return [...map.values()]
        .map((records) => {
          const last = records[records.length - 1]; // the newest name, should it have changed
          return { ...Object.fromEntries(names.map((name) => [name, last[name]])), ...aggregate(records) };
        })
        .sort((a, b) => b.calls - a.calls);
    };
    const empty = this.records.length === 0;
    return {
      enabled: this.enabled,
      empty,
      updatedAt: empty ? null : this.updatedAt,
      retention: { days: KEEP_MS / (24 * 60 * 60 * 1000), records: MAX_RECORDS },
      warnings: [...this.warnings],
      totals: aggregate(this.records),
      byServer: groups((record) => record.serverId, ['serverId', 'serverName']),
      byProvider: groups((record) => record.provider, ['provider']),
      byTool: groups(
        (record) => canonicalToolId(record.serverId, record.toolName),
        ['serverId', 'serverName', 'toolName'],
      ),
    };
  }

  snapshot() {
    return this.summary();
  }

  /* ---------- Writing ---------- */

  content() {
    return {
      schemaVersion: SCHEMA_VERSION,
      enabled: this.enabled,
      updatedAt: this.updatedAt,
      records: this.records,
    };
  }

  /** Every write waits for the disk on the main process, so a busy turn is written in one go. */
  schedule() {
    if (this.timer) return;
    const wait = this.lastWrite + this.writeDelayMs - Date.now();
    if (!(wait > 0)) return this.write();
    this.timer = setTimeout(() => this.write(), wait);
    this.timer.unref?.();
  }

  stopTimer() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  write() {
    this.stopTimer();
    this.lastWrite = Date.now();
    // Statistics are never worth a failed tool call: the next write tries again.
    try {
      writeStore(this.file, this.content());
      this.dirty = false;
      return true;
    } catch {
      return false;
    }
  }

  /** Writes what is still waiting. Called when the app closes. */
  flush() {
    return this.dirty ? this.write() : true;
  }

  close() {
    return this.flush();
  }
}

module.exports = {
  ToolMetricsStore,
  METRICS_FILE,
  MAX_RECORDS,
  KEEP_MS,
  UNKNOWN_TOOL,
  authorizeTimed,
  statusOf,
  textTokens,
};
