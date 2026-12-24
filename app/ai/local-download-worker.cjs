// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// v1.2.4: downloads one file of the local models (app/ai/local-models.cjs) off the main process.
//
// A model is several gigabytes: reading, hashing and writing it in the main process would make the
// panel stutter. The worker gets one job ({ url, file, size, sha256, hosts, unzipTo }) and reports
// { type: 'progress' | 'verify' | 'done' | 'error' }. A connection that breaks is picked up where it
// stopped, also after Charles was closed: the finished part stays in "<file>.part".
//
// The address and the SHA-256 are fixed in local-models.cjs. The file gets its real name only after its
// size and hash are right; anything else is deleted and never started or loaded.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_HOPS = 6;
const RETRIES = 8;
const STALL_MS = 60000;

function allowed(raw, hosts) {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
    const h = u.hostname.toLowerCase();
    return (hosts || []).some((x) => (x.startsWith('.') ? h.endsWith(x) : h === x));
  } catch {
    return false;
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A failure that trying again cannot help (a wrong file, no disk space, a missing page). */
const final = (message, code) => Object.assign(Error(message), { final: true, code });

/** Opens the address from byte `from`, following only allowed redirects. */
async function open(url, from, { hosts, fetcher, signal }) {
  let at = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!allowed(at, hosts)) throw final('İndirme adresi izinli alan adları dışında.', 'host');
    const res = await fetcher(at, {
      redirect: 'manual',
      signal,
      headers: { 'user-agent': 'ProjectCharles', accept: '*/*', ...(from ? { range: `bytes=${from}-` } : {}) },
    });
    if (![301, 302, 303, 307, 308].includes(res.status)) return res;
    await res.body?.cancel?.().catch(() => {});
    const next = res.headers.get('location');
    if (!next) throw Error('Yönlendirme adresi eksik.');
    at = new URL(next, at).href;
  }
  throw Error('Çok fazla yönlendirme.');
}

/** The hash state of the bytes already in `file` (a download that goes on). */
function hashPart(file, hash, onBytes) {
  return new Promise((resolve, reject) => {
    let n = 0;
    const s = fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024 });
    s.on('data', (d) => {
      hash.update(d);
      n += d.length;
      onBytes?.(n);
    });
    s.on('error', reject);
    s.on('end', () => resolve(n));
  });
}

/**
 * Downloads job.url into job.file. `report` gets the messages of the file's head. Resolves when the file
 * is complete and its hash is right.
 */
