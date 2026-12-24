// v1.2.6: the client side of MCP for servers the user adds: programs on this computer (stdio) and
// addresses on the web (Streamable HTTP). Everything a server sends is untrusted, its program gets
// only the environment it needs, and a call that may have changed something is never sent twice.
'use strict';

const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const dns = require('node:dns');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { OutputTail, killTree } = require('../cli-output.cjs');
const { defuse } = require('../../core/untrusted.cjs');
const {
  ERROR_CODES,
  MCP_PROTOCOL_VERSIONS,
  createToolError,
  defaultActionHint,
  inferSideEffectClass,
  sanitizeForDiagnostics,
  schemaHash: hashOf,
  stableJson,
} = require('./contracts.cjs');
const {
  TIMEOUT_MS,
  checkServerUrl,
  cleanLine,
  cleanStdio,
  cleanToolList,
  isFullPath,
  isLoopbackHost,
  isPrivateAddress,
} = require('./store.cjs');

const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_PAGES = 50;
const MAX_FAILURES = 3;
const IDLE_MS = 5 * 60 * 1000;
const RETRY_DELAY_MS = 400;

const CLIENT_INFO = { name: 'Charles', version: '1.2.6' };
try {
  CLIENT_INFO.version = require('../../../package.json').version || CLIENT_INFO.version;
} catch {}

// Internal codes; they never leave this file.
const RPC = 'rpc';
const SESSION_GONE = 'session_gone';

class McpError extends Error {
  /**
   * `sent`: the server may have received the request. `lost`: the connection broke on the way.
   * `refused`: the server did answer, with a no.
   */
  constructor(code, message, { sent = false, lost = false, refused = false, detail = '', rpcCode } = {}) {
    super(message);
    Object.assign(this, { code, sent, lost, refused, detail: String(detail || ''), rpcCode });
  }
}
const stoppedError = (sent = false) =>
  new McpError(ERROR_CODES.CANCELLED, 'Araç çağrısı durduruldu.', { sent });
const badAnswer = (message, detail = '') =>
  new McpError(ERROR_CODES.MALFORMED_RESPONSE, message, { sent: true, detail });
const tooLarge = () =>
  new McpError(ERROR_CODES.RESPONSE_TOO_LARGE, 'Sunucunun yanıtı 1 MB sınırını aşıyor.', { sent: true });

function asMcpError(error) {
  if (error instanceof McpError) return error;
  const known = Object.values(ERROR_CODES).includes(error?.code);
  return new McpError(
    known ? error.code : ERROR_CODES.SERVER_UNAVAILABLE,
    error?.message || 'Beklenmeyen bir hata oluştu.',
    { refused: known },
  );
}

/** The result of a JSON-RPC answer, or its error thrown. */
function answerValue(message) {
  if (message.error === undefined || message.error === null) return message.result;
  const text = cleanLine(message.error?.message, 500) || 'neden belirtilmedi';
  throw new McpError(RPC, `Sunucu isteği reddetti: ${text}`, {
    sent: true,
    refused: true,
    rpcCode: message.error?.code,
  });
}

/* ---------- Programs ---------- */

// The least a Windows program needs to start. Everything else in Charles's own environment (keys
// among them) stays here; what a server needs beyond this is written in its settings.
const BASE_ENV = ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'PATH', 'TEMP', 'TMP', 'LOCALAPPDATA'];

const envValue = (env, name) => {
  const key = Object.keys(env || {}).find((other) => other.toUpperCase() === name.toUpperCase());
  return key === undefined ? '' : String(env[key] ?? '');
};

function minimalSafeEnv(config = {}, secrets = {}, parent = process.env) {
  const out = new Map(); // by upper-case name: Windows would keep only the first of Path and PATH
  const put = (name, value) => out.set(name.toUpperCase(), [name, String(value ?? '')]);
  for (const name of BASE_ENV) {
    const value = envValue(parent, name);
    if (value) put(name, value);
  }
  for (const [name, value] of Object.entries(config?.env || {})) put(name, value);
  for (const [name, value] of Object.entries(secrets?.secretEnv || {})) put(name, value);
  return Object.fromEntries(out.values());
}

const RUNNABLE = ['.exe', '.com', '.cmd', '.bat'];
const extension = (file) => path.extname(file).toLowerCase();
const isFile = (file) => {
  try {
    return !fs.lstatSync(file).isDirectory(); // stat fails on the python.exe alias of the Store
  } catch {
    return false;
  }
};

/** The full path of a program, or ''. Never looks in the working folder, unlike Windows itself. */
function findProgram(command, env) {
  const complete = process.platform !== 'win32' || RUNNABLE.includes(extension(command));
  const names = complete ? [command] : RUNNABLE.map((ext) => command + ext);
  const dirs = isFullPath(command)
    ? ['']
    : envValue(env, 'PATH')
        .split(path.delimiter)
        .map((dir) => dir.trim().replace(/^"|"$/g, ''))
        .filter((dir) => path.isAbsolute(dir));
  for (const dir of dirs) {
    for (const name of names) {
      const file = dir ? path.join(dir, name) : name;
      if (isFile(file)) return file;
    }
  }
  return '';
}

/**
 * npm installs its programs on Windows as .cmd files, and those need a shell, which would read
 * the arguments as commands. All such a file does is start node with a script; that is done here
 * directly. Null for a batch file that does anything else.
 */
function openBatch(file, env) {
  const dir = path.dirname(file);
  const name = path.basename(file, path.extname(file)).toLowerCase();
  let script = '';
  if (name === 'npx' || name === 'npm') {
    script = path.join(dir, 'node_modules', 'npm', 'bin', `${name}-cli.js`);
  } else {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8').slice(0, 20000);
    } catch {}
    const found = /"%(?:~dp0|dp0%)\\([^"%]+\.[cm]?js)"\s+%\*/i.exec(text);
    if (found) script = path.join(dir, found[1]);
  }
  if (!script || !isFile(script)) return null;
  const beside = path.join(dir, 'node.exe');
  const node = isFile(beside) ? beside : findProgram('node.exe', env);
  return node ? { file: node, before: [script], npm: name === 'npx' || name === 'npm' } : null;
}

/** Everything spawn needs, checked. Throws a Turkish error when the program cannot be started. */
function programPlan(config, secrets = {}, parent = process.env) {
  const { command, args, cwd, env: plain } = cleanStdio(config);
  const env = minimalSafeEnv({ env: plain }, secrets, parent);
  const refuse = (message) => new McpError(ERROR_CODES.CONNECTION_REFUSED, message, { refused: true });
  const folder = cwd || os.homedir();
  if (cwd && !fs.existsSync(cwd)) throw refuse(`Çalışma klasörü bulunamadı: ${cwd}`);
  const file = findProgram(command, env);
  if (!file) {
    if (isFullPath(command) && isFile(command)) {
      throw refuse(
        `“${path.basename(command)}” doğrudan çalıştırılamaz. Komuta onu çalıştıran programı (örneğin node veya python), argümana dosyanın yolunu yaz.`,
      );
    }
    throw refuse(`“${command}” bulunamadı. Programın kurulu olduğunu kontrol et veya tam yolunu yaz.`);
  }
  if (process.platform !== 'win32' || !['.cmd', '.bat'].includes(extension(file))) {
    return { command, file, args, before: [], cwd: folder, env };
  }
  const direct = openBatch(file, env);
  if (!direct) {
    throw refuse(
      `“${path.basename(file)}” bir toplu iş dosyası; bunun için kabuk açılmaz. Programın .exe yolunu ya da node ve .js dosyasını yaz.`,
    );
  }
  // npm's default folder for global packages is written with %APPDATA%, which is not passed on.
  const appData = envValue(parent, 'APPDATA');
  if (direct.npm && appData && !envValue(env, 'npm_config_prefix')) {
    env.npm_config_prefix = path.join(appData, 'npm');
  }
  return { command, file: direct.file, args, before: direct.before, cwd: folder, env };
}

