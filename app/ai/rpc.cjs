// Line-delimited JSON-RPC transport used to talk to the Codex app-server.
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');

const MAX_MESSAGE = 48 * 1024 * 1024; // characters of one line

// JSONL framing works across split UTF-8 chunks. No shell, local TCP listener or token copying.
class Rpc extends EventEmitter {
  constructor(command, args, options = {}) {
    super();
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.buffer = '';
    this.child = spawn(command, args, {
      ...options,
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.receive(chunk));
    this.child.stdin.on('error', (e) => this.finish(e));
    // Drain diagnostics without exposing account data or writing them to disk.
    this.child.stderr.on('data', () => {});
    this.child.on('error', (e) => this.finish(e));
    this.child.on('close', (code, signal) =>
      this.finish(new Error(`Codex bağlantısı kapandı (${signal ?? code}). Yeniden bağlanın.`)),
    );
  }
  receive(chunk) {
    // v1.1.8: one message that is too large (pictures in a tool result, an endless command output) is
    // left out at its line break and the turn goes on. It used to end the whole connection.
    if (this.skipping) {
      const nl = chunk.indexOf('\n');
      if (nl < 0) return;
      this.skipping = false;
      chunk = chunk.slice(nl + 1);
    }
    this.buffer += chunk;
    if (chunk.indexOf('\n') < 0 && this.buffer.length <= MAX_MESSAGE) return;
    while (!this.closed) {
      const pos = this.buffer.indexOf('\n');
      if (pos > MAX_MESSAGE || (pos < 0 && this.buffer.length > MAX_MESSAGE)) {
        this.skipMessage(pos);
        continue;
      }
      if (pos < 0) break;
      const line = this.buffer.slice(0, pos);
      this.buffer = this.buffer.slice(pos + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        this.finish(new Error('Codex geçersiz bir protokol mesajı gönderdi.'));
        this.child.kill();
        return;
      }
      if (msg.method) this.emit(msg.id === undefined ? 'notification' : 'request', msg);
      else if (this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(msg.error.message || 'Codex isteği başarısız.'));
        else p.resolve(msg.result);
      }
    }
  }
  /** Drops the message at the start of the buffer (`nl`: its end, -1 = not here yet). */
  skipMessage(nl) {
    const head = this.buffer.slice(0, 400);
    const rest = nl < 0 ? '' : this.buffer.slice(nl + 1);
    this.buffer = '';
    this.skipping = nl < 0;
    const method = /^\s*\{[^{}\n]{0,300}?"method"\s*:\s*"([^"]{1,80})"/.exec(head)?.[1];
    const id = Number(/^\s*\{[^{}\n]{0,300}?"id"\s*:\s*(\d+)/.exec(head)?.[1] ?? NaN);
    if (method ? method === 'turn/completed' || !Number.isNaN(id) : !this.pending.has(id)) {
      // the end of a turn or a question cannot be left out: the turn would wait forever
      this.finish(new Error('Codex mesaj boyutu sınırı aşıldı.'));
      this.child.kill();
      return;
    }
    if (!method) {
      const p = this.pending.get(id);
      this.pending.delete(id);
      clearTimeout(p.timer);
      p.reject(new Error('Codex yanıtı okunamayacak kadar büyük.'));
    }
    this.buffer = rest;
  }
  send(message) {
    if (this.closed) throw new Error('Codex bağlı değil.');
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  request(method, params = {}, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex yanıt vermedi: ${method}`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.send({ id, method, params });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }
  finish(error) {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.pending.clear();
    this.emit('closed', error.message);
  }
  stop() {
    this.finish(new Error('Bağlantı sonlandırıldı.'));
    this.child.stdin.end();
    this.child.kill();
    this.child.stdout.destroy();
    this.child.stderr.destroy();
    this.child.unref();
  }
}
module.exports = { Rpc };
