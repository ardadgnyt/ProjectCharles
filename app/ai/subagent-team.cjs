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
};
const NAMES = [
  ['gpt', /\b(codex|gpt(?:[-.]?\d[\w.-]*)?|openai|chatgpt)\b/i],
  ['claude', /\bclaude\b/i],
  ['gemini', /\b(gemini|antigravity)\b/i],
  ['cursor', /\bcursor\b/i],
  ['copilot', /\bcopilot\b/i],
  ['evren', /\bevren\b/i],
  ['abacus', /\babacus\b/i],
];

const providerOf = (model) => /^(gemini|claude|cursor|abacus|evren|copilot):/.exec(String(model || ''))?.[1] || 'gpt';

/** Ordinary noun collocations that should not be misread as AI provider names. */
const NON_PROVIDER = {
  cursor: /\b(?:css|mouse|text|caret|blink(?:ing)?|custom|pointer)\s+cursor\b|\bcursor\s+(?:position|style|blink|pointer|color|shape|icon|bug|hatas[ıi]|konumu)\b|\bcursor\s*[:=]/i,
  evren: /\b(?:oyun|paralel|frp|kendi|yeni|kurgu|hikaye|masaüstü|bilim\s*kurgu)\s+evren|\bevren\s+(?:kurma|notlar[ıi]|klasör|dosya|tasar[ıi]m|hikaye|harita|sistemi|bilgi)/iu,
};

/** The connections the user named in the message, in the order written. */
function namedProviders(prompt) {
  const s = String(prompt || '');
  return NAMES.map(([id, re]) => {
    if (NON_PROVIDER[id] && NON_PROVIDER[id].test(s) && !(id === 'evren' && /\bEVREN\b/.test(s))) {
      return [id, -1];
    }
    return [id, s.search(re)];
  })
    .filter(([, at]) => at >= 0)
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => id);
}

/** Product comparisons often mention the same names as delegation requests. */
function requestsTeam(prompt) {
  const text = String(prompt || '').toLocaleLowerCase('tr');
  if (/(?:olmadan|istemiyorum|çalışma(?:sın|yın)|kullanma(?!k)|yapma(?:sın|yın)|don['’]t|do not|never|without)/u.test(text)) return false;
  return text.split(/[.!?;\n]+(?=\s|$)/).some((sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed || /^(?:what|why|how|when|where|who|do|does|did|can|could|should|are|is)\b/i.test(trimmed)) return false;
    if (namedProviders(sentence).length < 2) return false;
    return /(?:birlikte|beraber|ekip olarak)\s+(?:çalış(?:sın(?:lar)?|ın)?|incele(?:sin(?:ler)?|yin)?|araştır(?:sın(?:lar)?|ın)?|çöz(?:sün(?:ler)?|ün)?|kullan)(?=$|[\s,])/u.test(sentence)
      || /\b(?:have|let|make|use|ask)\b.{1,100}\b(?:work together|as a team|together)\b/u.test(sentence);
  });
}

/** The connections a subagent may use now: the signed-in CLI / API ones, and Codex when signed in. */
function availableProviders({ auth = {}, gptSignedIn = false } = {}) {
  const out = [];
  if (gptSignedIn) out.push('gpt');
  for (const id of ['claude', 'gemini', 'cursor', 'copilot', 'evren', 'abacus']) if (auth[id]) out.push(id);
  return out;
}

/** The planner's instructions: split the request, and say which connection does each part. */
function teamPrompt({ prompt, available, named }) {
  const usable = named.filter((p) => available.includes(p));
  const list = (usable.length ? usable : available).map((p) => `- ${p}: ${LABELS[p]} — ${STRENGTHS[p]}`).join('\n');
  return (
    'Kullanıcı aşağıdaki isteği alt ajanlar atayarak çözmeni istedi. Eğer istek basit, tek adımlı veya gerçekten alt ajan gerektirmiyorsa YALNIZCA boş JSON dizisi [] döndür. ' +
    'Alt ajan gerçekten gerekiyorsa isteği en fazla 3 bağımsız, somut alt göreve böl. ' +
    (usable.length
      ? 'Kullanıcı şu yapay zekâlarla çalışılmasını istedi; görevleri yalnızca bunlara dağıt:\n'
      : 'Her alt görev için aşağıdaki bağlı yapay zekâlardan o işe en uygun olanı seç (farklı işler için farklı yapay zekâ seçebilirsin):\n') +
    list +
    '\nYALNIZCA geçerli bir JSON dizisi döndür: [{"role":"Araştırmacı","title":"Kısa görev başlığı","prompt":"Net görev talimatı","provider":"' +
    (usable[0] || available[0] || 'gpt') +
    '"}]. Başka açıklama yazma.\n\nKullanıcı isteği:\n' +
    String(prompt || '').slice(0, 6000)
  );
}

/**
 * Gives every planned task a connection and a model that can run now.
 * `mainModel` is the chat's model: tasks on its connection use it; others use that connection's
 * "Otomatik" model (Codex: its default).
 */
function assignProviders(tasks, { available, named = [], mainModel = null, models = [] }) {
  const main = providerOf(mainModel);
  const usableNamed = named.filter((p) => available.includes(p));
  if (!available.length || (named.length && !usableNamed.length)) return [];
  let turn = 0;
  return (Array.isArray(tasks) ? tasks : []).map((t) => {
    let p = typeof t.provider === 'string' ? t.provider.toLowerCase() : '';
    if (usableNamed.length) {
      p = usableNamed[turn % usableNamed.length];
      turn++;
    } else if (!available.includes(p)) p = available.includes(main) ? main : available[0] || main;
    // always a model of the task's own connection: a task without one would take the chat's model
    // (SubagentManager.run), which may belong to another connection ('gpt' = Codex's default model)
    // Claude lists concrete model IDs only. An invented ":auto" fails provider validation.
    const choices = models.filter((id) => id.startsWith(p + ':'));
    const preferred = choices.find((id) => id === p + ':auto') || choices[0];
    const model = p === main && mainModel ? mainModel : p === 'gpt' ? 'gpt' : preferred || p + ':auto';
    const { model: _ignored, ...rest } = t;
    return { ...rest, provider: p, model };
  });
}

module.exports = { requestsTeam, namedProviders, availableProviders, teamPrompt, assignProviders, providerOf, LABELS };
