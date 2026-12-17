// A folder written in the current user message can become the project folder — but only
// after the user agrees (v0.8.5), and never a drive root or a system / Charles folder.
const fs = require('node:fs');
const path = require('node:path');
function explicitWorkspace(prompt, io = fs) {
  if (!/(incele|oku|araştır|analiz|düzenle|değiştir|çalış|onar|düzelt|inspect|read|analy[sz]e|edit|review|fix)/iu.test(prompt)) return null;
  const matches = String(prompt).match(/[A-Za-z]:[\\/][^\r\n"'\x60<>|?*]+/g) || [];
  const found = new Set();
  for (const raw of matches) {
    let candidate = raw.trim().replace(/[.,;]+$/, '');
    for (;;) {
      try {
        const stat = io.statSync(candidate);
        const dir = stat.isDirectory() ? candidate : stat.isFile() ? path.win32.dirname(candidate) : null;
        if (dir) found.add(io.realpathSync(dir));
        break;
      } catch {}
      const space = candidate.lastIndexOf(' ');
      if (space < 0) break;
      candidate = candidate.slice(0, space);
    }
  }
  if (found.size > 1) throw Error('Bir seferde tek çalışma klasörü belirt; diğer klasörü ayrı bir mesajda seçebilirsin.');
  return [...found][0] || null;
}

const norm = (p) => path.win32.resolve(String(p || '')).replace(/[\\/]+$/, '').toLowerCase();

/**
 * v1.0.7: the folders the user named (a folder, or the folder of a file) for every connection's file
 * access (app/ai/provider-tools.cjs fileAccess). `texts` are the user's own typed messages, newest first.
 * Unlike explicitWorkspace() there is no verb to look for and no "one folder only" (Antigravity refused a
 * message naming two folders; Codex works with any number). Only folders that exist; never a drive root,
 * Windows, Program Files, ProgramData, the profile / AppData roots or Charles' own folders
 * (blockedWorkspace). A folder inside another named one is left out. Paths written as file:/// links count.
 */
function namedFolders(texts, { io = fs, env = process.env, appRoot = '', userData = '', max = 12, filesGiveFolder = true } = {}) {
  const found = [];
  const add = (dir) => {
    if (blockedWorkspace(dir, { env, appRoot, userData })) return;
    const key = norm(dir);
    if (found.some((f) => norm(f) === key)) return;
    found.push(dir);
  };
  const folderOf = (candidate) => {
    try {
      const stat = io.statSync(candidate);
      // v1.1.0: `filesGiveFolder: false` (the project folder of Project mode without a chosen folder):
      // only a path written as a folder counts, never the folder a named file happens to be in (a
      // "Desktop\not.txt" in an earlier message would otherwise make the Desktop the project)
      if (stat.isFile() && !filesGiveFolder) return null;
      const dir = stat.isDirectory() ? candidate : stat.isFile() ? path.win32.dirname(candidate) : null;
      return dir ? io.realpathSync(dir) : null;
    } catch {
      return null;
    }
  };
  for (const text of (Array.isArray(texts) ? texts : [texts]).slice(0, 60)) {
    const s = String(text || '').slice(0, 200000);
    // in the order they are written (a link's path is read decoded: %20 is a space). Every "X:\" starts a
    // candidate of its own: one line often holds two paths ("…\rapor.docx şablonunu kullan, F:\… kaydet"),
    // and a candidate running to the end of the line only ever gave the first.
    const raw = [];
    for (const m of s.matchAll(/file:\/\/\/([A-Za-z]:\/[^\s"'\x60<>|?*]+)/g)) {
      let p = m[1];
      try {
        p = decodeURIComponent(p);
      } catch {}
      raw.push([m.index, p]);
    }
    for (const m of s.matchAll(/(?<![A-Za-z])[A-Za-z]:[\\/]/g)) raw.push([m.index, /^[^\r\n"'\x60<>|?*]+/.exec(s.slice(m.index, m.index + 400))?.[0] || '']);
    raw.sort((x, y) => x[0] - y[0]);
    for (const [, r] of raw.slice(0, 40)) {
      let candidate = r.trim().slice(0, 400);
      // "…\Proje3 klasörüne", "…\rapor.docx)" (a link), "…\Resimler." (end of a sentence)
      for (let i = 0; candidate && i < 30; i++) {
        const dir = folderOf(candidate) || folderOf(candidate.replace(/[.,;:!?)\]]+$/, ''));
        if (dir) {
          add(dir);
          break;
        }
        const space = candidate.lastIndexOf(' ');
        if (space < 0) break;
        candidate = candidate.slice(0, space);
      }
    }
  }
  // a folder inside another named one adds nothing
  const outer = found.filter((f) => !found.some((g) => g !== f && norm(f).startsWith(norm(g) + '\\')));
  return outer.slice(0, max);
}
/**
 * Folders that are never offered as a project: drive roots, Windows, Program Files,
 * ProgramData, the user profile and AppData roots, Charles' own app and data folders.
 */
function blockedWorkspace(dir, { env = process.env, appRoot = '', userData = '' } = {}) {
  if (/^[A-Za-z]:[\\/]?$/.test(String(dir || '').trim())) return 'root';
  const d = norm(dir);
  if (/^[a-z]:$/.test(d) || /^\\\\[^\\]+\\[^\\]+$/.test(d)) return 'root';
  const exact = [env.USERPROFILE, env.APPDATA, env.LOCALAPPDATA, env.USERPROFILE && path.win32.join(env.USERPROFILE, 'AppData')]
    .filter(Boolean)
    .map(norm);
  if (exact.includes(d)) return 'profile';
  const inside = [env.SystemRoot || env.windir || 'C:\\Windows', env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData, appRoot, userData]
    .filter(Boolean)
    .map(norm);
  if (inside.some((b) => d === b || d.startsWith(b + '\\'))) return 'system';
  return null;
}
module.exports = { explicitWorkspace, blockedWorkspace, namedFolders };
