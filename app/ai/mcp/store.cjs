// v1.2.6: the external MCP servers the user adds in Settings. mcp-servers.json holds only the
// settings; keys live in mcp-secrets.enc.json, every value encrypted on its own for this Windows
// account (Electron safeStorage). Without that encryption a key is refused, never kept as text.
'use strict';

const { EventEmitter } = require('node:events');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { readStore, writeStore } = require('../../core/store.cjs');
const { defuse } = require('../../core/untrusted.cjs');
const {
  DEFAULT_SELECTION_MODE,
  ERROR_CODES,
  INTERNAL_SERVER_META,
  SELECTION_MODES,
  sanitizeForDiagnostics,
  serverFingerprint,
  stableJson,
} = require('./contracts.cjs');

const SCHEMA_VERSION = 1;
const SERVERS_FILE = 'mcp-servers.json';
const SECRETS_FILE = 'mcp-secrets.enc.json';
const TIMEOUT_MS = Object.freeze({ min: 5000, max: 300000, fallback: 30000 });
const LIMITS = Object.freeze({
  servers: 50,
  name: 60,
  path: 1000,
  url: 2000,
  args: 100,
  text: 8000,
  envNames: 100,
  tools: 256,
  toolName: 128,
  description: 2000,
  schemaChars: 48 * 1024,
  schemaDepth: 32,
  toolListChars: 1536 * 1024,
});

function configError(message, field = '') {
  const error = Error(message);
  error.code = ERROR_CODES.INVALID_CONFIG;
  error.field = field;
  return error;
}

function encryptionError(field) {
  const error = Error('Windows güvenli şifreleme kullanılamıyor. Gizli değer kaydedilmedi.');
  error.code = 'encryption_unavailable';
  error.field = field;
  return error;
}

function defaultEncryption() {
  try {
    return require('electron').safeStorage || null;
  } catch {
    return null;
  }
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/**
 * writeStore keeps the previous content as .bak. After something was deleted or revoked that copy
 * must not survive (a crash could bring it back), so the new content is written over both.
 */
function writePurged(file, value) {
  writeStore(file, value);
  writeStore(file, value);
  const dir = path.dirname(file);
  const name = path.basename(file);
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.startsWith(name + '.corrupt-') && entry !== name + '.tmp-a') continue;
    try {
      fs.unlinkSync(path.join(dir, entry));
    } catch {}
  }
}

/* ---------- Addresses ---------- */

function blockList(family, ranges) {
  const list = new net.BlockList();
  for (const range of ranges) {
    const [address, bits] = range.split('/');
    list.addSubnet(address, Number(bits), family);
  }
  return list;
}
// Two lists on purpose: in a shared one the IPv4-mapped IPv6 range would match every IPv4 address.
const PRIVATE_V4 = blockList('ipv4', [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
]);
const PRIVATE_V6 = blockList('ipv6', [
  '::/96',
  '::ffff:0:0/96',
  '64:ff9b:1::/48',
  '100::/64',
  '2001::/32',
  '2001:db8::/32',
  '2002::/16',
  'fc00::/7',
  'fe80::/10',
  'fec0::/10',
  'ff00::/8',
]);
const NAT64 = blockList('ipv6', ['64:ff9b::/96']);

