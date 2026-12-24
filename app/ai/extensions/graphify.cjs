'use strict';
// v1.1.8: Graphify Knowledge Graph engine.
// - Queries any existing `graphify-out/graph.json` directly in pure Node.js (zero latency, zero Python startup).
// - Supports BFS upstream/downstream impact analysis (`graph_impact_analysis`).
// - Can build/refresh `graphify-out/graph.json` via the optionally downloaded Graphify CLI.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveRoot } = require('./path-guard.cjs');

const graphCache = new Map(); // file -> { mtimeMs, graph }

function loadGraph(projectDir) {
  const file = path.join(projectDir, 'graphify-out', 'graph.json');
  if (!fs.existsSync(file)) return null;
  const st = fs.statSync(file);
  if (st.size > 64 * 1024 * 1024) throw Error('graph.json çok büyük (64 MB sınırı).');
  const cached = graphCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs) return cached.graph;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const links = Array.isArray(raw.links) ? raw.links : Array.isArray(raw.edges) ? raw.edges : [];
  const byId = new Map();
  const outEdges = new Map();
  const inEdges = new Map();
  for (const n of nodes) {
    const id = String(n?.id ?? '');
    if (!id) continue;
    byId.set(id, n);
    outEdges.set(id, []);
    inEdges.set(id, []);
  }
  for (const e of links) {
    const src = String(e?.source ?? e?.from ?? '');
    const dst = String(e?.target ?? e?.to ?? '');
    if (!src || !dst) continue;
    const rel = String(e?.relation || e?.type || e?.label || 'related');
    if (outEdges.has(src)) outEdges.get(src).push({ to: dst, rel, confidence: e?.confidence || '' });
    if (inEdges.has(dst)) inEdges.get(dst).push({ from: src, rel, confidence: e?.confidence || '' });
  }
  const graph = { file, nodes, links, byId, outEdges, inEdges };
  if (graphCache.size > 8) graphCache.clear();
  graphCache.set(file, { mtimeMs: st.mtimeMs, graph });
  return graph;
}

function nodeLabel(n) {
  const label = String(n?.label || n?.name || n?.id || '');
  const src = n?.source_file ? ` [${n.source_file}]` : n?.file ? ` [${n.file}]` : '';
  const type = n?.file_type || n?.type ? ` (${n.file_type || n.type})` : '';
  return `${label}${type}${src}`;
}

