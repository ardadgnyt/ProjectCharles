// v1.2.6: who may run which tool. Every call asks here right before it runs, so taking a permission
// back works at once. A tool of an external server never runs before the user has allowed it, and a
// permission belongs to one tool of one server in one project: two servers with a tool of the same
// name never share it.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { readStore, writeStore } = require('../../core/store.cjs');
const { defuse } = require('../../core/untrusted.cjs');
const {
  APPROVAL_DECISIONS,
  ERROR_CODES,
  INTERNAL_SERVERS,
  PERMISSION_LEVELS,
  canonicalToolId,
  sanitizeArgsSummary,
  sanitizeForDiagnostics,
  schemaHash: hashOf,
  stableJson,
} = require('./contracts.cjs');
const { cleanLine, writePurged } = require('./store.cjs');

const SCHEMA_VERSION = 1;
const PERMISSIONS_FILE = 'mcp-permissions.json';
const MAX_ONE_TIME = 200;
const MAX_CARD_ARGS = 4000;

const INTERNAL_IDS = new Set(Object.values(INTERNAL_SERVERS));
const isInternal = (serverId) => INTERNAL_IDS.has(serverId);
// Charles's own tools are allowed everywhere unless the user says otherwise.
const defaultLevel = (serverId) => (isInternal(serverId) ? 'always' : 'ask');
// v1.2.6: a rule for every project (Settings → MCP Servers is not about one project).
const GLOBAL_PROJECT = '*';
const ALLOW_LEVELS = ['session', 'project', 'always'];
const STORED_LEVELS = ['deny', 'ask', 'project', 'always'];
const text = (value) => (value === undefined || value === null ? '' : String(value));

const allowed = (level, decision) => ({ allowed: true, errorCode: '', reason: '', level, decision });
const denied = (errorCode, reason, level = 'ask', decision = 'deny') => ({
  allowed: false,
  errorCode,
  reason,
  level,
  decision,
});

/* ---------- Paths in the arguments ---------- */

const PATH_KEY =
  /(?:paths?|files?|file_?names?|dirs?|director(?:y|ies)|folders?|cwd|root|uri|src|source|dst|target|dest(?:ination)?|dosya|klas[oö]r|yol)$/i;
const TEXT_KEY =
  /^(?:content|contents|text|body|query|prompt|message|description|title|code|(?:old|new)_?(?:string|str|text)|pattern|regex|sql|diff|patch|html|markdown|data|value)$/i;
const FULL_PATH = /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]|file:|~[\\/])/i;

/** "/docs/intro" is an address for most tools; on Windows it is a path only if that folder exists. */
const isWebPath = (value) =>
  process.platform === 'win32' &&
  /^\/[^\\/]/.test(value) &&
  !fs.existsSync(path.resolve('/', value.split(/[\\/]/)[1]));

/** Every string in the arguments that is a path, with relative ones only where the name says so. */
function pathArguments(args) {
  const found = [];
  let left = 2000;
  const walk = (node, key, depth) => {
    if (left-- <= 0 || depth > 8) return;
    if (typeof node === 'string') {
      const value = node.trim();
      if (!value || value.length > 4000 || /[\r\n]/.test(value) || TEXT_KEY.test(key)) return;
      const posix = process.platform !== 'win32' && value.startsWith('/');
      const web = /^[a-z][a-z0-9+.-]+:\/\//i.test(value) && !/^file:/i.test(value);
      const named = PATH_KEY.test(key) && !web && !isWebPath(value);
      if (FULL_PATH.test(value) || posix || named) found.push(value);
    } else if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1);
    } else if (node && typeof node === 'object') {
      for (const [name, value] of Object.entries(node)) walk(value, name, depth + 1);
    }
  };
  walk(args, '', 0);
  return found;
}