const quoted = (part) => (part === '' || /[\s"]/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part);

/** What would be started, for the user to read before it ever is. Starts nothing. */
function previewStdioCommand(config = {}) {
  const warning =
    'Bu program Windows hesabının yetkileriyle çalışır: dosyalarını okuyabilir, değiştirebilir ve internete bağlanabilir. Yalnız güvendiğin bir sunucuyu ekle.';
  const typed = typeof config?.command === 'string' ? config.command.trim() : '';
  const list = Array.isArray(config?.args) ? config.args.map(String) : [];
  const names = (env) =>
    [...new Set([...Object.keys(env), ...(Array.isArray(config?.secretEnvKeys) ? config.secretEnvKeys : [])])].sort();
  try {
    const plan = programPlan(config);
    const notes = [];
    const program = path.basename(plan.command, path.extname(plan.command)).toLowerCase();
    if (!config.cwd) notes.push('Çalışma klasörü boş; kullanıcı klasörün kullanılacak.');
    if (['npx', 'uvx', 'pipx', 'bunx'].includes(program)) {
      notes.push('Bu komut paketi internetten indirip çalıştırabilir; paket adını ve sürümünü kontrol et.');
    }
    if (['cmd', 'powershell', 'pwsh', 'bash', 'sh', 'wsl'].includes(program)) {
      notes.push('Bu komut bir kabuk açar; argümanlar kabuk komutu olarak yorumlanır.');
    }
    const envNames = names(plan.env);
    const commandLine = [plan.file, ...plan.before, ...plan.args].map(quoted).join(' ');
    return {
      ok: true,
      executable: plan.file,
      command: plan.file,
      args: plan.args,
      cwd: plan.cwd,
      envNames,
      envKeys: envNames,
      commandLine,
      displayCommand: commandLine,
      warning,
      notes,
      error: '',
    };
  } catch (error) {
    const envNames = names(minimalSafeEnv(config));
    const commandLine = [typed, ...list].map(quoted).join(' ');
    return {
      ok: false,
      executable: typed,
      command: typed,
      args: list,
      cwd: typeof config?.cwd === 'string' ? config.cwd : '',
      envNames,
      envKeys: envNames,
      commandLine,
      displayCommand: commandLine,
      warning,
      notes: [],
      error: error?.message || 'Komut okunamadı.',
    };
  }
}

/* ---------- The protocol, whatever carries it ---------- */

/** Emits 'toolsChanged' and, once, 'ended' ({ crash }). */
class McpClient extends EventEmitter {
  constructor(config = {}, secrets = {}) {
    super();
    const timeoutMs = Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : TIMEOUT_MS.fallback;
    this.config = { ...config, timeoutMs };
    this.secrets = { authSecret: secrets?.authSecret || '', secretEnv: secrets?.secretEnv || {} };
    this.lastId = 0;
    this.protocolVersion = '';
    this.serverInfo = { name: '', version: '' };
    this.ready = false;
    this.closed = false;
    this.ended = null; // the error that ended the connection
  }

  /** Opens the connection and agrees on a protocol version. */
  async connect({ signal } = {}) {
    if (signal?.aborted) throw stoppedError();
    await this.open();
    if (signal?.aborted) throw stoppedError();
    await this.handshake(signal);
    this.ready = true;
    return this;
  }

  async handshake(signal) {
    let failure = null;
    for (const version of MCP_PROTOCOL_VERSIONS) {
      try {
        const result = await this.request(
          'initialize',
          { protocolVersion: version, capabilities: {}, clientInfo: CLIENT_INFO },
          { signal },
        );
        const agreed = result?.protocolVersion;
        if (!MCP_PROTOCOL_VERSIONS.includes(agreed)) {
          throw new McpError(
            ERROR_CODES.PROTOCOL_MISMATCH,
            `Sunucu desteklenmeyen bir MCP sürümü kullanıyor (${cleanLine(String(agreed ?? ''), 40) || 'sürüm bildirilmedi'}).`,
            { refused: true },
          );
        }
        this.protocolVersion = agreed;
        this.serverInfo = {
          name: cleanLine(result.serverInfo?.name, 80),
          version: cleanLine(result.serverInfo?.version, 40),
        };
        await this.notify('notifications/initialized');
        return;
      } catch (error) {
        // Only a "no" is worth asking again with the older version, not a dead connection.
        if ((error.code !== RPC && error.code !== ERROR_CODES.PROTOCOL_MISMATCH) || this.ended) throw error;
        failure = error;
      }
    }
    throw new McpError(ERROR_CODES.PROTOCOL_MISMATCH, failure.message, { refused: true });
  }

  /** The complete tool list, page by page. */
  async listTools({ signal } = {}) {
    const tools = [];
    const seen = new Set();
    let cursor;
    for (let page = 0; page < MAX_PAGES; page++) {
      let result;
      try {
        result = await this.request('tools/list', cursor === undefined ? {} : { cursor }, { signal });
      } catch (error) {
        if (error.rpcCode === -32601 && page === 0) return tools; // a server without tools
        throw error;
      }
      if (!Array.isArray(result?.tools)) throw badAnswer('Sunucu araç listesini geçersiz biçimde gönderdi.');
      for (const tool of result.tools) if (tools.length < 5000) tools.push(tool);
      cursor = result.nextCursor;
      if (typeof cursor !== 'string' || !cursor) return tools;
      if (seen.has(cursor)) break;
      seen.add(cursor);
    }
    throw badAnswer('Sunucunun araç listesi bitmiyor.');
  }

  callTool(name, args, options) {
    return this.request('tools/call', { name, arguments: args ?? {} }, options);
  }

  /** A message from the server that is not an answer to one of our requests. */
  incoming(message) {
    if (!message || typeof message !== 'object' || typeof message.method !== 'string') return;
    if (message.method === 'notifications/tools/list_changed') this.emit('toolsChanged');
    if (message.id === undefined || message.id === null) return;
    // Charles offers servers nothing (no files, no model), but a server may ask if we are there.
    const reply = { jsonrpc: '2.0', id: message.id };
    if (message.method === 'ping') reply.result = {};
    else reply.error = { code: -32601, message: 'Method not supported by this client' };
    this.deliver(reply);
  }

  secretValues() {
    return [this.secrets.authSecret, ...Object.values(this.secrets.secretEnv)].filter(Boolean);
  }
}

/* ---------- stdio ---------- */

class StdioMcpClient extends McpClient {
  constructor(config, secrets, { spawn: spawnFn = spawn, graceMs = 1500 } = {}) {
    super(config, secrets);
    this.spawnFn = spawnFn;
    this.graceMs = graceMs;
    this.child = null;
    this.exited = false;
    this.killed = false;
    this.closing = null;
    this.pending = new Map(); // request id -> { done, answer }
    this.stderr = new OutputTail(8000);
    this.noise = 0; // lines on stdout that are not JSON-RPC
    this.parts = []; // the line that is still arriving, as bytes: a letter may be cut in two
    this.lineBytes = 0;
    this.lineEnd = Buffer.alloc(0);
  }

  async open() {
    const plan = programPlan(this.config, this.secrets);
    const failed = (error) =>
      new McpError(ERROR_CODES.CONNECTION_REFUSED, `“${plan.command}” başlatılamadı.`, {
        detail: error?.code || error?.message,
      });
    let child;
    try {
      child = this.spawnFn(plan.file, [...plan.before, ...plan.args], {
        cwd: plan.cwd,
        env: plan.env,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      throw failed(error);
    }
    this.child = child;
    // Writing to a program that has just ended fails here; its end is reported by 'exit'.
    for (const stream of [child.stdin, child.stdout, child.stderr]) stream?.on('error', () => {});
    child.stdout?.on('data', (chunk) => this.read(chunk));
    child.stderr?.on('data', (chunk) => this.stderr.add(chunk, 'err'));
    let late = null;
    child.once('exit', (code, signal) => {
      this.exited = true;
      // Its last lines may still be on the way, but 'close' never comes while a grandchild lives.
      late = setTimeout(() => this.finish(code, signal), 300);
    });
    child.once('close', (code, signal) => {
      this.exited = true;
      clearTimeout(late);
      this.finish(code, signal);
    });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.on('error', (error) => {
        if (child.pid === undefined) {
          this.exited = true;
          this.ended ||= failed(error);
        }
        reject(failed(error));
      });
    });
  }

  finish(code, signal) {
    if (this.ended) return;
    const waiting = [...this.pending.values()];
    const how = signal ? `sinyal: ${signal}` : `çıkış kodu: ${code}`;
    const [errorCode, text] = this.ready
      ? [ERROR_CODES.SERVER_UNAVAILABLE, `Sunucu programı kapandı (${how}).`]
      : [ERROR_CODES.CONNECTION_REFUSED, `Program başladı ama bağlantı kurulmadan kapandı (${how}).`];
    this.ended = new McpError(errorCode, text, { lost: true, detail: how });
    for (const request of waiting) {
      request.done(new McpError(errorCode, text, { sent: true, lost: true, detail: how }));
    }
    this.emit('ended', { crash: !this.closed && (code !== 0 || waiting.length > 0) });
  }

  /* Reading */

  read(chunk) {
    let start = 0;
    for (;;) {
      const end = chunk.indexOf(10, start);
      const part = end === -1 ? chunk.subarray(start) : chunk.subarray(start, end);
      this.lineBytes += part.length;
      if (this.lineBytes <= MAX_RESPONSE_BYTES) this.parts.push(part);
      else this.lineEnd = Buffer.concat([this.lineEnd, part]).subarray(-200);
      if (end === -1) return;
      this.endLine();
      start = end + 1;
    }
  }

  endLine() {
    const over = this.lineBytes > MAX_RESPONSE_BYTES;
    const text = Buffer.concat(this.parts).toString('utf8').replace(/^\uFEFF/, '');
    const end = this.lineEnd.toString('utf8');
    this.parts = [];
    this.lineBytes = 0;
    this.lineEnd = Buffer.alloc(0);
    if (over) return this.lineTooLong(text.slice(0, 200), end);
    if (!text.trim()) return;
    let message = null;
    try {
      message = JSON.parse(text);
    } catch {}
    if (!message || typeof message !== 'object') {
      // Many programs print a greeting first. It is skipped, but kept for the error report.
      this.noise++;
      this.stderr.add(text.trimEnd() + '\n', 'out');
      return;
    }
    for (const item of Array.isArray(message) ? message : [message]) {
      const request = item && item.method === undefined ? this.pending.get(item.id) : null;
      if (request) request.answer(item);
      else this.incoming(item);
    }
  }

  /** An answer over the limit was dropped while it arrived; its id stands at the start or the end. */
  lineTooLong(start, end) {
    const id = Number(
      (/"id"\s*:\s*(\d+)\s*\}\s*$/.exec(end) ||
        /^\s*\{\s*(?:"jsonrpc"\s*:\s*"2\.0"\s*,\s*)?"id"\s*:\s*(\d+)\s*,/.exec(start))?.[1],
    );
    const request = this.pending.get(id);
    for (const waiting of request ? [request] : [...this.pending.values()]) waiting.done(tooLarge());
  }

  /* Writing */

  deliver(message) {
    if (this.ended || !this.child?.stdin?.writable) return false;
    this.child.stdin.write(JSON.stringify(message) + '\n');
    return true;
  }

  async notify(method, params) {
    return this.deliver({ jsonrpc: '2.0', method, ...(params ? { params } : {}) });
  }

  request(method, params = {}, { signal, timeoutMs = this.config.timeoutMs } = {}) {
    if (signal?.aborted) return Promise.reject(stoppedError());
    if (this.ended || this.closed) {
      const gone = new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Bağlantı kapandı.', { lost: true });
      return Promise.reject(this.ended || gone);
    }
    const id = ++this.lastId;
    return new Promise((resolve, reject) => {
      let timer = null;
      const done = (error, value) => {
        if (!this.pending.delete(id)) return;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (error) reject(error);
        else resolve(value);
      };
      const giveUp = (error, reason) => {
        // The server may still be working on it. initialize is the one request that is not cancelled.
        if (method !== 'initialize') this.notify('notifications/cancelled', { requestId: id, reason });
        done(error);
      };
      const onAbort = () => giveUp(stoppedError(true), 'cancelled');
      const answer = (message) => {
        try {
          done(null, answerValue(message));
        } catch (error) {
          done(error);
        }
      };
      this.pending.set(id, { done, answer });
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        const text = `Sunucu ${Math.round(timeoutMs / 1000)} saniye içinde yanıt vermedi.`;
        let error = new McpError(ERROR_CODES.TIMEOUT, text, { sent: true });
        if (this.lineBytes > MAX_RESPONSE_BYTES) error = tooLarge();
        else if (method === 'initialize' && this.noise) {
          error = badAnswer('Program MCP iletisi yerine düz metin yazıyor; bir MCP sunucusu olmayabilir.');
        }
        giveUp(error, 'timeout');
      }, timeoutMs);
      const lost = new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Sunucu programı artık yanıt almıyor.', {
        lost: true,
      });
      if (!this.deliver({ jsonrpc: '2.0', id, method, params })) done(lost);
    });
  }

  /* Ending */

  /** Ends the program: first by closing its input, then with everything it started. */
  close({ now = false } = {}) {
    this.closed = true;
    const gone = () =>
      new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Bağlantı kapatıldı.', { sent: true, lost: true });
    for (const request of [...this.pending.values()]) request.done(gone());
    if (!this.child || this.exited || this.child.pid === undefined) return Promise.resolve();
    if (now) this.kill();
    this.closing ||= new Promise((resolve) => {
      const timers = [];
      const finish = () => {
        timers.forEach(clearTimeout);
        resolve();
      };
      this.child.once('exit', finish);
      timers.push(setTimeout(finish, this.graceMs + 5000));
      if (now) return;
      this.child.stdin?.end();
      timers.push(setTimeout(() => this.kill(), this.graceMs));
    });
    return this.closing;
  }

  kill() {
    // Only while it runs: afterwards Windows may have given its number to another program.
    if (this.killed || this.exited || !this.child) return;
    this.killed = true;
    killTree(this.child);
  }
}

