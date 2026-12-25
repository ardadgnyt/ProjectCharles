'use strict';
// v1.3.0: a small Google Drive v3 client for the encrypted profile backup. Only the hidden app
// folder (scope drive.appdata) is used: Charles never sees the user's other Drive files, and the
// backups do not show up in the Drive window. The access token stays in plugins.cjs: `access`
// is { connected(), hasScope(), fetch(url, options), connect?() } from Plugins.driveAccess();
// no token value ever reaches this file, its errors or the log.
const crypto = require('node:crypto');

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const PREFIX = 'charles-profile-';
const KEEP = 3;
const MAX_BYTES = 800 * 1024 * 1024;
const MULTIPART_LIMIT = 5 * 1024 * 1024;
// Google Drive v3 resumable chunks must be a multiple of 256 KiB (except the last chunk)
const CHUNK_SIZE = 4 * 1024 * 1024;
const FIELDS = 'id,name,size,createdTime,appProperties';

function fail(message, code, status) {
  const e = Error(message);
  e.code = code;
  if (status) e.status = status;
  return e;
}

/** Caps a Google Drive appProperties value by UTF-8 bytes so key+value always stays under Drive's 124-byte limit. */
function capUtf8(value, maxBytes = 100) {
  let s = String(value || '').replace(/[\r\n\t\x00-\x1f]/g, ' ').trim();
  while (s && Buffer.byteLength(s, 'utf8') > maxBytes) s = s.slice(0, -1);
  return s;
}

async function reasons(r) {
  const out = [];
  try {
    const body = await r.json();
    for (const item of body?.error?.errors || []) if (typeof item?.reason === 'string') out.push(item.reason);
    for (const item of body?.error?.details || []) if (typeof item?.reason === 'string') out.push(item.reason);
    if (typeof body?.error?.status === 'string') out.push(body.error.status);
  } catch {}
  return out;
}

/** Turkish message for a failed Drive answer; response bodies are matched, never shown. */
async function httpError(r) {
  const why = await reasons(r);
  const has = (re) => why.some((x) => re.test(x));
  if (r.status === 401) return fail('Google oturumu geçersiz (401). Ayarlar’daki Servisler sayfasından Google hesabını yeniden bağla.', 'auth', 401);
  if (r.status === 403) {
    if (has(/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|PERMISSION_DENIED/i))
      return fail('Drive yedeği için ek izin gerekli. “Drive iznini ver” ile izin ver.', 'needs_consent', 403);
    if (has(/storageQuotaExceeded|quotaExceeded/i)) return fail('Google Drive depolama alanın dolu; yedek yüklenemedi.', 'quota', 403);
    if (has(/rateLimitExceeded|userRateLimitExceeded/i)) return fail('Google Drive şu an çok fazla istek alıyor (403). Biraz sonra tekrar dene.', 'rate', 403);
    if (has(/accessNotConfigured|SERVICE_DISABLED/i))
      return fail('Google Cloud projende Google Drive API kapalı (403). API’yi açıp tekrar dene.', 'api_disabled', 403);
    return fail('Google Drive erişimi reddedildi (403).', 'forbidden', 403);
  }
  if (r.status === 404) return fail('Drive’daki yedek bulunamadı (404). Başka bir cihaz silmiş olabilir.', 'not_found', 404);
  if (r.status === 429) return fail('Google Drive şu an çok fazla istek alıyor (429). Biraz sonra tekrar dene.', 'rate', 429);
  if (r.status >= 500) return fail(`Google Drive şu an yanıt vermiyor (HTTP ${r.status}). Biraz sonra tekrar dene.`, 'server', r.status);
  return fail(`Google Drive isteği başarısız (HTTP ${r.status}).`, 'http', r.status);
}