/** The IPv4 address in the last 32 bits of an IPv6 address. */
function lastV4(address) {
  const dotted = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (dotted) return dotted[1];
  const groups = address.split(':');
  const low = parseInt(groups.pop() || '0', 16);
  const high = parseInt(groups.pop() || '0', 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/** True for loopback, home / office network, link-local and other addresses that are not public. */
function isPrivateAddress(raw) {
  const address = String(raw ?? '')
    .replace(/^\[|\]$/g, '')
    .replace(/%.*$/, '')
    .toLowerCase();
  const family = net.isIP(address);
  if (family === 4) return PRIVATE_V4.check(address, 'ipv4');
  if (family !== 6) return true;
  if (NAT64.check(address, 'ipv6')) return PRIVATE_V4.check(lastV4(address), 'ipv4');
  return PRIVATE_V6.check(address, 'ipv6');
}

function isLoopbackHost(raw) {
  const host = String(raw ?? '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

const PRIVATE_NAME = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|home\.arpa)$/;

/** The address as a URL, or a Turkish error. Used for the setting and again for every redirect. */
function checkServerUrl(raw, { allowLoopbackHttp = false } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) throw configError('Sunucu adresini yaz (örnek: https://ornek.com/mcp).', 'url');
  let url = null;
  try {
    if (text.length <= LIMITS.url && !/[\s\\\u0000-\u001f]/.test(text)) url = new URL(text);
  } catch {}
  if (!url || !url.hostname) {
    throw configError('Sunucu adresi geçersiz. Örnek: https://ornek.com/mcp', 'url');
  }
  if (url.username || url.password) {
    throw configError(
      'Adresin içine kullanıcı adı veya parola yazılamaz; erişim anahtarı alanını kullan.',
      'url',
    );
  }
  url.hash = '';
  if (url.hostname.endsWith('.')) url.hostname = url.hostname.replace(/\.+$/, '');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (isLoopbackHost(host)) {
    if (allowLoopbackHttp !== true) {
      throw configError(
        'Bu adres kendi bilgisayarını gösteriyor. Kullanmak için yerel HTTP iznini aç.',
        'url',
      );
    }
    if (url.protocol === 'http:' || url.protocol === 'https:') return url;
  }
  if (url.protocol !== 'https:') {
    throw configError(
      'Adres https:// ile başlamalı. http yalnız yerel HTTP izni açıkken 127.0.0.1, [::1] veya localhost için kullanılabilir.',
      'url',
    );
  }
  if (net.isIP(host) ? isPrivateAddress(host) : !host.includes('.') || PRIVATE_NAME.test(host)) {
    throw configError('Özel ağ adresleri kullanılamaz; herkese açık bir https adresi yaz.', 'url');
  }
  return url;
}

/* ---------- Fields ---------- */

const cleanLine = (value, max) =>
  defuse(typeof value === 'string' ? value : '', max * 4)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** One key per name whatever the case, with the Turkish i / I pairs counted as one letter. */
function nameKey(name) {
  return String(name ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/ı/g, 'i')
    .replace(/\s+/g, ' ')
    .trim();
}
const RESERVED = new Set(INTERNAL_SERVER_META.flatMap((meta) => [nameKey(meta.id), nameKey(meta.name)]));
const usableId = (id) =>
  typeof id === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) &&
  !RESERVED.has(nameKey(id));

function cleanName(raw) {
  const name = defuse(typeof raw === 'string' ? raw : '', 400)
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) throw configError('Sunucu için bir ad yaz.', 'name');
  if (name.length > LIMITS.name) {
    throw configError(`Sunucu adı en fazla ${LIMITS.name} karakter olabilir.`, 'name');
  }
  if (RESERVED.has(nameKey(name))) {
    throw configError('Bu ad Charles’ın kendi servisine ait; başka bir ad seç.', 'name');
  }
  return name;
}

const isFullPath = (value) =>
  /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/i.test(value) ||
  (process.platform !== 'win32' && value.startsWith('/'));

function cleanPath(raw, field) {
  let value = typeof raw === 'string' ? raw.trim() : '';
  const quoted = /^"([^"]*)"$/.exec(value);
  if (quoted) value = quoted[1].trim();
  if (value.length > LIMITS.path || /[\u0000-\u001f<>"|?*]/.test(value)) {
    throw configError(
      field === 'command'
        ? 'Komut alanına yalnız program adı veya programın tam yolu yazılabilir; kabuk işaretleri kullanılamaz.'
        : 'Çalışma klasörünün yolu geçersiz.',
      field,
    );
  }
  return value;
}

/** A program name or a full path; never a command line, because nothing goes through a shell. */
function cleanCommand(raw) {
  const command = cleanPath(raw, 'command');
  if (!command) {
    throw configError('Çalıştırılacak programı yaz (örnek: npx veya C:\\Araçlar\\sunucu.exe).', 'command');
  }
  if (isFullPath(command)) return command;
  if (/[\\/]/.test(command)) {
    throw configError('Göreli yol kullanılamaz; programın tam yolunu veya yalnız adını yaz.', 'command');
  }
  if (!/^[\p{L}\p{N}_.+@-]+$/u.test(command)) {
    throw configError(
      'Komut alanına tek bir program adı yaz; parametreleri argüman listesine ayrı ayrı ekle.',
      'command',
    );
  }
  return command;
}

function cleanCwd(raw) {
  const cwd = cleanPath(raw, 'cwd');
  if (cwd && !isFullPath(cwd)) throw configError('Çalışma klasörünün tam yolunu yaz.', 'cwd');
  return cwd;
}

function plainText(value, what, field) {
  if (!['string', 'number', 'boolean'].includes(typeof value)) {
    throw configError(`${what} metin olmalı.`, field);
  }
  const text = String(value);
  if (text.length > LIMITS.text || text.includes('\u0000')) {
    throw configError(`${what} çok uzun veya geçersiz.`, field);
  }
  return text;
}

