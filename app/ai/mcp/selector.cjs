'use strict';

const { PROVIDER_CAPABILITIES, SELECTION_MODES, schemaHash, estimateSchemaTokens } = require('./contracts.cjs');

const protectedNames = new Set(['list_subagent_providers', 'run_subagents', 'wait_subagents']);
const protectedTool = r => r.builtin !== false && protectedNames.has(r.originalName || r.name);
const fold = value => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
const intents = [
  [/referans|cagrildigi yer|kullanim yer|references?|callers?/, 'find_references'],
  [/sembol|tanim|symbol|definition/, 'find_symbol read_symbol'],
  [/etki|impact|bagimlilik|dependenc/, 'graph_impact_analysis query_knowledge_graph'],
  [/grafik|grafi[gk]|graph/, 'query_knowledge_graph graph_impact_analysis build_knowledge_graph'],
  [/belge|dokuman|kutuphane|context7|docs?|library/, 'resolve_library_docs query_library_docs'],
  [/\bweb|sayfa|url|wiki|internet|https? |page/, 'web_fetch wiki_search'],
  [/arayuz|\bui\b|ekran|tasarim|design|component/, 'inspect_ui read_design_doc search_ui_components get_ui_component'],
  [/alt ajan|subagent|gemini|claude|incelet/, 'run_subagents list_subagent_providers wait_subagents'],
  [/harita|yapi|repo ?map|structure/, 'get_repo_map'],
  [/test|lint|dogrula|verify/, 'verify_project'],
  [/karar|\bnot|bellek|hafiza|memory|decision/, 'project_notes_read project_notes_write'],
  [/\bast\b|yapisal/, 'ast_search'],
  [/komut|command|terminal/, 'run_compact_command'],
];
function weights(q) {
  const scores = new Map();
  for (const [pattern, names] of intents) if (pattern.test(q))
    names.split(' ').forEach((n, i) => scores.set(n, Math.max(scores.get(n) || 0, 100 - i * 5)));
  return scores;
}

// Small deterministic priority so proactive everyday tools beat alphabetical accidents (e.g.
// query_knowledge_graph ahead of build_knowledge_graph) when the prompt does not name any tool.
// Stays well below keyword matches (8+) and explicit intent (90-100), so prompt intent always wins.
const BASE_PRIORITY = new Map([
  ['query_knowledge_graph', 6],
  ['graph_impact_analysis', 5],
  ['get_repo_map', 5],
  ['find_symbol', 4],
  ['read_symbol', 4],
  ['verify_project', 4],
  ['project_notes_read', 3],
  ['project_notes_write', 3],
  ['run_compact_command', 3],
  ['resolve_library_docs', 2],
  ['inspect_ui', 2],
  ['read_design_doc', 2],
  ['ast_search', 2],
  ['find_references', 2],
]);

