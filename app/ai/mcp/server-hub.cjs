// v1.2.6: Charles's own tools as MCP servers for the command line AIs (Claude Code, Antigravity,
// Cursor, Copilot …). One HTTP server on this computer only, one address per service; no program is
// started and no window opens. Each service of each turn has its own 256-bit key, bound here to that
// turn's room, folders, mode and stop signal, so one can hang or end without touching the others.
'use strict';

const crypto = require('node:crypto');
const http = require('node:http');
const {
  MCP_SERVER_NAME,
  TOOL_NAMES,
  executeSubagentTool,
  isSubagentToolAllowed,
  mcpTools,
} = require('../subagent-tool.cjs');
const {
  INTERNAL_SERVERS,
  MCP_PROTOCOL_VERSIONS,
  PRIMARY_PROTOCOL_VERSION,
} = require('./contracts.cjs');

const MAX_BODY_BYTES = 256 * 1024;
// A tool call may take hours (subagents) or wait for the user (an approval). After a few seconds
// without an answer it becomes an event stream (the MCP rules allow both) with a comment now and
// then, so no client takes the connection for dead.
const STREAM_AFTER_MS = 10 * 1000;
const BEAT_MS = 15 * 1000;
const ALIVE_MS = 60 * 1000;

const SHARED_PATH = '/mcp';
const SERVICE_IDS = Object.values(INTERNAL_SERVERS);
const servicePath = (id) => `${SHARED_PATH}/${id}`;
const PATHS = new Set([SHARED_PATH, ...SERVICE_IDS.map(servicePath)]);

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message, data) => ({
  jsonrpc: '2.0',
  id,
  error: { code, message, ...(data ? { data } : {}) },
});

/** The version to speak with a client that asks for `wanted`; it leaves if it does not know it. */
function agreedVersion(wanted, shared) {
  if (MCP_PROTOCOL_VERSIONS.includes(wanted)) return wanted;
  // /mcp has always repeated newer versions too, and the installed clients are used to that.
  const newer =
    /^\d{4}-\d{2}-\d{2}$/.test(wanted) &&
    wanted > PRIMARY_PROTOCOL_VERSION &&
    wanted <= new Date().toISOString().slice(0, 10);
  return shared && newer ? wanted : PRIMARY_PROTOCOL_VERSION;
}

/* A service is `{ tools, execute(name, args, { signal, gone, callId }) }`. `gone` says that nobody
   waits for the answer any more; `signal` also that the whole turn was stopped. */

const allowedSubagentTools = (ctx) =>
  ctx?.includeSubagents === false ? [] : mcpTools().filter((t) => isSubagentToolAllowed(t.name, ctx));

/** The subagent tools. Their waits end with `gone`; only the turn's own signal stops the tasks. */
const subagentService = (ctx) => ({
  get tools() {
    return allowedSubagentTools(ctx);
  },
  execute: (name, args, { gone, callId }) =>
    executeSubagentTool(name, args, { ...ctx, viaMcp: true, gone, callId }),
});

/** Everything of a turn behind the one address /mcp, as it was before v1.2.6. */
const sharedService = (ctx) => ({
  get tools() {
    const own = allowedSubagentTools(ctx);
    return Array.isArray(ctx?.extraTools) ? [...own, ...ctx.extraTools] : own;
  },
  async execute(name, args, { gone, callId }) {
    const own = Object.values(TOOL_NAMES).includes(name);
    if (own && ctx?.includeSubagents === false) {
      return { ok: false, text: 'Alt ajanlar bu turda etkin değil.' };
    }
    if (!own && typeof ctx?.extraExecute === 'function') {
      return ctx.extraExecute(name, args, ctx.signal);
    }
    return executeSubagentTool(name, args, { ...ctx, viaMcp: true, gone, callId });
  },
});

class InternalMcpHub {
  constructor({ version = '1.2.6', streamAfterMs = STREAM_AFTER_MS, beatMs = BEAT_MS } = {}) {
    this.version = version;
    this.streamAfterMs = streamAfterMs;
    this.beatMs = beatMs;
    this.server = null;
    this.port = 0;
    this.starting = null;
    this.turns = new Map(); // token -> one service of one turn
  }