function cleanArgs(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw configError('Argümanlar bir liste olmalı; her argümanı ayrı satıra yaz.', 'args');
  }
  if (raw.length > LIMITS.args) {
    throw configError(`En fazla ${LIMITS.args} argüman eklenebilir.`, 'args');
  }
  return raw.map((item, index) => plainText(item, `${index + 1}. argüman`, 'args'));
}

function cleanEnvName(raw, field) {
  const name = String(raw ?? '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_.()-]{0,127}$/.test(name) || name === '__proto__') {
    throw configError(`Geçersiz ortam değişkeni adı: “${cleanLine(name, 40)}”.`, field);
  }
  return name;
}

function cleanEnv(raw) {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw configError('Ortam değişkenleri ad ve değer çiftlerinden oluşmalı.', 'env');
  }
  const out = {};
  const seen = new Set();
  for (const [key, value] of Object.entries(raw)) {
    const name = cleanEnvName(key, 'env');
    // Windows does not tell TOKEN from token.
    if (seen.has(name.toUpperCase())) {
      throw configError(`“${name}” ortam değişkeni iki kez yazılmış.`, 'env');
    }
    seen.add(name.toUpperCase());
    out[name] = plainText(value, `“${name}” değeri`, 'env');
  }
  if (seen.size > LIMITS.envNames) throw configError('Çok fazla ortam değişkeni var.', 'env');
  return out;
}

/** The checked program settings of a stdio server; also for values that are not saved yet. */
const cleanStdio = (config) => ({
  command: cleanCommand(config?.command),
  args: cleanArgs(config?.args),
  cwd: cleanCwd(config?.cwd),
  env: cleanEnv(config?.env),
});

const secretEnvInput = (input) => {
  const typed = input.secretEnv ?? {};
  if (typeof typed !== 'object' || Array.isArray(typed)) {
    throw configError('Gizli değişkenler ad ve değer çiftlerinden oluşmalı.', 'secretEnv');
  }
  return new Map(
    Object.entries(typed).map(([key, value]) => {
      const name = cleanEnvName(key, 'secretEnv');
      return [name.toUpperCase(), { name, value }];
    }),
  );
};

/** Which secret variables remain: the listed ones, plus the typed ones, minus those set to null. */
function secretNames(input, previous) {
  const listed = input.secretEnvKeys ?? previous?.secretEnvKeys ?? [];
  if (!Array.isArray(listed)) throw configError('Gizli değişken listesi geçersiz.', 'secretEnv');
  const names = new Map();
  for (const raw of listed) {
    const name = cleanEnvName(raw, 'secretEnv');
    names.set(name.toUpperCase(), name);
  }
  for (const [key, { name, value }] of secretEnvInput(input)) {
    if (value === null) names.delete(key);
    else if (!names.has(key)) names.set(key, name);
  }
  if (names.size > LIMITS.envNames) throw configError('Çok fazla gizli değişken var.', 'secretEnv');
  return [...names.values()];
}

const RESERVED_HEADERS = new Set([
  'accept',
  'accept-encoding',
  'connection',
  'content-encoding',
  'content-length',
  'content-type',
  'expect',
  'host',
  'keep-alive',
  'last-event-id',
  'mcp-protocol-version',
  'mcp-session-id',
  'origin',
  'referer',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
]);

function cleanHeaderName(raw) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) throw configError('Anahtarın gönderileceği başlık adını yaz (örnek: X-API-Key).', 'headerName');
  if (
    !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/.test(name) ||
    RESERVED_HEADERS.has(name.toLowerCase()) ||
    /^proxy-/i.test(name)
  ) {
    throw configError('Bu başlık adı kullanılamaz.', 'headerName');
  }
  return name;
}

function cleanAuthSecret(raw, authType) {
  if (raw === undefined || raw === null) return '';
  let secret = String(raw).trim();
  if (authType === 'bearer') secret = secret.replace(/^Bearer\s+/i, '');
  if (secret.length > LIMITS.text || /[^\u0020-\u007e]/.test(secret)) {
    throw configError(
      'Erişim anahtarında geçersiz karakter var (satır sonu veya Türkçe harf). Anahtarı yeniden kopyala.',
      'authSecret',
    );
  }
  return secret;
}

function cleanTimeout(raw) {
  const value = Math.round(Number(raw));
  if (!raw || !Number.isFinite(value)) return TIMEOUT_MS.fallback;
  return Math.min(TIMEOUT_MS.max, Math.max(TIMEOUT_MS.min, value));
}

