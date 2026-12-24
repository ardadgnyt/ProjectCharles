// v0.9.25: Cursor hook for a message with pictures (preToolUse and beforeReadFile).
//
//   node cursor-hook.cjs <folder>
//
// Cursor's permission rules cannot allow one folder and deny the rest (a deny always wins), so a
// message with pictures runs in a folder of its own with this hook: the Read tool may open files
// inside that folder, every other tool and every other path is refused. Cursor writes the call as
// JSON on stdin (with a UTF-8 BOM) and reads {"permission": "allow" | "deny"} from stdout.
// Charles uses this only when the hook files exist: Cursor lets everything through when a hook
// program cannot be started.
const path = require('node:path');

const CHARLES_SUBAGENT_MCP =
  /^(?:(?:mcp:)?(?:charles_subagents[:/])?|mcp__charles_subagents__)?(?:list_subagent_providers|run_subagents|wait_subagents)$/i;
const ANY_MCP_TOOL = /^(?:mcp__|mcp:)/i;
// v1.2.4: Cursor's own web search and page reading ("İnternet erişimi")
const WEB_TOOL_RE = /^(?:web_?search|web_?fetch|fetch_?url)$/i;
/** The bare name of a tool of Charles' own loopback server, whatever prefix Cursor writes it with. */
const bareMcp = (tool) => String(tool || '').replace(/^mcp__charles_subagents__/i, '').replace(/^(?:mcp:)?(?:charles_subagents[:/])?/i, '');
const SHELL_TOOL_RE = /^(?:shell|bash|powershell|terminal|run_terminal_cmd|run_command)$/i;
const WRITE_TOOL_RE = /^(?:write(?:_?file)?|edit(?:_?file)?|multi_?edit|str_?replace|replace_file_content|apply_patch|delete_file|notebook_edit)$/i;
const LOOPBACK_MCP_URL = /^http:\/\/127\.0\.0\.1:\d+\/mcp$/i;

// v1.0.7: `node cursor-hook.cjs <picture folder> [named folder …]`: the folders the user named in the chat
// may be read too. A relative path is taken from the picture folder (Cursor's workspace).
// v1.1.2: when `--allow-charles-subagents` is explicitly passed by Charles for a top-level turn,
// only Charles's own loopback subagent MCP tools are permitted alongside allowed reads.
function decide(input, root, others = [], { allowSubagents = false, allowAllNonMcp = false, allowWrite = false, denyShell = false, denyWrite = false, allowWeb = false, mcpTools = [] } = {}) {
  const base = path.resolve(String(root || ''));
  const tool = String(input?.tool_name || '');
  const event = String(input?.hook_event_name || (tool ? 'preToolUse' : 'beforeReadFile'));
  const url = String(input?.url || '');
  // v1.2.4: the AI extensions Charles offers in this turn too (`mcpTools`, exact names): the hook knew only
  // the subagent tools and refused every extension Cursor was told to use
  const isCharlesMcp = (CHARLES_SUBAGENT_MCP.test(tool) || mcpTools.includes(bareMcp(tool))) && (!url || LOOPBACK_MCP_URL.test(url));
  if (event === 'beforeMCPExecution') {
    return allowSubagents && isCharlesMcp;
  }
  if (allowAllNonMcp) {
    if (event !== 'preToolUse') return true;
    if (denyShell && SHELL_TOOL_RE.test(tool)) return false;
    if (denyWrite && WRITE_TOOL_RE.test(tool)) return false;
    return !ANY_MCP_TOOL.test(tool) || (allowSubagents && isCharlesMcp);
  }
  if (allowSubagents && event === 'preToolUse' && isCharlesMcp) {
    return true;
  }
  if (allowWeb && event === 'preToolUse' && WEB_TOOL_RE.test(tool)) return true;
  const isRead = event === 'beforeReadFile' || /^(?:read(?:_?file)?|glob|grep|ls|list_dir|find_by_name|grep_search)$/i.test(tool);
  const isWrite = allowWrite && !denyWrite && WRITE_TOOL_RE.test(tool);
  const args = input?.tool_input || {};
  const file = input?.file_path || args.file_path || args.path || args.target_file || args.directory || args.dir || '';
  if ((!isRead && !isWrite) || !file || !root) return false;
  const abs = path.resolve(base, String(file));
  for (const [i, folder] of [base, ...others.filter(Boolean).map((o) => path.resolve(String(o)))].entries()) {
    const rel = path.relative(folder, abs);
    if (rel === '' && isRead) return true;
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
    // its own settings stay out of reach
    if (i === 0 && rel.split(/[\\/]/)[0].toLowerCase() === '.cursor') return false;
    return true;
  }
  return false;
}

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (s) => (raw += s));
  process.stdin.on('end', () => {
    let input = {};
    try {
      input = JSON.parse(raw.replace(/^﻿/, ''));
    } catch {}
    const cliArgs = process.argv.slice(2);
    let allowAllNonMcp = false;
    let allowSubagents = false;
    let allowWrite = false;
    let denyShell = false;
    let denyWrite = false;
    let allowWeb = false;
    let mcpTools = [];
    let idx = 0;
    while (idx < cliArgs.length && cliArgs[idx].startsWith('--')) {
      if (cliArgs[idx] === '--allow-all-except-other-mcp') {
        allowAllNonMcp = true;
        allowSubagents = true;
      } else if (cliArgs[idx] === '--allow-all-files') {
        allowAllNonMcp = true;
        denyShell = true;
      } else if (cliArgs[idx] === '--deny-shell') {
        denyShell = true;
      } else if (cliArgs[idx] === '--deny-write') {
        denyWrite = true;
      } else if (cliArgs[idx] === '--allow-charles-subagents') {
        allowSubagents = true;
      } else if (cliArgs[idx] === '--allow-write') {
        allowWrite = true;
      } else if (cliArgs[idx] === '--allow-web') {
        allowWeb = true;
      } else if (cliArgs[idx].startsWith('--mcp-tools=')) {
        mcpTools = cliArgs[idx].slice(12).split(',').filter(Boolean);
      }
      idx++;
    }
    const dirs = cliArgs.slice(idx);
    const ok = decide(input, dirs[0], dirs.slice(1), { allowSubagents, allowAllNonMcp, allowWrite, denyShell, denyWrite, allowWeb, mcpTools });
    process.stdout.write(
      JSON.stringify(
        ok
          ? { permission: 'allow' }
          : { permission: 'deny', user_message: 'Charles: only the attached pictures and the folders named in this chat can be accessed here.', agent_message: 'Only the attached pictures and the folders named in this chat may be accessed.' },
      ),
    );
  });
}

module.exports = { decide };
