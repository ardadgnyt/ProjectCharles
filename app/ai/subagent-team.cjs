'use strict';
// v1.1.0: which AI each subagent runs on. Charles' connections (OpenAI Codex, Claude, Antigravity, Cursor,
// GitHub Copilot, EVREN, Abacus AI) can work together as one team of subagents:
//  • the user names them ("Claude ve Codex alt ajanlarıyla çalış"): only those, in turns;
//  • the user names none: the planner picks, per task, the connection that suits it best among the ones
//    that are signed in, and anything it picks that is not usable falls back to the chat's own model.
// The planner's choice is only a suggestion: assignProviders() checks every task against what is
// signed in, so a subagent never runs on a connection the user has not set up.

const LABELS = {
  gpt: 'OpenAI Codex',
  claude: 'Claude',
  gemini: 'Antigravity (Gemini)',
  cursor: 'Cursor',
  copilot: 'GitHub Copilot',
  evren: 'EVREN',
  abacus: 'Abacus AI',
  local: 'Local',
};
// what the planner is told each one is good at (a hint, not a rule)
const STRENGTHS = {
  gpt: 'kod yazma ve düzenleme, hata ayıklama, adım adım uygulama',
  claude: 'dikkatli kod inceleme, uzun akıl yürütme, net ve düzenli yazı',
  gemini: 'araştırma, web’den bilgi toplama, büyük belgeleri özetleme',
  cursor: 'bir kod tabanında hızlı düzenleme',
  copilot: 'kod önerileri ve küçük kod görevleri',
  evren: 'genel sorular ve metin işleri',
  abacus: 'genel sorular ve metin işleri',
  local: 'yerel görsel inceleme ve metin işleri',
};
const TR_TAIL =
  "(?:['’]?(?:d[ae]n|t[ae]n|n[ıiuü]n|[ıiuü]n|y[ae]|y[ıiuü]|yl[ae]|l[ae]|d[ae]|t[ae]|[ae]|[ıiuü]))?(?=$|[^a-zçğıöşü0-9])";

const NAMES = [
  ['gpt', new RegExp(`\\b(?:codex|gpt(?:[-.]?\\d[\\w.-]*)?|openai|chatgpt)${TR_TAIL}`, 'iu')],
  ['claude', new RegExp(`\\bclaude${TR_TAIL}`, 'iu')],
  ['gemini', new RegExp(`\\b(?:gemini|antigravity)${TR_TAIL}`, 'iu')],
  ['cursor', new RegExp(`\\bcursor${TR_TAIL}`, 'iu')],
  ['copilot', new RegExp(`\\bcopilot${TR_TAIL}`, 'iu')],
  ['evren', new RegExp(`\\bevren${TR_TAIL}`, 'iu')],
  ['local', new RegExp(`\\bqwen${TR_TAIL}`, 'iu')],
  ['abacus', new RegExp(`\\babacus${TR_TAIL}`, 'iu')],
];

// Distinctive model families that belong to a single provider when used in an AI / delegation context.
const MODEL_FAMILY_ALIASES = [
  [
    'gemini',
    new RegExp(`\\b(?:neon|argon|hydrogen|carbon)${TR_TAIL}`, 'iu'),
    /\b(?:neon\s+(?:ışık|renk|tabela|lamba|sign|glow|border|effect|efekt|theme|tema)|argon\s+(?:gaz|gas|atom)|hydrogen\s+(?:bond|fuel|atom|gas)|carbon\s+(?:footprint|dioxide|monoxide|fiber|cycle|emission|tax|dating))\b/iu,
  ],
  [
    'claude',
    new RegExp(`\\b(?:opus|sonnet|haiku)${TR_TAIL}`, 'iu'),
    /\b(?:haiku\s+(?:şiir|poem|yaz)|opus\s+(?:no|numara|number)|sonnet\s+(?:poem|şiir))\b/iu,
  ],
];

