// v1.2.6: how often each tool ran, how long it took and what it cost. Only numbers and names, only
// on this computer: no arguments, no results, nothing is sent anywhere. Temporary chats and a
// switched-off setting leave no trace at all.
'use strict';

const path = require('node:path');
const { readStore, writeStore } = require('../../core/store.cjs');
const { ERROR_CODES, canonicalToolId } = require('./contracts.cjs');
const { cleanLine, writePurged } = require('./store.cjs');

const SCHEMA_VERSION = 1;
const METRICS_FILE = 'mcp-metrics.json';
const MAX_RECORDS = 2000;
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;
const WRITE_DELAY_MS = 5000;
const STATUSES = ['success', 'error', 'cancelled', 'timeout'];

// Stopped by the user or refused before it ran: neither says anything about the server.
const CANCEL_CODES = new Set([
  ERROR_CODES.CANCELLED,
  ERROR_CODES.APPROVAL_CANCELLED,
  ERROR_CODES.PERMISSION_DENIED,
]);

const amount = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

function statusOf({ status, errorCode }) {
  if (status === 'success') return 'success';
  if (CANCEL_CODES.has(errorCode)) return 'cancelled';
  if (errorCode === ERROR_CODES.TIMEOUT) return 'timeout';
  return STATUSES.includes(status) ? status : 'error';
}

/** The value that `share` of the sorted list does not exceed (nearest rank); 0 for an empty list. */
function percentile(sorted, share) {
  return sorted.length ? sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] : 0;
}

/** One row of numbers for a group of calls. */
function aggregate(records) {
  const count = (status) => records.filter((record) => record.status === status).length;
  const sum = (key) => records.reduce((total, record) => total + record[key], 0);
  // A cancelled call ended when the user stopped it, so its length says nothing about the tool.
  const times = records
    .filter((record) => record.status !== 'cancelled')
    .map((record) => record.durationMs)
    .sort((a, b) => a - b);
  return {
    calls: records.length,
    success: count('success'),
    errors: count('error'),
    cancelled: count('cancelled'),
    timeouts: count('timeout'),
    retries: sum('retries'),
    avgQueueMs: records.length ? Math.round(sum('queueMs') / records.length) : 0,
    p50Ms: percentile(times, 0.5),
    p95Ms: percentile(times, 0.95),
    // Two different things that are never added up: what a provider reported, and our estimate.
    measuredTokens: sum('measuredTokens'),
    estimatedSchemaTokens: sum('estimatedSchemaTokens'),
    searchTurnsSaved: sum('searchTurnsSaved'),
  };
}

/** A checked record, also for what was read from disk; null when it is unusable. */
function cleanRecord(raw, at) {
  const serverId = cleanLine(raw?.serverId, 64);
  const toolName = cleanLine(raw?.toolName, 128);
  if (!serverId || !toolName || !Number.isFinite(at)) return null;
  return {
    at,
    serverId,
    serverName: cleanLine(raw.serverName, 80) || serverId,
    provider: cleanLine(raw.provider, 60) || 'bilinmiyor',
    toolName,
    status: statusOf(raw),
    queueMs: amount(raw.queueMs),
    durationMs: amount(raw.durationMs),
    retries: amount(raw.retries),
    measuredTokens: amount(raw.measuredTokens),
    estimatedSchemaTokens: amount(raw.estimatedSchemaTokens),
    searchTurnsSaved: amount(raw.searchTurnsSaved),
  };
}

const readable = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.records));

class ToolMetricsStore {
  constructor(directory, options = {}) {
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
    this.records = (stored?.records || []).map((raw) => cleanRecord(raw, raw?.at)).filter(Boolean);
    this.prune();
  }

  /** Off = nothing new is recorded. What is there stays until `clear`. */
  setEnabled(enabled) {
    const next = enabled === true;
    if (next !== this.enabled) {
      this.enabled = next;
      this.dirty = true;
      this.write();
    }
    return this.enabled;
  }

  clear() {
    this.stopTimer();
    this.records = [];
    this.updatedAt = null;
    // Purged: the old numbers must not come back from the backup file.
    writePurged(this.file, this.content());
    this.dirty = false;
  }

  /** One finished call, however many attempts it took. Returns true when it was recorded. */
  recordCall(call = {}) {
    if (!this.enabled || !call || call.temporary === true) return false;
    const record = cleanRecord(call, this.now());
    if (!record) return false;
    this.records.push(record);
    this.updatedAt = record.at;
    this.dirty = true;
    this.prune();
    this.schedule();
    return true;
  }

  prune() {
    const oldest = this.now() - KEEP_MS;
    if (this.records.some((record) => record.at < oldest)) {
      this.records = this.records.filter((record) => record.at >= oldest);
    }
    if (this.records.length > MAX_RECORDS) this.records = this.records.slice(-MAX_RECORDS);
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
    return {
      enabled: this.enabled,
      empty: this.records.length === 0,
      updatedAt: this.updatedAt,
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

module.exports = { ToolMetricsStore, METRICS_FILE, MAX_RECORDS, KEEP_MS };
