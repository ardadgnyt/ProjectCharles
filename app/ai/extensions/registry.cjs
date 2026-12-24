'use strict';
// v1.1.8: Built-in AI Extensions registry & persistent preferences store.
//
// All built-in AI extensions start DISABLED by default (zero token overhead, zero
// background work, zero downloads until the user explicitly opts in under
// Settings -> AI Eklentileri or toggles an available extension per chat).
const fs = require('node:fs');
const path = require('node:path');
const { readStore, writeStore } = require('../../core/store.cjs');

const CATEGORIES = [
  { id: 'tokens', title: 'Token ve kota tasarrufu' },
  { id: 'coding', title: 'Kod kalitesi' },
  { id: 'design', title: 'UI / UX tasarımı' },
];

/**
 * Full catalog of Charles built-in AI extensions.
 * - installKind: 'builtin' (ready immediately) | 'download' (requires optional on-demand download)
 * - optionalDownload: true when a builtin extension also supports an enhanced downloadable runtime
 * - scope: 'project' (activates automatically in Project mode or when folders are open, or if explicitly enabled for the chat)
 *          | 'all' (applies in both Chat and Project mode when enabled)
 */
const CATALOG = [
  {
    id: 'cli_anything', category: 'coding', name: 'CLI-Anything', shortName: 'CLI-Anything',
    description: 'Kurulu CLI-Anything araçlarını keşfeder ve yeni uygulamalar için CLI iskeleti hazırlar. Çalıştırma yalnızca Tam erişimli ana ajanda açıktır.',
    installKind: 'builtin', optionalDownload: false, downloadSizeMb: 0, scope: 'all',
    network: false, license: 'GPL-3.0', tools: ['cli_anything'], estTokens: 320, defaultConfig: {},
  },
  // ── 1. Token & quota saving ─────────────────────────────────────────────────────────────
  {
    id: 'repomap',
    category: 'tokens',
    name: 'Proje Kod Haritası (RepoMap)',
    shortName: 'Kod Haritası',
    description: 'Projedeki dosya, sınıf ve fonksiyon imzalarının sıkıştırılmış özetini çıkarır; kör dosya aramalarını azaltır.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'project',
    network: false,
    license: 'MIT',
    tools: ['get_repo_map'],
    estTokens: 120,
    defaultConfig: { maxChars: 4000, autoInject: true },
  },
  {
    id: 'graphify',
    category: 'tokens',
    name: 'Graphify Bilgi Grafiği',
    shortName: 'Graphify',
    description: 'Kod ve doküman bağımlılıklarını bilgi grafiğine çevirir; etki analizi ve yapısal sorgularla token tasarrufu sağlar.',
    installKind: 'download',
    optionalDownload: false,
    downloadSizeMb: 45,
    scope: 'project',
    network: false,
    license: 'Apache-2.0',
    tools: ['query_knowledge_graph', 'graph_impact_analysis', 'build_knowledge_graph'],
    estTokens: 320,
    defaultConfig: {},
  },
  {
    id: 'output_compactor',
    category: 'tokens',
    name: 'Komut ve Log Sıkıştırıcı',
    shortName: 'Log Sıkıştırıcı',
    description: 'Test, git ve derleme çıktılarındaki tekrarları ve gürültüyü %60–90 kırpar; uzun logların bağlamı şişirmesini önler.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'project',
    network: false,
    license: 'GPL-3.0 / Apache-2.0',
    tools: ['run_compact_command'],
    estTokens: 150,
    defaultConfig: { maxLines: 120, useExternalRtk: true },
  },
  {
    id: 'concise_mode',
    category: 'tokens',
    name: 'Ekonomik / Özlü Yanıt',
    shortName: 'Özlü Yanıt',
    description: 'Gereksiz giriş, tekrar ve dolgu cümlelerini kaldırarak çıktı token tüketimini belirgin şekilde düşürür.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'all',
    network: false,
    license: 'GPL-3.0',
    tools: [],
    estTokens: 45,
    defaultConfig: {},
  },

  // ── 2. Better coding ────────────────────────────────────────────────────────────────────
  {
    id: 'context7',
    category: 'coding',
    name: 'Context7 Canlı Dokümantasyon',
    shortName: 'Context7',
    description: 'Güncel kütüphane ve çerçeve API belgelerini canlı çekerek eski sürümden kaynaklı kod hatalarını azaltır.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'all',
    network: true,
    license: 'MIT',
    tools: ['resolve_library_docs', 'query_library_docs'],
    estTokens: 240,
    defaultConfig: {},
  },
  {
    id: 'lsp_symbols',
    category: 'coding',
    name: 'Sembolik Kod Gezintisi (LSP)',
    shortName: 'Sembol Gezintisi',
    description: 'Tüm dosyayı okumadan yalnızca ilgili fonksiyon ve sınıf gövdelerini, tanımları ve referansları getirir.',
    installKind: 'builtin',
    optionalDownload: true,
    downloadSizeMb: 9,
    scope: 'project',
    network: false,
    license: 'GPL-3.0 / MIT',
    tools: ['find_symbol', 'find_references', 'read_symbol'],
    estTokens: 340,
    defaultConfig: {},
  },
  {
    id: 'ast_grep',
    category: 'coding',
    name: 'ast-grep Yapısal Kod Arama',
    shortName: 'ast-grep',
    description: 'Metin/regex yerine gerçek sözdizimi ağacı (AST) desenleriyle güvenli kod arama ve tarama yapar.',
    installKind: 'download',
    optionalDownload: false,
    downloadSizeMb: 12,
    scope: 'project',
    network: false,
    license: 'MIT',
    tools: ['ast_search'],
    estTokens: 170,
    defaultConfig: {},
  },
  {
    id: 'workflow_disciplines',
    category: 'coding',
    name: 'Kodlama Disiplinleri (Planla / TDD)',
    shortName: 'Kodlama Disiplini',
    description: 'Koda dalmadan önce sınır durumlarını netleştiren planlama (Grill-Me) ve test güdümlü küçük adımlar (TDD) ekler.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'all',
    network: false,
    license: 'MIT',
    tools: [],
    estTokens: 110,
    defaultConfig: { grillMe: true, tdd: false },
  },
  {
    id: 'verify_gate',
    category: 'coding',
    name: 'Otomatik Kod Doğrulama (Lint / Test)',
    shortName: 'Kod Doğrulama',
    description: 'Projedeki lint, tip kontrolü ve test komutlarını otomatik algılayıp sıkıştırılmış hata raporu üretir.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'project',
    network: false,
    license: 'GPL-3.0',
    tools: ['verify_project'],
    estTokens: 140,
    defaultConfig: { customCommand: '' },
  },
  {
    id: 'project_memory',
    category: 'coding',
    name: 'Proje Karar ve Görev Defteri',
    shortName: 'Proje Defteri',
    description: 'Mimari kararları, çözülen hataları ve açık görevleri proje bazında saklayarak uzun çalışmalarda unutmayı önler.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'project',
    network: false,
    license: 'GPL-3.0',
    tools: ['project_notes_read', 'project_notes_write'],
    estTokens: 210,
    defaultConfig: {},
  },

  // ── 3. Better UI / UX design ────────────────────────────────────────────────────────────
  {
    id: 'ui_preview',
    category: 'design',
    name: 'Görsel Arayüz Denetçisi',
    shortName: 'Görsel Denetçi',
    description: 'Yerel HTML veya localhost arayüzünü gizli pencerede render ederek ekran görüntüsü, DOM özeti, konsol ve taşma hatalarını bildirir.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'project',
    network: false,
    license: 'GPL-3.0',
    tools: ['inspect_ui'],
    estTokens: 210,
    defaultConfig: {},
  },
  {
    id: 'design_system',
    category: 'design',
    name: 'Tasarım Sistemi ve Anti-Slop (DESIGN.md)',
    shortName: 'Tasarım Sistemi',
    description: 'Sıradan yapay zekâ şablonlarını engelleyen tipografi/boşluk/kontrast kurallarını ve kalıcı DESIGN.md sözleşmesini uygular.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'project',
    network: false,
    license: 'GPL-3.0',
    tools: ['read_design_doc', 'write_design_doc'],
    estTokens: 220,
    defaultConfig: {},
  },
  {
    id: 'ui_components',
    category: 'design',
    name: 'UI Bileşen Kataloğu (shadcn/ui)',
    shortName: 'UI Bileşenleri',
    description: 'Resmî shadcn/ui kayıt defterinden gerçek bileşen kodlarını ve prop şemalarını çekerek kırık UI üretimini önler.',
    installKind: 'builtin',
    optionalDownload: false,
    downloadSizeMb: 0,
    scope: 'project',
    network: true,
    license: 'MIT',
    tools: ['search_ui_components', 'get_ui_component'],
    estTokens: 230,
    defaultConfig: {},
  },
];

