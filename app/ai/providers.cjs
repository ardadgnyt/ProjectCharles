// Gemini (Antigravity), Claude Code, Cursor and (v0.8.0) Abacus AI CLIs: login, auth checks, chat answers, quotas.
const fs = require('node:fs'),
  path = require('node:path'),
  { spawn, execFile } = require('node:child_process'),
  { randomUUID } = require('node:crypto');
const { ClaudeUsage } = require('../usage/claude-usage.cjs');
const { normalizeAgyEvent, launchPlan, claudeItems, extractClaudeCommentary, agyItems, extractAgyCommentary, appendAgyDelta, mergeAgyItem } = require('./provider-tools.cjs');
const MAX_WORK_MS = 6 * 60 * 60 * 1000; // v1.1.8: a run that keeps reporting steps may take this long
const { ASK_FORMAT } = require('../core/ask-format.cjs');
const abacus = require('./abacus.cjs');
const imagesKit = require('./provider-images.cjs');
const drawing = require('./provider-drawing.cjs');
const { Evren } = require('./evren.cjs');
// v1.2.4: uncensored local models on this computer (llama.cpp), downloaded only when asked for
const { LocalModels } = require('./local-models.cjs');
// v0.9.27: GitHub Copilot through its own command line tool (cli-kits.cjs)
const { KITS } = require('./cli-kits.cjs');
// v1.1.2: Agent-controlled subagent tools (native HTTP function calls for EVREN + loopback MCP for CLIs)
const { SubagentMcpServer } = require('./subagent-mcp.cjs');
const { SUBAGENT_TOOL_INSTRUCTION, executeSubagentTool, mcpWaitSlice, batchReply } = require('./subagent-tool.cjs');
const { ERROR_CODES, INTERNAL_SERVERS, PROVIDER_CAPABILITIES, estimateSchemaTokens } = require('./mcp/contracts.cjs');
const { authorizeTimed, statusOf, textTokens } = require('./mcp/metrics.cjs');
const webTools = require('./web-tools.cjs');
const KIT_IDS = Object.keys(KITS);
// v0.8.0: every provider Charles can sign in to besides GPT
// v0.9.6: EVREN - an OpenAI-compatible HTTP API reached with the user's own API key.
const PROVIDERS = ['gemini', 'claude', 'cursor', 'abacus', 'evren', ...KIT_IDS, 'local'];
// Runs a CLI in a worker thread; resolves { error, out, err } like execFile's callback.
function runOffThread(exe, args, options) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    try {
      const { Worker } = require('node:worker_threads');
      const worker = new Worker(path.join(__dirname, 'probe-worker.cjs'), {
        workerData: { exe, args, options },
      });
      worker.once('message', (m) => {
        finish(m);
        void worker.terminate();
      });
      worker.once('error', (e) => finish({ error: { message: e.message }, out: '', err: '' }));
      worker.once('exit', () => finish({ error: { message: 'worker exited' }, out: '', err: '' }));
    } catch (e) {
      finish({ error: { message: e.message }, out: '', err: '' });
    }
  });
}
/** The answer of a Cursor run and its conversation ('' = it named none), or null when it is no usable answer. */
function cursorResult(stdout) {
  try {
    const r = JSON.parse(stdout);
    if (!r || r.error || r.is_error || typeof r.result !== 'string') return null;
    return { result: r.result, session: /^[A-Za-z0-9-]{8,80}$/.test(r.session_id || '') ? r.session_id : '' };
  } catch {
    return null;
  }
}
/** v1.2.4: why a run stops when it only restarts with an extra instruction (subagent-tool.cjs steered). */
const steerReason = () => Object.assign(Error('Ek talimat'), { name: 'AbortError', steer: true });
// Account checks are re-run in the background at most this often.
const AUTH_TTL = 10 * 60 * 1000;
/**
 * v1.2.4: how long a CLI may wait for one call to Charles' own server. A wait for subagents ends when they do
 * (subagent-tool.cjs), so this is only the longest a run may take. Without it agy gives up after 3 minutes and
 * Copilot after 1; Claude Code reads it from its environment (subscriptionEnv).
 */
const MCP_CALL_MS = MAX_WORK_MS;
// v1.2.4: Antigravity had a "Pro" and a "Flash" row here, each tied to one model written in the code. The list
// of the account is read again at every start, but these two were always added to it, also after Google had
// taken both models away. Only "Otomatik" and what the account really lists are left.
const MODELS = [
  ['cursor:auto', 'Cursor · Auto'],
  ['gemini:auto', 'Antigravity · Otomatik'],
  ['claude:sonnet', 'Claude · Sonnet'],
  ['claude:opus', 'Claude · Opus'],
  ['claude:haiku', 'Claude · Haiku'],
];
// v0.9.8: when Anthropic's model list cannot be read (the subscription's sign-in token does not
// always open /v1/models), the Claude menu shows the current models by version instead of the
// bare "Opus / Sonnet / Haiku" aliases, which did not say whether 5 or 5.5 answers.
const CLAUDE_FALLBACK = [
  ['claude-opus-5-5', 'Opus 5.5'],
  ['claude-opus-5', 'Opus 5'],
  ['claude-opus-4-8', 'Opus 4.8'],
  ['claude-opus-4-7', 'Opus 4.7'],
  ['claude-opus-4-6', 'Opus 4.6'],
  ['claude-3-opus-20240229', 'Opus 3'],
  ['claude-sonnet-5-5', 'Sonnet 5.5'],
  ['claude-sonnet-5', 'Sonnet 5'],
  ['claude-sonnet-4-6', 'Sonnet 4.6'],
  ['claude-haiku-5-5', 'Haiku 5.5'],
  ['claude-haiku-4-5', 'Haiku 4.5'],
];
// v0.7.3: Cursor's own models (Composer, Grok) next to Auto. The list comes from the signed-in
// account (`cursor-agent models`); only the Composer and Grok families are offered.
const CURSOR_FALLBACK = [['composer-2.5', 'Composer 2.5']];
const stripAnsi = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '');
function parseGeminiModels(text) {
  const seen = new Set(), models = [];
  for (const line of stripAnsi(text).split(/\r?\n/)) {
    // v0.9.6: every model the Antigravity account lists (its Claude and GPT-OSS models too)
    // (an id always has a hyphen: "Fetching available models..." is not a model)
    const match = line.trim().match(/^([a-z0-9][a-z0-9._]*-[a-z0-9._-]{1,80})\s+([^\x00-\x1f]{1,120})$/i);
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    models.push([match[1], match[2].trim()]);
    if (models.length === 100) break;
  }
  return models;
}
function prettyCursorName(id) {
  return id
    .split('-')
    .map((w) => (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/^Grok (\d)/, 'Grok $1');
}
/** `cursor-agent models` output → [[id, name]] for the Composer and Grok models. */
function parseCursorModels(text) {
  const out = [];
  const seen = new Set();
  for (const raw of stripAnsi(text).split(/\r?\n/)) {
    const line = raw.replace(/^[\s*•>\-–]+/, '').trim();
    const m = line.match(/^([a-z0-9][a-z0-9._-]*)(?:\s+[-–—:|]\s+(.+?))?\s*$/i);
    if (!m) continue;
    const id = m[1].toLowerCase();
    // v0.9.6: every model the Cursor account lists, not only Composer and Grok
    if (seen.has(id) || /^(auto|available|models?|loading|tip|usage)$/.test(id)) continue;
    seen.add(id);
    const name = String(m[2] || '')
      .replace(/\s*\((?:current|default|selected)[^)]*\)\s*/gi, ' ')
      .trim();
    out.push([id, name || prettyCursorName(id)]);
    if (out.length >= 120) break;
  }
  return out;
}
// v0.9.6: the effort levels each provider side offers (the panel next to the model picker).
// Every side keeps its own vocabulary and the rows print it as-is in every UI language —
// a level called "xLow" reads "xLow", not a translation of it. A model with no levels (the
// "Auto" rows, Cursor's Composer, Abacus AI) keeps "Otomatik" and the panel is locked.
// GPT is not here: Codex lists each model's own levels (app/ai/agent.cjs → models()).
const EFFORT_LEVELS = {
  gemini: [
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High'],
  ],
  // Claude Code's own --effort values (claude --help: low, medium, high, xhigh, max)
  claude: [
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High'],
    ['xhigh', 'Extra High'],
    ['max', 'Max'],
  ],
  cursor: [
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High'],
    ['xhigh', 'Extra High'],
  ],
  evren: [
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High'],
  ],
};
// Providers that take the level as a request parameter (the model id stays as it is). The
// others carry the level inside the model id itself ("gemini-4-argon-high", "grok-4.7-xhigh").
const EFFORT_BY_PARAM = new Set(['claude', 'evren', 'copilot', 'local']);
// Models that take no level even though their provider does: Claude Haiku and the Claude
// models before Opus/Sonnet 4.5 have no effort setting.
const NO_EFFORT = new Set(['claude:haiku']);
function noEffort(key) {
  if (NO_EFFORT.has(key)) return true;
  if (/^claude:claude-\d/.test(key)) return true; // Claude 3.x ids ("claude-3-opus-…")
  const m = /^claude:claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d))?(?:-|$)/.exec(key);
  if (!m) return false;
  if (m[1] === 'haiku') return true;
  if (m[1] === 'fable') return false;
  const version = Number(m[2]) + (m[3] ? Number(m[3]) / 10 : 0);
  return version < 4.5;
}
const EFFORT_RE = /-(low|medium|high|extra[-_]?high|xhigh|max|ultra|minimal)(-fast)?$/i;
const EFFORT_WORDS =
  '(?:low|medium|high|extra\\s*high|xhigh|max|ultra|minimal|d[uü]ş[uü]k|orta|y[uü]ksek|çok\\s*y[uü]ksek|maksimum)';
/** Splits "gemini-4-argon-high" into its model and its effort; a model without one is all model. */
function splitEffort(id) {
  const text = String(id || '');
  const m = EFFORT_RE.exec(text);
  if (!m) return { base: text, effort: null };
  // v0.9.6: Cursor's "-fast" variants are their own model ("grok-4.7-fast") with the same levels
  return { base: text.slice(0, m.index) + (m[2] || '').toLowerCase(), effort: m[1].toLowerCase().replace(/_/g, '-') };
}
/** The row label of one level: the provider's own spelling ("xLow" stays "xLow"). */
function effortLabel(provider, value) {
  const hit = (EFFORT_LEVELS[provider] || []).find(([key]) => key === value);
  return hit ? hit[1] : String(value || '');
}
/** Where one level sits in its provider's set (an unknown value sorts last). */
function effortOrder(provider, value) {
  const i = (EFFORT_LEVELS[provider] || []).findIndex(([key]) => key === value);
  return i < 0 ? 99 : i;
}
/** "Gemini 4 Argon (High)" -> "Gemini 4 Argon": the level lives in the effort panel now. */
function stripEffortName(name) {
  return String(name || '')
    .replace(new RegExp(`\\s*[([]\\s*${EFFORT_WORDS}\\s*[)\\]]\\s*$`, 'i'), '')
    .replace(new RegExp(`\\s*[-–—:]?\\s*${EFFORT_WORDS}\\s*$`, 'i'), '')
    // "Grok 4.7 High Fast" -> "Grok 4.7 Fast"
    .replace(new RegExp(`\\s*[-–—:]?\\s*${EFFORT_WORDS}(\\s+fast)\\s*$`, 'i'), '$1')
    .trim();
}
/** [[id, name]] from Anthropic's model list ({ id, display_name }); ids only, newest first as
 *  listed; models that need extra usage credits (Fable) are left out. "Claude Opus 4.8" is shown as "Opus 4.8" (the provider is the menu's first step). */
function claudeRank(id) {
  const i = ['opus', 'sonnet', 'haiku'].findIndex((f) => id.includes(f));
  return i < 0 ? 3 : i;
}
/** "claude-opus-4-7" → 4.7, "claude-opus-5" → 5, "claude-3-opus-20240229" → 3 */
function claudeVersion(id) {
  const m = /^claude-(?:opus|sonnet|haiku|fable)-(\d+)(?:-(\d)(?!\d))?/.exec(id) || /^claude-(\d+)(?:-(\d)(?!\d))?-/.exec(id);
  return m ? Number(m[1]) + (m[2] ? Number(m[2]) / 10 : 0) : 0;
}
function cleanClaudeModels(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const m of list) {
    const id = Array.isArray(m) ? m[0] : m?.id;
    const raw = Array.isArray(m) ? m[1] : m?.display_name || m?.id;
    if (typeof id !== 'string' || !/^claude-[a-z0-9._-]{1,80}$/i.test(id) || seen.has(id)) continue;
    // Fable models need extra usage credits on a subscription; the subscription's own models only
    if (/fable/i.test(id)) continue;
    seen.add(id);
    out.push([id, String(raw || id).replace(/^Claude\s+/i, '').slice(0, 80)]);
    if (out.length >= 60) break;
  }
  // v0.9.8: Opus, Sonnet, Haiku, each newest first (as in the fallback list)
  return out.sort((x, y) => claudeRank(x[0]) - claudeRank(y[0]) || claudeVersion(y[0]) - claudeVersion(x[0]));
}
function subscriptionEnv(env, dir) {
  const result = { ...env };
  for (const k of Object.keys(result))
    if (
      /^(CURSOR_API_KEY$|CURSOR_API_ENDPOINT$|SSH_CONNECTION$|SSH_CLIENT$|SSH_TTY$|ANTHROPIC_|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_GENAI_USE_VERTEXAI|GOOGLE_CLOUD_PROJECT|GOOGLE_CLOUD_LOCATION)/i.test(
        k,
      )
    )
      delete result[k];
  return {
    ...result,
    CLAUDE_CONFIG_DIR: path.join(dir, 'claude'),
    GEMINI_CLI_HOME: path.join(dir, 'gemini'),
    ELECTRON_RUN_AS_NODE: '1',
    GEMINI_CLI_SYSTEM_SETTINGS_PATH: path.join(dir, 'gemini-system.json'),
    // Remove Claude Code's short MCP tool call timeout so long-running subagents can finish cleanly.
    MCP_TOOL_TIMEOUT: '21600000',
    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '21600000',
    // v1.2.4: a call that runs over two minutes would go to the background and the AI would go on without it
    CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '0',
    // v1.2.4: Claude Code shortens a conversation only near 400 000 tokens, and every step reads all of
    // it again: long jobs used up the quota with that alone. A choice of the user's own stays.
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: result.CLAUDE_CODE_AUTO_COMPACT_WINDOW || '200000',
  };
}
// Emits an answer as item/started + agentMessage deltas over at most ~2 seconds.
function streamText(text, emit, id, done, tick = 16) {
  emit('item/started', { item: { id, type: 'agentMessage', text: '' } });
  const size = Math.max(6, Math.ceil(text.length / 120));
  let at = 0;
  const step = () => {
    if (at >= text.length) return done();
    const delta = text.slice(at, at + size);
    at += size;
    emit('item/agentMessage/delta', { itemId: id, delta });
    setTimeout(step, tick);
  };
  step();
}
/** Saved model list of a CLI kit (providers/<id>.json) → [{ id, name, efforts }], checked. */
function cleanKitModels(id, list) {
  if (!Array.isArray(list)) return [];
  const ok = KITS[id].modelId;
  const out = [];
  for (const m of list) {
    if (!m || typeof m.id !== 'string' || !ok.test(m.id) || m.id === 'auto' || out.some((x) => x.id === m.id)) continue;
    out.push({
      id: m.id,
      name: typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 40) : m.id,
      efforts: Array.isArray(m.efforts) ? m.efforts.filter((e) => typeof e === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(e)).slice(0, 8) : [],
    });
    if (out.length >= 80) break;
  }
  return out;
}
/** A page that is too long is cut inside its fence (core/untrusted.cjs): the line that closes it stays. */
function fitPage(text, max) {
  if (text.length <= max) return text;
  const close = text.lastIndexOf('\n</');
  const tail =
    '\n[Charles: yanıt boyut sınırı nedeniyle kısaltıldı; tam veri eksiktir]' + (close < 0 ? '' : text.slice(close));
  return text.slice(0, Math.max(0, max - tail.length)).replace(/[\uD800-\uDBFF]$/, '') + tail;
}
/**
 * v1.3.1: one call of a web tool of Charles that is not in the turn's tool catalog: Antigravity's page
 * reader, and EVREN and the local models in a web or research task. Asks for the permission first and
 * counts the call whatever became of it, also when it was refused or stopped (`runWebTool` throws then).
 * `ctx` is the chat's subagentCtx; a task has none and counts with the `recordCall` of its turn
 * (tool-hub.cjs). With `maxChars` the answer has the shape that evren-tools.cjs passes on as it is.
 */
