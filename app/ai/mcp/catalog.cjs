'use strict';

const crypto = require('node:crypto');
const { fence } = require('../../core/untrusted.cjs');
const { canonicalToolId, makeProviderAlias, schemaHash, estimateSchemaTokens, inferSideEffectClass,
  INTERNAL_SERVERS: S, EXTENSION_TO_SERVICE, ERROR_CODES: E, createToolError, stableJson } = require('./contracts.cjs');
const { authorizeTimed, statusOf, textTokens } = require('./metrics.cjs');

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Only immutable schema material is shared between turns, never credentials or executors.
const schemas = new Map();
function cachedSchema(schema) {
  const hash = schemaHash(schema);
  if (!schemas.has(hash)) {
    if (schemas.size >= 256) schemas.delete(schemas.keys().next().value);
    schemas.set(hash, freeze(structuredClone(schema)));
  }
  return { inputSchema: schemas.get(hash), hash };
}

class ToolCatalog {
  constructor(records = []) {
    this.records = new Map();
    this.aliases = new Map();
    this.usedAliases = new Set(['charles_search_tools', 'charles_call_tool']);
    this.removedAliases = new Set();
    this.version = 0;
    for (const spec of records) this.register(spec);
  }

  register(spec) {
    const originalName = String(spec.originalName || spec.name || '').trim();
    const builtin = spec.builtin === true;
    const serviceGroup = builtin ? spec.serviceGroup || EXTENSION_TO_SERVICE[spec.extensionId] || S.CODE : S.EXTERNAL;
    const serverId = String(spec.serverId || (builtin ? serviceGroup : '')).trim();
    if (!originalName || !serverId || serverId.includes('::') || (!builtin && Object.values(S).includes(serverId)))
      throw new Error('Geçersiz araç veya sunucu kimliği.');
    const id = canonicalToolId(serverId, originalName);
    const serverName = String(spec.serverName || serverId);
    // Include identity even if slug truncation or punctuation makes two names identical.
    const serverSlug = builtin ? serverId : schemaHash({ id }) + '_' + serverId;
    const alias = this.records.get(id)?.alias || makeProviderAlias({ serverId, serverSlug, originalName, builtin,
      usedAliases: this.usedAliases });
    const { inputSchema, hash } = cachedSchema(spec.inputSchema ?? spec.parameters ?? { type: 'object' });
    const description = (builtin ? '' : '[' + serverName + '] ') + String(spec.description || originalName);
    const record = Object.freeze({
      id, serverId, serverName, originalName, alias, name: alias, builtin, serviceGroup, description,
      inputSchema, schemaHash: hash, serverFingerprint: spec.serverFingerprint || '',
      extensionId: spec.extensionId || '', permissionScope: spec.permissionScope || (builtin ? 'builtin' : 'external'),
      sideEffectClass: inferSideEffectClass(spec, { isExternal: !builtin, builtinClass: builtin ? spec.sideEffectClass : '' }),
      timeoutMs: spec.timeoutMs > 0 ? Math.min(spec.timeoutMs, 2147483647) : 120000,
      supportsCancel: spec.supportsCancel !== false, status: spec.status || 'connected', enabled: spec.enabled !== false,
      estimatedTokens: estimateSchemaTokens({ name: alias, description, inputSchema }),
      tags: Object.freeze([...(spec.tags || []), serverName]), execute: spec.execute,
    });
    this.records.set(id, record);
    this.aliases.set(alias, record);
    this.version++;
    return record;
  }

  removeServer(serverId) {
    for (const r of this.records.values()) {
      if (r.serverId !== serverId) continue;
      this.records.delete(r.id);
      this.aliases.delete(r.alias);
      this.removedAliases.add(r.alias);
      this.version++;
    }
  }

  list() { return [...this.records.values()]; }
  resolve(name) { return this.aliases.get(name) || this.records.get(name); }
  getVersion() { return this.version; }
}

