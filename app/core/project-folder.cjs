// v1.1.0: Project mode without a chosen folder (as in the Codex app). A folder the user named in the chat
// becomes the project folder; otherwise Charles makes one of his own under Documents\Charles\Projeler,
// named after the project (or the chat). The chat keeps that folder for its next messages, and a folder
// can still be chosen by hand at any time.
const fs = require('node:fs');
const path = require('node:path');

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/** A name Windows accepts for a folder ('' when nothing usable is left). */
function folderName(name) {
  let s = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/, '');
  if (RESERVED.test(s)) s = s.replace(/^[^.]+/, (device) => device.trimEnd() + ' proje');
  return s;
}

/** Makes (or finds) Charles' own folder for a project. `fresh`: never reuse a folder that has files. */
function ownProjectFolder({ documents, name, fresh = false, io = fs }) {
  const stem = folderName(name) || 'Proje';
  // A junction under Documents must not silently redirect the assistant into another tree.
  let parent = io.realpathSync(documents);
  for (const part of ['Charles', 'Projeler']) {
    parent = path.join(parent, part);
    io.mkdirSync(parent, { recursive: true });
    if (io.lstatSync(parent).isSymbolicLink()) throw Error('Önce proje seçin.');
  }
  for (let n = 1; n <= 1000; n++) {
    const dir = path.join(parent, n === 1 ? stem : stem + ' ' + n);
    try {
      io.mkdirSync(dir);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const stat = io.lstatSync(dir);
      if (fresh || stat.isSymbolicLink() || !stat.isDirectory()) continue;
    }
    const real = io.realpathSync(dir);
    const rel = path.relative(parent, real);
    const sameLeaf = process.platform === 'win32'
      ? rel.toLowerCase() === path.basename(dir).toLowerCase()
      : rel === path.basename(dir);
    if (!sameLeaf || rel.includes(path.sep) || rel.includes('/') || rel.startsWith('..')) {
      throw Error('Önce proje seçin.');
    }
    return real;
  }
  throw Error('Önce proje seçin.');
}

/**
 * The folder a Project mode message without a chosen folder works in:
 * { dir, how: 'named' | 'own' }. `named`: the folders the user named in this chat (namedFolders()).
 */
function projectFolderFor({ named = [], projectName = '', chatName = '', typed = '', documents, io = fs }) {
  if (named.length) return { dir: named[0], how: 'named' };
  if (projectName) return { dir: ownProjectFolder({ documents, name: projectName, io }), how: 'own' };
  const name = chatName && !/^(yeni sohbet|sohbet|new chat)$/i.test(chatName.trim()) ? chatName : String(typed || '').split(/\r?\n/)[0].slice(0, 40);
  return { dir: ownProjectFolder({ documents, name, fresh: true, io }), how: 'own' };
}

module.exports = { folderName, ownProjectFolder, projectFolderFor };