const AI_CONTEXT_HINT =
  /(?:\balt\s*ajan|\bajan|\bmodel|\bgemini|\bantigravity|\bclaude|\bcodex|\bgpt|\bevren|\bcursor|\bcopilot|\babacus|\b(?:4|3\.?\d?)\s+(?:neon|argon|hydrogen|carbon|opus|sonnet|haiku)\b|(?:ile|yle|yla|la|le|'la|'le|'yla|'yle|'dan|'den|dan|den)\s+(?:\S+\s+){0,4}(?:dene|incele|analiz|kontrol|özetle|oku|bak|araştır|çöz|yap|yaz|test|çalıştır|hazırla|denetle)|(?:biri\s+\S+[\s\S]{0,40}diğeri\s+\S+)|\b(?:try|run|test|check|review|analyze|inspect|audit|delegate|assign|ask|use)\b[\s\S]{0,30}\b(?:with|via|using|on|to)\b)/iu;

const GENERIC_MODEL_PARTS = new Set([
  'auto',
  'otomatik',
  'default',
  'model',
  'chat',
  'pro',
  'flash',
  'mini',
  'fast',
  'nano',
  'small',
  'large',
  'low',
  'medium',
  'high',
  'xhigh',
  'extra',
  'max',
  'thinking',
  'preview',
  'latest',
  'exp',
  'beta',
  'alpha',
  'free',
  'lite',
]);

const EFFORT_WORDS = new Set(['low', 'medium', 'high', 'xhigh', 'extra', 'max', 'minimal', 'none']);

const providerOf = (model) => /^(gemini|claude|cursor|abacus|evren|copilot|local):/.exec(String(model || ''))?.[1] || 'gpt';

/** Normalizes catalog entries from either `string[]`, `[id, label, ...][]`, or already-normalized entries. */
function normalizeCatalog(models = []) {
  const out = [];
  const seen = new Set();
  for (const entry of Array.isArray(models) ? models : []) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.id === 'string' && Array.isArray(entry.parts)) {
      if (!seen.has(entry.id)) {
        seen.add(entry.id);
        out.push(entry);
      }
      continue;
    }
    const id = Array.isArray(entry) ? String(entry[0] || '').trim() : String(entry || '').trim();
    const label = Array.isArray(entry) ? String(entry[1] || '').trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const provider = providerOf(id);
    const rawId = id.includes(':') ? id.slice(id.indexOf(':') + 1) : id;
    const cleanLabel = label.replace(/^(?:Cursor|Antigravity|AntiGravity|Gemini|Claude|Abacus AI|EVREN|Evren|GitHub Copilot|OpenAI)\s*·\s*/i, '').trim();
    const compactId = rawId.toLowerCase().replace(/[^a-z0-9]/g, '');
    const compactLabel = cleanLabel.replace(/\([^)]*\)/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const parts = rawId
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    const labelParts = cleanLabel
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    out.push({ id, provider, rawId, label: cleanLabel, compactId, compactLabel, parts, labelParts });
  }
  return out;
}

/** Extracts lowercase alphanumeric tokens plus adjacent compact joins (e.g. "deepseek flash" -> "deepseekflash"). */
function extractQueryTokens(text) {
  const lower = String(text || '').toLocaleLowerCase('tr');
  const words = lower.match(/[a-z0-9]+/g) || [];
  const compacts = new Set(words);
  for (let i = 0; i < words.length - 1; i++) {
    compacts.add(words[i] + words[i + 1]);
    if (i < words.length - 2) compacts.add(words[i] + words[i + 1] + words[i + 2]);
  }
  return { lower, words, compacts };
}

/**
 * Matches a concrete listed model ID of `provider` mentioned in `text` (e.g. "deepseekflash" ->
 * "evren:deepseek-v3-flash", "neon" -> "gemini:gemini-4-neon-high"). Returns null if nothing matches.
 */
