// Tools (files, commands, web) for the Claude, Gemini and Cursor subscription CLIs.
//
// Chat mode stays tool-free, exactly like before. In project mode the CLI runs inside the
// project folder the user selected, and Charles' access setting decides what it may do:
//
//   access         | Claude Code                         | Gemini (agy)          | Cursor
//   ---------------+-------------------------------------+-----------------------+------------------------
//   ask            | --permission-mode plan (read only)  | --mode plan           | --mode plan
//   auto / full    | --permission-mode acceptEdits,      | --mode accept-edits   | agent mode, sandbox on,
//                  | file tools only (no shell)          |                       | commands not forced
//
// Permission-bypassing modes (Claude bypassPermissions, agy --dangerously-skip-permissions) are
// deliberately never used.
//
// v1.0.7: every connection reaches files the way Codex does (fileAccess below). The table above
// still holds without "Tam erişim" and without folders named in the chat; with them:
//   - folders the user named in the chat (their own words): readable in a chat, and in a project
//     like the project folder (read; with Otomatik also edited);
//   - "Tam erişim": every file, and commands (Codex: danger-full-access, never asks), on every
//     connection: Claude gets Bash / PowerShell, agy command rules, Cursor --force, Copilot shell.
// Claude runs with --restricted whenever it has files but not "Tam erişim": its file tools then stay
// inside the working folders (checked with .qa/v107/claude-fake-api.cjs: without it a project run with
// Otomatik could write anywhere, and a project's .claude settings could add rules).
const path = require('node:path');