/* ---------- Streamable HTTP ---------- */

/** DNS with the answer checked: a public name must not lead into the user's own network. */
function guardedLookup(lookup, loopback) {
  return (hostname, options, callback) => {
    const done = typeof options === 'function' ? options : callback;
    const given = typeof options === 'number' ? { family: options } : options && typeof options === 'object' ? options : {};
    lookup(hostname, { ...given, all: true }, (error, found) => {
      if (error) return done(error);
      const fits = (Array.isArray(found) ? found : []).filter(({ address }) =>
        loopback ? /^127\./.test(address) || address === '::1' : !isPrivateAddress(address),
      );
      if (!fits.length) return done(Object.assign(Error('private address'), { code: 'EPRIVATE' }));
      if (given.all) return done(null, fits);
      return done(null, fits[0].address, fits[0].family);
    });
  };
}

function networkError(error, sent) {
  if (error instanceof McpError) return error;
  const code = String(error?.code || '');
  const detail = code || error?.message;
  if (sent) {
    return new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Sunucuyla bağlantı yarıda koptu.', {
      sent: true,
      lost: true,
      detail,
    });
  }
  let text = 'Sunucuya bağlanılamadı.';
  if (code === 'EPRIVATE') text = 'Bu adres özel bir ağa çıkıyor; bağlantı kurulmadı.';
  else if (['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL'].includes(code)) text = 'Sunucu adresi bulunamadı.';
  else if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO/i.test(code)) {
    text = 'Sunucunun güvenlik sertifikası doğrulanamadı; bağlantı kurulmadı.';
  }
  return new McpError(ERROR_CODES.CONNECTION_REFUSED, text, { lost: true, detail });
}

