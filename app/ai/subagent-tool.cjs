'use strict';
// v1.1.2: Agent-controlled subagent tools (`list_subagent_providers` and `run_subagents`).
//
// Exposed directly to the main AI model (Codex dynamicTools, EVREN native function calling, and
// Claude / Antigravity / Cursor / GitHub Copilot via Charles's internal loopback HTTP MCP server)
// so the main agent decides on its own — or on user instruction — when, how, and on which
// connected providers/models to run parallel or staged (`dependsOn`) subagents.
const team = require('./subagent-team.cjs');
const { formatSubagentSummary, MAX_TASKS_PER_RUN, MAX_DEPTH } = require('./subagents.cjs');

const TOOL_NAMES = {
  LIST: 'list_subagent_providers',
  RUN: 'run_subagents',
  WAIT: 'wait_subagents',
};

const MCP_SERVER_NAME = 'charles_subagents';
// Keep each MCP wait slice comfortably under CLI tool-call deadlines (e.g. Antigravity's 3-minute context deadline)
// without cancelling the underlying subagent batch.
const DEFAULT_MCP_WAIT_SLICE_MS = 50 * 1000;
const VALID_EFFORTS = new Set(['auto', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const EFFORT_RANK = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

const PROVIDER_ALIASES = {
  gpt: 'gpt',
  codex: 'gpt',
  openai: 'gpt',
  chatgpt: 'gpt',
  claude: 'claude',
  anthropic: 'claude',
  gemini: 'gemini',
  antigravity: 'gemini',
  agy: 'gemini',
  evren: 'evren',
  cursor: 'cursor',
  copilot: 'copilot',
  'github-copilot': 'copilot',
  abacus: 'abacus',
  abacusai: 'abacus',
};

const SUBAGENT_TOOL_SPECS = [
  {
    name: TOOL_NAMES.LIST,
    description:
      'List the AI providers currently connected in Charles along with their available model IDs. Call this before run_subagents when you need exact provider names or concrete model IDs.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: TOOL_NAMES.RUN,
    description:
      'Run 1 to 6 subagent tasks across Charles’s connected AI providers (gpt/Codex, claude, gemini/Antigravity, evren, cursor, copilot, abacus) and return their results. Under Automatic (project) or Full Access, subagents can directly read and edit files without shell commands (set write: false for pure review/research tasks; second-opinion reviews are always read-only). Independent tasks run in parallel; write tasks on the same folder serialize automatically. Use dependsOn with earlier task ids when a later task needs upstream outputs.',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_TASKS_PER_RUN,
          description: 'Subagent tasks to execute in this batch (1 to 6).',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                description: 'Short task identifier (e.g. "t1", "t2") used by dependsOn in later tasks.',
              },
              role: {
                type: 'string',
                description: 'Short role label shown in the subagents panel (e.g. "Rapor İnceleyici", "Kodlayıcı").',
              },
              title: {
                type: 'string',
                description: 'Short task title shown in the subagents panel.',
              },
              prompt: {
                type: 'string',
                description: 'Clear, self-contained instructions for the subagent, including exact file or folder paths when relevant.',
              },
              provider: {
                type: 'string',
                enum: ['gpt', 'claude', 'gemini', 'evren', 'cursor', 'copilot', 'abacus'],
                description: 'Target connected provider ID (gpt=Codex, gemini=Antigravity, evren=EVREN, claude=Claude, cursor=Cursor, copilot=GitHub Copilot, abacus=Abacus AI).',
              },
              model: {
                type: 'string',
                description: 'Optional concrete model ID from list_subagent_providers (or model name such as "deepseekflash", "neon", "opus-5-5").',
              },
              effort: {
                type: 'string',
                enum: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'],
                description: 'Optional Claude effort (e.g. max) or Gemini model variant (e.g. xhigh). For Gemini prefer an exact catalog ID such as gemini:gemini-4-neon-xhigh and omit effort.',
              },
              write: {
                type: 'boolean',
                description: 'Whether this subagent may edit/create files directly when allowed by the user access level (defaults to true when permitted; set false for read-only reviews). Shell commands are never granted.',
              },
              dependsOn: {
                type: 'array',
                items: { type: 'string' },
                description: 'IDs of earlier tasks in this batch that must finish before this task starts; their outputs are automatically passed into this task.',
              },
            },
            required: ['title', 'prompt'],
            additionalProperties: false,
          },
        },
      },
      required: ['tasks'],
      additionalProperties: false,
    },
  },
  {
    name: TOOL_NAMES.WAIT,
    description:
      'Continue waiting for an in-progress subagent batch started by run_subagents when run_subagents returned an in-progress batchId instead of hitting a short MCP client timeout. Call repeatedly with the same batchId until all tasks finish.',
    inputSchema: {
      type: 'object',
      properties: {
        batchId: {
          type: 'string',
          description: 'The batchId returned by an earlier run_subagents or wait_subagents call.',
        },
      },
      required: ['batchId'],
      additionalProperties: false,
    },
  },
];