const READ_TOOLS = ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite'];
const EDIT_TOOLS = [...READ_TOOLS, 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'];
// v1.0.7: a chat reading the folders the user named: files only (web tools only with a web task)
const FILE_READ_TOOLS = ['Read', 'Glob', 'Grep', 'TodoWrite'];
// v1.0.7: "Tam erişim" (Claude Code's command tools on Windows)
const SHELL_TOOLS = ['Bash', 'PowerShell'];
const MAX_FOLDERS = 12;

const samePath = (a, b) =>
  path.win32.resolve(String(a || '')).replace(/[\\/]+$/, '').toLowerCase() === path.win32.resolve(String(b || '')).replace(/[\\/]+$/, '').toLowerCase();

/** v1.0.7: the named folders that can safely become a CLI argument (absolute, no quotes or controls). */
function cleanFolders(folders) {
  const out = [];
  for (const f of Array.isArray(folders) ? folders : []) {
    if (typeof f !== 'string' || f.length > 400 || !path.win32.isAbsolute(f) || /^\\\\/.test(f) || /["\0\r\n*?<>|]/.test(f)) continue;
    if (!out.some((o) => samePath(o, f))) out.push(f);
    if (out.length >= MAX_FOLDERS) break;
  }
  return out;
}

/**
 * v1.0.7: what one message may touch on this computer, the same for every CLI connection and as close to
 * Codex (core/policy.cjs threadParams) as a run that cannot ask anybody allows:
 *  - Tam erişim: every file, and commands (Codex: danger-full-access, never asks);
 *  - project mode: the project folder and the folders named in the chat, read (Onay iste) or read and
 *    edited (Otomatik);
 *  - chat mode: the folders named in the chat, read only (Codex: a read-only sandbox).
 * A turn that carries outside content (a mail, a page) gets none of it: main.cjs sends it in chat mode
 * with "Onay iste" and no folders.
 */
function fileAccess({ mode, access, projectDir = null, folders = [] }) {
  const level = ['ask', 'auto', 'full'].includes(access) ? access : 'ask';
  if (level === 'full') return { everywhere: true, dirs: [], write: true, commands: true };
  const project = mode === 'project' && projectDir ? [projectDir] : [];
  const dirs = cleanFolders([...project, ...cleanFolders(folders)]);
  return { everywhere: false, dirs, write: project.length > 0 && level === 'auto', commands: false };
}

/**
 * v1.0.7: what the model is told about its reach (the first lines of the message). `project` is the
 * project folder in project mode. Without tools it no longer only says "no tools": it tells the model to
 * ask for the path, which opens that folder for the next message.
 */
function accessPrompt(reach, { project = null, access = 'ask', canOpen = true } = {}) {
  // EVREN (an HTTP API without tools) can never open a folder
  if (!canOpen)
    return 'Sen Charles, HzPederPan tarafından geliştirilmiş bir masaüstü sohbet asistanısın. Bu bağlantıda bilgisayar araçların yok. Yapmadığın işlemleri yaptığını söyleme.\n';
  const others = (reach?.dirs || []).filter((d) => !project || !samePath(d, project));
  const list = others.join('; ');
  const close = 'Kullanıcıyla Türkçe konuş; sonunda değişen dosyaları kısaca özetle. Yapmadığın işlemleri yaptığını söyleme.\n';
  if (reach?.everywhere)
    return (
      'Sen Charles, HzPederPan tarafından geliştirilmiş bir masaüstü asistanısın. ' +
      (project ? 'Kullanıcının seçtiği proje klasörü: ' + project + '. ' : '') +
      'Erişim ayarı “Tam erişim”: bu bilgisayardaki dosyaları okuyabilir, oluşturabilir, düzenleyebilir ve komut çalıştırabilirsin (mevcut Windows hesabının yetkileriyle). ' +
      'İstenen işi gerçekten yap: örneğin bir Word belgesi gerekiyorsa onu oluşturan programı çalıştırıp dosyayı kaydet. Dosya silmek gibi geri alınamayan işlemlerden önce kullanıcıya sor. ' +
      close
    );
  if (project)
    return (
      'Sen Charles, HzPederPan tarafından geliştirilmiş bir masaüstü asistanısın. Şu an kullanıcının seçtiği proje klasöründe çalışıyorsun: ' +
      project +
      '. ' +
      (list ? 'Kullanıcının bu sohbette yazdığı şu klasörler de sana açık: ' + list + '. ' : '') +
      (access === 'ask'
        ? 'Erişim ayarı “Onay iste”: dosyaları okuyup inceleyebilir ve plan önerebilirsin, değişiklik yapma. '
        : 'Proje dosyalarını okuyup düzenleyebilirsin; komut çalıştırma iznin yok, gerekirse kullanıcıya hangi komutu çalıştırması gerektiğini söyle. ') +
      close
    );
  if (list)
    return (
      'Sen Charles, HzPederPan tarafından geliştirilmiş bir masaüstü sohbet asistanısın. Kullanıcının bu sohbette yazdığı şu klasörlerdeki dosyaları okuyabilirsin (salt okunur): ' +
      list +
      '. Dosya oluşturamaz, değiştiremez ve komut çalıştıramazsın; değişiklik gerekiyorsa bunu açıkça söyle (Proje modunda ya da Tam erişimle yapılabilir). Yapmadığın işlemleri yaptığını söyleme.\n'
    );
  return 'Sen Charles, HzPederPan tarafından geliştirilmiş bir masaüstü sohbet asistanısın. Bu bağlantıda bilgisayar araçların yok. Kullanıcı bir dosya ya da klasörle çalışmanı isterse tam yolunu mesajına yazmasını söyle; Charles o klasörü sana okuma için açar. Yapmadığın işlemleri yaptığını söyleme.\n';
}

function geminiModel(model) {
  if (model === 'auto') return [];
  if (model === 'pro') return ['--model', 'gemini-3.1-pro-high'];
  if (model === 'flash') return ['--model', 'gemini-3.8-flash-medium'];
  // v0.9.6: any model the account lists (send() only accepts listed ids); never a flag
  if (/^[a-z0-9][a-z0-9._-]{1,80}$/i.test(model || '')) return ['--model', model];
  // v0.9.6: a stored name that is not a Gemini id (an old choice, another provider's alias)
  // falls back to the account's own default instead of failing the message. Nothing that is
  // not a well-formed gemini-* id ever reaches the command line.
  return [];
}

// Antigravity reads its permissions from <profile>/.gemini/antigravity-cli/settings.json.
//
// v0.9.25: agy's "strict" mode no longer honours allow rules at all (1.4.7 and 1.5.3 alike): every
// read_file was refused, so pictures never reached the model, project mode could not read its own
// files, and agy's own image generator was blocked. The default "request-review" mode honours the
// rules, so the allow rules name exact folders: the pictures of this message, the project. A
// headless run cannot ask anybody, so whatever no rule allows is refused (checked live: reading
// C:\Windows\win.ini, writing, commands and URLs were all refused). agy's built-in web search and
// image generator are not permission actions; they run in this mode and send nothing beyond what
// the conversation already sends to Google.
const AGY_ACTIONS = ['read_file', 'write_file', 'command', 'unsandboxed', 'mcp', 'read_url', 'execute_url'];
/** read_file(C:/folder/**): agy's rules name a path with forward slashes. */
function agyRule(action, dir) {
  return `${action}(${String(dir).replace(/\\/g, '/').replace(/\/+$/, '')}/**)`;
}
function geminiSettings(access, tools, { imageDir = null, projectDir = null, web = false, folders = [], everywhere = false } = {}) {
  // v1.0.7: "Tam erişim": every file and commands, like Codex (no MCP, no URL execution)
  if (everywhere)
    return {
      toolPermission: 'request-review',
      allowNonWorkspaceAccess: true,
      useG1Credits: false,
      enableTelemetry: false,
      permissions: {
        allow: ['read_file(*)', 'write_file(*)', 'command(*)', 'unsandboxed(*)', 'read_url(*)'],
        deny: ['mcp(*)', 'execute_url(*)'],
      },
    };
  const allow = [];
  if (imageDir) allow.push(agyRule('read_file', imageDir));
  if (web && !(tools && projectDir)) allow.push('read_url(*)');
  if (tools && projectDir) {
    allow.push(agyRule('read_file', projectDir), 'read_url(*)');
    if (access === 'auto' || access === 'full') allow.push(agyRule('write_file', projectDir));
  }
  // v1.0.7: the folders named in the chat, as many as there are (read; in a project with Otomatik also written)
  for (const f of cleanFolders(folders)) {
    if (projectDir && samePath(f, projectDir)) continue;
    allow.push(agyRule('read_file', f));
    if (tools && projectDir && (access === 'auto' || access === 'full')) allow.push(agyRule('write_file', f));
  }
  const granted = new Set(allow.map((a) => a.slice(0, a.indexOf('('))));
  return {
    toolPermission: 'request-review',
    allowNonWorkspaceAccess: false,
    useG1Credits: false,
    enableTelemetry: false,
    permissions: {
      ...(allow.length ? { allow } : {}),
      // an action with a narrow allow rule is not denied as a whole: a deny would win over it
      deny: AGY_ACTIONS.filter((a) => !granted.has(a)).map((a) => a + '(*)'),
    },
  };
}

// Returns how to launch a provider for one message.
// v0.8.7: `images` → Claude reads the message as stream-json (with image blocks);
// `imageDir` → the folder Gemini may read the message's images from.
// v0.9.6: `effort` is the level the panel chose ('' = Otomatik). Only Claude takes it as a
// flag — the id-level providers spell it inside the model id, and GPT rides on the Codex
// thread instead. It is checked here again so no invalid value can become a CLI argument.
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// v0.9.25: `task` is the + menu's choice ('web', 'research', 'image' or ''). Web search and research
// give Claude its WebSearch and WebFetch tools (nothing else: no shell, no files) and let agy open
// the pages it found.
const WEB_TASKS = ['web', 'research'];
function launchPlan({ provider, model, mode, access, projectDir, workspace, images = false, imageDir = null, effort = '', task = '', folders = [], ownDir = null }) {
  const web = WEB_TASKS.includes(task);
  const tools = mode === 'project' && !!projectDir;
  const level = ['ask', 'auto', 'full'].includes(access) ? access : 'ask';
  const cwd = tools ? projectDir : workspace;
  // v1.0.7: the files this message may reach (fileAccess); a chat with files gets the project's time
  const reach = fileAccess({ mode, access: level, projectDir: tools ? projectDir : null, folders });
  const named = reach.dirs.filter((d) => !samePath(d, cwd));
  const working = tools || reach.everywhere || reach.dirs.length > 0;
  const timeoutMs = working ? 20 * 60 * 1000 : 180000;
  if (provider === 'claude') {
    const cli = ['-p', '--model', model, '--output-format', 'stream-json', '--verbose'];
    const picked = String(effort || '').trim();
    if (picked) {
      if (!CLAUDE_EFFORTS.includes(picked)) throw Error('Bu model için geçerli bir efor seçimi değil.');
      cli.push('--effort', picked);
    }
    if (reach.everywhere) {
      // v1.0.7: "Tam erişim": every file and the command tools, like Codex
      const list = [...EDIT_TOOLS, ...SHELL_TOOLS].join(',');
      cli.push('--tools', list, '--allowedTools', list, '--permission-mode', 'acceptEdits');
    } else if (reach.dirs.length) {
      // v1.0.7: only these folders (--restricted keeps the file tools in them and loads no project
      // settings); in a chat files only, read; in a project as before (read, or read and edit)
      const list = (reach.write ? EDIT_TOOLS : tools ? READ_TOOLS : [...FILE_READ_TOOLS, ...(web ? ['WebSearch', 'WebFetch'] : [])]).join(',');
      cli.push('--tools', list, '--allowedTools', list, '--permission-mode', reach.write ? 'acceptEdits' : 'dontAsk', '--restricted');
      for (const d of named) cli.push('--add-dir', d);
    } else if (web) cli.push('--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch,WebFetch');
    else cli.push('--tools', '');
    cli.push('--disallowedTools', 'mcp__*', '--no-session-persistence', '--safe-mode');
    if (images) cli.push('--input-format', 'stream-json');
    return { cli, cwd, timeoutMs, tools, reach };
  }
  if (provider === 'gemini') {
    const cli = [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
      '--mode',
      reach.everywhere || reach.write ? 'accept-edits' : 'plan',
      ...geminiModel(model),
    ];
    if (tools) cli.push('--add-dir', cwd);
    // v1.0.7: every folder named in the chat (agy takes --add-dir again for each)
    if (!reach.everywhere) for (const d of named) cli.push('--add-dir', d);
    if (imageDir) cli.push('--add-dir', imageDir);
    // v0.9.25: a picture agy draws takes its image-generator a while; chat answers get 6 minutes
    return {
      cli,
      cwd,
      timeoutMs: working ? timeoutMs : 360000,
      tools,
      reach,
      geminiSettings: geminiSettings(level, tools, { imageDir, projectDir: tools ? cwd : null, web, folders: named, everywhere: reach.everywhere }),
    };
  }
  // cursor
  // --trust: print mode stops at Cursor's "Workspace Trust Required" prompt otherwise and
  // never answers (v0.7.0 fix). It trusts only this folder: Charles' own empty workspace in
  // chat mode, or the project folder the user picked. It is not --force / --yolo.
  // v0.9.25: a chat message with pictures runs in the pictures' own folder, whose .cursor settings
  // (cursorFolder below) let the Read tool open those pictures and nothing else.
  // v1.0.8: a chat that may reach files runs in a folder of its own (`ownDir`, made by providers.cjs, or
  // the pictures' folder). Charles' chat workspace denies Shell, Read and Write in its .cursor/cli.json,
  // and Cursor never lifts a deny, not even with --force: with "Tam erişim" Cursor (Grok 4.7 in the
  // owner's test) was refused every read, write and command, and named folders could not be read.
  const ownFolder = tools ? null : imageDir || ownDir || null;
  const own = !!ownFolder && (reach.everywhere || reach.dirs.length > 0 || !!imageDir);
  const where = own ? ownFolder : cwd;
  const cli = ['-p', '--output-format', 'json', '--trust', '--workspace', where];
  // v0.7.3: Composer / Grok; "auto" leaves the choice to Cursor
  if (model && model !== 'auto' && /^[a-z0-9][a-z0-9._-]*$/.test(model)) cli.push('--model', model);
  // v1.0.7: the folders named in the chat are workspace roots too (Cursor takes --add-dir again for each);
  // v1.0.8: also with "Tam erişim", so Cursor's own file tools write there too
  const roots = reach.everywhere ? cleanFolders(folders).filter((d) => !samePath(d, where)) : named.filter((d) => !samePath(d, where));
  for (const d of roots) cli.push('--add-dir', d);
  // v1.0.7: "Tam erişim": agent mode, commands allowed (--force), no sandbox, like Codex
  if (reach.everywhere) cli.push('--force', '--sandbox', 'disabled');
  else if (!tools) cli.push('--mode', 'ask');
  else if (level === 'ask') cli.push('--mode', 'plan');
  else cli.push('--sandbox', 'enabled');
  // the own folder's settings: with "Tam erişim" nothing denied but MCP (cursorOpenConfig); otherwise
  // the hook lets the Read tool open the pictures and the named folders, nothing else
  return {
    cli,
    cwd: where,
    timeoutMs,
    tools,
    reach,
    cursorFolder: own ? ownFolder : null,
    cursorOpen: own && reach.everywhere,
    cursorReadable: own && !reach.everywhere ? named : [],
  };
}

/** v1.0.8: the .cursor settings of a "Tam erişim" chat's own folder: nothing denied but MCP, no hook. */
function cursorOpenConfig() {
  return { cli: { permissions: { allow: [], deny: ['Mcp(*:*)'] } } };
}

/**
 * v0.9.25: the .cursor settings of a picture folder: Read is not denied in cli.json (a deny would
 * win over everything), the hook allows it inside the folder only and refuses every other tool.
 * `node` and `hook` are the shipped tools/cursor/node.exe and app/ai/cursor-hook.cjs.
 */
function cursorPictureConfig(folder, node, hook, readable = []) {
  // v1.0.7: the folders named in the chat may be read too (each one more argument of the hook)
  const command = [node, hook, folder, ...cleanFolders(readable)].map((a) => `"${a}"`).join(' ');
  return {
    cli: { permissions: { allow: [], deny: ['Shell(*)', 'Write(**)', 'WebFetch(*)', 'Mcp(*:*)'] } },
    hooks: { version: 1, hooks: { preToolUse: [{ command }], beforeReadFile: [{ command }] } },
  };
}

// Claude Code stream-json → Charles/Codex style item events (for the activity list and
// Slime's work animations). Returns [{ method, item }] for one parsed line.
function claudeItems(event) {
  const out = [];
  const content = event?.message?.content;
  if (event?.type === 'assistant' && Array.isArray(content))
    for (const part of content) {
      if (part?.type !== 'tool_use') continue;
      const input = part.input || {};
      const name = String(part.name || '');
      let item;
      if (name === 'Bash' || name === 'PowerShell')
        item = { type: 'commandExecution', command: String(input.command || '').slice(0, 500) };
      else if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(name))
        item = {
          type: 'fileChange',
          changes: [{ path: String(input.file_path || input.notebook_path || '') }],
        };
      else if (/^(WebSearch|WebFetch)$/.test(name))
        item = { type: 'webSearch', query: String(input.query || input.url || '') };
      else
        item = {
          type: 'mcpToolCall',
          tool: /^(Read|Glob|Grep)$/.test(name) ? 'read_file' : name,
          command: String(input.file_path || input.pattern || input.path || name).slice(0, 300),
        };
      out.push({ method: 'item/started', item: { id: part.id, status: 'inProgress', ...item } });
    }
  if (event?.type === 'user' && Array.isArray(content))
    for (const part of content)
      if (part?.type === 'tool_result')
        out.push({
          method: 'item/completed',
          item: {
            id: part.tool_use_id,
            type: 'mcpToolCall',
            status: part.is_error ? 'failed' : 'completed',
          },
        });
  return out;
}

module.exports = {
  launchPlan,
  claudeItems,
  geminiSettings,
  cursorPictureConfig,
  cursorOpenConfig,
  agyRule,
  fileAccess,
  accessPrompt,
  cleanFolders,
  READ_TOOLS,
  EDIT_TOOLS,
  FILE_READ_TOOLS,
  SHELL_TOOLS,
};
void path;
