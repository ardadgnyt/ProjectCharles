'use strict';
// Shared path-boundary enforcement for all AI extension engines.
const fs = require('node:fs');
const path = require('node:path');
const { allowedPath } = require('../evren-tools.cjs');

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-setup',
  'build',
  'out',
  '.next',
  '.nuxt',
  'coverage',
  'release',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'bin',
  'obj',
  '.cache',
  'graphify-out',
  '_to_delete',
  '.qa',
]);

function resolveRoot(requestedPath, ctx, { write = false } = {}) {
  const base = requestedPath || ctx.projectDir || ctx.reach?.dirs?.[0] || ctx.folders?.[0] || '';
  if (!base) {
    throw Error('Bu araç için Proje modunda bir klasör seçili olmalı veya sohbette geçerli klasör yolu verilmelidir.');
  }
  const effectiveReach = ctx.reach || {
    everywhere: ctx.access === 'full',
    dirs: [ctx.projectDir, ...(ctx.folders || [])].filter(Boolean),
    write: ctx.access === 'auto' || ctx.access === 'full',
    commands: ctx.access === 'full',
  };
  return allowedPath(base, effectiveReach, { cwd: ctx.projectDir || base, write });
}

function walkCodeFiles(rootDir, { maxFiles = 600, maxDepth = 8, extensions = null } = {}) {
  const out = [];
  const walk = (dir, depth) => {
    if (out.length >= maxFiles || depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (out.length >= maxFiles) return;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || (e.name.startsWith('.') && e.name !== '.github')) continue;
        walk(path.join(dir, e.name), depth + 1);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (extensions && !extensions.has(ext)) continue;
        const full = path.join(dir, e.name);
        out.push({ full, rel: path.relative(rootDir, full).replace(/\\/g, '/'), ext });
      }
    }
  };
  walk(rootDir, 0);
  return out;
}

module.exports = { resolveRoot, walkCodeFiles, SKIP_DIRS };
