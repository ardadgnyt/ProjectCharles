'use strict';
// Query only while the expanded player is open. Keep a small, in-memory cache.
const cache = new Map();
function parseLrc(text) {
  const lines = [];
  for (const row of String(text || '').slice(0, 100000).split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d{1,3}):([0-5]\d(?:\.\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const words = row.slice(stamps.at(-1).index + stamps.at(-1)[0].length).trim();
    for (const stamp of stamps) if (words) lines.push({ time: Number(stamp[1]) * 60 + Number(stamp[2]), text: words.slice(0, 500) });
  }
  return lines.sort((a, b) => a.time - b.time).slice(0, 1500);
}
const normalize = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
async function lookup({ title, artist, duration }, get = fetch) {
  const key = JSON.stringify([title, artist, Math.round(duration)]);
  if (!title || !artist || title.length > 240 || artist.length > 240) return { lines: [] };
  if (cache.has(key)) return cache.get(key);
  const pending = (async () => {
    const query = new URLSearchParams({ track_name: title, artist_name: artist });
    const res = await get('https://lrclib.net/api/search?' + query, {
      signal: AbortSignal.timeout(7000), redirect: 'error',
      headers: { 'User-Agent': 'ProjectCharles/1.1.9 (https://github.com/ardadgnyt/ProjectCharles)' },
    });
    if (!res.ok) throw Error('lyrics unavailable');
    const rows = await res.json();
    const delta = r => duration > 0 ? Math.abs(r.duration - duration) : 0;
    const matches = rows.filter(r => r.syncedLyrics && normalize(r.trackName) === normalize(title) &&
      normalize(r.artistName) === normalize(artist) && delta(r) <= 3).sort((a, b) => delta(a) - delta(b));
    return { lines: parseLrc(matches[0]?.syncedLyrics) };
  })().catch(() => { cache.delete(key); return { lines: [], error: true }; });
  if (cache.size >= 24) cache.delete(cache.keys().next().value);
  cache.set(key, pending);
  return pending;
}
module.exports = { parseLrc, lookup };
