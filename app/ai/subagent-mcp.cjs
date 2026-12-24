'use strict';
// v1.1.2: Internal loopback-only Streamable HTTP MCP server for Charles's subagent tools.
//
// Lets CLI providers (Claude Code, Antigravity/agy, Cursor, GitHub Copilot) call
// `list_subagent_providers` and `run_subagents` directly mid-turn without spawning any extra
// MCP subprocesses or visible console windows. Every turn gets a fresh 256-bit Bearer token
// bound on the server side to that turn's roomId, folders, mode, and AbortSignal.
const http = require('node:http');
const crypto = require('node:crypto');
const { MCP_SERVER_NAME, mcpTools, executeSubagentTool } = require('./subagent-tool.cjs');

const MAX_BODY_BYTES = 256 * 1024;
const PROTOCOL_VERSION = '2025-03-26';
// v1.2.4: a call that waits for subagents may take hours. After a few seconds without an answer it becomes an
// event stream (the MCP rules allow both) with a comment now and then, so no client takes the connection for dead.
const STREAM_AFTER_MS = 10 * 1000;
const BEAT_MS = 15 * 1000;

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

class SubagentMcpServer {
  constructor({ version = '1.1.2', streamAfterMs = STREAM_AFTER_MS, beatMs = BEAT_MS } = {}) {
    this.version = version;
    this.streamAfterMs = streamAfterMs;
    this.beatMs = beatMs;
    this.server = null;
    this.port = 0;
    this.starting = null;
    this.turns = new Map(); // token -> { ctx, sessionId, createdAt }
  }

