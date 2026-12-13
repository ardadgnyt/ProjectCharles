// One Windows identity for the window, launcher and shortcuts.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const APP_ID = 'ProjectCharles.Desktop';
function launcher(root, executable = process.execPath) {
  const branded = path.join(root, 'Charles.exe');
  return fs.existsSync(branded) ? { target: branded, args: '' } : { target: executable, args: '"' + root + '"' };
}
function iconResource(userData, root) {
  // Do not overwrite a file Explorer has already cached. The content address also
  // avoids a blank icon cached against charles.ico by an older release.
  for (const source of [path.join(userData, 'charles.ico'), path.join(root, 'public', 'charles.ico')]) {
    try {
      const data = fs.readFileSync(source);
      if (data.length < 22 || data.readUInt16LE(0) !== 0 || data.readUInt16LE(2) !== 1 || !data.readUInt16LE(4)) continue;
      const dir = path.join(userData, 'icons');
      const file = path.join(dir, 'slime-' + createHash('sha256').update(data).digest('hex').slice(0, 24) + '.ico');
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(file)) {
        fs.writeFileSync(file + '.tmp', data);
        fs.renameSync(file + '.tmp', file);
      }
      return file;
    } catch {}
  }
  return path.join(root, 'Charles.exe');
}
function shortcutOptions(root, icon, executable) {
  return { ...launcher(root, executable), cwd: root, description: 'Charles', icon, iconIndex: 0, appUserModelId: APP_ID };
}
function registerShortcuts({ app, shell, root, icon, executable = process.execPath }) {
  const programs = path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/ProjectCharles');
  fs.mkdirSync(programs, { recursive: true });
  const options = shortcutOptions(root, icon, executable);
  const canonical = path.join(programs, 'Charles.lnk');
  let old;
  try { old = shell.readShortcutLink(canonical); } catch {}
  if (!old || Object.entries(options).some(([k,v]) => old[k] !== v)) {
    if (!shell.writeShortcutLink(canonical, 'create', options)) throw Error('Charles Başlat menüsü kimliği kaydedilemedi.');
  }
  // v0.9.25: Electron run from a development copy leaves Start Menu\Programs\Electron.lnk with
  // Charles' app id and no icon of its own; Windows then shows the Electron atom on Charles'
  // taskbar button. Such a link gets Charles' icon (its target and arguments stay as they are).
  try {
    const stray = path.join(programs, '..', 'Electron.lnk');
    const link = fs.existsSync(stray) ? shell.readShortcutLink(stray) : null;
    if (link && link.appUserModelId === APP_ID && link.icon !== icon)
      shell.writeShortcutLink(stray, 'update', { icon, iconIndex: 0 });
  } catch {}
  // Repair only this installation's existing shortcuts; never repoint another copy.
  for (const dir of [programs, app.getPath('desktop'), path.join(app.getPath('appData'), 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar')]) {
    let files;
    try { files = fs.readdirSync(dir); } catch { continue; }
    for (const name of files.filter(n => /charles.*\.lnk$/i.test(n))) {
      const file = path.join(dir, name);
      if (file === canonical) continue;
      try {
        const link = shell.readShortcutLink(file);
        // v0.9.25: a Start Menu entry of Charles whose program is gone (an old version's folder)
        if (dir === programs && link.appUserModelId === APP_ID && link.target && !fs.existsSync(link.target)) {
          fs.rmSync(file, { force: true });
          continue;
        }
        const target = path.resolve(link.target).toLowerCase();
        const sameExe = target === path.resolve(executable).toLowerCase() ||
          target === path.join(root, 'node_modules/electron/dist/electron.exe').toLowerCase();
        const sameLauncher = path.resolve(link.target).toLowerCase() === path.join(root, 'Charles.exe').toLowerCase();
        if (!sameLauncher && !(sameExe && link.args === '"' + root + '"')) continue;
        if (Object.entries(options).some(([k,v]) => link[k] !== v)) shell.writeShortcutLink(file, 'update', options);
      } catch {}
    }
  }
  return canonical;
}
/**
 * v0.8.5: Charles.exe makes a branded copy of electron.exe (charles-host-<key>.exe, ~235 MB)
 * for every Electron/icon version and never removed the old ones. Removes every copy except
 * the one running now; a copy still in use simply stays (Windows refuses to delete it).
 */
/**
 * v1.0.5: the two host copies setup/CharlesLauncher.cs makes from this electron.exe (its Runtime()): the
 * branded one ("host-v9", with the icon's hash) and the unchanged one used after the branded one could
 * not start its page process ("host-plain-v1"). The same keys as the launcher: SHA-256 of the stamp,
 * lowercase hex, 24 characters; .NET ticks of the file's last write time (UTC).
 */
function hostNames(root, io = fs) {
  const sha = (data) => createHash('sha256').update(data).digest('hex');
  const name = (stamp) => 'charles-host-' + sha(Buffer.from(stamp, 'utf8')).slice(0, 24) + '.exe';
  let size, ticks;
  try {
    const st = io.statSync(path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), { bigint: true });
    size = st.size;
    ticks = (st.mtimeNs / 100n + 621355968000000000n).toString();
  } catch {
    return [];
  }
  const names = [];
  // the branded one needs the icon's hash; the unchanged one only electron.exe's size and time
  try {
    names.push(name(`host-v9:${size}:${ticks}:${sha(io.readFileSync(path.join(root, 'public', 'charles.ico')))}`));
  } catch {}
  names.push(name(`host-plain-v1:${size}:${ticks}`));
  return names;
}
function cleanOldHosts(root, current = process.execPath, io = fs) {
  const dir = path.join(root, 'node_modules', 'electron', 'dist');
  const keep = path.basename(current).toLowerCase();
  // v1.0.5: both copies the launcher uses now stay (switching between them would copy 235 MB each time)
  const inUse = new Set(hostNames(root, io).map((n) => n.toLowerCase()));
  let removed = 0;
  let names = [];
  try {
    names = io.readdirSync(dir);
  } catch {
    return 0;
  }
  for (const name of names) {
    if (!/^charles-host-[a-f0-9]{8,64}\.exe(\.\d+\.tmp\.exe)?$/i.test(name) || name.toLowerCase() === keep || inUse.has(name.toLowerCase())) continue;
    try {
      io.rmSync(path.join(dir, name), { force: true });
      removed++;
    } catch {}
  }
  return removed;
}
module.exports = { APP_ID, launcher, iconResource, shortcutOptions, registerShortcuts, cleanOldHosts, hostNames };
