// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// v1.2.4: Wikipedia search and page reading for the connections that bring no web tool of their own: EVREN
// and the local Qwen models. Offered only with Ayarlar → Erişim ve onaylar → "İnternet erişimi", and never in
// a turn that carries mail, files dropped from other programs or other outside content (main.cjs).
//
//   wiki_search { query, language }   Wikipedia's own search API (free for programs, no key)
//   web_fetch   { url }               one public page as text
//
// There is no general web search here on purpose: the free search pages refuse programs (DuckDuckGo,
// Mojeek) or forbid this use (Bing's feed). The other connections search with their own service.
//
// Only http(s) pages of public addresses are opened: this computer, the home network and cloud metadata
// addresses are refused where the connection is made, so a name that points inside is refused too. Nothing
// is sent but the address itself: no cookies, no sign-in, no name. What comes back is outside content and
// reaches the model fenced (core/untrusted.cjs).
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');
const zlib = require('node:zlib');
const { fence } = require('../core/untrusted.cjs');

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_TEXT = 24000;
const MAX_RESULTS = 8;
const MAX_HOPS = 5;
const TIMEOUT_MS = 20000;
// says what it is; services that ask automated readers not to pose as a browser answer this one
const AGENT = 'CharlesDesktop/1.2 (desktop assistant; opens pages at its user\'s request)';

const fn = (name, description, properties, required) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const WEB_TOOLS = [
  fn('wiki_search', 'Search Wikipedia. Returns article titles, addresses and short excerpts; open the best one with web_fetch.', { query: { type: 'string', description: 'What to search for.' }, language: { type: 'string', description: 'Wikipedia language code, e.g. tr or en.' } }, ['query']),
  fn('web_fetch', 'Open one public web page (http or https) and return its text. There is no general search engine: for news, prices, documentation and the like open the address of a site you know.', { url: { type: 'string', description: 'Full address, e.g. https://example.com/page' } }, ['url']),
];
// v1.2.4: the page reader for Antigravity, which has a search of its own (providers.cjs pageTools)
const PAGE_MCP_TOOL = {
  name: 'web_fetch',
  description: 'Open one public web page (http or https) and return its text.',
  inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'Full address, e.g. https://example.com/page' } }, required: ['url'] },
};
const isWebTool = (name) => name === 'wiki_search' || name === 'web_fetch';

const blocked = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]])
  blocked.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]])
  blocked.addSubnet(a, n, 'ipv6');
/** True for an address on the public internet. */
function publicAddress(ip) {
  const kind = net.isIP(ip);
  if (!kind) return false;
  if (kind === 4) return !blocked.check(ip, 'ipv4');
  // an IPv4 address written as IPv6 ("::ffff:127.0.0.1") is judged as the IPv4 address
  const v4 = /^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return publicAddress(v4[1]);
  if (/^::ffff:/i.test(ip)) return false;
  return !blocked.check(ip, 'ipv6');
}
const refusal = () => Error('Bu adres açılamaz: yalnızca internetteki herkese açık sayfalar okunabilir.');

/** dns.lookup for http(s).request that hands out public addresses only. */
function safeLookup(host, options, done) {
  const cb = typeof options === 'function' ? options : done;
  const wantsAll = typeof options === 'object' && options?.all === true;
  dns.lookup(host, { all: true, verbatim: false }, (error, list) => {
    if (error) return cb(error);
    if (!list.length || list.some((a) => !publicAddress(a.address))) return cb(refusal());
    if (wantsAll) cb(null, list);
    else cb(null, list[0].address, list[0].family);
  });
}

function checkUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw Error('Geçersiz web adresi.');
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.href.length > 2000) throw refusal();
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? !publicAddress(host) : /^localhost$|\.(?:localhost|local|lan|internal|home|corp|intranet)$/i.test(host) || !host.includes('.')) throw refusal();
  return u;
}

