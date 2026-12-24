// One Windows identity for the window, launcher and shortcuts.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
// Keep obsolete Electron and charles-host shortcuts out of the launcher group.
const APP_ID = 'ProjectCharles.Launcher.Desktop';
function launcher(root, executable = process.execPath) {
  const branded = path.join(root, 'Charles.exe');
  return fs.existsSync(branded) ? { target: branded, args: '' } : { target: executable, args: '"' + root + '"' };
}
function iconResource(root) {
  // Explorer caches the relaunch icon by path. Keep it stable across Slime colour changes.
  const exe = path.join(root, 'Charles.exe');
  return fs.existsSync(exe) ? exe : path.join(root, 'public', 'charles.ico');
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
  // Preserve the startup arguments and never enable startup implicitly.
  const startup = path.join(programs, '..', 'Startup', 'ProjectCharles.lnk');
  if (fs.existsSync(startup)) {
    try {
      const link = shell.readShortcutLink(startup);
      const args = [options.args, '--autostart'].filter(Boolean).join(' ');
      if (path.resolve(link.target).toLowerCase() === path.resolve(options.target).toLowerCase() &&
          link.args === args && link.appUserModelId !== APP_ID)
        shell.writeShortcutLink(startup, 'update', { appUserModelId: APP_ID });
    } catch {}
  }
  // Repair only this installation's existing shortcuts; never repoint another copy.
  const startMenuRoot = path.dirname(programs);
  const electronDist = path.join(root, 'node_modules', 'electron', 'dist').toLowerCase();
  for (const dir of [programs, startMenuRoot, app.getPath('desktop'), path.join(app.getPath('appData'), 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar')]) {
    let files;
    try { files = fs.readdirSync(dir); } catch { continue; }
    for (const name of files.filter(n => /charles.*\.lnk$/i.test(n))) {
      const file = path.join(dir, name);
      if (file === canonical) continue;
      try {
        const link = shell.readShortcutLink(file);
        // v0.9.25 + v1.2.4: a Start Menu entry of Charles whose program is gone (an old version's folder
        // or a stale Chromium/toast charles-host-*.exe shortcut in Start Menu\Programs with an empty icon)
        if ((dir === programs || dir === startMenuRoot) && link.appUserModelId === APP_ID && link.target && !fs.existsSync(link.target)) {
          fs.rmSync(file, { force: true });
          continue;
        }
        if (!link.target) continue;
        const target = path.resolve(link.target).toLowerCase();
        const sameExe = target === path.resolve(executable).toLowerCase() ||
          target === path.join(root, 'node_modules/electron/dist/electron.exe').toLowerCase();
        const sameHost = path.dirname(target) === electronDist &&
          /^charles-host-[a-f0-9]{8,64}\.exe$/i.test(path.basename(target));
        const sameLauncher = path.resolve(link.target).toLowerCase() === path.join(root, 'Charles.exe').toLowerCase();
        if (!sameLauncher && !sameHost && !(sameExe && link.args === '"' + root + '"')) continue;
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