class HttpMcpClient extends McpClient {
  constructor(config, secrets, { lookup = dns.lookup } = {}) {
    super(config, secrets);
    this.lookup = lookup;
    this.sessionId = '';
    this.requests = new Set();
  }

  address() {
    return checkServerUrl(this.config.url, { allowLoopbackHttp: this.config.allowLoopbackHttp === true });
  }

  async open() {
    this.address();
  }

  headers(body) {
    const headers = {
      Accept: 'application/json, text/event-stream',
      'Accept-Encoding': 'identity',
      'User-Agent': `${CLIENT_INFO.name}/${CLIENT_INFO.version}`,
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    if (this.protocolVersion) headers['MCP-Protocol-Version'] = this.protocolVersion;
    if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;
    const { authType, headerName } = this.config;
    if (authType === 'bearer' && this.secrets.authSecret) {
      headers.Authorization = `Bearer ${this.secrets.authSecret}`;
    } else if (authType === 'header' && headerName && this.secrets.authSecret) {
      headers[headerName] = this.secrets.authSecret;
    }
    return headers;
  }

  /** One HTTP request; resolves with the response before its body is read. */
  send(method, url, body, signal) {
    const secure = url.protocol === 'https:';
    return new Promise((resolve, reject) => {
      let sent = false;
      const request = (secure ? https : http).request(url, {
        method,
        headers: this.headers(body),
        signal,
        agent: false, // a new connection each time: a kept one may be closing just now
        lookup: guardedLookup(this.lookup, isLoopbackHost(url.hostname)),
        ...(secure ? { rejectUnauthorized: true } : {}),
      });
      this.requests.add(request);
      request.once('close', () => this.requests.delete(request));
      request.once('socket', (socket) => {
        socket.once(secure ? 'secureConnect' : 'connect', () => {
          sent = true;
        });
      });
      request.once('response', resolve);
      request.on('error', (error) => reject(networkError(error, sent)));
      request.end(body);
    });
  }

  /** Posts one message. For a request it returns what the server answered to it. */
  async exchange(message, signal) {
    const body = JSON.stringify(message);
    let url = this.address();
    for (let hop = 0; ; hop++) {
      const response = await this.send('POST', url, body, signal);
      if (![301, 302, 303, 307, 308].includes(response.statusCode)) {
        try {
          return await this.readAnswer(response, message);
        } catch (error) {
          throw networkError(error, true);
        } finally {
          response.destroy();
        }
      }
      response.destroy();
      // Every hop is checked like the address in the settings. Another site never gets the key,
      // and no other site is followed at all.
      let next = null;
      try {
        next = checkServerUrl(new URL(response.headers.location, url).href, {
          allowLoopbackHttp: this.config.allowLoopbackHttp === true,
        });
      } catch {}
      const refuse = (text) =>
        new McpError(ERROR_CODES.CONNECTION_REFUSED, text, {
          refused: true,
          detail: `HTTP ${response.statusCode}`,
        });
      if (!next || next.origin !== url.origin) {
        throw refuse(
          `Sunucu başka bir adrese yönlendiriyor${next ? ` (${next.host})` : ''}; erişim anahtarı korunsun diye bağlantı kesildi. Doğru adres buysa ayarlara onu yaz.`,
        );
      }
      if (response.statusCode === 303 || hop >= MAX_REDIRECTS) {
        throw refuse('Sunucu isteği sürekli yönlendiriyor; adresi kontrol et.');
      }
      url = next;
    }
  }

  async readAnswer(response, message) {
    const status = response.statusCode;
    const detail = `HTTP ${status}`;
    const refuse = (code, text) => new McpError(code, text, { sent: true, refused: true, detail });
    if (status === 401 || status === 403) {
      throw refuse(ERROR_CODES.AUTH_REQUIRED, `Sunucu erişim izni vermedi (${detail}).`);
    }
    if (status === 404 && this.sessionId && message.method !== 'initialize') {
      throw refuse(SESSION_GONE, `Sunucu oturumu kabul etmedi (${detail}).`);
    }
    if (status >= 500) {
      throw new McpError(ERROR_CODES.SERVER_UNAVAILABLE, `Sunucu hata verdi (${detail}).`, {
        sent: true,
        lost: true,
        detail,
      });
    }
    const type = String(response.headers['content-type'] || '').toLowerCase();
    if (status >= 400) {
      if (type.includes('json')) {
        const answer = this.pick(await this.readBody(response), message.id, true);
        if (answer?.error) answerValue(answer);
      }
      if (status === 404 || status === 405) {
        throw refuse(ERROR_CODES.CONNECTION_REFUSED, `Bu adreste bir MCP sunucusu yok (${detail}).`);
      }
      if (message.method === 'initialize') {
        throw refuse(ERROR_CODES.PROTOCOL_MISMATCH, `Sunucu bağlantı isteğini kabul etmedi (${detail}).`);
      }
      throw refuse(ERROR_CODES.SERVER_UNAVAILABLE, `Sunucu isteği kabul etmedi (${detail}).`);
    }
    if (message.method === 'initialize') {
      const session = String(response.headers['mcp-session-id'] || '');
      this.sessionId = /^[\x21-\x7e]{1,500}$/.test(session) ? session : '';
    }
    if (message.method === undefined || message.id === undefined) return undefined; // nothing to wait for
    let answer = null;
    if (type.includes('text/event-stream')) answer = await this.readStream(response, message.id);
    else if (type.includes('json')) answer = this.pick(await this.readBody(response), message.id);
    else throw badAnswer('Sunucu MCP yanıtı yerine başka bir içerik gönderdi.', `${detail} ${cleanLine(type, 60)}`);
    if (!answer) {
      throw new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Sunucu yanıtı tamamlamadan bağlantıyı kapattı.', {
        sent: true,
        lost: true,
        detail,
      });
    }
    return answerValue(answer);
  }

  async readBody(response) {
    const parts = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > MAX_RESPONSE_BYTES) throw tooLarge();
      parts.push(chunk);
    }
    return Buffer.concat(parts).toString('utf8');
  }

  /** The answer to request `id` in a JSON text; the server's other messages are handled on the way. */
  pick(text, id, lenient = false) {
    let parsed = null;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      if (lenient) return null;
      throw badAnswer('Sunucu geçersiz bir yanıt gönderdi.');
    }
    let answer = null;
    for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
      if (!item || typeof item !== 'object') continue;
      if (item.method !== undefined) this.incoming(item);
      else if (item.id === id || (lenient && item.error)) answer = item;
    }
    return answer;
  }

  /** Reads server-sent events until the answer has come; what follows it is not waited for. */
  async readStream(response, id) {
    const decoder = new TextDecoder();
    let size = 0;
    let rest = '';
    let data = [];
    for await (const chunk of response) {
      size += chunk.length;
      if (size > MAX_RESPONSE_BYTES) throw tooLarge();
      rest += decoder.decode(chunk, { stream: true });
      const lines = rest.split(/\r\n|\n|\r(?!$)/); // a \r at the very end may be half of \r\n
      rest = lines.pop();
      for (const line of lines) {
        if (line.startsWith('data:')) data.push(line.slice(line[5] === ' ' ? 6 : 5));
        if (line || !data.length) continue;
        const answer = this.pick(data.join('\n'), id);
        data = [];
        if (answer) return answer;
      }
    }
    if (rest.startsWith('data:')) data.push(rest.slice(5).trim());
    return data.length ? this.pick(data.join('\n'), id) : null;
  }

  async notify(method, params) {
    try {
      const message = { jsonrpc: '2.0', method, ...(params ? { params } : {}) };
      await this.exchange(message, AbortSignal.timeout(5000));
    } catch {}
  }

  deliver(message) {
    this.exchange(message, AbortSignal.timeout(5000)).catch(() => {});
  }

  async request(method, params = {}, { signal, timeoutMs = this.config.timeoutMs } = {}) {
    if (signal?.aborted) throw stoppedError();
    if (this.closed) throw new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Bağlantı kapandı.', { lost: true });
    const stop = new AbortController();
    let reason = '';
    const giveUp = (why) => {
      reason ||= why;
      stop.abort();
    };
    const onAbort = () => giveUp('cancelled');
    const timer = setTimeout(() => giveUp('timeout'), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    const message = { jsonrpc: '2.0', id: ++this.lastId, method, params };
    try {
      try {
        return await this.exchange(message, stop.signal);
      } catch (error) {
        if (error.code !== SESSION_GONE || reason) throw error;
      }
      // The server has forgotten this session and did nothing: a new one, and the request again.
      this.sessionId = '';
      this.protocolVersion = '';
      await this.handshake(stop.signal).catch((error) => {
        throw Object.assign(asMcpError(error), { sent: false }); // only the greeting was sent
      });
      return await this.exchange(message, stop.signal);
    } catch (error) {
      if (reason) {
        const sent = error.sent !== false;
        if (sent && method !== 'initialize' && !this.closed) {
          this.notify('notifications/cancelled', { requestId: message.id, reason });
        }
        if (reason === 'cancelled') throw stoppedError(sent);
        const text = `Sunucu ${Math.round(timeoutMs / 1000)} saniye içinde yanıt vermedi.`;
        throw new McpError(ERROR_CODES.TIMEOUT, text, { sent });
      }
      if (error.code === SESSION_GONE) {
        throw new McpError(ERROR_CODES.SERVER_UNAVAILABLE, error.message, { refused: true, detail: error.detail });
      }
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** Ends the session on the server and closes every connection. */
  async close({ now = false } = {}) {
    const first = !this.closed;
    this.closed = true;
    for (const request of [...this.requests]) request.destroy();
    this.ended ||= new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Bağlantı kapandı.', { lost: true });
    if (!first || now || !this.sessionId) return;
    try {
      const response = await this.send('DELETE', this.address(), undefined, AbortSignal.timeout(2000));
      response.destroy();
    } catch {}
  }
}

/* ---------- Results ---------- */

/** Exact secret values never go on to a model, even when a server repeats them. */
function hideSecrets(text, secrets) {
  let out = text;
  for (const secret of secrets) if (secret.length >= 8) out = out.split(secret).join('[REDACTED]');
  return out;
}

/** One part of a tool result as text or image; whatever Charles cannot show is only named. */
function readPart(part, secrets) {
  const text = (value) => ({ type: 'text', text: hideSecrets(value, secrets) });
  if (!part || typeof part !== 'object') return null;
  if (part.type === 'text') return text(String(part.text ?? ''));
  if (part.type === 'image') {
    const usable = typeof part.data === 'string' && /^image\/(?:png|jpeg|webp|gif)$/.test(part.mimeType);
    return usable ? { type: 'image', data: part.data, mimeType: part.mimeType } : text('[Görsel gösterilemiyor]');
  }
  if (part.type === 'resource') {
    const name = `[Kaynak: ${cleanLine(part.resource?.uri, 300) || 'adsız'}]`;
    return text(typeof part.resource?.text === 'string' ? `${name}\n${part.resource.text}` : name);
  }
  if (part.type === 'resource_link') {
    return text(`[Bağlantı: ${cleanLine(part.name, 120)} ${cleanLine(part.uri, 300)}]`);
  }
  return text(part.type === 'audio' ? '[Ses içeriği gösterilemiyor]' : '[Desteklenmeyen içerik]');
}

/** What a tool answered. The texts are not marked as untrusted here; the catalog does that once. */
function readResult(result, secrets = []) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw badAnswer('Sunucu araç sonucunu geçersiz biçimde gönderdi.');
  }
  const content = (Array.isArray(result.content) ? result.content : [])
    .map((part) => readPart(part, secrets))
    .filter(Boolean);
  const texts = content.filter((part) => part.type === 'text').map((part) => part.text);
  const out = {
    ok: result.isError !== true,
    isError: result.isError === true,
    text: texts.join('\n'),
    content,
    errorCode: '',
    retryable: false,
    uncertainOutcome: false,
  };
  const structured = result.structuredContent;
  if (structured && typeof structured === 'object') {
    const clean = JSON.parse(hideSecrets(JSON.stringify(structured), secrets));
    const repeated = texts.some((item) => {
      try {
        return stableJson(JSON.parse(item)) === stableJson(clean);
      } catch {
        return false;
      }
    });
    if (!repeated) out.structuredContent = clean;
  }
  if (!content.length && !out.structuredContent) out.text = 'Araç bir sonuç metni göndermedi.';
  return out;
}

