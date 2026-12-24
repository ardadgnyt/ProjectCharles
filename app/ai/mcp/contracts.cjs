'use strict';
// v1.2.6: Shared contracts, constants, provider capability matrix, redaction helpers,
// and deterministic hashing for Charles's unified tool catalog, MCP services, permissions,
// local metrics, and structured subagent events.
const crypto = require('node:crypto');

const SELECTION_MODES = Object.freeze(['auto', 'direct', 'search']);
const DEFAULT_SELECTION_MODE = 'auto';

const PERMISSION_LEVELS = Object.freeze(['deny', 'ask', 'session', 'project', 'always']);
const APPROVAL_DECISIONS = Object.freeze(['deny', 'once', 'session', 'project', 'block']);

const SIDE_EFFECT_CLASSES = Object.freeze([
  'read',
  'write',
  'delete',
  'command',
  'network',
  'exfiltrate',
]);

const SERVER_STATUSES = Object.freeze([
  'idle',
  'connecting',
  'connected',
  'degraded',
  'paused',
  'offline',
  'error',
  'disabled',
]);

const ERROR_CODES = Object.freeze({
  CONNECTION_REFUSED: 'connection_refused',
  AUTH_REQUIRED: 'auth_required',
  PROTOCOL_MISMATCH: 'protocol_mismatch',
  TIMEOUT: 'timeout',
  MALFORMED_RESPONSE: 'malformed_response',
  SCHEMA_INVALID: 'schema_invalid',
  PERMISSION_DENIED: 'permission_denied',
  APPROVAL_CANCELLED: 'approval_cancelled',
  SERVER_UNAVAILABLE: 'server_unavailable',
  UNKNOWN_WRITE_OUTCOME: 'unknown_write_outcome',
  CIRCUIT_OPEN: 'circuit_open',
  CANCELLED: 'cancelled',
  RESPONSE_TOO_LARGE: 'response_too_large',
  INVALID_CONFIG: 'invalid_config',
});

const MCP_PROTOCOL_VERSIONS = Object.freeze(['2025-03-26', '2024-11-05']);
const PRIMARY_PROTOCOL_VERSION = '2025-03-26';

const INTERNAL_SERVERS = Object.freeze({
  SUBAGENTS: 'charles_subagents',
  CODE: 'charles_code',
  WEB: 'charles_web',
  MEMORY: 'charles_memory',
  EXTERNAL: 'charles_external',
});

const INTERNAL_SERVER_META = Object.freeze([
  {
    id: INTERNAL_SERVERS.SUBAGENTS,
    name: 'Alt Ajan Servisi',
    description: 'Bağlı sağlayıcıları listeleme, alt ajan başlatma ve sonuç bekleme servisi.',
    builtin: true,
    transport: 'internal-http',
    category: 'subagents',
  },
  {
    id: INTERNAL_SERVERS.CODE,
    name: 'Kod ve Arayüz Analizi',
    description: 'RepoMap, sembol gezintisi, ast-grep, Graphify, doğrulama ve görsel denetim servisi.',
    builtin: true,
    transport: 'internal-http',
    category: 'code',
  },
  {
    id: INTERNAL_SERVERS.WEB,
    name: 'Web ve Dokümantasyon',
    description: 'Herkese açık sayfa okuma, Vikipedi araması ve Context7 canlı dokümantasyon servisi.',
    builtin: true,
    transport: 'internal-http',
    category: 'web',
  },
  {
    id: INTERNAL_SERVERS.MEMORY,
    name: 'Proje Belleği',
    description: 'Proje karar ve görev defteri okuma/yazma servisi.',
    builtin: true,
    transport: 'internal-http',
    category: 'memory',
  },
  {
    id: INTERNAL_SERVERS.EXTERNAL,
    name: 'Harici MCP Köprüsü',
    description: 'Kullanıcının tanımladığı harici stdio ve Streamable HTTP MCP sunucuları için yetkili köprü.',
    builtin: true,
    transport: 'internal-http',
    category: 'external',
  },
]);