async function gatedWebTool(n, a, sig, { ctx, recordCall, provider = '', spec = webTools.PAGE_MCP_TOOL, maxChars } = {}) {
  const arrived = Date.now();
  let started;
  let approvalMs = 0;
  let result;
  try {
    const pm = ctx?.permissionManager;
    if (typeof pm?.authorize === 'function') {
      const asked = await authorizeTimed(pm, {
        callId: `web-${arrived}-${Math.random().toString(36).slice(2, 8)}`,
        serverId: INTERNAL_SERVERS.WEB,
        serverName: 'Charles Web',
        toolName: n,
        sideEffectClass: 'network',
        args: a || {},
        chatId: String(ctx.chatId || ctx.parentId || ''),
        projectKey: String(ctx.projectKey || ''),
        provider,
        temporary: Boolean(ctx.temporary),
        depth: Number(ctx.depth) || 0,
        signal: sig,
      });
      const auth = asked.decision;
      approvalMs = asked.approvalMs;
      if (!auth?.allowed) {
        result = { ok: false, isError: true, errorCode: auth?.errorCode || ERROR_CODES.PERMISSION_DENIED, text: auth?.reason || 'Araç izni verilmedi.' };
        return result;
      }
    }
    started = Date.now();
    result = await webTools.runWebTool(n, a, { signal: sig });
    if (maxChars) {
      const text = fitPage(result.text, maxChars);
      result = { ...result, isError: !result.ok, text, truncated: text !== result.text };
    }
    return result;
  } finally {
    // The statistics are never worth a failed answer.
    try {
      const now = Date.now();
      const errorCode = result?.ok ? '' : result?.errorCode || (sig?.aborted ? ERROR_CODES.CANCELLED : '');
      const call = {
        serverId: INTERNAL_SERVERS.WEB,
        toolName: n,
        provider,
        status: statusOf({ status: result?.ok ? 'success' : 'error', errorCode }),
        errorCode,
        executed: started !== undefined,
        queueMs: Math.max(0, (started ?? now) - arrived - approvalMs),
        approvalMs,
        durationMs: started === undefined ? 0 : now - started,
        estimatedSchemaTokens: estimateSchemaTokens(spec),
        estimatedResultTokens: textTokens(result?.text),
      };
      if (ctx?.metrics?.recordCall) ctx.metrics.recordCall({ ...call, temporary: Boolean(ctx.temporary) });
      else recordCall?.(call);
    } catch {}
  }
}
class Providers {
  constructor(root, dir) {
    this.root = root;
    this.dir = path.join(dir, 'providers');
    fs.mkdirSync(this.dir, { recursive: true });
    for (const p of ['claude', 'gemini/.gemini', 'workspace'])
      fs.mkdirSync(path.join(this.dir, p), { recursive: true });
    this.env = subscriptionEnv(process.env, this.dir);
    this.geminiModels = [];
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(this.dir, 'gemini-models.json'), 'utf8'));
      if (Array.isArray(saved)) this.geminiModels = parseGeminiModels(saved.filter(x => Array.isArray(x) && x.length === 2 && x.every(v => typeof v === 'string' && !/[\r\n\t]/.test(v))).map(x => x.join('\t')).join('\n'));
    } catch {}
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(this.dir, 'cursor-models.json'), 'utf8'));
      if (Array.isArray(saved))
        this.cursorModels = saved.filter(
          (x) => Array.isArray(x) && /^[a-z0-9][a-z0-9._-]*$/.test(x[0]) && typeof x[1] === 'string',
        );
    } catch {}
    // v0.9.25: the Cursor plan and the models it can use (refreshCursorPlan), ids only
    this.cursorPlan = null;
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(this.dir, 'cursor-plan.json'), 'utf8'));
      if (saved && typeof saved.tier === 'string')
        this.cursorPlan = {
          tier: saved.tier.slice(0, 40),
          listKey: String(saved.listKey || ''),
          checkedAt: Number(saved.checkedAt) || 0,
          allowed: Array.isArray(saved.allowed) ? saved.allowed.filter((id) => typeof id === 'string' && /^[a-z0-9][a-z0-9._-]*$/.test(id)) : null,
        };
    } catch {}
    this.enabledFile = path.join(this.dir, 'enabled.json');
    try {
      this.enabled = JSON.parse(fs.readFileSync(this.enabledFile, 'utf8'));
    } catch {
      this.enabled = {};
    }
    fs.writeFileSync(
      path.join(this.dir, 'gemini-system.json'),
      JSON.stringify({
        security: { auth: { selectedType: 'oauth-personal', enforcedType: 'oauth-personal' } },
        tools: { core: [] },
        hooks: { enabled: false },
        mcpServers: {},
        telemetry: { enabled: false },
      }),
    );
    const agyConfig = path.join(this.dir, 'gemini/.gemini/antigravity-cli');
    fs.mkdirSync(agyConfig, { recursive: true });
    const agyMcpConfig = path.join(this.dir, 'gemini/.gemini/config');
    fs.mkdirSync(agyMcpConfig, { recursive: true });
    fs.writeFileSync(path.join(agyMcpConfig, 'mcp_config.json'), JSON.stringify({ mcpServers: {} }));
    fs.writeFileSync(
      path.join(agyConfig, 'settings.json'),
      JSON.stringify({
        toolPermission: 'strict',
        allowNonWorkspaceAccess: false,
        useG1Credits: false,
        enableTelemetry: false,
        permissions: {
          deny: [
            'read_file(*)',
            'write_file(*)',
            'command(*)',
            'mcp(*)',
            'read_url(*)',
            'execute_url(*)',
          ],
        },
      }),
    );
    fs.writeFileSync(
      path.join(this.dir, 'deny-tools.toml'),
      '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n',
    );
    const cursorDir = path.join(this.dir, 'workspace/.cursor');
    fs.mkdirSync(cursorDir, { recursive: true });
    fs.writeFileSync(
      path.join(cursorDir, 'cli.json'),
      JSON.stringify({
        permissions: {
          allow: [],
          deny: ['Shell(*)', 'Write(**)', 'Read(**)', 'WebFetch(*)', 'Mcp(*:*)'],
        },
      }),
    );
    this.jobs = new Map();
    this.subagentMcp = new SubagentMcpServer();
    this.geminiMainConfig = null;
    this.sweepIsolatedGemini();
    // Claude quota is read with the CLI's own claude.ai session; the CLI renews it if needed.
    this.claudeUsage = new ClaudeUsage(path.join(this.dir, 'claude'), {
      refreshSession: () => this.renewClaude(),
      ping: () => this.pingClaude(),
      cacheFile: path.join(this.dir, 'claude-usage.json'),
      log: require('../core/log.cjs').createLog(dir, 'usage'),
    });
    // v0.9.6: the Claude models the account offers (Anthropic's model list, read with the same
    // claude.ai session Claude Code uses); cached in providers/claude-models.json
    this.claudeModels = [];
    try {
      this.claudeModels = cleanClaudeModels(JSON.parse(fs.readFileSync(path.join(this.dir, 'claude-models.json'), 'utf8')));
    } catch {}
    // v0.8.0 Abacus AI: the user's own `abacusai` install; the connection test result and the
    // account's model list (read from the CLI) are kept in providers/abacus.json (no keys)
    this.abacusFile = path.join(this.dir, 'abacus.json');
    this.abacus = { verified: false, models: [] };
    try {
      const saved = JSON.parse(fs.readFileSync(this.abacusFile, 'utf8'));
      this.abacus = { verified: saved?.verified === true, models: abacus.cleanModels(saved?.models) };
    } catch {}
    // v0.9.6 EVREN: the API key lives encrypted in %APPDATA%\Charles\evren.enc.json and the
    // connection test result / model cache in providers/ (no keys anywhere in the project).
    this.evren = new Evren(dir);
    this.evrenQuotaCache = null;
    this.evrenQuotaPending = null;
    this.local = new LocalModels(dir);
    this.local.on('change', () => this.localChanged());
    const { CopilotUsage } = require('../usage/copilot-usage.cjs');
    this.copilotUsageReader = new CopilotUsage({
      cacheFile: path.join(this.dir, 'copilot-usage.json'),
      env: this.env,
      log: require('../core/log.cjs').createLog(dir, 'usage'),
    });
    // v0.9.27: the CLI kits. What a connection test proved and the account's model list are kept in
    // providers/<id>.json (names and ids only; the tools keep their own sign-in).
    this.kits = {};
    this.kitSpecs = {};
    for (const id of KIT_IDS) {
      this.kits[id] = { verified: false, models: [] };
      try {
        const saved = JSON.parse(fs.readFileSync(path.join(this.dir, id + '.json'), 'utf8'));
        // listed: the account's own list was read at least once (a later change is worth telling)
        this.kits[id] = { verified: saved?.verified === true, models: cleanKitModels(id, saved?.models), listed: saved?.listed === true };
      } catch {}
    }
    // Kimi and OpenCode were connections in the first builds of v0.9.27 and were taken out again:
    // what those builds left in Charles' own folder (Kimi's session among it) goes with them, and a
    // main AI that was one of them goes back to GPT
    for (const left of ['kimi', 'kimi.json', 'opencode.json'])
      try {
        fs.rmSync(path.join(this.dir, left), { recursive: true, force: true });
      } catch {}
    if (['kimi', 'opencode'].includes(this.enabled.primary)) {
      this.enabled.primary = 'gpt';
      try {
        fs.writeFileSync(this.enabledFile, JSON.stringify(this.enabled));
      } catch {}
    }
    this.auth = {};
    this.authChecked = 0;
    this.authPending = null;
    this.modelListeners = new Set();
  }
  spec(provider) {
    // v0.9.6: EVREN is a plain HTTP API - no executable to find or launch.
    if (provider === 'evren' || provider === 'local') return { http: true };
    if (provider === 'cursor')
      return {
        exe: path.join(this.root, 'tools/cursor/node.exe'),
        // v0.9.25: Windows' own certificate store, like Charles itself (core/system-ca.cjs). With an
        // antivirus or company proxy that inspects HTTPS, Cursor's bundled Node knew only its own
        // roots and every message failed with "self-signed certificate in certificate chain".
        args: ['--use-system-ca', path.join(this.root, 'tools/cursor/index.js')],
      };
    if (provider === 'gemini')
      return { exe: path.join(this.root, 'tools/antigravity/agy.exe'), args: [] };
    if (provider === 'claude') {
      const resolved = require('./cli-updater.cjs').resolveCli('claude', {
        root: this.root,
        userData: this.dir ? path.dirname(this.dir) : null,
      });
      return {
        exe: resolved.exe || path.join(this.root, 'node_modules/@anthropic-ai/claude-code-win32-x64/claude.exe'),
        args: [],
      };
    }
    if (provider === 'abacus') {
      // not shipped with Charles: looked up where its installer puts it (cached for 30 s)
      if (!this.abacusSpec || Date.now() - this.abacusSpec.at > 30000)
        this.abacusSpec = { at: Date.now(), found: abacus.findAbacus(process.env) };
      const found = this.abacusSpec.found;
      return found ? { exe: found.exe, args: found.args } : { exe: '', args: [], missing: true };
    }
    if (KITS[provider]) {
      // not shipped with Charles: looked up where its installer puts it (cached for 30 s)
      const cached = this.kitSpecs[provider];
      if (!cached || Date.now() - cached.at > 30000) this.kitSpecs[provider] = { at: Date.now(), found: KITS[provider].find(process.env) };
      const found = this.kitSpecs[provider].found;
      return found ? { exe: found.exe, args: found.args } : { exe: '', args: [], missing: true };
    }
    throw Error('Geçersiz sağlayıcı.');
  }
  /**
   * v0.9.15: agy starts its own updater (`agy.exe --bg-updater`) in a new console, so Windows
   * shows a terminal titled agy.exe; windowsHide only covers the process Charles starts. Runs
   * nobody is watching switch that updater off for that one process (only the value "true"
   * works: agy ignores "1"). The user's own chats leave it on, so agy still updates itself.
   */
  geminiEnv({ background = false, home = null } = {}) {
    void background;
    // v0.9.26: off for every agy Charles starts, chats too. The updater agy spawns by itself (at
    // most every 15 minutes, in a console of its own) is what flashed a black window while a
    // picture was being made: image turns are long, so its check came due during them.
    // Updates are not dropped: updateAgy() runs `agy update` itself, hidden, while agy is idle.
    return {
      ...this.env,
      USERPROFILE: home || path.join(this.dir, 'gemini'),
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    };
  }
  /**
   * v1.2.4: a profile of its own for one agy run. agy reads its permissions and MCP servers from files
   * in its profile, so two runs in one profile would share the last one's rules; that is why Antigravity
   * subagents used to wait for each other. The sign-in is in the Windows credential store, not in the
   * profile (checked: an empty profile is signed in), so nothing secret is copied here.
   */
  isolatedGemini(id) {
    const home = path.join(this.dir, 'gemini-runs', String(id).replace(/[^a-z0-9-]/gi, ''));
    const cli = path.join(home, '.gemini/antigravity-cli');
    fs.mkdirSync(cli, { recursive: true });
    fs.mkdirSync(path.join(home, '.gemini/config'), { recursive: true });
    // the same installation, not a new one each time
    for (const name of ['installation_id', 'jetski_state.pbtxt']) {
      try {
        fs.copyFileSync(path.join(this.dir, 'gemini/.gemini/antigravity-cli', name), path.join(cli, name));
      } catch {}
    }
    return home;
  }
  /** Removes the profile of a finished run; agy can hold a file a moment longer, so it tries again later. */
  dropIsolatedGemini(home) {
    if (!home || path.dirname(home) !== path.join(this.dir, 'gemini-runs')) return;
    fs.rm(home, { recursive: true, force: true, maxRetries: 6, retryDelay: 500 }, () => {});
  }
  /** At start-up: what a crash or a held file left in gemini-runs (older than a day). */
  sweepIsolatedGemini(now = Date.now()) {
    const base = path.join(this.dir, 'gemini-runs');
    let names = [];
    try {
      names = fs.readdirSync(base);
    } catch {}
    for (const name of names) {
      const dir = path.join(base, name);
      try {
        if (now - fs.statSync(dir).mtimeMs > 24 * 3600 * 1000) this.dropIsolatedGemini(dir);
      } catch {}
    }
  }
  /**
   * v0.9.26: keeps Antigravity up to date without a visible console: `agy update`, hidden, no shell,
   * at most once a day, never while an answer runs. The result is written to logs/agy-update.log
   * (time, exit code and the tool's last line, nothing personal). `force` ignores the day.
   */
  async updateAgy({ force = false, now = Date.now(), spawnFn = spawn, log = null } = {}) {
    const stateFile = path.join(this.dir, 'agy-update.json');
    let last = {};
    try {
      last = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {};
    } catch {}
    const cooldownMs = last.ok === false ? 10 * 60 * 1000 : 24 * 3600 * 1000;
    if (!force && Number(last.at) > 0 && now - Number(last.at) < cooldownMs) return { skipped: 'recent' };
    if (this.agyUpdating) return { skipped: 'running' };
    if (this.jobs && this.jobs.size) return { skipped: 'busy' };
    const spec = this.spec('gemini');
    if (!spec.exe || !fs.existsSync(spec.exe)) return { skipped: 'missing' };
    this.agyUpdating = true;
    // an answer asked for meanwhile waits for the update instead of starting a half-replaced agy
    let done;
    this.agyUpdatePending = new Promise((r) => (done = r));
    const note = (line) => {
      try {
        (log || ((l) => {
          const dir = path.join(path.dirname(this.dir), 'logs');
          fs.mkdirSync(dir, { recursive: true });
          fs.appendFileSync(path.join(dir, 'agy-update.log'), l + '\n');
        }))(new Date(now).toISOString() + ' ' + line);
      } catch {}
    };
    try {
      const result = await new Promise((resolve) => {
        // explicit update: the switch that turns agy's own updater off is not passed to it
        const env = { ...this.env, USERPROFILE: path.join(this.dir, 'gemini') };
        delete env.AGY_CLI_DISABLE_AUTO_UPDATE;
        let out = '';
        let child;
        try {
          child = spawnFn(spec.exe, [...spec.args, 'update'], { cwd: path.join(this.dir, 'workspace'), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
          return resolve({ code: -1, line: String(e?.message || e).slice(0, 200) });
        }
        // only the last bit is kept: a chatty tool cannot fill the memory
        const keep = (d) => (out = (out + d).slice(-2000));
        child.stdout?.on('data', keep);
        child.stderr?.on('data', keep);
        const timer = setTimeout(() => {
          try {
            child.kill();
          } catch {}
        }, 10 * 60 * 1000);
        timer.unref?.();
        child.on('error', (e) => {
          clearTimeout(timer);
          resolve({ code: -1, line: String(e?.message || e).slice(0, 200) });
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          resolve({ code: code ?? -1, line: (lines.pop() || '').slice(0, 200) });
        });
      });
      note(`agy update exit=${result.code} ${result.line}`);
      try {
        fs.writeFileSync(stateFile, JSON.stringify({ at: now, ok: result.code === 0 }));
      } catch {}
      return { ok: result.code === 0, code: result.code };
    } finally {
      this.agyUpdating = false;
      this.agyUpdatePending = null;
      done();
    }
  }
  async usage(force = false) {
    if (this.quotaPending) return this.quotaPending;
    // Uninitialized prototype instances in unit tests (no this.dir) never spawn a process on !force.
    if (!force && !this.dir)
      return this.quotaCache || {provider:'gemini',fiveHour:null,weekly:null,blocked:null,updatedAt:null,unavailable:'Kotayı okumak için yenile'};
    if (this.quotaBackoffUntil && Date.now() < this.quotaBackoffUntil) {
      if (this.quotaCache?.fiveHour || this.quotaCache?.weekly)
        return { ...this.quotaCache, stale: true, staleReason: 'Çok fazla istek yapıldı · birazdan yenilenecek' };
      return { provider: 'gemini', fiveHour: null, weekly: null, blocked: null, updatedAt: Date.now(), unavailable: 'Çok fazla istek yapıldı · birazdan yenilenecek' };
    }
    const ttl = force ? 5000 : 300000;
    if (
      this.quotaCache &&
      !this.quotaCache.unavailable &&
      !( !force && this.quotaNeedsRefresh ) &&
      Date.now() - this.quotaCache.updatedAt < ttl
    )
      return this.quotaCache;
    const reqSeq = (this.quotaSeq = (this.quotaSeq || 0) + 1);
    this.quotaPending=(async()=>{
      const spec=this.spec('gemini');
      const cli=await runOffThread(spec.exe,[...spec.args,'--output-format','json','-p','/usage'],{
        cwd:path.join(this.dir,'workspace'),env:this.geminiEnv({background:true}),windowsHide:true,timeout:20000,maxBuffer:262144,
      });
      const {geminiUsage}=require('../usage/gemini-usage.cjs');
      // v0.8.5: only what the official CLI reports. (0.8.4 also read Antigravity's Google sign-in
      // token from Windows Credential Manager and called Google's internal quota service; removed.)
      const rawOut = (cli.out || '') + (cli.out ? '' : '\n' + (cli.err || ''));
      const value=geminiUsage(rawOut);
      if (value.rateLimited) this.quotaBackoffUntil = Date.now() + 60000;
      if (reqSeq < (this.quotaSeq || 0) && this.quotaCache) return this.quotaCache;
      if(value.unavailable && (this.quotaCache?.fiveHour || this.quotaCache?.weekly)) {
        if (value.unavailable === 'Antigravity oturumu açık değil') return value;
        return {...this.quotaCache,stale:true,staleReason:value.unavailable};
      }
      if (!value.unavailable && this.quotaCache && !this.quotaCache.unavailable && this.quotaCache.updatedAt > value.updatedAt)
        return this.quotaCache;
      this.quotaNeedsRefresh = false;
      this.quotaCache=value;return value;
    })();
    try{return await this.quotaPending;}finally{this.quotaPending=null;}
  }
  async copilotUsage(force = false) {
    const spec = this.spec('copilot');
    return this.copilotUsageReader.read(force, {
      signedIn: !!this.auth.copilot || !!this.kits.copilot?.verified,
      spec,
      cwd: path.join(this.dir, 'workspace'),
    });
  }

  status() {
    return PROVIDERS.map((id) => {
      if (id === 'evren')
        return {
          id,
          enabled: !!this.auth[id],
          signedIn: !!this.auth[id],
          configured: this.evren.hasKey(),
          installed: true, // nothing to install: an API key is all EVREN needs
        };
      if (id === 'local') {
        // `models` makes a second download a change of this row, so the lists are read again
        const models = (this.local?.ready() || []).map(([mid]) => mid);
        return { id, enabled: models.length > 0, signedIn: models.length > 0, installed: true, models };
      }
      const exe = this.spec(id).exe;
      return {
        id,
        enabled: !!this.auth[id],
        signedIn: !!this.auth[id],
        installed: !!exe && fs.existsSync(exe),
      };
    });
  }
  /**
   * v0.7.4: one tiny, invisible message to Claude (Haiku, one-word system prompt, no tools,
   * not saved as a session). It makes the Claude CLI renew its sign-in, so the quota can be
   * read again. Never shown in a chat. → true when Claude answered.
   */
  /**
   * v0.9.25: renews an expired claude.ai session. `claude auth status` (what this used to run)
   * only reads the stored token and never renews it, so an expired token stayed expired for a day
   * and every Claude message failed (CH-206). A real one-word request makes the CLI renew it;
   * at most once in 30 minutes, so a session that cannot be renewed does not spend quota.
   */
  async renewClaude(now = Date.now()) {
    if (now - (this.claudeRenewAt || 0) < 30 * 60000) return false;
    this.claudeRenewAt = now;
    return this.pingClaude();
  }
  async pingClaude() {
    if (!this.auth.claude) return false;
    const spec = this.spec('claude');
    if (!fs.existsSync(spec.exe)) return false;
    const { error, out } = await runOffThread(
      spec.exe,
      [
        ...spec.args,
        '-p',
        'Reply with: ok',
        '--model',
        'haiku',
        '--system-prompt',
        'Reply with one word.',
        '--tools',
        '',
        '--max-turns',
        '1',
        '--output-format',
        'json',
        '--no-session-persistence',
      ],
      {
        cwd: path.join(this.dir, 'workspace'),
        env: this.env,
        windowsHide: true,
        timeout: 60000,
        maxBuffer: 256 * 1024,
      },
    );
    return !error && /"type"\s*:\s*"result"/.test(String(out || ''));
  }
  /** Every selectable model, with Cursor's Composer/Grok models from the account. */
  allModels() {
    // v0.9.6: the "-fast" variants are their own rows for now (they come back as a separate
    // option later); they are not folded into the level picker.
    // v0.9.25: a Free Cursor account sees only the models its plan can use (cursor-plan.cjs)
    const cursor = require('./cursor-plan.cjs')
      .visible(this.cursorModels && this.cursorModels.length ? this.cursorModels : CURSOR_FALLBACK, this.cursorPlan)
      .map(([id, name]) => ['cursor:' + id, 'Cursor · ' + name]);
    // v0.8.0: Abacus AI models start with "Abacus AI · " so they never mix with the others
    const abacusModels = [
      ['abacus:auto', 'Abacus AI · Otomatik'],
      ...this.abacus.models.map(([id, name]) => ['abacus:' + id, 'Abacus AI · ' + name]),
    ];
    // v0.9.6: the provider is Antigravity (its CLI serves these models). The listing still
    // prints "Gemini …" for the model names, so that prefix is stripped either way.
    const gemini = this.geminiModels.map(
      ([id, name]) => ['gemini:' + id, 'Antigravity · ' + name.replace(/^Antigravity\s+/i, '')],
    );
    // v0.9.6: one provider's models stay together. The account's models (Argon and friends)
    // used to be appended after the Claude rows, so "Gemini · 4 Argon" ended up underneath
    // "Claude · Haiku" while the other Gemini models sat above it.
    const staticGroup = (prefix) => MODELS.filter(([id]) => id.startsWith(prefix + ':'));
    // v0.9.6: EVREN's own models from the account's cached list next to its "Otomatik" row.
    // The API may also list a model literally called "auto"; that would be the same row twice.
    // Each model carries its own level names ("xLow" is one of them) — the id stays the same
    // across levels, so they ride along as an explicit list on the row.
    const evrenModels = [
      ['evren:auto', 'EVREN · Otomatik'],
      ...this.evren.models
        .filter(([id]) => id !== 'auto')
        .map(([id, name]) => {
          const values = this.evren.effortValues(id);
          // Even an empty list is a statement: the model takes no level at all.
          return [`evren:${id}`, 'EVREN · ' + name, { efforts: values.map((v) => [v, `evren:${id}`]) }];
        }),
    ];
    return [
      MODELS[0],
      ...cursor,
      ...staticGroup('gemini'),
      ...gemini,
      ...(this.claudeModels.length ? this.claudeModels : CLAUDE_FALLBACK).map(([id, name]) => [
        'claude:' + id,
        'Claude · ' + name,
      ]),
      ...abacusModels,
      ...evrenModels,
      ...this.kitModels(),
      // v1.2.4: only what is on this computer; "Thinking" lets the model reason first (slower)
      ...(this.local?.ready() || []).map(([id, name]) => ['local:' + id, 'Local · ' + name,
        /^(qwen3|gemma-4-)/.test(id) ? { efforts: [['thinking', 'local:' + id, 'Thinking']] } : {}]),
    ];
  }
  /** v1.2.4: a model was downloaded or deleted: the account state and whoever lists models follow at once. */
  localChanged() {
    const now = this.local.ready().map(([id]) => id);
    const before = this.localReady || [];
    this.localReady = now;
    this.auth.local = now.length > 0;
    if (before.join() !== now.join()) this.emitModelsChanged('local', before, now);
  }
  /**
   * v0.9.27: the rows of the CLI kits. Each has an "Otomatik" row (the tool's own default model)
   * and the models its account lists.
   * take none here.
   */
  kitModels() {
    const rows = [];
    for (const id of KIT_IDS) {
      const name = KITS[id].name;
      rows.push([id + ':auto', name + ' · Otomatik', { efforts: [] }]);
      for (const m of this.kits[id].models)
        rows.push([
          `${id}:${m.id}`,
          `${name} · ${m.name}`,
          { efforts: (m.efforts || []).map((value) => [value, `${id}:${m.id}`, KITS[id].effortLabel ? KITS[id].effortLabel(value) : String(value)]) },
        ]);
    }
    return rows;
  }
  saveKit(id) {
    try {
      fs.writeFileSync(path.join(this.dir, id + '.json'), JSON.stringify(this.kits[id]));
    } catch {}
  }
  kitContext(extra = {}) {
    return { dir: this.dir, ...extra };
  }
  /**
   * The account's models, from the tool itself. A plan can change (models come and go), so this is
   * asked again every hour and when the tool refuses a model; when the list is not what it was,
   * whoever watches is told (`watchKitModels`). A tool that did not tell keeps the list it had.
   */
  async refreshKitModels(id) {
    const kit = KITS[id];
    const state = this.kits[id];
    const spec = this.spec(id);
    if (!spec.exe || state.listing) return state.models;
    state.listing = true;
    try {
      // null: the tool did not tell (not signed in, no connection); the list that was there stays
      const rows = await kit.listModels(spec.exe, spec.args, { cwd: path.join(this.dir, 'workspace'), env: kit.env(this.env, this.kitContext()) });
      if (rows) {
        const before = state.models.map((m) => m.id);
        state.models = rows.map(([mid, name, efforts]) => ({ id: mid, name, efforts: Array.isArray(efforts) ? efforts : [] }));
        const after = state.models.map((m) => m.id);
        const added = after.filter((m) => !before.includes(m));
        const removed = before.filter((m) => !after.includes(m));
        // the first list of an account is not a change of plan
        const notify = state.listed === true && (added.length > 0 || removed.length > 0);
        const changed = added.length > 0 || removed.length > 0;
        state.listed = true;
        this.saveKit(id);
        if (changed)
          try {
            this.kitModelsChanged?.(id, { added, removed, notify });
          } catch {}
      }
    } finally {
      delete state.listing;
    }
    return state.models;
  }
  /** Reads the kits' model lists again every `everyMs` and calls `onChange(id, { added, removed, notify })` when one changed. */
  watchKitModels(onChange, everyMs = 60 * 60 * 1000) {
    this.kitModelsChanged = onChange;
    clearInterval(this.kitWatch);
    this.kitWatch = setInterval(() => {
      for (const id of KIT_IDS) if (this.auth[id]) void this.refreshKitModels(id).catch(() => {});
    }, everyMs);
    this.kitWatch.unref?.();
  }
  /** v1.0.9: subscribes to model-catalog changes across all non-kit providers (Claude, Antigravity, Cursor, Abacus, EVREN). */
  onModelsChanged(cb) {
    if (typeof cb !== 'function') return () => {};
    this.modelListeners = this.modelListeners || new Set();
    this.modelListeners.add(cb);
    return () => this.modelListeners.delete(cb);
  }
  emitModelsChanged(id, beforeIds, afterIds, { notify = false } = {}) {
    const before = Array.isArray(beforeIds) ? beforeIds : [];
    const after = Array.isArray(afterIds) ? afterIds : [];
    const added = after.filter((m) => !before.includes(m));
    const removed = before.filter((m) => !after.includes(m));
    if (!added.length && !removed.length) return false;
    for (const cb of this.modelListeners || []) {
      try {
        cb(id, { added, removed, notify });
      } catch {}
    }
    return true;
  }
  cursorVisibleIds() {
    return require('./cursor-plan.cjs')
      .visible(this.cursorModels && this.cursorModels.length ? this.cursorModels : CURSOR_FALLBACK, this.cursorPlan)
      .map(([id]) => id);
  }
  /**
   * The connection test of a CLI kit: one tiny message without tools (only when the user presses the
   * button). Nothing says "connected" unless the tool really answered. → { ok, message }
   */
  async testKit(id) {
    const kit = KITS[id];
    if (!kit) throw Error('Geçersiz sağlayıcı.');
    const state = this.kits[id];
    const spec = this.spec(id);
    const fail = (message) => {
      state.verified = false;
      this.saveKit(id);
      this.auth[id] = false;
      this.authChecked = 0;
      return { ok: false, message };
    };
    if (!spec.exe) return fail(`${kit.name} komut satırı aracı bu bilgisayarda bulunamadı. Kurulum sayfasındaki adımlarla kur, sonra yeniden dene.`);
    const ask = async (model) => {
      const plan = kit.plan({ model, prompt: 'Reply with one word: ok', mode: 'chat', access: 'ask', workspace: path.join(this.dir, 'workspace') }, this.kitContext());
      const { error, out, err } = await runOffThread(spec.exe, [...spec.args, ...plan.cli], {
        cwd: plan.cwd,
        env: kit.env(this.env, this.kitContext({ tools: false, access: 'ask' })),
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 512 * 1024,
      });
      if (error?.killed || /timed? ?out/i.test(String(error?.message || ''))) return { text: '', error: `${kit.name} zamanında yanıt vermedi. İnternet bağlantını kontrol edip yeniden dene.`, reason: 'timeout' };
      return kit.answer(out, err, error ? Number(error.code) || 1 : 0);
    };
    let answer;
    try {
      answer = await ask('auto');
    } catch (e) {
      return fail(e.message);
    }
    // said on the card itself, so it names the card's own button, not the way to the card
    if (answer.error) return fail(answer.reason === 'login' ? `${kit.name} oturumu açık değil. ${kit.name} ile giriş’e bas, girişi tamamla ve yeniden kontrol et.` : answer.error);
    state.verified = true;
    this.saveKit(id);
    this.auth[id] = true;
    this.authChecked = 0;
    await this.refreshKitModels(id).catch(() => {});
    return { ok: true, message: `${kit.name} yanıt verdi.` };
  }
  saveAbacus() {
    try {
      fs.writeFileSync(this.abacusFile, JSON.stringify(this.abacus));
    } catch {}
  }
  /**
   * v0.8.0: every model of the signed-in Abacus AI account, read from the CLI (cached on disk,
   * like Cursor's). Shown as "Abacus AI · <name>" so they never mix with the GPT models.
   */
  async refreshAbacusModels() {
    const spec = this.spec('abacus');
    if (!spec.exe || this.abacusListing) return this.abacus.models;
    this.abacusListing = true;
    try {
      for (const args of abacus.MODEL_LIST_COMMANDS) {
        const { error, out } = await runOffThread(spec.exe, [...spec.args, ...args], {
          cwd: path.join(this.dir, 'workspace'),
          env: abacus.abacusEnv(this.env),
          windowsHide: true,
          timeout: 20000,
          maxBuffer: 1024 * 1024,
        });
        const list = error ? [] : abacus.parseAbacusModels(out);
        if (list.length) {
          const before = this.abacus.models.map((m) => m[0]);
          this.abacus.models = list;
          this.saveAbacus();
          this.emitModelsChanged('abacus', before, list.map((m) => m[0]));
          break;
        }
      }
    } finally {
      this.abacusListing = false;
    }
    return this.abacus.models;
  }
  /**
   * v0.8.0: Abacus AI has no sign-in status command, so the connection is tested with one tiny
   * read-only message (only when the user presses the button). → { ok, message }
   */
  async testAbacus() {
    const spec = this.spec('abacus');
    if (!spec.exe) return { ok: false, message: 'Abacus AI komut satırı aracı bu bilgisayarda bulunamadı.' };
    const plan = abacus.abacusPlan({
      model: 'auto',
      prompt: 'Reply with one word: ok',
      mode: 'chat',
      workspace: path.join(this.dir, 'workspace'),
    });
    const { error, out, err } = await runOffThread(spec.exe, [...spec.args, ...plan.cli], {
      cwd: plan.cwd,
      env: abacus.abacusEnv(this.env),
      windowsHide: true,
      timeout: 90000,
      maxBuffer: 256 * 1024,
    });
    const answer = !error && abacus.abacusAnswer(out);
    const text = String(out || '') + '\n' + String(err || '');
    this.abacus.verified = !!answer && !/not logged in|please log ?in|unauthori[sz]ed|invalid api key|\/login/i.test(text);
    this.saveAbacus();
    if (this.abacus.verified) await this.refreshAbacusModels().catch(() => {});
    this.auth.abacus = this.abacus.verified;
    this.authChecked = 0;
    return this.abacus.verified
      ? { ok: true, message: 'Abacus AI yanıt verdi.' }
      : {
          ok: false,
          message: /login|unauthori|api key/i.test(text)
            ? 'Abacus AI girişi yapılmamış. Abacus AI ile giriş’e bas, açılan pencerede /login yaz.'
            : error?.killed || /timed? ?out/i.test(String(error?.message || ''))
              ? 'Abacus AI zamanında yanıt vermedi. İnternet bağlantını kontrol edip yeniden dene.'
              : 'Abacus AI yanıt vermedi. Hesabını ve kullanım hakkını kontrol et.',
        };
  }
  /** Reads the Composer/Grok models of the signed-in Cursor account (cached on disk). */
  async refreshCursorModels() {
    if (this.cursorListing) return this.cursorListing;
    const spec = this.spec('cursor');
    if (!fs.existsSync(spec.exe)) return this.cursorModels;
    this.cursorListing = (async () => {
      const before = this.cursorVisibleIds();
      const { error, out } = await runOffThread(spec.exe, [...spec.args, 'models'], {
        cwd: path.join(this.dir, 'workspace'),
        env: this.env,
        windowsHide: true,
        timeout: 20000,
        maxBuffer: 1024 * 1024,
      });
      const list = error ? [] : parseCursorModels(out);
      if (list.length) {
        this.cursorModels = list;
        try {
          fs.writeFileSync(path.join(this.dir, 'cursor-models.json'), JSON.stringify(list));
        } catch {}
        await this.refreshCursorPlan(list).catch(() => {});
        this.emitModelsChanged('cursor', before, this.cursorVisibleIds());
      }
      return this.cursorModels;
    })();
    try {
      return await this.cursorListing;
    } finally {
      this.cursorListing = null;
    }
  }
  /** v0.9.25: which listed models the account's plan can use (app/ai/cursor-plan.cjs). */
  async refreshCursorPlan(list = this.cursorModels || [], force = false) {
    const plans = require('./cursor-plan.cjs');
    const spec = this.spec('cursor');
    const ws = path.join(this.dir, 'workspace');
    const before = this.cursorVisibleIds();
    const about = await runOffThread(spec.exe, [...spec.args, 'about'], { cwd: ws, env: this.env, windowsHide: true, timeout: 20000, maxBuffer: 256 * 1024 });
    const tier = plans.parseTier(about.out);
    if (!tier) return this.cursorPlan;
    const key = plans.listKey(list);
    if (!force && !plans.stale(this.cursorPlan, tier, key)) return this.cursorPlan;
    let plan = { tier, listKey: key, checkedAt: Date.now(), allowed: null };
    if (!plans.isPaid({ tier })) {
      const ask = async (id) => {
        const r = await runOffThread(spec.exe, [...spec.args, '-p', '--output-format', 'json', '--trust', '--workspace', ws, '--mode', 'ask', '--model', id, 'Yalnızca OK yaz.'], {
          cwd: ws,
          env: this.env,
          windowsHide: true,
          timeout: 90000,
          maxBuffer: 256 * 1024,
        });
        return { ok: !r.error && /"type"\s*:\s*"result"/.test(String(r.out || '')) && !/"is_error"\s*:\s*"true"/.test(String(r.out || '')) && !/"is_error"\s*:\s*true/.test(String(r.out || '')), refusal: plans.parseRefusal(`${r.err || ''}\n${r.out || ''}`) };
      };
      const found = await plans.probeFree(list, ask);
      plan = { ...plan, allowed: found.allowed, families: found.families };
    }
    this.cursorPlan = plan;
    try {
      fs.writeFileSync(path.join(this.dir, 'cursor-plan.json'), JSON.stringify(plan));
    } catch {}
    if (!this.cursorListing) this.emitModelsChanged('cursor', before, this.cursorVisibleIds());
    return plan;
  }
  /** v0.9.6 / v1.0.9: every Claude model of the account (GET /v1/models with pagination + 401 session renew retry). */
  async refreshClaudeModels(fetcher = fetch) {
    if (this.claudeListing) return this.claudeListing;
    this.claudeListing = (async () => {
      const { readCredentials } = require('../usage/claude-usage.cjs');
      const loadModels = async (accessToken) => {
        const collected = [];
        let afterId = '';
        for (let page = 0; page < 3; page++) {
          const url = 'https://api.anthropic.com/v1/models?limit=100' + (afterId ? '&after_id=' + encodeURIComponent(afterId) : '');
          const res = await fetcher(url, {
            headers: {
              authorization: 'Bearer ' + accessToken,
              'anthropic-version': '2023-06-01',
              'anthropic-beta': 'oauth-2025-04-20',
            },
            signal: AbortSignal.timeout(15000),
          });
          if (!res.ok) return { status: res.status, data: null };
          const body = await res.json();
          if (Array.isArray(body?.data)) collected.push(...body.data);
          if (body?.has_more && typeof body?.last_id === 'string' && body.last_id) afterId = body.last_id;
          else break;
        }
        return { status: 200, data: collected };
      };
      let cred = readCredentials(path.join(this.dir, 'claude'));
      if (!cred) return this.claudeModels;
      let resp = await loadModels(cred.accessToken);
      if (resp.status === 401 && this.auth?.claude && typeof this.renewClaude === 'function') {
        const renewed = await this.renewClaude().catch(() => false);
        if (renewed) {
          cred = readCredentials(path.join(this.dir, 'claude'));
          if (cred) resp = await loadModels(cred.accessToken);
        }
      }
      if (!resp.data) return this.claudeModels;
      const list = cleanClaudeModels(resp.data);
      if (list.length) {
        const before = this.claudeModels.map((m) => m[0]);
        this.claudeModels = list;
        try {
          fs.writeFileSync(path.join(this.dir, 'claude-models.json'), JSON.stringify(list));
        } catch {}
        this.emitModelsChanged('claude', before, list.map((m) => m[0]));
      }
      return this.claudeModels;
    })();
    try {
      return await this.claudeListing.catch(() => this.claudeModels);
    } finally {
      this.claudeListing = null;
    }
  }
  // ── v0.9.6 EVREN ──────────────────────────────────────────────────────────────────────────
  /** EVREN's model list from the account (cached in providers/evren-models.json). */
  async refreshEvrenModels() {
    if (this.evrenListing) return this.evrenListing;
    const before = this.evren.models.map((m) => m[0]);
    this.evrenListing = this.evren.refreshModels();
    try {
      const list = await this.evrenListing;
      if (Array.isArray(list) && list.length) {
        this.emitModelsChanged('evren', before, list.map((m) => m[0]));
      }
      return list;
    } finally {
      this.evrenListing = null;
    }
  }
  /**
   * The real connection test the button performs: GET /v1/models with the saved key. The
   * background probe never touches the network (it reports this result instead).
   */
  async testEvren() {
    if (!this.evren.hasKey())
      return { ok: false, message: 'EVREN API anahtarı eklenmemiş. Önce anahtarını kaydet.' };
    try {
      const list = await this.evren.refreshModels();
      if (!list.length) throw Error('EVREN model listesi boş geldi.');
      this.evren.verified = true;
      this.evren.saveState();
      this.auth.evren = true;
      this.authChecked = 0;
      // v1.0.0: the card already says "connected"; the line says only what is new (connected-state READY)
      return { ok: true, message: 'Modeller kullanıma hazır.' };
    } catch (e) {
      this.evren.verified = false;
      this.evren.saveState();
      this.auth.evren = false;
      this.authChecked = 0;
      return {
        ok: false,
        message: e?.message || 'EVREN bağlantısı kurulamadı.',
        // EVREN's own gate, never Charles': the card then shows EVREN's text and the real accept
        terms: e?.code === 'terms_not_accepted',
        reason: typeof e?.code === 'string' ? e.code : 'error',
      };
    }
  }
  /**
   * v0.9.27: one step for "paste the key and connect". The key is saved encrypted first (as
   * before), then checked against EVREN; "connected" is only ever said after that answer.
   */
  async evrenConnect(key) {
    this.evrenKeySave(key);
    return this.testEvren();
  }
  evrenKeySave(key) {
    const value = this.evren.setKey(key);
    this.auth.evren = false;
    this.authChecked = 0;
    return value;
  }
  evrenKeyClear() {
    const value = this.evren.clearKey();
    this.auth.evren = false;
    this.authChecked = 0;
    this.evrenQuotaCache = null;
    return value;
  }
  /**
   * EVREN's own terms, read only after EVREN refused the account for them: { accepted, version,
   * text }. The version is the one that belongs to the text shown, so what is accepted is what
   * was read.
   */
  evrenTerms() {
    return Promise.all([this.evren.termsStatus(), this.evren.termsText()]).then(([status, text]) => ({
      accepted: status.accepted,
      version: text.version ?? status.version,
      text: text.text,
    }));
  }
  /** Accepts that version at EVREN, then runs the real connection test again. */
  async evrenTermsAccept(version) {
    await this.evren.acceptTerms(version);
    return this.testEvren();
  }
  /** Daily token quota for the island gauges (60 s cache; a failed read keeps the last one). */
  async evrenUsage(force = false) {
    const shape = () => ({
      provider: 'evren',
      fiveHour: null,
      weekly: null,
      credits: null,
      blocked: null,
      updatedAt: Date.now(),
      labels: { fiveHour: 'Günlük token' },
      missingWindows: ['weekly'],
    });
    if (this.evrenQuotaPending) return this.evrenQuotaPending;
    if (!force && this.evrenQuotaCache && Date.now() - this.evrenQuotaCache.updatedAt < 60000)
      return this.evrenQuotaCache;
    if (!this.evren.hasKey()) return { ...shape(), unavailable: 'EVREN anahtarı eklenmemiş' };
    this.evrenQuotaPending = (async () => {
      try {
        const value = await this.evren.quota();
        if (value.unavailable && this.evrenQuotaCache?.fiveHour)
          return { ...this.evrenQuotaCache, stale: true, updatedAt: Date.now() };
        this.evrenQuotaCache = value;
        return value;
      } catch (e) {
        if (this.evrenQuotaCache?.fiveHour)
          return { ...this.evrenQuotaCache, stale: true, updatedAt: Date.now() };
        return { ...shape(), unavailable: e?.message || 'Kota bilgisi okunamadı' };
      }
    })();
    try {
      return await this.evrenQuotaPending;
    } finally {
      this.evrenQuotaPending = null;
    }
  }
  /**
   * v0.9.6: one entry per model, with the effort levels it offers. Antigravity lists every
   * level as its own model id ("gemini-4-argon-low/medium/high"), which is one model to the
   * user: the panel next to the picker chooses the level and the id that goes with it.
   * A row may also declare its levels itself (`[id, name, { efforts: [[value, id], …] }]`),
   * which is how an HTTP provider offers levels that are not part of the model id.
   */
  models() {
    const rows = this.allModels().filter(([id]) => this.auth[id.split(':')[0]]);
    const groups = new Map();
    for (const [id, name, extra] of rows) {
      // A row may declare its levels itself (`extra.efforts`), even when the list is empty —
      // that means "this model takes no level at all", not "fall back to the provider set".
      const explicit = extra && Array.isArray(extra.efforts)
        ? extra.efforts.map(([value, effortId, label]) => ({ value, id: effortId || id, label: label || String(value) }))
        : null;
      const ofKit = KIT_IDS.includes(id.split(':')[0]);
      const { base, effort } = ofKit ? { base: id, effort: null } : splitEffort(id);
      const key = explicit || effort ? base : id;
      const group = groups.get(key) || { key, name, variants: [], explicit: null, plainName: ofKit };
      group.name = group.name || name;
      if (explicit !== null) group.explicit = explicit;
      else if (effort) group.variants.push({ id, name, effort });
      groups.set(key, group);
    }
    const models = [];
    for (const [key, group] of groups) {
      const provider = key.split(':')[0];
      const byParam = EFFORT_BY_PARAM.has(provider);
      // Abacus AI is offered with no levels at all ("Otomatik" only) — its transport has no
      // effort parameter, and it is not tested yet.
      // Abacus AI is offered with no levels at all ("Otomatik" only) — its transport has no
      // effort parameter, and it is not tested yet. A row's own list wins over everything,
      // including an empty one ("this model takes no level").
      const offered =
        provider === 'abacus'
          ? []
          : group.explicit !== null
            ? group.explicit
            : group.variants.length
              ? [...group.variants]
                  .sort((a, b) => effortOrder(provider, a.effort) - effortOrder(provider, b.effort))
                  .map((v) => ({ value: v.effort, id: v.id, label: effortLabel(provider, v.effort) }))
              : byParam && !key.endsWith(':auto') && !noEffort(key)
                // gpt / claude / evren carry the level as a request parameter: one row per
                // model, the whole provider set behind it (the id never changes). An
                // "Otomatik" row is the provider's own default and offers nothing.
                ? (EFFORT_LEVELS[provider] || []).map(([value, label]) => ({ value, id: key, label }))
                : [];
      if (!offered.length) {
        // No levels of its own ("Otomatik" rows, Composer, Abacus AI): locked on Otomatik.
        models.push({ id: key, name: group.name, isDefault: false });
        continue;
      }
      // An id-level provider's row points at its default variant (Medium); a parameter
      // provider's row points at the plain id — the level travels beside it, not inside it.
      const chosen = offered.find((v) => v.value === 'medium') || offered.find((v) => v.value === 'low') || offered[0];
      models.push({
        id: byParam ? key : chosen.id,
        name: (group.plainName ? group.name : stripEffortName(group.name)) || key,
        isDefault: false,
        effort: byParam ? '' : chosen.value,
        efforts: offered.map((v) => ({ value: v.value, label: v.label || effortLabel(provider, v.value), id: v.id })),
      });
    }
    return models;
  }
  async refreshGeminiModels() {
    if (this.geminiListing) return this.geminiListing;
    const spec = this.spec('gemini');
    if (!spec.exe || !fs.existsSync(spec.exe)) return this.geminiModels;
    this.geminiListing = (async () => {
      const before = this.geminiModels.map((m) => m[0]);
      const { error, out } = await runOffThread(spec.exe, [...spec.args, 'models'], {
        cwd: path.join(this.dir, 'workspace'),
        env: this.geminiEnv({ background: true }),
        windowsHide: true, timeout: 20000, maxBuffer: 1024 * 1024,
      });
      const list = error ? [] : parseGeminiModels(out);
      if (list.length) {
        this.geminiModels = list;
        try { fs.writeFileSync(path.join(this.dir, 'gemini-models.json'), JSON.stringify(list)); } catch {}
        this.emitModelsChanged('gemini', before, list.map((m) => m[0]));
      }
      return this.geminiModels;
    })();
    try { return await this.geminiListing; }
    finally { this.geminiListing = null; }
  }
  /** v1.0.9: refreshes model catalogs of all signed-in providers (one at a time to avoid UI stalls). */
  async refreshAllModels() {
    if (this.allModelsRefreshing) return this.allModelsRefreshing;
    this.allModelsRefreshing = (async () => {
      const checked = [];
      if (this.auth.gemini) {
        await this.refreshGeminiModels().catch(() => {});
        checked.push('gemini');
      }
      if (this.auth.claude) {
        await this.refreshClaudeModels().catch(() => {});
        checked.push('claude');
      }
      if (this.auth.cursor) {
        await this.refreshCursorModels().catch(() => {});
        checked.push('cursor');
      }
      if (this.auth.abacus) {
        await this.refreshAbacusModels().catch(() => {});
        checked.push('abacus');
      }
      if (this.auth.evren) {
        await this.refreshEvrenModels().catch(() => {});
        checked.push('evren');
      }
      for (const kid of KIT_IDS) {
        if (this.auth[kid]) {
          await this.refreshKitModels(kid).catch(() => {});
          checked.push(kid);
        }
      }
      return checked;
    })();
    try {
      return await this.allModelsRefreshing;
    } finally {
      this.allModelsRefreshing = null;
    }
  }
  // Legacy preferences cannot establish authentication.
  enable(id, value) {
    this.spec(id);
    if (typeof value !== 'boolean') throw Error('Geçersiz bağlantı tercihi.');
    if (!value) this.auth[id] = false;
    return this.status();
  }
  probe(id) {
    // v0.9.6: EVREN has no CLI to ask. The probe only reports what the user's last connection
    // test proved (key saved + verified), so it never needs the network. "Bağlantıyı test et"
    // does the real GET /v1/models check (testEvren).
    if (id === 'evren') return Promise.resolve(this.evren.hasKey() && this.evren.verified === true);
    if (id === 'local') return Promise.resolve(!!this.local?.hasAny());
    const spec = this.spec(id);
    if (!spec.exe || !fs.existsSync(spec.exe)) return Promise.resolve(false);
    // Abacus AI: the result of the user's last connection test (no status command to ask)
    if (id === 'abacus') return Promise.resolve(this.abacus.verified);
    // v0.9.27: GitHub Copilot keeps its session where Charles cannot look, so it reports its last
    // connection test, like Abacus AI
    if (KITS[id]) return Promise.resolve(this.kits[id].verified);
    // Checks never wait for user input or submit a model prompt. They run in a worker thread
    // so launching the CLI cannot stall the main process (see probe-worker.cjs).
    return runOffThread(
      spec.exe,
      [
        ...spec.args,
        ...(id === 'claude'
          ? ['auth', 'status']
          : id === 'cursor'
            ? ['status', '--format', 'json']
            : ['-p', '/usage']),
      ],
      {
        cwd: path.join(this.dir, 'workspace'),
        env: id === 'gemini' ? this.geminiEnv({ background: true }) : this.env,
        windowsHide: true,
        timeout: 15000,
        maxBuffer: 65536,
      },
    ).then(({ error, out, err }) => {
      if (error) return false;
      if (id === 'claude') {
        try {
          const r = JSON.parse(out);
          return r.loggedIn === true && r.authMethod === 'claude.ai';
        } catch {
          return false;
        }
      }
      if (id === 'cursor') {
        try {
          const r = JSON.parse(out);
          return r.isAuthenticated === true && r.hasAccessToken === true;
        } catch {
          return false;
        }
      }
      const text = out + '\n' + err;
      return (
        !!out.trim() &&
        !/authentication required|not signed in|log in|login required|error|failed|unauthorized/i.test(
          text,
        ) &&
        /quota|remaining|usage|credits/i.test(out)
      );
    });
  }
  async refreshAuth(force = false) {
    if (this.authPending && (force || !this.authChecked)) return this.authPending;
    // After the first check, callers get the known state at once and an expired state is
    // re-checked in the background (the check starts three CLIs and can take seconds).
    if (!force && this.authChecked) {
      if (Date.now() - this.authChecked >= AUTH_TTL && !this.authPending)
        void this.refreshAuth(true).catch(() => {});
      return this.status();
    }
    this.authPending = (async () => {
      // One CLI at a time: starting large executables blocks the main process briefly on
      // Windows (antivirus scans each launch); three at once froze the UI for ~0.5 s.
      const results = [];
      for (const id of PROVIDERS)
        results.push([id, await this.probe(id).catch(() => false)]);
      for (const [id, value] of results) {
        // A single slow or failed check (busy PC, CLI timeout) must not drop a signed-in
        // account: its models would vanish and the chat would silently fall back to GPT.
        // Two failed checks in a row, or an explicit disconnect, sign it out.
        this.authFailures = this.authFailures || {};
        if (value) this.authFailures[id] = 0;
        else if (this.auth[id] && (this.authFailures[id] = (this.authFailures[id] || 0) + 1) < 2)
          continue;
        this.auth[id] = value;
      }
      this.authChecked = Date.now();
      // v0.7.3: Cursor's Composer and Grok models (in the background, the list is cached)
      if (this.auth.cursor) void this.refreshCursorModels().catch(() => {});
      if (this.auth.claude) void this.refreshClaudeModels().catch(() => {});
      if (this.auth.gemini) await this.refreshGeminiModels().catch(() => {});
      if (this.auth.abacus) void this.refreshAbacusModels().catch(() => {});
      // v0.9.6: EVREN's model list (cached in providers/evren-models.json; a failed refresh
      // keeps the cached list, so going offline never empties the model picker)
      if (this.auth.evren) void this.refreshEvrenModels().catch(() => {});
      for (const kid of KIT_IDS) if (this.auth[kid]) void this.refreshKitModels(kid).catch(() => {});
      return this.status();
    })();
    try {
      return await this.authPending;
    } finally {
      this.authPending = null;
    }
  }
  async login(id) {
    if (await this.probe(id)) {
      this.auth[id] = true;
      this.authChecked = 0;
      return { opened: false, signedIn: true };
    }
    const spec = this.spec(id),
      quote = (s) => "'" + s.replace(/'/g, "''") + "'";
    if (id === 'abacus' && !spec.exe)
      throw Error(
        'Abacus AI komut satırı aracı bulunamadı. Önce Abacus AI’ın kurulum sayfasındaki adımlarla kur, sonra yeniden dene.',
      );
    if (KITS[id] && !spec.exe) throw Error(`${KITS[id].name} komut satırı aracı bulunamadı. Önce kurulum sayfasındaki adımlarla kur, sonra yeniden dene.`);
    if (!fs.existsSync(spec.exe))
      throw Error('Giriş aracı eksik. Kurulum ZIP dosyasının tamamını çıkar.');
    const script = path.join(this.dir, `login-${id}.ps1`),
      env = subscriptionEnv({}, this.dir);
    if (id === 'gemini') env.USERPROFILE = path.join(this.dir, 'gemini');
    if (id === 'abacus') Object.assign(env, { ABACUS_AUTO_UPDATE: 'off', ABACUS_AUTO_LOAD_AGENTS_MD: 'false' });
    const commands = [
      "$ErrorActionPreference='Stop'",
      ...Object.keys(process.env)
        .filter((k) =>
          /^(ANTHROPIC_|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_GENAI_USE_VERTEXAI)/i.test(
            k,
          ),
        )
        .map((k) => `Remove-Item -LiteralPath ${quote('Env:' + k)} -ErrorAction Ignore`),
      ...Object.entries(env).map(
        ([k, v]) => `[Environment]::SetEnvironmentVariable(${quote(k)},${quote(v)},'Process')`,
      ),
      `Set-Location -LiteralPath ${quote(path.join(this.dir, 'workspace'))}`,
      KITS[id]?.loginHint
        ? KITS[id].loginHint
        : id === 'abacus'
        ? "Write-Host 'Charles: Abacus AI acilinca /login yazip hesabinla giris yap. Bitince /exit yaz, pencereyi kapat ve Charles ayarlarinda Baglantiyi kontrol et dugmesine bas. (Abacus AI: type /login, then /exit and press Check connection in Charles.)'"
        : "Write-Host 'Charles: Abonelik hesabinizi secin. API / Console secmeyin.'",
      '& ' +
        quote(spec.exe) +
        ' ' +
        [
          ...spec.args,
          ...(id === 'claude' ? ['auth', 'login', '--claudeai'] : id === 'cursor' ? ['login'] : KITS[id]?.loginArgs || []),
        ]
          .map(quote)
          .join(' '),
      "Write-Host 'Giris islemi bitti. Bu pencereyi kapatabilirsiniz.'",
    ];
    fs.writeFileSync(script, '\uFEFF' + commands.join('\r\n'), 'utf8');
    // A detached child with ignored stdio is not an interactive login console.
    // Let Windows create a dedicated console with its own input/output handles.
    const shell = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32/WindowsPowerShell/v1.0/powershell.exe',
    );
    const inner = Buffer.from(commands.join('\r\n'), 'utf16le').toString('base64');
    const launch = `$ErrorActionPreference='Stop'; $p=Start-Process -FilePath ${quote(shell)} -ArgumentList @('-NoProfile','-NoExit','-ExecutionPolicy','Bypass','-EncodedCommand','${inner}') -WindowStyle Normal -PassThru; $p.Id`;
    return new Promise((resolve, reject) =>
      execFile(
        shell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(launch, 'utf16le').toString('base64'),
        ],
        { cwd: this.dir, env: this.env, windowsHide: true, timeout: 15000, encoding: 'utf8' },
        (error, out) => {
          if (error || !/^\d+$/m.test(out.trim()))
            reject(
              Error(
                'Hesap giriş penceresi açılamadı. Windows terminal erişimini kontrol edip yeniden dene.',
              ),
            );
          else resolve({ opened: true, pid: Number(out.trim()) });
        },
      ),
    );
  }
  async send(agent, args) {
    const signal = args.subagent || args.background ? args.signal : null;
    signal?.throwIfAborted();
    // v1.2.4: a setting that still holds one of the two removed rows (MODELS) runs on the account's default
    if (/^gemini:(pro|flash)$/.test(args.model)) args = { ...args, model: 'gemini:auto' };
    if (!this.allModels().some(([id]) => id === args.model)) throw Error('Model bulunamadı.');
    const cut = args.model.indexOf(':');
    const provider = args.model.slice(0, cut),
      model = args.model.slice(cut + 1);
    if (agent.busy || this.jobs.has(agent)) throw Error('Önce etkin yanıtı durdur.');
    const earlyAbort = new AbortController();
    const id = randomUUID();
    const pendingJob = {
      pending: true,
      cancelled: false,
      steered: false,
      charlesAbort: earlyAbort,
      kill() {
        this.cancelled = true;
        try {
          earlyAbort.abort();
        } catch {}
      },
    };
    this.jobs.set(agent, pendingJob);
    const clearPending = () => {
      if (this.jobs.get(agent) === pendingJob) this.jobs.delete(agent);
    };
    try {
      return await this.startProviderTurn(agent, args, { provider, model, signal, id, pendingJob, clearPending });
    } finally {
      // Early validation, image reads and CLI preparation can reject before a process exists.
      try {
        pendingJob.undo?.(); // v1.2.4: its MCP registration and its own agy profile go too
      } catch {}
      if (!pendingJob.started) imagesKit.removeStaged(args.continued?.dir); // stopped before Cursor went on in it
      clearPending();
    }
  }
  async startProviderTurn(agent, args, { provider, model, signal, id, pendingJob, clearPending }) {
    const abortIfCancelled = () => {
      if (!pendingJob.cancelled) return false;
      clearPending();
      agent.busy = false;
      agent.publish('agent', {
        method: 'turn/completed',
        params: {
          turn: {
            id,
            status: 'interrupted',
            ...(pendingJob.steered ? { reason: 'steer' } : {}),
          },
        },
      });
      return true;
    };
    try {
      await this.refreshAuth();
    } catch (e) {
      clearPending();
      throw e;
    }
    if (abortIfCancelled()) return { turnId: id };
    signal?.throwIfAborted();
    if (!this.auth[provider]) {
      clearPending();
      throw Error('Önce ayarlardan bu sağlayıcıyı bağla.');
    }
    // v0.9.25: the + menu's choices work on every connection that can do them (provider-drawing.cjs)
    const task = String(args.task || '');
    if (task && !['image', 'web', 'research'].includes(task)) {
      clearPending();
      throw Error('Geçersiz araç seçimi.');
    }
    if (task && !drawing.supports(args.model, task)) {
      clearPending();
      throw Error(drawing.unsupportedMessage(task));
    }
    if (args.mode === 'project' && !args.cwd) {
      clearPending();
      throw Error('Proje modu için klasör seç.');
    }
    // v0.9.6: the level the panel chose. It is checked against the model's own set right here,
    // so nothing invented upstream can reach a CLI flag or a request body. An id-level
    // provider ("gemini-4-argon-high") carries the level inside the id and gets no parameter.
    const effort = String(args.effort || '').trim();
    const row = this.models().find((m) => m.id === args.model || (m.efforts || []).some((e) => e.id === args.model));
    if (effort && !(row?.efforts || []).some((e) => e.value === effort)) {
      clearPending();
      throw Error('Bu model için geçerli bir efor seçimi değil.');
    }
    // v0.8.7: Claude and Gemini take images too (app/ai/provider-images.cjs)
    let texts, images, claudeImages, evrenImages;
    try {
      ({ texts, images } = imagesKit.splitAttachments(provider, args.attachments));
      claudeImages = provider === 'claude' && images.length ? await imagesKit.loadImages(images, this.shrinkImage) : null;
      // v0.9.25: EVREN takes the pictures in the request itself (OpenAI-style image_url parts)
      evrenImages = ['evren', 'local'].includes(provider) && images.length
        ? await imagesKit.loadImages(images, this.shrinkImage, { convertWebp: provider === 'local' }) : null;
    } catch (e) {
      clearPending();
      throw e;
    }
    if (abortIfCancelled()) return { turnId: id };
    if (agent.busy) {
      clearPending();
      throw Error('Önce etkin yanıtı durdur.');
    }
    // v0.9.26: Charles' own Antigravity update (updateAgy) finishes before agy starts again
    if (provider === 'gemini' && this.agyUpdatePending) await this.agyUpdatePending;
    if (abortIfCancelled()) return { turnId: id };
    signal?.throwIfAborted();
    if (agent.busy) {
      clearPending();
      throw Error('Önce etkin yanıtı durdur.');
    }
    const spec = this.spec(provider);
    const isHttp = !!spec.http;
    if (!isHttp && (!spec.exe || !fs.existsSync(spec.exe))) {
      clearPending();
      throw Error(
        provider === 'abacus'
          ? 'Abacus AI komut satırı aracı bulunamadı. Kurduktan sonra Ayarlar’daki AI Modelleri sayfasında Bağlantıyı kontrol et’e bas.'
          : KITS[provider]
            ? `${KITS[provider].name} komut satırı aracı bulunamadı. Kurduktan sonra Ayarlar’daki AI Modelleri sayfasında Bağlantıyı kontrol et’e bas.`
            : 'Sağlayıcının resmi aracı bulunamadı. Kurulum paketini yeniden çıkar.',
      );
    }
    const isAbacus = provider === 'abacus';
    // Local models use the same trusted, turn-scoped function tools as EVREN.
    const isLocal = provider === 'local';
    const noLocalTools = isLocal && this.local.toolsAvailable?.(model) === false;
    // v1.2.4: Ayarlar → "İnternet erişimi" (main.cjs; never for a turn with outside content)
    const internet = !noLocalTools && args.internet === true && !args.untrusted && args.background !== true;
    // v0.9.27: GitHub Copilot (cli-kits.cjs)
    const kit = KITS[provider] || null;
    let kitError = '';
    let exitCode = 0;
    const workspace = path.join(this.dir, 'workspace');
    // Antigravity, Cursor and Abacus open the pictures from a folder of their own
    let staged = null;
    try {
      staged = (['gemini', 'cursor', 'abacus'].includes(provider) || kit) && images.length ? await imagesKit.stageImages(workspace, id, images) : null;
    } catch (e) {
      clearPending();
      throw e;
    }
    if (abortIfCancelled()) {
      if (staged) imagesKit.removeStaged(staged.dir);
      return { turnId: id };
    }
    if (signal?.aborted) {
      clearPending();
      if (staged) imagesKit.removeStaged(staged.dir);
      signal.throwIfAborted();
    }
    // copying many pictures takes a moment: nothing may have started meanwhile
    if (staged && agent.busy) {
      clearPending();
      imagesKit.removeStaged(staged.dir);
      throw Error('Önce etkin yanıtı durdur.');
    }
    // v1.0.8: a Cursor chat that may reach files (named folders, "Tam erişim") runs in a folder of its
    // own, never in Charles' chat workspace whose .cursor settings deny everything (provider-tools.cjs).
    // It lives where picture folders do, so the same cleanup removes it.
    const folders = Array.isArray(args.folders) ? args.folders : [];
    const isSubagent = args.subagent === true;
    const subagentCommands = isSubagent && !args.untrusted && args.allowCommands === true;
    const reachNow = require('./provider-tools.cjs').fileAccess({
      mode: args.mode,
      access: args.access,
      projectDir: args.mode === 'project' ? args.cwd : null,
      folders,
      allowCommands: !isSubagent || subagentCommands,
      chatWrite: false,
      readEverywhere: isSubagent && !args.untrusted && args.fullRead === true && args.access === 'ask',
      projectCommands: subagentCommands && args.access === 'auto' && args.mode === 'project',
    });
    // v1.1.2 / v1.1.8: real agent-controlled subagent tools + built-in AI extension tools
    // Child agents get a separate CLI-Anything planning interface only, never the parent tool set.
    const allowSubagentTools =
      !noLocalTools && args.background !== true &&
      !args.untrusted &&
      !task &&
      Boolean(args.subagentCtx) &&
      !isAbacus &&
      !isSubagent;
    const aiExt = noLocalTools ? null : isSubagent && args.childTools && !args.untrusted && !task ? args.childTools
      : isSubagent && args.cliAnythingChild === true && !args.untrusted && !task
      ? require('./extensions/cli-anything.cjs').childTools()
      : args.background !== true && !args.untrusted && !task && !isSubagent && args.aiExt && typeof args.aiExt === 'object'
        ? args.aiExt
        : null;
    const aiExtMcpTools = !isAbacus && aiExt && typeof aiExt.mcpTools === 'function' ? aiExt.mcpTools() : [];
    // v1.2.4: agy lists a page reader (read_url_content) but never gives it to the model in a run without
    // a window, whatever its rules allow (checked live with 1.4.7): it could search and open nothing.
    // Charles' own reader stands in, over the same loopback server. It opens public addresses only.
    const webFetchPermDenied = Boolean(
      args.subagentCtx?.permissionManager?.isToolDenied?.({
        projectKey: args.subagentCtx?.projectKey || '',
        chatId: String(args.subagentCtx?.chatId || args.subagentCtx?.parentId || ''),
        serverId: INTERNAL_SERVERS.WEB,
        toolName: 'web_fetch',
      }) ||
        args.subagentCtx?.permissionManager?.getLevel?.({
          projectKey: args.subagentCtx?.projectKey || '',
          chatId: String(args.subagentCtx?.chatId || args.subagentCtx?.parentId || ''),
          serverId: INTERNAL_SERVERS.WEB,
          toolName: 'web_fetch',
        }) === 'deny',
    );
    const runGatedWebTool = (n, a, sig, extra) =>
      gatedWebTool(n, a, sig, { ctx: args.subagentCtx, recordCall: args.aiExt?.recordCall, provider, ...extra });
    const pageTools =
      provider === 'gemini' && !args.untrusted && args.background !== true && !isSubagent && args.video !== true &&
      !webFetchPermDenied &&
      !aiExt?.webToolsManaged &&
      (internet || task === 'web' || task === 'research' || (!task && args.voice !== true && (args.access === 'full' || args.mode === 'project'))) &&
      !aiExtMcpTools.some((t) => t.name === 'web_fetch')
        ? [webTools.PAGE_MCP_TOOL]
        : [];
    const allowAnyMcp = allowSubagentTools || aiExtMcpTools.length > 0 || pageTools.length > 0;
    let mcpTurn = null;
    let mcpMulti = null;
    let mcpServices = [];
    let mcpConfigFile = null;
    let webFetchServerName = 'charles_subagents';
    const turnAbort = allowAnyMcp && !isHttp ? new AbortController() : null;
    let stillWaiting = null; // set once the process runs: a wait for subagents counts as work
    const cleanupSubagentMcp = (goesOn = pendingJob.steered) => {
      try {
        turnAbort?.abort?.(goesOn ? steerReason() : undefined);
      } catch {}
      try {
        mcpMulti?.dispose?.();
      } catch {}
      mcpMulti = null;
      try {
        mcpTurn?.dispose?.();
      } catch {}
      mcpTurn = null;
      mcpServices = [];
      if (mcpConfigFile) {
        try {
          fs.rmSync(mcpConfigFile, { force: true });
        } catch {}
        mcpConfigFile = null;
      }
    };
    const wantCliMcp = allowAnyMcp && !isHttp && (provider !== 'cursor' || args.mode !== 'project');
    const wantsMultiMcp = Boolean(PROVIDER_CAPABILITIES[provider]?.multiServer && typeof this.subagentMcp?.registerMultiTurn === 'function');
    const registerSingleCompatMcp = async () => {
      const turn = await this.subagentMcp.registerTurn({
        ...(args.subagentCtx || {}),
        includeSubagents: allowSubagentTools,
        extraTools: [...aiExtMcpTools, ...pageTools],
        extraExecute: aiExt?.execute || pageTools.length
          ? (n, a, sig) =>
              pageTools.some((t) => t.name === n)
                ? runGatedWebTool(n, a, sig)
                : aiExt?.execute
                  ? aiExt.execute(n, a, sig)
                  : Promise.resolve({ ok: false, text: 'Bilinmeyen araç: ' + n })
          : null,
        signal: turnAbort.signal,
        mcpWaitSliceMs: args.subagentCtx?.mcpWaitSliceMs ?? mcpWaitSlice(provider),
        handover: provider === 'cursor', // it cannot wait: resumeOnNews below
        alive: () => stillWaiting?.(),
      });
      return turn;
    };
    if (wantCliMcp) {
      if (wantsMultiMcp) {
        try {
          const serviceMap = {};
          if (allowSubagentTools) {
            serviceMap[INTERNAL_SERVERS.SUBAGENTS] = {
              ctx: {
                ...(args.subagentCtx || {}),
                includeSubagents: true,
                signal: turnAbort.signal,
                mcpWaitSliceMs: args.subagentCtx?.mcpWaitSliceMs ?? mcpWaitSlice(provider),
                handover: false,
                alive: () => stillWaiting?.(),
              },
            };
          }
          const groups = aiExt?.serviceGroups && typeof aiExt.serviceGroups === 'object' ? aiExt.serviceGroups : null;
          if (groups) {
            for (const sid of [INTERNAL_SERVERS.CODE, INTERNAL_SERVERS.WEB, INTERNAL_SERVERS.MEMORY, INTERNAL_SERVERS.EXTERNAL]) {
              const g = groups[sid];
              if (g && Array.isArray(g.tools) && g.tools.length) {
                serviceMap[sid] = {
                  tools: [...g.tools],
                  execute: (n, a, opts) => g.execute(n, a, opts?.signal ?? turnAbort.signal),
                };
              }
            }
          } else if (aiExtMcpTools.length && typeof aiExt?.execute === 'function') {
            serviceMap[INTERNAL_SERVERS.CODE] = {
              tools: [...aiExtMcpTools],
              execute: (n, a, opts) => aiExt.execute(n, a, opts?.signal ?? turnAbort.signal),
            };
          }
          if (pageTools.length) {
            const existingWeb = serviceMap[INTERNAL_SERVERS.WEB];
            if (existingWeb) {
              const prevExec = existingWeb.execute;
              existingWeb.tools = [...existingWeb.tools, ...pageTools];
              existingWeb.execute = (n, a, opts) =>
                pageTools.some((t) => t.name === n)
                  ? runGatedWebTool(n, a, opts?.signal ?? turnAbort.signal)
                  : prevExec(n, a, opts);
            } else {
              serviceMap[INTERNAL_SERVERS.WEB] = {
                tools: [...pageTools],
                execute: (n, a, opts) => runGatedWebTool(n, a, opts?.signal ?? turnAbort.signal),
              };
            }
            webFetchServerName = INTERNAL_SERVERS.WEB;
          } else if (serviceMap[INTERNAL_SERVERS.WEB]?.tools?.some((t) => t.name === 'web_fetch')) {
            webFetchServerName = INTERNAL_SERVERS.WEB;
          }
          mcpMulti = await this.subagentMcp.registerMultiTurn({
            services: serviceMap,
            signal: turnAbort.signal,
            alive: () => stillWaiting?.(),
          });
          mcpServices = mcpMulti?.services || [];
          if (!mcpServices.length) {
            mcpMulti?.dispose?.();
            mcpMulti = null;
          }
        } catch {
          mcpMulti = null;
          mcpServices = [];
        }
      }
      if (!mcpServices.length) {
        try {
          mcpTurn = await registerSingleCompatMcp();
          if (mcpTurn) {
            mcpServices = [{
              serverName: mcpTurn.serverName,
              url: mcpTurn.url,
              token: mcpTurn.token,
              tools: [
                ...(allowSubagentTools ? require('./subagent-tool.cjs').mcpTools() : []),
                ...aiExtMcpTools,
                ...pageTools,
              ],
              dispose: mcpTurn.dispose,
            }];
            webFetchServerName = mcpTurn.serverName;
          }
        } catch {
          mcpTurn = null;
          mcpServices = [];
        }
      }
      const hasMcp = mcpServices.length > 0;
      pendingJob.undo = cleanupSubagentMcp;
      if ((args.steer || args.continued) && allowSubagentTools) args.subagentCtx.subagents?.adoptBatches?.(args.subagentCtx.parentId, turnAbort.signal);
      if (hasMcp && agent.busy) {
        clearPending();
        cleanupSubagentMcp();
        imagesKit.removeStaged(staged?.dir);
        throw Error('Önce etkin yanıtı durdur.');
      }
      if (hasMcp && (provider === 'claude' || provider === 'copilot')) {
        const mcpDir = path.join(workspace, '.charles-mcp');
        fs.mkdirSync(mcpDir, { recursive: true });
        mcpConfigFile = path.join(mcpDir, `${provider}-${id}.json`);
        const mcpServersObj = {};
        for (const srv of mcpServices) {
          const exactTools = (srv.tools || []).map((t) => t.name).filter(Boolean);
          if (provider === 'copilot' && !exactTools.length) continue;
          mcpServersObj[srv.serverName] =
            provider === 'copilot'
              ? { type: 'http', url: srv.url, headers: { Authorization: `Bearer ${srv.token}` }, tools: exactTools, timeout: MCP_CALL_MS }
              : { type: 'http', url: srv.url, headers: { Authorization: `Bearer ${srv.token}` } };
        }
        fs.writeFileSync(mcpConfigFile, JSON.stringify({ mcpServers: mcpServersObj }));
      }
    }
    const mcpActive = mcpServices.length > 0;
    const mcpToolsByServer = Object.fromEntries(
      mcpServices.map((srv) => [srv.serverName, (srv.tools || []).map((t) => t.name)]),
    );
    const mcpServerNames = mcpServices.map((srv) => srv.serverName);
    let ownDir = null;
    // v1.2.4: Cursor goes on in the conversation it had begun (resumeOnNews), which belongs to its folder
    const cursorSession = (provider === 'cursor' && args.continued?.session) || null;
    const cursorReadOnlyFull = provider === 'cursor' && reachNow.everywhere && !reachNow.write;
    // the pictures its subagents shared; a conversation that goes on has the earlier ones already
    const sharedPictures = provider === 'cursor' ? args.continued?.pictures || [] : [];
    const sharedFrom = cursorSession ? sharedPictures.length - 1 : 0;
    if (cursorSession) ownDir = args.continued.dir;
    else if (provider === 'cursor' && !staged && (sharedPictures.some((p) => p?.length) || cursorReadOnlyFull || (args.mode !== 'project' && (reachNow.everywhere || reachNow.dirs.length || mcpActive || internet)))) {
      ownDir = path.join(workspace, '.charles-images', id);
      fs.mkdirSync(ownDir, { recursive: true });
    }
    // Sign-in was verified by refreshAuth above (claude.ai subscription only, see probe);
    // no extra `claude auth status` launch before every message.
    // v1.2.3: top-level Claude runs keep stream-json input open so extra instructions steer in-place.
    const claudeStreamInput = provider === 'claude' && !isSubagent && args.background !== true;
    const planArgs = {
      subagent: isSubagent,
      allowCommands: !isSubagent || subagentCommands,
      fullRead: isSubagent && !args.untrusted && args.fullRead === true,
      voice: args.voice === true,
      provider,
      model,
      effort: EFFORT_BY_PARAM.has(provider) ? effort : '',
      mode: args.mode,
      access: args.access,
      projectDir: args.mode === 'project' ? args.cwd : null,
      workspace,
      images: images.length > 0,
      streamInput: claudeStreamInput,
      imageDir: staged?.dir || null,
      task,
      // v1.1.2 / v1.1.8 / v1.2.6: per-turn loopback multi-service MCP for subagents, extensions & external tools
      claudeMcpFile: provider === 'claude' ? mcpConfigFile : null,
      claudeMcpToolsByServer: provider === 'claude' && mcpActive ? mcpToolsByServer : undefined,
      subagentMcp: mcpActive,
      includeSubagentMcp: allowSubagentTools,
      claudeExtraMcpTools: mcpMulti ? [] : aiExtMcpTools.map((t) => t.name),
      mcpServers: mcpActive ? mcpServerNames : [],
      mcpServerNames: mcpActive ? mcpServerNames : [],
      mcpToolsByServer: mcpActive ? mcpToolsByServer : undefined,
      subagentMcpFile: provider === 'copilot' ? mcpConfigFile : null,
      // v1.0.7: folders the user named in this chat (main.cjs; none in a turn with outside content)
      folders,
      ownDir,
      internet,
    };
    // Abacus AI takes the message on its command line (-p), so its plan is made once the full
    // message is known (below); this first plan only says where it runs. EVREN has no CLI: the
    // plan only carries the same fields the answer flow below reads.
    // v1.0.8: EVREN works with files and commands through Charles' own tools (evren-tools.cjs), with the
    // same reach as every other connection
    let plan;
    let sharedFiles = [];
    try {
      if (sharedPictures.length) sharedFiles = imagesKit.stageShared(staged?.dir || ownDir, sharedPictures, sharedFrom);
      plan = isHttp
        ? { cli: [], cwd: args.mode === 'project' && args.cwd ? args.cwd : workspace, timeoutMs: 600000, tools: args.mode === 'project' && !!args.cwd, reach: reachNow }
        : isAbacus
          ? abacus.abacusPlan({ ...planArgs, prompt: '.' })
          : kit
            ? kit.plan({ ...planArgs, prompt: '.' }, this.kitContext())
            : launchPlan(planArgs);
    } catch (e) {
      clearPending();
      cleanupSubagentMcp();
      imagesKit.removeStaged(staged?.dir);
      imagesKit.removeStaged(ownDir);
      throw e;
    }
    // v1.2.3: an extra instruction stopped this chat's Antigravity run: go on in that conversation
    // (its steps and files are in it) instead of starting the task over. Used once, in the same
    // place only, and never between a turn with outside content and one without.
    const sharedGemini = path.join(this.dir, 'gemini');
    const stoppedAt = agent.agyResume || null;
    agent.agyResume = null;
    const resumeId =
      provider === 'gemini' && args.resumePrompt && !args.freshConversation && stoppedAt &&
      stoppedAt.cwd === plan.cwd && stoppedAt.mode === args.mode && !stoppedAt.untrusted && !args.untrusted &&
      // v1.2.4: never into the shared profile while another chat works in it: that one's rules are there
      (stoppedAt.home !== sharedGemini || !this.geminiMainConfig) &&
      fs.existsSync(path.join(stoppedAt.home, '.gemini/antigravity-cli/conversations', stoppedAt.id + '.db'))
        ? stoppedAt.id
        : null;
    if (resumeId) plan.cli.push('--conversation', resumeId);
    else if (stoppedAt) this.dropIsolatedGemini(stoppedAt.home);
    if (cursorSession) plan.cli.push('--resume', cursorSession);
    const told = args.continued?.told || [];
    const userPrompt = resumeId ? args.resumePrompt : cursorSession ? told.at(-1) : [args.prompt, ...told].join('\n\n');
    // v1.2.4: the user's chat keeps the shared profile (its conversations can be continued there). Every
    // other agy that may run beside it, a subagent, a background job or a second chat, has its own.
    const ownGemini = provider === 'gemini' && (resumeId ? stoppedAt.home !== sharedGemini : args.background === true || !!this.geminiMainConfig);
    const agyHome = resumeId ? stoppedAt.home : ownGemini ? this.isolatedGemini(id) : sharedGemini;
    const agySettingsPath = path.join(agyHome, '.gemini/antigravity-cli/settings.json');
    const agyMcpDir = path.join(agyHome, '.gemini/config');
    const agyMcpPath = path.join(agyMcpDir, 'mcp_config.json');
    // `keep`: an extra instruction goes on in this conversation, so its profile stays for that run
    const restoreGeminiConfig = (keep = false) => {
      // finish() still reads the pictures of the answer from it in this tick
      if (ownGemini && !keep) return void setImmediate(() => this.dropIsolatedGemini(agyHome));
      if (provider !== 'gemini' || (!ownGemini && this.geminiMainConfig?.id !== id)) return;
      if (!ownGemini) this.geminiMainConfig = null;
      try {
        fs.writeFileSync(agyMcpPath, JSON.stringify({ mcpServers: {} }));
      } catch {}
    };
    pendingJob.undo = () => {
      cleanupSubagentMcp();
      restoreGeminiConfig();
    };
    if (plan.geminiSettings) {
      const agyMcpServers = {};
      for (const srv of mcpServices) {
        agyMcpServers[srv.serverName] = {
          disabled: false,
          url: srv.url,
          headers: { Authorization: `Bearer ${srv.token}` },
          timeoutSeconds: MCP_CALL_MS / 1000, // the one field agy reads (checked with 1.4.7 and 1.6.3)
        };
      }
      const agyMcpPayload = { mcpServers: agyMcpServers };
      fs.writeFileSync(agySettingsPath, JSON.stringify(plan.geminiSettings));
      fs.mkdirSync(agyMcpDir, { recursive: true });
      fs.writeFileSync(agyMcpPath, JSON.stringify(agyMcpPayload));
      if (!ownGemini) this.geminiMainConfig = { id };
    }
    // v0.9.25: Cursor reads the pictures in their own folder, guarded by Charles' hook. Without the
    // hook files Cursor would let every read through, so the message stops instead.
    // v1.0.8: with "Tam erişim" the own folder's settings deny nothing but MCP and need no hook.
    if (plan.cursorFolder && plan.cursorOpen) {
      fs.mkdirSync(path.join(plan.cursorFolder, '.cursor'), { recursive: true });
      const commandsAllowed = plan.cursorCommands !== false;
      const writeAllowed = plan.cursorReadOnly !== true;
      const cursorNode = path.join(this.root, 'tools/cursor/node.exe');
      const cursorHook = path.join(__dirname, 'cursor-hook.cjs');
      const openConf = require('./provider-tools.cjs').cursorOpenConfig({
        allowSubagents: Boolean(plan.cursorSubagentMcp),
        commands: commandsAllowed,
        write: writeAllowed,
        node: fs.existsSync(cursorNode) ? cursorNode : '',
        hook: fs.existsSync(cursorHook) ? cursorHook : '',
        web: plan.cursorWeb === true,
        mcpTools: aiExtMcpTools.map((t) => t.name),
        mcpServers: plan.cursorMcpServers,
        mcpToolsByServer: plan.cursorMcpToolsByServer,
      });
      fs.writeFileSync(path.join(plan.cursorFolder, '.cursor/cli.json'), JSON.stringify(openConf.cli));
      if (openConf?.hooks) {
        fs.writeFileSync(path.join(plan.cursorFolder, '.cursor/hooks.json'), JSON.stringify(openConf.hooks));
      }
    } else if (plan.cursorFolder) {
      const node = path.join(this.root, 'tools/cursor/node.exe');
      const hook = path.join(__dirname, 'cursor-hook.cjs');
      if (!fs.existsSync(node) || !fs.existsSync(hook)) {
        clearPending();
        cleanupSubagentMcp();
        imagesKit.removeStaged(staged?.dir);
        imagesKit.removeStaged(ownDir);
        throw Error('Cursor görselleri güvenle açamıyor: kurulum dosyaları eksik. Kurulumu onar ya da başka bir model seç.');
      }
      const conf = require('./provider-tools.cjs').cursorPictureConfig(plan.cursorFolder, node, hook, plan.cursorReadable || [], {
        allowSubagents: Boolean(plan.cursorSubagentMcp),
        allowWrite: Boolean(plan.cursorWrite),
        web: plan.cursorWeb === true,
        mcpTools: aiExtMcpTools.map((t) => t.name),
        mcpServers: plan.cursorMcpServers,
        mcpToolsByServer: plan.cursorMcpToolsByServer,
      });
      fs.mkdirSync(path.join(plan.cursorFolder, '.cursor'), { recursive: true });
      fs.writeFileSync(path.join(plan.cursorFolder, '.cursor/cli.json'), JSON.stringify(conf.cli));
      fs.writeFileSync(path.join(plan.cursorFolder, '.cursor/hooks.json'), JSON.stringify(conf.hooks));
    }
    if (abortIfCancelled()) {
      restoreGeminiConfig();
      cleanupSubagentMcp();
      imagesKit.removeStaged(staged?.dir);
      imagesKit.removeStaged(ownDir);
      return { turnId: id };
    }
    if (plan.cursorFolder && plan.cursorSubagentMcp && mcpActive) {
      const cursorServers = {};
      for (const srv of mcpServices) {
        cursorServers[srv.serverName] = {
          url: srv.url,
          headers: { Authorization: `Bearer ${srv.token}` },
        };
      }
      fs.writeFileSync(
        path.join(plan.cursorFolder, '.cursor/mcp.json'),
        JSON.stringify({ mcpServers: cursorServers }),
      );
    }
    agent.busy = true;
    agent.stagedImages = staged?.dir || null;
    const emit = (method, params) => {
      if (params?.item?.type === 'commandExecution' && !params.item.cwd)
        params = { ...params, item: { ...params.item, cwd: plan.cwd } };
      agent.publish('agent', { method, params });
    };
    emit('turn/started', { turn: { id } });
    // v0.9.25: pictures this answer creates go out as GPT's imageGeneration items, so the chat shows
    // the same "Görsel oluşturuluyor" card and then the same image card.
    const cards = [];
    const drawStart = () => {
      const iid = `${id}-img-${cards.length + 1}`;
      cards.push(iid);
      emit('item/started', { item: { id: iid, type: 'imageGeneration', status: 'inProgress' } });
    };
    const drawEnd = (iid, result) =>
      emit('item/completed', { item: result ? { id: iid, type: 'imageGeneration', status: 'completed', result } : { id: iid, type: 'imageGeneration', status: 'failed' } });
    // v1.1.8: an SVG becomes its picture as soon as it is written. Its card used to wait for the end of
    // the whole turn, which is an hour later when the model goes on working with its tools.
    const drawn = new Map(); // SVG → a promise of its picture (null: it could not be drawn)
    const drawSvg = (svg) => {
      if (!drawn.has(svg)) {
        if (drawn.size >= drawing.MAX_DRAWINGS) return Promise.resolve(null);
        while (cards.length <= drawn.size) drawStart();
        const iid = cards[drawn.size];
        drawn.set(
          svg,
          (async () => this.renderSvg(svg))()
            .catch(() => null)
            .then((result) => {
              drawEnd(iid, result);
              return result;
            }),
        );
      }
      return drawn.get(svg);
    };
    /** Closes every card that is still open; `results`: pictures that were not drawn from an SVG. */
    const drawFinish = async (results = []) => {
      await Promise.all(drawn.values());
      const open = cards.slice(drawn.size);
      results.forEach((result, i) => drawEnd(open[i] || `${id}-img-${drawn.size + i + 1}`, result));
      for (const iid of open.slice(results.length)) drawEnd(iid, null);
    };
    /** Draws the SVGs of an answer → the text without them (Claude, EVREN, Copilot). */
    const drawSvgs = async (answer) => {
      // v1.2.4: a video storyboard is JSON whose scenes hold SVGs: they stay where they are
      if (args.video === true) return answer;
      const { text: rest, svgs } = drawing.extractDrawings(answer);
      if (!svgs.length) return answer;
      const results = await Promise.all(svgs.map(drawSvg));
      return rest || (results.some(Boolean) ? '' : 'Çizim resme dönüştürülemedi.');
    };
    /** The model's own words while it works: a drawing in them opens its card and completes it. */
    const drawSpoken = (text) => {
      if (args.video !== true && typeof text === 'string') for (const svg of drawing.extractDrawings(text).svgs) void drawSvg(svg);
    };
    // These CLIs report no tool steps. When the answer is based on a document or on
    // mail Charles fetched, report one reading step so Slime shows its reading animation.
    const mailData = /<mail_verisi>/.test(args.prompt);
    const reading = mailData || (args.attachments || []).length > 0;
    const readItem = (status) => ({
      id: id + '-read',
      type: 'mcpToolCall',
      tool: 'read_document',
      status,
      command: mailData ? 'E-postalar okunuyor' : images.length && !texts.length ? 'Görsel inceleniyor' : 'Belge okunuyor',
    });
    if (reading) emit('item/started', { item: readItem('inProgress') });
    if (plan.tools)
      emit('item/started', {
        item: {
          id: id + '-work',
          type: 'mcpToolCall',
          tool: 'project',
          status: 'inProgress',
          command: 'Proje klasöründe çalışıyor: ' + plan.cwd,
        },
      });
    // v1.0.7: the model is told what it can really reach (provider-tools.cjs accessPrompt): the project,
    // the folders named in the chat, "Tam erişim" with commands, or nothing.
    // v1.0.8: EVREN too (its tools are Charles' own, evren-tools.cjs)
    const reach = plan.reach || null;
    const accessHeader =
      require('./provider-tools.cjs').accessPrompt(reach, { project: plan.tools ? plan.cwd : null, access: args.access }) +
      (internet
        ? isHttp
          ? 'İnternet erişimin var: wiki_search ile Vikipedi’de arayabilir, web_fetch ile herkese açık bir web sayfasını açıp okuyabilirsin. Güncel bilgi gerektiğinde kullan ve açtığın sayfaların adresini yaz.\n'
          : require('./provider-tools.cjs').INTERNET_RULE
        : '') +
      (pageTools.length && mcpActive
        ? 'Bir web sayfasını açmak için ' + webFetchServerName + ' MCP sunucusundaki web_fetch aracını call_mcp_tool ile çağır ({"url":"https://…"}); arama için search_web kullan. Kullanıcı bir adres verdiyse arama sonucuyla yetinme, o sayfayı aç. Sayfa açmak için komut çalıştırma.\n'
        : '');
    // nothing to encourage when the permissions closed run_subagents
    const teamInstruction = require('./subagent-tool.cjs').isSubagentToolAllowed('run_subagents', args.subagentCtx || {})
      ? args.subagentTools?.teamInstruction
      : '';
    const subagentToolsActive = isHttp
      ? allowSubagentTools
      : provider === 'cursor'
        ? Boolean(plan.cursorSubagentMcp && mcpActive && allowSubagentTools)
        : Boolean(mcpActive && allowSubagentTools);
    const aiExtHeader =
      (aiExtMcpTools.length && !isHttp && !mcpActive) || (isAbacus && aiExt?.instructions)
        ? 'Bu bağlantıda Charles eklenti araçları (charles_* ve aşağıda adı geçen araçlar) çağrılamaz. Aşağıdaki çalışma kurallarını ve hazır verilen bilgileri kullan; araç çağırmayı deneme.\n' + String(aiExt?.instructions || '')
        : aiExt?.instructions
          ? String(aiExt.instructions)
          : '';
    // Voice turns skip chat-only formatting, drawing, and question-card rules to minimize prompt size and latency.
    const prompt = args.voice === true
      ? (
          require('../core/untrusted.cjs').SECURITY_RULE.trim() +
          '\n' +
          args.prompt +
          '\n' +
          texts.map((a) => a.text).join('\n')
        )
      : (
          (noLocalTools
            ? 'Araç, dosya, internet, AI Eklentileri ve alt ajan erişimi yok. Bunlar istenirse kullanıcıya Ayarlar → AI Modelleri bölümünden Qwen3.5 4B’yi indirmesi gerektiğini söyle. İşlem yapmış gibi davranma.\n'
            : accessHeader) +
          (!isHttp && subagentToolsActive ? require('./subagent-tool.cjs').instructions(args.subagentTools?.review, teamInstruction) + '\n' : '') +
          aiExtHeader +
          // v0.9.25: what this connection can make and look up (provider-drawing.cjs)
          (drawing.SVG_PROVIDERS.includes(provider) && args.video !== true ? drawing.drawInstruction(task) + '\n' : '') +
          ((provider === 'claude' || provider === 'gemini') && !args.background && !args.subagent && task !== 'image' &&
              (plan.tools || args.access === 'full' || plan.reach?.dirs?.length || mcpActive || ['web', 'research'].includes(task))
            ? 'Çok adımlı işlerde ilk aracı çağırmadan önce neyi kontrol edeceğini, önemli adımlar arasında da ne bulduğunu ve sırada ne olduğunu kullanıcıya kendi dilinde birer kısa metin mesajıyla bildir. Son yanıtta bu mesajları tekrarlama.\n'
            : '') +
          (provider === 'gemini' && args.video !== true
            ? (task === 'image' ? 'Kullanıcı Görsel oluştur seçti: bu mesajda yerleşik görsel oluşturucunla bir görsel üret. ' : '') +
              'Kullanıcı bir resim, çizim ya da görsel isterse ASCII çizme; yerleşik image-generator aracını invoke_subagent ile çağır (varsa doğrudan generate_image kullanabilirsin). Üretim sonucunu bekle. Başarısız olursa açıkça belirt. Charles onu sohbette gösterir; dosya yolunu yazma. Görseli üretirken "oluşturuyorum" gibi ara bilgi cümlesi yazma; görsel hazır olunca kullanıcının dilinde kısa bir cümle yaz.\n'
            : '') +
          (task === 'web'
            ? 'Kullanıcı Web’de arama seçti. Bu soruyu web arama aracınla güncel kaynaklardan araştır ve gerçekten açtığın kaynakları bağlantılarıyla belirt.\n'
            : task === 'research'
              ? 'Kullanıcı Derin araştırma seçti. Web arama aracınla birden fazla güvenilir kaynağı incele, iddiaları karşılaştır, tarih ve belirsizlikleri belirt ve kaynak bağlantılarıyla kapsamlı bir rapor hazırla.\n'
              : '') +
          (args.video === true ? '' : ASK_FORMAT.trim() + '\n') +
          require('../core/untrusted.cjs').SECURITY_RULE.trim() +
          '\n' +
          userPrompt +
          '\n' +
          texts.map((a) => a.text).join('\n') +
          (staged ? imagesKit.imageFilesPrompt(staged.files, provider === 'gemini' ? 'read_file' : 'Read') : '') +
          imagesKit.sharedFilesPrompt(sharedFiles)
        );
    if (isAbacus || kit) {
      try {
        plan = isAbacus ? abacus.abacusPlan({ ...planArgs, prompt, imageDir: staged?.dir || null }) : kit.plan({ ...planArgs, prompt, imageDir: staged?.dir || null }, this.kitContext());
      } catch (e) {
        clearPending();
        cleanupSubagentMcp();
        imagesKit.removeStaged(staged?.dir);
        imagesKit.removeStaged(ownDir);
        agent.busy = false;
        if (reading) emit('item/completed', { item: readItem('failed') });
        if (plan.tools)
          emit('item/completed', {
            item: { id: id + '-work', type: 'mcpToolCall', tool: 'project', status: 'failed', command: plan.cwd },
          });
        emit('turn/completed', { turn: { id, status: 'failed', error: { message: e.message } } });
        return { turnId: id };
      }
    }
    // v0.9.6: EVREN answers over its HTTP API, so there is no CLI to spawn. Its deltas are
    // real: the answer streams into the chat while it arrives, and the interrupt button
    // aborts the request (the job in this.jobs carries the same kill/cancelled surface as a
    // child process).
    if (isHttp) {
      const controller = new AbortController();
      const job = {
        cancelled: false,
        finished: false,
        kill() {
          this.cancelled = true;
          controller.abort();
        },
      };
      this.jobs.set(agent, job);
      let answer = '';
      let startedItem = false;
      // v0.9.25: a drawing never shows as code while it streams; its card opens instead
      const shown = args.video === true ? { push: (piece) => piece, flush: () => '' } : drawing.drawingFilter(drawStart, drawSvg);
      const done = async (error) => {
        if (job.finished) return;
        job.finished = true;
        this.jobs.delete(agent);
        if (!error && !answer.trim()) error = isLocal ? 'Yerel model boş yanıt verdi. Yeniden dene.' : 'EVREN yanıtı boş geldi.';
        if (!error) answer = await drawSvgs(answer);
        if (reading) emit('item/completed', { item: readItem(error ? 'failed' : 'completed') });
        // v1.0.8: EVREN works in the project now too: its project step ends like the CLIs' do
        if (plan.tools)
          emit('item/completed', {
            item: { id: id + '-work', type: 'mcpToolCall', tool: 'project', status: error ? 'failed' : 'completed', command: 'Proje klasöründe çalışıldı: ' + plan.cwd },
          });
        await drawFinish();
        agent.busy = false;
        if (answer) {
          if (!startedItem) emit('item/started', { item: { id, type: 'agentMessage', text: '' } });
          emit('item/completed', { item: { id, type: 'agentMessage', text: answer } });
        }
        emit('turn/completed', {
          turn: {
            id,
            status: job.cancelled ? 'interrupted' : error ? 'failed' : 'completed',
            ...(job.steered ? { reason: 'steer' } : {}),
            ...(error && !job.cancelled ? { error: { message: error } } : {}),
          },
        });
      };
      const onDelta = (piece) => {
        answer += piece;
        const visible = shown.push(piece);
        if (!visible) return;
        if (!startedItem) {
          startedItem = true;
          emit('item/started', { item: { id, type: 'agentMessage', text: '' } });
        }
        emit('item/agentMessage/delta', { itemId: id, delta: visible });
      };
      const service = isLocal ? this.local : this.evren;
      const plain = (text) => service.chat({ model, prompt: text, effort, images: evrenImages, signal: controller.signal, onDelta });
      // v1.2.4: loading a model takes seconds (a large one half a minute): the chat says what it waits for
      const loading = isLocal && this.local.cold(model, !!evrenImages && !this.local.model(model).reader)
        ? { id: id + '-load', type: 'mcpToolCall', tool: 'local_model', command: 'Yerel model yükleniyor' }
        : null;
      const loadWait = loading ? new AbortController() : null;
      let loaded = false;
      const finishLoading = (ok) => {
        if (loaded || !loading) return;
        loaded = true;
        loadWait.abort();
        emit('item/completed', { item: { ...loading, status: ok ? 'completed' : 'failed' } });
      };
      if (loading) {
        emit('item/started', { item: { ...loading, status: 'inProgress' } });
        void this.local.whenWarm(model, loadWait.signal, !!evrenImages && !this.local.model(model).reader).then(finishLoading);
      }
      // v1.0.8: with a reach, Charles' own tool loop (evren-tools.cjs). A server that refuses the tools
      // field gets the message without them, told that it has no tools.
      // v1.1.2: also expose subagent tools (`list_subagent_providers`, `run_subagents`) on top-level trusted turns.
      const evrenTools = require('./evren-tools.cjs');
      const subagentTool = allowSubagentTools
        ? async (name, rawArgs, { signal }) => {
            const result = await executeSubagentTool(name, rawArgs, { ...args.subagentCtx, signal });
            if (isLocal && name !== 'list_subagent_providers' && !args.subagentCtx.subagents?.openBatches?.(args.subagentCtx.parentId)?.length)
              return { ...result, text: 'Bekleyen görev yok. Sonuçları kullan, tekrar bekleme.\n' + result.text };
            return result;
          }
        : null;
      const evrenExtraTools = aiExt && typeof aiExt.openaiFunctionTools === 'function' ? aiExt.openaiFunctionTools() : [];
      const evrenWebFlag = internet && !aiExt?.webToolsManaged;
      // v1.3.1: web tools outside the catalog (web and research tasks) run here instead of inside the tool
      // loop, which knows neither the permissions nor the statistics
      const evrenWebTools = evrenWebFlag
        ? webTools.WEB_TOOLS.filter((w) => !evrenExtraTools.some((t) => t.function.name === w.function.name))
        : [];
      const evrenExtraExec =
        aiExt?.execute || evrenWebTools.length
          ? (name, rawArgs, { signal, maxChars }) => {
              const web = evrenWebTools.find((t) => t.function.name === name);
              return web
                ? runGatedWebTool(name, rawArgs, signal, { spec: web.function, maxChars })
                : aiExt.execute(name, rawArgs, signal);
            }
          : null;
      const evrenPrompt = subagentTool
        ? accessHeader + require('./subagent-tool.cjs').instructions(args.subagentTools?.review, teamInstruction)
          + (isLocal ? ' Tüm alt ajan görevlerini tek bir run_subagents çağrısında ver. Sonucu alınca doğrudan yanıtla.' : '')
          + '\n' + prompt.slice(accessHeader.length)
        : prompt;
      const answering = !noLocalTools && (subagentTool || evrenExtraTools.length || evrenTools.toolSpecs(plan.reach, { web: evrenWebFlag }).length)
        ? Promise.resolve()
            .then(() => service.prepare({ model, prompt: evrenPrompt, effort, images: evrenImages }))
            .then((ready) =>
              evrenTools.runWithTools({
                evren: service,
                ready,
                web: evrenWebFlag,
                ...(isLocal ? {
                  maxHistory: 78000, maxResult: 16000,
                  canWait: () => !!args.subagentCtx?.subagents?.openBatches?.(args.subagentCtx.parentId)?.length,
                } : {}),
                reach: plan.reach,
                cwd: plan.cwd,
                signal: controller.signal,
                onDelta,
                onItem: (method, item) => emit(method, { item: { ...item, id: id + '-' + item.id } }),
                subagentTool,
                extraTools: [...evrenWebTools, ...evrenExtraTools],
                extraToolExecute: evrenExtraExec,
                compactCommandOutput: Boolean(aiExt?.compactorActive),
                compactMaxLines: aiExt?.compactMaxLines,
              }),
            )
            .catch((e) => {
              if (isLocal) throw e;
              if (!e?.toolsRefused || job.cancelled) throw e;
              return plain(require('./provider-tools.cjs').accessPrompt(null, { canOpen: false }) + prompt.slice(accessHeader.length));
            })
        : plain(prompt);
      answering
        .then((text) => {
          finishLoading(true);
          answer = text || answer;
          return done(null);
        })
        .catch((e) => {
          finishLoading(false);
          return done(job.cancelled ? 'Yanıt durduruldu.' : e?.message || (isLocal ? 'Yerel modelden yanıt alınamadı.' : 'EVREN yanıtı alınamadı.'));
        });
      return { turnId: id };
    }
    const cli = plan.cli;
    const started = new Map();
    // v1.1.8: the steps are read line by line and not kept; `lastResult` is the line with the answer
    const { LineReader, MAX_ANSWER, killTree } = require('./cli-output.cjs');
    const reader = new LineReader();
    const streaming = provider === 'claude' || provider === 'gemini';
    let lastResult = null;
    const commentary = [];
    const cleanAnswer = (value) => require('./provider-tools.cjs').finalAnswer(value, commentary, pendingNote?.text);
    let claudePendingSteers = 0;
    let claudeCloseTimer = null;
    const clearClaudeCloseTimer = () => {
      if (claudeCloseTimer) {
        clearTimeout(claudeCloseTimer);
        claudeCloseTimer = null;
      }
    };
    const child = spawn(spec.exe, [...spec.args, ...cli], {
      cwd: plan.cwd,
      env:
        provider === 'gemini'
          ? this.geminiEnv({ background: args.background === true, home: agyHome })
          : isAbacus
            ? abacus.abacusEnv(this.env)
            : kit
              ? kit.env(this.env, this.kitContext({ tools: plan.tools, access: args.access, pictures: !!staged }))
              : this.env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.charlesAbort = turnAbort;
    this.jobs.set(agent, child);
    pendingJob.undo = null; // finish() cleans up from here on
    pendingJob.started = true;
    const plainOutput = isAbacus || kit ? new (require('./cli-output.cjs').OutputTail)(MAX_ANSWER) : null;
    let stdout = '',
      stderr = '',
      finished = false;
    // v0.9.25: agy's result, the actions it was refused, its pictures and the steps that drew them
    let agyResult = null,
      denied = '';
    // the conversation agy works in (its `init` event) and whether the message has reached it
    let agyConversation = '',
      agySawStep = false,
      timedOut = false,
      agyStale = false; // another conversation than the one asked for: its output is dropped
    const agyPictures = [];
    const agySteps = new Set();
    const startedAt = Date.now();
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      clearClaudeCloseTimer();
      const tryAgain = !!(resumeId && agyConversation !== resumeId && !agySawStep && !timedOut && !child.cancelled);
      // v1.2.4: Cursor ends every tool call after a minute, so it cannot wait for its subagents: its answer
      // ends, and Charles runs it again in the same conversation when there is news of them
      if (provider === 'cursor' && !child.cancelled && !timedOut) {
        const said = error ? null : cursorResult(stdout);
        const open = said && mcpTurn && allowSubagentTools ? args.subagentCtx.subagents.openBatches(args.subagentCtx.parentId) : [];
        // the conversation could not be opened again: once more with the whole history and the news
        const lost = !said && cursorSession && Date.now() - startedAt < 60000;
        if (open.length || lost) {
          cleanupSubagentMcp(true);
          if (reading) emit('item/completed', { item: readItem('completed') });
          const back = (e) => {
            args.subagentCtx?.subagents?.closeBatches?.(args.subagentCtx.parentId);
            this.jobs.delete(agent);
            agent.busy = false;
            imagesKit.removeStaged(plan.cwd);
            emit('turn/completed', { turn: { id, status: 'failed', error: { message: e.message } } });
          };
          if (lost) {
            imagesKit.removeStaged(plan.cwd);
            this.jobs.delete(agent);
            agent.busy = false; // send() takes the agent again before anything else can run
            this.send(agent, { ...args.continued.first, continued: { first: args.continued.first, told: args.continued.told, pictures: args.continued.pictures } }).catch(back);
          } else {
            const note = said.result.trim();
            if (note) {
              const item = { id: id + '-note', type: 'agentMessage', phase: 'commentary', text: note };
              emit('item/started', { item: { ...item } });
              emit('item/completed', { item });
            }
            this.resumeOnNews(agent, args, { id, emit, open, session: said.session, dir: plan.cwd }).catch(back);
          }
          return;
        }
      }
      cleanupSubagentMcp(tryAgain);
      const goesOn = !!(child.steered && agyConversation && agySawStep);
      restoreGeminiConfig(goesOn);
      imagesKit.removeStaged(staged?.dir);
      imagesKit.removeStaged(ownDir);
      this.jobs.delete(agent);
      // v0.7.3: the Claude CLI renews its session while answering, so the quota can be read
      // again with the fresh token right away
      if (provider === 'claude') this.claudeUsage.invalidate();
      if (provider === 'gemini') this.quotaNeedsRefresh = true;
      // the next message continues here when it is the extra instruction that stopped this run
      if (goesOn)
        agent.agyResume = { id: agyConversation, home: agyHome, cwd: plan.cwd, mode: args.mode, untrusted: !!args.untrusted };
      // The stopped conversation did not open (agy says so before `init`, or older versions open a
      // new empty one): send the message once more with the whole history.
      // The same turn goes on: no end is reported, so the chat stays busy and its queue waits.
      if (tryAgain) {
        for (const item of started.values()) emit('item/completed', { item: { ...item, status: 'completed' } });
        if (reading) emit('item/completed', { item: readItem('completed') });
        if (plan.tools)
          emit('item/completed', {
            item: { id: id + '-work', type: 'mcpToolCall', tool: 'project', status: 'completed', command: 'Proje klasöründe çalışıldı: ' + plan.cwd },
          });
        agent.busy = false; // send() takes the agent again before anything else can run
        this.send(agent, { ...args, freshConversation: true }).catch((e) => {
          args.subagentCtx?.subagents?.closeBatches?.(args.subagentCtx.parentId);
          emit('turn/completed', { turn: { id, status: 'failed', error: { message: e.message } } });
        });
        return;
      }
      if (provider === 'copilot') this.copilotUsageReader?.invalidate?.();
      let text = '';
      if (!error && !child.cancelled) {
        try {
          if (plainOutput) stdout = String(plainOutput);
          if (streaming) readLine(reader.rest()); // a last line without a line break
          if (isAbacus) {
            text = abacus.abacusAnswer(stdout) || '';
            if (!text) throw Error('Yanıt boş.');
          }
          if (kit) {
            const a = kit.answer(stdout, stderr, exitCode);
            if (a.error) {
              kitError = a.error;
              // the account is no longer signed in: say so in Settings too
              if (a.reason === 'login') {
                this.kits[provider].verified = false;
                this.saveKit(provider);
                this.auth[provider] = false;
              }
              // the plan no longer has this model: read the plan's models again right away
              if (a.reason === 'model') void this.refreshKitModels(provider).catch(() => {});
              throw Error('kit');
            }
            text = a.text;
          }
          const r = isAbacus || kit
            ? { result: text }
            : streaming
              ? lastResult
              : JSON.parse(stdout);
          if (!r || r.error || r.is_error || (provider === 'gemini' && r.status !== 'SUCCESS'))
            throw Error('Sağlayıcı yanıt vermedi.');
          text = streaming ? cleanAnswer(provider === 'gemini' ? r.response : r.result) : r.result;
          if (provider === 'gemini') agyResult = r;
          // v0.9.25: agy stops without an answer when a step needed a permission Charles does not give
          if (provider === 'gemini' && !String(text || '').trim() && Array.isArray(r.denied_actions) && r.denied_actions.length) {
            denied = r.denied_actions.map((a) => String(a?.display_name || a?.action || '')).filter(Boolean).slice(0, 4).join(', ');
            throw Error('denied');
          }
          if (isAbacus && /not logged in|please log ?in|unauthori[sz]ed|invalid api key/i.test(text.slice(0, 300))) {
            this.abacus.verified = false;
            this.auth.abacus = false;
            this.saveAbacus();
            throw Error('login');
          }
          if (typeof text !== 'string' || !text.trim()) throw Error('Yanıt boş.');
        } catch {
          error = kitError
            ? kitError
            : denied
            ? `Antigravity bu iş için Charles’ın bu sohbette vermediği bir izin istedi (${denied}). İsteği izin gerektirmeyecek biçimde yeniden yaz ya da Proje modunu kullan.`
            : 'Yanıt okunamadı. Sağlayıcı hesabını ve kullanım kotasını kontrol et.';
        }
      }
      // v0.9.25: the pictures of this answer: agy's own files, or the SVGs Claude drew
      if (!error && provider === 'gemini') {
        const found = drawing.agyPictures({ text, brain: path.join(agyHome, '.gemini/antigravity-cli/brain'), conversationId: agyResult?.conversation_id, since: startedAt });
        text = found.text;
        for (const f of found.files) {
          try {
            agyPictures.push(drawing.pictureData(f));
          } catch {}
        }
        if (!text && agyPictures.length) text = ' ';
      }
      const tail = async () => {
        if (!error && drawing.SVG_PROVIDERS.includes(provider)) text = await drawSvgs(text);
        await drawFinish(error ? [] : agyPictures);
        text = String(text || '').trim();
        afterPictures();
      };
      const afterPictures = () => {
      if (child.steered) flushPendingNote();
      const itemEnd = child.steered ? 'completed' : error ? 'failed' : 'completed';
      if (reading) emit('item/completed', { item: readItem(itemEnd) });
      for (const item of started.values())
        emit('item/completed', { item: { ...item, status: itemEnd } });
      if (plan.tools)
        emit('item/completed', {
          item: {
            id: id + '-work',
            type: 'mcpToolCall',
            tool: 'project',
            status: itemEnd,
            command: 'Proje klasöründe çalışıldı: ' + plan.cwd,
          },
        });
      const complete = () => {
        agent.busy = false;
        if (text) emit('item/completed', { item: { id, type: 'agentMessage', text, stepsSeparated: true } });
        emit('turn/completed', {
          turn: {
            id,
            status: child.cancelled ? 'interrupted' : error ? 'failed' : 'completed',
            ...(child.steered ? { reason: 'steer' } : {}),
            ...(error && !child.cancelled ? { error: { message: error } } : {}),
          },
        });
      };
      // These CLIs return the whole answer at once. Replay it as a short stream, like Codex
      // does, so the chat types it out and Slime's writing/talking animations run too.
      if (text && !child.cancelled && args.stream !== false) streamText(text, emit, id, complete);
      else complete();
      };
      tail().catch(() => afterPictures());
    };
    // The manager owns the task deadline. Do not let a short chat timeout cancel a long review.
    const responseTimeout = args.subagent === true ? Math.max(plan.timeoutMs || 0, 20 * 60 * 1000) : plan.timeoutMs;
    const timeout = setTimeout(() => {
      timedOut = true;
      killTree(child);
      finish('Yanıt zaman aşımına uğradı.');
    }, responseTimeout);
    stillWaiting = () => {
      if (!finished && Date.now() - startedAt < MAX_WORK_MS) timeout.refresh?.();
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    // Claude reports each tool step as a stream-json line: show it in the activity list
    // and let Slime switch to its search / reading / laptop / keyboard animations.
    let noteSeq = 0;
    let pendingNote = null;
    const agyTextByStep = new Map();
    // Only display text supplied by the provider. Tool events have their own activity rows.
    const flushPendingNote = () => {
      if (!pendingNote) return;
      const { id: noteId, text } = pendingNote;
      pendingNote = null;
      const clean = String(text || '').trim();
      if (!clean) return;
      commentary.push(clean);
      if (args.background) return;
      const item = { id: noteId, type: 'agentMessage', phase: 'commentary', text: clean };
      emit('item/started', { item: { ...item } });
      emit('item/completed', { item });
    };
    const readLine = (line) => {
      if (!line) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (!event || typeof event !== 'object') return;
      if (kit?.items) {
        // the tool reports its steps as JSON lines: they go to the steps list as they happen
        drawSpoken(event.content);
        for (const { method, item } of kit.items(event)) {
          if (method === 'item/started') started.set(item.id, item);
          const known = started.get(item.id);
          if (method === 'item/completed' && known) {
            started.delete(item.id);
            emit(method, { item: { ...known, status: item.status } });
          } else if (method === 'item/started') emit(method, { item });
        }
        return;
      }
      // v0.9.25: the "Görsel oluşturuluyor" card opens as soon as a picture is being made
      // v1.2.0: stream Antigravity step_update tool/subagent steps AND inline commentary live
      if (provider === 'gemini') {
        if (event.event === 'init' && !agyConversation && /^[A-Za-z0-9-]{8,80}$/.test(event.conversation_id || '')) {
          agyConversation = event.conversation_id;
          if (resumeId && agyConversation !== resumeId) {
            agyStale = true;
            killTree(child);
            return finish(null);
          }
        }
        if (agyStale) return;
        if (event.step_update) agySawStep = true;
        if (event.event === 'result') lastResult = event.result;
        if (event.step_update) event = normalizeAgyEvent(event);
        const agyNote = extractAgyCommentary(event);
        if (agyNote) {
          const acc = appendAgyDelta(agyTextByStep.get(agyNote.stepIndex) || '', agyNote.delta);
          agyTextByStep.set(agyNote.stepIndex, acc);
          if (pendingNote && pendingNote.stepIndex !== agyNote.stepIndex && acc.trim()) flushPendingNote();
          if (acc.trim()) pendingNote = { stepIndex: agyNote.stepIndex, id: `${id}-agy-note-${agyNote.stepIndex}`, text: acc };
          if (!event.step_update.tool_name) return;
        }
        const step = event.step_update?.step_index;
        if (drawing.agyDrawingStarts(event) && event.step_update?.state !== 'DONE' && !agySteps.has(step)) {
          flushPendingNote();
          agySteps.add(step);
          drawStart();
        }
        // Some CLI updates only carry the step index and state after the tool starts.
        const u = event.step_update;
        const pending = started.get(id + '-agy-' + step);
        if (u && pending && !u.tool_name && !u.step_type) u.step_type = 'tool';
        const items = agyItems(event, { turnId: id, cwd: plan.cwd });
        if (items.some(({method, item}) => method === 'item/started' && !started.has(item.id))) flushPendingNote();
        for (const { method, item } of items) {
          const known = started.get(item.id);
          if (known && !u.tool_name && u.step_type === 'tool') {
            const status = item.status;
            Object.assign(item, known, { status });
          }
          if (method === 'item/started') {
            const merged = mergeAgyItem(known, item);
            if (!known) {
              started.set(item.id, merged);
              emit('item/started', { item: merged });
            } else if (JSON.stringify(merged) !== JSON.stringify(known)) {
              started.set(item.id, merged);
              emit('item/started', { item: merged });
            }
          } else {
            const finalItem = known ? { ...mergeAgyItem(known, item), status: item.status } : item;
            started.delete(item.id);
            emit('item/completed', { item: finalItem });
          }
        }
        return;
      }
      // v1.3.0: Claude's own subagent (Agent / Task) reports its steps in the same stream and names the call
      // they belong to: they go to its detail view, and its words are not the answer's
      if (provider === 'claude' && event.parent_tool_use_id) {
        for (const { method, item } of claudeItems(event)) {
          if (method === 'item/started') started.set(item.id, item);
          const known = method === 'item/completed' ? started.get(item.id) : null;
          if (known) started.delete(item.id);
          delete item.pictures;
          emit(method, { item: { ...known, ...item, ...(known ? { type: known.type } : {}), parentCall: String(event.parent_tool_use_id) } });
        }
        return;
      }
      if (provider === 'claude' && event.type === 'assistant') {
        // An earlier result in an open stream belongs before the following user instruction.
        if (lastResult?.result && !lastResult.is_error) {
          pendingNote = { id: id + '-claude-note-' + (++noteSeq), text: cleanAnswer(lastResult.result) };
          flushPendingNote();
          lastResult = null;
        }
      }
      if (event.type === 'result') {
        if (provider === 'claude' && lastResult?.result && !lastResult.is_error) {
          pendingNote = { id: id + '-claude-note-' + (++noteSeq), text: cleanAnswer(lastResult.result) };
          flushPendingNote();
        }
        lastResult = event;
        if (provider === 'claude') {
          if (claudeStreamInput) {
            if (claudePendingSteers > 0) {
              claudePendingSteers--;
              clearClaudeCloseTimer();
              // If Claude already folded the steered message into this result, end stdin cleanly after a brief grace window.
              claudeCloseTimer = setTimeout(() => {
                claudeCloseTimer = null;
                try {
                  if (!finished && !child.stdin.destroyed && child.stdin.writable) child.stdin.end();
                } catch {}
              }, 4000);
            } else {
              try {
                if (!child.stdin.destroyed && child.stdin.writable) child.stdin.end();
              } catch {}
            }
          }
        }
      }
      // v1.1.8: only what the model says. The file it writes or the command it runs may hold the tag too.
      if (event.type === 'assistant' && Array.isArray(event.message?.content))
        for (const part of event.message.content) if (part?.type === 'text') drawSpoken(part.text);
      const claudeNote = extractClaudeCommentary(event);
      if (claudeNote) {
        if (claudeNote.text) {
          const previous = pendingNote?.text || '';
          const text = !previous || claudeNote.text.startsWith(previous) ? claudeNote.text
            : previous.endsWith(claudeNote.text) ? previous : previous + '\n\n' + claudeNote.text;
          pendingNote = { id: id + '-claude-note-' + (++noteSeq), text };
        }
        if (claudeNote.hasTools) flushPendingNote();
      }
      for (const { method, item } of claudeItems(event)) {
        if (method === 'item/started') {
          flushPendingNote();
          started.set(item.id, item);
        }
        const known = started.get(item.id);
        if (method === 'item/completed' && known) {
          started.delete(item.id);
          const extra = {};
          if (known.type === 'commandExecution' && item.aggregatedOutput) extra.aggregatedOutput = item.aggregatedOutput;
          else if (item.result) extra.result = item.result;
          if (item.error) extra.error = item.error;
          if (known.type === 'imageView' && item.pictures) extra.pictures = item.pictures;
          emit(method, { item: { ...known, ...extra, status: item.status } });
        } else {
          delete item.pictures;
          emit(method, { item });
        }
      }
    };
    child.stdout.on('data', (s) => {
      if (finished) return;
      if (streaming || kit?.items) {
        // a run that still reports steps is working: the time limit counts from its last sign of life
        if (Date.now() - startedAt < MAX_WORK_MS) timeout.refresh?.();
        for (const line of reader.push(s)) readLine(line);
      }
      // only a tool that prints nothing but its answer is kept; no answer is as long as the limit
      if (plainOutput) plainOutput.add(s);
      else if (!streaming && stdout.length < MAX_ANSWER) stdout += s;
    });
    child.stderr.on('data', (s) => {
      if ((streaming || kit?.items || args.subagent) && Date.now() - startedAt < MAX_WORK_MS) timeout.refresh?.();
      stderr = (stderr + s).slice(-2000);
    });
    child.on('error', () => finish('Sağlayıcı başlatılamadı.'));
    child.on('close', (code) => {
      // v0.9.25: a Cursor model the plan does not include says so, and the list is checked again
      const refusal = provider === 'cursor' && code ? require('./cursor-plan.cjs').parseRefusal(stderr) : null;
      if (refusal) {
        if (this.cursorPlan) this.cursorPlan.checkedAt = 0;
        void this.refreshCursorPlan(this.cursorModels || [], true).catch(() => {});
      }
      // v1.2.4: the same for a model Google took away (agy names it and lists the ones it knows)
      const retired = provider === 'gemini' && code && /not recognized as a known model/i.test(stderr);
      if (retired) void this.refreshGeminiModels().catch(() => {});
      exitCode = Number(code) || 0;
      // a kit reads its own failure (not signed in, allowance used up, …) from what the tool said
      if (kit) return finish(null);
      finish(
        refusal
          ? `Bu Cursor modeli ${refusal.tier} planında kullanılamıyor. ${refusal.tier} planında yalnız şunlar var: ${refusal.families.join(', ')}. Model listesi güncelleniyor; listeden başka bir model seç.`
          : retired
          ? 'Antigravity bu modeli artık sunmuyor. Model listesi yenileniyor; listeden başka bir model seç.'
          : code
            ? 'Hesap bağlantısını ve kullanım kotasını kontrol et. Ayarlardan yeniden giriş yapabilirsin.'
            : null,
      );
    });
    child.stdin.on('error', () => {});
    if (claudeStreamInput) {
      child.charlesSteer = async (steerText, steerAttachments = []) => {
        if (finished || child.cancelled || !child.stdin.writable || child.stdin.destroyed) return false;
        const { texts: extraTexts, images: extraImages } = imagesKit.splitAttachments('claude', steerAttachments);
        const loadedImages = extraImages.length ? await imagesKit.loadImages(extraImages, this.shrinkImage) : [];
        if (finished || child.cancelled || !child.stdin.writable || child.stdin.destroyed) return false;
        const combined = [steerText, ...extraTexts.map((a) => a.text)].filter(Boolean).join('\n');
        clearClaudeCloseTimer();
        claudePendingSteers++;
        if (Date.now() - startedAt < MAX_WORK_MS) timeout.refresh?.();
        await new Promise((resolve, reject) => {
          child.stdin.write(imagesKit.claudeInput(combined, loadedImages), err => err ? reject(err) : resolve());
        });
        // v1.2.4: Claude reads it when its tool call returns: a wait for subagents ends now
        args.subagentCtx?.subagents?.wake?.(args.subagentCtx.parentId);
        return true;
      };
      child.stdin.write(imagesKit.claudeInput(prompt, claudeImages || []));
    } else {
      child.stdin.end(
        isAbacus || kit
          ? ''
          : claudeImages
            ? imagesKit.claudeInput(prompt, claudeImages)
            : provider === 'gemini'
              ? JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
              : prompt,
      );
    }
    return { turnId: id };
  }
  /**
   * v1.2.4: the subagents of a Cursor answer work on after it ended (finish in startProviderTurn). The chat stays
   * busy, nothing asks and no model runs meanwhile. When all are done, one fails or the user stops one, Cursor is
   * run again in the same conversation with what happened. Stop and an extra instruction end the wait.
   */
  async resumeOnNews(agent, args, { id, emit, open, session, dir }) {
    const ctx = args.subagentCtx;
    const controller = new AbortController();
    const over = new AbortController();
    const waiting = {
      cancelled: false,
      steered: false,
      charlesAbort: controller,
      kill() {
        this.cancelled = true;
        controller.abort();
      },
    };
    this.jobs.set(agent, waiting);
    const item = { id: id + '-wait', type: 'mcpToolCall', tool: 'wait_subagents', command: 'Alt ajanlardan haber bekleniyor' };
    emit('item/started', { item: { ...item, status: 'inProgress' } });
    const news = await Promise.race(
      open.map((b) => ctx.subagents.waitBatch(b.id, { parentId: ctx.parentId, signal: controller.signal, gone: over.signal }).then((outcome) => ({ b, outcome }))),
    );
    over.abort(); // the waits for the other batches
    emit('item/completed', { item: { ...item, status: 'completed' } });
    this.jobs.delete(agent);
    agent.busy = false; // send() takes the agent again before anything else can run
    if (waiting.cancelled) {
      // an extra instruction: they go on, and the restarted answer is told about them (subagents.cjs openNote)
      if (!waiting.steered) for (const b of open) ctx.subagents.cancelBatch(b.id);
      imagesKit.removeStaged(dir);
      emit('turn/completed', { turn: { id, status: 'interrupted', ...(waiting.steered ? { reason: 'steer' } : {}) } });
      return;
    }
    const { text, images } = batchReply({ ...ctx, handover: true }, news.b.id, news.outcome);
    const first = args.continued?.first || args;
    const told = [
      ...(args.continued?.told || []),
      'Charles: Başlattığın alt ajanlardan haber geldi. Kullanıcının isteğini bununla sürdür; aynı görevleri yeniden başlatma.\n\n' + text,
    ];
    const pictures = [...(args.continued?.pictures || []), images || []]; // one list per `told`
    if (session && fs.existsSync(dir)) {
      // the conversation has the question and its attachments
      await this.send(agent, { ...first, attachments: [], continued: { first, told, pictures, session, dir } });
    } else {
      imagesKit.removeStaged(dir);
      await this.send(agent, { ...first, continued: { first, told, pictures } });
    }
  }
  async steer(agent, text, attachments = []) {
    const child = this.jobs.get(agent);
    if (!child || typeof child.charlesSteer !== 'function')
      throw Error('Bu model çalışırken ek talimat alamaz; mesaj sıraya alınır.');
    const ok = await child.charlesSteer(text, attachments);
    if (!ok) throw Error('Bu yanıt tamamlanmak üzere; mesaj sıraya alınır.');
    return { ok: true };
  }
  interrupt(agent, opts = {}) {
    const child = this.jobs.get(agent);
    if (!child) return false;
    child.cancelled = true;
    if (opts && opts.steer) child.steered = true;
    try {
      // v1.2.4: stopped for an extra instruction: the subagents work on (subagent-tool.cjs steered)
      child.charlesAbort?.abort?.(opts?.steer ? steerReason() : undefined);
    } catch {}
    // v1.1.8: with Tam erişim the tool may have started commands: they stop with it, as in Codex
    require('./cli-output.cjs').killTree(child);
    return true;
  }
  stop() {
    for (const child of this.jobs.values()) {
      child.cancelled = true;
      try {
        child.charlesAbort?.abort?.();
      } catch {}
      require('./cli-output.cjs').killTree(child);
    }
    try {
      this.subagentMcp?.close?.();
    } catch {}
    this.local?.shutdown();
  }
}
module.exports = {
  CLAUDE_FALLBACK,
  cleanClaudeModels,
  PROVIDERS,
  streamText,
  gatedWebTool,
  Providers,
  subscriptionEnv,
  MODELS,
  parseCursorModels,
  parseGeminiModels,
  EFFORT_LEVELS,
  EFFORT_BY_PARAM,
  splitEffort,
  effortLabel,
  stripEffortName,
};