const HINTS = {
  [ERROR_CODES.CANCELLED]: '',
  [ERROR_CODES.PERMISSION_DENIED]: '',
  [ERROR_CODES.SCHEMA_INVALID]: 'Araç adını ve parametrelerini araç tanımına göre düzelt.',
  [ERROR_CODES.RESPONSE_TOO_LARGE]: 'Daha dar kapsamlı bir istekle yeniden dene.',
  [ERROR_CODES.INVALID_CONFIG]: 'Sunucu ayarlarını kontrol et.',
};
const hintFor = (code) => HINTS[code] ?? defaultActionHint(code);

/** What went wrong, for the user: without secrets, with the last lines the program wrote. */
function describeError(raw, client = raw?.client) {
  const error = asMcpError(raw);
  let code = error.code;
  if (code === RPC) {
    code = error.rpcCode === -32602 ? ERROR_CODES.SCHEMA_INVALID : ERROR_CODES.SERVER_UNAVAILABLE;
  }
  const secrets = client?.secretValues() || [];
  const lines = [`Kod: ${code}`];
  if (error.detail) lines.push(`Ayrıntı: ${error.detail}`);
  if (client?.protocolVersion) lines.push(`Protokol: ${client.protocolVersion}`);
  const output = client?.stderr?.toString().trim();
  if (output) lines.push('Program çıktısı:', output);
  return {
    errorCode: code,
    text: cleanLine(sanitizeForDiagnostics(error.message, secrets), 600),
    actionHint: hintFor(code),
    diagnostics: defuse(sanitizeForDiagnostics(lines.join('\n'), secrets), 9000),
  };
}

