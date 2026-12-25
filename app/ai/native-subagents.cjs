// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// v1.3.0: subagents a provider starts with its OWN tool (Antigravity invoke_subagent, Claude Agent / Task,
// Codex collabAgentToolCall) in the Alt Ajanlar panel, beside those of charles_subagents. Charles only
// watches them: they run inside the provider, so a single one cannot be stopped from here.

const DONE = /^(done|complete|completed|success|succeeded|finished|shutdown)$/i;
const FAILED = /^(error|errored|failed|notfound|not_found)$/i;
const STOPPED = /^(cancelled|canceled|interrupted|stopped|killed)$/i;
// a tool that hands the work over and returns at once says only this; its subagent still works
const HANDED_OVER = /async agent launched|running in (the )?background|conversation_?id|agent_?id|(?:^|\b)(?:started|launched|spawned)\b/i;

const statusOf = (value) => {
  const s = String(value || '').replace(/[\s_-]+/g, '');
  return DONE.test(s) ? 'completed' : FAILED.test(s) ? 'failed' : STOPPED.test(s) ? 'cancelled' : '';
};
const outputOf = (item) => String(item?.result || item?.aggregatedOutput || '').trim();
// while it runs its own steps say what it does
const LAST = { running: '', completed: 'Tamamlandı', failed: 'Tamamlanamadı', cancelled: 'Durduruldu' };

/** The panel tasks one step event stands for (what SubagentManager.upsertNativeTask takes). */
function nativeTasks(method, item) {
  if (!item || typeof item !== 'object') return [];
  const ended = method === 'item/completed';
  if (/^collabAgentToolCall$/i.test(String(item.type || ''))) return codexTasks(item);
  const native = item.nativeSubagent;
  if (!native) return [];
  const output = outputOf(item);
  // the step's own end: an error is an end, a real answer too; "launched" is not
  const stepStatus = !ended
    ? 'running'
    : statusOf(item.status) === 'failed'
      ? 'failed'
      : output && !(output.length < 1200 && HANDED_OVER.test(output))
        ? 'completed'
        : 'running';
  const list = Array.isArray(native.entries) && native.entries.length ? native.entries : [native];
  return list.map((entry, i) => {
    const status = statusOf(entry.status) || stepStatus;
    return {
      // the step's id and the place in it: a provider may tell the subagent's own id only later
      id: `${item.id || 'step'}-${i}`,
      provider: native.provider,
      model: entry.model || native.model || '',
      role: entry.role || native.role,
      title: entry.title || native.title,
      prompt: entry.prompt || native.prompt || '',
      status,
      lastAction: LAST[status],
      ...(status === 'completed' && list.length === 1 && output ? { result: output } : {}),
      ...(status === 'failed' ? { error: item.error?.message || output || 'Alt ajan tamamlanamadı.' } : {}),
    };
  });
}

/** Codex: one call may start, message or wait for several agent threads; each thread is one task. */
function codexTasks(item) {
  const states = item.agentsStates && typeof item.agentsStates === 'object' ? item.agentsStates : {};
  const ids = [...new Set([...(Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : []), ...Object.keys(states)])].filter(Boolean);
  const spawn = /spawn/i.test(String(item.tool || ''));
  const prompt = String(item.prompt || '').trim();
  return ids.slice(0, 24).map((id) => {
    const state = states[id] || {};
    const status = statusOf(state.status) || 'running';
    const message = String(state.message || '').trim();
    return {
      id: 'codex-' + id,
      provider: 'gpt',
      model: String(item.model || ''),
      role: 'Codex Alt Ajanı',
      title: spawn && prompt ? prompt.split('\n')[0].slice(0, 160) : 'Yerleşik alt ajan',
      prompt: spawn ? prompt : '',
      status,
      lastAction: LAST[status],
      ...(status === 'completed' && message ? { result: message } : {}),
      ...(status === 'failed' ? { error: message || 'Alt ajan tamamlanamadı.' } : {}),
    };
  });
}

/** Connects the sessions' events to the panel (main.cjs, once at the start). */
function watchNativeSubagents(sessions, manager) {
  sessions.onNativeSubagent = (room, method, item) => {
    for (const task of nativeTasks(method, item))
      manager.upsertNativeTask({ ...task, parentId: room.id, privateTurn: Boolean(room.temporary) });
  };
  // a step of the subagent itself (Claude names the call it belongs to) goes to its detail view
  sessions.onNativeStep = (room, method, item, parentItemId) => manager.recordNativeStep(`${parentItemId}-0`, method, item);
  sessions.onNativeTurnEnd = (room, status) => manager.finishNativeTurn(room.id, status);
}

module.exports = { nativeTasks, watchNativeSubagents };
