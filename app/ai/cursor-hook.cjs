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
  /^(?:(?:mcp:)?(?:charles_subagents[:/])?|mcp__charles_subagents__)?(?:list_subagent_providers|run_subagents)$/i;
const ANY_MCP_TOOL = /^(?:mcp__|mcp:)/i;
const LOOPBACK_MCP_URL = /^http:\/\/127\.0\.0\.1:\d+\/mcp$/i;

// v1.0.7: `node cursor-hook.cjs <picture folder> [named folder …]`: the folders the user named in the chat
// may be read too. A relative path is taken from the picture folder (Cursor's workspace).
// v1.1.2: when `--allow-charles-subagents` is explicitly passed by Charles for a top-level turn,
// only Charles's own loopback subagent MCP tools are permitted alongside allowed reads.
function decide(input, root, others = [], { allowSubagents = false, allowAllNonMcp = false } = {}) {
  const base = path.resolve(String(root || ''));
  const tool = String(input?.tool_name || '');
  const event = String(input?.hook_event_name || (tool ? 'preToolUse' : 'beforeReadFile'));
  const url = String(input?.url || '');
  const isCharlesMcp = CHARLES_SUBAGENT_MCP.test(tool) && (!url || LOOPBACK_MCP_URL.test(url));
  if (event === 'beforeMCPExecution') {
    return allowSubagents && isCharlesMcp;
  }
  if (allowAllNonMcp) {
    if (event !== 'preToolUse') return true;
    return !ANY_MCP_TOOL.test(tool) || (allowSubagents && isCharlesMcp);
  }
  if (allowSubagents && event === 'preToolUse' && isCharlesMcp) {
    return true;
  }
  const isRead = event === 'beforeReadFile' || /^read(?:_?file)?$/i.test(tool);
  const args = input?.tool_input || {};
  const file = input?.file_path || args.file_path || args.path || args.target_file || '';
  if (!isRead || !file || !root) return false;
  const abs = path.resolve(base, String(file));
  for (const [i, folder] of [base, ...others.filter(Boolean).map((o) => path.resolve(String(o)))].entries()) {
    const rel = path.relative(folder, abs);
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
    const allowAllNonMcp = cliArgs[0] === '--allow-all-except-other-mcp';
    const allowSubagents = allowAllNonMcp || cliArgs[0] === '--allow-charles-subagents';
    const dirs = allowSubagents ? cliArgs.slice(1) : cliArgs;
    const ok = decide(input, dirs[0], dirs.slice(1), { allowSubagents, allowAllNonMcp });
    process.stdout.write(
      JSON.stringify(
        ok
          ? { permission: 'allow' }
          : { permission: 'deny', user_message: 'Charles: only the attached pictures and the folders named in this chat can be read here.', agent_message: 'Only the attached pictures and the folders named in this chat may be read.' },
      ),
    );
  });
}

module.exports = { decide };