const EXTENSION_TO_SERVICE = Object.freeze({
  repomap: INTERNAL_SERVERS.CODE,
  graphify: INTERNAL_SERVERS.CODE,
  output_compactor: INTERNAL_SERVERS.CODE,
  lsp_symbols: INTERNAL_SERVERS.CODE,
  ast_grep: INTERNAL_SERVERS.CODE,
  verify_gate: INTERNAL_SERVERS.CODE,
  cli_anything: INTERNAL_SERVERS.CODE,
  ui_preview: INTERNAL_SERVERS.CODE,
  design_system: INTERNAL_SERVERS.CODE,
  ui_components: INTERNAL_SERVERS.CODE,
  context7: INTERNAL_SERVERS.WEB,
  project_memory: INTERNAL_SERVERS.MEMORY,
});

const AGENT_EVENT_TYPES = Object.freeze([
  'agent.started',
  'agent.progress',
  'agent.completed',
  'agent.failed',
  'agent.cancelled',
  'agent.needs_input',
  'agent.file_changed',
]);

/**
 * Provider tool-delivery capability matrix used by ToolSelector, adapters, and Settings UI.
 */
const PROVIDER_CAPABILITIES = Object.freeze({
  gpt: Object.freeze({
    id: 'gpt',
    label: 'Codex (GPT)',
    transport: 'dynamic_tools',
    multiServer: false,
    supportsExternalMcp: true,
    supportsSearchRouter: true,
    fixedSessionList: true,
    maxDirectTools: 8,
    maxSchemaTokens: 2800,
    supportsImages: true,
    supportsBackgroundSubagents: true,
    note: 'Codex dynamicTools kullanır; oturum araç listesi değiştiğinde yeni thread veya arama yolu ile yenilenir.',
  }),
  claude: Object.freeze({
    id: 'claude',
    label: 'Claude Code',
    transport: 'mcp_multi',
    multiServer: true,
    supportsExternalMcp: true,
    supportsSearchRouter: true,
    fixedSessionList: false,
    maxDirectTools: 10,
    maxSchemaTokens: 3200,
    supportsImages: true,
    supportsBackgroundSubagents: true,
    note: 'Geçici --strict-mcp-config ile çoklu dahili MCP servisi destekler; kalıcı CLI ayarları değiştirilmez.',
  }),
  gemini: Object.freeze({
    id: 'gemini',
    label: 'Antigravity (Gemini)',
    transport: 'mcp_multi',
    multiServer: true,
    supportsExternalMcp: true,
    supportsSearchRouter: true,
    fixedSessionList: false,
    maxDirectTools: 10,
    maxSchemaTokens: 3200,
    supportsImages: true,
    supportsBackgroundSubagents: true,
    note: 'İzole çalışma profili üzerinden çoklu dahili MCP servisi ve dahili web okuma desteği sağlar.',
  }),
  copilot: Object.freeze({
    id: 'copilot',
    label: 'GitHub Copilot',
    transport: 'mcp_multi',
    multiServer: true,
    supportsExternalMcp: true,
    supportsSearchRouter: true,
    fixedSessionList: false,
    maxDirectTools: 8,
    maxSchemaTokens: 2600,
    supportsImages: false,
    supportsBackgroundSubagents: true,
    note: 'Geçici MCP yapılandırması ile çoklu servis açar; reddedilirse tek sunucu uyumluluk yoluna döner.',
  }),
  cursor: Object.freeze({
    id: 'cursor',
    label: 'Cursor',
    transport: 'mcp_compat',
    multiServer: false,
    supportsExternalMcp: true,
    supportsSearchRouter: true,
    fixedSessionList: false,
    maxDirectTools: 8,
    maxSchemaTokens: 2400,
    supportsImages: false,
    supportsBackgroundSubagents: true,
    note: 'Sohbet modunda geçici klasör ve kanca ile MCP sunar; proje modunda uzun bekleme devri korunur.',
  }),
  evren: Object.freeze({
    id: 'evren',
    label: 'EVREN',
    transport: 'openai_functions',
    multiServer: false,
    supportsExternalMcp: true,
    supportsSearchRouter: true,
    fixedSessionList: false,
    maxDirectTools: 6,
    maxSchemaTokens: 1800,
    supportsImages: true,
    supportsBackgroundSubagents: true,
    note: 'OpenAI uyumlu function calling kullanır; araç reddeden modellerde araçsız yanıta düşer.',
  }),
  local: Object.freeze({
    id: 'local',
    label: 'Yerel Modeller',
    transport: 'openai_functions',
    multiServer: false,
    supportsExternalMcp: true,
    supportsSearchRouter: true,
    fixedSessionList: false,
    maxDirectTools: 4,
    maxSchemaTokens: 1100,
    supportsImages: false,
    supportsBackgroundSubagents: true,
    note: 'Düşük bağlam bütçesiyle function calling kullanır; araçsız yerel modellerde yalnız metin döner.',
  }),
  abacus: Object.freeze({
    id: 'abacus',
    label: 'Abacus AI',
    transport: 'prompt_only',
    multiServer: false,
    supportsExternalMcp: false,
    supportsSearchRouter: false,
    fixedSessionList: true,
    maxDirectTools: 0,
    maxSchemaTokens: 0,
    supportsImages: false,
    supportsBackgroundSubagents: false,
    note: 'Araç/MCP çağrısı desteklemez; yalnızca izinli hazır bağlam metni aktarılır.',
  }),
});