const cleanToolNames = (raw) => [
  ...new Set(
    (Array.isArray(raw) ? raw : []).filter(
      (name) => typeof name === 'string' && name && name.length <= LIMITS.toolName,
    ),
  ),
];

/* ---------- Tool descriptions from a server ---------- */

const SCHEMA_TEXT = new Set(['description', 'title', '$comment']);
function cleanSchema(node, depth = 0) {
  if (depth > LIMITS.schemaDepth) throw Error('schema too deep');
  if (Array.isArray(node)) return node.map((item) => cleanSchema(item, depth + 1));
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === '__proto__') continue;
    // Names, enums and defaults stay byte for byte: the server expects them back unchanged.
    out[key] =
      typeof value === 'string' && SCHEMA_TEXT.has(key)
        ? defuse(value, LIMITS.description)
        : cleanSchema(value, depth + 1);
  }
  return out;
}

function cleanTool(raw) {
  const name = typeof raw?.name === 'string' ? raw.name : '';
  if (!name || name.length > LIMITS.toolName || name !== cleanLine(name, LIMITS.toolName)) {
    throw Error('tool name');
  }
  const given = raw.inputSchema ?? {};
  if (typeof given !== 'object' || Array.isArray(given) || (given.type ?? 'object') !== 'object') {
    throw Error('tool schema');
  }
  const inputSchema = { ...cleanSchema(given), type: 'object' };
  if (JSON.stringify(inputSchema).length > LIMITS.schemaChars) throw Error('tool schema size');
  const hints = raw.annotations && typeof raw.annotations === 'object' ? raw.annotations : {};
  const annotations = {};
  for (const key of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
    if (typeof hints[key] === 'boolean') annotations[key] = hints[key];
  }
  const title = cleanLine(hints.title, 120);
  if (title) annotations.title = title;
  const description = defuse(
    typeof raw.description === 'string' ? raw.description : '',
    LIMITS.description,
  ).trim();
  return { name, description, inputSchema, annotations };
}

/**
 * The tools as a server described them, cut down to what Charles uses. These texts reach the
 * model, so hidden characters and fake tags go; a tool that does not fit is left out and counted.
 */
function cleanToolList(list) {
  const tools = [];
  const seen = new Set();
  let size = 0;
  let dropped = 0;
  for (const raw of Array.isArray(list) ? list : []) {
    try {
      const tool = cleanTool(raw);
      size += JSON.stringify(tool).length;
      if (tools.length >= LIMITS.tools || seen.has(tool.name) || size > LIMITS.toolListChars) {
        throw Error('tool list');
      }
      seen.add(tool.name);
      tools.push(tool);
    } catch {
      dropped++;
    }
  }
  return { tools, dropped };
}

/* ---------- Records ---------- */

const timeOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * A checked record. `previous` fills in the fields an update leaves out; `runtime` (the last tool
 * list and error) stays only while the record still points to the same program or address.
 */
function buildRecord(input, { id, previous = null, runtime = previous, secretEnvKeys = [] }) {
  const from = { ...previous };
  for (const [key, value] of Object.entries(input)) if (value !== undefined) from[key] = value;
  if (from.transport !== 'stdio' && from.transport !== 'http') {
    throw configError('Bağlantı türü stdio veya http olmalı.', 'transport');
  }
  const stdio = from.transport === 'stdio';
  const authType = stdio ? 'none' : (from.authType ?? 'none');
  if (!['none', 'bearer', 'header'].includes(authType)) {
    throw configError('Kimlik doğrulama türü geçersiz.', 'authType');
  }
  const allowLoopbackHttp = !stdio && from.allowLoopbackHttp === true;
  const record = {
    id,
    name: cleanName(from.name),
    transport: from.transport,
    enabled: from.enabled === undefined || from.enabled === true,
    ...(stdio ? cleanStdio(from) : { command: '', args: [], cwd: '', env: {} }),
    secretEnvKeys: stdio ? secretEnvKeys : [],
    url: stdio ? '' : checkServerUrl(from.url, { allowLoopbackHttp }).href,
    authType,
    headerName: authType === 'header' ? cleanHeaderName(from.headerName) : '',
    hasAuthSecret: false,
    allowLoopbackHttp,
    timeoutMs: cleanTimeout(from.timeoutMs),
    disabledTools: cleanToolNames(from.disabledTools),
  };
  const secret = new Set(record.secretEnvKeys.map((name) => name.toUpperCase()));
  const both = Object.keys(record.env).find((name) => secret.has(name.toUpperCase()));
  if (both) throw configError(`“${both}” hem düz hem gizli değişken olarak yazılmış.`, 'env');
  record.fingerprint = serverFingerprint(record);
  const kept = runtime?.fingerprint === record.fingerprint ? runtime : null;
  record.toolsCache = !kept ? [] : kept === previous ? kept.toolsCache : cleanToolList(kept.toolsCache).tools;
  record.lastConnectedAt = timeOrNull(kept?.lastConnectedAt);
  record.lastError = cleanLine(kept?.lastError, 500);
  record.lastErrorCode = cleanLine(kept?.lastErrorCode, 60);
  record.createdAt = timeOrNull(runtime?.createdAt) ?? 0;
  record.updatedAt = timeOrNull(runtime?.updatedAt) ?? 0;
  return record;
}

