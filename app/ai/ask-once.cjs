// Ask the AI a single background question and return its text answer.
//
// Used for small helper jobs that must not appear in the user's chat history
// (mail triage, classification). It opens its own short-lived connection:
// Codex for GPT models, or the subscription CLI for gemini:/claude:/cursor: models.
const { Agent } = require('./agent.cjs');

const SUBSCRIPTION = /^(gemini|claude|cursor|abacus|evren|copilot|local):/;

async function askOnce({
  root,
  providers,
  prompt,
  model = null,
  attachments = [],
  cwd = root,
  timeoutMs = 60000,
  signal = null,
  light = false,
  makeAgent = () => new Agent(root),
}) {
  if (signal?.aborted) throw Object.assign(Error('İptal edildi.'), { cancelled: true });
  const agent = makeAgent();
  let answer = '',
    timer;
  let onAbort = null;
  const done = new Promise((resolve, reject) => {
    onAbort = () => {
      try {
        providers?.interrupt?.(agent);
      } catch {}
      try {
        agent.stop();
      } catch {}
      reject(Object.assign(Error('İptal edildi.'), { cancelled: true }));
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      providers?.interrupt?.(agent);
      reject(Error('AI yanıtı zaman aşımına uğradı.'));
    }, timeoutMs);
    agent.on('event', (e) => {
      if (e.type === 'error' || e.type === 'disconnected')
        reject(Error('AI bağlantısı kurulamadı.'));
      if (e.type !== 'agent') return;
      const { method, params } = e.data;
      if (method === 'item/completed' && params.item?.type === 'agentMessage' && params.item.phase !== 'commentary')
        answer = params.item.text;
      if (method === 'turn/completed')
        params.turn?.status === 'completed'
          ? resolve(answer)
          : reject(Error('AI yanıtı tamamlanamadı.'));
    });
  });
  done.catch(() => {});
  try {
    const args = { cwd, mode: 'chat', access: 'ask', model, prompt, stream: false, signal };
    // v0.8.7: images ({ type: 'localImage', path }) like the main chat's attachments
    if (Array.isArray(attachments) && attachments.length) args.attachments = attachments;
    // v0.9.15: `background`: nobody is watching this run (see Providers.geminiEnv)
    if (SUBSCRIPTION.test(model || '')) await providers.send(agent, { ...args, background: true });
    else {
      await agent.connect();
      await agent.send({ ...args, ...(light && !model ? await lightGpt(agent) : {}) });
    }
    return await done;
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener?.('abort', onAbort);
    try {
      agent.stop();
    } catch {}
  }
}

/**
 * v1.2.4: the light GPT model of the account at a low level, for jobs nobody asked for in a chat (mail
 * triage, filing chats). They used to run on the account's default model at its default level.
 */
async function lightGpt(agent) {
  try {
    const rows = await agent.models();
    const row = rows.find((m) => /luna|mini|nano/i.test(m.id));
    if (!row) return {};
    const low = (row.efforts || []).find((e) => e.value === 'low');
    return { model: row.id, ...(low ? { effort: 'low' } : {}) };
  } catch {
    return {}; // the default model answers, as before
  }
}

// Picks a light model of the user's main AI for background jobs.
// v1.2.4: from the account's own list. "claude:haiku" and Antigravity's "Flash" row were names of older lists: the
// first was refused as unknown, the second failed at Antigravity, so no background job ran on either.
function backgroundModel(primary, providers = null) {
  let ids = [];
  try {
    ids = (providers?.allModels?.() || []).map(([id]) => id).filter((id) => id.startsWith(primary + ':'));
  } catch {}
  if (primary === 'claude') return ids.find((id) => /haiku/.test(id)) || ids.find((id) => /sonnet/.test(id)) || 'claude:claude-haiku-5-5';
  if (primary === 'gemini') {
    const own = ids.filter((id) => !/^gemini:(auto|claude.*)$/.test(id));
    return own.find((id) => /flash|lite/.test(id)) || own.find((id) => /-low$/.test(id)) || 'gemini:auto';
  }
  if (primary === 'cursor') return 'cursor:auto';
  if (primary === 'abacus') return 'abacus:auto';
  if (primary === 'evren') return 'evren:auto';
  if (['copilot'].includes(primary)) return primary + ':auto';
  return null; // Codex default model
}

// v1.0.0: the model a module's question runs on when the module names none. The user's chosen
// default model is used only while its AI is signed in and still lists it; otherwise the light
// model of the main AI when that is signed in, otherwise Codex's default (null), as the chat
// falls back when its default model is not in the list.
async function moduleModel(providers, chosen) {
  if (!chosen) return null;
  const prefix = /^([a-z][a-z0-9_-]*):/.exec(chosen);
  if (!prefix) return chosen; // a GPT model runs on Codex
  try {
    await providers?.refreshAuth?.();
  } catch {}
  const auth = providers?.auth || {};
  let rows = [];
  try {
    rows = providers?.models?.() || [];
  } catch {}
  const listed = rows.some((r) => r.id === chosen || (r.efforts || []).some((e) => e.id === chosen));
  if (auth[prefix[1]] && listed) return chosen;
  const light = backgroundModel(providers?.enabled?.primary, providers);
  return light && auth[light.split(':')[0]] ? light : null;
}

module.exports = { askOnce, backgroundModel, lightGpt, moduleModel };