/* ---------- Manager ---------- */

// From the riskiest down: when two readings of a tool differ, the more careful one counts.
const BY_RISK = ['delete', 'command', 'exfiltrate', 'write', 'network', 'read'];

/** The class of an external tool. The shared rule looks for whole words, so names are split first. */
function classOf(tool) {
  const words = tool.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^\p{L}\p{N}]+/gu, ' ');
  const found = [words, tool.name].map((name) =>
    inferSideEffectClass(
      { name, description: tool.description, annotations: tool.annotations },
      { isExternal: true },
    ),
  );
  return BY_RISK.find((risk) => found.includes(risk)) || 'network';
}

const connectionHash = (record, secrets) =>
  hashOf([
    record.transport,
    record.command,
    record.args,
    record.cwd,
    record.env,
    record.url,
    record.authType,
    record.headerName,
    record.allowLoopbackHttp,
    record.timeoutMs,
    secrets.authSecret,
    secrets.secretEnv,
  ]);

/** Waits for shared work, but leaves it running when only this caller has given up. */
function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(stoppedError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(stoppedError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

// These say nothing about the health of a server.
const NOT_A_CRASH = new Set([
  ERROR_CODES.AUTH_REQUIRED,
  ERROR_CODES.CANCELLED,
  ERROR_CODES.CIRCUIT_OPEN,
  ERROR_CODES.INVALID_CONFIG,
  ERROR_CODES.PERMISSION_DENIED,
]);

/** All connections to external servers. Emits 'status' with a row of `snapshot()`. */
class ExternalMcpManager extends EventEmitter {
  constructor({ store, idleMs = IDLE_MS, retryDelayMs = RETRY_DELAY_MS, spawn: spawnFn, lookup } = {}) {
    super();
    if (!store) throw Error('MCP sunucu deposu verilmedi.');
    this.store = store;
    this.idleMs = idleMs;
    this.retryDelayMs = retryDelayMs;
    this.clientOptions = { ...(spawnFn ? { spawn: spawnFn } : {}), ...(lookup ? { lookup } : {}) };
    this.links = new Map(); // server + scope -> connection; scopes (chats) never share one
    this.leaving = new Set(); // clients that are being closed
    this.health = new Map(); // server id -> { failures, paused, code, error, hash }
    this.tests = new Map();
    this.waits = new Set(); // pauses before a retry
    this.toolLists = new WeakMap(); // tool list of the store -> the same with class and hash
    this.stopped = false;
    this.onStoreChange = ({ serverId, kind }) => {
      if (kind === 'saved' || kind === 'deleted') this.settingsChanged(serverId);
    };
    store.on?.('change', this.onStoreChange);
  }

  createClient(config, secrets) {
    const Client = config.transport === 'http' ? HttpMcpClient : StdioMcpClient;
    return new Client(config, secrets, this.clientOptions);
  }

  previewStdioCommand(config) {
    return previewStdioCommand(config);
  }

  /* ---------- Connections ---------- */

  settingsChanged(serverId) {
    const record = this.store.getServer(serverId);
    const hash = record?.enabled ? connectionHash(record, this.store.getSecrets(serverId)) : '';
    for (const link of this.linksOf(serverId)) if (link.hash !== hash) this.drop(link, { now: !hash });
    // Failures of the old settings say nothing about the new ones.
    if (this.health.has(serverId) && this.health.get(serverId).hash !== hash) this.health.delete(serverId);
    this.announce(serverId);
  }

  linksOf(serverId) {
    return [...this.links.values()].filter((link) => link.serverId === serverId);
  }

  healthOf(serverId) {
    if (!this.health.has(serverId)) {
      this.health.set(serverId, { failures: 0, paused: false, code: '', error: '', hash: '' });
    }
    return this.health.get(serverId);
  }

  /** The connection of one scope, opened once however many calls ask for it at the same time. */
  async connect(serverId, { scopeKey = '', signal } = {}) {
    if (this.stopped) throw new McpError(ERROR_CODES.SERVER_UNAVAILABLE, 'Charles kapanıyor.');
    const { record } = this.currentTool(serverId);
    const health = this.healthOf(serverId);
    if (health.paused) {
      throw new McpError(
        ERROR_CODES.CIRCUIT_OPEN,
        `“${record.name}” sunucusu üst üste ${MAX_FAILURES} kez çöktüğü için duraklatıldı.`,
        { refused: true, detail: health.error },
      );
    }
    const secrets = this.store.getSecrets(serverId);
    if (secrets.missing.length) {
      throw new McpError(
        ERROR_CODES.AUTH_REQUIRED,
        `“${record.name}” için kayıtlı gizli değer açılamadı; ayarlardan yeniden gir.`,
        { refused: true, detail: secrets.missing.join(', ') },
      );
    }
    const hash = connectionHash(record, secrets);
    health.hash = hash;
    const key = stableJson([serverId, String(scopeKey ?? '')]);
    let link = this.links.get(key);
    if (link && (link.hash !== hash || link.client.ended || link.client.closed)) {
      this.drop(link);
      link = null;
    }
    link ||= this.start(record, secrets, { key, scopeKey: String(scopeKey ?? ''), hash });
    await abortable(link.promise, signal);
    return link;
  }

  start(record, secrets, { key, scopeKey, hash }) {
    const client = this.createClient(record, secrets);
    const link = {
      key,
      hash,
      scopeKey,
      client,
      serverId: record.id,
      fingerprint: record.fingerprint,
      ready: false,
      busy: 0,
      dropped: 0, // tools left out because Charles cannot use them
      timer: null,
      refresh: null,
      promise: null,
    };
    this.links.set(key, link);
    client.on('toolsChanged', () => {
      clearTimeout(link.refresh);
      link.refresh = setTimeout(() => this.readTools(link).catch(() => {}), 500);
      link.refresh.unref?.();
    });
    client.on('ended', ({ crash }) => {
      this.forget(link);
      if (crash && link.ready) this.noteFailure(link, client.ended);
      else this.announce(record.id);
    });
    link.promise = (async () => {
      try {
        await client.connect();
        await this.readTools(link);
      } catch (error) {
        const dropped = client.closed; // by a changed setting or a shutdown: not the server's fault
        this.forget(link);
        this.leave(client, { now: true });
        if (!dropped) this.noteFailure(link, error);
        const failure = asMcpError(error);
        failure.sent = false; // connecting runs no tool: nothing can be half done over there
        // For describeError; not enumerable, so that printing the error does not print the settings.
        throw Object.defineProperty(failure, 'client', { value: client, configurable: true });
      }
      link.ready = true;
      this.rest(link);
      this.announce(record.id);
      return link;
    })();
    link.promise.catch(() => {});
    this.announce(record.id);
    return link;
  }

  /** Reads the tool list and stores it, unless the settings have changed in the meantime. */
  async readTools(link, signal) {
    const { tools, dropped } = cleanToolList(await link.client.listTools({ signal }));
    link.dropped = dropped;
    this.remember(link, { toolsCache: tools, lastConnectedAt: Date.now(), lastError: '', lastErrorCode: '' });
    return tools;
  }

  remember(link, patch) {
    if (this.store.getServer(link.serverId)?.fingerprint !== link.fingerprint) return;
    try {
      this.store.updateServerRuntime(link.serverId, patch);
    } catch {}
  }

  /** An idle connection is closed after a while; the next call opens a new one. */
  rest(link) {
    clearTimeout(link.timer);
    if (link.busy > 0 || this.links.get(link.key) !== link) return;
    link.timer = setTimeout(() => this.drop(link), this.idleMs);
    link.timer.unref?.();
  }

  forget(link) {
    clearTimeout(link.timer);
    clearTimeout(link.refresh);
    if (this.links.get(link.key) === link) this.links.delete(link.key);
  }

  drop(link, options) {
    this.forget(link);
    const closed = this.leave(link.client, options);
    this.announce(link.serverId);
    return closed;
  }

  leave(client, options) {
    this.leaving.add(client);
    return Promise.resolve(client.close(options))
      .catch(() => {})
      .finally(() => this.leaving.delete(client));
  }

  noteFailure(link, raw) {
    const error = describeError(raw, link.client);
    const health = this.healthOf(link.serverId);
    health.code = error.errorCode;
    health.error = error.text;
    if (!NOT_A_CRASH.has(error.errorCode)) health.failures++;
    if (health.failures >= MAX_FAILURES) health.paused = true;
    this.remember(link, { lastError: error.text, lastErrorCode: error.errorCode });
    this.announce(link.serverId);
  }

  noteSuccess(serverId) {
    const health = this.health.get(serverId);
    if (!health || (!health.failures && !health.code)) return;
    Object.assign(health, { failures: 0, paused: false, code: '', error: '' });
    this.announce(serverId);
  }

  /** Ends every connection of a server; the next call opens a new one. */
  async disconnect(serverId) {
    await Promise.all(this.linksOf(serverId).map((link) => this.drop(link)));
  }

  /** Ends the connections of one scope: its chat was closed. */
  async releaseScope(scopeKey) {
    const links = [...this.links.values()].filter((link) => link.scopeKey === String(scopeKey ?? ''));
    await Promise.all(links.map((link) => this.drop(link)));
  }

  /** The user's "connect again": forgets the failures and lifts the pause. */
  async reconnect(serverId, options) {
    this.health.delete(serverId);
    await this.disconnect(serverId);
    return this.refreshTools(serverId, options);
  }

  /** Connects and reads the tool list anew. Answers like testConnection; never throws. */
  async refreshTools(serverId, { signal } = {}) {
    let link = null;
    try {
      const open = this.links.has(stableJson([serverId, '']));
      link = await this.connect(serverId, { signal });
      link.busy++;
      clearTimeout(link.timer);
      try {
        if (open) await abortable(this.readTools(link), signal);
      } finally {
        link.busy--;
        this.rest(link);
      }
      this.noteSuccess(serverId);
      const tools = this.store.getServer(serverId)?.toolsCache || [];
      return { ok: true, serverId, ...this.describeServer(link.client, tools, link.dropped) };
    } catch (error) {
      return { ok: false, serverId, ...describeError(error, link?.client) };
    }
  }

  describeServer(client, tools, dropped) {
    return {
      toolCount: tools.length,
      droppedTools: dropped,
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        sideEffectClass: classOf(tool),
      })),
      protocolVersion: client.protocolVersion,
      serverInfo: client.serverInfo,
    };
  }

  /* ---------- Testing settings ---------- */

  /**
   * Tries settings that need not be saved: connects, reads the tool list, calls no tool, and
   * leaves nothing running. Answers with `ok: false` and a reason instead of throwing.
   */
  async testConnection(config, secrets = {}, { signal, testId = randomUUID() } = {}) {
    this.cancelTest(testId);
    const started = Date.now();
    const stop = new AbortController();
    const test = { stop, client: null };
    const onAbort = () => this.endTest(test);
    signal?.addEventListener('abort', onAbort, { once: true });
    this.tests.set(testId, test);
    try {
      if (signal?.aborted || this.stopped) throw stoppedError();
      test.client = this.createClient(config || {}, secrets);
      await test.client.connect({ signal: stop.signal });
      const { tools, dropped } = cleanToolList(await test.client.listTools({ signal: stop.signal }));
      return {
        ok: true,
        testId,
        ...this.describeServer(test.client, tools, dropped),
        durationMs: Date.now() - started,
      };
    } catch (error) {
      const reason = stop.signal.aborted ? stoppedError() : error;
      return { ok: false, testId, ...describeError(reason, test.client), durationMs: Date.now() - started };
    } finally {
      signal?.removeEventListener('abort', onAbort);
      if (test.client) await this.leave(test.client, { now: stop.signal.aborted });
      if (this.tests.get(testId) === test) this.tests.delete(testId);
    }
  }

  endTest(test) {
    test.stop.abort();
    if (test.client) this.leave(test.client, { now: true });
  }

  /** Ends a running test and its program at once. */
  cancelTest(testId) {
    const test = this.tests.get(testId);
    if (!test) return false;
    this.endTest(test);
    return true;
  }

  /* ---------- Tools ---------- */

  /** The stored tools of a server with class and schema hash, without the ones switched off. */
  toolsOf(record) {
    let tools = this.toolLists.get(record.toolsCache);
    if (!tools) {
      tools = record.toolsCache.map((tool) =>
        Object.freeze({ ...tool, schemaHash: hashOf(tool.inputSchema), sideEffectClass: classOf(tool) }),
      );
      this.toolLists.set(record.toolsCache, tools);
    }
    return record.disabledTools.length
      ? tools.filter((tool) => !record.disabledTools.includes(tool.name))
      : tools;
  }

  /**
   * The server and tool as they are now. Throws when the server is gone or off, or when the call
   * was meant for other settings or another version of the tool.
   */
  currentTool(serverId, toolName, { serverFingerprint, schemaHash } = {}) {
    const record = this.store.getServer(serverId);
    const no = (code, text) => new McpError(code, text, { refused: true });
    if (!record) throw no(ERROR_CODES.SERVER_UNAVAILABLE, 'Bu sunucu ayarlarda yok.');
    if (!record.enabled) throw no(ERROR_CODES.SERVER_UNAVAILABLE, `“${record.name}” sunucusu kapalı.`);
    if (serverFingerprint && serverFingerprint !== record.fingerprint) {
      throw no(ERROR_CODES.PERMISSION_DENIED, 'Sunucu ayarları bu sırada değişti; araç çalıştırılmadı.');
    }
    if (toolName === undefined) return { record, tool: null };
    if (record.disabledTools.includes(toolName)) {
      throw no(ERROR_CODES.PERMISSION_DENIED, 'Bu araç ayarlardan kapatılmış.');
    }
    const tool = this.toolsOf(record).find((item) => item.name === toolName) || null;
    if (tool && schemaHash && schemaHash !== tool.schemaHash) {
      throw no(ERROR_CODES.PERMISSION_DENIED, 'Araç tanımı bu sırada değişti; araç çalıştırılmadı.');
    }
    return { record, tool };
  }

  /** For the permission check: the tool's fingerprint as it is now, or null when it is not usable. */
  describeTool(serverId, toolName) {
    try {
      const { record, tool } = this.currentTool(serverId, toolName);
      if (!tool) return null;
      const { schemaHash, sideEffectClass } = tool;
      return { serverFingerprint: record.fingerprint, schemaHash, sideEffectClass };
    } catch {
      return null;
    }
  }

  /**
   * Runs one tool and always answers with a result object. `serverFingerprint` and `schemaHash`
   * say what the permission was given for. Only a call that just reads is tried a second time
   * after the connection broke; anything else ends with "outcome unknown".
   */
  async callTool(serverId, toolName, args = {}, options = {}) {
    const { signal, scopeKey = '', timeoutMs } = options;
    let retries = 0;
    let reads = options.sideEffectClass === 'read';
    let link = null;
    for (;;) {
      try {
        const known = this.currentTool(serverId, toolName, options);
        reads = (options.sideEffectClass || known.tool?.sideEffectClass) === 'read';
        link = await this.connect(serverId, { scopeKey, signal });
        // A new connection brings a new tool list, so what was allowed is compared once more.
        if (!this.currentTool(serverId, toolName, options).tool) {
          throw new McpError(ERROR_CODES.SCHEMA_INVALID, `“${toolName}” adlı araç bu sunucuda yok.`, {
            refused: true,
          });
        }
        link.busy++;
        clearTimeout(link.timer);
        let value;
        try {
          value = await link.client.callTool(toolName, args, { signal, ...(timeoutMs ? { timeoutMs } : {}) });
        } finally {
          link.busy--;
          this.rest(link);
        }
        const result = readResult(value, link.client.secretValues());
        this.noteSuccess(serverId);
        return { ...result, serverId, toolName, retries };
      } catch (raw) {
        const error = asMcpError(raw);
        // A program that crashed was counted when it ended; over HTTP only the call can tell.
        if (link && error.lost && link.client instanceof HttpMcpClient && !link.client.closed) {
          this.noteFailure(link, error);
        }
        const again = reads && error.lost && retries < 1 && !signal?.aborted && !this.stopped;
        if (!again || this.health.get(serverId)?.paused) {
          const client = error.client || link?.client;
          return this.failedCall(error, { serverId, toolName, reads, retries, client });
        }
        await this.pause(this.retryDelayMs * 2 ** retries, signal);
        retries++;
      }
    }
  }

  failedCall(error, { serverId, toolName, reads, retries, client }) {
    const { errorCode, text, actionHint, diagnostics } = describeError(error, client);
    // Sent, not a clear no, and not just reading: something may have happened over there.
    const uncertain = error.sent && !error.refused && !reads;
    const unknown = uncertain && error.lost;
    const code = unknown ? ERROR_CODES.UNKNOWN_WRITE_OUTCOME : errorCode;
    const message = unknown
      ? 'İstek gönderildikten sonra bağlantı koptu. İşlemin yapılıp yapılmadığı bilinmiyor; yeniden denemeden önce sonucu kontrol et.'
      : uncertain
        ? `${text} İşlem sunucuda yapılmış olabilir; yeniden denemeden önce sonucu kontrol et.`
        : text;
    const worthRetry = [
      ERROR_CODES.CONNECTION_REFUSED,
      ERROR_CODES.SERVER_UNAVAILABLE,
      ERROR_CODES.TIMEOUT,
    ].includes(code);
    return {
      ...createToolError({
        code,
        message,
        retryable: worthRetry && !uncertain && !error.refused,
        uncertainOutcome: uncertain,
        serverId,
        toolName,
        actionHint: unknown ? hintFor(code) : actionHint,
      }),
      content: [],
      retries,
      diagnostics,
    };
  }

  pause(ms, signal) {
    return new Promise((resolve) => {
      const wait = {
        end: () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', wait.end);
          this.waits.delete(wait);
          resolve();
        },
      };
      const timer = setTimeout(wait.end, ms);
      signal?.addEventListener('abort', wait.end, { once: true });
      this.waits.add(wait);
    });
  }

  /**
   * The tools of all enabled servers for the catalog. `scopeKey` (the chat) decides whose
   * connection the calls use.
   */
  getCatalogTools({ scopeKey = '' } = {}) {
    if (this.stopped) return [];
    const out = [];
    for (const record of this.store.servers) {
      if (!record.enabled) continue;
      const paused = this.health.get(record.id)?.paused === true;
      const connected = this.linksOf(record.id).some((link) => link.ready);
      for (const tool of this.toolsOf(record)) {
        const expected = {
          scopeKey,
          serverFingerprint: record.fingerprint,
          schemaHash: tool.schemaHash,
          sideEffectClass: tool.sideEffectClass,
        };
        out.push({
          serverId: record.id,
          serverName: record.name,
          originalName: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: tool.annotations,
          serverFingerprint: record.fingerprint,
          sideEffectClass: tool.sideEffectClass,
          // Room for opening the connection and for the second try of a read.
          timeoutMs: record.timeoutMs * 2 + 5000,
          supportsCancel: true,
          status: paused ? 'paused' : connected ? 'connected' : 'idle',
          execute: (args, { signal, callId } = {}) =>
            this.callTool(record.id, tool.name, args, { ...expected, signal, callId }),
        });
      }
    }
    return out;
  }

  /**
   * Changes only when a turn's tools would: another server, address, tool or parameter. Texts are
   * left out on purpose; some servers write today's date into a description.
   */
  getVersion() {
    if (this.versionFor !== this.store.servers) {
      this.versionFor = this.store.servers;
      this.version = hashOf(
        this.store.servers
          .filter((record) => record.enabled)
          .map((record) => [
            record.id,
            record.fingerprint,
            this.toolsOf(record).map((tool) => [tool.name, tool.schemaHash, tool.sideEffectClass]),
          ]),
      );
    }
    return this.version;
  }

  /* ---------- Status ---------- */

  row(record) {
    const health = this.health.get(record.id);
    const links = this.linksOf(record.id);
    const code = health?.code || record.lastErrorCode || '';
    let status = 'idle';
    if (!record.enabled) status = 'disabled';
    else if (health?.paused) status = 'paused';
    else if (links.some((link) => link.ready)) status = health?.failures ? 'degraded' : 'connected';
    else if (links.length) status = 'connecting';
    else if ([ERROR_CODES.CONNECTION_REFUSED, ERROR_CODES.SERVER_UNAVAILABLE, ERROR_CODES.TIMEOUT].includes(code)) {
      status = 'offline';
    } else if (code) status = 'error';
    const shown = status === 'paused' ? ERROR_CODES.CIRCUIT_OPEN : status === 'disabled' ? '' : code;
    return {
      serverId: record.id,
      status,
      error: shown ? health?.error || record.lastError || '' : '',
      errorCode: shown,
      actionHint: shown ? hintFor(shown) : '',
      toolCount: record.toolsCache.length,
    };
  }

  snapshot() {
    return this.store.servers.map((record) => this.row(record));
  }

  announce(serverId) {
    const record = this.store.getServer(serverId);
    if (!record || this.stopped) return;
    try {
      this.emit('status', this.row(record));
    } catch {}
  }

  /** Ends everything this manager started, and nothing else. No call is accepted afterwards. */
  async shutdown() {
    this.stopped = true;
    this.store.off?.('change', this.onStoreChange);
    for (const wait of [...this.waits]) wait.end();
    for (const test of this.tests.values()) this.endTest(test);
    for (const link of [...this.links.values()]) this.drop(link, { now: true });
    await Promise.allSettled([...this.leaving].map((client) => client.close({ now: true })));
    this.removeAllListeners();
  }
}

module.exports = {
  ExternalMcpManager,
  HttpMcpClient,
  MAX_RESPONSE_BYTES,
  McpError,
  StdioMcpClient,
  classOf,
  minimalSafeEnv,
  previewStdioCommand,
};
