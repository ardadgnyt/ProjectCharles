// v1.0.5: serves a file Charles ships (dist/, a module's folder) straight from disk for a custom protocol.
//
// The charles:// handler used to answer with net.fetch('file://…'). That request goes through Chromium's
// network stack; at Windows sign-in it sometimes failed (ERR_FAILED, -2: "Charles başlatılamadı") or never
// answered at all, so the page never loaded, no page process was made and the running Charles held the
// single-instance lock while showing nothing (owner's report, v1.0.4, with a security suite that hooks the
// network stack). Reading the file with fs needs nothing but the disk.
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.pdf': 'application/pdf',
};
// files up to this size are read at once (the page, its scripts and styles); larger ones are streamed
const READ_AT_ONCE = 8 * 1024 * 1024;
// a disk that is busy right after sign-in (an antivirus scan holding the file) gets a few more tries
const RETRIES = [60, 200, 600];

const mimeOf = (file) => TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const transient = (e) => ['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'EMFILE', 'ENFILE'].includes(e?.code);

/**
 * A Response for `file`, read from disk. 404 when it does not exist or is not a file, 500 when it cannot
 * be read after a few tries. `onError(code)` is told why (never the file's contents).
 * `headers` are added to the response (a module's own security headers). The file is opened first and
 * its size read from the open handle, so a busy file is retried before any answer is given (also for a
 * streamed one) and the length always matches what is sent.
 */
async function fileResponse(file, { mime = mimeOf(file), headers = {}, onError = null, fsImpl = fs } = {}) {
  for (let attempt = 0; ; attempt++) {
    let handle = null;
    try {
      handle = await fsImpl.promises.open(file, 'r');
      const st = await handle.stat();
      if (!st.isFile()) {
        await handle.close();
        return new Response('', { status: 404 });
      }
      if (st.size <= READ_AT_ONCE) {
        const body = await handle.readFile();
        await handle.close();
        return new Response(body, { status: 200, headers: { 'Content-Type': mime, 'Content-Length': String(body.length), ...headers } });
      }
      // the stream owns the handle from here and closes it when it ends or is cancelled
      const stream = handle.createReadStream({ end: st.size - 1 });
      handle = null;
      return new Response(Readable.toWeb(stream), { status: 200, headers: { 'Content-Type': mime, 'Content-Length': String(st.size), ...headers } });
    } catch (e) {
      try {
        await handle?.close();
      } catch {}
      if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR' || e?.code === 'EISDIR') return new Response('', { status: 404 });
      if (transient(e) && attempt < RETRIES.length) {
        await sleep(RETRIES[attempt]);
        continue;
      }
      try {
        onError?.(String(e?.code || e?.name || 'error'));
      } catch {}
      return new Response('', { status: 500 });
    }
  }
}

module.exports = { fileResponse, mimeOf, TYPES, RETRIES, READ_AT_ONCE };