async function readLimited(r, max, onProgress = null, expectedSize = 0) {
  const declared = Number(r.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > max) throw fail('Drive’daki yedek izin verilen boyuttan büyük.', 'too_large');
  const fallback = Number(expectedSize);
  const targetSize = Number.isFinite(declared) && declared > 0 ? declared : Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
  const report = typeof onProgress === 'function' ? onProgress : null;
  report?.(0);
  if (r.body && typeof r.body.getReader === 'function') {
    const reader = r.body.getReader();
    const parts = [];
    let total = 0;
    let lastFrac = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        try {
          await reader.cancel();
        } catch {}
        throw fail('Drive’daki yedek izin verilen boyuttan büyük.', 'too_large');
      }
      parts.push(Buffer.from(value));
      if (targetSize > 0) {
        const frac = Math.min(1, total / targetSize);
        if (frac - lastFrac >= 0.01) {
          lastFrac = frac;
          report?.(frac);
        }
      }
    }
    report?.(1);
    return Buffer.concat(parts);
  }
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw fail('Drive’daki yedek izin verilen boyuttan büyük.', 'too_large');
  report?.(1);
  return buf;
}

function describe(file) {
  if (!file || typeof file.id !== 'string') return null;
  const p = file.appProperties && typeof file.appProperties === 'object' ? file.appProperties : {};
  return {
    id: file.id,
    name: String(file.name || ''),
    size: Number(file.size) || 0,
    createdAt: Number(p.createdAt) || Date.parse(file.createdTime) || 0,
    revision: typeof p.rev === 'string' && p.rev ? p.rev : file.id,
    deviceId: String(p.deviceId || ''),
    deviceName: String(p.deviceName || ''),
    appVersion: String(p.appVersion || ''),
  };
}

function parseRangeEnd(header) {
  if (typeof header !== 'string') return null;
  const m = /^bytes=\d+-(\d+)$/i.exec(header.trim());
  if (!m) return null;
  const end = Number(m[1]);
  return Number.isSafeInteger(end) && end >= 0 ? end : null;
}

function isRetryableChunkError(e) {
  const code = String(e?.code || '');
  if (['timeout', 'network', 'rate', 'server'].includes(code)) return true;
  const status = Number(e?.status) || 0;
  return status === 429 || status >= 500;
}