/** The absolute form of a path argument, or '' when it cannot be told where it leads. */
function absolutePath(value, base) {
  if (/^file:/i.test(value)) {
    try {
      return fileURLToPath(value);
    } catch {
      return '';
    }
  }
  let target = value;
  // \\?\C:\x is C:\x; \\.\ names a device. Variables are filled in by whoever reads the path.
  const long = /^[\\/]{2}\?[\\/](UNC[\\/])?(.*)$/is.exec(target);
  if (long) target = (long[1] ? '\\\\' : '') + long[2];
  if (/^[\\/]{2}[.?][\\/]/.test(target) || /^(?:%[^%]+%|\$\w|\$\{)/.test(target)) return '';
  // Windows reads ".. " and "..." as ".." in places; no real folder is called that.
  if (/(?:^|[\\/])(?:\.{3,}|\.+ [ .]*)(?=[\\/]|$)/.test(target)) return '';
  if (/^~(?:[\\/]|$)/.test(target)) target = path.join(os.homedir(), target.slice(1));
  return path.resolve(base, target);
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
  );
}

/**
 * Where a path really leads, through symbolic links and Windows junctions. A file that does not
 * exist yet is judged by its nearest existing folder; '' = a link that leads nowhere readable.
 */
function realPlace(target) {
  const missing = [];
  let current = target;
  for (;;) {
    try {
      return path.join(fs.realpathSync(current), ...missing);
    } catch {
      let exists = true;
      try {
        fs.lstatSync(current);
      } catch (error) {
        exists = error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR';
      }
      const parent = path.dirname(current);
      if (exists || parent === current) return '';
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
}

/**
 * Checks every path in the arguments against the folders this chat may use. `outside`: the path
 * itself points elsewhere. `escape`: it looks inside, but a link or junction leads out.
 * Without any folder there is nothing to compare with.
 */
function checkPathBoundary(args, allowedDirs, { projectDir = '', access = '' } = {}) {
  const pass = { ok: true, allowed: true, reason: '', path: '', realPath: '', message: '' };
  const roots = [projectDir, ...(Array.isArray(allowedDirs) ? allowedDirs : [])]
    .filter((dir) => typeof dir === 'string' && path.isAbsolute(dir))
    .map((dir) => path.resolve(dir));
  const fail = (reason, given, realPath = '') => ({
    ok: false,
    allowed: false,
    reason,
    path: given,
    realPath,
    message:
      reason === 'escape'
        ? `“${cleanLine(given, 200)}” bir bağlantı üzerinden izin verilen klasörün dışına çıkıyor.`
        : `“${cleanLine(given, 200)}” izin verilen klasörlerin dışında.`,
  });
  if (!roots.length) {
    if (access === 'full') return pass;
    for (const value of pathArguments(args)) {
      const posixAbs = process.platform !== 'win32' && value.startsWith('/');
      const traversal = /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(value);
      if (FULL_PATH.test(value) || posixAbs || traversal) return fail('outside', value);
    }
    return pass;
  }
  let realRoots = null;
  for (const value of pathArguments(args)) {
    const target = absolutePath(value, roots[0]);
    // First by name only: a network path outside must not even be looked at.
    if (!target || !roots.some((root) => isInside(root, target))) {
      if (access === 'full') continue;
      return fail('outside', value);
    }
    realRoots ||= roots.map(realPlace).filter(Boolean);
    const real = realPlace(target);
    if (!real || !realRoots.some((root) => isInside(root, real))) return fail('escape', value, real);
  }
  return pass;
}

/* ---------- Approval card ---------- */

const SECRET_KEY = /token|secret|passw|api[_-]?key|authorization|cookie|credential/i;

/** The arguments for the card: in full where they fit, so a cut-off command never looks complete. */
function describeArgs(args) {
  let full = '';
  try {
    full = JSON.stringify(args ?? {}, (key, value) => {
      if (key && SECRET_KEY.test(key) && value && ['string', 'object'].includes(typeof value)) {
        return '[REDACTED]';
      }
      return typeof value === 'string' ? sanitizeForDiagnostics(value) : value;
    });
  } catch {}
  if (full && full.length <= MAX_CARD_ARGS) return { argsSummary: defuse(full), argsTruncated: false };
  return { argsSummary: defuse(sanitizeArgsSummary(args, MAX_CARD_ARGS)), argsTruncated: true };
}

/** What an approval was given for. If any of it differs later, the approval is worth nothing. */
function frozenFingerprint(req) {
  return Object.freeze({
    serverFingerprint: text(req.serverFingerprint),
    schemaHash: text(req.schemaHash),
    argsHash: text(req.argsHash),
    argsContent: hashOf(req.args),
    chatId: text(req.chatId),
    turnId: text(req.turnId),
    serverId: text(req.serverId),
    toolName: text(req.toolName),
  });
}

const CHANGED = {
  serverFingerprint: 'Sunucu ayarları onaydan sonra değişti; araç çalıştırılmadı.',
  schemaHash: 'Araç tanımı onaydan sonra değişti; araç çalıştırılmadı.',
  argsHash: 'Araç parametreleri onaydan sonra değişti; araç çalıştırılmadı.',
  argsContent: 'Araç parametreleri onaydan sonra değişti; araç çalıştırılmadı.',
};
function differs(before, after) {
  const key = Object.keys(before).find((name) => before[name] !== after[name]);
  return key ? CHANGED[key] || 'Onay başka bir çağrıya ait; araç çalıştırılmadı.' : '';
}

const ruleKey = (projectKey, serverId, toolName) => stableJson([projectKey, serverId, toolName]);
const grantKey = (chatId, serverId, toolName) => `${chatId}::${serverId}::${toolName}`;
const readable = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.rules));

