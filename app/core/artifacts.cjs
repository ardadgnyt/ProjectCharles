'use strict';
const { randomUUID } = require('node:crypto');
const prefix = 'charles-preview://local/';
const policy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";

// Single-use URLs. No file lookup, preload, persistent origin, or inherited Charles privileges.
function previews() {
  const pending = new Map();
  function issue(html) {
    if (typeof html !== 'string' || !html.trim() || html.length > 1024 * 1024)
      throw Error('Önizleme için içerik boş veya çok büyük.');
    const url = prefix + randomUUID();
    while (pending.size >= 8) pending.delete(pending.keys().next().value);
    pending.set(url, html);
    setTimeout(() => pending.delete(url), 30000).unref();
    return url;
  }
  function serve(request) {
    const html = pending.get(request.url);
    if (!html || request.method !== 'GET') return new Response('', { status: 404 });
    pending.delete(request.url);
    return new Response(html, {headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': policy,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-read=(), clipboard-write=(), usb=(), serial=(), hid=()',
    }});
  }
  function navigation(event) {
    if (!event.isMainFrame && !pending.has(event.url)) event.preventDefault();
  }
  return { issue, serve, navigation };
}
module.exports = { previews, policy, prefix };