function validateToolInput(schema, args) {
  const typeOf = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  function check(s, v, path) {
    if (s === false) throw Error(path + ' kabul edilmiyor.');
    if (!s || s === true) return;
    const type = typeOf(v);
    if ((type === 'number' && !Number.isFinite(v)) ||
        (s.type && ![s.type].flat().some(t => t === type || (t === 'integer' && Number.isInteger(v)))))
      throw Error(path + ' için beklenen tür: ' + s.type);
    if (Array.isArray(s.enum) && !s.enum.some(x => stableJson(x) === stableJson(v)))
      throw Error(path + ' izinli değerlerden biri olmalı.');
    if (type === 'object') {
      for (const k of s.required || []) if (!Object.hasOwn(v, k)) throw Error(path + '.' + k + ' gerekli.');
      for (const [k, val] of Object.entries(v)) {
        const rule = Object.hasOwn(s.properties || {}, k) ? s.properties[k] : s.additionalProperties;
        check(rule, val, path + '.' + k);
      }
    }
    if (type === 'array') {
      if (v.length < s.minItems || v.length > s.maxItems) throw Error(path + ' öğe sayısı sınır dışında.');
      v.forEach((item, i) => check(s.items, item, path + '[' + i + ']'));
    }
    if (type === 'number' && (v < s.minimum || v > s.maximum)) throw Error(path + ' değer sınırları dışında.');
  }
  try {
    check(schema, args, 'arguments');
    return { ok: true };
  } catch (e) {
    return createToolError({ code: E.SCHEMA_INVALID, message: e.message });
  }
}

const TRUNCATED = '[Charles: yanıt boyut sınırı nedeniyle kısaltıldı; tam veri eksiktir]';
function normalizeToolResult(raw, { maxChars = 24000, serverName = '', toolName = '', untrustedExternal = false } = {}) {
  const parts = Array.isArray(raw?.content) ? raw.content : [];
  const images = [...parts, ...(Array.isArray(raw?.images) ? raw.images : [])]
    .filter(p => p?.type === 'image' && /^image\/(?:png|jpeg|webp)$/i.test(p.mimeType) && typeof p.data === 'string')
    .map(({ data, mimeType }) => ({ type: 'image', data, mimeType }));
  const failed = raw == null || raw instanceof Error || raw?.ok === false || raw?.success === false ||
    Boolean(raw?.isError || raw?.error || raw?.errorCode || raw?.uncertainOutcome);
  const structuredContent = raw?.structuredContent;
  const structured = structuredContent === undefined ? '' : JSON.stringify(structuredContent);
  let text = typeof raw === 'string' ? raw : String(raw?.text ?? (typeof raw?.content === 'string' ? raw.content :
    parts.filter(p => p?.type === 'text').map(p => p.text).join('\n')));
  if (!text && failed) text = String(raw?.error?.message || raw?.message || raw?.error || 'Araç çağrısı başarısız oldu.');
  if (structured && !text.includes(structured)) text += (text ? '\n' : '') + structured;
  if (!text && !images.length && raw && typeof raw === 'object') text = JSON.stringify(raw);
  const wrap = t => untrustedExternal ? fence('harici_mcp_sonucu', t, { max: maxChars }) : t;
  const budget = Math.max(0, maxChars - wrap('').length);
  const truncated = text.length > budget;
  if (truncated) {
    const prefix = text.slice(0, Math.max(0, budget - TRUNCATED.length - 1)).replace(/[\uD800-\uDBFF]$/, '');
    text = prefix ? prefix + '\n' + TRUNCATED : TRUNCATED;
  }
  // If even a complete fence cannot fit, omit the payload rather than emitting an open block.
  const output = truncated && budget < TRUNCATED.length ? TRUNCATED.slice(0, maxChars) : wrap(text);
  return {
    ...(failed ? createToolError({ code: raw?.errorCode || raw?.code, message: text, toolName,
      serverId: raw?.serverId, retryable: raw?.retryable, uncertainOutcome: raw?.uncertainOutcome, actionHint: raw?.actionHint }) : {}),
    ok: !failed, isError: failed, text: output, images, serverName, toolName, truncated: truncated || !!raw?.truncated,
    ...(Number.isFinite(raw?.measuredTokens) ? { measuredTokens: raw.measuredTokens } : {}),
    ...(Number.isFinite(raw?.retries) ? { retries: raw.retries } : {}),
    ...(!truncated && structuredContent !== undefined ? { structuredContent } : {}),
  };
}

