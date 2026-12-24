'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { readStore, writeStore } = require('../core/store.cjs');

// The renderer receives opaque IDs. Only the preload's native file drop can register a launch path.
const isShortcut = value => typeof value === 'string' && /^[a-z]:[\\/]/i.test(value) &&
  !/[:\x00-\x1f]/.test(value.slice(2)) && /\.lnk$/i.test(value);
function pins(directory, { app, shell }) {
  const file = path.join(directory, 'island-pins.json');
  let entries = readStore(file, a => Array.isArray(a) && a.length <= 48 &&
    a.every(p => typeof p?.id === 'string' && isShortcut(p.file))).value || [];
  function save(next) {
    writeStore(file, next);
    entries = next;
  }
  async function list() {
    return Promise.all(entries.map(async ({ id, file }) => {
      let icon = '';
      try { icon = (await app.getFileIcon(file, { size: 'normal' })).toDataURL(); } catch {}
      return { id, name: path.parse(file).name, icon };
    }));
  }
  function validate(file) {
    if (!isShortcut(file)) throw Error('Windows kısayolu (.lnk) bırak.');
    try {
      if (fs.lstatSync(file).isFile() && shell.readShortcutLink(file).target) return;
    } catch {}
    throw Error('Kısayol bulunamadı veya okunamadı.');
  }
  return {
    list,
    add(files) {
      if (!Array.isArray(files) || !files.length || files.length > 48) throw Error('En fazla 48 kısayol ekleyebilirsin.');
      const next = entries.slice();
      for (const input of files) {
        validate(input);
        const file = path.normalize(input);
        if (!next.some(p => p.file.toLowerCase() === file.toLowerCase())) next.push({ id: randomUUID(), file });
      }
      if (next.length > 48) throw Error('En fazla 48 kısayol ekleyebilirsin.');
      if (next.length !== entries.length) save(next);
    },
    remove(id) {
      if (entries.some(p => p.id === id)) save(entries.filter(p => p.id !== id));
    },
    async open(id) {
      const file = entries.find(p => p.id === id)?.file;
      if (!file) throw Error('Kısayol bulunamadı veya okunamadı.');
      validate(file);
      const error = await shell.openPath(file);
      if (error) throw Error(error);
    },
  };
}
module.exports = { pins };