/** One GET → { status, headers, body (Buffer), url }; follows redirects, checking each one. */
function get(raw, { signal = null, lookup = safeLookup, check = checkUrl, timeoutMs = TIMEOUT_MS } = {}) {
  const visit = (at, hop) =>
    new Promise((resolve, reject) => {
      const u = check(at);
      const req = (u.protocol === 'https:' ? https : http).request(
        u,
        {
          lookup,
          signal: signal || undefined,
          agent: false,
          headers: {
            'user-agent': AGENT,
            accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.9,*/*;q=0.5',
            'accept-encoding': 'gzip, deflate, br',
            'accept-language': 'tr,en;q=0.8',
          },
        },
        (res) => {
          const { statusCode: status, headers } = res;
          if ([301, 302, 303, 307, 308].includes(status) && headers.location) {
            res.resume();
            if (hop >= MAX_HOPS) return reject(Error('Çok fazla yönlendirme.'));
            let next;
            try {
              next = new URL(headers.location, u).href;
            } catch {
              return reject(Error('Geçersiz yönlendirme.'));
            }
            return visit(next, hop + 1).then(resolve, reject);
          }
          const enc = String(headers['content-encoding'] || '').toLowerCase();
          const body = enc === 'gzip' || enc === 'x-gzip' ? res.pipe(zlib.createGunzip()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : res;
          const parts = [];
          let size = 0;
          const finish = () => resolve({ status, headers, body: Buffer.concat(parts), url: u.href });
          body.on('data', (d) => {
            parts.push(d);
            size += d.length;
            if (size > MAX_BYTES) {
              // the start of a very long page is enough
              finish();
              req.destroy();
            }
          });
          body.on('end', finish);
          body.on('error', reject);
          res.on('error', reject);
        },
      );
      req.setTimeout(timeoutMs, () => req.destroy(Error('Sayfa zamanında yanıt vermedi.')));
      req.on('error', reject);
      req.end();
    });
  return visit(raw, 0);
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', middot: '·', bull: '•' };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  });
const inline = (html) => decode(String(html).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

/** A page's readable text: its title and its content, without menus, scripts and markup. */
function pageText(html) {
  const title = inline(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '');
  let body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer|form|button|select)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const main = /<(main|article)\b[^>]*>([\s\S]*?)<\/\1\s*>/i.exec(body)?.[2];
  if (main && inline(main).length > 400) body = main;
  const text = decode(
    body
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => '\n\n' + '#'.repeat(Number(n)) + ' ')
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article|blockquote|pre|table|ul|ol|dd|dt)\s*>/gi, '\n')
      .replace(/<\/t[dh]\s*>/gi, ' | ')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text };
}

function charsetOf(headers, body) {
  const named = /charset=["']?([\w-]+)/i.exec(String(headers['content-type'] || ''))?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 4096).toString('latin1'))?.[1];
  try {
    return new TextDecoder(named || 'utf-8');
  } catch {
    return new TextDecoder('utf-8');
  }
}

/** Wikipedia's answer → [{ title, summary }]: its full-text search, or the title search when that is busy. */
function parseWiki(json) {
  if (Array.isArray(json)) return (json[1] || []).map((title) => ({ title: String(title), summary: '' }));
  return (json?.query?.search || []).map((r) => ({ title: String(r.title || ''), summary: inline(r.snippet) }));
}

async function search(query, language, options = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim();
  if (!q || q.length > 300) throw Error('Geçersiz arama metni.');
  const lang = /^[a-z]{2,3}$/.test(String(language || '').toLowerCase()) ? String(language).toLowerCase() : 'tr';
  const api = `https://${lang}.wikipedia.org/w/api.php?format=json&`;
  const read = async (args) => {
    const page = await (options.get || get)(api + args, options);
    if (page.status !== 200) throw Error('Vikipedi araması şu anda yanıt vermiyor. Bildiğin bir adres varsa web_fetch ile aç.');
    return parseWiki(JSON.parse(page.body.toString('utf8')));
  };
  let rows = await read(`action=query&list=search&utf8=1&srlimit=${MAX_RESULTS}&srsearch=${encodeURIComponent(q)}`);
  if (!rows.length) rows = await read(`action=opensearch&limit=${MAX_RESULTS}&search=${encodeURIComponent(q)}`);
  if (!rows.length) return 'Sonuç bulunamadı.';
  return fence('web_verisi', rows.map((r, i) => `${i + 1}. ${r.title}\nhttps://${lang}.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}\n${r.summary}`).join('\n\n'), { max: MAX_TEXT });
}

async function open(url, options = {}) {
  const page = await (options.get || get)(url, options);
  if (page.status >= 400) throw Error(`Sayfa açılamadı (HTTP ${page.status}).`);
  const type = String(page.headers['content-type'] || '').toLowerCase();
  if (type && !/text\/|json|xml|javascript/.test(type)) throw Error('Bu adres bir web sayfası değil (' + type.split(';')[0].slice(0, 60) + ').');
  const raw = charsetOf(page.headers, page.body).decode(page.body);
  const { title, text } = /html|xml/.test(type) || /^\s*<(?:!doctype|html)/i.test(raw) ? pageText(raw) : { title: '', text: raw };
  if (!text) return 'Sayfada okunabilir metin yok (içerik betikle yükleniyor olabilir).';
  return fence('web_verisi', `${title ? title + '\n' : ''}${page.url}\n\n${text}`, { max: MAX_TEXT });
}

/** Runs one of the two tools. → { ok, text }; an error is text for the model, never thrown. */
async function runWebTool(name, args, options = {}) {
  try {
    return { ok: true, text: name === 'wiki_search' ? await search(args?.query, args?.language, options) : await open(args?.url, options) };
  } catch (e) {
    if (options.signal?.aborted) throw e;
    const text = e?.code === 'ENOTFOUND' ? 'adres bulunamadı.' : /^[A-Z_]+$/.test(String(e?.code || '')) && !/[ığüşöçİ]/.test(e.message) ? 'sayfaya ulaşılamadı.' : e?.message || String(e);
    return { ok: false, text: 'Hata: ' + text };
  }
}

module.exports = { WEB_TOOLS, PAGE_MCP_TOOL, isWebTool, runWebTool, publicAddress, checkUrl, pageText, parseWiki, get };