async function executeCatalogTool(record, rawArgs, ctx = {}) {
  const { permissionManager: pm, signal, provider = 'gpt', projectKey = '', chatId = '', turnId = '' } = ctx;
  const permitted = ctx.permittedIds || ctx.permitted || ctx.selection?.permitted || [];
  const allowed = permitted instanceof Set ? permitted : new Set(permitted);
  const fail = (code, message, uncertainOutcome = false) => createToolError({ code, message, uncertainOutcome,
    serverId: record?.serverId, toolName: record?.originalName });
  const start = Date.now();
  let timer, started, result, approvalMs = 0;
  // One row per call, whatever became of it. Three times that are never mixed: until the tool could
  // start, with an approval card open (the user's time) and the tool's own.
  async function note() {
    try {
      const now = Date.now();
      const errorCode = result?.errorCode || '';
      await ctx.metrics?.recordCall?.({ serverId: record.serverId, serverName: record.serverName, provider,
        toolName: record.originalName, status: statusOf({ status: result?.ok ? 'success' : 'error', errorCode }), errorCode,
        executed: started !== undefined, queueMs: Math.max(0, (started ?? now) - start - approvalMs), approvalMs,
        durationMs: started === undefined ? 0 : now - started, retries: result?.retries || 0,
        measuredTokens: result?.measuredTokens, estimatedSchemaTokens: record.estimatedTokens,
        estimatedResultTokens: textTokens(result?.text), searchTurnsSaved: ctx.direct ? 1 : 0, temporary: !!ctx.temporary });
    } catch { /* Telemetry cannot alter the tool outcome. */ }
  }
  if (!record || (!allowed.has(record.id) && !allowed.has(record))) {
    result = fail(E.PERMISSION_DENIED, 'Araç bu turda izinli değil.');
    if (record) await note();
    return result;
  }
  const { serverId, serverName, originalName: toolName, serverFingerprint, sideEffectClass, builtin } = record;
  const callId = crypto.randomUUID();
  const controller = new AbortController();
  const abort = () => controller.abort();
  async function run() {
    let args;
    try {
      args = freeze(JSON.parse(typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs === undefined ? {} : rawArgs)));
    } catch {
      return fail(E.SCHEMA_INVALID, 'Araç argümanları geçerli JSON değil.');
    }
    const validation = validateToolInput(record.inputSchema, args);
    if (!validation.ok) return validation;
    const req = { callId, chatId, turnId, provider, caller: ctx.caller || provider, agentRole: ctx.agentRole || '',
      projectKey, projectDir: ctx.projectDir || '', allowedDirs: Array.isArray(ctx.allowedDirs) ? ctx.allowedDirs : [],
      access: ctx.access || '', mode: ctx.mode || '', untrusted: !!ctx.untrusted, depth: Number(ctx.depth || 0),
      serverId, serverName, toolName, serverFingerprint, sideEffectClass, builtin, temporary: !!ctx.temporary,
      toolId: record.id, permissionScope: record.permissionScope, schemaHash: record.schemaHash,
      argsHash: schemaHash(args), args, signal };
    const denied = () => pm?.isToolDenied?.(req) || pm?.getLevel?.(req) === 'deny' || ctx.isCurrent?.(record) === false;
    if (signal?.aborted) return fail(E.CANCELLED, 'İşlem durduruldu.');
    if (denied() || (!builtin && (!pm?.authorize || !pm?.recheckBeforeExecute)))
      return fail(E.PERMISSION_DENIED, 'Araç izni yok.');
    for (const method of ['authorize', 'recheckBeforeExecute']) {
      if (!pm?.[method]) continue;
      let decision;
      if (method === 'authorize') ({ decision, approvalMs } = await authorizeTimed(pm, { ...req }));
      else decision = await pm[method]({ ...req });
      if (decision?.allowed !== true) return fail(decision?.errorCode || E.PERMISSION_DENIED, decision?.reason || 'Araç izni verilmedi.');
      if (signal?.aborted) return fail(E.CANCELLED, 'İşlem durduruldu.');
    }
    if (denied()) return fail(E.PERMISSION_DENIED, 'Araç izni değişti.');
    signal?.addEventListener('abort', abort, { once: true });
    const stopped = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(Error('İşlem durduruldu.')), { once: true });
      timer = setTimeout(abort, record.timeoutMs);
    });
    started = Date.now();
    const raw = await Promise.race([record.execute(args, { signal: controller.signal, callId }), stopped]);
    return normalizeToolResult(raw, { serverName, toolName, untrustedExternal: !builtin, maxChars: ctx.maxChars });
  }
  try {
    result = await run();
  } catch (e) {
    const stopped = controller.signal.aborted;
    const code = stopped ? (signal?.aborted ? E.CANCELLED : E.TIMEOUT) : e?.errorCode || E.SERVER_UNAVAILABLE;
    const uncertain = !!e?.uncertainOutcome || (started != null && stopped && sideEffectClass !== 'read');
    result = normalizeToolResult(fail(code, code === E.TIMEOUT ? 'Araç zaman aşımına uğradı.' : e.message, uncertain),
      { serverName, toolName, untrustedExternal: !builtin });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    await note();
  }
  return result;
}

module.exports = { ToolCatalog, validateToolInput, normalizeToolResult, executeCatalogTool };