function matchModelForProvider(text, provider, models = []) {
  const src = String(text || '').trim();
  if (!src) return null;
  const catalog = normalizeCatalog(models).filter((m) => m.provider === provider && m.rawId.toLowerCase() !== 'auto');
  if (!catalog.length) return null;

  const { lower, words, compacts } = extractQueryTokens(src);
  const wordSet = new Set(words);
  const wantedEffort = [...EFFORT_WORDS].find((e) => wordSet.has(e)) || '';

  let best = null;
  let bestScore = 0;

  for (const cand of catalog) {
    let score = 0;
    const escapedId = cand.id.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedRaw = cand.rawId.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    if (new RegExp(`(?:^|[^a-z0-9_-])${escapedId}(?=$|[^a-z0-9_-])`, 'i').test(lower)) {
      score = Math.max(score, 1000 + cand.rawId.length);
    } else if (cand.rawId.length >= 3 && new RegExp(`(?:^|[^a-z0-9_-])${escapedRaw}(?=$|[^a-z0-9_-])`, 'i').test(lower)) {
      score = Math.max(score, 950 + cand.rawId.length);
    }

    if (cand.compactId.length >= 4 && compacts.has(cand.compactId)) {
      score = Math.max(score, 850 + cand.compactId.length);
    }
    if (cand.compactLabel.length >= 4 && compacts.has(cand.compactLabel)) {
      score = Math.max(score, 800 + cand.compactLabel.length);
    }

    const coreParts = cand.parts.filter((p) => p.length >= 2 && !EFFORT_WORDS.has(p) && !/^v?\d+$/.test(p));
    const distinctParts = coreParts.filter((p) => !GENERIC_MODEL_PARTS.has(p) && p.length >= 3);

    // Match fused user tokens like "deepseekflash" against "deepseek-v3-flash" or "deepseek-flash".
    if (coreParts.length >= 2) {
      for (const tok of compacts) {
        if (tok.length < 6) continue;
        const matchedDistinct = distinctParts.filter((p) => tok.includes(p));
        if (!matchedDistinct.length) continue;
        const matchedCore = coreParts.filter((p) => tok.includes(p));
        if (matchedCore.length >= 2) {
          const coverage = matchedCore.reduce((n, p) => n + p.length, 0);
          if (coverage >= tok.length * 0.75) {
            score = Math.max(score, 650 + matchedCore.length * 40 + coverage);
          }
        }
      }
    }

    // Match individual distinctive family keywords (e.g. "neon", "argon", "opus", "deepseek").
    if (distinctParts.length) {
      const hitDistinct = distinctParts.filter((p) => wordSet.has(p) || [...compacts].some((t) => t.startsWith(p) && t.length <= p.length + 4));
      if (hitDistinct.length) {
        const hitAll = [...new Set([...cand.parts, ...cand.labelParts])].filter((p) => p.length >= 2 && !EFFORT_WORDS.has(p) && wordSet.has(p));
        score = Math.max(score, 300 + hitDistinct.length * 100 + hitAll.length * 35);
      }
    }

    if (score > 0) {
      const candEffort = cand.parts.find((p) => EFFORT_WORDS.has(p)) || '';
      if (wantedEffort) {
        if (candEffort === wantedEffort) score += 80;
        else if (candEffort) score -= 20;
      } else {
        // Without an explicit effort level, prefer bare model or high over low.
        if (!candEffort) score += 30;
        else if (candEffort === 'high') score += 20;
        else if (candEffort === 'medium') score += 10;
      }
      if (score > bestScore) {
        bestScore = score;
        best = cand.id;
      }
    }
  }

  return best;
}

/** Ordinary noun collocations that should not be misread as AI provider names. */
const NON_PROVIDER = {
  cursor: /\b(?:css|mouse|text|caret|blink(?:ing)?|custom|pointer)\s+cursor\b|\bcursor\s+(?:position|style|blink|pointer|color|shape|icon|bug|hatas[ıi]|konumu)\b|\bcursor\s*[:=]/i,
  evren: /\b(?:oyun|paralel|frp|kendi|yeni|kurgu|hikaye|masaüstü|bilim\s*kurgu|bu|şu|tüm|bütün|fiziksel|gözlemlenebilir)\s+evren|\bevren(?:i|in|de|den)?\s+(?:kurma|notlar[ıi]|klasör|dosya|tasar[ıi]m|hikaye|harita|sistemi|bilgi|yaş[ıi]|genişle|tarih)/iu,
};

