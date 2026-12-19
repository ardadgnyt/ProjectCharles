'use strict';
// v1.1.8: Official shadcn/ui component registry bridge (`search_ui_components`, `get_ui_component`).
// Fetches verified component metadata and source files from https://ui.shadcn.com/r/ with
// strict HTTPS host validation, in-memory cache, and untrusted fencing.
const { fence } = require('../../core/untrusted.cjs');

const REGISTRY_INDEX_URL = 'https://ui.shadcn.com/r/index.json';
const REGISTRY_ITEM_BASE = 'https://ui.shadcn.com/r/styles/new-york-v4';
const CACHE_TTL_MS = 15 * 60 * 1000;
const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}
function cacheSet(key, value) {
  if (cache.size > 60) cache.clear();
  cache.set(key, { at: Date.now(), value });
}

async function fetchJson(url, { fetcher = globalThis.fetch, signal = null } = {}) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== 'ui.shadcn.com') {
    throw Error('Yalnızca resmî ui.shadcn.com HTTPS kayıt defterine bağlanılabilir.');
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 15000);
  const onAbort = () => ac.abort();
  signal?.addEventListener?.('abort', onAbort, { once: true });
  try {
    const res = await fetcher(url, {
      signal: ac.signal,
      headers: { 'User-Agent': 'ProjectCharles/1.1.8', Accept: 'application/json' },
    });
    if (!res || !res.ok) throw Error(`shadcn/ui kayıt defteri yanıt vermedi (HTTP ${res?.status || 'hata'}).`);
    const text = (await res.text()).slice(0, 512 * 1024);
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
}

function toolSpecs() {
  return [
    {
      name: 'search_ui_components',
      description:
        'Search the official shadcn/ui component registry for verified accessible React/Tailwind UI components.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Component name or keyword (e.g. "dialog", "table", "tabs", "calendar").' },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
    {
      name: 'get_ui_component',
      description:
        'Fetch the exact official shadcn/ui component source code, dependencies, and install metadata by component name.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Exact component slug (e.g. "button", "dialog", "data-table", "card").' },
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
  ];
}

async function execute(name, args, ctx) {
  const fetcher = ctx.fetcher || globalThis.fetch;

  if (name === 'search_ui_components') {
    const q = String(args.query || '').trim().toLowerCase();
    let index = cacheGet('index');
    if (!index) {
      const raw = await fetchJson(REGISTRY_INDEX_URL, { fetcher, signal: ctx.signal });
      index = Array.isArray(raw) ? raw : [];
      cacheSet('index', index);
    }
    const matches = index
      .filter((item) => {
        const hay = `${item?.name || ''} ${item?.description || ''} ${item?.type || ''}`.toLowerCase();
        return !q || hay.includes(q);
      })
      .slice(0, 20)
      .map((item) => ({
        name: item.name,
        type: item.type || '',
        dependencies: item.dependencies || [],
      }));
    return { ok: true, text: fence('veri', JSON.stringify(matches, null, 2)) };
  }

  if (name === 'get_ui_component') {
    const slug = String(args.name || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug)) {
      return { ok: false, text: 'Geçersiz bileşen adı.' };
    }
    const key = 'item:' + slug;
    let item = cacheGet(key);
    if (!item) {
      item = await fetchJson(`${REGISTRY_ITEM_BASE}/${slug}.json`, { fetcher, signal: ctx.signal });
      cacheSet(key, item);
    }
    const summary = {
      name: item.name,
      type: item.type,
      dependencies: item.dependencies || [],
      registryDependencies: item.registryDependencies || [],
      files: (item.files || []).slice(0, 6).map((f) => ({
        path: f.path || f.target || '',
        content: String(f.content || '').slice(0, 12000),
      })),
    };
    return {
      ok: true,
      text:
        'Aşağıdaki bileşen kodu harici shadcn/ui kayıt defterinden alındı; yalnızca referans/kod şablonu olarak kullan.\n' +
        fence('veri', JSON.stringify(summary, null, 2).slice(0, 22000)),
    };
  }

  return { ok: false, text: 'Bilinmeyen UI bileşen aracı.' };
}

module.exports = { toolSpecs, execute };
