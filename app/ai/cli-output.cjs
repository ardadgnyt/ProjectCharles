'use strict';
// v1.1.8: reading what a provider's command line tool prints while it works.
//
// Claude Code and Antigravity print one JSON line per step: every file they read, every command output
// and every picture they looked at (base64). Up to v1.1.8 all of it was kept until the end and a run
// that printed more than 2 000 000 characters was killed with "Yanıt boyutu sınırı aşıldı", although
// its answer was one short last line. A long code review always ended that way. Steps are now read line
// by line and forgotten; only an answer is kept.
const MAX_LINE = 32 * 1024 * 1024; // one step; a longer one is skipped, the run goes on
const MAX_ANSWER = 32 * 1024 * 1024; // a tool that prints nothing but its answer

/** Splits streamed text into lines without searching or copying the unfinished line again. */
class LineReader {
  constructor(maxLine = MAX_LINE) {
    this.maxLine = maxLine;
    this.skipped = 0;
    this.parts = [];
    this.size = 0;
    this.skipping = false;
  }
  take(text) {
    if (!text || this.skipping) return;
    this.size += text.length;
    if (this.size > this.maxLine) {
      this.parts = [];
      this.skipping = true;
      this.skipped++;
    } else this.parts.push(text);
  }
  /** The unfinished line ('' when there is none or it was too long); starts a new one. */
  rest() {
    const line = this.skipping ? '' : this.parts.join('');
    this.parts = [];
    this.size = 0;
    this.skipping = false;
    return line.endsWith('\r') ? line.slice(0, -1) : line;
  }
  /** → the lines this chunk completed. */
  push(chunk) {
    const lines = [];
    let from = 0;
    for (let nl = chunk.indexOf('\n'); nl >= 0; nl = chunk.indexOf('\n', from)) {
      this.take(chunk.slice(from, nl));
      const line = this.rest();
      if (line) lines.push(line);
      from = nl + 1;
    }
    this.take(chunk.slice(from));
    return lines;
  }
}

/** A command's output as UTF-8: its start and its end (errors and test totals are at the end). */
class OutputTail {
  constructor(max) {
    this.half = Math.ceil(max / 2);
    this.head = '';
    this.tail = '';
    this.cut = 0;
    this.decoders = new Map();
  }
  add(chunk, source = 'out') {
    if (!this.decoders.has(source)) this.decoders.set(source, new (require('node:string_decoder').StringDecoder)('utf8'));
    let text = typeof chunk === 'string' ? chunk : this.decoders.get(source).write(chunk);
    const free = this.half - this.head.length;
    if (free > 0) {
      this.head += text.slice(0, free);
      text = text.slice(free);
    }
    this.tail += text;
    if (this.tail.length > this.half * 2) {
      this.cut += this.tail.length - this.half;
      this.tail = this.tail.slice(-this.half);
    }
  }
  toString() {
    const over = Math.max(0, this.tail.length - this.half);
    const cut = this.cut + over;
    return this.head + (cut ? `\n… (${cut} karakter atlandı) …\n` : '') + (over ? this.tail.slice(over) : this.tail);
  }
}

/** Ends a program and everything it started (npm → node → tests); kill() alone leaves those running. */
function killTree(child, spawnFn = require('node:child_process').spawn) {
  if (!child) return;
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawnFn(require('node:path').join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.on?.('error', () => child.kill?.());
      killer.on?.('exit', (code) => code && child.kill?.());
      return;
    } catch {}
  }
  try {
    child.kill();
  } catch {}
}

module.exports = { LineReader, OutputTail, killTree, MAX_LINE, MAX_ANSWER };