/** Settings of any earlier shape in the current one. Running it twice changes nothing. */
function migrate(raw) {
  const source = Array.isArray(raw) ? { servers: raw } : raw && typeof raw === 'object' ? raw : {};
  return {
    schemaVersion: SCHEMA_VERSION,
    selectionMode: SELECTION_MODES.includes(source.selectionMode)
      ? source.selectionMode
      : DEFAULT_SELECTION_MODE,
    metricsEnabled: source.metricsEnabled !== false,
    servers: (Array.isArray(source.servers) ? source.servers : []).map((server) => {
      if (!server || typeof server !== 'object' || Array.isArray(server) || server.id) return server;
      // The same record always gets the same id, so a second run does not add a copy.
      const { name, transport, command, args, url } = server;
      const basis = stableJson({ name, transport, command, args, url });
      return { ...server, id: 'srv_' + createHash('sha256').update(basis).digest('hex').slice(0, 16) };
    }),
  };
}

const readableSettings = (value) =>
  Array.isArray(value) ||
  Boolean(value && typeof value === 'object' && (value.servers === undefined || Array.isArray(value.servers)));
const readableSecrets = (value) =>
  Boolean(value?.secrets && typeof value.secrets === 'object' && !Array.isArray(value.secrets));

const LOOKS_SECRET = /token|secret|passw|api[_-]?key|credential|private[_-]?key/i;
const sameSite = (a, b) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

class McpServerStore extends EventEmitter {
  /** `encryption` is Electron's safeStorage unless a test passes its own. */
  constructor(directory, encryption = null) {
    super();
    const options = directory && typeof directory === 'object' ? directory : { dir: directory, encryption };
    const dir = options.dir || options.userData;
    if (!dir) throw Error('MCP ayar klasörü verilmedi.');
    this.file = path.join(dir, SERVERS_FILE);
    this.secretsFile = path.join(dir, SECRETS_FILE);
    this.encryption = options.encryption || defaultEncryption();
    this.warnings = [];
    this.records = [];
    // Records that could not be read stay in the file: a mistake in one must not lose its settings.
    this.rejected = [];
    this.secrets = new Map(); // id -> { auth, env: { NAME } }, still encrypted
    this.load();
  }

  /* ---------- Reading ---------- */

  readFile(file, readable) {
    try {
      const { value, warning } = readStore(file, readable);
      if (warning) this.warnings.push(warning);
      return value;
    } catch (error) {
      this.warnings.push(`${path.basename(file)} okunamadı (${error?.code || 'bilinmeyen hata'}).`);
      return null;
    }
  }

  load() {
    for (const [id, entry] of Object.entries(this.readFile(this.secretsFile, readableSecrets)?.secrets || {})) {
      if (!entry || typeof entry !== 'object') continue;
      const env = Object.entries(entry.env && typeof entry.env === 'object' ? entry.env : {});
      this.secrets.set(id, {
        auth: typeof entry.auth === 'string' ? entry.auth : '',
        env: Object.fromEntries(env.filter(([name, value]) => name !== '__proto__' && typeof value === 'string')),
      });
    }
    const settings = migrate(this.readFile(this.file, readableSettings));
    this.selectionMode = settings.selectionMode;
    this.metricsEnabled = settings.metricsEnabled;
    const seen = new Map();
    for (const raw of settings.servers) {
      try {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw configError('Kayıt okunamadı.');
        const text = stableJson(raw);
        if (seen.get(raw.id) === text) continue;
        if (!usableId(raw.id) || seen.has(raw.id)) throw configError('Sunucu kimliği geçersiz veya iki kez var.');
        const record = buildRecord(raw, {
          id: raw.id,
          runtime: raw,
          secretEnvKeys: raw.transport === 'stdio' ? secretNames({ secretEnvKeys: raw.secretEnvKeys }) : [],
        });
        this.checkNameFree(record);
        record.hasAuthSecret = record.authType !== 'none' && Boolean(this.secrets.get(raw.id)?.auth);
        seen.set(raw.id, text);
        this.records.push(deepFreeze(record));
      } catch (error) {
        const label = cleanLine(raw?.name, 60) || cleanLine(raw?.id, 60) || 'adsız kayıt';
        this.warnings.push(`MCP sunucusu “${label}” atlandı: ${cleanLine(error?.message, 200)}`);
        if (raw && typeof raw === 'object') this.rejected.push(raw);
      }
    }
  }