  async ensureStarted() {
    if (this.server && this.port) return this.port;
    if (this.starting) return this.starting;
    this.starting = new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        void this.handleRequest(req, res);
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
        const addr = srv.address();
        this.server = srv;
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        this.starting = null;
        resolve(this.port);
      });
    });
    return this.starting;
  }

  /** Registers an isolated per-turn capability token bound to `ctx`. */
  async registerTurn(ctx) {
    const port = await this.ensureStarted();
    const token = crypto.randomBytes(32).toString('hex');
    const sessionId = crypto.randomUUID();
    this.turns.set(token, { ctx, sessionId, createdAt: Date.now() });
    return {
      serverName: MCP_SERVER_NAME,
      url: `http://127.0.0.1:${port}/mcp`,
      token,
      dispose: () => {
        this.turns.delete(token);
      },
    };
  }

  findTurn(authHeader) {
    const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(String(authHeader || '').trim());
    if (!m) return null;
    const candidate = m[1];
    for (const [tok, entry] of this.turns.entries()) {
      if (safeEqual(candidate, tok)) return entry;
    }
    return null;
  }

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
    const pathname = String(req.url || '').split('?')[0];
    if (pathname !== '/mcp') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const turn = this.findTurn(req.headers.authorization);
    if (!turn) {
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer' });
      res.end('Unauthorized');
      return;
    }
    if (req.method === 'DELETE') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST, DELETE' });
      res.end('Method Not Allowed');
      return;
    }

    const parts = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          res.writeHead(413);
          res.end('Payload Too Large');
          return;
        }
        parts.push(chunk);
      }
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    let msg;
    try {
      msg = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    } catch {
      this.sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }

    const headers = { 'Mcp-Session-Id': turn.sessionId };
    // v1.2.4: subagent results are handed over once; an answer that never arrived does not count, and a wait
    // whose client is gone ends here so that it cannot take the news from the next one
    const undos = [];
    const gone = new AbortController();
    const timers = [];
    res.once('close', () => {
      timers.splice(0).forEach((t) => clearInterval(t));
      if (!res.writableFinished) gone.abort();
    });
    let stream = false;
    const beat = () => {
      if (res.destroyed || res.writableEnded) return;
      if (!stream) {
        stream = true;
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', ...headers });
      }
      res.write(': wait\n\n');
    };
    const waits = (Array.isArray(msg) ? msg : [msg]).some((m) => ['run_subagents', 'wait_subagents'].includes(m?.params?.name));
    if (waits) {
      // the provider run counts as working while it waits (providers.cjs)
      timers.push(setInterval(() => turn.ctx?.alive?.(), 60 * 1000));
      if (/text\/event-stream/i.test(String(req.headers.accept || '')))
        timers.push(setTimeout(() => {
          beat();
          timers.push(setInterval(beat, this.beatMs));
        }, this.streamAfterMs));
      for (const t of timers) t.unref?.();
    }
    const reply = (payload) => {
      timers.splice(0).forEach((t) => clearInterval(t));
      const lost = () => undos.splice(0).forEach((fn) => fn());
      if (res.destroyed) return lost();
      res.once('close', () => { if (!res.writableFinished) lost(); });
      if (stream) res.end('event: message\ndata: ' + JSON.stringify(payload) + '\n\n');
      else this.sendJson(res, 200, payload, headers);
    };
    const handleOne = async (item) => {
      if (!item || typeof item !== 'object') {
        return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
      }
      // Notifications (no `id`) receive no response object.
      if (item.id === undefined || item.id === null) return null;
      const method = String(item.method || '');

      if (method === 'initialize') {
        const requested = typeof item.params?.protocolVersion === 'string' ? item.params.protocolVersion : PROTOCOL_VERSION;
        return {
          jsonrpc: '2.0',
          id: item.id,
          result: {
            protocolVersion: requested || PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: MCP_SERVER_NAME, version: this.version },
          },
        };
      }

      if (method === 'ping') {
        return { jsonrpc: '2.0', id: item.id, result: {} };
      }

      if (method === 'tools/list') {
        const sub = turn.ctx?.includeSubagents === false ? [] : mcpTools();
        const extra = Array.isArray(turn.ctx?.extraTools) ? turn.ctx.extraTools : [];
        return { jsonrpc: '2.0', id: item.id, result: { tools: [...sub, ...extra] } };
      }

      if (method === 'resources/list') {
        return { jsonrpc: '2.0', id: item.id, result: { resources: [] } };
      }

      if (method === 'resources/templates/list') {
        return { jsonrpc: '2.0', id: item.id, result: { resourceTemplates: [] } };
      }

      if (method === 'prompts/list') {
        return { jsonrpc: '2.0', id: item.id, result: { prompts: [] } };
      }

      if (method === 'tools/call') {
        const name = String(item.params?.name || '');
        const args = item.params?.arguments || {};
        try {
          const isSubagent =
            name === 'list_subagent_providers' ||
            name === 'run_subagents' ||
            name === 'wait_subagents';
          if (isSubagent && turn.ctx?.includeSubagents === false) {
            return { jsonrpc: '2.0', id: item.id, result: {
              isError: true, content: [{ type: 'text', text: 'Alt ajanlar bu turda etkin değil.' }],
            } };
          }
          const result =
            !isSubagent && typeof turn.ctx?.extraExecute === 'function'
              ? await turn.ctx.extraExecute(name, args, turn.ctx.signal)
              : await executeSubagentTool(name, args, { ...turn.ctx, viaMcp: true, gone: gone.signal });
          if (typeof result.undo === 'function') undos.push(result.undo);
          return {
            jsonrpc: '2.0',
            id: item.id,
            result: {
              content: [{ type: 'text', text: result.text }, ...(result.images || [])],
              isError: !result.ok,
            },
          };
        } catch (e) {
          return {
            jsonrpc: '2.0',
            id: item.id,
            result: {
              content: [{ type: 'text', text: `Araç hatası: ${e?.message || e}` }],
              isError: true,
            },
          };
        }
      }

      return {
        jsonrpc: '2.0',
        id: item.id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    };

    if (Array.isArray(msg)) {
      const results = [];
      for (const item of msg) {
        const out = await handleOne(item);
        if (out !== null) results.push(out);
      }
      if (!results.length) {
        res.writeHead(202, headers);
        res.end();
        return;
      }
      reply(results);
      return;
    }

    const single = await handleOne(msg);
    if (single === null) {
      res.writeHead(202, headers);
      res.end();
      return;
    }
    reply(single);
  }

  close() {
    this.turns.clear();
    if (this.server) {
      try {
        this.server.close();
      } catch {}
      this.server = null;
      this.port = 0;
    }
  }
}

module.exports = { SubagentMcpServer };