class ToolPermissionManager {
  /**
   * `onApprovalRequest(card)` shows the question; the answer comes back through replyApproval.
   * It may return false when there is no window to show it in: the call then ends at once.
   * `onApprovalSettled({ callId, chatId, decision })` says that a card can be taken away.
   * `currentTool(serverId, toolName)` gives `{ serverFingerprint, schemaHash }` as it is now, or
   * null when the external tool is gone.
   */
  constructor(directory, options = {}) {
    const given = directory && typeof directory === 'object' ? directory : { ...options, dir: directory };
    const dir = given.dir || given.userData;
    if (!dir) throw Error('MCP izin klasörü verilmedi.');
    this.file = path.join(dir, PERMISSIONS_FILE);
    this.onApprovalRequest = given.onApprovalRequest || null;
    this.onApprovalSettled = given.onApprovalSettled || null;
    this.currentTool = given.currentTool || null;
    this.now = given.now || Date.now;
    this.version = 1;
    this.warnings = [];
    this.rules = new Map(); // kept on disk; only what differs from the default
    this.sessionGrants = new Map(); // `${chatId}::${serverId}::${toolName}`, gone with the app
    this.pending = new Map(); // card id -> waiting call
    this.oneTime = new Map(); // call id -> what "once" was given for, used up by the next recheck
    this.load();
  }

  load() {
    let value = null;
    try {
      const result = readStore(this.file, readable);
      value = result.value;
      if (result.warning) this.warnings.push(result.warning);
    } catch (error) {
      this.warnings.push(`${PERMISSIONS_FILE} okunamadı (${error?.code || 'bilinmeyen hata'}).`);
    }
    for (const raw of value?.rules || []) {
      const { projectKey, serverId, toolName, level } = raw || {};
      const valid =
        typeof projectKey === 'string' &&
        typeof serverId === 'string' &&
        typeof toolName === 'string' &&
        serverId &&
        toolName &&
        STORED_LEVELS.includes(level);
      if (!valid) {
        this.warnings.push('Okunamayan bir araç izni atlandı; bu araç için yeniden sorulacak.');
        continue;
      }
      const key = ruleKey(projectKey, serverId, toolName);
      if (this.rules.get(key)?.level === 'deny') continue;
      this.rules.set(key, {
        projectKey,
        serverId,
        toolName,
        level,
        serverFingerprint: text(raw.serverFingerprint),
        schemaHash: text(raw.schemaHash),
        updatedAt: Number(raw.updatedAt) || 0,
      });
    }
  }