  get servers() {
    return this.records;
  }

  /** The live record (frozen; no secrets in it), or null. */
  getServer(id) {
    return this.records.find((record) => record.id === id) || null;
  }

  /** For the interface: copies without any secret, only whether one is stored. */
  getPublicServers() {
    return this.records.map((record) => structuredClone(record));
  }

  list() {
    return this.getPublicServers();
  }

  snapshot() {
    return {
      schemaVersion: SCHEMA_VERSION,
      selectionMode: this.selectionMode,
      metricsEnabled: this.metricsEnabled,
      secureStorage: this.secureStorageAvailable(),
      warnings: [...this.warnings],
      servers: this.getPublicServers(),
    };
  }

  /* ---------- Secrets ---------- */

  /** Asked every time: Electron only knows the answer after the app is ready. */
  secureStorageAvailable() {
    try {
      return this.encryption?.isEncryptionAvailable?.() === true;
    } catch {
      return false;
    }
  }

  seal(text, field) {
    if (!this.secureStorageAvailable()) throw encryptionError(field);
    return Buffer.from(this.encryption.encryptString(text)).toString('base64');
  }

  open(sealed) {
    if (!sealed || !this.secureStorageAvailable()) return '';
    try {
      return this.encryption.decryptString(Buffer.from(sealed, 'base64')) || '';
    } catch {
      return '';
    }
  }

  /**
   * The readable secrets of one server, for the main process only. `missing` names the ones that
   * are stored but cannot be opened (another Windows account, or the file was lost).
   */
  getSecrets(serverId) {
    const out = { authSecret: '', secretEnv: {}, missing: [] };
    const record = this.getServer(serverId);
    if (!record) return out;
    const entry = this.secrets.get(serverId);
    if (record.hasAuthSecret) {
      out.authSecret = this.open(entry?.auth);
      if (!out.authSecret) out.missing.push('authSecret');
    }
    for (const name of record.secretEnvKeys) {
      const value = this.open(entry?.env?.[name]);
      if (value) out.secretEnv[name] = value;
      else out.missing.push(name);
    }
    return out;
  }

  /* ---------- Changing ---------- */

  checkNameFree(record) {
    const key = nameKey(record.name);
    if (this.records.some((other) => other.id !== record.id && nameKey(other.name) === key)) {
      throw configError(`“${record.name}” adında bir sunucu zaten var.`, 'name');
    }
  }

  /**
   * What saving `input` would give: the record and, for every secret, the new text (`value`) or
   * the stored one (`stored`). An empty secret field means "keep what is stored".
   */
  draft(input, { forTest = false } = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw configError('Sunucu ayarları okunamadı.');
    }
    const given = String(input.id ?? '').trim();
    if (given && !usableId(given)) throw configError('Sunucu kimliği geçersiz.', 'id');
    const previous = given ? this.getServer(given) : null;
    const id = given || 'srv_' + randomUUID().replace(/-/g, '').slice(0, 16);
    const fields = forTest && !cleanLine(input.name, 60) ? { ...input, name: previous?.name || 'Deneme' } : input;
    const stdio = (input.transport ?? previous?.transport) === 'stdio';
    const record = buildRecord(fields, {
      id,
      previous,
      secretEnvKeys: stdio ? secretNames(input, previous) : [],
    });
    if (!forTest) this.checkNameFree(record);

