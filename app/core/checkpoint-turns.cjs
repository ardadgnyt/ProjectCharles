// v1.3.0: ties the Shadow Checkpoints (checkpoints.cjs) to the answers of the chats: a baseline before the
// AI starts, a comparison after every step that can change a file, one last comparison at the end.
'use strict';
const crypto = require('node:crypto');

// steps that never write a file
const QUIET = /^(agentMessage|reasoning|userMessage|plan|webSearch|imageView|toolImages|contextCompaction)$/;

function labelOf(item) {
  if (item.type === 'commandExecution') return Array.isArray(item.command) ? item.command.join(' ') : String(item.command || '');
  if (item.type === 'fileChange') return (item.changes || []).map((c) => c?.path || '').filter(Boolean).slice(0, 3).join(', ');
  return String(item.tool || item.name || '');
}

/**
 * waitMs: the answer never waits longer than this for the baseline of a large folder (the scan goes on).
 * agent emits 'telemetry' { room, event } for every event of a chat that is not temporary.
 */
function checkpointTurns({ agent, store, waitMs = 4000 }) {
  const open = new Map(); // chat id -> { turnId, steering }

  function end(chatId) {
    const w = open.get(chatId);
    if (!w) return;
    open.delete(chatId);
    void store.endTurn({ chatId, turnId: w.turnId }).catch(() => {});
  }

  agent.on('telemetry', ({ room, event } = {}) => {
    const chatId = String(room?.id || '');
    const w = open.get(chatId);
    if (!w) return;
    if (event?.type === 'disconnected') return end(chatId);
    if (event?.type !== 'agent') return;
    const { method, params } = event.data || {};
    if (method === 'turn/started') w.steering = false;
    else if (method === 'item/completed') {
      const item = params?.item;
      if (!item || QUIET.test(String(item.type || ''))) return;
      void store
        .recordStep({ chatId, turnId: w.turnId, stepId: item.id ?? null, operationType: String(item.type || ''), label: labelOf(item) })
        .catch(() => {});
    } else if (method === 'turn/completed') {
      // an extra instruction ends the turn and starts it again: still the same answer
      if (w.steering || params?.turn?.reason === 'steer') return;
      end(chatId);
    }
  });

  return {
    async begin({ chatId, dirs = [], steer = false } = {}) {
      const id = String(chatId || '');
      if (!id) return;
      const running = open.get(id);
      if (running && steer) {
        running.steering = true;
        return;
      }
      if (running) end(id);
      const folders = [...new Set(dirs.filter(Boolean))];
      if (!folders.length) return;
      const w = { turnId: crypto.randomUUID(), steering: false };
      open.set(id, w);
      let timer;
      const ready = store.beginTurn({ chatId: id, turnId: w.turnId, dirs: folders }).then(
        (r) => {
          if (!r && open.get(id) === w) open.delete(id); // nothing to watch
        },
        () => {
          if (open.get(id) === w) open.delete(id);
        },
      );
      await Promise.race([
        ready,
        new Promise((r) => {
          timer = setTimeout(r, waitMs);
        }),
      ]);
      clearTimeout(timer);
    },
    /** The message reached the AI. */
    sent(chatId) {
      const w = open.get(String(chatId));
      if (w) w.steering = false;
    },
    /** The message did not reach the AI; `running`: the earlier answer still goes on. */
    failed(chatId, running = false) {
      const w = open.get(String(chatId));
      if (!w) return;
      w.steering = false;
      if (!running) end(String(chatId));
    },
    watching: (chatId) => open.has(String(chatId)),
  };
}

module.exports = { checkpointTurns };