  /** `purge`: a permission was taken back, so the backup file must not bring it back either. */
  save(purge = false) {
    const value = { schemaVersion: SCHEMA_VERSION, rules: [...this.rules.values()] };
    (purge ? writePurged : writeStore)(this.file, value);
  }

  getVersion() {
    return this.version;
  }

  /* ---------- Levels ---------- */

  sessionGrant({ chatId, serverId, toolName }) {
    if (!chatId) return null;
    const grant = this.sessionGrants.get(grantKey(chatId, serverId, toolName));
    // The parts are compared too: an id that contains "::" must not match another tool's key.
    return grant && grant.chatId === chatId && grant.serverId === serverId && grant.toolName === toolName
      ? grant
      : null;
  }

  /** The project's own rule for a tool, else the rule for every project. */
  ruleFor(projectKey, serverId, toolName) {
    return (
      this.rules.get(ruleKey(text(projectKey), serverId, toolName)) ||
      this.rules.get(ruleKey(GLOBAL_PROJECT, serverId, toolName)) ||
      null
    );
  }

  /** 'deny' | 'ask' | 'session' | 'project' | 'always' for one tool, as it stands right now. */
  getLevel(query = {}) {
    const serverId = text(query.serverId);
    const toolName = text(query.toolName);
    const rule = this.ruleFor(text(query.projectKey), serverId, toolName);
    const grant = this.sessionGrant({ chatId: text(query.chatId), serverId, toolName });
    if (rule?.level === 'deny' || grant?.level === 'deny') return 'deny';
    if (!rule && !grant) return defaultLevel(serverId);
    // Allowed was the tool as it was then: a server that now points elsewhere, or a tool with
    // other parameters, has to be asked about again.
    const same = (entry) =>
      isInternal(serverId) ||
      ['serverFingerprint', 'schemaHash'].every(
        (key) => !entry[key] || !text(query[key]) || entry[key] === text(query[key]),
      );
    if (grant && same(grant)) return grant.level;
    if (rule && same(rule) && grant?.level !== 'ask') return rule.level;
    return 'ask';
  }

  isToolDenied(query) {
    return this.getLevel(query) === 'deny';
  }