    const notices = [];
    const stored = (previous && this.secrets.get(id)) || { auth: '', env: {} };
    const secrets = { auth: null, env: {} };
    if (record.authType !== 'none') {
      const typed = cleanAuthSecret(input.authSecret, record.authType);
      // A key belongs to the site it was entered for: it never follows the record to another one.
      const moved = previous?.url && !sameSite(previous.url, record.url);
      if (typed) secrets.auth = { value: typed };
      else if (stored.auth && !moved && input.clearAuthSecret !== true) secrets.auth = { stored: stored.auth };
      else if (stored.auth && moved) {
        notices.push('Adres başka bir siteye taşındığı için kayıtlı erişim anahtarı silindi; yeni anahtarı gir.');
      } else notices.push('Erişim anahtarı girilmedi; sunucu bağlantıyı reddedebilir.');
    }
    if (stdio) {
      const typed = secretEnvInput(input);
      const old = new Map(Object.entries(stored.env).map(([name, value]) => [name.toUpperCase(), value]));
      const known = new Set((previous?.secretEnvKeys || []).map((name) => name.toUpperCase()));
      for (const name of record.secretEnvKeys) {
        const key = name.toUpperCase();
        const value = plainText(typed.get(key)?.value ?? '', `“${name}” değeri`, 'secretEnv');
        if (value) secrets.env[name] = { value };
        else if (old.has(key)) secrets.env[name] = { stored: old.get(key) };
        else if (!known.has(key)) throw configError(`“${name}” için gizli değeri gir.`, 'secretEnv');
      }
    }
    record.hasAuthSecret = Boolean(secrets.auth);