async function download(job, { report = () => {}, fetcher = globalThis.fetch, signal = null, pause = wait, stallMs = STALL_MS } = {}) {
  const { url, file, size, sha256, hosts } = job;
  const part = file + '.part';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let hash = crypto.createHash('sha256');
  let got = 0;
  try {
    const have = fs.statSync(part).size;
    if (have > size) fs.rmSync(part, { force: true });
    else if (have) {
      got = await hashPart(part, hash, (n) => report({ type: 'resume', got: n, total: size }));
    }
  } catch {
    got = 0;
    hash = crypto.createHash('sha256');
  }
  let failures = 0;
  while (got < size) {
    signal?.throwIfAborted();
    const stall = new AbortController();
    let timer = null;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stall.abort(), stallMs);
    };
    const both = signal ? AbortSignal.any([signal, stall.signal]) : stall.signal;
    let fd = null;
    const before = got;
    try {
      alive();
      const res = await open(url, got, { hosts, fetcher, signal: both });
      if (got && res.status === 200) {
        // the server does not continue files: start over
        got = 0;
        hash = crypto.createHash('sha256');
        fs.rmSync(part, { force: true });
      } else if (got && res.status === 416) {
        throw final('Sunucudaki dosya beklenenden farklı.', 'size');
      } else if (res.status !== (got ? 206 : 200)) {
        await res.body?.cancel?.().catch(() => {});
        if ([401, 403, 404, 410].includes(res.status)) throw final(`Dosya indirme adresinde bulunamadı (HTTP ${res.status}).`, 'missing');
        throw Error(`HTTP ${res.status}`);
      }
      fd = fs.openSync(part, got ? 'a' : 'w');
      for await (const chunk of res.body) {
        alive();
        const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        if (got + buf.length > size) throw final('İndirilen dosya beklenenden büyük.', 'size');
        fs.writeSync(fd, buf);
        hash.update(buf);
        got += buf.length;
        report({ type: 'progress', got, total: size });
      }
      if (got < size) throw Error('Bağlantı yarıda kesildi.');
    } catch (e) {
      if (signal?.aborted) throw Object.assign(Error('İndirme durduruldu.'), { code: 'cancelled' });
      if (e?.code === 'ENOSPC') throw final('Diskte yer kalmadı.', 'space');
      if (e?.final) {
        if (e.code === 'size') fs.rmSync(part, { force: true });
        throw e;
      }
      // an attempt that moved forward does not count against the tries
      failures = got > before ? 0 : failures + 1;
      if (failures >= RETRIES) throw Object.assign(Error('İnternet bağlantısı kesildi. İndirme kaldığı yerden sürdürülebilir.'), { code: 'network' });
      report({ type: 'retry', got, total: size });
      await pause(Math.min(30000, 1000 * 2 ** failures));
    } finally {
      clearTimeout(timer);
      if (fd !== null)
        try {
          fs.closeSync(fd);
        } catch {}
    }
  }
  report({ type: 'verify', got, total: size });
  if (hash.digest('hex') !== String(sha256).toLowerCase()) {
    fs.rmSync(part, { force: true });
    throw final('İndirilen dosyanın SHA-256 doğrulaması başarısız oldu. Dosya silindi, yeniden indir.', 'hash');
  }
  fs.rmSync(file, { force: true });
  fs.renameSync(part, file);
}

/** Extracts a checked ZIP into an empty folder; a name that would leave it stops everything. */
function extract(zip, folder) {
  const { unzipSync } = require('fflate');
  const buf = fs.readFileSync(zip);
  const files = unzipSync(new Uint8Array(buf.buffer, buf.byteOffset, buf.length));
  const names = Object.keys(files);
  if (!names.length || names.length > 500) throw final('Arşiv beklenen biçimde değil.', 'zip');
  const root = path.resolve(folder);
  const targets = names
    .filter((n) => !/[\\/]$/.test(n))
    .map((n) => {
      const clean = n.replace(/\\/g, '/');
      const to = path.resolve(root, clean);
      if (/^\/|^[a-z]:|[\0\r\n:]/i.test(clean) || !to.startsWith(root + path.sep)) throw final('Arşivde güvenli olmayan dosya yolu var.', 'zip');
      return [n, to];
    });
  const temp = root + '.new';
  fs.rmSync(temp, { recursive: true, force: true });
  for (const [n, to] of targets) {
    const out = path.join(temp, path.relative(root, to));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, files[n]);
  }
  fs.rmSync(root, { recursive: true, force: true });
  fs.renameSync(temp, root);
}

module.exports = { download, extract, allowed };

const { parentPort, workerData, isMainThread } = require('node:worker_threads');
if (!isMainThread && parentPort && workerData?.localDownload) {
  require('../core/system-ca.cjs').trustSystemCertificates();
  const job = workerData.localDownload;
  const stop = new AbortController();
  parentPort.on('message', (m) => {
    if (m === 'cancel') stop.abort();
  });
  let sent = 0;
  const report = (m) => {
    // four lines a second are enough for a progress bar
    const now = Date.now();
    if (m.type === 'progress' && now - sent < 250) return;
    sent = now;
    parentPort.postMessage(m);
  };
  (async () => {
    try {
      await download(job, { report, signal: stop.signal });
      if (job.unzipTo) {
        extract(job.file, job.unzipTo);
        fs.rmSync(job.file, { force: true });
      }
      parentPort.postMessage({ type: 'done' });
    } catch (e) {
      parentPort.postMessage({ type: 'error', message: e?.message || String(e), code: e?.code || '' });
    } finally {
      parentPort.close();
    }
  })();
}