class DriveBackup {
  constructor({ access, timeoutMs = 60000, maxBytes = MAX_BYTES, keep = KEEP, multipartLimit = MULTIPART_LIMIT, chunkSize = CHUNK_SIZE, maxChunkRetries = 3, retryDelayMs = 1000 } = {}) {
    this.access = access || null;
    this.timeoutMs = timeoutMs;
    this.maxBytes = maxBytes;
    this.keep = keep;
    this.multipartLimit = multipartLimit;
    this.chunkSize = Math.max(256 * 1024, chunkSize);
    this.maxChunkRetries = Math.max(0, Number(maxChunkRetries) || 0);
    this.retryDelayMs = Math.max(0, Number(retryDelayMs) || 0);
  }
  state() {
    const a = this.access;
    let connected = false,
      scope = false;
    try {
      connected = !!a?.connected?.();
      scope = connected && !!a?.hasScope?.();
    } catch {}
    return { available: !!a, connected, needsConsent: connected && !scope };
  }
  async connect() {
    if (!this.access?.connect) throw fail('Google Drive bağlantısı kullanılamıyor.', 'unavailable');
    if (!this.state().connected) throw fail('Önce Ayarlar’daki Servisler sayfasından Google hesabını bağla.', 'not_connected');
    await this.access.connect();
    return this.state();
  }
  ensure() {
    const s = this.state();
    if (!s.available) throw fail('Google Drive bağlantısı kullanılamıyor.', 'unavailable');
    if (!s.connected) throw fail('Google hesabı bağlı değil. Önce Ayarlar’daki Servisler sayfasından Google hesabını bağla.', 'not_connected');
    if (s.needsConsent) throw fail('Drive yedeği için ek izin gerekli. “Drive iznini ver” ile izin ver.', 'needs_consent');
  }
  async call(url, options = {}, bytes = 0, { allowStatuses = null } = {}) {
    this.ensure();
    // big uploads get more time: about 128 KB/s at worst, at most 30 minutes
    const ms = Math.min(30 * 60000, this.timeoutMs + Math.ceil(bytes / (128 * 1024)) * 1000);
    let r;
    try {
      r = await this.access.fetch(url, { ...options, signal: AbortSignal.timeout(ms) });
    } catch (e) {
      if (e?.code && ['not_connected', 'needs_consent'].includes(e.code)) throw e;
      if (
        e?.authState === 'reauth_required' ||
        e?.status === 401 ||
        ['invalid_grant', 'invalid_client', 'unauthorized_client', 'no_refresh_token'].includes(e?.reason)
      )
        throw fail('Google oturumu geçersiz. Ayarlar’daki Servisler sayfasından Google hesabını yeniden bağla.', 'auth', 401);
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw fail('Google Drive yanıt vermedi (zaman aşımı). Biraz sonra tekrar dene.', 'timeout');
      throw fail('Google Drive’a bağlanılamadı. İnternet bağlantını kontrol et.', 'network');
    }
    if (!r.ok && !(Array.isArray(allowStatuses) && allowStatuses.includes(r.status))) throw await httpError(r);
    return r;
  }
  /** Backups in the app folder, newest first. */
  async list() {
    const q = new URLSearchParams({
      spaces: 'appDataFolder',
      q: `name contains '${PREFIX}' and trashed = false`,
      fields: `files(${FIELDS})`,
      orderBy: 'createdTime desc',
      pageSize: '50',
    });
    const r = await this.call(API + '?' + q.toString());
    let body;
    try {
      body = await r.json();
    } catch {
      throw fail('Google Drive geçersiz bir yanıt verdi.', 'bad_response');
    }
    return (Array.isArray(body?.files) ? body.files : [])
      .map(describe)
      .filter((f) => f && f.name.startsWith(PREFIX))
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  async latest() {
    return (await this.list())[0] || null;
  }
  async download(id, { onProgress = null, expectedSize = 0 } = {}) {
    if (typeof id !== 'string' || !/^[\w-]{1,200}$/.test(id)) throw fail('Geçersiz Drive dosyası.', 'bad_id');
    const r = await this.call(`${API}/${encodeURIComponent(id)}?alt=media`, {}, this.maxBytes);
    try {
      return await readLimited(r, this.maxBytes, onProgress, expectedSize);
    } catch (e) {
      if (e?.code === 'too_large') throw e;
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw fail('Google Drive yanıt vermedi (zaman aşımı). Biraz sonra tekrar dene.', 'timeout');
      throw fail('Google Drive’a bağlanılamadı. İnternet bağlantını kontrol et.', 'network');
    }
  }
  /** meta: { rev, createdAt, deviceId, deviceName, appVersion } */
  async upload(data, meta = {}, { onProgress = null } = {}) {
    if (!Buffer.isBuffer(data) || !data.length) throw fail('Yüklenecek yedek boş.', 'empty');
    if (data.length > this.maxBytes) throw fail('Yedek Drive için çok büyük.', 'too_large');
    const report = typeof onProgress === 'function' ? onProgress : null;
    report?.(0);
    const createdAt = Number(meta.createdAt) || Date.now();
    const props = {
      rev: String(meta.rev || crypto.randomUUID()).slice(0, 64),
      createdAt: String(createdAt),
      deviceId: String(meta.deviceId || '').slice(0, 64),
      deviceName: capUtf8(meta.deviceName, 100),
      appVersion: String(meta.appVersion || '').slice(0, 32),
      format: '1',
    };
    const metadata = { name: `${PREFIX}${createdAt}.chbk`, parents: ['appDataFolder'], mimeType: 'application/octet-stream', appProperties: props };
    let r;
    if (data.length <= this.multipartLimit) {
      const boundary = 'charles-' + crypto.randomBytes(12).toString('hex');
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
        data,
        Buffer.from(`\r\n--${boundary}--`),
      ]);
      r = await this.call(
        `${UPLOAD}?uploadType=multipart&fields=${encodeURIComponent(FIELDS)}`,
        { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body },
        body.length,
      );
      report?.(1);
    } else {
      const start = await this.call(`${UPLOAD}?uploadType=resumable&fields=${encodeURIComponent(FIELDS)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'application/octet-stream',
          'X-Upload-Content-Length': String(data.length),
        },
        body: JSON.stringify(metadata),
      });
      const location = start.headers?.get?.('location');
      await start.body?.cancel?.().catch?.(() => {});
      let u;
      try {
        u = new URL(location);
      } catch {}
      if (!u || u.protocol !== 'https:' || u.hostname !== 'www.googleapis.com' || !u.pathname.startsWith('/upload/drive/v3/files'))
        throw fail('Google Drive yükleme adresi vermedi.', 'bad_response');
      const wait = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());
      let offset = 0;
      let retries = 0;
      while (offset < data.length) {
        const end = Math.min(data.length, offset + this.chunkSize);
        const chunk = data.subarray(offset, end);
        const isLast = end === data.length;
        try {
          r = await this.call(
            u.href,
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Range': `bytes ${offset}-${end - 1}/${data.length}`,
              },
              body: chunk,
            },
            chunk.length,
            { allowStatuses: [308] },
          );
        } catch (err) {
          if (!isRetryableChunkError(err) || retries >= this.maxChunkRetries) throw err;
          retries++;
          await wait(this.retryDelayMs * retries);
          let probe;
          try {
            probe = await this.call(
              u.href,
              {
                method: 'PUT',
                headers: { 'Content-Range': `bytes */${data.length}` },
                body: Buffer.alloc(0),
              },
              0,
              { allowStatuses: [308] },
            );
          } catch (probeErr) {
            if (!isRetryableChunkError(probeErr) || retries >= this.maxChunkRetries) throw probeErr;
            continue;
          }
          if (probe.status === 200 || probe.status === 201) {
            r = probe;
            offset = data.length;
            report?.(1);
            break;
          }
          const ack = parseRangeEnd(probe.headers?.get?.('range'));
          await probe.body?.cancel?.().catch?.(() => {});
          const next = ack !== null ? Math.min(data.length, ack + 1) : 0;
          if (next > offset) retries = 0;
          offset = next;
          report?.(offset / data.length);
          continue;
        }
        if (r.status === 200 || r.status === 201) {
          offset = data.length;
          report?.(1);
          break;
        }
        // 308 Resume Incomplete: respect Google Drive's Range header if partial and release the body
        const nextLoc = r.headers?.get?.('location');
        if (nextLoc) {
          try {
            const nextU = new URL(nextLoc);
            if (nextU.protocol === 'https:' && nextU.hostname === 'www.googleapis.com' && nextU.pathname.startsWith('/upload/drive/v3/files')) u = nextU;
          } catch {}
        }
        const ack = parseRangeEnd(r.headers?.get?.('range'));
        await r.body?.cancel?.().catch?.(() => {});
        if (ack !== null) {
          const next = Math.min(data.length, ack + 1);
          if (next <= offset) {
            if (retries >= this.maxChunkRetries) throw fail('Google Drive yüklemesi ilerlemedi.', 'bad_response');
            retries++;
            await wait(this.retryDelayMs * retries);
            continue;
          }
          offset = next;
          retries = 0;
          report?.(offset / data.length);
          if (offset >= data.length) throw fail('Google Drive yüklemeyi doğrulamadı.', 'bad_response');
          continue;
        }
        if (isLast) throw fail('Google Drive yüklemeyi doğrulamadı.', 'bad_response');
        offset = end;
        retries = 0;
        report?.(offset / data.length);
      }
    }
    let file;
    try {
      file = await r.json();
    } catch {}
    const out = describe(file);
    if (!out) throw fail('Google Drive yüklemeyi doğrulamadı.', 'bad_response');
    if (!file.appProperties) Object.assign(out, { revision: props.rev, createdAt, deviceId: props.deviceId, deviceName: props.deviceName });
    return out;
  }
  /** Keeps the newest `keep` backups and deletes the rest. Returns how many were deleted. */
  async prune(keep = this.keep) {
    const files = await this.list();
    let deleted = 0;
    for (const f of files.slice(Math.max(1, keep))) {
      try {
        await this.call(`${API}/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
        deleted++;
      } catch (e) {
        if (e?.code !== 'not_found') throw e;
      }
    }
    return deleted;
  }
}

module.exports = { DriveBackup, describe, PREFIX, KEEP, MAX_BYTES, MULTIPART_LIMIT, CHUNK_SIZE };
