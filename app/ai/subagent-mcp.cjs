'use strict';
// v1.1.2: Internal loopback-only Streamable HTTP MCP server for Charles's subagent tools.
//
// Lets CLI providers (Claude Code, Antigravity/agy, Cursor, GitHub Copilot) call
// `list_subagent_providers` and `run_subagents` directly mid-turn without spawning any extra
// MCP subprocesses or visible console windows. Every turn gets a fresh 256-bit Bearer token
// bound on the server side to that turn's roomId, folders, mode, and AbortSignal.
//
// v1.2.6: the server itself is mcp/server-hub.cjs now. registerTurn() works as before (one turn,
// one key, everything behind /mcp); registerMultiTurn() gives every service its own address.
const { InternalMcpHub } = require('./mcp/server-hub.cjs');

class SubagentMcpServer extends InternalMcpHub {
  constructor({ version = '1.1.2', ...options } = {}) {
    super({ version, ...options });
  }
}

module.exports = { SubagentMcpServer };