const BY_ID = new Map(CATALOG.map((item) => [item.id, item]));
const LAZY_ROUTER_THRESHOLD = 4;
const LAZY_ROUTER_TOKENS = 190;

const PRESETS = {
  off: [],
  economic_coding: ['repomap', 'output_compactor', 'concise_mode', 'context7', 'lsp_symbols', 'verify_gate', 'graphify', 'ast_grep'],
  ui_design: ['repomap', 'ui_preview', 'design_system', 'ui_components', 'context7'],
};

function sanitizeConfig(def, raw) {
  const base = { ...(def.defaultConfig || {}) };
  if (!raw || typeof raw !== 'object') return base;
  if (def.id === 'repomap') {
    if (Number.isFinite(Number(raw.maxChars))) base.maxChars = Math.max(1000, Math.min(12000, Math.round(Number(raw.maxChars))));
    if (typeof raw.autoInject === 'boolean') base.autoInject = raw.autoInject;
  } else if (def.id === 'output_compactor') {
    if (Number.isFinite(Number(raw.maxLines))) base.maxLines = Math.max(30, Math.min(400, Math.round(Number(raw.maxLines))));
    if (typeof raw.useExternalRtk === 'boolean') base.useExternalRtk = raw.useExternalRtk;
  } else if (def.id === 'workflow_disciplines') {
    if (typeof raw.grillMe === 'boolean') base.grillMe = raw.grillMe;
    if (typeof raw.tdd === 'boolean') base.tdd = raw.tdd;
  } else if (def.id === 'verify_gate') {
    if (typeof raw.customCommand === 'string') base.customCommand = raw.customCommand.trim().slice(0, 300);
  }
  return base;
}

