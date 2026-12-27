// Codex app-server process: start, JSON-RPC session, threads, turns and quota reads.
const { EventEmitter } = require('node:events');
// Codex takes up to 1 048 576 characters of input text per turn; Charles stays below it.
const MAX_TURN_TEXT = 900000;
// v1.2.4: Codex shortens a conversation only at about 245 000 tokens and reads all of it again at every
// step: 78 steps of one job were measured at 17.4 million tokens. From here on it is summarised earlier.
const COMPACT_AT = 150000;
const fs = require('node:fs');
const path = require('node:path');
const { Rpc } = require('./rpc.cjs');
const {
  APPROVALS,
  QUESTIONS,
  approvalReply,
  questionReply,
  gptEffort,
  gptEffortLabel,
  threadParams,
} = require('../core/policy.cjs');

function launchSpec(root, userData = null) {
  // Optional explicit executable override, never interpreted as a shell command.
  if (process.env.CHARLES_CODEX_EXE) {
    const p = process.env.CHARLES_CODEX_EXE;
    if (
      !path.isAbsolute(p) ||
      !fs.existsSync(p) ||
      (process.platform === 'win32' && !p.toLowerCase().endsWith('.exe'))
    )
      throw new Error('CHARLES_CODEX_EXE mevcut bir codex.exe tam yolu olmalı.');
    return { command: p, args: ['app-server'] };
  }
  if (process.platform === 'win32' && ['x64', 'arm64'].includes(process.arch)) {
    const resolved = require('./cli-updater.cjs').resolveCli('codex', { root, userData });
    if (resolved.exe) return { command: resolved.exe, args: ['app-server'] };
  }
  const script = path.join(root, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  if (!fs.existsSync(script)) throw new Error('Codex bulunamadı. Önce npm ci çalıştırın.');
  return { command: process.execPath, args: [script, 'app-server'] };
}
const hasTools = (tools) => Boolean(tools?.specs?.length && typeof tools?.execute === 'function');
const offersSubagents = (tools) => hasTools(tools) && tools.includeSubagents !== false;
/** What a GPT thread was opened with as tools: names, schemas, encouragement, team and permissions. */
function toolSignature(tools) {
  if (!tools) return '';
  return require('./mcp/contracts.cjs').schemaHash({
    signature: tools.signature, specs: tools.specs, permissionsVersion: tools.permissionsVersion,
    includeSubagents: offersSubagents(tools), review: tools.review,
  });
}
/**
 * v1.3.3: does this message open a new GPT thread? The one answer for Agent.send, which opens it, and
 * Sessions.send, which then adds the chat so far. Two comparisons of their own had drifted apart: with
 * tools on, the whole chat went into the same thread again with every message.
 */
function needsNewThread(agent, { cwd, mode = 'project', access = 'ask', task = '', allowCommands, internet, untrusted, background, subagentTools } = {}) {
  return (
    !agent.threadId ||
    agent.cwd !== cwd ||
    agent.mode !== mode ||
    agent.access !== access ||
    agent.task !== task ||
    !!agent.hasSubagentTools !== hasTools(subagentTools) ||
    (agent.toolSignature || '') !== toolSignature(subagentTools) ||
    !!agent.allowCommands !== (allowCommands === true) ||
    !!agent.internet !== (internet === true && !untrusted && !background)
  );
}
class Agent extends EventEmitter {
  constructor(root, launch = launchSpec, userData = null) {
    super();
    this.root = root;
    this.launch = launch;
    this.userData = userData;
    this.rpc = null;
    this.ready = false;
    this.connecting = false;
    this.busy = false;
    this.threadId = null;
    this.turnId = null;
    this.cwd = null;
    this.model = null;
    this.requests = new Map();
    this.items = new Map();
    this.loginId = null;
    // v0.9.25: commands that are running now (item id → start time), for Stop
    this.running = new Map();
    this.stopCommands = require('./command-stop.cjs').stopCommands;
    this.hasSubagentTools = false;
    this.subagentTools = null;
    this.dynamicAbort = null;
  }
  publish(type, data) {
    this.emit('event', { type, data });
  }
  async connect() {
    if (this.ready) return this.account();
    if (this.connectPromise) return this.connectPromise;
    this.connecting = true;
    this.connectPromise = (async () => {
      try {
        const spec = this.launch(this.root, this.userData);
        const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
        // Personal client: use the managed ChatGPT login, not an inherited API key.
        delete env.OPENAI_API_KEY;
        delete env.CODEX_API_KEY;
        this.rpc = new Rpc(spec.command, spec.args, { cwd: this.root, env });
        this.rpc.on('notification', (msg) => this.notification(msg));
        this.rpc.on('request', (msg) => this.serverRequest(msg));
        this.rpc.on('closed', (reason) => {
          this.ready = false;
          this.busy = false;
          this.dynamicAbort?.abort();
          this.dynamicAbort = null;
          this.subagentTools = null;
          this.threadId = null;
          this.turnId = null;
          this.requests.clear();
          this.publish('disconnected', reason);
        });
        await this.rpc.request('initialize', {
          clientInfo: {
            name: 'charles_personal',
            title: 'Charles Personal',
            version: '2.2.4',
          },
          capabilities: {
            experimentalApi: true,
          },
        });
        this.rpc.send({ method: 'initialized', params: {} });
        this.ready = true;
        const account = await this.account();
        this.publish('connected', {});
        return account;
      } catch (e) {
        this.rpc?.stop();
        throw e;
      } finally {
        this.connecting = false;
        this.connectPromise = null;
      }
    })();
    return this.connectPromise;
  }
  requireReady() {
    if (!this.ready) throw new Error('Önce Codex’e bağlanın.');
  }
  async usage() {
    this.requireReady();
    return require('../usage/codex-usage.cjs').usageSnapshot(
      await this.rpc.request('account/rateLimits/read', undefined, 15000),
    );
  }
  async account() {
    this.requireReady();
    const r = await this.rpc.request('account/read', { refreshToken: false });
    // No auth tokens or account identifiers are sent to the renderer.
    const result = {
      signedIn: r.account?.type === 'chatgpt',
      plan: r.account?.planType || '',
      type: r.account?.type || null,
    };
    this.signedIn = result.signedIn;
    this.publish('account', result);
    return result;
  }
  async login() {
    this.requireReady();
    if (this.busy) throw new Error('Önce çalışan işi durdurun.');
    if (this.loginId) await this.rpc.request('account/login/cancel', { loginId: this.loginId });
    const r = await this.rpc.request('account/login/start', {
      type: 'chatgpt',
    });
    this.loginId = r.loginId;
    return { url: r.authUrl };
  }
  async models() {
    this.requireReady();
    if (!this.signedIn) return [];
    const models = [];
    let cursor;
    do {
      const r = await this.rpc.request('model/list', {
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      models.push(...r.data);
      cursor = r.nextCursor;
    } while (cursor && models.length < 500);
    // v0.9.6: each model offers exactly the levels Codex lists for it
    // (supportedReasoningEfforts); the id never changes between levels — the level travels with
    // the turn as `effort`. A model that lists none is locked on "Otomatik".
    this.effortsByModel = new Map();
    const seen = new Set();
    const out = [];
    for (const m of models) {
      if (!m || m.hidden === true) continue;
      const modelId = typeof m.model === 'string' && m.model ? m.model : typeof m.id === 'string' ? m.id : '';
      if (!modelId || seen.has(modelId)) continue;
      seen.add(modelId);
      const values = [
        ...new Set(
          (Array.isArray(m.supportedReasoningEfforts) ? m.supportedReasoningEfforts : [])
            .map((o) => (typeof o === 'string' ? o : o?.reasoningEffort))
            .filter((v) => typeof v === 'string' && gptEffort(v) === v),
        ),
      ];
      this.effortsByModel.set(modelId, values);
      out.push({
        id: modelId,
        name: m.displayName || modelId,
        isDefault: !!m.isDefault,
        ...(values.length
          ? { effort: '', efforts: values.map((value) => ({ value, label: gptEffortLabel(value), id: modelId })) }
          : {}),
      });
    }
    return out;
  }
  reset() {
    if (this.busy || this.requests.size)
      throw new Error('Yeni sohbetten önce çalışan işi durdurun.');
    this.threadId = null;
    this.turnId = null;
    this.items.clear();
  }
  async send({
    cwd,
    model,
    prompt,
    mode = 'project',
    attachments = [],
    access = 'ask',
    task = '',
    effort = '',
    subagent = false,
    allowCommands = false,
    fullRead = false,
    folders = [],
    subagentTools = null,
    signal = null,
    internet = false,
    untrusted = false,
    background = false,
  }) {
    signal?.throwIfAborted();
    this.requireReady();
    const selectedTask = require('../core/task-mode.cjs').taskMode(task);
    // v1.2.4: "İnternet erişimi" (Ayarlar → Erişim ve onaylar): Codex's own web search with live results.
    // Commands stay without network access as before; the sandbox decides that, not this.
    const live = internet === true && !untrusted && !background;
    if (this.busy) throw new Error('Bir iş zaten çalışıyor.');
    if (!['chat', 'project'].includes(mode)) throw new Error('Geçersiz çalışma modu.');
    // v0.9.11: the limit is for the whole turn Charles builds (the chat so far, the project, the
    // memory and the new message), not for what the user typed (main.cjs checks that). At 100 000
    // characters a long chat — its history JSON-quoted, formulas' backslashes doubled — could no
    // longer be sent after a restart: every message failed with "Bir adım gerekiyor".
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('İstek boş.');
    if (prompt.length > MAX_TURN_TEXT)
      throw new Error('Bu mesaj sohbet geçmişiyle birlikte çok uzun. Yeni bir sohbet açıp devam et.');
    if (model !== null && model !== undefined && typeof model !== 'string')
      throw new Error('Geçersiz model.');
    // v0.9.6: the level the panel chose ('' = Otomatik, the account's own default). It is
    // checked against the model's own list (model/list) before it can reach Codex.
    let level = gptEffort(effort);
    if (level === null) throw new Error('Bu model için geçerli bir efor seçimi değil.');
    if (!path.isAbsolute(cwd) || !fs.statSync(cwd).isDirectory())
      throw new Error('Geçerli bir proje klasörü seçin.');
    this.busy = true;
    let opened = false;
    try {
      const a = await this.account();
      signal?.throwIfAborted();
      this.hasAttachments = attachments.length > 0;
      if (!a.signedIn)
        throw new Error(
          'ChatGPT hesabıyla giriş gerekli. API anahtarı modu bu uygulamada kullanılmaz.',
        );
      if (!model) model = (await this.models()).find((m) => m.isDefault)?.id || null;
      if (level) {
        if (!this.effortsByModel?.has(model)) await this.models().catch(() => []);
        if (!(this.effortsByModel?.get(model) || []).includes(level))
          throw new Error('Bu model için geçerli bir efor seçimi değil.');
      }
      signal?.throwIfAborted();
      const wantsSubagentTools = hasTools(subagentTools);
      const wantsHasSubagents = offersSubagents(subagentTools);
      if (needsNewThread(this, { cwd, mode, access, task, allowCommands, internet, untrusted, background, subagentTools })) {
        const base = threadParams(cwd, model, mode, access, {
          subagent: subagent === true,
          allowCommands: allowCommands === true,
          fullRead: fullRead === true,
          folders: Array.isArray(folders) ? folders : [],
          subagentTools: wantsHasSubagents,
          review: !!subagentTools?.review,
          extraInstructions: subagentTools?.extraInstructions || '',
          // nothing to encourage when the permissions took run_subagents out of the list
          teamInstruction: subagentTools?.specs?.some((s) => s.name === 'run_subagents') ? subagentTools.teamInstruction || '' : '',
        });
        // the task's settings are added to the thread's, never put in their place (the project sandbox's
        // own network switch was lost with "Web'de ara")
        const config = { model_auto_compact_token_limit: COMPACT_AT, ...(base.config || {}), ...(live ? { web_search: 'live' } : {}), ...(selectedTask.config || {}) };
        const r = await this.rpc.request(
          'thread/start',
          {
            ...base,
            ...(live ? { developerInstructions: (base.developerInstructions ? base.developerInstructions + '\n' : '') + require('./provider-tools.cjs').INTERNET_RULE } : {}),
            experimentalRawEvents: true,
            ...(wantsSubagentTools ? { dynamicTools: subagentTools.specs } : {}),
            ...(Object.keys(config).length ? { config } : {}),
          },
          60000,
        );
        this.threadId = r.thread.id;
        opened = true;
        this.cwd = cwd;
        this.model = model;
        this.mode = mode;
        this.access = access;
        this.task = task;
        this.hasSubagentTools = wantsSubagentTools;
        this.toolSignature = toolSignature(subagentTools);
        this.allowCommands = allowCommands === true;
        this.internet = live;
        this.items.clear();
        this.publish('thread', { id: this.threadId, cwd });
      }
      signal?.throwIfAborted();
      this.subagentTools = wantsSubagentTools ? subagentTools : null;
      this.dynamicAbort?.abort?.();
      this.dynamicAbort = wantsSubagentTools ? new AbortController() : null;
      this.model = model;
      const r = await this.rpc.request(
        'turn/start',
        {
          threadId: this.threadId,
          ...(model ? { model } : {}),
          // v0.9.6: Codex takes the level per turn (TurnStartParams.effort); "Otomatik" sends
          // none and the model's own default applies.
          ...(level ? { effort: level } : {}),
          input: [
            {
              type: 'text',
              text: (selectedTask.instruction ? selectedTask.instruction + '\n\n' : '') + prompt,
              text_elements: [],
            },
            ...attachments,
          ],
        },
        60000,
      );
      // A very short turn may have completed before this response arrives.
      if (this.busy) this.turnId = r.turn.id;
      return { threadId: this.threadId, turnId: r.turn.id };
    } catch (e) {
      this.busy = false;
      // v1.3.3: a thread whose first message never arrived does not know the chat; the next message opens another
      if (opened) this.threadId = null;
      this.dynamicAbort?.abort();
      this.dynamicAbort = null;
      this.subagentTools = null;
      throw e;
    }
  }
  // v0.7.0: add an instruction to the running turn (Codex app-server turn/steer).
  // v0.9.24: `attachments` are the same inputs a turn starts with (Codex takes them in turn/steer too)
  async steer(text, attachments = []) {
    this.requireReady();
    // v0.7.1 SpecialBeta: right after sending, turn/start may not have answered yet; wait a
    // moment for the turn id instead of refusing (the message used to fall back to the queue).
    for (let i = 0; this.busy && !this.turnId && i < 40; i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    if (!this.busy || !this.turnId || !this.threadId) throw Error('Şu an çalışan bir iş yok.');
    const input = [{ type: 'text', text, text_elements: [] }, ...attachments];
    const send = () =>
      this.rpc.request(
        'turn/steer',
        { threadId: this.threadId, expectedTurnId: this.turnId, input },
        15000,
      );
    let r;
    try {
      r = await send();
    } catch (e) {
      // The turn id can change between our last event and the request (a new turn started);
      // try once more with the newest id before giving up.
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!this.busy || !this.turnId) throw e;
      r = await send();
    }
    this.subagentTools?.wake?.(); // v1.2.4: a wait for subagents ends, so the instruction is read now
    return { turnId: r?.turnId || this.turnId };
  }
  async interrupt(opts = {}) {
    this.requireReady();
    this.dynamicAbort?.abort?.();
    if (opts?.steer && this.turnId) this.steeredTurnId = this.turnId;
    if (!this.turnId) {
      if (this.busy) {
        this.rpc.stop();
        return;
      }
      return;
    }
    await this.rpc.request('turn/interrupt', {
      threadId: this.threadId,
      turnId: this.turnId,
    });
    // v0.9.25: Codex ends the turn but not a command it already started; end that one too
    if (this.running.size) {
      const since = Math.min(...this.running.values());
      const ids = [...this.running.keys()];
      setTimeout(() => {
        if (!ids.some((id) => this.running.has(id))) return;
        void this.stopCommands({ rootPid: this.rpc?.child?.pid, since })
          .then((pids) => {
            if (pids.length) this.publish('notice', 'Durdur: çalışan komut da sonlandırıldı.');
          })
          .catch(() => {});
      }, 1200).unref?.();
    }
  }
  notification(msg) {
    const p = msg.params || {};
    if (p.threadId && p.threadId !== this.threadId) return;
    if (msg.method === 'rawResponseItem/completed') {
      const item = require('./step-images.cjs').rawPictures(p.item);
      if (item) this.publish('agent', {method:'item/completed',params:{item}});
      return;
    }
    if (msg.method === 'account/login/completed') {
      this.loginId = null;
      this.publish('login', { success: p.success, error: p.error });
      if (p.success) this.account().catch((e) => this.publish('error', e.message));
      return;
    }
    if (msg.method === 'account/rateLimits/updated') {
      this.publish('usage-changed', {});
      return;
    }
    if (msg.method === 'account/updated') {
      this.account().catch((e) => this.publish('error', e.message));
      return;
    }
    if (msg.method === 'serverRequest/resolved') {
      this.requests.delete(p.requestId);
      this.publish('resolved', { id: p.requestId });
      return;
    }
    if (msg.method === 'turn/started') {
      this.busy = true;
      this.turnId = p.turn.id;
    }
    // v1.2.4: a summarised conversation may have lost the memory list: the next message carries it again
    if (msg.method === 'thread/compacted' || p.item?.type === 'contextCompaction') {
      this.memoryText = null;
      this.teamText = null;
    }
    // a stopped or failed answer may not have kept the message that carried it
    if (msg.method === 'error' || (msg.method === 'turn/completed' && p.turn?.status !== 'completed')) {
      this.memoryText = null;
      this.teamText = null;
    }
    if (msg.method === 'item/started' || msg.method === 'item/completed') {
      // The approval lookup only needs an in-progress request, never its binary output.
      if (msg.method === 'item/completed' && ['mcpToolCall','dynamicToolCall','functionCallOutput'].includes(p.item.type))
        this.items.delete(p.item.id);
      else this.items.set(p.item.id, p.item);
      if (p.item?.type === 'commandExecution') {
        if (msg.method === 'item/started') this.running.set(p.item.id, Date.now());
        else this.running.delete(p.item.id);
      }
    }
    if (msg.method === 'turn/completed') {
      if (p.turn?.status === 'interrupted' && this.steeredTurnId && (!p.turn.id || p.turn.id === this.steeredTurnId)) {
        p.turn = { ...p.turn, reason: 'steer' };
      }
      this.steeredTurnId = null;
      this.busy = false;
      this.turnId = null;
      this.subagentTools = null;
      // v1.2.4: a wait can end before the subagents do (wake); what nobody waits for ends with the answer
      this.dynamicAbort?.abort?.();
      this.dynamicAbort = null;
      for (const id of this.requests.keys()) this.publish('resolved', { id });
      this.requests.clear();
    }
    const allowed = new Set([
      'turn/started',
      'turn/completed',
      'item/started',
      'item/completed',
      'item/agentMessage/delta',
      'item/commandExecution/outputDelta',
      'turn/diff/updated',
      'turn/plan/updated',
      'error',
    ]);
    if (allowed.has(msg.method)) this.publish('agent', { method: msg.method, params: p });
  }
  serverRequest(msg) {
    if (
      this.access !== 'full' &&
      this.mode === 'chat' &&
      APPROVALS.has(msg.method) &&
      !(this.hasAttachments && msg.method === 'item/commandExecution/requestApproval')
    ) {
      this.rpc.send({ id: msg.id, result: { decision: 'decline' } });
      this.publish('notice', 'Dosya ve komut işlemleri için Proje moduna geçebilirsin.');
      return;
    }
    if (msg.params?.threadId && msg.params.threadId !== this.threadId) {
      this.rpc.send({
        id: msg.id,
        error: { code: -32602, message: 'Thread mismatch' },
      });
      return;
    }
    if (msg.method === 'item/tool/call') {
      if (!this.busy || !this.subagentTools || typeof this.subagentTools.execute !== 'function' ||
          (msg.params?.threadId && msg.params.threadId !== this.threadId) ||
          (msg.params?.turnId && this.turnId && msg.params.turnId !== this.turnId) ||
          !this.subagentTools.specs?.some(s => s.name === msg.params?.tool)) {
        this.rpc.send({
          id: msg.id,
          result: { contentItems: [{ type: 'inputText', text: 'Alt ajan aracı bu turda etkin değil.' }], success: false },
        });
        return;
      }
      const toolName = String(msg.params?.tool || '');
      const callId = String(msg.params?.callId || msg.id || 'dyn');
      const isSub = toolName === 'run_subagents' || toolName === 'list_subagent_providers' || toolName === 'wait_subagents';
      const label =
        toolName === 'run_subagents'
          ? 'Alt ajanlar çalıştırılıyor'
          : toolName === 'wait_subagents'
            ? 'Alt ajan sonuçları bekleniyor'
            : toolName === 'list_subagent_providers'
              ? 'Bağlı alt ajanlar kontrol ediliyor'
              : (this.subagentTools.activityLabel || require('./extensions/tool-hub.cjs').activityLabel)(toolName, msg.params?.arguments || {});
      this.publish('agent', {
        method: 'item/started',
        params: { item: { id: `dyn-${callId}`, type: 'mcpToolCall', tool: isSub ? 'subagents' : toolName, status: 'inProgress', command: label } },
      });
      const rpcRef = this.rpc;
      const signal = this.dynamicAbort?.signal || null;
      const tools = this.subagentTools;
      void Promise.resolve().then(() => tools.execute(toolName, msg.params?.arguments ?? {}, signal))
        .then((res) => {
          const ok = Boolean(res?.ok && !res.isError && !res.errorCode && !res.uncertainOutcome);
          const text = String(res?.text || (ok ? 'Tamamlandı.' : 'Alt ajan aracı başarısız oldu.'));
          this.publish('agent', {
            method: 'item/completed',
            params: { item: { id: `dyn-${callId}`, type: 'mcpToolCall', tool: isSub ? 'subagents' : toolName, status: ok ? 'completed' : 'failed', command: label } },
          });
          if (this.rpc === rpcRef && rpcRef) {
            rpcRef.send({
              id: msg.id,
              result: { contentItems: [{ type: 'inputText', text }, ...(res?.images || []).map(image => ({ type:'inputImage', imageUrl: require('./agent-images.cjs').url(image) }))], success: ok },
            });
          }
        })
        .catch((e) => {
          const text = `Alt ajan aracı hatası: ${e?.message || e}`;
          this.publish('agent', {
            method: 'item/completed',
            params: { item: { id: `dyn-${callId}`, type: 'mcpToolCall', tool: isSub ? 'subagents' : toolName, status: 'failed', command: label } },
          });
          if (this.rpc === rpcRef && rpcRef) {
            rpcRef.send({
              id: msg.id,
              result: { contentItems: [{ type: 'inputText', text }], success: false },
            });
          }
        });
      return;
    }
    if (APPROVALS.has(msg.method) || QUESTIONS.has(msg.method)) {
      this.requests.set(msg.id, msg);
      this.publish('request', {
        ...msg,
        item: this.items.get(msg.params.itemId) || null,
      });
      return;
    }
    // Unknown or broader permission requests are never implicitly approved.
    if (msg.method === 'item/permissions/requestApproval')
      this.rpc.send({ id: msg.id, result: { permissions: {}, scope: 'turn' } });
    else if (msg.method === 'mcpServer/elicitation/request')
      this.rpc.send({
        id: msg.id,
        result: { action: 'decline', content: null },
      });
    else
      this.rpc.send({
        id: msg.id,
        error: {
          code: -32601,
          message: 'Unsupported server request in personal client',
        },
      });
    this.publish('notice', `Bu istek türü desteklenmediği için izin verilmedi: ${msg.method}`);
  }
  reply({ id, decision, answers }) {
    this.requireReady();
    const request = this.requests.get(id);
    if (!request) throw new Error('Bu istek artık beklemiyor.');
    const result = QUESTIONS.has(request.method)
      ? questionReply(request, answers)
      : approvalReply(request, decision);
    this.rpc.send({ id, result });
    this.requests.delete(id);
    this.publish('resolved', { id });
  }
  stop() {
    this.videoAbort?.abort();
    this.videoAbort = null;
    this.dynamicAbort?.abort?.();
    this.dynamicAbort = null;
    this.subagentTools = null;
    this.hasSubagentTools = false;
    const rpc = this.rpc;
    this.rpc = null;
    this.ready = false;
    this.busy = false;
    this.connecting = false;
    this.connectPromise = null;
    this.threadId = null;
    this.turnId = null;
    this.requests.clear();
    rpc?.stop();
  }
}
module.exports = { Agent, launchSpec, toolSignature, needsNewThread };