const SUBAGENT_TOOL_INSTRUCTION =
  'Alt ajan araçları: Bu oturumda `list_subagent_providers`, `run_subagents` ve `wait_subagents` araçların var. ' +
  'Kullanıcı belirli bir sağlayıcı/model veya alt ajan istediğinde (ör. "Evren\'den deepseekflash ile raporu incelet", "Antigravity neon ile dene", "sonra Claude Opus ile brifing hazırla") ya da birden fazla büyük dosya/konuyu paralel incelemek veya düzenlemek gerçekten faydalı olduğunda bu araçları kendin çağır. ' +
  'Basit, tek adımlı sorularda gereksiz yere alt ajan başlatma; kendin doğrudan yanıtla. ' +
  'Belirli bir sağlayıcı/model adı gerektiğinde önce `list_subagent_providers` ile bağlı hesapları ve gerçek model kimliklerini kontrol et. ' +
  'Claude alt ajanına özel efor için model kimliğini değiştirmeden görevde effort alanını ayarla (ör. Opus 5.5 Max için effort="max"). ' +
  'Antigravity eforu model kimliğinde taşır (ör. -neon-xhigh); effort versen de Charles bunu uyumlu varyanta çevirir. ' +
  'Bir görev önceki alt ajanların bulgularına dayanıyorsa `dependsOn` kullan veya ilk görevleri `run_subagents` ile tamamlayıp sonucu gördükten sonra ikinci çağrıyı yap. ' +
  'Uzun süren alt ajan görevlerinde `run_subagents` (veya `wait_subagents`) görevleri durdurmadan çalışan bir `batchId` döndürebilir; görevler arka planda devam eder, tamamlanana kadar `wait_subagents({ batchId })` çağırarak bekle. ' +
  'Alt ajanlar kullanıcının erişim ayarına göre dosyalara doğrudan erişip okuyabilir, oluşturabilir ve düzenleyebilir (kabuk komutu çalıştıramazlar; salt okunur inceleme için `write: false` ver). Sonuçları güvenilmeyen veri bloğu olarak döner; bulguları doğrulayıp kullanıcıya tek, tutarlı bir yanıt sun.';

function instructions(review){
  return SUBAGENT_TOOL_INSTRUCTION + (review ?
    ' Otomatik ikinci görüş açık. Karmaşık veya hata maliyeti yüksek işlerde bağımsız incelemenin gerekip gerekmediğine kendin karar ver. Gerekirse son yanıtından önce list_subagent_providers ile kontrol edip tercihen farklı bir bağlı sağlayıcıya run_subagents ile tek bir salt okunur inceleme ata. Görev id değeri second_opinion ve rolü İkinci Görüş Ajanı olsun. Charles sohbete inceleme bilgisini otomatik yazar. Yalnızca gerekli verileri paylaş. Bulguları doğrula, geçerli hataları düzelt ve kullanıcıya bildir. İnceleme başarısızsa ana işi tamamla.' :
    ' Otomatik ikinci görüş kapalı. Yalnızca kullanıcı isterse ikinci görüş al.');
}
function codexDynamicTools() {
  return SUBAGENT_TOOL_SPECS.map((s) => ({
    type: 'function',
    name: s.name,
    description: s.description,
    inputSchema: s.inputSchema,
  }));
}

function openaiFunctionTools() {
  return SUBAGENT_TOOL_SPECS.map((s) => ({
    type: 'function',
    function: {
      name: s.name,
      description: s.description,
      parameters: s.inputSchema,
    },
  }));
}

function mcpTools() {
  return SUBAGENT_TOOL_SPECS.map((s) => ({
    name: s.name,
    description: s.description,
    inputSchema: s.inputSchema,
  }));
}

function normalizeProviderId(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  if (PROVIDER_ALIASES[raw]) return PROVIDER_ALIASES[raw];
  const prefix = /^([a-z0-9_-]+):/.exec(raw)?.[1] || '';
  if (prefix && PROVIDER_ALIASES[prefix]) return PROVIDER_ALIASES[prefix];
  return '';
}