  /**
   * Sets the level of one tool and returns the level that now applies. In a temporary chat nothing
   * goes to disk: 'project' becomes 'session' and every choice ends with the chat.
   * `global` (Settings) and 'always' set the tool for every project and replace the project rules.
   */
  setLevel({ projectKey, serverId, toolName, level, chatId, temporary, serverFingerprint, schemaHash, global } = {}) {
    if (!PERMISSION_LEVELS.includes(level)) throw Error('İzin düzeyi geçersiz.');
    const isGlobal = level === 'always' || (global === true && level !== 'session');
    if (isGlobal) temporary = false;
    if (isGlobal && level === 'project') level = 'always';
    const entry = {
      projectKey: isGlobal ? GLOBAL_PROJECT : text(projectKey),
      serverId: text(serverId),
      toolName: text(toolName),
    };
    const chat = text(chatId);
    if (!entry.serverId || !entry.toolName) throw Error('İzin verilecek araç belirtilmedi.');
    if (!chat && (temporary || level === 'session')) {
      throw Error('Sohbet belli olmadan yalnız o sohbete ait izin verilemez.');
    }
    const live = serverFingerprint || schemaHash ? null : this.liveTool(entry);
    const stamped = {
      ...entry,
      serverFingerprint: text(serverFingerprint || live?.serverFingerprint),
      schemaHash: text(schemaHash || live?.schemaHash),
      updatedAt: this.now(),
    };
    const key = ruleKey(entry.projectKey, entry.serverId, entry.toolName);
    const session = grantKey(chat, entry.serverId, entry.toolName);
    let failure = null;
    if (temporary) {
      const kept = level === 'project' ? 'session' : level;
      this.sessionGrants.set(session, { ...stamped, chatId: chat, level: kept });
    } else {
      // The new choice replaces what this project's chats were given for the tool before.
      for (const [id, grant] of this.sessionGrants) {
        const sameTool = grant.serverId === entry.serverId && grant.toolName === entry.toolName;
        if (sameTool && (isGlobal || grant.projectKey === entry.projectKey || grant.chatId === chat)) {
          this.sessionGrants.delete(id);
        }
      }
      // A choice for every project replaces what single projects were given for the tool.
      const replaced = [];
      if (isGlobal) {
        for (const [id, rule] of this.rules) {
          if (id !== key && rule.serverId === entry.serverId && rule.toolName === entry.toolName) {
            replaced.push([id, rule]);
            this.rules.delete(id);
          }
        }
      }
      const before = this.rules.get(key);
      if (level === 'session') {
        this.rules.delete(key);
        this.sessionGrants.set(session, { ...stamped, chatId: chat, level });
      } else if (level === defaultLevel(entry.serverId)) this.rules.delete(key);
      else this.rules.set(key, { ...stamped, level });
      if (before || this.rules.has(key) || replaced.length) {
        const allows = level === 'project' || level === 'always';
        try {
          this.save(!allows);
        } catch (error) {
          // What was not written must not stay allowed; a refusal holds at least until the app ends.
          failure = error;
          if (allows && before) this.rules.set(key, before);
          else if (allows) this.rules.delete(key);
          if (allows) for (const [id, rule] of replaced) if (rule.level !== 'project' && rule.level !== 'always') this.rules.set(id, rule);
        }
      }
    }
    this.version++;
    if (level === 'deny' || level === 'ask') this.dropOneTime(entry);
    if (level === 'deny') {
      this.settleWhere(
        ({ req }) =>
          text(req.serverId) === entry.serverId &&
          text(req.toolName) === entry.toolName &&
          (temporary ? text(req.chatId) === chat : isGlobal || text(req.projectKey) === entry.projectKey),
        'revoked',
      );
    }
    if (failure) throw failure;
    return this.getLevel({ ...stamped, chatId: chat });
  }

  /**
   * Takes back every permission of a server in all projects and chats. Blocked tools stay blocked;
   * `forget` drops those too (the server was deleted).
   */
  revokeServer(serverId, { forget = false } = {}) {
    const id = text(serverId);
    let onDisk = false;
    for (const [key, rule] of this.rules) {
      if (rule.serverId !== id || (rule.level === 'deny' && !forget)) continue;
      this.rules.delete(key);
      onDisk = true;
    }
    for (const [key, grant] of this.sessionGrants) {
      if (grant.serverId === id && (grant.level !== 'deny' || forget)) this.sessionGrants.delete(key);
    }
    this.dropOneTime({ serverId: id });
    this.version++;
    this.settleWhere(({ req }) => text(req.serverId) === id, 'revoked');
    if (onDisk) this.save(true);
  }

  /** Ends what was allowed only for this chat, and its open questions. */
  clearSession(chatId) {
    const chat = text(chatId);
    let changed = false;
    for (const [key, grant] of this.sessionGrants) {
      if (grant.chatId === chat) changed = this.sessionGrants.delete(key) || changed;
    }
    for (const [callId, given] of this.oneTime) {
      if (given.some((frozen) => frozen.chatId === chat)) this.oneTime.delete(callId);
    }
    if (changed) this.version++;
    this.settleWhere(({ req }) => text(req.chatId) === chat, 'dismissed');
  }