  async ensureStarted() {
    if (this.server && this.port) return this.port;
    this.starting ||= new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        this.handleRequest(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
      });
      // Remove Node's 5-minute default requestTimeout so long subagent runs never drop.
      srv.requestTimeout = 0;
      srv.headersTimeout = 0;
      srv.keepAliveTimeout = 0;
      srv.setTimeout(0);
      srv.on('error', (err) => {
        this.starting = null;
        reject(err);
      });
      srv.listen(0, '127.0.0.1', () => {
        this.server = srv;
        this.port = srv.address()?.port || 0;
        this.starting = null;
        resolve(this.port);
      });
    });
    return this.starting;
  }

  /* ---------- Turns ---------- */

  /** Opens one address with a key of its own. */
  async open({ path, serverName, service, shared = false, signal = null, alive = null }) {
    const port = await this.ensureStarted();
    const token = crypto.randomBytes(32).toString('hex');
    const turn = {
      path,
      serverName,
      service,
      shared,
      signal,
      alive,
      sessionId: crypto.randomUUID(),
      createdAt: Date.now(),
      disposed: new AbortController(),
      calls: new Set(), // { id, stop } of the tool calls that run now
    };
    this.turns.set(token, turn);
    return {
      serverName,
      url: `http://127.0.0.1:${port}${path}`,
      token,
      tools: service.tools,
      dispose: () => {
        this.turns.delete(token);
        turn.disposed.abort();
      },
    };
  }

  /** One address for the whole turn: the subagent tools and `ctx.extraTools`. */
  async registerTurn(ctx) {
    return this.open({
      path: SHARED_PATH,
      serverName: MCP_SERVER_NAME,
      service: sharedService(ctx),
      shared: true,
      alive: () => ctx?.alive?.(),
    });
  }

  /**
   * One address and one key per service of a turn. `services` maps the ids of contracts.cjs to
   * `{ tools, execute(name, args, { signal, callId }) }`, or to `{ ctx }` for the subagent tools
   * (`ctx` as in registerTurn). A service without tools is left out.
   */
  async registerMultiTurn({ services = {}, signal = null, alive = null } = {}) {
    const given = Array.isArray(services)
      ? services.map((service) => [service?.serverName || service?.id, service])
      : Object.entries(services);
    const wanted = [];
    for (const [id, service] of given) {
      if (!service) continue;
      if (!SERVICE_IDS.includes(id)) throw Error(`Bilinmeyen dahili MCP servisi: ${id}`);
      const ready = service.ctx ? subagentService(service.ctx) : service;
      if (ready.tools?.length) {
        wanted.push({ id, service: ready, alive: alive || (() => service.ctx?.alive?.()) });
      }
    }
    const opened = [];
    for (const { id, ...rest } of wanted) {
      opened.push(await this.open({ path: servicePath(id), serverName: id, signal, ...rest }));
    }
    return { services: opened, dispose: () => opened.forEach((service) => service.dispose()) };
  }

  /** The turn a key belongs to. A key opens its own address only. */
  findTurn(authHeader, path = SHARED_PATH) {
    const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(String(authHeader || '').trim());
    if (!m) return null;
    for (const [token, turn] of this.turns) {
      if (turn.path === path && safeEqual(m[1], token)) return turn;
    }
    return null;
  }

  /* ---------- Requests ---------- */

  sendJson(res, status, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    });
    res.end(body);
  }

  async handleRequest(req, res) {
    const refuse = (status, text, headers = {}) => {
      res.writeHead(status, headers);
      res.end(text);
    };
    // A web page always sends its Origin, and one whose name was pointed at this computer still
    // sends that name as Host. The command line tools do neither.
    const port = req.socket.localPort;
    const host = String(req.headers.host || '').toLowerCase();
    const known = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
    if (req.headers.origin !== undefined || !known) return refuse(403, 'Forbidden');
    const path = String(req.url || '').split('?')[0];
    if (!PATHS.has(path)) return refuse(404, 'Not found');
    const turn = this.findTurn(req.headers.authorization, path);
    if (!turn) return refuse(401, 'Unauthorized', { 'WWW-Authenticate': 'Bearer' });
    // Nothing to end here: a call ends with its connection, and the key with dispose().
    if (req.method === 'DELETE') return refuse(204);
    if (req.method !== 'POST') return refuse(405, 'Method Not Allowed', { Allow: 'POST, DELETE' });

    if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
      return refuse(413, 'Payload Too Large');
    }
    const parts = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) return refuse(413, 'Payload Too Large');
        parts.push(chunk);
      }
    } catch {
      return refuse(400, 'Bad Request');
    }
    let msg;
    try {
      msg = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    } catch {
      return this.sendJson(res, 400, rpcError(null, -32700, 'Parse error'));
    }

    const items = Array.isArray(msg) ? msg : [msg];
    const problem = turn.shared ? null : this.checkHeaders(req, turn, items);
    if (problem) return this.sendJson(res, problem.status, problem.payload);
    return this.answer(req, res, turn, msg, items);
  }

  /** What is wrong with the protocol headers of a request, or null. */
  checkHeaders(req, turn, items) {
    if (items.some((item) => item?.method === 'initialize')) return null; // nothing is agreed on yet
    const version = req.headers['mcp-protocol-version'];
    if (version !== undefined && !MCP_PROTOCOL_VERSIONS.includes(version)) {
      const text = `Unsupported protocol version (supported: ${MCP_PROTOCOL_VERSIONS.join(', ')})`;
      const data = { supported: [...MCP_PROTOCOL_VERSIONS], requested: version };
      return { status: 400, payload: rpcError(null, -32000, text, data) };
    }
    const session = req.headers['mcp-session-id'];
    if (session !== undefined && session !== turn.sessionId) {
      return { status: 404, payload: rpcError(null, -32001, 'Session not found') };
    }
    return null;
  }

  /** Works through the messages of one request, in order, and sends what they came to. */
  async answer(req, res, turn, msg, items) {
    const headers = { 'Mcp-Session-Id': turn.sessionId };
    // Subagent results are handed over once; an answer that never arrived does not count, and a
    // wait whose client is gone ends here so that it cannot take the news from the next one.
    const undos = [];
    const left = new AbortController();
    const timers = [];
    const stopTimers = () => timers.splice(0).forEach((t) => clearInterval(t));
    const later = (timer) => {
      timer.unref?.();
      timers.push(timer);
    };
    res.once('close', () => {
      stopTimers();
      if (!res.writableFinished) left.abort();
    });
    let stream = false;
    const beat = () => {
      if (res.destroyed || res.writableEnded) return;
      if (!stream) {
        stream = true;
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          ...headers,
        });
      }
      res.write(': wait\n\n');
    };
    // Any tool but the list of providers may take long.
    if (items.some((m) => m?.method === 'tools/call' && m.params?.name !== TOOL_NAMES.LIST)) {
      // The provider run counts as working while it waits (providers.cjs).
      later(setInterval(() => turn.alive?.(), ALIVE_MS));
      if (/text\/event-stream/i.test(String(req.headers.accept || ''))) {
        later(
          setTimeout(() => {
            beat();
            later(setInterval(beat, this.beatMs));
          }, this.streamAfterMs),
        );
      }
    }

    const results = [];
    for (const item of items) {
      const out = await this.handleMessage(turn, item, { left: left.signal, undos });
      if (out) results.push(out);
    }
    if (!results.length) {
      res.writeHead(202, headers);
      res.end();
      return;
    }
    stopTimers();
    const payload = Array.isArray(msg) ? results : results[0];
    const lost = () => undos.splice(0).forEach((undo) => undo());
    if (res.destroyed) return lost();
    res.once('close', () => {
      if (!res.writableFinished) lost();
    });
    if (stream) res.end(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
    else this.sendJson(res, 200, payload, headers);
  }

  /** The answer to one JSON-RPC message; null for one that expects none. */
  async handleMessage(turn, item, connection) {
    if (!item || typeof item !== 'object') return rpcError(null, -32600, 'Invalid Request');
    const method = String(item.method || '');
    // Notifications (no `id`) receive no response object.
    if (item.id === undefined || item.id === null) {
      if (method === 'notifications/cancelled') this.cancelCall(turn, item.params?.requestId);
      return null;
    }
    switch (method) {
      case 'initialize':
        return rpcResult(item.id, {
          protocolVersion: agreedVersion(item.params?.protocolVersion, turn.shared),
          capabilities: { tools: {} },
          serverInfo: { name: turn.serverName, version: this.version },
        });
      case 'ping':
        return rpcResult(item.id, {});
      case 'tools/list':
        return rpcResult(item.id, { tools: turn.service.tools });
      case 'resources/list':
        return rpcResult(item.id, { resources: [] });
      case 'resources/templates/list':
        return rpcResult(item.id, { resourceTemplates: [] });
      case 'prompts/list':
        return rpcResult(item.id, { prompts: [] });
      case 'tools/call':
        return this.callTool(turn, item, connection);
      default:
        return rpcError(item.id, -32601, `Method not found: ${method}`);
    }
  }

  async callTool(turn, item, { left, undos }) {
    const name = String(item.params?.name || '');
    const args = item.params?.arguments || {};
    if (!turn.shared && !turn.service.tools.some((tool) => tool.name === name)) {
      return rpcError(item.id, -32602, `Unknown tool: ${name}`);
    }
    const call = { id: item.id, stop: new AbortController() };
    const gone = AbortSignal.any([left, turn.disposed.signal, call.stop.signal]);
    turn.calls.add(call);
    try {
      const result = await turn.service.execute(name, args, {
        gone,
        signal: turn.signal ? AbortSignal.any([gone, turn.signal]) : gone,
        callId: crypto.randomUUID(),
      });
      if (typeof result.undo === 'function') undos.push(result.undo);
      return rpcResult(item.id, {
        content: [{ type: 'text', text: result.text }, ...(result.images || [])],
        isError: !result.ok,
      });
    } catch (e) {
      return rpcResult(item.id, {
        content: [{ type: 'text', text: `Araç hatası: ${e?.message || e}` }],
        isError: true,
      });
    } finally {
      turn.calls.delete(call);
    }
  }

  /** The client gave up on a call. Two clients may count their calls alike; then none is ended. */
  cancelCall(turn, id) {
    const found = [...turn.calls].filter((call) => call.id === id);
    if (found.length === 1) found[0].stop.abort();
  }

  close() {
    for (const turn of this.turns.values()) turn.disposed.abort();
    this.turns.clear();
    if (!this.server) return;
    this.server.close();
    this.server.closeAllConnections();
    this.server = null;
    this.port = 0;
  }
}

module.exports = { BEAT_MS, InternalMcpHub, MAX_BODY_BYTES, STREAM_AFTER_MS, safeEqual };