function queryGraph(graph, query, limit = 15) {
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) {
    // Return top hub nodes by total degree
    const ranked = graph.nodes
      .map((n) => {
        const id = String(n.id);
        const deg = (graph.inEdges.get(id)?.length || 0) + (graph.outEdges.get(id)?.length || 0);
        return { n, score: deg };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    return ranked.map(({ n, score }) => ({
      id: n.id,
      label: nodeLabel(n),
      degree: score,
    }));
  }
  const scored = [];
  for (const n of graph.nodes) {
    const hay = `${n.id || ''} ${n.label || ''} ${n.name || ''} ${n.source_file || ''} ${n.file || ''}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (hay.includes(term)) score += hay.startsWith(term) ? 4 : 2;
    }
    if (score > 0) {
      const id = String(n.id);
      const deg = (graph.inEdges.get(id)?.length || 0) + (graph.outEdges.get(id)?.length || 0);
      scored.push({ n, score: score * 10 + Math.min(deg, 20) });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ n }) => {
    const id = String(n.id);
    const outgoing = (graph.outEdges.get(id) || []).slice(0, 8).map((e) => `${e.rel} -> ${nodeLabel(graph.byId.get(e.to) || { id: e.to })}`);
    const incoming = (graph.inEdges.get(id) || []).slice(0, 8).map((e) => `${nodeLabel(graph.byId.get(e.from) || { id: e.from })} -(${e.rel})->`);
    return { id, node: nodeLabel(n), incoming, outgoing };
  });
}

function impactAnalysis(graph, target, maxDepth = 2, maxNodes = 40) {
  const q = String(target || '').trim().toLowerCase();
  if (!q) throw Error('Etki analizi için düğüm, fonksiyon veya dosya adı gerekli.');
  const seeds = graph.nodes.filter((n) => {
    const id = String(n.id || '').toLowerCase();
    const label = String(n.label || n.name || '').toLowerCase();
    const file = String(n.source_file || n.file || '').toLowerCase();
    return id === q || label === q || id.includes(q) || label.includes(q) || file.endsWith(q);
  }).slice(0, 6);
  if (!seeds.length) return { matched: [], upstream: [], downstream: [] };

  const bfs = (edgeMap, dirKey) => {
    const visited = new Set(seeds.map((s) => String(s.id)));
    const queue = seeds.map((s) => ({ id: String(s.id), depth: 0 }));
    const results = [];
    while (queue.length && results.length < maxNodes) {
      const cur = queue.shift();
      if (cur.depth >= maxDepth) continue;
      for (const edge of edgeMap.get(cur.id) || []) {
        const nextId = edge[dirKey];
        if (visited.has(nextId)) continue;
        visited.add(nextId);
        const node = graph.byId.get(nextId) || { id: nextId };
        results.push({ depth: cur.depth + 1, relation: edge.rel, node: nodeLabel(node) });
        queue.push({ id: nextId, depth: cur.depth + 1 });
        if (results.length >= maxNodes) break;
      }
    }
    return results;
  };

  return {
    matched: seeds.map(nodeLabel),
    upstreamCallers: bfs(graph.inEdges, 'from'),
    downstreamDependencies: bfs(graph.outEdges, 'to'),
  };
}

function toolSpecs({ reach, access } = {}) {
  return [
    {
      name: 'query_knowledge_graph',
      description:
        'Search the project Graphify knowledge graph (graphify-out/graph.json) to find symbols, files, hub nodes, and relationships without scanning raw files.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Symbol, module, file name, or concept to search. Leave empty for top architectural hubs.' },
          path: { type: 'string', description: 'Optional project folder path.' },
          limit: { type: 'integer', description: 'Max matching nodes (1-30).' },
        },
        additionalProperties: false,
      },
    },
    {
      name: 'graph_impact_analysis',
      description:
        'Trace upstream callers and downstream dependencies of a function, class, or file using Graphify to estimate blast radius before refactoring.',
      inputSchema: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'Function, class, module, or file name to inspect.' },
          depth: { type: 'integer', description: 'Traversal depth (1-4, default 2).' },
          path: { type: 'string', description: 'Optional project folder path.' },
        },
        required: ['target'],
        additionalProperties: false,
      },
    },
    {
      name: 'build_knowledge_graph',
      description:
        'Build or refresh graphify-out/graph.json for the project using the downloaded Graphify CLI.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Optional project folder path.' },
        },
        additionalProperties: false,
      },
    },
  ].filter((s) => s.name !== 'build_knowledge_graph' || (reach ? reach.write : ['auto', 'full'].includes(access)));
}

const { OutputTail, killTree } = require('../cli-output.cjs');

/** Runs `graphify update <dir>` (code only, no LLM) and resolves with { ok, text }. */
function runUpdate(bin, dir, signal) {
  return new Promise((resolve) => {
    const out = new OutputTail(20000);
    const child = spawn(bin, ['update', dir], {
      cwd: dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      // Updating a project graph must not refresh the user's other editor/agent integrations.
      env: { ...process.env, GRAPHIFY_NO_AUTO_REFRESH: '1', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    });
    const timer = setTimeout(() => {
      killTree(child);
      resolve({ ok: false, text: 'Graphify graf oluşturma zaman aşımına uğradı.' });
    }, 180000);
    const onAbort = () => {
      killTree(child);
      clearTimeout(timer);
      resolve({ ok: false, text: 'Graphify işlemi durduruldu.' });
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
    child.stdout?.on('data', (c) => out.add(c, 'out'));
    child.stderr?.on('data', (c) => out.add(c, 'err'));
    child.on('error', (e) => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      resolve({ ok: false, text: 'Graphify çalıştırılamadı: ' + e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      graphCache.clear();
      const text = String(out).trim().slice(-4000);
      resolve({ ok: code === 0, text: code === 0 ? `Graphify grafiği güncellendi.\n${text}` : `Graphify hatası (kod ${code}):\n${text}` });
    });
  });
}

// v1.2.6: an enabled Graphify keeps the project graph on its own; the model should not have to ask.
const AUTO_STALE_MS = 15 * 60 * 1000;
const autoJobs = new Map(); // dir -> promise of the running update
const autoLast = new Map(); // dir -> { at, ok, text }

/**
 * Starts a background `graphify update` when the graph is missing or older than 15 minutes and
 * none ran lately. Never waits for it. Returns 'ready' | 'building' | 'refreshing' | 'missing' | 'failed'.
 */
function ensureGraph(dir, bin, { now = Date.now(), staleMs = AUTO_STALE_MS, run = runUpdate } = {}) {
  if (!dir) return 'missing';
  const file = path.join(dir, 'graphify-out', 'graph.json');
  let mtime = 0;
  try {
    mtime = fs.statSync(file).mtimeMs;
  } catch {}
  if (autoJobs.has(dir)) return mtime ? 'refreshing' : 'building';
  const last = autoLast.get(dir);
  const fresh = mtime && now - mtime < staleMs;
  const triedLately = last && now - last.at < staleMs;
  if (!bin || fresh || triedLately) return mtime ? 'ready' : last && !last.ok ? 'failed' : 'missing';
  const job = Promise.resolve()
    .then(() => run(bin, dir))
    .catch((e) => ({ ok: false, text: String(e?.message || e) }))
    .then((result) => {
      autoLast.set(dir, { at: Date.now(), ok: Boolean(result?.ok), text: String(result?.text || '') });
      autoJobs.delete(dir);
      return result;
    });
  autoJobs.set(dir, job);
  autoLast.set(dir, { at: now, ok: true, text: '' });
  return mtime ? 'refreshing' : 'building';
}

const PROJECT_MARKERS = [
  'graphify-out', '.git', 'package.json', 'pyproject.toml', 'requirements.txt',
  'Cargo.toml', 'go.mod', 'tsconfig.json', 'Makefile', 'CMakeLists.txt', 'pom.xml', 'build.gradle',
];

/** True when `dir` looks like a code project (guards Chat-mode auto-build against Desktop/Documents). */
function isProjectDir(dir) {
  if (!dir) return false;
  try {
    if (PROJECT_MARKERS.some((m) => fs.existsSync(path.join(dir, m)))) return true;
    return fs.readdirSync(dir).some((name) => /\.(sln|csproj|fsproj|xcodeproj)$/i.test(name));
  } catch {
    return false;
  }
}

function lastError(dir) {
  const rec = autoLast.get(dir);
  return rec && !rec.ok ? String(rec.text || '').split(/\r?\n/).find(Boolean)?.slice(0, 180) || '' : '';
}

async function execute(name, args, ctx) {
  if (ctx.signal?.aborted) return { ok: false, text: 'İşlem durduruldu.' };
  if (name === 'build_knowledge_graph' && !(ctx.reach ? ctx.reach.write : ['auto', 'full'].includes(ctx.access))) {
    return { ok: false, text: 'Grafik oluşturmak için yazma izni gerekiyor.' };
  }
  const dir = resolveRoot(args.path, ctx, { write: name === 'build_knowledge_graph' });
  if (name === 'build_knowledge_graph') {
    const bin = ctx.installer?.binaryPath?.('graphify') || '';
    if (!bin) {
      return {
        ok: false,
        text: 'Graphify CLI henüz indirilmedi. Ayarlar’daki AI Eklentileri bölümünden Graphify için İndir düğmesine basabilirsin.',
      };
    }
    // wait for an automatic update of the same folder instead of starting a second one
    if (autoJobs.has(dir)) {
      const result = await autoJobs.get(dir);
      if (result?.ok) return result;
    }
    return await runUpdate(bin, dir, ctx.signal);
  }

  resolveRoot(path.join(dir, 'graphify-out', 'graph.json'), ctx);
  const graph = loadGraph(dir);
  if (!graph) {
    return {
      ok: false,
      text: `Bu projede henüz graphify-out/graph.json yok (${dir}). Önce build_knowledge_graph aracını çalıştırabilir veya RepoMap kullanabilirsin.`,
    };
  }
  if (name === 'query_knowledge_graph') {
    const limit = Math.max(1, Math.min(30, Number(args.limit) || 12));
    const matches = queryGraph(graph, args.query || '', limit);
    return {
      ok: true,
      text: JSON.stringify(
        { stats: { nodes: graph.nodes.length, edges: graph.links.length }, matches },
        null,
        2,
      ).slice(0, 16000),
    };
  }
  if (name === 'graph_impact_analysis') {
    const depth = Math.max(1, Math.min(4, Number(args.depth) || 2));
    const res = impactAnalysis(graph, args.target, depth);
    return { ok: true, text: JSON.stringify(res, null, 2).slice(0, 16000) };
  }
  return { ok: false, text: 'Bilinmeyen Graphify aracı.' };
}

module.exports = { toolSpecs, execute, loadGraph, queryGraph, impactAnalysis, ensureGraph, runUpdate, isProjectDir, lastError };