  /** The levels to show for a project and chat; a tool that is not listed has its default. */
  resolveSnapshot({ projectKey, chatId } = {}) {
    const project = text(projectKey);
    const chat = text(chatId);
    const rows = new Map();
    const add = ({ serverId, toolName }, source) => {
      // With the tool as it is now, so a permission that no longer fits is shown as 'ask'.
      const { serverFingerprint, schemaHash } = this.liveTool({ serverId, toolName }) || {};
      const query = { projectKey: project, chatId: chat, serverId, toolName, serverFingerprint, schemaHash };
      const level = this.getLevel(query);
      rows.set(canonicalToolId(serverId, toolName), { serverId, toolName, level, source });
    };
    for (const rule of this.rules.values()) if (rule.projectKey === GLOBAL_PROJECT) add(rule, 'global');
    for (const rule of this.rules.values()) if (rule.projectKey === project) add(rule, 'project');
    for (const grant of this.sessionGrants.values()) if (chat && grant.chatId === chat) add(grant, 'session');
    return {
      version: this.version,
      defaults: { external: 'ask', builtin: 'always' },
      rows: [...rows.values()],
      levels: Object.fromEntries([...rows].map(([id, row]) => [id, row.level])),
    };
  }

  /* ---------- One call ---------- */

  /** The external tool as it is now; undefined = nobody can tell, null = it is gone. */
  liveTool({ serverId, toolName }) {
    if (typeof this.currentTool !== 'function' || isInternal(serverId)) return undefined;
    try {
      return this.currentTool(serverId, toolName) || null;
    } catch {
      return null;
    }
  }

  /** Reasons that no approval can lift, or null. */
  refusal(req, level) {
    const { PERMISSION_DENIED, APPROVAL_CANCELLED } = ERROR_CODES;
    const serverId = text(req.serverId);
    if (!serverId || !text(req.toolName)) return denied(PERMISSION_DENIED, 'Araç belirtilmedi.', level);
    if (req.signal?.aborted) {
      return denied(APPROVAL_CANCELLED, 'İstek durduruldu; araç çalıştırılmadı.', level, 'dismissed');
    }
    // Only the id decides who is internal: a caller's `builtin` flag alone proves nothing.
    const internal = isInternal(serverId);
    if (req.untrusted === true && (!internal || req.sideEffectClass !== 'read')) {
      return denied(
        PERMISSION_DENIED,
        'Dışarıdan gelen içerik işlenirken harici, yazan veya komut çalıştıran araçlar kullanılamaz.',
        level,
      );
    }
    if (level === 'deny') return denied(PERMISSION_DENIED, 'Bu araç engellendi.', level);
    if (Number(req.depth) > 0) {
      if (!internal && req.sideEffectClass === 'command') {
        return denied(PERMISSION_DENIED, 'Alt ajanlar harici komut araçlarını çalıştıramaz.', level);
      }
      if (level === 'ask') {
        return denied(
          PERMISSION_DENIED,
          'Bu araç onay istiyor; alt ajan onay isteyemez. Aracı ana görev kullanabilir veya kullanıcı önce izin verebilir.',
          level,
        );
      }
    }
    const place = checkPathBoundary(req.args, req.allowedDirs, {
      projectDir: text(req.projectDir),
      access: req.access,
    });
    return place.ok ? null : denied(PERMISSION_DENIED, place.message, level);
  }

  /** '' while the external tool is still the one the request speaks of. */
  toolChanged(req) {
    const live = this.liveTool({ serverId: text(req.serverId), toolName: text(req.toolName) });
    if (live === undefined) return '';
    if (!live) return 'Araç artık kullanılamıyor; sunucu kapatılmış veya araç kaldırılmış.';
    const key = ['serverFingerprint', 'schemaHash'].find(
      (name) => text(live[name]) && text(req[name]) && text(live[name]) !== text(req[name]),
    );
    return key ? CHANGED[key] : '';
  }