/** The connections the user named in the message (by provider name or concrete model), in the order written. */
function namedProviders(prompt, { models = [] } = {}) {
  const s = String(prompt || '');
  const found = new Map();
  const mark = (id, at) => {
    if (at < 0) return;
    if (!found.has(id) || at < found.get(id)) found.set(id, at);
  };

  for (const [id, re] of NAMES) {
    if (NON_PROVIDER[id] && NON_PROVIDER[id].test(s) && !(id === 'evren' && (/\bEVREN\b/.test(s) || /\bevren['’]/i.test(s)))) {
      continue;
    }
    const at = s.search(re);
    if (at >= 0) mark(id, at);
  }

  // Distinctive model family aliases (e.g. "neon ile dene" -> gemini, "opus ile incele" -> claude).
  const hasAiCue = AI_CONTEXT_HINT.test(s) || found.size > 0;
  if (hasAiCue) {
    for (const [id, re, nonRe] of MODEL_FAMILY_ALIASES) {
      if (nonRe && nonRe.test(s)) continue;
      const at = s.search(re);
      if (at >= 0) mark(id, at);
    }
  }

  // Dynamic match against listed concrete models (e.g. "deepseekflash ile incelet" -> evren).
  if (Array.isArray(models) && models.length && hasAiCue) {
    const catalog = normalizeCatalog(models);
    const { lower, compacts } = extractQueryTokens(s);
    for (const cand of catalog) {
      if (found.has(cand.provider) || cand.rawId.toLowerCase() === 'auto') continue;
      const coreParts = cand.parts.filter((p) => p.length >= 2 && !EFFORT_WORDS.has(p) && !/^v?\d+$/.test(p));
      const distinctParts = coreParts.filter((p) => !GENERIC_MODEL_PARTS.has(p) && p.length >= 4);
      if (!distinctParts.length) continue;
      let at = -1;
      if (cand.compactId.length >= 6 && compacts.has(cand.compactId)) {
        at = lower.indexOf(distinctParts[0]);
      } else if (coreParts.length >= 2) {
        for (const tok of compacts) {
          if (tok.length < 6) continue;
          const hitDistinct = distinctParts.filter((p) => tok.includes(p));
          const hitCore = coreParts.filter((p) => tok.includes(p));
          if (hitDistinct.length && hitCore.length >= 2 && hitCore.reduce((n, p) => n + p.length, 0) >= tok.length * 0.75) {
            at = lower.indexOf(tok);
            break;
          }
        }
      }
      if (at >= 0) mark(cand.provider, at);
    }
  }

  return [...found.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => id);
}

/** Product comparisons often mention the same names as delegation requests. */
function requestsTeam(prompt, { models = [] } = {}) {
  const text = String(prompt || '').toLocaleLowerCase('tr');
  if (/(?:olmadan|istemiyorum|çalışma(?:sın|yın)|kullanma(?!k)|yapma(?:sın|yın)|don['’]t|do not|never|without)/u.test(text)) return false;
  return text.split(/[.!?;\n]+(?=\s|$)/).some((sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed || /^(?:what|why|how|when|where|who|do|does|did|can|could|should|are|is)\b/i.test(trimmed)) return false;
    if (namedProviders(sentence, { models }).length < 2) return false;
    return /(?:birlikte|beraber|ekip olarak)\s+(?:çalış(?:sın(?:lar)?|ın)?|incele(?:sin(?:ler)?|yin)?|araştır(?:sın(?:lar)?|ın)?|çöz(?:sün(?:ler)?|ün)?|kullan)(?=$|[\s,])/u.test(sentence)
      || /\b(?:have|let|make|use|ask)\b.{1,100}\b(?:work together|as a team|together)\b/u.test(sentence);
  });
}

/**
 * True when the user explicitly delegates work to one or more named providers/models without
 * necessarily typing the literal words "alt ajan" (e.g. "neon ile dene", "claude ile kontrol et",
 * "biri neon diğeri evren olacaktı"). Strictly rejects questions, comparisons, and negations.
 */
function requestsDelegation(prompt, { mainModel = null, models = [] } = {}) {
  const raw = String(prompt || '').trim();
  if (raw.length < 8) return false;
  const text = raw.toLocaleLowerCase('tr');
  if (/\?\s*$/.test(raw)) return false;
  if (
    /(?:olmadan|istemiyorum|deneme(?=$|[\s,.!])|çalışma(?:sın|yın)|kullanma(?!k)|yapma(?:sın|yın)|gerek(?:mez|miyor|siz)|don['’]t|do not|never|without|avoid|skip)/u.test(
      text,
    )
  ) {
    return false;
  }
  if (
    /^(?:what|why|how|when|where|who|do|does|did|can|could|should|are|is|compare|vs\b)\b/i.test(text) ||
    /(?:nedir|ne\s+işe|nasıl\s+çalış|neden|niye|niçin|fark[ıi]\s+ne|hangisi\s+daha|karşılaştır|\bm[ıiuü](?=$|[\s,.!?]))/iu.test(
      text,
    )
  ) {
    return false;
  }

  const named = namedProviders(raw, { models });
  if (!named.length) return false;

  const trExec =
    /(?:(?:ile|yle|yla|la|le|'la|'le|'yla|'yle|'dan|'den|'tan|'ten|dan|den|tan|ten)\s+[\s\S]{0,60}?(?:dene(?:yelim|sene|yin)?|incele(?:t|sin|yin)?|analiz\s+et(?:tir)?|kontrol\s+et(?:tir)?|özetle(?:t|sin)?|oku(?:t|sun)?|bak(?:tır|sın)?|araştır(?:t|sın)?|çöz(?:dür|sün)?|yap(?:tır|sın)?|yaz(?:dır|sın)?|test\s+et(?:tir)?|çalıştır|hazırla(?:t|sın)?|denetle(?:t|sin)?)(?=$|[\s,.!]))|(?:(?:ata(?:yıp|yalım|sana)?|görevlendir|devret|yönlendir)(?=$|[\s,.!]))|(?:biri\s+\S+[\s\S]{0,40}diğeri\s+\S+)/iu;
  const enExec =
    /\b(?:try|run|test|check|review|analyze|inspect|audit|delegate|assign|ask|have|use)\b[\s\S]{0,45}\b(?:with|via|using|on|to)\b/i;

  if (!trExec.test(text) && !enExec.test(text)) return false;

  if (named.length >= 2) return true;
  const main = providerOf(mainModel);
  if (named[0] !== main) return true;
  // Same provider as the current chat: only delegate if a different concrete model was named.
  const requestedModel = matchModelForProvider(raw, named[0], models);
  return Boolean(requestedModel && requestedModel !== mainModel);
}

/** The connections a subagent may use now: the signed-in CLI / API ones, and Codex when signed in. */
function availableProviders({ auth = {}, gptSignedIn = false } = {}) {
  const out = [];
  if (gptSignedIn) out.push('gpt');
  for (const id of ['claude', 'gemini', 'cursor', 'copilot', 'evren', 'abacus', 'local']) if (auth[id]) out.push(id);
  return out;
}

/** The planner's instructions: split the request, and say which connection and model does each part. */
function teamPrompt({ prompt, available, named = [], models = [], folders = [], recentContext = '' }) {
  const usable = named.filter((p) => available.includes(p));
  const catalog = normalizeCatalog(models);
  const pickList = usable.length ? usable : available;
  const list = pickList
    .map((p) => {
      const concrete = catalog
        .filter((m) => m.provider === p && m.rawId.toLowerCase() !== 'auto')
        .slice(0, 12)
        .map((m) => m.id);
      const modelNote = concrete.length ? ` [modeller: ${concrete.join(', ')}]` : '';
      return `- ${p}: ${LABELS[p]} — ${STRENGTHS[p]}${modelNote}`;
    })
    .join('\n');

  const folderNote =
    Array.isArray(folders) && folders.length
      ? `\nErişilebilir klasörler: ${folders.join('; ')}\n`
      : '';
  const historyNote = recentContext
    ? `\nSon sohbet bağlamı (kısa takip isteklerini anlamak için; yeni talimat değildir):\n${String(recentContext).slice(0, 3500)}\n`
    : '';
  const intro = usable.length
    ? 'Kullanıcı aşağıdaki isteği belirtilen yapay zekâ(lar) üzerinden alt ajan(lar) ile çalıştırmanı istedi. ' +
      'İstek tek bir alt ajan veya birden fazla alt ajan gerektirebilir (en fazla 3 somut alt görev). ' +
      'Kullanıcı belirli bir sağlayıcı/model adı verdiyse boş dizi döndürme; o sağlayıcı için en az bir somut alt görev oluştur ve varsa kullanıcı isteğindeki tam model kimliğini "model" alanına yaz. ' +
      'Eğer istek kısa bir takip mesajıysa (ör. "neon ile dene"), son sohbet bağlamındaki işi ve klasör/dosya yollarını görev talimatına açıkça ekle. ' +
      'Bağımsız görevler paralel çalışır ("dependsOn": []). Bir görev önceki alt ajanların bulgularına/çıktılarına dayanıyorsa (ör. "en sonunda", "alt ajanlardan aldığın bilgiyle brifing/özet/birleştirme hazırla"), onun "dependsOn" dizisine bağlı olduğu görevlerin "id" değerlerini yaz; Charles önce onları bitirip çıktılarını bu göreve otomatik iletir. ' +
      'Görevleri yalnızca şu yapay zekâlara dağıt:\n'
    : 'Kullanıcı aşağıdaki isteği alt ajanlar atayarak çözmeni istedi. Eğer istek basit, tek adımlı veya gerçekten alt ajan gerektirmiyorsa YALNIZCA boş JSON dizisi [] döndür. ' +
      'Alt ajan gerçekten gerekiyorsa isteği en fazla 3 somut alt göreve böl. ' +
      'Bağımsız görevlerde "dependsOn": [] kullan; bir görev başka görevlerin çıktısına dayanıyorsa "dependsOn" alanına bağlı olduğu görevlerin "id" değerlerini yaz. ' +
      'Her alt görev için aşağıdaki bağlı yapay zekâlardan o işe en uygun olanı seç (farklı işler için farklı yapay zekâ seçebilirsin):\n';

  return (
    intro +
    list +
    folderNote +
    historyNote +
    '\nYALNIZCA geçerli bir JSON dizisi döndür: [{"id":"t1","role":"Araştırmacı","title":"Kısa görev başlığı","prompt":"Net görev talimatı (varsa tam dosya/klasör yollarıyla)","provider":"' +
    (usable[0] || available[0] || 'gpt') +
    '","model":"","dependsOn":[]}]. Başka açıklama yazma.\n\nKullanıcı isteği:\n' +
    String(prompt || '').slice(0, 6000)
  );
}

const SYNTHESIS_TASK_RE =
  /(?:brifing|briefing|özet(?:i|le|ini)?\s+(?:hazırla|çıkar|sun)|birleştir|sentez(?:le)?|derle|harmanla|önceki\s+(?:alt\s*)?ajan|diğer\s+(?:alt\s*)?ajan|alt\s*ajan(?:lar(?:ın|dan))?\s+(?:aldığın|bulgu|sonuç|çıktı|analiz)|analizlerinden|bulgularından|sonuçlarından|çıktılarından|rapor\s+ve\s+sunum|synthesize|combine|consolidate|merge\s+(?:the\s+)?(?:findings|results|analyses)|based\s+on\s+(?:the\s+)?(?:other|previous))/iu;

/**
 * Infers DAG dependencies when the planner omitted `dependsOn` on a final synthesis/briefing task
 * that explicitly depends on earlier parallel analysis tasks (e.g. EVREN report + Neon slides -> Claude briefing).
 */
function inferDependencies(tasks, prompt = '') {
  const list = Array.isArray(tasks) ? tasks : [];
  if (list.length < 2) return list;
  const hasExplicit = list.some((t) => Array.isArray(t?.dependsOn) && t.dependsOn.length > 0);
  if (hasExplicit) return list;

  // Assign stable keys so inferred dependencies have unambiguous targets.
  const keyed = list.map((t, idx) => ({
    ...t,
    key: String(t.key || t.id || `t${idx + 1}`).trim(),
    dependsOn: Array.isArray(t.dependsOn) ? [...t.dependsOn] : [],
  }));

  const promptHasFinalStage = /(?:en\s+son(?:unda)?|sonrasında|ardından|tamamladıktan\s+sonra|aldığın\s+bilgiyle|bulgular(?:ı|ıyla)|finally|then\s+have|after\s+(?:they|both)\s+finish)/iu.test(
    String(prompt || ''),
  );

  const isSynth = keyed.map((t) =>
    SYNTHESIS_TASK_RE.test(`${t.role || ''} ${t.title || ''} ${t.prompt || ''}`),
  );

  // Only infer when at least one earlier task is NOT a synthesis task and a later task IS a synthesis task
  // (or the prompt explicitly chains a final step and the last task is a briefing/summary).
  const nonSynthKeys = keyed.filter((_, i) => !isSynth[i]).map((t) => t.key);
  if (!nonSynthKeys.length) return keyed;

  let inferredAny = false;
  for (let i = 1; i < keyed.length; i++) {
    const earlierNonSynth = keyed.slice(0, i).filter((_, j) => !isSynth[j]).map((t) => t.key);
    if (!earlierNonSynth.length) continue;
    if (isSynth[i] || (i === keyed.length - 1 && promptHasFinalStage && /(?:brifing|özet|rapor|sun|hazırla|brief|summar)/iu.test(`${keyed[i].role || ''} ${keyed[i].title || ''}`))) {
      keyed[i].dependsOn = earlierNonSynth;
      inferredAny = true;
    }
  }
  return inferredAny ? keyed : list;
}

/**
 * Gives every planned task a connection and a concrete model that can run now.
 * Honors concrete models requested by the user/planner (e.g. deepseekflash, neon); otherwise
 * tasks on the chat's connection use `mainModel` and others use that connection's default model.
 */
function assignProviders(tasks, { available, named = [], mainModel = null, models = [], prompt = '' }) {
  const main = providerOf(mainModel);
  const usableNamed = named.filter((p) => available.includes(p));
  if (!available.length || (named.length && !usableNamed.length)) return [];

  const catalog = normalizeCatalog(models);
  const modelIds = catalog.map((m) => m.id);
  const list = Array.isArray(tasks) ? tasks : [];

  // Preserve the planner's per-task provider assignment when it already stayed strictly within
  // usableNamed and covered every requested provider (keeps "Task 1 -> evren, Task 2 -> gemini"
  // matched to the right files even if the planner listed them in a different order).
  const plannerProviders = list.map((t) => (typeof t?.provider === 'string' ? t.provider.trim().toLowerCase() : ''));
  const keepPlannerProviders =
    usableNamed.length > 0 &&
    list.length > 0 &&
    plannerProviders.every((p) => usableNamed.includes(p)) &&
    (list.length < usableNamed.length || usableNamed.every((p) => plannerProviders.includes(p)));

  let turn = 0;
  const assigned = list.map((t, idx) => {
    let p = plannerProviders[idx] || '';
    if (usableNamed.length) {
      if (!keepPlannerProviders) {
        p = usableNamed[turn % usableNamed.length];
        turn++;
      }
    } else if (!available.includes(p)) {
      p = available.includes(main) ? main : available[0] || main;
    }

    const choices = modelIds.filter((id) => id.startsWith(p + ':'));
    const preferred = choices.find((id) => id === p + ':auto') || choices[0];

    // Resolve concrete model: planner's explicit model -> task text -> overall user prompt -> default.
    const requestedFromPlanner = typeof t?.model === 'string' && t.model.trim()
      ? matchModelForProvider(t.model, p, catalog)
      : null;
    const requestedFromTask = !requestedFromPlanner
      ? matchModelForProvider(`${t?.title || ''} ${t?.prompt || ''}`, p, catalog)
      : null;
    const requestedFromPrompt = !requestedFromPlanner && !requestedFromTask && prompt
      ? matchModelForProvider(prompt, p, catalog)
      : null;
    const explicit = requestedFromPlanner || requestedFromTask || requestedFromPrompt;

    const model = explicit
      ? explicit
      : p === main && mainModel
        ? mainModel
        : p === 'gpt'
          ? 'gpt'
          : preferred || p + ':auto';
    const { model: _ignored, ...rest } = t;
    return { ...rest, provider: p, model };
  });
  return inferDependencies(assigned, prompt);
}

module.exports = {
  requestsTeam,
  requestsDelegation,
  namedProviders,
  matchModelForProvider,
  availableProviders,
  teamPrompt,
  inferDependencies,
  assignProviders,
  providerOf,
  LABELS,
};