    const open = Object.keys(record.env).find((name) => record.env[name] && LOOKS_SECRET.test(name));
    if (open) notices.push(`“${open}” gizli bir değere benziyor; şifreli saklamak için gizli değişken olarak ekle.`);
    if (record.args.some((arg) => sanitizeForDiagnostics(arg).includes('[REDACTED'))) {
      notices.push('Argümanlarda anahtara benzeyen bir değer var; argümanlar şifrelenmez, gizli değişken kullan.');
    }
    if (record.url && [...new URL(record.url).searchParams.keys()].some((key) => /key|token|secret|auth|pass/i.test(key))) {
      notices.push('Adreste anahtara benzeyen bir değer var; adres şifrelenmez, erişim anahtarı alanını kullan.');
    }
    return { record, secrets, notices, previous };
  }

  /** Settings and readable secrets for a connection test of values that are not saved yet. */
  prepareTest(input) {
    const { record, secrets } = this.draft(input, { forTest: true });
    const text = (secret) => (secret ? (secret.value ?? this.open(secret.stored)) : '');
    return {
      config: structuredClone(record),
      secrets: {
        authSecret: text(secrets.auth),
        secretEnv: Object.fromEntries(Object.entries(secrets.env).map(([name, secret]) => [name, text(secret)])),
      },
    };
  }

  /** Adds a server (no id) or updates one. The answer carries `notice`: '' or something to show. */
  saveServer(input) {
    const { record, secrets, notices, previous } = this.draft(input);
    if (!previous && this.records.length >= LIMITS.servers) {
      throw configError(`En fazla ${LIMITS.servers} harici sunucu eklenebilir.`);
    }
    // Encrypted before any file is touched: without Windows encryption nothing at all is saved.
    const sealed = (secret, field) => (!secret ? '' : (secret.stored ?? this.seal(secret.value, field)));
    const entry = {
      auth: sealed(secrets.auth, 'authSecret'),
      env: Object.fromEntries(
        Object.entries(secrets.env).map(([name, secret]) => [name, sealed(secret, 'secretEnv')]),
      ),
    };
    const nextSecrets = new Map(this.secrets);
    if (entry.auth || Object.keys(entry.env).length) nextSecrets.set(record.id, entry);
    else nextSecrets.delete(record.id);
    const now = Date.now();
    record.createdAt = previous?.createdAt || now;
    record.updatedAt = now;
    this.commit({
      records: previous
        ? this.records.map((other) => (other.id === record.id ? deepFreeze(record) : other))
        : [...this.records, deepFreeze(record)],
      rejected: this.rejected.filter((raw) => raw.id !== record.id),
      secrets: nextSecrets,
    });
    this.changed(record.id, 'saved');
    return { ...structuredClone(record), notice: notices.join(' ') };
  }

  /** Removes the server together with all of its secrets, from the backup files too. */
  deleteServer(id) {
    const records = this.records.filter((record) => record.id !== id);
    const rejected = this.rejected.filter((raw) => raw.id !== id);
    const secrets = new Map(this.secrets);
    const hadSecrets = secrets.delete(id);
    if (records.length === this.records.length && rejected.length === this.rejected.length && !hadSecrets) {
      return false;
    }
    this.commit({ records, rejected, secrets, purge: true });
    this.changed(id, 'deleted');
    return true;
  }

  /** Drops the records that could not be read; their warnings do not come back after a restart. */
  clearRejected() {
    if (this.rejected.length) this.commit({ rejected: [], purge: true });
    this.warnings = [];
  }

  setServerEnabled(id, enabled) {
    return this.patch(id, { enabled: enabled === true }, 'saved');
  }

  setToolEnabled(serverId, toolName, enabled) {
    const record = this.getServer(serverId);
    if (!record) throw configError('Sunucu bulunamadı.', 'id');
    const [name] = cleanToolNames([toolName]);
    if (!name) throw configError('Araç adı geçersiz.');
    const disabled = new Set(record.disabledTools);
    if (enabled === false) disabled.add(name);
    else disabled.delete(name);
    return this.patch(serverId, { disabledTools: [...disabled] }, 'saved');
  }

  /** What a connection learned: the tool list, the last success or the last error. Null if gone. */
  updateServerRuntime(id, patch) {
    const record = this.getServer(id);
    if (!record || !patch || typeof patch !== 'object') return null;
    const next = {};
    if (patch.toolsCache !== undefined) {
      const { tools } = cleanToolList(patch.toolsCache);
      if (stableJson(tools) !== stableJson(record.toolsCache)) next.toolsCache = tools;
    }
    if (patch.lastConnectedAt !== undefined) next.lastConnectedAt = timeOrNull(patch.lastConnectedAt);
    if (patch.lastError !== undefined) {
      next.lastError = cleanLine(sanitizeForDiagnostics(String(patch.lastError || '')), 500);
    }
    if (patch.lastErrorCode !== undefined) next.lastErrorCode = cleanLine(patch.lastErrorCode, 60);
    return this.patch(id, next, next.toolsCache ? 'tools' : 'runtime');
  }

  setSelectionMode(mode) {
    if (!SELECTION_MODES.includes(mode)) throw configError('Araç seçim modu geçersiz.', 'selectionMode');
    if (mode !== this.selectionMode) {
      this.commit({ selectionMode: mode });
      this.changed('', 'settings');
    }
    return this.selectionMode;
  }

  setMetricsEnabled(enabled) {
    if ((enabled === true) !== this.metricsEnabled) {
      this.commit({ metricsEnabled: enabled === true });
      this.changed('', 'settings');
    }
    return this.metricsEnabled;
  }

  patch(id, fields, kind) {
    const record = this.getServer(id);
    if (!record) throw configError('Sunucu bulunamadı.', 'id');
    const next = { ...record, ...fields };
    const same = Object.keys(fields).every((key) => stableJson(fields[key]) === stableJson(record[key]));
    if (!same) {
      if (kind === 'saved') next.updatedAt = Date.now();
      deepFreeze(next);
      this.commit({ records: this.records.map((other) => (other.id === id ? next : other)) });
      this.changed(id, kind);
    }
    return structuredClone(this.getServer(id));
  }

  /** Both files first, memory last: what a caller sees is always what the disk holds. */
  commit({
    records = this.records,
    rejected = this.rejected,
    secrets = this.secrets,
    selectionMode = this.selectionMode,
    metricsEnabled = this.metricsEnabled,
    purge = false,
  }) {
    const known = new Set([...records, ...rejected].map((record) => record.id));
    const kept = new Map([...secrets].filter(([id]) => known.has(id)));
    const pack = (map) => ({ schemaVersion: SCHEMA_VERSION, secrets: Object.fromEntries(map) });
    const secretsChanged = stableJson(pack(kept)) !== stableJson(pack(this.secrets));
    // A replaced key must not stay behind in the backup, so this file is always purged.
    if (secretsChanged) writePurged(this.secretsFile, pack(kept));
    const settings = {
      schemaVersion: SCHEMA_VERSION,
      selectionMode,
      metricsEnabled,
      servers: [...records, ...rejected],
    };
    try {
      (purge ? writePurged : writeStore)(this.file, settings);
    } catch (error) {
      if (secretsChanged) {
        try {
          writePurged(this.secretsFile, pack(this.secrets));
        } catch {}
      }
      throw error;
    }
    Object.assign(this, { records, rejected, secrets: kept, selectionMode, metricsEnabled });
  }

  changed(serverId, kind) {
    // The change is saved already; a listener that fails must not make it look refused.
    try {
      this.emit('change', { serverId, kind });
    } catch {}
  }
}

module.exports = {
  McpServerStore,
  LIMITS,
  SECRETS_FILE,
  SERVERS_FILE,
  TIMEOUT_MS,
  checkServerUrl,
  cleanLine,
  cleanStdio,
  cleanToolList,
  configError,
  deepFreeze,
  isFullPath,
  isLoopbackHost,
  isPrivateAddress,
  migrate,
  nameKey,
  usableId,
  writePurged,
};