  /** May this call run? Waits for the user's answer when the tool has to be asked about. */
  async authorize(req = {}) {
    const level = this.getLevel(req);
    const refused = this.refusal(req, level);
    if (refused) return refused;
    const changed = this.toolChanged(req);
    if (changed) return denied(ERROR_CODES.PERMISSION_DENIED, changed, level);
    if (level === 'ask') return this.requestApproval(req);
    this.bind(req);
    return allowed(level, level);
  }

  /** A permission set without the tool's fingerprint takes the one of the first call it allows. */
  bind(req) {
    const serverId = text(req.serverId);
    const toolName = text(req.toolName);
    if (isInternal(serverId)) return;
    const rule = this.ruleFor(text(req.projectKey), serverId, toolName);
    const grant = this.sessionGrant({ chatId: text(req.chatId), serverId, toolName });
    for (const entry of [grant, rule]) {
      if (!entry || !ALLOW_LEVELS.includes(entry.level)) continue;
      const missing = ['serverFingerprint', 'schemaHash'].filter((key) => !entry[key] && text(req[key]));
      if (!missing.length) continue;
      for (const key of missing) entry[key] = text(req[key]);
      if (entry !== rule) continue;
      try {
        this.save();
      } catch {}
    }
  }

  /**
   * The last look before the tool starts, after any waiting in a queue. An answer of "once" is used
   * up here and only fits the very call it was given for.
   */
  recheckBeforeExecute(req = {}) {
    const given = this.oneTime.get(text(req.callId)) || [];
    this.oneTime.delete(text(req.callId));
    const level = this.getLevel(req);
    const refused = this.refusal(req, level);
    if (refused) return refused;
    const changed = this.toolChanged(req);
    if (changed) return denied(ERROR_CODES.PERMISSION_DENIED, changed, level);
    if (level !== 'ask') return allowed(level, level);
    const now = frozenFingerprint(req);
    const reasons = given.map((frozen) => differs(frozen, now));
    if (reasons.includes('')) return allowed('ask', 'once');
    return denied(
      ERROR_CODES.PERMISSION_DENIED,
      reasons[0] || 'Bu çağrı için geçerli bir onay yok; araç çalıştırılmadı.',
      level,
    );
  }

  dropOneTime({ serverId, toolName }) {
    for (const [callId, given] of this.oneTime) {
      const hit = given.some(
        (frozen) => frozen.serverId === serverId && (!toolName || frozen.toolName === toolName),
      );
      if (hit) this.oneTime.delete(callId);
    }
  }

  /* ---------- Asking the user ---------- */

  /** Shows the card and waits. Ends with the answer, or when the card or the turn is closed. */
  requestApproval(req) {
    if (typeof this.onApprovalRequest !== 'function') {
      return Promise.resolve(
        denied(ERROR_CODES.PERMISSION_DENIED, 'Bu araç onay istiyor ama onay sorulamıyor; araç çalıştırılmadı.'),
      );
    }
    let id = text(req.callId) || randomUUID();
    if (this.pending.has(id)) id = randomUUID();
    const temporary = req.temporary === true;
    const card = Object.freeze({
      callId: id,
      chatId: text(req.chatId),
      turnId: text(req.turnId),
      provider: cleanLine(text(req.provider), 60),
      agentRole: cleanLine(text(req.agentRole), 80),
      serverId: text(req.serverId),
      serverName: cleanLine(text(req.serverName), 80) || text(req.serverId),
      toolName: cleanLine(text(req.toolName), 128),
      sideEffectClass: text(req.sideEffectClass) || 'network',
      ...describeArgs(req.args),
      projectKey: text(req.projectKey),
      temporary,
      createdAt: this.now(),
      decisions: APPROVAL_DECISIONS.filter(
        (decision) => !(temporary && decision === 'project') && (text(req.chatId) || decision !== 'session'),
      ),
    });
    return new Promise((resolve) => {
      const onAbort = () => this.settle(id, 'dismissed');
      this.pending.set(id, { card, req, frozenFingerprint: frozenFingerprint(req), onAbort, resolve });
      req.signal?.addEventListener?.('abort', onAbort, { once: true });
      const close = () => this.settle(id, 'dismissed');
      try {
        const shown = this.onApprovalRequest(card);
        if (shown === false) close();
        else if (typeof shown?.then === 'function') shown.then((value) => value === false && close(), close);
      } catch {
        close();
      }
    });
  }