class AiExtensionsRegistry {
  constructor(dataDir, { installer = null } = {}) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'ai-extensions.json');
    this.installer = installer;
    fs.mkdirSync(dataDir, { recursive: true });
    const loaded = readStore(this.file, (v) => v && typeof v === 'object' && typeof v.items === 'object');
    this.data = this.normalize(loaded.value || {});
  }

  normalize(raw) {
    const items = {};
    const srcItems = raw && typeof raw.items === 'object' && raw.items ? raw.items : {};
    for (const def of CATALOG) {
      const saved = srcItems[def.id] && typeof srcItems[def.id] === 'object' ? srcItems[def.id] : {};
      items[def.id] = {
        enabled: saved.enabled === true,
        config: sanitizeConfig(def, saved.config),
      };
    }
    return { version: 1, items };
  }

  save() {
    writeStore(this.file, this.data);
  }

  getDef(id) {
    return BY_ID.get(String(id || '')) || null;
  }

  installStatus(id) {
    const def = this.getDef(id);
    if (!def) return { installed: false, version: '', bytes: 0, path: '' };
    if (def.installKind === 'builtin' && !def.optionalDownload) {
      return { installed: true, version: 'builtin', bytes: 0, path: '' };
    }
    if (this.installer && typeof this.installer.status === 'function') {
      return this.installer.status(id);
    }
    return { installed: false, version: '', bytes: 0, path: '' };
  }

  isUsable(id) {
    const def = this.getDef(id);
    if (!def) return false;
    if (def.installKind === 'builtin') return true;
    return Boolean(this.installStatus(id).installed);
  }

  /**
   * Resolves which extension IDs are active for one turn.
   * - roomOverrides: optional `{ [extId]: boolean }` from the per-chat `@` extension picker
   * - mode: 'chat' | 'project'
   * - hasFolders: true if project folder or explicitly named folders are open
   * - untrusted: always returns [] when true
   */
  resolveActive({ roomOverrides = null, mode = 'chat', hasFolders = false, untrusted = false, projectDir = null, folders = [] } = {}) {
    if (untrusted) return [];
    const overrides = roomOverrides && typeof roomOverrides === 'object' ? roomOverrides : null;
    const hasWorkspace = mode === 'project' || Boolean(hasFolders);
    const graphRoots = [projectDir, ...(Array.isArray(folders) ? folders : [])].filter((d) => typeof d === 'string' && d);
    const active = [];
    for (const def of CATALOG) {
      const hasOverride = overrides && Object.prototype.hasOwnProperty.call(overrides, def.id) && typeof overrides[def.id] === 'boolean';
      const wanted = hasOverride ? overrides[def.id] : Boolean(this.data.items[def.id]?.enabled);
      if (!wanted) continue;
      // Downloadable extensions require installation, except Graphify which can still query an existing local graphify-out/graph.json
      if (!this.isUsable(def.id)) {
        const hasLocalGraph =
          def.id === 'graphify' &&
          graphRoots.some((dir) => fs.existsSync(path.join(dir, 'graphify-out', 'graph.json')));
        if (!hasLocalGraph) continue;
      }
      // Project-scoped tools stay dormant in plain Chat mode unless the user explicitly toggled them ON for this chat
      if (def.scope === 'project' && !hasWorkspace && !(hasOverride && overrides[def.id] === true)) continue;
      active.push(def.id);
    }
    return active;
  }

  estimateTokens(enabledIds) {
    const list = Array.isArray(enabledIds) ? enabledIds : this.enabledIds();
    let promptTokens = 0;
    let directToolTokens = 0;
    let toolCount = 0;
    for (const id of list) {
      const def = this.getDef(id);
      if (!def) continue;
      if (def.tools.length) {
        toolCount += def.tools.length;
        directToolTokens += def.estTokens;
      } else {
        promptTokens += def.estTokens;
      }
    }
    const lazyRouter = toolCount > LAZY_ROUTER_THRESHOLD;
    const totalTokens = promptTokens + (lazyRouter ? LAZY_ROUTER_TOKENS : directToolTokens);
    return {
      enabledCount: list.length,
      toolCount,
      lazyRouter,
      estimatedTokens: totalTokens,
      directTokens: promptTokens + directToolTokens,
      savedByLazyRouter: lazyRouter ? Math.max(0, directToolTokens - LAZY_ROUTER_TOKENS) : 0,
    };
  }

  enabledIds() {
    return CATALOG.filter((d) => this.data.items[d.id]?.enabled && this.isUsable(d.id)).map((d) => d.id);
  }

  /** Full snapshot for Settings -> AI Eklentileri and the per-chat picker. */
  snapshot(roomOverrides = null) {
    const overrides = roomOverrides && typeof roomOverrides === 'object' ? roomOverrides : null;
    const items = CATALOG.map((def) => {
      const state = this.data.items[def.id] || { enabled: false, config: { ...def.defaultConfig } };
      const inst = this.installStatus(def.id);
      const usable = def.installKind === 'builtin' || Boolean(inst.installed);
      const hasOverride = overrides && Object.prototype.hasOwnProperty.call(overrides, def.id) && typeof overrides[def.id] === 'boolean';
      return {
        id: def.id,
        category: def.category,
        name: def.name,
        shortName: def.shortName,
        description: def.description,
        installKind: def.installKind,
        optionalDownload: Boolean(def.optionalDownload),
        downloadSizeMb: def.downloadSizeMb,
        scope: def.scope,
        network: def.network,
        license: def.license,
        tools: [...def.tools],
        estTokens: def.estTokens,
        enabled: Boolean(state.enabled),
        chatEnabled: hasOverride ? overrides[def.id] : Boolean(state.enabled),
        hasChatOverride: Boolean(hasOverride),
        config: { ...state.config },
        installed: Boolean(inst.installed),
        installedVersion: inst.version || '',
        installedBytes: Number(inst.bytes) || 0,
        usable,
      };
    });
    const activeIds = items.filter((i) => i.enabled && i.usable).map((i) => i.id);
    const summary = this.estimateTokens(activeIds);
    return {
      categories: CATEGORIES,
      items,
      summary,
    };
  }

  setEnabled(id, enabled) {
    const def = this.getDef(id);
    if (!def) throw Error('Bilinmeyen AI eklentisi.');
    const on = Boolean(enabled);
    if (on && def.installKind === 'download' && !this.isUsable(id)) {
      throw Error(`${def.name} henüz indirilmedi. Önce İndir düğmesiyle kur.`);
    }
    this.data.items[id].enabled = on;
    this.save();
    return this.snapshot();
  }

  setConfig(id, patch) {
    const def = this.getDef(id);
    if (!def) throw Error('Bilinmeyen AI eklentisi.');
    const merged = { ...(this.data.items[id]?.config || {}), ...(patch && typeof patch === 'object' ? patch : {}) };
    this.data.items[id].config = sanitizeConfig(def, merged);
    this.save();
    return this.snapshot();
  }

  applyPreset(presetId) {
    const target = PRESETS[String(presetId || '')];
    if (!target) throw Error('Geçersiz profil.');
    const want = new Set(target);
    for (const def of CATALOG) {
      if (!want.has(def.id)) {
        this.data.items[def.id].enabled = false;
      } else if (this.isUsable(def.id)) {
        this.data.items[def.id].enabled = true;
      }
    }
    this.save();
    return this.snapshot();
  }

  getConfig(id) {
    const def = this.getDef(id);
    if (!def) return {};
    return { ...(this.data.items[id]?.config || def.defaultConfig || {}) };
  }
}

module.exports = {
  AiExtensionsRegistry,
  CATEGORIES,
  CATALOG,
  PRESETS,
  LAZY_ROUTER_THRESHOLD,
  LAZY_ROUTER_TOKENS,
  sanitizeConfig,
};
