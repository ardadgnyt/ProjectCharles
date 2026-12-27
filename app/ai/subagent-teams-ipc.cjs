// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// v1.3.0: Ayarlar → Alt Ajanlar (the page's calls) and the turn of a chat whose "model" is a team.
//
// A team is only a choice in the model list (`charles:<id>`). Before anything reaches a provider it is
// resolved here to its lead agent's real model, so no later step ever sees a `charles:` model.
const { availableProviders } = require('./subagent-team.cjs');
const { isTeamModel, buildEncouragementText } = require('./subagent-teams.cjs');

// Copilot and Abacus AI take the message on their command line; a local model reads little in all
const CONTEXT_BUDGET = { abacus: 5000, copilot: 5000, local: 12000 };

/** Every id a team may name: listed rows, their effort variants and the plain catalogue. */
function listedModels(providers, gptModels = []) {
  const ids = new Set();
  try {
    for (const [id] of providers?.allModels?.() || []) ids.add(id);
  } catch {}
  try {
    for (const row of providers?.models?.() || []) {
      ids.add(row.id);
      for (const e of row.efforts || []) if (e?.id) ids.add(e.id);
    }
  } catch {}
  for (const id of gptModels) if (id) ids.add(String(id));
  return ids;
}

/**
 * What a turn needs from Ayarlar → Alt Ajanlar. For a normal model: the default pool and the
 * encouragement; for a team also its lead model, folders, memory and reference files. A team whose lead
 * cannot run is refused with the reason: Charles never answers with another model without saying so.
 */
async function resolveTeamTurn({
  store,
  model,
  effort = '',
  providers,
  isGptSignedIn = () => false,
  ensureGptConnected = null,
  gptModels = () => [],
  untrusted = false,
}) {
  const picked = isTeamModel(model);
  const wants = store.snapshot();
  const team = picked ? store.getTeam(String(model).slice('charles:'.length)) : null;
  const specs = team ? [team.lead, ...(team.subagents.length ? team.subagents : wants.defaultSubagents)] : wants.defaultSubagents;
  if (picked) await providers?.refreshAuth?.().catch(() => {});
  if (picked && !isGptSignedIn() && ensureGptConnected && specs.some((s) => s.provider === 'gpt'))
    await Promise.resolve()
      .then(ensureGptConnected)
      .catch(() => {});
  const turn = store.resolveTurn({
    model: model || '',
    availableProviders: availableProviders({ auth: providers?.auth || {}, gptSignedIn: Boolean(isGptSignedIn()) }),
    availableModels: listedModels(providers, gptModels()),
    untrusted,
    ...(team && CONTEXT_BUDGET[team.lead.provider] ? { contextBudget: CONTEXT_BUDGET[team.lead.provider] } : {}),
  });
  const { resolveSubagentEffort, modelRows } = require('./subagent-tool.cjs');
  const choices = (providers?.allModels?.() || []).map(([id]) => id);
  const withLevel = [...turn.subagents, ...(turn.isTeam ? [{ provider: turn.leadProvider, effort: turn.leadEffort }] : [])];
  const providerModels = await modelRows(providers, {
    gpt: Boolean(isGptSignedIn()) && withLevel.some((s) => s.provider === 'gpt' && s.effort && s.effort !== 'auto'),
  });
  const levelOf = (spec) =>
    resolveSubagentEffort({ provider: spec.provider, model: spec.model, rawEffort: spec.effort, choices, providerModels, saved: true });
  // v1.3.3: the main AI is only told levels that the models of the pool really take
  const subagents = turn.subagents.map((spec) => {
    const { effort: old, ...rest } = spec;
    const level = levelOf(spec);
    return { ...rest, model: level.model, ...(level.effort ? { effort: level.effort } : {}) };
  });
  turn.subagents = subagents;
  turn.subagentInstruction = buildEncouragementText({
    encourage: turn.encourageSubagents,
    pool: subagents,
    teamName: turn.team?.name || '',
    source: turn.encourageSource || '',
  });
  if (!turn.isTeam) return { ...turn, model: model || null, effort };
  if (turn.leadUnavailable)
    throw Error(turn.warnings[0] + ' Ayarlar → Alt Ajanlar bölümünden ana ajanı değiştir veya model listesinden başka bir model seç.');
  // the level belongs to the team; a provider that spells it inside the id gets that id
  const level = levelOf({
    provider: turn.leadProvider,
    model: turn.leadModel,
    effort: turn.leadEffort === 'auto' ? '' : turn.leadEffort,
  });
  return {
    ...turn,
    // GPT's own "Auto" row has no id
    model: level.model.replace(/^gpt$/, '') || null,
    effort: level.effort,
  };
}

function registerTeamsIpc({ safeHandler, store, pick, demo = false, onChange = null }) {
  const guard = () => {
    if (demo) throw Error('Önizleme modunda takımlar değiştirilmez.');
  };
  safeHandler('subagent-teams-read', () => store.view());
  safeHandler('subagent-teams-global-save', (patch) => {
    guard();
    if (!patch || typeof patch !== 'object') throw Error('Geçersiz alt ajan ayarı.');
    store.setGlobal({ defaultSubagents: patch.defaultSubagents, encourageSubagents: patch.encourageSubagents });
    onChange?.();
    return store.view();
  });
  safeHandler('subagent-team-save', (input) => {
    guard();
    const out = store.saveTeam(input);
    onChange?.();
    return out;
  });
  safeHandler('subagent-team-duplicate', (id) => {
    guard();
    const out = store.duplicateTeam(id);
    onChange?.();
    return out;
  });
  safeHandler('subagent-team-delete', (id) => {
    guard();
    const out = store.deleteTeam(id);
    onChange?.();
    return out;
  });
  safeHandler('subagent-team-pick-folder', async () => {
    const [dir] = await pick({ title: 'Takım klasörünü seç', properties: ['openDirectory'] });
    if (!dir) return null;
    if (store.blocked(dir)) throw Error('Sürücü kökü, Windows, Program Files ve Charles’ın kendi klasörleri takıma eklenemez.');
    return dir;
  });
  safeHandler('subagent-team-pick-files', () => pick({ title: 'Referans dosyaları seç', properties: ['openFile', 'multiSelections'] }));
}

module.exports = { resolveTeamTurn, registerTeamsIpc, listedModels };