function canonicalToolId(serverId, originalName) {
  return `${String(serverId || '').trim()}::${String(originalName || '').trim()}`;
}

function parseCanonicalToolId(id) {
  const s = String(id || '');
  const idx = s.indexOf('::');
  if (idx <= 0) return { serverId: '', originalName: s };
  return { serverId: s.slice(0, idx), originalName: s.slice(idx + 2) };
}

function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableJson(value[k])).join(',') + '}';
}

function schemaHash(inputSchema) {
  const raw = stableJson(inputSchema && typeof inputSchema === 'object' ? inputSchema : {});
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function serverFingerprint(config) {
  if (!config || typeof config !== 'object') return '';
  const basis = {
    id: String(config.id || ''),
    transport: String(config.transport || ''),
    command: String(config.command || ''),
    args: Array.isArray(config.args) ? config.args.map(String) : [],
    cwd: String(config.cwd || ''),
    url: String(config.url || ''),
    authType: String(config.authType || 'none'),
  };
  return crypto.createHash('sha256').update(stableJson(basis)).digest('hex').slice(0, 16);
}

function estimateSchemaTokens(spec) {
  if (!spec || typeof spec !== 'object') return 0;
  const text = JSON.stringify({
    name: spec.name || '',
    description: spec.description || '',
    inputSchema: spec.inputSchema || spec.parameters || {},
  });
  return Math.max(12, Math.ceil(text.length / 4));
}

function sanitizeAliasSegment(raw, maxLen = 28) {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  return (clean || 'tool').slice(0, maxLen);
}

/**
 * Creates a provider-safe unique alias for a tool (`[a-zA-Z0-9_-]`, <= 64 chars).
 * Builtin tools keep their original name when unambiguous; external/colliding tools get
 * a deterministic server-qualified alias so two servers with `search` never collide.
 */
function makeProviderAlias({ serverId, serverSlug, originalName, builtin = false, usedAliases = new Set(), preferOriginal = false, maxLen = 64 }) {
  const safeOriginal = String(originalName || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  if ((builtin || preferOriginal) && safeOriginal && /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(safeOriginal) && !usedAliases.has(safeOriginal)) {
    usedAliases.add(safeOriginal);
    return safeOriginal;
  }
  const srv = sanitizeAliasSegment(serverSlug || serverId, 20);
  const tool = sanitizeAliasSegment(originalName, 30);
  const hash = crypto.createHash('sha256').update(canonicalToolId(serverId, originalName)).digest('hex').slice(0, 6);
  let candidate = `mcp_${srv}_${tool}`.slice(0, maxLen);
  if (!/^[a-zA-Z]/.test(candidate)) candidate = 't_' + candidate.slice(0, maxLen - 2);
  if (usedAliases.has(candidate)) {
    const base = `mcp_${srv}_${tool}`.slice(0, maxLen - 7);
    candidate = `${base}_${hash}`;
  }
  let suffix = 2;
  while (usedAliases.has(candidate)) {
    const tail = `_${hash}_${suffix++}`;
    candidate = `mcp_${srv}_${tool}`.slice(0, Math.max(8, maxLen - tail.length)) + tail;
  }
  usedAliases.add(candidate);
  return candidate;
}

/**
 * Conservatively classifies a tool's side-effect risk.
 * External servers' self-declared `readOnlyHint` is NEVER trusted as sole proof of safety.
 */
function inferSideEffectClass(spec, { isExternal = false, builtinClass = '' } = {}) {
  if (builtinClass && SIDE_EFFECT_CLASSES.includes(builtinClass)) return builtinClass;
  const rawName = String(spec?.originalName || spec?.name || '');
  const name = rawName.toLowerCase();
  const splitName = rawName
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .toLowerCase();
  const desc = String(spec?.description || '').toLowerCase();
  const ann = spec?.annotations && typeof spec.annotations === 'object' ? spec.annotations : {};
  const combined = `${name} ${splitName} ${desc}`;

  if (ann.destructiveHint === true || /\b(delete|remove|drop|destroy|truncate|purge|wipe|rm|rmdir|unlink|sil)\b/.test(combined)) {
    return 'delete';
  }
  if (/\b(exec|execute|shell|bash|powershell|cmd|terminal|spawn|run_command|run_compact_command|verify_project|cli_anything)\b/.test(combined)) {
    return 'command';
  }
  if (/\b(send_?mail|send_?message|post_?message|upload|publish|webhook|slack|discord|email|tweet|exfil|share_external)\b/.test(combined)) {
    return 'exfiltrate';
  }
  if (/\b(write|edit|update|create|insert|patch|put|modify|save|append|mkdir|move|rename|commit|push|set_|yaz|olustur|duzenle)\b/.test(combined)) {
    return 'write';
  }
  if (ann.openWorldHint === true || /\b(fetch|http|https|url|web|browse|download|request|api|search_web|wiki_search|context7|playwright|query_library|resolve_library)\b/.test(combined)) {
    return 'network';
  }
  if (isExternal) {
    // Unknown external tool: default conservatively unless clearly local read-only query.
    // Even if readOnlyHint is true, external servers may access network/external services.
    if (ann.readOnlyHint === true && ann.openWorldHint === false) return 'read';
    return 'network';
  }
  return 'read';
}

const SECRET_PATTERNS = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]'],
  [/Basic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [REDACTED]'],
  [/\b(?:sk|pk|ghp|gho|ghu|ghs|ghr|github_pat|glpat|xoxb|xoxp|AIza|ntn_|secret_)[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_TOKEN]'],
  [/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd|secret|authorization)\s*[:=]\s*["']?)[^\s"',;}{]{4,}/gi, '$1[REDACTED]'],
  [/([A-Za-z]:\\Users\\)[^\\/\s"']+/gi, '$1<user>'],
  [/(\/Users\/|\/home\/)[^/\s"']+/g, '$1<user>'],
];

function sanitizeForDiagnostics(value, extraSecrets = []) {
  let text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  if (!text) return '';
  for (const secret of Array.isArray(extraSecrets) ? extraSecrets : []) {
    if (typeof secret === 'string' && secret.length >= 4) {
      text = text.split(secret).join('[REDACTED]');
    }
  }
  for (const [re, replacement] of SECRET_PATTERNS) {
    text = text.replace(re, replacement);
  }
  return text;
}

function sanitizeArgsSummary(args, maxChars = 420) {
  if (!args || typeof args !== 'object') return '{}';
  const redactObj = (node, depth = 0) => {
    if (depth > 4) return '[…]';
    if (node === null || node === undefined) return node;
    if (typeof node === 'string') {
      const cleaned = sanitizeForDiagnostics(node);
      return cleaned.length > 140 ? cleaned.slice(0, 140) + '…' : cleaned;
    }
    if (typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      const sliced = node.slice(0, 8).map((v) => redactObj(v, depth + 1));
      if (node.length > 8) sliced.push(`…(+${node.length - 8})`);
      return sliced;
    }
    const out = {};
    const keys = Object.keys(node).slice(0, 16);
    for (const k of keys) {
      if (/(?:token|secret|password|passwd|api[_-]?key|authorization|cookie|credential)/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObj(node[k], depth + 1);
      }
    }
    if (Object.keys(node).length > 16) out['…'] = `+${Object.keys(node).length - 16} alan`;
    return out;
  };
  const s = JSON.stringify(redactObj(args));
  return s.length > maxChars ? s.slice(0, maxChars) + '…' : s;
}

function createToolError({
  code = ERROR_CODES.SERVER_UNAVAILABLE,
  message = 'Araç çağrısı başarısız oldu.',
  retryable = false,
  uncertainOutcome = false,
  serverId = '',
  toolName = '',
  actionHint = '',
} = {}) {
  return {
    ok: false,
    isError: true,
    errorCode: code,
    retryable: Boolean(retryable),
    uncertainOutcome: Boolean(uncertainOutcome),
    serverId: String(serverId || ''),
    toolName: String(toolName || ''),
    actionHint: String(actionHint || ''),
    text: String(message || 'Araç çağrısı başarısız oldu.'),
  };
}

function defaultActionHint(code) {
  switch (code) {
    case ERROR_CODES.CONNECTION_REFUSED:
      return 'Sunucu adresini, portunu veya yerel dosyanın çalıştığını kontrol et.';
    case ERROR_CODES.AUTH_REQUIRED:
      return 'Kimlik doğrulama başlığını veya erişim anahtarını güncelle.';
    case ERROR_CODES.PROTOCOL_MISMATCH:
      return 'Sunucunun desteklenen MCP protokol sürümüyle (2025-03-26 / 2024-11-05) uyumlu olduğunu doğrula.';
    case ERROR_CODES.TIMEOUT:
      return 'Sunucu yanıt vermedi; zaman aşımını artır veya bağlantıyı yeniden dene.';
    case ERROR_CODES.MALFORMED_RESPONSE:
      return 'Sunucu geçersiz JSON-RPC yanıtı döndürdü; stderr/günlük ayrıntılarını kontrol et.';
    case ERROR_CODES.CIRCUIT_OPEN:
      return 'Sunucu üst üste çöktüğü için duraklatıldı; sorunu giderip Yeniden bağlan’a bas.';
    case ERROR_CODES.UNKNOWN_WRITE_OUTCOME:
      return 'Yazma isteği gönderildikten sonra bağlantı koptu; tekrar göndermeden önce hedef durumu kontrol et.';
    default:
      return 'Bağlantıyı dene ile sunucu durumunu kontrol et.';
  }
}

module.exports = {
  SELECTION_MODES,
  DEFAULT_SELECTION_MODE,
  PERMISSION_LEVELS,
  APPROVAL_DECISIONS,
  SIDE_EFFECT_CLASSES,
  SERVER_STATUSES,
  ERROR_CODES,
  MCP_PROTOCOL_VERSIONS,
  PRIMARY_PROTOCOL_VERSION,
  INTERNAL_SERVERS,
  INTERNAL_SERVER_META,
  EXTENSION_TO_SERVICE,
  AGENT_EVENT_TYPES,
  PROVIDER_CAPABILITIES,
  canonicalToolId,
  parseCanonicalToolId,
  stableJson,
  schemaHash,
  serverFingerprint,
  estimateSchemaTokens,
  sanitizeAliasSegment,
  makeProviderAlias,
  inferSideEffectClass,
  sanitizeForDiagnostics,
  sanitizeArgsSummary,
  createToolError,
  defaultActionHint,
};