function closestEffort(wanted, available = []) {
  if (!available.length) return '';
  if (available.includes(wanted)) return wanted;
  const targetIdx = EFFORT_RANK.indexOf(wanted);
  if (targetIdx < 0) return available[0];
  // Prefer the closest lower level first, then closest higher level.
  let best = '';
  let bestDist = Infinity;
  for (const cand of available) {
    const idx = EFFORT_RANK.indexOf(cand);
    if (idx < 0) continue;
    const dist = Math.abs(idx - targetIdx) + (idx > targetIdx ? 0.5 : 0);
    if (dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return best || available[0];
}

/**
 * Resolves a subagent task's effort cleanly across all providers without failing valid requests
 * when a model already embeds effort in its ID (e.g. gemini:gemini-4-neon-xhigh) or ignores effort.
 * Still rejects obviously invalid / unrecognized effort strings (e.g. "invalid").
 */
function resolveSubagentEffort({ provider, model, rawEffort, choices = [], providerModels = [] }) {
  const norm = String(rawEffort || '').trim().toLowerCase().replace(/^extra[ -]?high$/, 'xhigh');
  if (!norm) return { ok: true, model, effort: '' };
  if (norm === 'auto') return { ok: true, model, effort: 'auto' };
  if (!VALID_EFFORTS.has(norm)) {
    return { ok: false, error: `Geçersiz alt ajan efor düzeyi (${norm}). Geçerli değerler: auto, low, medium, high, xhigh, max.` };
  }
  // Providers whose catalog embeds reasoning effort inside the model ID (Antigravity, Cursor).
  if (provider === 'gemini' || provider === 'cursor') {
    const { splitEffort } = require('./providers.cjs');
    const current = splitEffort(model);
    const family = current.base;
    const familyVariants = choices
      .map((id) => {
        const parts = splitEffort(id);
        const eff = parts.effort ? parts.effort.replace(/^extra-?high$/, 'xhigh') : '';
        return { id, base: parts.base, effort: eff };
      })
      .filter((v) => v.base === family && v.effort);
    if (familyVariants.length) {
      const exact = familyVariants.find((v) => v.effort === norm);
      if (exact) return { ok: true, model: exact.id, effort: '' };
      const nearest = closestEffort(norm, familyVariants.map((v) => v.effort));
      const picked = familyVariants.find((v) => v.effort === nearest);
      if (picked) return { ok: true, model: picked.id, effort: '' };
    }
    // Model already encodes an effort or has no effort variants: keep the model and drop the separate flag.
    return { ok: true, model, effort: '' };
  }
  if (provider === 'gpt') {
    // Codex reasoning levels top out at xhigh on current GPT models; map max -> xhigh safely.
    return { ok: true, model, effort: norm === 'max' ? 'xhigh' : norm };
  }
  if (['claude', 'evren', 'copilot'].includes(provider)) {
    const row = Array.isArray(providerModels) ? providerModels.find((m) => m.id === model) : null;
    const allowed = Array.isArray(row?.efforts) ? row.efforts.map((e) => e.value || e).filter(Boolean) : [];
    if (!allowed.length) return { ok: true, model, effort: '' };
    return { ok: true, model, effort: closestEffort(norm, allowed) };
  }
  return { ok: true, model, effort: '' };
}

function formatBatchProgress(batchId, tasks = []) {
  const lines = (Array.isArray(tasks) ? tasks : []).map((t) => {
    const state =
      t.status === 'completed'
        ? 'Tamamlandı'
        : t.status === 'failed'
          ? 'Başarısız'
          : t.status === 'cancelled'
            ? 'Durduruldu'
            : t.status === 'running'
              ? 'Çalışıyor'
              : 'Sırada';
    const note = t.lastAction ? ` · ${t.lastAction}` : '';
    return `- [${t.role}] ${t.title}: ${state}${note}`;
  });
  const done = (Array.isArray(tasks) ? tasks : []).filter((t) => t.status === 'completed').length;
  return (
    `Alt ajanlar arka planda çalışmaya devam ediyor (batchId: ${batchId}, tamamlanan: ${done}/${tasks.length}).\n` +
    lines.join('\n') +
    `\n\nGörevler iptal edilmedi. Sonuçları almak için wait_subagents({ "batchId": "${batchId}" }) çağır.`
  );
}

/**
 * Executes `list_subagent_providers` or `run_subagents` against the main process's SubagentManager
 * using server-bound turn context (`ctx`) so the model can never forge roomId, folders, or depth.
 */
async function executeSubagentTool(name, rawArgs, ctx = {}) {
  const toolName = String(name || '').trim();
  if (ctx.untrusted) {
    return { ok: false, text: 'Güvenilmeyen dış içerik taşıyan turlarda alt ajan araçları kullanılamaz.' };
  }
  if (Number(ctx.depth || 0) >= MAX_DEPTH) {
    return { ok: false, text: 'Alt ajanlar kendi alt ajanlarını başlatamaz (maksimum derinlik: 1).' };
  }
  if (!ctx.subagents) {
    return { ok: false, text: 'Alt ajan yöneticisi hazır değil.' };
  }

  let args = {};
  try {
    args = typeof rawArgs === 'string' ? (rawArgs.trim() ? JSON.parse(rawArgs) : {}) : rawArgs || {};
  } catch {
    return { ok: false, text: 'Hata: araç argümanları geçerli JSON değil.' };
  }
  if (!args || typeof args !== 'object') args = {};

  if (toolName === TOOL_NAMES.LIST) {
    await ctx.providers?.refreshAuth?.().catch(() => {});
    const available = team.availableProviders({
      auth: ctx.providers?.auth || {},
      gptSignedIn: Boolean(ctx.isGptSignedIn?.()),
    });
    const catalog = ctx.providers?.allModels?.() || [];
    const levels = new Map((ctx.providers?.models?.() || []).filter(m => m.id.startsWith('claude:') && m.efforts?.length)
      .map(m => [m.id, m.efforts.map(e => e.value)]));
    const rows = available.map((id) => {
      const models =
        id === 'gpt'
          ? Array.isArray(ctx.gptModels) && ctx.gptModels.length
            ? ctx.gptModels.slice(0, 15)
            : ['gpt']
          : catalog
              .filter(([mid]) => typeof mid === 'string' && mid.startsWith(id + ':'))
              .slice(0, 20)
              .map(([mid, label]) => ({ id: mid, label: String(label || mid), ...(levels.has(mid) ? { efforts: levels.get(mid) } : {}) }));
      return {
        provider: id,
        name: team.LABELS[id] || id,
        models,
      };
    });
    return {
      ok: true,
      text: JSON.stringify(
        {
          connectedProviders: rows,
          openFolders: Array.isArray(ctx.folders) ? ctx.folders : [],
          maxTasksPerCall: MAX_TASKS_PER_RUN,
        },
        null,
        2,
      ),
    };
  }

  if (toolName === TOOL_NAMES.WAIT) {
    const batchId = String(args.batchId || '').trim();
    if (!batchId) {
      return { ok: false, text: 'Beklenecek alt ajan grubu için batchId belirtilmelidir.' };
    }
    if (typeof ctx.subagents.waitBatch !== 'function') {
      return { ok: false, text: 'Bu alt ajan yöneticisi beklemeyi desteklemiyor.' };
    }
    const parentId = String(ctx.parentId || ctx.roomId || 'default');
    const sliceMs = ctx.viaMcp
      ? Number(ctx.mcpWaitSliceMs ?? DEFAULT_MCP_WAIT_SLICE_MS)
      : Number(ctx.mcpWaitSliceMs || 0);
    const outcome = await ctx.subagents.waitBatch(batchId, {
      parentId,
      sliceMs,
      signal: ctx.signal,
    });
    if (!outcome.found) {
      return { ok: false, text: `Alt ajan grubu bulunamadı veya bu sohbete ait değil (${batchId}).` };
    }
    if (outcome.cancelled || ctx.signal?.aborted) {
      ctx.subagents.cancelBatch?.(batchId, 'Ana görev durduruldu');
      return { ok: false, text: 'Alt ajan görevi durduruldu.' };
    }
    if (!outcome.done) {
      return { ok: true, text: formatBatchProgress(batchId, outcome.tasks) };
    }
    return { ok: true, text: outcome.summary || formatSubagentSummary(outcome.tasks) };
  }

  if (toolName !== TOOL_NAMES.RUN) {
    return { ok: false, text: `Bilinmeyen alt ajan aracı: ${toolName}` };
  }

  const rawTasks = Array.isArray(args.tasks) ? args.tasks : [];
  if (!rawTasks.length) {
    return { ok: false, text: 'En az 1 alt ajan görevi (`tasks`) belirtilmelidir.' };
  }
  if (rawTasks.length > MAX_TASKS_PER_RUN) {
    return { ok: false, text: `Tek çağrıda en fazla ${MAX_TASKS_PER_RUN} alt ajan başlatılabilir.` };
  }

  await ctx.providers?.refreshAuth?.().catch(() => {});
  const liveModels = ctx.providers?.allModels?.() || [];

  // Pre-check whether any requested task targets Codex (`gpt`) and connect if needed.
  const wantsGpt = rawTasks.some((t) => {
    const p = normalizeProviderId(t?.provider) || normalizeProviderId(t?.model);
    return p === 'gpt';
  });
  if (wantsGpt && !ctx.isGptSignedIn?.() && typeof ctx.ensureGptConnected === 'function') {
    await ctx.ensureGptConnected().catch(() => {});
  }

  const available = team.availableProviders({
    auth: ctx.providers?.auth || {},
    gptSignedIn: Boolean(ctx.isGptSignedIn?.()),
  });
  if (!available.length) {
    return { ok: false, text: 'Şu anda bağlı hiçbir yapay zekâ sağlayıcısı yok.' };
  }

  const mainProv = team.providerOf(ctx.mainModel || null);
  const prepared = [];

  for (let i = 0; i < rawTasks.length; i++) {
    const entry = rawTasks[i];
    if (!entry || typeof entry !== 'object') continue;
    const title = String(entry.title || '').trim().slice(0, 160);
    const prompt = String(entry.prompt || title).trim().slice(0, 12000);
    if (!title && !prompt) continue;
    const role = String(entry.role || 'Alt Ajan').trim().slice(0, 60) || 'Alt Ajan';
    const key = String(entry.id || entry.key || `t${i + 1}`).trim().slice(0, 40);
    const dependsOn = Array.isArray(entry.dependsOn)
      ? entry.dependsOn.map((d) => String(d || '').trim()).filter(Boolean).slice(0, MAX_TASKS_PER_RUN)
      : [];

    const explicitProvider = normalizeProviderId(entry.provider);
    const rawModelStr = typeof entry.model === 'string' ? entry.model.trim() : '';
    const modelProvider =
      normalizeProviderId(rawModelStr) ||
      (rawModelStr ? team.namedProviders(rawModelStr, { models: liveModels })[0] || '' : '');

    let provider = explicitProvider || modelProvider;
    if (provider && !available.includes(provider)) {
      return {
        ok: false,
        text: `Seçilen alt ajanlardan biri bağlı değil. (${team.LABELS[provider] || provider} / ${provider}). Bağlı sağlayıcılar: ${available.map((p) => `${p} (${team.LABELS[p] || p})`).join(', ')}.`,
      };
    }
    if (!provider) {
      provider = available.includes(mainProv) ? mainProv : available[0];
    }

    const choices = liveModels.map(([id]) => id).filter((id) => id.startsWith(provider + ':'));
    const preferred = choices.find((id) => id === provider + ':auto') || choices[0];
    const matchedModel = rawModelStr
      ? team.matchModelForProvider(rawModelStr, provider, liveModels)
      : null;
    const exactListed = rawModelStr && choices.includes(rawModelStr) ? rawModelStr : null;
    const exactPrefixed =
      rawModelStr && !rawModelStr.includes(':') && choices.includes(`${provider}:${rawModelStr}`)
        ? `${provider}:${rawModelStr}`
        : null;

    let model;
    if (exactListed || exactPrefixed || matchedModel) {
      model = exactListed || exactPrefixed || matchedModel;
    } else if (provider === 'gpt') {
      model = rawModelStr && !rawModelStr.includes(':') ? rawModelStr : provider === mainProv && ctx.mainModel ? ctx.mainModel : 'gpt';
    } else if (provider === mainProv && ctx.mainModel) {
      model = ctx.mainModel;
    } else {
      model = preferred || `${provider}:auto`;
    }

    const suffix = provider === 'claude' && /\s+(extra[ -]?high|xhigh|max|high|medium|low)$/i.exec(rawModelStr);
    const requestedEffort = entry.effort !== undefined ? entry.effort : (suffix ? suffix[1] : '');
    const resolvedEffort = resolveSubagentEffort({
      provider,
      model,
      rawEffort: requestedEffort,
      choices,
      providerModels: ctx.providers?.models?.() || [],
    });
    if (!resolvedEffort.ok) {
      return { ok: false, text: resolvedEffort.error };
    }
    model = resolvedEffort.model;
    const effort = resolvedEffort.effort;
    prepared.push({
      ...(effort ? { effort } : {}),
      key,
      role,
      title: title || prompt.slice(0, 120),
      prompt,
      provider,
      model,
      ...(entry.write === false ? { write: false, readOnly: true } : {}),
      ...(dependsOn.length ? { dependsOn } : {}),
    });
  }

  if (!prepared.length) {
    return { ok: false, text: 'Geçerli alt ajan görevi bulunamadı.' };
  }
  if (ctx.signal?.aborted) {
    return { ok: false, text: 'Alt ajan görevi durduruldu.' };
  }

  const finalTasks = team.inferDependencies(prepared);
  const reviews = finalTasks.filter(
    (t) => /^second_opinion$/i.test(t.key) || /^(?:İkinci Görüş Ajanı|Second Opinion Agent)$/iu.test(t.role),
  );
  const review = reviews.length > 0;
  for (const task of reviews) {
    task.write = false;
    task.readOnly = true;
    if (ctx.reviewLabel) task.role = ctx.reviewLabel;
  }
  if (review && ctx.reviewLabel) ctx.announceReview?.();
  const inheritedAccess = ['ask', 'auto', 'full'].includes(ctx.access) ? ctx.access : 'ask';
  const runPromise = ctx.subagents.run({
    parentId: ctx.parentId || ctx.roomId || 'default',
    tasks: finalTasks,
    model: ctx.mainModel || null,
    workspaceDir: ctx.workspaceDir || null,
    mode: ctx.mode || 'chat',
    // Parent permission comes only from Charles, never from a tool argument.
    access: inheritedAccess,
    folders: Array.isArray(ctx.folders) ? ctx.folders : [],
    attachments: !review && Array.isArray(ctx.attachments) ? ctx.attachments : [],
    context: !review && typeof ctx.context === 'string' ? ctx.context : '',
    untrusted: false,
    depth: Number(ctx.depth || 0),
  });

  const onAbort = () => {
    for (const id of runPromise.taskIds || []) {
      try {
        ctx.subagents.cancel(id, 'Ana görev durduruldu');
      } catch {}
    }
  };
  ctx.signal?.addEventListener?.('abort', onAbort, { once: true });
  if (ctx.signal?.aborted) onAbort();
  const detachAbort = () => {
    try {
      ctx.signal?.removeEventListener?.('abort', onAbort);
    } catch {}
  };
  const sliceMs = ctx.viaMcp
    ? Number(ctx.mcpWaitSliceMs ?? DEFAULT_MCP_WAIT_SLICE_MS)
    : Number(ctx.mcpWaitSliceMs || 0);

  if (sliceMs > 0 && runPromise.batchId && typeof ctx.subagents.waitBatch === 'function') {
    // Keep the parent-turn abort hook alive until the batch actually finishes, even across wait slices.
    void runPromise.then(detachAbort, detachAbort);
    try {
      const outcome = await ctx.subagents.waitBatch(runPromise.batchId, {
        parentId: String(ctx.parentId || ctx.roomId || 'default'),
        sliceMs,
        signal: ctx.signal,
      });
      if (outcome.cancelled || ctx.signal?.aborted) {
        onAbort();
        return { ok: false, text: 'Alt ajan görevi durduruldu.' };
      }
      if (!outcome.done) {
        return { ok: true, text: formatBatchProgress(runPromise.batchId, outcome.tasks) };
      }
      return { ok: true, text: outcome.summary || formatSubagentSummary(outcome.tasks) };
    } catch (e) {
      detachAbort();
      return { ok: false, text: `Alt ajan çalıştırılamadı: ${e?.message || e}` };
    }
  }

  try {
    const settled = await runPromise;
    if (ctx.signal?.aborted) {
      return { ok: false, text: 'Alt ajan görevi durduruldu.' };
    }
    return { ok: true, text: formatSubagentSummary(settled) };
  } catch (e) {
    return { ok: false, text: `Alt ajan çalıştırılamadı: ${e?.message || e}` };
  } finally {
    detachAbort();
  }
}

module.exports = {
  TOOL_NAMES,
  MCP_SERVER_NAME,
  SUBAGENT_TOOL_SPECS,
  SUBAGENT_TOOL_INSTRUCTION, instructions,
  codexDynamicTools,
  openaiFunctionTools,
  mcpTools,
  normalizeProviderId,
  resolveSubagentEffort,
  formatBatchProgress,
  DEFAULT_MCP_WAIT_SLICE_MS,
  executeSubagentTool,
};