  /** The cards still waiting, for a window that was loaded again. */
  pendingApprovals() {
    return [...this.pending.values()].map(({ card }) => card);
  }

  /** The user's answer. False when nothing waits for it any more: a late answer starts nothing. */
  replyApproval(callId, decision) {
    if (!APPROVAL_DECISIONS.includes(decision)) return false;
    return this.settle(text(callId), decision);
  }

  /** The card was closed without an answer. */
  dismiss(callId) {
    return this.settle(text(callId), 'dismissed');
  }

  settleWhere(matches, decision) {
    for (const [id, waiting] of [...this.pending]) if (matches(waiting)) this.settle(id, decision);
  }

  settle(id, decision) {
    const waiting = this.pending.get(id);
    if (!waiting) return false;
    this.pending.delete(id); // first of all: a second answer must find nothing
    waiting.req.signal?.removeEventListener?.('abort', waiting.onAbort);
    const result = this.conclude(waiting, decision);
    try {
      this.onApprovalSettled?.({ callId: id, chatId: waiting.card.chatId, decision: result.decision });
    } catch {}
    waiting.resolve(result);
    return true;
  }

  /** What an answer means for the waiting call, checked against how things are now. */
  conclude({ req, frozenFingerprint: frozen }, decision) {
    const { PERMISSION_DENIED, APPROVAL_CANCELLED } = ERROR_CODES;
    if (decision === 'dismissed' || req.signal?.aborted) {
      return denied(APPROVAL_CANCELLED, 'Onay verilmeden kapatıldı; araç çalıştırılmadı.', 'ask', 'dismissed');
    }
    if (decision === 'revoked') {
      return denied(PERMISSION_DENIED, 'İzin bu sırada geri alındı; araç çalıştırılmadı.', 'ask', 'revoked');
    }
    if (decision === 'deny') return denied(PERMISSION_DENIED, 'Kullanıcı bu araç çağrısını reddetti.');
    const change = {
      projectKey: req.projectKey,
      serverId: frozen.serverId,
      toolName: frozen.toolName,
      chatId: frozen.chatId,
      temporary: req.temporary === true,
      serverFingerprint: frozen.serverFingerprint,
      schemaHash: frozen.schemaHash,
    };
    if (decision === 'block') {
      try {
        this.setLevel({ ...change, temporary: change.temporary && Boolean(frozen.chatId), level: 'deny' });
      } catch {}
      return denied(PERMISSION_DENIED, 'Kullanıcı bu aracı engelledi.', 'deny', 'block');
    }
    const reason = differs(frozen, frozenFingerprint(req)) || this.toolChanged(req);
    if (reason) return denied(PERMISSION_DENIED, reason);
    const refused = this.refusal(req, this.getLevel(req));
    if (refused) return refused;
    if (decision !== 'once') {
      try {
        const level = this.setLevel({ ...change, level: decision });
        if (ALLOW_LEVELS.includes(level)) return allowed(level, level);
      } catch {}
      // It could not be stored (no chat, disk full): the answer still counts for this one call.
    }
    const callId = text(req.callId);
    this.oneTime.set(callId, [...(this.oneTime.get(callId) || []), frozen]);
    while (this.oneTime.size > MAX_ONE_TIME) this.oneTime.delete(this.oneTime.keys().next().value);
    return allowed('ask', 'once');
  }
}

module.exports = { ToolPermissionManager, PERMISSIONS_FILE, GLOBAL_PROJECT, checkPathBoundary };