function rank(records, query, recent = []) {
  const q = fold(query);
  const boosts = weights(q);
  const words = [...new Set(q.split(' ').filter(w => w.length > 1))];
  return records.map(r => {
    const name = r.originalName || r.name;
    const key = fold([name, r.alias, r.extensionId, r.serverName, r.serverId, ...(r.tags || [])].join(' '));
    const desc = fold(r.description);
    let score = (boosts.get(name) || 0) + (BASE_PRIORITY.get(name) || 0);
    if (q && (' ' + q + ' ').includes(' ' + fold(name) + ' ')) score += 200;
    for (const w of words) score += key.includes(w) ? 8 : desc.includes(w) ? 1 : 0;
    if ([r.id, name, r.alias].some(n => n && recent.includes(n))) score += 4;
    return { r, score, id: r.id || name };
  }).sort((a,b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function searchCatalogTools(records, { query = '', includeSchema = false, serverId } = {}) {
  const matches = rank([...records].filter(r => !serverId || r.serverId === serverId), query)
    .filter(m => !fold(query) || m.score > 0);
  return matches.map(({ r }) => ({
    name: r.alias || r.name, serverId: r.serverId, serverName: r.serverName,
    description: String(r.description || '').slice(0, 200),
    ...(includeSchema === true || matches.length <= 3 ? { inputSchema: r.inputSchema } : {}),
  }));
}

function excluded(q, r) {
  if (!/kullanma|haric|yapma|istemiyorum|calistirma|olmadan|don t|dont|do not|without|exclude|\bno\b/.test(q)) return false;
  const name = r.originalName || r.name;
  const terms = [name, r.alias, r.extensionId, r.serverName, r.serverId].map(fold).filter(Boolean);
  for (const [pattern, names] of intents) {
    if (!names.split(' ').includes(name)) continue;
    for (const w of q.split(' ')) if (pattern.test(w)) terms.push(w);
  }
  if (protectedNames.has(name)) terms.push('alt ajan');
  if (/graph/.test(name)) terms.push('graphify');
  if (/library_docs/.test(name)) terms.push('context7');
  return terms.some(t => new RegExp('(?:^| )(?:(?:don t use|dont use|do not use|without|exclude|no) ' + t +
    '|' + t + '(?: yi| i| ile| aracini| arama| aramasi| aramasi da)? (?:kullanma|haric|yapma|istemiyorum|calistirma|olmadan))(?: |$)').test(q));
}

class SelectionCache {
  constructor() { this.entries = new Map(); }
  get(version, key) {
    if (this.version !== version) {
      this.entries.clear();
      this.version = version;
    }
    return this.entries.get(key);
  }
  set(key, value) {
    if (this.entries.size >= 64) this.entries.delete(this.entries.keys().next().value);
    this.entries.set(key, value);
  }
}

function userPrompt(prompt) {
  return String(prompt || '').split(/Aşağıdaki <[a-z_]+ id="|<baglam_verisi\b/i)[0];
}

function selectToolsForTurn(options = {}) {
  const { catalog, records = catalog?.list() || [], providerId = options.provider || 'gpt',
    prompt = '', recentTools = [], permissionManager: pm, chatId = '', projectKey = '', cache } = options;
  const selectionMode = SELECTION_MODES.includes(options.selectionMode) ? options.selectionMode : 'auto';
  const caps = Object.hasOwn(PROVIDER_CAPABILITIES, providerId) ? PROVIDER_CAPABILITIES[providerId] : PROVIDER_CAPABILITIES.gpt;
  const q = fold(userPrompt(prompt));
  const chatOnly = /^(?:(?:merhaba|selam|hey|hi|hello|gunaydin|nasilsin|tesekkurler|sag ol|iyi aksamlar)(?: charles)?(?: nasilsin)?|(?:sadece |yalnizca )?(?:biraz )?(?:sohbet edelim|konusalim|just chat))$/.test(q);
  const permitted = records.filter(r => {
    if (!caps.supportsSearchRouter || r.enabled === false || ['paused','disabled','offline','error'].includes(r.status)) return false;
    if (chatOnly && !protectedTool(r)) return false;
    const req = { projectKey, chatId, serverId: r.serverId, toolName: r.originalName || r.name };
    return !pm?.isToolDenied?.(req) && pm?.getLevel?.(req) !== 'deny' && !excluded(q, r);
  });
  const version = JSON.stringify([options.projectDir, options.permissionsVersion ?? pm?.getVersion?.(),
    options.catalogVersion ?? catalog?.getVersion(), providerId, selectionMode]);
  // Cache IDs only. Execution closures and permission decisions always belong to the current turn.
  const key = cache && schemaHash({ q, recentTools, tools: permitted.map(r => [r.id,r.description,r.serverName,r.tags,r.schemaHash]) });
  let order = cache?.get(version, key);
  if (!order) {
    order = rank(permitted, q, recentTools).map(m => m.id);
    cache?.set(key, order);
  }
  const byId = new Map(permitted.map(r => [r.id, r]));
  const sorted = permitted.every(r => r.id) ? order.map(id => byId.get(id)) : rank(permitted, q, recentTools).map(m => m.r);
  const fixed = sorted.filter(protectedTool);
  const rest = sorted.filter(r => !protectedTool(r));
  const cost = r => r.estimatedTokens || estimateSchemaTokens(r);
  function pack(reserve) {
    const direct = [...fixed], searchable = [];
    let schemaTokens = [...reserve, ...fixed].reduce((n,r) => n + cost(r), 0);
    for (const r of rest) {
      if (selectionMode === 'search' || direct.length + reserve.length >= caps.maxDirectTools ||
          schemaTokens + cost(r) > caps.maxSchemaTokens) searchable.push(r);
      else {
        direct.push(r);
        schemaTokens += cost(r);
      }
    }
    return { direct, searchable, schemaTokens };
  }
  let result = pack([]);
  if (result.searchable.length) result = pack(options.metaTools || []);
  return { permitted, ...result, selectionMode, chatOnly,
    fallbackReason: selectionMode === 'direct' && result.searchable.length ? 'Sağlayıcının araç sayısı veya şema bütçesi aşıldı.' : '' };
}

class ToolSelector {
  constructor(options = {}) { this.options = options; this.cache = new SelectionCache(); }
  select(options) { return selectToolsForTurn({ cache: this.cache, ...this.options, ...options }); }
  selectToolsForTurn(options) { return this.select(options); }
}

module.exports = { ToolSelector, SelectionCache, userPrompt, selectToolsForTurn, searchCatalogTools };
