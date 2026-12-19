'use strict';
// v1.1.8: Persistent per-project Decision & Task Ledger (Beads-inspired).
// Stored cleanly under %APPDATA%\Charles\project-memory\<sha256>.json so it never pollutes git repos.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readStore, writeStore } = require('../../core/store.cjs');
const { resolveRoot } = require('./path-guard.cjs');

const MAX_ITEMS = 80;

function ledgerFile(dataDir, projectDir) {
  const norm = path.win32.resolve(String(projectDir || '')).replace(/[\\/]+$/, '').toLowerCase();
  const hash = crypto.createHash('sha256').update(norm).digest('hex').slice(0, 24);
  const dir = path.join(dataDir, 'project-memory');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${hash}.json`);
}

function loadLedger(dataDir, projectDir) {
  const file = ledgerFile(dataDir, projectDir);
  const loaded = readStore(file, (v) => v && typeof v === 'object' && Array.isArray(v.decisions) && Array.isArray(v.tasks));
  const data = loaded.value || { project: projectDir, decisions: [], tasks: [], updatedAt: 0 };
  return { file, data };
}

/** Two notes written in the same moment must not share an id: removing one removed both. */
function newId(prefix, items) {
  let id;
  do id = prefix + crypto.randomBytes(3).toString('hex');
  while ((items || []).some((x) => x.id === id));
  return id;
}

function compactSummary(dataDir, projectDir) {
  if (!dataDir || !projectDir) return '';
  const { data } = loadLedger(dataDir, projectDir);
  const openTasks = (data.tasks || []).filter((t) => t.status !== 'done').slice(-8);
  const recentDecisions = (data.decisions || []).slice(-6);
  if (!openTasks.length && !recentDecisions.length) return '';
  const lines = ['Proje Karar ve Görev Defteri (önceki oturumlardan özet):'];
  if (recentDecisions.length) {
    lines.push('Kararlar:');
    for (const d of recentDecisions) lines.push(`- [${d.id}] ${d.text}`);
  }
  if (openTasks.length) {
    lines.push('Açık görevler:');
    for (const t of openTasks) lines.push(`- [${t.id}] (${t.status}) ${t.text}`);
  }
  return lines.join('\n');
}

function toolSpecs({ reach, access } = {}) {
  return [
    {
      name: 'project_notes_read',
      description:
        'Read saved architectural decisions, solved bugs, and open tasks for the current project across sessions.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Optional project folder path.' },
        },
        additionalProperties: false,
      },
    },
    {
      name: 'project_notes_write',
      description:
        'Add or update an architectural decision or task in the persistent project ledger so future sessions never lose context.',
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['add_decision', 'add_task', 'complete_task', 'remove_decision', 'remove_task'],
            description: 'Ledger update operation.',
          },
          text: { type: 'string', description: 'Concise decision or task text (max 300 chars).' },
          id: { type: 'string', description: 'Existing item id for complete_task / remove_*.' },
          path: { type: 'string', description: 'Optional project folder path.' },
        },
        required: ['action'],
        additionalProperties: false,
      },
    },
  ].filter((s) => s.name !== 'project_notes_write' || (reach ? reach.write : access === 'auto' || access === 'full'));
}

async function execute(name, args, ctx) {
  if (name === 'project_notes_write' && !(ctx.reach ? ctx.reach.write : ctx.access === 'auto' || ctx.access === 'full')) {
    return { ok: false, text: 'Proje notları için yazma izni gerekiyor.' };
  }
  if (!ctx.dataDir) return { ok: false, text: 'Veri klasörü hazır değil.' };
  const dir = resolveRoot(args.path, ctx, { write: false });
  const { file, data } = loadLedger(ctx.dataDir, dir);

  if (name === 'project_notes_read') {
    return {
      ok: true,
      text: JSON.stringify(
        {
          project: dir,
          decisions: data.decisions || [],
          tasks: data.tasks || [],
        },
        null,
        2,
      ),
    };
  }

  if (name === 'project_notes_write') {
    const action = String(args.action || '');
    const text = String(args.text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const id = String(args.id || '').trim().slice(0, 32);
    if (action === 'add_decision') {
      if (!text) return { ok: false, text: 'Karar metni (`text`) gerekli.' };
      const item = { id: newId('d', data.decisions), text, at: Date.now() };
      data.decisions = [...(data.decisions || []), item].slice(-MAX_ITEMS);
    } else if (action === 'add_task') {
      if (!text) return { ok: false, text: 'Görev metni (`text`) gerekli.' };
      const item = { id: newId('t', data.tasks), text, status: 'open', at: Date.now() };
      data.tasks = [...(data.tasks || []), item];
      // a full list gives up finished tasks first, never an open one while there is a finished one
      while (data.tasks.length > MAX_ITEMS) {
        const done = data.tasks.findIndex((t) => t.status === 'done');
        data.tasks.splice(done < 0 ? 0 : done, 1);
      }
    } else if (action === 'complete_task') {
      const hit = (data.tasks || []).find((t) => t.id === id);
      if (!hit) return { ok: false, text: `Görev bulunamadı: ${id}` };
      hit.status = 'done';
      hit.doneAt = Date.now();
    } else if (action === 'remove_decision') {
      data.decisions = (data.decisions || []).filter((d) => d.id !== id);
    } else if (action === 'remove_task') {
      data.tasks = (data.tasks || []).filter((t) => t.id !== id);
    } else {
      return { ok: false, text: 'Geçersiz işlem.' };
    }
    data.project = dir;
    data.updatedAt = Date.now();
    writeStore(file, data);
    return { ok: true, text: `Proje defteri güncellendi (${action}).` };
  }

  return { ok: false, text: 'Bilinmeyen proje defteri aracı.' };
}

module.exports = { toolSpecs, execute, compactSummary, loadLedger };
