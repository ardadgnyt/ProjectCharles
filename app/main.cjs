// Older updaters and legacy shortcuts start electron.exe directly. Route them
// through the branded host before creating any window or acquiring the app lock.
// v0.9.24: so does an older host (its file still says Electron): an update restarts the program it
// was running, and only Charles.exe knows which host is current.
// v1.0.0: host 4 carries the 1.0.0.0 version resource; a host 3 left by the Release Candidates is replaced the same way.
// v1.0.1: host 5 carries 1.0.1.0; a host 4 left by v1.0.0 is replaced the same way.
// v1.0.4: host 6 carries 1.0.4.0 (a host 5 made by 1.0.1–1.0.3 kept its old version after an in-place update).
// v1.0.5: host 9: the branded copy again (Task Manager says "Charles"), or, after it could not start its
// page process, an unchanged copy for that start (CHARLES_PLAIN_HOST, fallbackToPlainHost below).
// v1.0.0: so does any host while a newer Electron waits in _update\runtime (app/core/runtime-update.cjs):
// only Charles.exe can put it in place, before Electron runs. It sets CHARLES_RUNTIME_TRIED when it
// left the runtime where it was, so this never loops.
const startedAs = require('node:path').basename(process.execPath).toLowerCase();
const runtimeWaits = (() => {
  try {
    return require('./core/runtime-update.cjs').shouldHandOver({
      root: require('node:path').resolve(__dirname, '..'),
      running: process.versions.electron,
      app: require('../package.json').version,
    });
  } catch {
    return false;
  }
})();
// v1.0.4: a host that Charles.exe started right after this very hand-over (CHARLES_HANDED_OVER) never
// hands over again: a Charles.exe that disagrees with this file about the host number (a launcher left
// unbuilt) would otherwise start the host, be started again by it, and so on without end.
const handedOver = process.env.CHARLES_HANDED_OVER === '1';
delete process.env.CHARLES_HANDED_OVER;
// v1.0.5: this run is on the unchanged copy (fallbackToPlainHost). Read once and removed, so no later
// start (a restart, an update, a hand-over) inherits it: the next start uses the branded copy again.
const onPlainHost = process.env.CHARLES_PLAIN_HOST === '1';
delete process.env.CHARLES_PLAIN_HOST;
// v1.0.5: the Charles that asked for this start (fallbackToPlainHost) still holds the single-instance
// lock for a moment; Charles.exe waits for it, and so does this host (an older launcher does not wait)
{
  const waitPid = Number(process.env.CHARLES_WAIT_PID);
  delete process.env.CHARLES_WAIT_PID;
  if (Number.isInteger(waitPid) && waitPid > 0 && waitPid !== process.pid) {
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (let i = 0; i < 150; i++) {
      try {
        process.kill(waitPid, 0);
      } catch {
        break; // ended
      }
      Atomics.wait(pause, 0, 0, 100);
    }
  }
}
if (process.platform === 'win32' && !process.argv.includes('--demo') && !handedOver &&
    (startedAs === 'electron.exe' || (startedAs.startsWith('charles-host-') && process.env.CHARLES_HOST !== '10') || runtimeWaits)) {
  const entry = require('node:path').resolve(__dirname, '..', 'Charles.exe');
  if (require('node:fs').existsSync(entry)) {
    const env = { ...process.env, CHARLES_HANDED_OVER: '1' };
    // the runtime hand-over: this host is about to exit, and a launcher that cannot apply it never
    // hands it back here again
    if (runtimeWaits) Object.assign(env, { CHARLES_RUNTIME_WAIT: '1', CHARLES_RUNTIME_TRIED: '1' });
    const child = require('node:child_process').spawn(entry, process.argv.slice(2), {
      detached: true, stdio: 'ignore', windowsHide: true, env,
    });
    child.on('error', error => { console.error('Charles launcher:', error); require('electron').app.exit(1); });
    child.once('spawn', () => { child.unref(); require('electron').app.exit(0); });
    return;
  }
}
const {
  app,
  BrowserWindow,
  BaseWindow,
  WebContentsView,
  ipcMain,
  dialog,
  screen,
  Tray,
  Menu,
  nativeImage,
  shell,
  protocol,
  net,
  session,
  safeStorage,
  clipboard,
  Notification,
  globalShortcut,
  powerMonitor,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setName('Charles');
try {
  const roaming =
    process.env.APPDATA || path.join(require('node:os').homedir(), 'AppData', 'Roaming');
  app.setPath('userData', path.join(roaming, 'Charles'));
} catch {}
// v1.0.0 (perf2 P10): "Düşük bellek modu" (Settings → Performance) must be applied before ready.
// Off (the default, or an unreadable file) changes nothing at all.
if (require('./core/low-memory.cjs').lowMemoryWanted(app.getPath('userData'))) app.disableHardwareAcceleration();
require('./core/system-ca.cjs').trustSystemCertificates();
const { Sessions } = require('./ai/sessions.cjs');
const { Extras } = require('./core/extras.cjs');
const { Desktop, parseCommand } = require('./system/desktop.cjs');
const desktop = new Desktop(shell);
const { Startup } = require('./core/startup.cjs');
const { Library } = require('./files/library.cjs');
const { Capture } = require('./system/capture.cjs');
const { ColorPick } = require('./system/color-pick.cjs');
const { conversationTools } = require('./ai/conversation-tools.cjs');
const { normalize } = require('./system/desktop.cjs');
let startup,
  library,
  capture,
  colorPick,
  companion,
  v2,
  layoutTimer,
  shortcuts,
  weekly,
  weeklyTimer,
  computerTime,
  computerTimer,
  usageForeground,
  profileSync = null;
const { Preferences } = require('./core/preferences.cjs');
const { Companion } = require('./personal/companion.cjs');
// v1.0.0: one builder for every notification card, one text table for cards and toasts
const noticeCards = require('./plugins/notice-cards.cjs');
const noticeText = require('./plugins/notice-text.cjs');
const { bounds, surfaceBounds, ISLAND_SMALL } = require('./core/layout.cjs');
const { memoryCommand } = require('./personal/memory.cjs');
const profileTransfer = require('./personal/profile-transfer.cjs');
const { weatherReply } = require('./personal/weather-chat.cjs');
const { Personal } = require('./personal/personal.cjs');
const { personalCommand } = require('./ai/chat-actions.cjs');
const { parseCharlesAction, performCharlesAction } = require('./ai/charles-actions.cjs');

let personal, reminderTimer, performanceHistory;
const { Voice } = require('./voice/voice.cjs');
let voice,
  voiceHeld = false,
  micArmedUntil = 0;
let voiceSpeech,
  voiceAssistant,
  voiceRoom = null;
let wakeVoice,
  wakeAllowed = false,
  plugins,
  pluginTimer;
const { isLoginUrl } = require('./core/policy.cjs');
const root = path.resolve(__dirname, '..');
// whole seconds: WhatsApp's own times have no smaller part, and a message sent right after the start counts
const charlesStartedAt = Math.floor(require('node:perf_hooks').performance.timeOrigin / 1000) * 1000;
app.setName('Charles');
const artifacts = require('./core/artifacts.cjs');
const previews = artifacts.previews();
protocol.registerSchemesAsPrivileged([
  { scheme: 'charles-preview', privileges: { standard: true, secure: true } },
  {
    scheme: 'charles',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
  // v0.8.0: module windows (app/modules/protocol.cjs)
  {
    scheme: 'charles-module',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);
let moduleRegistry = null,
  moduleHost = null,
  // v0.8.8: the user's Slime look for modules (colour, moustache, accessories)
  slimeLook = () => {
    const p = personal?.data || {};
    const [, color, m] = String(p.slime || '').split(':');
    return {
      color: /^[a-z]{3,10}$/.test(color || '') ? color : 'green',
      mustache: m === '1',
      hat: String(p.outfit || 'none'),
      eyes: String(p.eyewear || 'none'),
      other: String(p.otherWear || 'none'),
    };
  },
  trayMenu = () => {};
let win,
  tray,
  agent,
  expanded = !process.argv.includes('--autostart'),
  // v0.8.10: an open island shows the card shelf (home) or the chat panel
  chatOpen = false,
  shelfHeld = false,
  shelfHeight = 220,
  shelfPanel = '',
  // v0.9.14: a tool (timer, colour picker) wants the closed notch: '' | 'timer' | 'color' | 'done'
  notchTool = '',
  focusQuiet = false,
  // v0.8.11: the closed notch is wide (Slime + music controls) only while music plays
  // v0.8.13: there is no other closed notch: with nothing playing the closed island is the thin
  // hidden strip. musicState: 'playing' | 'paused' | 'none'
  notchMusic = false,
  musicState = 'none',
  stripSince = 0,
  stripAsleep = false;
let dialogOpen = false,
  dialogOpenSeq = 0,
  dropHeldUntil = 0,
  expandGraceUntil = 0;
// v1.0.3: sequence-guarded native dialog lifecycle so Island mode never collapses or closes
// Settings when a Windows file picker opens/closes (modules-pick, plugins-import-google).
const beginDialog = () => {
  dialogOpenSeq += 1;
  dialogOpen = true;
  clearTimeout(blurTimer);
  return dialogOpenSeq;
};
const endDialog = (seq, keepIsland = false) => {
  lastInside = Date.now();
  if (keepIsland) {
    dropHeldUntil = Math.max(dropHeldUntil, Date.now() + 4000);
    clearTimeout(blurTimer);
    if (!workspace && expanded && win && !win.isDestroyed()) {
      try {
        win.show();
        win.focus();
      } catch {}
    }
  }
  setTimeout(() => {
    if (dialogOpenSeq === seq) dialogOpen = false;
  }, keepIsland ? 450 : 0);
};
// v0.9.20: a shelf file is in the air. startDrag runs Windows' drag loop and Charles' timers go on
// inside it; a timer that touches the window (click-through, topmost, taskbar, folding the panel)
// could end the drag by itself, so they all wait. They cannot change anything the drag needs.
let rackDragging = false;
let blurTimer;
let cursorTimer;
let cursorQuota = null;
const micBlocked = () => !!extras?.prefs?.micOff;
let extras,
  hidden = false,
  lastInside = Date.now();
const demo = process.argv.includes('--demo');
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-src charles-preview://local";
let layoutId = 0,
  layoutTarget = null,
  layoutPending = null,
  visibleBounds = null,
  ignoringPointer = false;
let petTopTimer = null;
let extrasAttachment = null,
  dictation = null;
let mailBubble = null,
  subagents = null,
  mcpStore = null,
  mcpManager = null,
  mcpPermissions = null,
  mcpMetrics = null,
  mcpMetricsTimer = null,
  mailAlerts = null,
  proposals = null,
  bubbleTimer = null;
// v1.0.0: the second part of an update, a newer Electron (app/core/runtime-update.cjs)
let runtime = null,
  runtimeCarded = false;
/** The one line Charles.exe shows while it puts the new Electron in place, in the interface language. */
const runtimeText = () => noticeText.say(v2?.data?.language || 'tr', 'Charles güncellemenin ikinci bölümünü kuruyor…');
/**
 * "Şimdi yeniden başlat": Charles.exe applies the waiting runtime once this host has gone
 * (app.relaunch would start this same host again, without the launcher).
 */
/**
 * v1.0.5: Charles normally runs on the branded copy of electron.exe (Task Manager says "Charles"). On the
 * owner's PC, for a while after Windows started, such a changed copy could not start its page process
 * (it ended at once with 0x80000003, the page failed with ERR_FAILED -2, "Charles başlatılamadı"); an
 * unchanged copy always could. When that happens during the first load, this Charles hands over to
 * Charles.exe with CHARLES_PLAIN_HOST=1 and ends: Charles.exe waits for it to end (CHARLES_WAIT_PID, the
 * single-instance lock), then starts the unchanged copy. Only once per start, never on the plain copy,
 * never in --demo. The next start tries the branded copy again.
 */
let plainFallbackStarted = false;
function fallbackToPlainHost(log = () => {}) {
  if (plainFallbackStarted || demo || process.platform !== 'win32' || onPlainHost) return false;
  const entry = path.join(root, 'Charles.exe');
  if (!fs.existsSync(entry) || !path.basename(process.execPath).toLowerCase().startsWith('charles-host-')) return false;
  plainFallbackStarted = true;
  log('the branded host could not start its page process: starting again on the unchanged copy');
  const env = { ...process.env, CHARLES_PLAIN_HOST: '1', CHARLES_WAIT_PID: String(process.pid) };
  for (const k of ['CHARLES_HOST', 'ELECTRON_RUN_AS_NODE', 'CHARLES_HANDED_OVER']) delete env[k];
  // ends only once Charles.exe really started (a start refused by a security program comes as 'error',
  // later): otherwise this run goes on with its own retries of the first load
  const failed = (e) => {
    plainFallbackStarted = false;
    log('Charles.exe could not be started for the unchanged copy: ' + String(e?.code || e?.message || e));
  };
  try {
    const child = require('node:child_process').spawn(entry, process.argv.slice(2), { cwd: root, env, detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', failed);
    child.once('spawn', () => {
      child.unref();
      quitting = true;
      setTimeout(() => app.exit(0), 50);
    });
  } catch (e) {
    failed(e);
    return false;
  }
  return true;
}
function restartForRuntime() {
  if (demo) throw Error('Önizleme modunda güncelleme yapılmaz.');
  if (process.platform !== 'win32') throw Error('Yerinde güncelleme yalnızca Windows’ta çalışır.');
  if (!runtime?.isReady()) throw Error('Güncellemenin ikinci bölümü henüz hazır değil.');
  if (agent?.busy) throw Error('Önce etkin yanıtı durdur, sonra yeniden başlat.');
  const entry = path.join(root, 'Charles.exe');
  if (!fs.existsSync(entry)) throw Error('Charles.exe bulunamadı.');
  const env = { ...process.env, CHARLES_RUNTIME_WAIT: '1' };
  for (const k of ['CHARLES_RUNTIME_TRIED', 'CHARLES_HOST', 'ELECTRON_RUN_AS_NODE']) delete env[k];
  return new Promise((resolve, reject) => {
    const child = require('node:child_process').spawn(entry, [], { cwd: root, env, detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', (e) => reject(Error('Charles yeniden başlatılamadı: ' + e.message)));
    child.once('spawn', () => {
      child.unref();
      quitting = true;
      setTimeout(() => {
        app.quit();
        setTimeout(() => app.exit(0), 5000).unref();
      }, 300);
      resolve(true);
    });
  });
}
// v0.9.18: petOut: Charles in his own small window, with the panel left as it was (`detached` is
// the older mode: the whole page shrinks to him, used when the island is closed)
let petOut = false,
  petWin = null,
  petHover = false,
  contentDrop = null,
  contentTarget = null,
  contentRun = 0,
  contentWaiting = null, // v0.9.19: a card that waits for the drag in progress to end
  petDragId = 0,
  petFlight = null;
let petDrag = null,
  detached = false,
  petPosition = null,
  pluginGuide = null,
  panelPinned = false,
  quitting = false,
  workspace = null, // v0.7.1 SpecialBeta: { maximized, restore } while the app window is open
  classifier = null,
  classifierTimer = null;
function guideBounds() {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const rect = {
    x: area.x + Math.max(0, area.width - 560),
    y: area.y + Math.max(0, area.height - 410),
    width: Math.min(550, area.width),
    height: Math.min(390, area.height),
  };
  win.setBounds(rect);
  visibleBounds = rect;
  mailBubble?.suppress(true);
  win.setIgnoreMouseEvents(false);
  ignoringPointer = false;
}
function endPluginGuide() {
  if (!pluginGuide) return;
  const previous = pluginGuide;
  pluginGuide = null;
  mailBubble?.suppress(false);
  petPosition = previous.petPosition;
  win.webContents.send('plugin-guide-ended');
  if (previous.workspace) {
    detachPet(false);
    setWorkspace(true);
    return;
  }
  detachPet(previous.detached);
  if (!previous.detached) expand(previous.expanded, true);
}
// ── Windows: the island and the app window ─────────────────────────────────────
// v0.7.4: two real windows share one page. The island is a transparent, frameless window;
// the app window (Çalışma alanı) is a normal Windows window with Windows' own frame, so
// Snap (drag to the top / sides, Win+arrows, the snap layouts on the maximize button) works.
// The page itself (chat, Slime, everything) is one WebContentsView that moves between them.
let islandWin = null,
  appWin = null,
  view = null;
const ISLAND_ONLY = new Set(['setIgnoreMouseEvents', 'setOpacity', 'setAlwaysOnTop', 'setSkipTaskbar', 'setShape']);
const RESIZING = new Set(['setBounds', 'setSize', 'setContentSize', 'setContentBounds']);
function activeWindow() {
  return workspace && appWin && !appWin.isDestroyed() ? appWin : islandWin;
}
/** The page fills the window it is in. */
function fitView(w = activeWindow()) {
  if (!view || !w || w.isDestroyed() || view.webContents.isDestroyed()) return;
  const [width, height] = w.getContentSize();
  view.setBounds({ x: 0, y: 0, width, height });
}
/** `win` stays the one object the rest of this file talks to: window calls go to the window
 *  that is showing the page, `win.webContents` is the page. */
function windowFacade() {
  return new Proxy(
    {},
    {
      get(_, key) {
        if (key === 'webContents') return view.webContents;
        if (key === 'native') return activeWindow();
        if (key === 'loadURL') return (url) => view.webContents.loadURL(url);
        if (key === 'isDestroyed')
          return () => !islandWin || islandWin.isDestroyed() || !view || view.webContents.isDestroyed();
        if (key === 'setIcon')
          return (image) => {
            for (const w of [islandWin, appWin]) if (w && !w.isDestroyed()) w.setIcon(image);
            if (appWin && !appWin.isDestroyed()) setImmediate(() => taskbarIcon(appWin));
          };
        if (key === 'on' || key === 'once') return islandWin[key].bind(islandWin);
        const w = ISLAND_ONLY.has(key) ? islandWin : activeWindow();
        const value = w[key];
        if (typeof value !== 'function') return value;
        if (RESIZING.has(key))
          return (...args) => {
            const result = value.apply(w, args);
            if (view && w === activeWindow()) fitView(w);
            return result;
          };
        return value.bind(w);
      },
    },
  );
}
function moveView(to) {
  for (const w of [islandWin, appWin])
    if (w && !w.isDestroyed() && w !== to) {
      try {
        w.contentView.removeChildView(view);
      } catch {}
    }
  to.contentView.addChildView(view);
  fitView(to);
}
// v0.7.6: the taskbar showed a blank program icon for the app window. The window gets the
// Slime icon as an image and Windows gets the app id + the .ico path for its taskbar button.
const { APP_ID, launcher, iconResource, registerShortcuts, cleanOldHosts } = require('./core/windows-identity.cjs');
const clip = require('./core/clipboard.cjs');
let registeredTaskbarIcon = '';
function taskbarIcon(w) {
  if (!w || w.isDestroyed()) return;
  const saved = path.join(app.getPath('userData'), 'app-icon.png');
  const image = nativeImage.createFromPath(fs.existsSync(saved) ? saved : path.join(root, 'dist/icon.png'));
  if (!image.isEmpty()) w.setIcon(image);
  if (process.platform !== 'win32' || typeof w.setAppDetails !== 'function') return;
  const ico = iconResource(root);
  const entry = launcher(root);
  if (!demo && registeredTaskbarIcon !== ico) {
    try { registerShortcuts({ app, shell, root, icon: ico }); registeredTaskbarIcon = ico; }
    catch (error) { console.warn('Charles taskbar identity:', error.message); }
  }
  try {
    w.setAppDetails({
      appId: APP_ID,
      appIconPath: ico,
      appIconIndex: 0,
      relaunchCommand: `"${entry.target}"${entry.args ? " " + entry.args : ""}`,
      relaunchDisplayName: 'Charles',
    });
  } catch (error) { console.warn('Charles window icon:', error.message); }
}
function createAppWindow() {
  if (!demo && !registeredTaskbarIcon) {
    const ico = iconResource(root);
    try { registerShortcuts({ app, shell, root, icon: ico }); registeredTaskbarIcon = ico; }
    catch (error) { console.warn('Charles taskbar identity:', error.message); }
  }
  if (appWin && !appWin.isDestroyed()) return appWin;
  appWin = new BaseWindow({
    show: false,
    width: 1480,
    height: 940,
    // v1.1.0: small enough for every Snap layout (a third of a 1920 px screen is 640 px; Windows leaves
    // a window out of a layout and out of Snap Assist when its minimum does not fit the zone)
    minWidth: 480,
    minHeight: 360,
    title: 'Charles',
    icon: path.join(root, 'dist/icon.png'),
    backgroundColor: '#101010',
    // Windows paints these buttons separately. Match --pn-sidebar even on inactive windows.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#101010', symbolColor: '#ececec', height: 36 },
  });
  taskbarIcon(appWin);
  // v0.7.6: Windows sometimes drops a frameless-caption window's icon until it is shown
  appWin.on('show', () => taskbarIcon(appWin));
  appWin.on('resize', () => {
    if (activeWindow() === appWin) fitView(appWin);
  });
  for (const ev of ['maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen'])
    appWin.on(ev, () => {
      fitView(appWin);
      sendWorkspace();
    });
  appWin.on('focus', () => {
    attention.clear();
    taskbarIcon(appWin);
    keepAppWindowOrdinary();
    if (activeWindow() === appWin && view && !view.webContents.isDestroyed()) view.webContents.focus();
  });
  appWin.on('blur', keepAppWindowOrdinary);
  for(const event of ['blur','hide','minimize','closed']) appWin.on(event,()=>{
    nativePress=null;
    if(event==='hide'||event==='closed')titleArea=null;
    if (wsDrag || nativeMoveIdle || nativeSizing) {
      nativeSizing = false;
      clearInterval(wsDrag);
      wsDrag = null;
      wsDragMoved = false;
      clearTimeout(nativeMoveIdle);
      nativeMoveIdle = null;
      notifyWorkspaceDrag(false);
    }
  });
  let saveWsTimer = null;
  let bubblePlaceTimer = null;
  let nativeMoveIdle = null;
  // Keep the renderer in its low-redraw mode for the native gesture, even
  // when the pointer pauses on the Snap Bar. No per-move IPC or timers.
  let nativeSizing = false;
  if (process.platform === 'win32' && typeof appWin.hookWindowMessage === 'function') {
    appWin.hookWindowMessage(0x0231, () => { // WM_ENTERSIZEMOVE
      nativeSizing = true;
      clearTimeout(nativeMoveIdle);
      nativeMoveIdle = null;
      notifyWorkspaceDrag(true);
    });
    appWin.hookWindowMessage(0x0232, () => { // WM_EXITSIZEMOVE
      nativeSizing = false;
      notifyWorkspaceDrag(false);
      scheduleSaveWorkspace();
    });
  }
  appWin.on('will-move', () => {
    if (nativeSizing) return;
    if (!nativeMoveIdle) notifyWorkspaceDrag(true);
    clearTimeout(nativeMoveIdle);
    nativeMoveIdle = setTimeout(() => {
      nativeMoveIdle = null;
      notifyWorkspaceDrag(false);
    }, 180);
  });
  const scheduleSaveWorkspace = () => {
    if (wsDrag || nativeSizing) return;
    clearTimeout(saveWsTimer);
    saveWsTimer = setTimeout(() => {
      saveWsTimer = null;
      if (!wsDrag && !nativeSizing) saveWorkspace();
    }, 350);
  };
  const scheduleBubblePlace = () => {
    if (!mailBubble?.items?.length) return;
    if (bubblePlaceTimer) return;
    bubblePlaceTimer = setTimeout(() => {
      bubblePlaceTimer = null;
      mailBubble?.place();
    }, 50);
  };
  appWin.on('moved', scheduleSaveWorkspace);
  appWin.on('resized', scheduleSaveWorkspace);
  // v0.9.18: notification cards stay in the corner of the app window (throttled on move/resize so dragging stays silky smooth)
  for (const ev of ['moved', 'resized']) appWin.on(ev, scheduleBubblePlace);
  for (const ev of ['minimize', 'restore', 'maximize', 'unmaximize']) appWin.on(ev, () => mailBubble?.place());
  // the caption ×, Alt+F4 and the taskbar's "Close window": back to the island, never quit
  appWin.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    setWorkspace(false);
  });
  appWin.on('closed', () => {
    appWin = null;
  });
  return appWin;
}
/**
 * v1.1.0: the app window is an ordinary window: never in the always-on-top band. It sometimes ended up
 * there (a browser tab dragged over it went under it, and Snap Assist left it out): the helper put
 * Charles' windows right under a full-screen window in front, and a window placed after a topmost window
 * becomes topmost itself. The helper no longer does that (CharlesHelper.cs Below) and no longer touches
 * the app window, and this takes the window out of the band again should anything else put it there.
 * HWND_NOTOPMOST does nothing to a window that is not topmost, so it is safe to call often.
 */
function keepAppWindowOrdinary() {
  if (!appWin || appWin.isDestroyed()) return;
  try {
    appWin.setAlwaysOnTop(false);
  } catch {}
}
function workspaceArea() {
  const b = (workspace && appWin && !appWin.isDestroyed() ? appWin : islandWin).getBounds();
  return screen.getDisplayNearestPoint({
    x: Math.round(b.x + b.width / 2),
    y: Math.round(b.y + Math.min(b.height, 200) / 2),
  }).workArea;
}
function saveWorkspace() {
  if (!workspace || !v2 || !appWin || appWin.isDestroyed()) return;
  v2.data.workspace = {
    maximized: appWin.isMaximized(),
    bounds: appWin.isMaximized() ? appWin.getNormalBounds() : appWin.getBounds(),
  };
  // v0.8.8: saving the window size must never stop the switch back to the island (a failed
  // write left the island page inside the big window)
  try {
    v2.save();
  } catch (e) {
    perfLog?.('workspace save failed', e.code || e.message);
  }
}
/**
 * v0.8.8: makes the windows match `workspace` again — the page in the right window, the other
 * window hidden. Switching while the main process was busy (a long chat being saved) sometimes
 * left the island page in the big window, or the big window empty.
 */
function syncWindows() {
  if (!view || view.webContents.isDestroyed() || !islandWin || islandWin.isDestroyed()) return;
  const target = activeWindow();
  const other = target === appWin ? islandWin : appWin;
  if (!target.contentView.children.includes(view)) moveView(target);
  else fitView(target);
  if (other && !other.isDestroyed() && other.isVisible()) other.hide();
  if (!target.isVisible() && !(target === islandWin && (hidden || detached))) target.show();
}
function checkWindowsSoon() {
  for (const ms of [250, 900]) setTimeout(() => syncWindows(), ms);
}
function sendWorkspace() {
  if (win && !win.isDestroyed())
    win.webContents.send('ui-workspace', {
      on: !!workspace,
      maximized: !!(workspace && appWin && !appWin.isDestroyed() && appWin.isMaximized()),
      native: true,
    });
}
/** Leaves the app window without the island coming back (the plugin guide takes over). */
function leaveWorkspaceQuietly() {
  if (!workspace) return;
  saveWorkspace();
  workspace = null;
  moveView(islandWin);
  if (appWin && !appWin.isDestroyed()) appWin.hide();
  sendWorkspace();
}
function setWorkspace(on) {
  on = !!on;
  if (!win || win.isDestroyed()) return false;
  if (on === !!workspace) {
    if (on && appWin && !appWin.isDestroyed()) {
      if (appWin.isMinimized()) appWin.restore();
      appWin.show();
      appWin.focus();
    }
    return on;
  }
  const { workspaceBounds } = require('./core/workspace.cjs');
  if (on) {
    if (pluginGuide) endPluginGuide();
    if (!petOut) stopPetPhysics();
    petDrag = null;
    if (detached) {
      detached = false;
      win.webContents.send('ui-desktop-pet', false);
    }
    hidden = false;
    expanded = true;
    closeWhatsAppPanel();
    clearTimeout(blurTimer);
    clearTimeout(layoutTimer);
    layoutTarget = layoutPending = null;
    const area = workspaceArea();
    const restore = workspaceBounds(v2?.data.workspace, area);
    createAppWindow();
    taskbarIcon(appWin);
    appWin.setSkipTaskbar(false);
    if (!demo && agent?.providers?.auth?.gemini) void agent.providers.usage(true).then(() => {
      if (win && !win.isDestroyed()) win.webContents.send('agent-event', {type:'usage-changed',provider:'gemini'});
    }).catch(() => {});
    workspace = { maximized: false };
    clearInterval(petTopTimer);
    appWin.setBounds(restore);
    moveView(appWin);
    win.webContents.send('ui-hidden', false);
    win.webContents.send('ui-expanded', true);
    if (v2?.data.workspace?.maximized) appWin.maximize();
    keepAppWindowOrdinary();
    appWin.show();
    appWin.focus();
    islandWin.hide();
    sendWorkspace();
    checkWindowsSoon();
    mailBubble?.place();
    mailBubble?.raise();
  } else {
    saveWorkspace();
    workspace = null;
    moveView(islandWin);
    if (appWin && !appWin.isDestroyed()) {
      appWin.hide();
      appWin.setSkipTaskbar(true);
    }
    applyTopmost();
    sendWorkspace();
    // back to the island without a size animation from the big window, then make sure it is
    // shown and on top
    visibleBounds = null;
    layoutTarget = layoutPending = null;
    hidden = false;
    expanded = true;
    lastInside = Date.now();
    islandWin.setIgnoreMouseEvents(false);
    ignoringPointer = false;
    position(false);
    islandWin.setOpacity(1);
    islandWin.show();
    islandWin.moveTop();
    islandWin.focus();
    setTimeout(() => {
      if (workspace || !islandWin || islandWin.isDestroyed()) return;
      position(false);
      if (!islandWin.isVisible()) islandWin.show();
      fitView(islandWin);
    }, 350);
    checkWindowsSoon();
  }
  return !!workspace;
}
/** v0.9.0: no taskbar button for the island and the notification cards (the app window keeps its).
 *  v1.0.4: Electron's setSkipTaskbar asks ITaskbarList (CoCreateInstance, HrInit, DeleteTab) on
 *  every call, and this ran every 4 s for every window. Now a window is asked again only after it
 *  was shown, focused or restored (when Windows can give it its button back: `islandTaskbarDue`),
 *  plus one full pass a minute (an Explorer restart forgets every DeleteTab), and nothing while a
 *  full-screen program is in front (the pass runs when it is left; see startTopGuard). */
let taskbarTimer = null;
let islandTaskbarDue = true;
let taskbarFullAt = Date.now();
function offTaskbar() {
  if (rackDragging) return;
  if (fullscreenFront) return;
  const full = Date.now() - taskbarFullAt >= 60000;
  if (full) taskbarFullAt = Date.now();
  try {
    if (full || islandTaskbarDue) {
      islandTaskbarDue = false;
      if (islandWin && !islandWin.isDestroyed()) islandWin.setSkipTaskbar(true);
    }
    if (full && !workspace && appWin && !appWin.isDestroyed() && !appWin.isVisible()) appWin.setSkipTaskbar(true);
    if (full) mailBubble?.offTaskbarAgain?.();
    else mailBubble?.offTaskbar?.();
  } catch {}
}
/** v1.0.5: one taskbar-list call (ITaskbarList DeleteTab for the island, which has no button) while a
 *  full-screen program is in front. Explorer checks again then whether the window in front fills its
 *  monitor and hides the taskbar. v1.0.4 made no such call during full screen, and the taskbar that
 *  came up as a video went full screen then stayed for good; in v1.0.3 the 4 s pass made it go after a
 *  few seconds (owner's report). It runs once right after Charles' windows went under the full-screen
 *  window and then with the 5 s guard while it lasts (startTopGuard). */
function taskbarRecheck() {
  if (rackDragging || !fullscreenFront) return;
  try {
    if (islandWin && !islandWin.isDestroyed()) islandWin.setSkipTaskbar(true);
  } catch {}
}
let titleArea=null, nativePress=null;
function titleMouse(event,mouse){
  if (!workspace || !appWin || appWin.isDestroyed()) return;
  if(nativePress && mouse.type==='mouseMove' && Array.isArray(mouse.modifiers) && !mouse.modifiers.includes('leftButtonDown')){
    // Some Chromium moves omit the modifier during capture changes. Check the
    // physical button before cancelling a legitimate press during streaming.
    const tools=process.platform==='win32' && require('./system/desktop-tools.cjs');
    if(tools?.dragHeld){
      const owner=wsDrag;
      if(!nativePress.checking){
        nativePress.checking=true;
        void tools.dragHeld().then(held=>{
          if(!nativePress || wsDrag!==owner)return;
          nativePress.checking=false;
          if(held===false){nativePress=null;stopWorkspaceDrag();}
        }).catch(()=>{if(nativePress && wsDrag===owner)nativePress.checking=false;});
      }
    } else {nativePress=null;stopWorkspaceDrag();}
    return;
  }
  if(mouse.type==='mouseUp' && nativePress){
    nativePress=null;stopWorkspaceDrag();event.preventDefault();return;
  }
  if(mouse.type!=='mouseDown'||mouse.button!=='left')return;
  nativePress=null;
  if(!titleArea || !Number.isFinite(mouse.x) || !Number.isFinite(mouse.y) || mouse.y<4 || mouse.y>=titleArea.bottom || mouse.x<titleArea.left || mouse.x>=titleArea.right)return;
  event.preventDefault();
  if(mouse.clickCount===2){workspaceWindow('maximize');return;}
  nativePress={checking:false};
  startWorkspaceDrag();
}
function workspaceWindow(action,value) {
  if (!workspace || !appWin || appWin.isDestroyed()) return null;
  if(action==='title-area'){titleArea=value;return;}
  if (action === 'minimize') appWin.minimize();
  else if (action === 'maximize') {
    if (appWin.isMaximized()) appWin.unmaximize();
    else appWin.maximize();
  } else if (action === 'bounds') return appWin.getBounds();
  else if (action === 'drag-start') startWorkspaceDrag();
  else if (action === 'drag-end') stopWorkspaceDrag();
  else if (['resize', 'resize-end'].includes(action)) return appWin.getBounds(); // Windows does these now
  else throw Error('Geçersiz pencere işlemi.');
  return appWin.getBounds();
}
// v0.9.8: the app window follows the pointer from its title bar (and the empty margins).
// Windows normally drags it through the title bar's drag region, but inside the window's
// web view that region was not always honoured: the window could be resized but not moved.
// The page only gets the press when Windows did not take it, so both never run together.
let wsDrag = null,
  wsDragMoved = false;
function notifyWorkspaceDrag(active) {
  try {
    if (typeof win !== 'undefined' && win && !win.isDestroyed()) win.webContents.send('ui-drag', Boolean(active));
  } catch {}
}
function startWorkspaceDrag(fallback = false, origin = null) {
  stopWorkspaceDrag();
  wsDragMoved = false;
  if (!appWin || appWin.isDestroyed()) return;
  const start = origin?.start || screen.getCursorScreenPoint();
  const b0 = origin?.b0 || appWin.getBounds();
  let checking=false;
  let offset = { x: start.x - b0.x, y: start.y - b0.y };
  const until = Date.now() + 60000;
  if (fallback) notifyWorkspaceDrag(true);
  wsDrag = setInterval(async () => {
    if (!appWin || appWin.isDestroyed() || !workspace || Date.now() > until) return stopWorkspaceDrag();
    let p = screen.getCursorScreenPoint();
    if (!wsDragMoved && Math.abs(p.x - start.x) + Math.abs(p.y - start.y) < 4) return; // a click
    if (!fallback && !wsDragMoved && process.platform === 'win32') {
      // Stop polling before handing control to DefWindowProc. Its move loop owns mouse-up.
      const pending = wsDrag;
      clearInterval(pending);
      let moved = false;
      try { moved = await require('./system/desktop-tools.cjs').nativeDrag(appWin); }
      catch { /* window changed or the native helper could not start, fall back below */ }
      if (wsDrag !== pending) return;
      wsDrag = null;
      if (moved || moved===null) nativePress=null;
      if (moved || moved===null || !workspace || !appWin || appWin.isDestroyed()) return;
      // If the native loop was not entered, retain the original grip, including
      // movement while waiting. A lost mouse-up outside the window ends polling.
      if(nativePress)nativePress.checking=false;
      startWorkspaceDrag(true,{start,b0});
      return;
    }
    if(fallback && process.platform==='win32'){
      // Do not move after release outside the view. At most one poll at a time.
      if (checking) return;
      const owner = wsDrag;
      checking = true;
      const held = await require('./system/desktop-tools.cjs').dragHeld().catch(() => null);
      checking = false;
      if (wsDrag !== owner) return;
      if (held === false) { nativePress = null; return stopWorkspaceDrag(); }
      p = screen.getCursorScreenPoint();
    }
    if (appWin.isMaximized()) {
      // like Windows: the restored window comes away under the pointer at the same relative spot
      const ratio = b0.width ? (start.x - b0.x) / b0.width : 0.5;
      appWin.unmaximize();
      const r = appWin.getBounds();
      offset = { x: Math.round(r.width * ratio), y: Math.min(20, start.y - b0.y) };
    }
    const cur = appWin.getBounds();
    const x = p.x - offset.x,
      y = p.y - offset.y;
    if (x !== cur.x || y !== cur.y) {
      if (typeof appWin.setPosition === 'function') appWin.setPosition(x, y);
      else appWin.setBounds({ x, y, width: cur.width, height: cur.height });
    }
    wsDragMoved = true;
  }, 8);
}
function stopWorkspaceDrag() {
  if (!wsDrag) return;
  clearInterval(wsDrag);
  wsDrag = null;
  notifyWorkspaceDrag(false);
  if (appWin && !appWin.isDestroyed()) {
    // a window let go above the top edge snaps to full screen, as with Windows' own drag
    const p = screen.getCursorScreenPoint();
    const area = screen.getDisplayNearestPoint(p).workArea;
    if (wsDragMoved && p.y <= area.y + 2) appWin.maximize();
    // v1.1.0: and against the left or right edge it takes that half, as with Windows' own drag (this
    // drag is Charles' fallback, so Windows' Snap never sees it)
    else if (wsDragMoved && (p.x <= area.x + 2 || p.x >= area.x + area.width - 3)) {
      const half = Math.round(area.width / 2);
      appWin.setBounds({ x: p.x <= area.x + 2 ? area.x : area.x + area.width - half, y: area.y, width: half, height: area.height });
    }
    if (wsDragMoved) {
      saveWorkspace();
      if (typeof mailBubble !== 'undefined') mailBubble?.place();
    }
    wsDragMoved=false;
  }
}
// v0.6.5: web search / YouTube / web address in the default browser (system/web-commands.cjs)
function openWebCommand(cmd, enOverride = null) {
  return require('./system/web-commands.cjs').openWeb(cmd, {
    openExternal: (url) => shell.openExternal(url),
    fetch: (url, options) => fetch(url, options),
    en: typeof enOverride === 'boolean' ? enOverride : !!v2?.data?.language && v2.data.language !== 'tr',
  });
}
// v0.7.2: "WhatsApp'tan Ahmet'e … mesajını at"
let waContacts = null;
function whatsappContacts() {
  if (!waContacts) {
    const { WhatsAppContacts } = require('./system/whatsapp.cjs');
    waContacts = new WhatsAppContacts(app.getPath('userData'));
  }
  return waContacts;
}
// v0.8.8: WhatsApp messages in Charles through the local gateway (app/plugins/whatsapp-live.cjs)
let waLive = null, cameraArmedUntil = 0, waMicArmedUntil = 0, waDeviceUsed = false;
/** v1.3.3: the page may open one device only in the few seconds after the user asked for it. */
function mediaAllowed(kind) {
  if (kind === 'audio') return !micBlocked() && Date.now() < Math.max(micArmedUntil, waMicArmedUntil);
  return kind === 'video' && Date.now() < cameraArmedUntil;
}
/** The WhatsApp panel is no longer on the shelf: its width and its device permits go with it. */
function forgetWhatsAppPanel() {
  shelfPanel = '';
  cameraArmedUntil = waMicArmedUntil = 0;
  waDeviceUsed = false;
}
/** Also closes it in the page (which stops its camera and recording), where no view change does so. */
function closeWhatsAppPanel() {
  const open = !!shelfPanel;
  forgetWhatsAppPanel();
  if (open && win && !win.isDestroyed()) win.webContents.send('charles-open-tool', 'home');
}
function whatsappLive() {
  if (!waLive) {
    const { WhatsAppLive } = require('./plugins/whatsapp-live.cjs');
    waLive = new WhatsAppLive({
      startedAt: charlesStartedAt,
      dir: path.join(app.getPath('userData'), 'whatsapp'),
      // v0.8.11: a photo becomes a small JPEG for the card (kept in memory only)
      thumbnail: (bytes) => {
        try {
          let img = nativeImage.createFromBuffer(bytes);
          if (img.isEmpty()) return null;
          const { width, height } = img.getSize();
          if (Math.max(width, height) > 520) img = width >= height ? img.resize({ width: 520, quality: 'good' }) : img.resize({ height: 520, quality: 'good' });
          img = require('./plugins/photo-orientation.cjs').upright(nativeImage, img, bytes);
          return 'data:image/jpeg;base64,' + img.toJPEG(82).toString('base64');
        } catch {
          return null;
        }
      },
    });
    waLive.on('state', (state) => {
      if (win && !win.isDestroyed()) win.webContents.send('whatsapp-live', state);
      if (mailBubble && mailBubble.waAutoClose !== state.autoClose) {
        mailBubble.waAutoClose = state.autoClose;
        if (mailBubble.items.some((i) => i.kind === 'whatsapp')) void mailBubble.render();
      }
      // v1.2.4: a short break in the connection ("connecting") keeps the cards: nothing would show them again
      if (!['connected', 'connecting'].includes(state.link)) for (const i of [...(mailBubble?.items || [])]) if (i.kind === 'whatsapp') mailBubble.remove(i.id);
      // v0.8.9: group messages turned off → their cards go too
      if (!state.groups) for (const i of [...(mailBubble?.items || [])]) if (i.kind === 'whatsapp' && /@(g\.us|newsletter|broadcast)$/.test(String(i.chat))) mailBubble.remove(i.id);
    });
    waLive.on('message', (m) => {
      const { update, quiet, ...item } = m;
      if (quiet || !Number.isFinite(m.at) || m.at < charlesStartedAt) return;
      mailBubble?.upsert({ id: 'wa|' + m.chat, kind: 'whatsapp', ...item, quickReplies: waLive.settings.quickReplies }, { update: !!update });
      // Slime notices: a little happy face and a sound, like a new mail
      if (!update && !quiet && !focusQuiet && win && !win.isDestroyed()) win.webContents.send('whatsapp-message', { name: m.name });
    });
    // v1.3.3: delivered / read: a bare signal for the open panel (which chat it was stays here)
    waLive.on('chat-change', () => {
      if (shelfPanel && win && !win.isDestroyed()) win.webContents.send('whatsapp-chat-change');
    });
    waLive.on('receipt', () => {
      if (shelfPanel && win && !win.isDestroyed()) win.webContents.send('whatsapp-receipt');
    });
  }
  return waLive;
}
// Chromium decodes WebP and GIF even when nativeImage only accepts PNG/JPEG.
// Only the original bytes, base64-encoded, enter this isolated world. No file or chat metadata.
async function clipboardBitmap(contents, bytes) {
  const raw = nativeImage.createFromBuffer(bytes);
  if (!raw.isEmpty()) return require('./plugins/photo-orientation.cjs').upright(nativeImage, raw, bytes);
  const type = require('./plugins/whatsapp-live.cjs').photoType(bytes);
  if (!['image/webp', 'image/gif'].includes(type)) return raw;
  const png = await contents.executeJavaScriptInIsolatedWorld(133, [{ code: `
    (async () => {
      const img = new Image();
      // A never-shown island may have no animation frames for decode() to finish.
      const loaded = new Promise(resolve => {
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
      });
      img.src = "data:${type};base64,${bytes.toString('base64')}";
      if (!await loaded || img.naturalWidth * img.naturalHeight > 25000000) return null;
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      return canvas.toDataURL('image/png').split(',')[1];
    })()
  ` }]);
  return png ? nativeImage.createFromBuffer(Buffer.from(png, 'base64')) : raw;
}

async function copyWhatsAppImage(live, args) {
  const generation = live.photoGeneration;
  const bytes = await require('./plugins/whatsapp-panel.cjs').imageBytes(live, args);
  const image = await clipboardBitmap(win.webContents, bytes);
  if (live.link !== 'connected' || live.photoGeneration !== generation) throw Error('Görsel kopyalanamadı.');
  if (image.isEmpty()) throw Error('Görsel kopyalanamadı.');
  await clip.writePicture(clipboard, require('electron').ClipboardItem, image.toPNG());
  return true;
}

async function whatsAppSaveMenu(live, args, parent) {
  const generation = live.photoGeneration;
  const say = (text) => noticeText.say(v2?.data?.language, text);
  const chosen = await new Promise(resolve => {
    const items = [];
    if (args.photo) items.push({ label: say('Görüntüyü kopyala'), click: () => resolve('copy') });
    items.push({ label: say(args.photo ? 'Görüntüyü farklı kaydet…' : 'Farklı kaydet…'), click: () => resolve('save') });
    Menu.buildFromTemplate(items).popup({ window: parent, callback: () => setImmediate(() => resolve(false)) });
  });
  if (!chosen || generation !== live.photoGeneration) return false;
  if (chosen === 'copy') return copyWhatsAppImage(live, args);
  return saveWhatsAppAttachment(live, args, parent);
}

async function saveWhatsAppAttachment(live, args, parent) {
  const title = noticeText.say(v2?.data?.language, 'Farklı kaydet…');
  return require('./plugins/whatsapp-panel.cjs').saveMedia(live, args, async (name) => {
    if (!parent || parent.isDestroyed()) return null;
    const seq = beginDialog();
    try {
      const r = await dialog.showSaveDialog(parent, { title, defaultPath: path.join(app.getPath('downloads'), name) });
      return r.canceled ? null : r.filePath;
    } finally {
      endDialog(seq, parent === win?.native);
    }
  });
}

/** Actions of the WhatsApp card under the island (public/bubble.js). */
async function whatsappBubbleAction(action, args) {
  if (action === 'dismiss-all') {
    for (const i of [...(mailBubble?.items || [])]) if (i.kind === 'whatsapp') mailBubble.dismiss(i.id);
    return true;
  }
  const live = whatsappLive();
  const chat = String(args.chat || '');
  if (action === 'expire') {
    const item = mailBubble?.items.find((i) => i.kind === 'whatsapp' && i.chat === chat);
    // A newer message may have arrived between the page's timeout and this IPC.
    if (live.settings.autoClose && item && item.last === args.last) mailBubble.dismiss(item.id);
    return true;
  }
  if (['saveMenu', 'playVideo', 'videoImage'].includes(action)) {
    const parent = mailBubble?.window;
    if (!parent || parent.isDestroyed() || !mailBubble.items.some(i => i.kind === 'whatsapp' && i.chat === chat)) return false;
    if (action !== 'saveMenu') return require('./plugins/whatsapp-panel.cjs').panelAction(live, action, { chat, id: args.id, image: args.image });
    return whatsAppSaveMenu(live, { chat, id: args.id, photo: args.photo }, parent);
  }
  if (action === 'conversation') return live.conversation(chat);
  if (action === 'read') {
    await live.markRead(chat);
    return true;
  }
  if (action === 'reply') {
    // the user pressed send (or a quick reply) on the card: an explicit command
    const r = await live.reply(chat, String(args.text || ''));
    mailBubble?.upsert({ ...(mailBubble.items.find((i) => i.id === 'wa|' + chat) || {}), id: 'wa|' + chat, kind: 'whatsapp', unread: 0, replied: String(args.text || '').slice(0, 300) }, { update: true });
    return r;
  }
  if (action === 'open') {
    const item = mailBubble?.items.find(i => i.kind === 'whatsapp' && i.chat === chat);
    if (!item) throw Error('WhatsApp bildirimi artık etkin değil.');
    if (workspace) setWorkspace(false);
    expand(true, true, false);
    win.webContents.send('charles-open-tool', { tool:'whatsapp', chat, compact:false });
    if (!args.keepDraft && mailBubble?.items.find(i => i.id === item.id)?.last === item.last) mailBubble.dismiss(item.id);
    return true;
  }
  throw Error('Bilinmeyen WhatsApp işlemi.');
}
function sendWhatsAppCommand(cmd, enOverride = null) {
  const wa = require('./system/whatsapp.cjs');
  const en = typeof enOverride === 'boolean' ? enOverride : !!v2?.data?.language && v2.data.language !== 'tr';
  // v0.8.8: linked in Charles and the person is saved → straight through the gateway
  if (waLive?.link === 'connected' && cmd.to && whatsappContacts().read().autoSend) {
    const contact = whatsappContacts().find(cmd.to);
    if (contact)
      return waLive.sendTo(contact.phone, cmd.message).then(() =>
        en
          ? `Sent on WhatsApp to **${contact.name}**: “${cmd.message}”`
          : `WhatsApp’ta **${contact.name}** kişisine gönderildi: “${cmd.message}”`,
      );
  }
  return wa.sendWhatsApp(cmd, {
    contacts: whatsappContacts(),
    openExternal: (url) => shell.openExternal(url),
    automate: (cfg) => wa.automateWhatsApp(cfg, { clipboard, log: (...a) => perfLog?.(...a) }),
    en,
  });
}
/** v0.9.18: what the notification cards stand next to. */
function bubbleAnchor() {
  if (workspace) {
    const open = appWin && !appWin.isDestroyed() && appWin.isVisible() && !appWin.isMinimized();
    return { ...(open ? appWin.getBounds() : screen.getPrimaryDisplay().workArea), corner: true };
  }
  return detached ? win.getBounds() : visibleBounds || win.getBounds();
}
function placePet(point) {
  const { petBounds } = require('./core/desktop-pet.cjs');
  const display = screen.getDisplayNearestPoint(point);
  const rect = petBounds(point, display.workArea);
  petPosition = { x: rect.x, y: rect.y };
  if (petOut) {
    // with its size each time: setPosition alone grows the window on a scaled screen
    if (petWin && !petWin.isDestroyed()) petWin.setBounds(rect);
    return;
  }
  const previous = win.getBounds();
  if (previous.width !== rect.width || previous.height !== rect.height) win.setBounds(rect);
  else if (previous.x !== rect.x || previous.y !== rect.y) win.setPosition(rect.x + 0, rect.y + 0, false);
  visibleBounds = rect;
  mailBubble?.place();
}
function startPetOut() {
  if (petOut) return;
  petOut = true;
  petHover = true;
  win.webContents.send('ui-pet-out', true);
  // window.open needs a user gesture and the drag's press may no longer count as one when this
  // message arrives: without the gesture the window never opened and Charles only vanished
  win.webContents
    .executeJavaScript('window.charlesPetOpen?.()', true)
    .then((opened) => {
      if (!opened) endPetOut();
    })
    .catch(() => endPetOut());
}
function endPetOut() {
  if (!petOut) return;
  petOut = false;
  clearInterval(petFlight);
  petFlight = null;
  stopPetPhysics();
  if (petDrag) petDrag = null;
  const w = petWin;
  petWin = null;
  win.webContents.send('ui-pet-out', false);
  if (w && !w.isDestroyed()) w.destroy();
}
/** The window that page opens for him (public/pet.html). */
function petWindowOpened(w) {
  petWin = w;
  w.setMenu?.(null);
  w.setSkipTaskbar(true);
  w.setAlwaysOnTop(!fullscreenOther, 'screen-saver');
  w.on('closed', () => {
    if (petWin === w) endPetOut();
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const { PET_SIZE } = require('./core/desktop-pet.cjs');
  w.setContentSize(PET_SIZE, PET_SIZE);
  placePet(petPosition || screen.getCursorScreenPoint());
  w.showInactive();
  applyTopmost();
}
const petWindowOptions = () => {
  const { PET_SIZE } = require('./core/desktop-pet.cjs');
  return {
    width: PET_SIZE,
    height: PET_SIZE,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false, // a click on him leaves the focus (and the open panel) where it is
    show: false,
    backgroundColor: '#00000000',
    title: 'Charles',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  };
};
/** v0.9.19: a short flight to `to` in his own window, then `done`. */
function flyPet(to, done) {
  clearInterval(petFlight);
  petFlight = null;
  if (!petOut || !petWin || petWin.isDestroyed()) return done();
  const from = petWin.getBounds();
  const started = Date.now();
  const MS = 220;
  petFlight = setInterval(() => {
    if (!petOut || !petWin || petWin.isDestroyed()) {
      clearInterval(petFlight);
      petFlight = null;
      return;
    }
    const k = Math.min(1, (Date.now() - started) / MS);
    const e = 1 - (1 - k) ** 3;
    petWin.setBounds({ x: Math.round(from.x + (to.x - from.x) * e), y: Math.round(from.y + (to.y - from.y) * e), width: from.width, height: from.height });
    if (k < 1) return;
    clearInterval(petFlight);
    petFlight = null;
    done();
  }, 16);
}
/**
 * v0.9.19: Charles goes back to where this drag took him from, without asking for anything to be
 * read: his place on the panel or island, or the spot on the desktop he was left at before.
 */
function sendPetBack(origin) {
  petPosition = origin.spot || origin.position;
  if (petPosition) {
    v2.data.petPosition = petPosition;
    v2.save();
  }
  if (origin.spot) return petOut ? flyPet(origin.spot, () => {}) : detached && placePet(origin.spot);
  if (detached) return detachPet(false);
  if (!petOut) return;
  if (workspace || !visibleBounds) return endPetOut();
  const { PET_SIZE } = require('./core/desktop-pet.cjs');
  flyPet({ x: Math.round(visibleBounds.x + visibleBounds.width / 2 - PET_SIZE / 2), y: Math.round(visibleBounds.y) }, endPetOut);
}
/** The chat opens with the card; Charles stays out of the panel if he is not going home. */
function showContentCard(value) {
  if (detached) {
    detached = false;
    win.webContents.send('ui-desktop-pet', false);
    startPetOut();
  }
  if (!workspace) expand(true, true);
  win.webContents.send('content-context', value);
}
/**
 * v0.9.18: Charles was dropped on a window: read it, then show the card in the chat.
 * v0.9.19: `drag` is the drag that brought him here: when the reading is over he goes back, unless
 * he was picked up again meanwhile (a late answer never pulls him out of the user's hand).
 */
async function readDropped(target, pick = -1, drag = null) {
  contentTarget = target;
  const run = ++contentRun;
  win.webContents.send('content-reading', true);
  let value;
  try {
    // before the panel takes the focus: the check for an open password field looks at that window
    const r = await contentDrop.read(target, pick);
    value = r.error || r.candidates ? r : contentAttachment(r);
  } catch (e) {
    value = { error: e.message };
  }
  if (run !== contentRun) return; // a newer drop took over; its card is the one that counts
  win.webContents.send('content-reading', false);
  finishDrop(value, drag);
}
function finishDrop(value, drag) {
  if (petDrag) {
    // in the user's hand: the card waits for the release (expand() would end the drag)
    contentWaiting = value;
    return;
  }
  if (drag && drag.id === petDragId) sendPetBack(drag.origin);
  showContentCard(value);
}
function contentAttachment(r) {
  const { target, text, image, file: saved, ...card } = r;
  // a saved Word or PowerPoint file goes through the same readers as a file added to the chat
  if (saved) return { ...card, item: extrasAttachment(saved) };
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'charles-content-'));
  const safe = String(r.title || r.app).replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 60);
  const file = image || path.join(dir, 'Okunan içerik - ' + (safe || r.app) + '.txt');
  try {
    if (!image)
      fs.writeFileSync(file, [`Kaynak: ${r.app} (${r.kind})`, `Başlık: ${r.title || '-'}`, `Kapsam: ${r.scopeLabel}`, '', require('./core/untrusted.cjs').defuse(text, 120000)].join('\n'), 'utf8');
    return { ...card, item: extrasAttachment(file) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    if (image) fs.rmSync(image, { force: true });
  }
}
// v0.6.2 jelly physics: throwing, bouncing, sticking (app/core/pet-physics.cjs).
let petPhysics = null,
  petPhysicsTimer = null;
function physics() {
  if (petPhysics) return petPhysics;
  const { PetPhysics, toInt } = require('./core/pet-physics.cjs');
  const { PET_SIZE, PET_PAD } = require('./core/desktop-pet.cjs');
  petPhysics = new PetPhysics({
    pad: PET_PAD,
    size: () => PET_SIZE,
    area: () =>
      screen.getDisplayNearestPoint({
        x: Math.round(petPhysics.x + PET_SIZE / 2),
        y: Math.round(petPhysics.y + PET_SIZE / 2),
      }).workArea,
    move: (x, y) => {
      const target = petOut ? petWin : win;
      if (!target || target.isDestroyed() || !(detached || petOut)) return;
      x = toInt(x);
      y = toInt(y);
      try {
        if (petOut) target.setBounds({ x, y, width: PET_SIZE, height: PET_SIZE });
        else target.setPosition(x, y, false);
      } catch {
        petPhysics?.stop();
        return;
      }
      petPosition = { x, y };
      if (petOut) return;
      visibleBounds = { x, y, width: PET_SIZE, height: PET_SIZE };
      mailBubble?.place();
    },
    emit: (event) => {
      if (win && !win.isDestroyed()) win.webContents.send('pet-physics', event);
    },
  });
  return petPhysics;
}
function stopPetPhysics() {
  clearInterval(petPhysicsTimer);
  petPhysicsTimer = null;
  petPhysics?.stop();
}
function releasePet(samples) {
  if (!(detached || petOut) || !petPosition) return;
  const p = physics();
  if (p.release(petPosition.x, petPosition.y, samples) !== 'fly') return;
  let last = Date.now();
  clearInterval(petPhysicsTimer);
  petPhysicsTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!(detached || petOut) || !p.step(dt)) {
      clearInterval(petPhysicsTimer);
      petPhysicsTimer = null;
      if (petPosition) {
        v2.data.petPosition = petPosition;
        v2.save();
      }
    }
  }, 16);
}
function movePetDrag(point) {
  if (!petDrag || pluginGuide) return;
  // pointer samples for the throw velocity (window position over time)
  petDrag.samples.push({
    t: Date.now(),
    x: point.x - petDrag.offset.x,
    y: point.y - petDrag.offset.y,
  });
  if (petDrag.samples.length > 12) petDrag.samples.shift();
  if (!petDrag.moved && Math.hypot(point.x - petDrag.start.x, point.y - petDrag.start.y) > 6) {
    petDrag.moved = true;
    if (!detached && !petOut) {
      petPosition = { x: point.x - petDrag.offset.x, y: point.y - petDrag.offset.y };
      // v0.9.18: an open panel stays open; he leaves it and his place stays empty
      if (workspace || (expanded && !hidden)) startPetOut();
      else detachPet(true);
    }
  }
  if (petDrag.moved) {
    placePet({ x: point.x - petDrag.offset.x, y: point.y - petDrag.offset.y });
    contentDrop?.move(point);
    if (ignoringPointer && !petOut) {
      win.setIgnoreMouseEvents(false);
      ignoringPointer = false;
    }
  }
}
function detachPet(value) {
  if (pluginGuide || workspace) return detached;
  if (!value) stopPetPhysics();
  detached = !!value;
  hidden = false;
  expanded = false;
  closeWhatsAppPanel();
  clearTimeout(layoutTimer);
  layoutPending = layoutTarget = null;
  win.webContents.send('ui-desktop-pet', detached);
  win.webContents.send('ui-hidden', false);
  win.webContents.send('ui-expanded', false);
  const { PET_SIZE } = require('./core/desktop-pet.cjs');
  applyTopmost();
  if (detached) {
    placePet(petPosition || screen.getCursorScreenPoint());
    win.moveTop();
    win.webContents.send('ui-layout-done', { id: ++layoutId, width: PET_SIZE, height: PET_SIZE });
  } else position(false);
  return detached;
}
// Desktop Slime and a pinned panel must stay above every other window, also after other
// apps (some of them always-on-top themselves) are activated.
// v0.9.6: the island too stays above every window — unless another app covers its whole
// screen (a game, a video, a presentation); then it steps back until that app is left.
// v1.0.0 (taskbar): `fullscreenOther` is a full-screen program in front on a display that holds a
// Charles window (the island steps back, cards wait, drawing pauses); with full screen only on another
// display the island stays on top there. `fullscreenFront` is any full-screen program in front, on any
// display: taking the foreground from it (focus, flashes, toasts) waits.
let fullscreenOther = false;
let fullscreenFront = false;
/**
 * v1.0.5: the island's always-on-top level. It was "floating", and on Windows Electron puts a window of the
 * levels "floating", "torn-off-menu", "modal-panel", "main-menu" and "status" right under the taskbar
 * (SetWindowPos(window, Shell_TrayWnd)) on every setAlwaysOnTop and every time it is activated. While
 * Windows keeps the taskbar out of the topmost band (it does so for a full-screen program), that move
 * took the island out of the topmost band too: it fell behind other windows (Charles "not visible"),
 * the 5 s guard found it not on top and put it back, and the island and the taskbar's neighbourhood were
 * reordered every few seconds (seen in a window trace on the owner's PC, 2026-11-25). "pop-up-menu" is
 * the same topmost band without that move (as the Download card uses).
 */
const ISLAND_LEVEL = 'pop-up-menu';
const fullscreenGate = require('./core/fullscreen-gate.cjs').createGate(() => fullscreenFront);
/** v1.0.0 (bughunt): a reminder answered (card closed, reminder deleted) while a full-screen
 *  program held its alert: what waited for it (panel, toast, flash) no longer runs afterwards. */
function dropReminderAlert(id) {
  if (!id) return;
  for (const key of ['open:reminder:', 'toast:reminder:', 'flash:reminder:']) fullscreenGate.drop(key + id);
}
/** v1.0.0 (taskbar): the displays that hold a visible Charles window.
 *  v1.0.6: and of the island or desktop Slime hidden for a full-screen program (stepAsideForFullscreen).
 *  Without them the full-screen program was no longer on "Charles' display" once the island was
 *  hidden: the island came back over it, the next report hid it again, every five seconds
 *  (logs/windows.log on the owner's PC), and the cards went off and on screen with it. */
function charlesDisplays() {
  const { screen } = require('electron');
  const boxes = [];
  const windows = [
    [islandWin, islandHiddenForFullscreen],
    [workspace ? appWin : null, false],
    [petOut ? petWin : null, petHiddenForFullscreen],
  ];
  for (const [w, hiddenForFullscreen] of windows)
    if (w && !w.isDestroyed() && (w.isVisible() || hiddenForFullscreen)) boxes.push(w.getBounds());
  const cards = mailBubble?.box?.();
  if (cards) boxes.push(cards);
  return new Set(boxes.map((b) => screen.getDisplayMatching(b).id));
}
/** v1.0.0 (taskbar): the display of a monitor the helper names in physical pixels. */
function displayOfMonitor(mon) {
  const { screen } = require('electron');
  const px = { x: mon[0], y: mon[1], width: mon[2] - mon[0], height: mon[3] - mon[1] };
  return screen.getDisplayMatching(screen.screenToDipRect ? screen.screenToDipRect(null, px) : px).id;
}
// v1.0.0 (perffix): an older helper says only that the window in front fills its monitor, not which
// one. With one display that covers Charles; with several, the full-screen program is taken to be on
// the display under the pointer (a game holds it there), and Charles is covered only when his window
// (island, app window or desktop Slime) is on that display. Asked only when the state changes.
function fullscreenCoversCharles() {
  const { screen } = require('electron');
  if (screen.getAllDisplays().length < 2) return true;
  const there = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
  // v1.0.6: a window hidden for the full-screen program still counts (see charlesDisplays)
  return [
    [win, islandHiddenForFullscreen],
    [petOut ? petWin : null, petHiddenForFullscreen],
  ].some(([w, hidden]) => w && !w.isDestroyed() && (w.isVisible() || hidden) && screen.getDisplayMatching(w.getBounds()).id === there);
}
function raisePet() {
  if (!petWin || petWin.isDestroyed()) return;
  petWin.setAlwaysOnTop(!fullscreenOther, 'screen-saver');
  if (!fullscreenOther) petWin.moveTop();
}
function applyTopmost() {
  if (!win || win.isDestroyed() || rackDragging) return;
  raisePet();
  if (workspace || fullscreenOther) {
    clearInterval(petTopTimer);
    win.setAlwaysOnTop(false);
    return;
  }
  const strong = detached || panelPinned || petOut;
  win.setAlwaysOnTop(true, detached || panelPinned ? 'screen-saver' : ISLAND_LEVEL);
  clearInterval(petTopTimer);
  win.moveTop();
  mailBubble?.raise();
  dictation?.raise();
  raisePet();
  if (strong) {
    petTopTimer = setInterval(() => {
      if ((detached || panelPinned || petOut) && !fullscreenOther && !rackDragging && !win.isDestroyed()) {
        win.moveTop();
        mailBubble?.raise();
        dictation?.raise();
        raisePet();
      }
    }, 2500);
  }
}
// v0.9.6: watches the foreground window (Windows). A newly activated app may put itself above
// the island (or Windows may drop the island's topmost flag): the island is raised again; a
// full-screen app makes it step back. v0.9.20: the helper reports each change as it happens; the
// slow timer only looks at the topmost flag, which no event reports.
let topGuard = null,
  topForeground = null,
  lastForegroundWindow = 0;
// v0.9.19: the guard and the usage statistics each kept a PowerShell for the same question
let sharedForeground = null;
function foregroundReader() {
  return (sharedForeground ||= new (require('./system/foreground.cjs').Foreground)());
}
/**
 * v1.0.1 (taskbar): Charles' visible windows on the full-screen program's display go right under
 * it. Leaving the always-on-top band (setAlwaysOnTop(false), Windows' HWND_NOTOPMOST) puts a window
 * at the top of the normal band, so the island (or desktop Slime) landed over the video that had
 * just gone full screen, and Windows kept the taskbar up over the video until something else changed
 * the order: a few seconds with a browser that raises itself again, the whole film with VLC. The
 * helper moves only Charles' own windows, without activating them, and only while the window in
 * front covers its monitor (CharlesHelper.cs Below).
 */
function visibleWindowHandles() {
  const handles = [];
  for (const w of require('electron').BaseWindow.getAllWindows()) {
    try {
      // v1.1.0: not the app window: an ordinary window is already under the full-screen one in front
      if (w === appWin) continue;
      if (!w.isDestroyed() && w.isVisible()) handles.push(w.getNativeWindowHandle().readBigUInt64LE(0).toString());
    } catch {}
  }
  return handles;
}
function registerCharlesWindows() {
  if (!topForeground) return;
  const handles = visibleWindowHandles();
  if (handles.length) topForeground.register?.(process.pid, handles);
}
/**
 * v1.0.5: while a full-screen program is in front on the island's display, the island (and Charles
 * outside the panel) are hidden, not only put under it, and shown again (without activation) when it is
 * left. With Charles closed the taskbar always went over a full-screen video at once; with the island
 * still there, lowered under the video, it sometimes stayed (owner's report, also after the v1.0.5 first
 * build). Hidden, Charles leaves that display exactly as if it were not running, and the helper has no
 * Charles window left to move (so it no longer touches the full-screen window's order either). The app
 * window is an ordinary window and stays. Hiding a window that is not the active one moves no focus.
 */
let islandHiddenForFullscreen = false;
let petHiddenForFullscreen = false;
function stepAsideForFullscreen(on) {
  try {
    if (on) {
      if (!workspace && islandWin && !islandWin.isDestroyed() && islandWin.isVisible()) {
        islandWin.hide();
        islandHiddenForFullscreen = true;
      }
      if (petOut && petWin && !petWin.isDestroyed() && petWin.isVisible()) {
        petWin.hide();
        petHiddenForFullscreen = true;
      }
      return;
    }
    if (islandHiddenForFullscreen && !workspace && islandWin && !islandWin.isDestroyed() && !islandWin.isVisible()) islandWin.showInactive();
    if (petHiddenForFullscreen && petOut && petWin && !petWin.isDestroyed() && !petWin.isVisible()) petWin.showInactive();
  } catch {}
  islandHiddenForFullscreen = petHiddenForFullscreen = false;
}
function lowerUnderFullscreen() {
  if (!topForeground || !fullscreenOther) return;
  const handles = visibleWindowHandles();
  topForeground.below(process.pid, handles);
}
function startTopGuard() {
  if (process.platform !== 'win32' || topGuard || demo) return;
  topForeground = foregroundReader();
  registerCharlesWindows();
  // v1.0.5: logs/windows.log: full-screen state changes and what the island did (no window titles)
  const windowLog = require('./core/log.cjs').createLog(app.getPath('userData'), 'windows');
  let helperMayHaveLowered = false;
  let guardTicks = 0;
  const check = (fg) => {
    if (!fg || !win || win.isDestroyed() || rackDragging) return;
    // v1.0.0: a report that could not say (the helper failed on this window) changes nothing. It
    // used to count as "not full screen" and put the island and the cards back over a game.
    // v1.0.0 (taskbar): on which display the full-screen window is (decide() in fullscreen-gate.cjs)
    const d = require('./core/fullscreen-gate.cjs').decide(fg, { ownPid: process.pid, charlesDisplays: charlesDisplays(), displayOf: displayOfMonitor });
    if (!d) return;
    const ours = Number(fg.pid) === process.pid;
    if (d.front !== fullscreenFront) {
      windowLog('full screen in front: ' + d.front + ' (on the island display: ' + d.here + ')');
      fullscreenFront = d.front;
      // v0.9.18: a game gets its Down Arrow at once, with no wait for a double press
      dictation?.pause(d.front || micBlocked());
      // v1.0.2: keep cards deferred across all displays while a fullscreen game is in front
      mailBubble?.place();
      // v1.0.0 (taskbar): what waited for its end (a flash, a toast, a window to open) runs now
      if (!d.front) fullscreenGate.flush();
      // v1.0.4: and the taskbar pass that waited (offTaskbar does nothing while it is in front)
      if (!d.front) setImmediate(offTaskbar);
      // v1.0.5: a full-screen program came forward: once Charles' windows are under it (the block
      // below, in this same report), Explorer is asked to look again (taskbarRecheck)
      else setImmediate(taskbarRecheck);
    }
    // v1.0.0: also with the app window open. This used to stop here for `workspace`, so a game
    // started while the app window was open was never noticed: a WhatsApp or mail card then came up
    // above it, topmost, and Windows dropped the game to the desktop (user report).
    if (d.here !== fullscreenOther) {
      fullscreenOther = d.here;
      // v1.0.5: hidden on that display while the full-screen program is in front, before it leaves the
      // topmost band (HWND_NOTOPMOST would put a visible island over the video for a moment); shown again
      // before applyTopmost() raises it (its moveTop() shows a hidden window too)
      stepAsideForFullscreen(d.here);
      applyTopmost();
      windowLog('full screen on the island display: ' + d.here + '; island ' + (islandWin?.isVisible?.() ? 'shown' : 'hidden') + (workspace ? ' (app window open)' : ''));
      // v1.0.1 (taskbar): and not over the full-screen window, where leaving the band put them
      lowerUnderFullscreen();
      // v0.9.25: cards hide for the full-screen app and come back when it is left
      mailBubble?.place();
      // v1.0.0 (perffix): Slime's frames wait behind it (an open, pinned island kept drawing); the
      // display is the helper's word, guessed from the pointer only with an older helper
      win.webContents.send('ui-fullscreen-other', d.here && (d.known || fullscreenCoversCharles()));
      return;
    }
    // v1.0.5: the helper lowers Charles' windows under any window that covers its monitor as soon as it
    // sees one (Below), before this report arrives and whatever this file decides about it. Electron keeps
    // counting the island as on top (isAlwaysOnTop() is its own record), so once nothing full screen is in
    // front any more the island is put back on top once (it stayed behind a full-screen Edge: owner's report)
    if (fg.covers === true) helperMayHaveLowered = true;
    // the app window is an ordinary window: nothing of the island is raised for it
    if (d.here || workspace) return;
    // another app came forward: assert the topmost flag again (Windows may have dropped it)
    // and put the island back on top
    if ((Number(fg.window) !== lastForegroundWindow && !ours) || !win.isAlwaysOnTop() || (helperMayHaveLowered && !d.front)) {
      if (helperMayHaveLowered && !d.front) {
        helperMayHaveLowered = false;
        windowLog('island put back on top after the helper lowered it');
      }
      applyTopmost();
    }
    lastForegroundWindow = Number(fg.window) || 0;
  };
  topForeground.watch(check);
  topGuard = setInterval(async () => {
    // v1.0.0 (taskbar): a report with no window in front (the full-screen program closed and nothing
    // took its place) says nothing about full screen, and the helper reports again only on the next
    // change: the island stayed off the topmost band until then. Ask the helper again instead.
    if ((fullscreenOther || fullscreenFront) && topForeground.latest && typeof topForeground.latest.full !== 'boolean') topForeground.latest = null;
    registerCharlesWindows();
    check(await topForeground.read().catch(() => null));
    // v1.0.1 (taskbar): a Charles window shown again behind a full-screen program (a card, the island
    // after a page reload) goes back under it; a window already there does not move
    lowerUnderFullscreen();
    // v1.0.5: while a full-screen program stays in front, Explorer is asked again every 5 s (as v1.0.3's
    // 4 s pass did), so a taskbar left up over it does not stay for good
    taskbarRecheck();
    // v1.0.5: a slow safety net for the island's real topmost state (see helperMayHaveLowered in check):
    // every 15 s, only with no full-screen program in front (the pinned and pet modes do it every 2.5 s)
    if (++guardTicks % 3 === 0 && !fullscreenOther && !fullscreenFront && !workspace && islandWin && !islandWin.isDestroyed() && islandWin.isVisible()) applyTopmost();
    // v1.1.0: and the app window stays out of the always-on-top band
    if (workspace) keepAppWindowOrdinary();
  }, 5000);
  topGuard.unref?.();
}
function finishLayout(id) {
  if (id !== layoutId || !layoutTarget || win?.isDestroyed()) return;
  clearTimeout(layoutTimer);
  const target = layoutTarget;
  layoutPending = null;
  layoutTarget = null;
  win.webContents.send('ui-layout-done', { id, width: target.width, height: target.height });
}
let stripReader, stripAt = 0, stripClear = false, stripMonitor, stripSent;
function refreshStrip() {
  if (!win || win.isDestroyed() || workspace || detached || !extras) return;
  const p = extras.prefs;
  const check = hidden && !p.showStrip && p.stripOnDesktop;
  if (check) {
    const monitor = screen.getDisplayMatching(win.getBounds()).id;
    if (stripMonitor !== monitor) {
      stripMonitor = monitor;
      stripClear = false;
      stripAt = 0;
      stripReader?.kill();
    }
    if (Date.now() - stripAt >= 650) {
      stripAt = Date.now();
      if (!stripReader) {
        const channel = require('./system/helper-hub.cjs').open('strip');
        stripReader = channel;
        channel.on('error', () => {});
        channel.on('exit', () => {
          if (stripReader === channel) { stripReader = null; stripClear = false; }
        });
        require('node:readline').createInterface({ input: channel.stdout }).on('line', line => {
          if (stripReader === channel) stripClear = line === 'true';
        });
      }
      const handle = win.getNativeWindowHandle();
      const id = handle.length >= 8 ? handle.readBigUInt64LE() : handle.readUInt32LE();
      stripReader.stdin.write(id.toString() + '\n');
    }
  } else if (stripReader) {
    stripReader.kill();
    stripAt = 0;
  }
  const invisible = hidden && !p.showStrip && !(check && stripClear && !fullscreenOther);
  if (stripSent !== invisible) {
    stripSent = invisible;
    win.webContents.send('strip-invisible', invisible);
  }
}
function position(animate = false) {
  if (!win || workspace) return;
  if (pluginGuide) {
    guideBounds();
    return;
  }
  if (detached) {
    placePet(petPosition || screen.getCursorScreenPoint());
    return;
  }
  // v0.8.13: closed with no music → straight into the hidden strip (no Slime-only notch)
  if (!expanded && !notchMusic && !notchTool) hidden = true;
  const pref = extras?.prefs.screen;
  const display =
    pref === 'cursor'
      ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      : screen.getAllDisplays().find((d) => String(d.id) === pref) || screen.getPrimaryDisplay();
  const area = display.workArea;
  const scale = personal?.data.appearance.scale || 1;
  const target = bounds(area, {
    expanded,
    hidden,
    chat: chatOpen,
    music: notchMusic || !!notchTool,
    side: v2?.data.side || 'center',
    height: v2?.data.height || 620,
    scale,
    shelf: shelfHeight,
    panel: shelfPanel,
    island: personal?.data.appearance.island === 'small' ? ISLAND_SMALL : 1,
  });
  stripSent = undefined;
  // Keep the transparent native surface stable across notch/shelf/chat/hidden states.
  // Only moving displays, docking or explicitly resizing changes the native bounds.
  // v1.3.3: closing the wide WhatsApp panel keeps the wide surface, or the closing motion is cut at
  // the sides; the next placement without a motion makes it narrow again.
  const surfaceOf = (panel) => surfaceBounds(area, {
    panel,
    side: v2?.data.side || 'center',
    height: Math.max(126, v2?.data.height || 620),
    scale: Math.max(500 / 620, scale),
  });
  let surface = surfaceOf(shelfPanel);
  if (animate && visibleBounds?.width > surface.width) surface = surfaceOf('whatsapp');
  sendView();
  const native = win.getBounds();
  const surfaceMoved = ['x', 'y', 'width', 'height'].some((k) => native[k] !== surface[k]);
  if (surfaceMoved) win.setBounds(surface);
  refreshStrip();
  const previous = visibleBounds || target;
  // The renderer centres the panel inside the native surface, except when it is docked:
  // then the body is pinned to that edge (see styles: body.docked-left / docked-right).
  // The mouse hit area must follow the same rule or clicks land beside the panel.
  const side = v2?.data.side || 'center';
  visibleBounds = {
    ...target,
    x:
      side === 'right'
        ? surface.x + surface.width - target.width
        : side === 'left'
          ? surface.x
          : surface.x + Math.round((surface.width - target.width) / 2),
    y: surface.y,
  };
  // Bubbles follow the island. v0.8.9: when the island grows (waking up, opening) they move to
  // the new place at once, so the growing island never runs into them; when it shrinks they
  // wait until it has finished.
  // v1.0.6: a move is no shrink. Docking (left, centre, right) or another display puts the island's
  // window in its new place at once, and the cards waited 230 ms more before they followed it (owner's
  // report: the cards trailed the island). They go with it now; only a shrink in place still waits.
  clearTimeout(bubbleTimer);
  const growing = target.height > previous.height || target.width > previous.width;
  if (growing || !animate || surfaceMoved) mailBubble?.place();
  else bubbleTimer = setTimeout(() => mailBubble?.place(), 230);
  clearTimeout(layoutTimer);
  const id = ++layoutId;
  if (
    animate &&
    win.webContents.isLoading() === false &&
    (previous.width !== target.width || previous.height !== target.height || layoutTarget)
  ) {
    const from = previous;
    layoutTarget = target;
    layoutPending = {
      id,
      payload: {
        id,
        from: { width: from.width, height: from.height },
        to: { width: target.width, height: target.height },
        hidden,
        expanded,
      },
    };
    win.webContents.send('ui-layout', layoutPending.payload);
    layoutPending = null;
    win.webContents.send('ui-hidden', hidden);
    win.webContents.send('ui-expanded', expanded);
    layoutTimer = setTimeout(() => finishLayout(id), 650);
  } else {
    layoutTarget = null;
    layoutPending = null;
    win.webContents.send('ui-hidden', hidden);
    win.webContents.send('ui-expanded', expanded);
    win.webContents.send('ui-layout-done', { id, width: target.width, height: target.height });
  }
}
function ignoreIslandPointer(ignore) {
  // watchCursor already polls the pointer. While voice session is active avoid forwarding global mouse
  // moves through Electron's Windows hook while the main process handles audio.
  win.setIgnoreMouseEvents(ignore, ignore && !voiceRoom ? { forward: true } : undefined);
}
function setVoiceRoom(room) {
  const changed = !!voiceRoom !== !!room;
  voiceRoom = room;
  if (!changed || !win || win.isDestroyed()) return;
  if (ignoringPointer) {
    win.setIgnoreMouseEvents(false);
    ignoreIslandPointer(true);
  }
  if (petOut && !petHover && petWin && !petWin.isDestroyed()) {
    petWin.setIgnoreMouseEvents(false);
    petWin.setIgnoreMouseEvents(true, room ? undefined : { forward: true });
  }
}
// The closed island goes into the thin strip at the top edge.
function restStrip() {
  if (!win || win.isDestroyed() || workspace || detached || pluginGuide || expanded) return;
  hidden = true;
  position(true);
  ignoreIslandPointer(true);
  ignoringPointer = true;
}
function islandView() {
  return !expanded ? 'notch' : chatOpen ? 'chat' : 'shelf';
}
function sendView() {
  if (win && !win.isDestroyed()) win.webContents.send('ui-view', islandView());
}
// expand(true) opens the chat (every older caller means the chat); the card shelf is opened
// with expand(true, focus, false).
function expand(value, focus = false, chat = true) {
  if (pluginGuide) return expanded;
  if (workspace) {
    // The app window stays as it is; "open" only brings it to the front.
    if (value || focus) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    return true;
  }
  if (detached && value) {
    detached = false;
    petDrag = null;
    win.webContents.send('ui-desktop-pet', false);
  }
  clearTimeout(blurTimer);
  hidden = false;
  // v0.9.16: closed with the pointer on the top edge (the minimize button is right there): the
  // strip under it counted as "resting on the island" and opened the shelf again 120 ms later.
  // It wakes only after the pointer has been away.
  if (!value) stripAsleep = true;
  lastInside = Date.now();
  expanded = !!value;
  if (expanded) chatOpen = !!chat;
  else shelfHeld = false;
  // v1.3.3: the page closes the WhatsApp panel with the shelf (island/shelf.ts setView)
  if (!expanded || chatOpen) forgetWhatsAppPanel();
  if (expanded && focus) {
    // v1.0.3: protect an explicit user open from a transient Windows blur bounce caused by
    // repositioning/raising the notification bubble window right as the Island expands.
    expandGraceUntil = Date.now() + 700;
  }
  if (win.isMinimized()) win.restore();
  position(true);
  const overBubble = Boolean(mailBubble?.contains(screen.getCursorScreenPoint()));
  ignoreIslandPointer(overBubble);
  ignoringPointer = overBubble;
  // v1.0.4: an open the user asked for takes the keyboard even when the card window still has it
  // (a reply was just written there): cancelCompose() ends the reply, and the card becomes
  // non-activatable again after its blur, off screen (mail-bubble.cjs setWindowFocusable). It used
  // to skip win.focus() here because mailBubble.active() still saw the focused card.
  const userOpen = expanded && focus && !overBubble;
  if (userOpen) {
    mailBubble?.cancelCompose?.();
  }
  if (focus && !overBubble && (userOpen || !mailBubble?.active())) {
    win.show();
    win.focus();
  }
  if (mailBubble?.items?.length) mailBubble.raise();

  return expanded;
}
/** v0.9.18: the sheet with what a version changed (src/chat/release-notes.ts). */
function showReleaseNotes(version) {
  const notes = require('./core/release-notes.cjs').notes(root, version);
  expand(true, true);
  win.webContents.send('release-notes', notes ? { version, ...notes } : null);
}
function loginOptions() {
  return {
    name: 'Charles',
    path: process.execPath,
    args: [root, '--autostart'],
  };
}
function autoStartEnabled() {
  return !demo && !!startup?.enabled();
}
// Slow interface requests and main-process stalls are written to logs/perf.log, so a
// reported delay can be traced to the handler or the blocking work behind it.
let perfLog = () => {};
// v1.0.5: why a page file could not be served (charles:// path and an error code only), for
// startup-errors.log when the first page load fails
const pageLoadIssues = [];
const noteIssue = (line) => {
  pageLoadIssues.push(new Date().toISOString() + ' ' + line);
  if (pageLoadIssues.length > 20) pageLoadIssues.splice(0, pageLoadIssues.length - 20);
};
// v1.0.5: the status the page's own index.html and renderer.js were answered with (charles:// handler)
const firstPageFiles = {};
// v1.0.5: true once the first page load finished; the crash reload (render-process-gone) waits for it
let firstPageLoaded = false;
/**
 * v1.0.5: the first page load gets three tries (at once, after 1.5 s, after 4 s), each given 30 s. A
 * single failed or never-answered load at Windows sign-in used to end Charles with "Charles başlatılamadı"
 * (ERR_FAILED -2), or leave it running with an empty window that held the single-instance lock, so it
 * could not be opened again either. Each failed try is written to startup-errors.log.
 */
async function loadFirstPage(load, { waits = [0, 1500, 4000], timeoutMs = 30000, log = () => {} } = {}) {
  let last = null;
  for (let i = 0; i < waits.length; i++) {
    if (waits[i]) await new Promise((r) => setTimeout(r, waits[i]));
    let timer = null;
    try {
      await Promise.race([
        load(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('page load did not finish in ' + timeoutMs / 1000 + ' s')), timeoutMs);
        }),
      ]);
      return i + 1;
    } catch (e) {
      last = e;
      log('first page load, try ' + (i + 1) + ' of ' + waits.length + ': ' + String(e?.message || e).slice(0, 200));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}
function safeHandler(name, callback) {
  ipcMain.handle(name, async (event, ...args) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      !event.senderFrame.url.startsWith('charles://app/')
    )
      throw new Error('Geçersiz arayüz.');
    const started = Date.now();
    try {
      return { ok: true, value: await callback(...args) };
    } catch (e) {
      return { ok: false, error: e.message };
    } finally {
      const ms = Date.now() - started;
      if (ms > 150) perfLog('slow ipc', name, ms + 'ms');
    }
  });
}
function watchStalls() {
  perfLog = require('./core/log.cjs').createLog(app.getPath('userData'), 'perf');
  let last = Date.now();
  setInterval(() => {
    const now = Date.now(),
      lag = now - last - 500;
    last = now;
    if (lag > 150) perfLog('main stalled', lag + 'ms');
  }, 500).unref?.();
}
// v0.7.7: before / after copies of the files Charles changes (app/core/change-review.cjs)
const changeReview = new (require('./core/change-review.cjs').ChangeReview)();
// v0.9.16: the taskbar (app/core/attention.cjs)
// v1.0.2: never flash while a full-screen program is in front
const attentionNow = require('./core/attention.cjs').createAttention(
  () => (workspace && appWin && !appWin.isDestroyed() ? appWin : null),
  Date.now,
  { fullscreen: () => fullscreenFront },
);
// v1.0.0 (taskbar): a flashing button brings the taskbar up over a full-screen film or game; it
// flashes once that program is left, unless the request was answered meanwhile
const attention = {
  ask: (key) => fullscreenGate.run('flash', 'flash:' + key, () => attentionNow.ask(key)),
  clear: () => {
    fullscreenGate.drop('flash:');
    attentionNow.clear();
  },
};
function eventToUi(event) {
  if (event?.type === 'agent' && /^item\/(started|completed)$/.test(event.data?.method || ''))
    try {
      changeReview.observe(event.data.method, event.data.params?.item, agent?.current?.cwd, event.data.params?.turnId);
    } catch {}
  if (!win || win.isDestroyed()) return;
  win.webContents.send('agent-event', event);
  // v1.0.0 (taskbar): over a full-screen program the panel opens when it is left (with the app
  // window open, expand(true) brings that window to the front and takes the focus)
  const openForRequest = () => {
    if (!win || win.isDestroyed()) return;
    expand(true);
    win.showInactive();
  };
  if (event.type === 'request') {
    fullscreenGate.run('activate', 'open:request:' + event.data?.id, openForRequest);
    attention.ask('request:' + event.data?.id);
  }
  if (event.type === 'background-request') {
    fullscreenGate.run('activate', 'open:background:' + event.data?.id, openForRequest);
    attention.ask('background:' + event.data?.id);
  }
  if (
    hidden &&
    event.type === 'agent' &&
    ['turn/started', 'turn/completed'].includes(event.data.method)
  )
    expand(false);
  if (event.type === 'resolved') attention.clear();
}
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const explorer=require('./system/explorer.cjs');
const initialFiles=explorer.request(process.argv);
const queuedFiles=initialFiles?[initialFiles]:[];
let openFilesFromExplorer;
let gotSingleLock = app.requestSingleInstanceLock({ root, files:initialFiles });
if(initialFiles)process.argv.splice(process.argv.findIndex(v=>v.startsWith('--charles-files=')));
if (!gotSingleLock && !initialFiles && process.platform === 'win32' && !demo) {
  // If another Charles installation (e.g. 9.1 vs vArgon) is running in the tray and holding
  // %APPDATA%\Charles, close that background host so this installation can bind to %APPDATA%\Charles.
  try {
    const myDir = path.resolve(root).toLowerCase();
    const ps = `$myPid=${process.pid}; $myDir='${myDir.replace(/'/g, "''")}'; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $myPid -and ($_.Name -like 'charles-host-*.exe' -or ($_.Name -eq 'electron.exe' -and $_.CommandLine -like '*Charles*')) } | ForEach-Object { $p = ($_.ExecutablePath + ' ' + $_.CommandLine).ToLowerInvariant(); if (-not $p.Contains($myDir)) { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }`;
    require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      windowsHide: true,
      timeout: 5000,
    });
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 450);
    gotSingleLock = app.requestSingleInstanceLock({ root });
  } catch {}
}
if (!gotSingleLock) app.quit();
else {
  app.on('second-instance', (_event, commandLine, workingDirectory, additionalData) => {
    const input=additionalData?.files;
    const incoming=input && Array.isArray(input.paths) && input.paths.every(x=>typeof x==='string')
      ? explorer.request(['--charles-files='+input.action,...input.paths]) : explorer.request(commandLine);
    if(incoming){
      if(openFilesFromExplorer)void openFilesFromExplorer(incoming);
      else queuedFiles.push(incoming);
      return;
    }
    const otherRoot = additionalData?.root || workingDirectory;
    if (
      otherRoot &&
      typeof otherRoot === 'string' &&
      path.resolve(otherRoot).toLowerCase() !== path.resolve(root).toLowerCase() &&
      fs.existsSync(path.join(otherRoot, 'app', 'main.cjs'))
    ) {
      // Another Charles installation (e.g. 9.1) was launched while this instance was in the tray:
      // flush data, release the lock, and relaunch the requested installation cleanly.
      try {
        agent?.flush?.();
      } catch {}
      try {
        app.releaseSingleInstanceLock();
      } catch {}
      try {
        const entry = path.join(otherRoot, 'Charles.exe');
        if (fs.existsSync(entry)) {
          require('node:child_process')
            .spawn(entry, [], { cwd: otherRoot, detached: true, stdio: 'ignore', windowsHide: true })
            .unref();
        }
      } catch {}
      quitting = true;
      app.quit();
      return;
    }
    if (win) expand(true, true);
  });
  app
    .whenReady()
    .then(async () => {
      // v0.8.5: old branded Electron copies left by earlier versions (~235 MB each)
      if (process.platform === 'win32' && !demo)
        setTimeout(() => {
          try {
            const n = cleanOldHosts(root);
            if (n) console.log('Charles: removed ' + n + ' old host copies');
          } catch {}
        }, 60000).unref();
      // Serve only bundled files. No external web pages or executable renderer content.
      protocol.handle('charles-preview', previews.serve);
      protocol.handle('charles', (request) => {
        const url = new URL(request.url);
        if (url.hostname !== 'app') return new Response('', { status: 403 });
        let file;
        try {
          file = path.resolve(
            root,
            'dist',
            '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname),
          );
        } catch {
          return new Response('', { status: 400 });
        }
        if (file.includes('\0')) return new Response('', { status: 400 });
        const relative = path.relative(path.join(root, 'dist'), file);
        if (relative.startsWith('..') || path.isAbsolute(relative))
          return new Response('', { status: 403 });
        // v1.0.5: read from disk, not through net.fetch('file://…'): at Windows sign-in that request could
        // fail (ERR_FAILED -2, "Charles başlatılamadı") or never answer, and the page then never loaded
        return require('./core/static-file.cjs')
          .fileResponse(file, { onError: (code) => noteIssue('charles://' + url.pathname + ' ' + code) })
          .then((response) => {
            // the page's own two files: loadFirstPage() counts a load without both as failed (loadURL
            // itself resolves for a 404 or 500 answer)
            const name = url.pathname === '/' ? '/index.html' : url.pathname;
            if (name === '/index.html' || name === '/renderer.js') {
              firstPageFiles[name] = response.status;
              if (response.status !== 200) noteIssue('charles://' + name + ' ' + response.status);
            }
            return response;
          });
      });
      session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
        const allow =
          wc === win?.webContents &&
          permission === 'media' &&
          wc.getURL().startsWith('charles://app/') &&
          details.mediaTypes?.length === 1 &&
          mediaAllowed(details.mediaTypes[0]);
        cb(!!allow);
      });
      session.defaultSession.setPermissionCheckHandler(
        (wc, permission, origin, details) =>
          wc === win?.webContents &&
          permission === 'media' &&
          /^charles:\/\/app(?:\/|$)/.test(origin) &&
          mediaAllowed(details.mediaType),
      );
      session.defaultSession.webRequest.onHeadersReceived((details, callback) =>
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [details.url.startsWith(artifacts.prefix) ? artifacts.policy : csp],
          },
        }),
      );
      if (process.argv.includes('--reset-local')) {
        // v0.7.1: Ayarlar → Hesap → reset (or setup\Reset-Charles.cmd); files go to a backup
        require('./core/reset.cjs').apply(app.getPath('userData'));
      }
      // v1.3.0: a restored profile backup is put in place before any store opens its files
      let restoreError = '';
      if (!demo) {
        try {
          restoreError = require('./personal/profile-backup.cjs').applyPendingRestore({ userData: app.getPath('userData') }).error || '';
        } catch (e) {
          restoreError = String(e?.message || e);
        }
      }
      voice = new Voice(root, app.getPath('userData'), false, {
        language: () => v2?.data?.language || 'tr',
      });
      wakeVoice = new Voice(root, app.getPath('userData'), true);
      // v0.6.2: the welcome tour runs on a fresh install only. A profile that already has a
      // history (an update) is marked as onboarded without showing it.
      const freshProfile = !['personal.json', 'charles-history.json', 'charles-history.sqlite'].some((f) =>
        fs.existsSync(path.join(app.getPath('userData'), f)),
      );
      personal = new Personal(app.getPath('userData'));
      if (!freshProfile && !personal.data.onboarded) {
        personal.data.onboarded = true;
        personal.save();
      }
      require('./personal/slime-migrate.cjs').fromDesignTest(app.getPath('appData'), personal);
      require('./personal/creator-profile.cjs').importCreator(root, personal);
      performanceHistory = new (require('./system/performance.cjs').PerformanceHistory)(
        app.getPath('userData'),
      );
      if (!demo) performanceHistory.start();
      v2 = new Preferences(app.getPath('userData'));
      // v0.8.0: the language picked in setup (charles-install.json next to the app), once per install
      require('./core/install-language.cjs').applyInstallLanguage(root, v2);
      if (Number.isFinite(v2.data.petPosition?.x) && Number.isFinite(v2.data.petPosition?.y))
        petPosition = v2.data.petPosition;
      startup = new Startup(app, shell, root);
      library = new Library(personal);
      if (!demo) {
        const legacy = app.getLoginItemSettings(loginOptions());
        if (
          personal.data.startupEnabled ||
          startup.enabled() ||
          legacy.openAtLogin ||
          (legacy.launchItems || []).some((i) => i.name === 'Charles' && i.enabled)
        ) {
          startup.set(true);
          personal.data.startupEnabled = true;
          personal.save();
        }
      }
      extras = new Extras(app.getPath('userData'), safeStorage);
      agent = new Sessions(root, app.getPath('userData'));
      agent.freshStart();
      agent.on('event', eventToUi);
      // v1.0.2 / v1.0.3 / v1.1.2: In-Charles Subagent Execution Engine
      const { SubagentManager } = require('./ai/subagents.cjs');
      const { codexDynamicTools, executeSubagentTool } = require('./ai/subagent-tool.cjs');
      // v1.3.0: Ayarlar → Alt Ajanlar: the default pool, the encouragement and the teams ("Charles" models)
      const { SubagentTeamsStore, isTeamModel } = require('./ai/subagent-teams.cjs');
      const { resolveTeamTurn, registerTeamsIpc } = require('./ai/subagent-teams-ipc.cjs');
      const teams = new SubagentTeamsStore(app.getPath('userData'), { appRoot: root });
      agent.leadOf = (model) => teams.leadOf(model);
      registerTeamsIpc({
        safeHandler,
        store: teams,
        demo,
        onChange: () => profileSync?.notifyChange(),
        pick: async (options) => {
          const seq = beginDialog();
          try {
            const r = await dialog.showOpenDialog(win.native, options);
            return r.canceled ? [] : r.filePaths;
          } finally {
            endDialog(seq, true);
          }
        },
      });
      // v1.3.0: Shadow Checkpoints: what an answer changed in a folder without Git can be taken back
      const sendUi = (channel, value) => {
        if (win && !win.isDestroyed()) win.webContents.send(channel, value);
      };
      const checkpoints = new (require('./core/checkpoints.cjs').CheckpointStore)({
        userData: app.getPath('userData'),
        onChange: (v) => sendUi('checkpoint', v),
      });
      const checkpointTurns = require('./core/checkpoint-turns.cjs').checkpointTurns({ agent, store: checkpoints });
      require('./core/checkpoint-ipc.cjs').registerCheckpointIpc({
        safeHandler,
        store: checkpoints,
        demo,
        isBusy: (id) => {
          const running = agent.rooms.get(String(id))?._agent;
          return (
            !!running?.busy ||
            !!running?.requests?.size ||
            [...(subagents?.tasks?.values?.() || [])].some((t) => t.parentId === String(id) && ['queued', 'running'].includes(t.status))
          );
        },
      });
      // v1.1.8: Built-in AI Extensions (default OFF, optional on-demand downloads)
      const { AiExtensionInstaller } = require('./ai/extensions/installer.cjs');
      const { AiExtensionsRegistry } = require('./ai/extensions/registry.cjs');
      const aiExtToolHub = require('./ai/extensions/tool-hub.cjs');
      const aiExtInstaller = new AiExtensionInstaller(app.getPath('userData'));
      const aiExtRegistry = new AiExtensionsRegistry(app.getPath('userData'), { installer: aiExtInstaller });
      aiExtInstaller.on('progress', (ev) => {
        if (win && !win.isDestroyed()) win.webContents.send('ai-ext-progress', ev);
      });
      // v1.3.0: Ayarlar → Genel → "İsteğe bağlı bileşenler"
      // agent.providers is created below; localModels is wired right after it (like subagents.providers)
      const componentManager = new (require('./core/component-manager.cjs').ComponentManager)({
        root,
        userData: app.getPath('userData'),
        aiExtInstaller,
        localModels: null,
      });
      require('./core/component-ipc.cjs').registerComponentIpc({ safeHandler, manager: componentManager, demo, send: sendUi });
      componentManager.on('changed', (ev) => {
        try {
          const spec = ev?.id ? componentManager.spec(ev.id) : null;
          if (spec?.kind === 'ai-extension' && spec.extId && !componentManager.status(spec.id).installed && aiExtRegistry.data.items[spec.extId]?.enabled) {
            aiExtRegistry.setEnabled(spec.extId, false);
          }
        } catch {}
        emitAiExtChanged();
      });
      const emitAiExtChanged = (roomId = null) => {
        if (!win || win.isDestroyed()) return;
        const r = roomId ? agent.rooms.get(String(roomId)) : agent.current;
        win.webContents.send('ai-ext-changed', {
          roomId: r?.id || null,
          ...aiExtRegistry.snapshot(r?.aiExtensions || null),
        });
      };
      subagents = new SubagentManager({
        root,
        userData: app.getPath('userData'),
        providers: agent.providers,
        getProviders: () => agent?.providers || null,
        onUpdate: (tasks, changed) => {
          if (win && !win.isDestroyed()) win.webContents.send('subagents-updated', { tasks, changed });
        },
      });
      subagents.cliAnythingEnabled = id => aiExtRegistry.resolveActive({roomOverrides:agent.rooms.get(String(id))?.aiExtensions}).includes('cli_anything');
      subagents.defaultClaudeEffort = () => v2.data.claudeSubagentEffort || 'auto';
      subagents.temporary = id => !!agent.rooms.get(String(id))?.temporary;
      require('./ai/native-subagents.cjs').watchNativeSubagents(agent, subagents);
      subagents.on('preview', (v) => {
        if (win && !win.isDestroyed()) win.webContents.send('subagent-preview', v);
      });
      subagents.on('agent-event', (ev) => {
        if (win && !win.isDestroyed()) win.webContents.send('subagents-event', ev);
      });
      // v1.2.6: Unified MCP server store, external stdio/HTTP client manager, central permissions & local metrics
      const { McpServerStore } = require('./ai/mcp/store.cjs');
      const { ToolPermissionManager } = require('./ai/mcp/permissions.cjs');
      const { ToolMetricsStore } = require('./ai/mcp/metrics.cjs');
      const { ExternalMcpManager, previewStdioCommand } = require('./ai/mcp/external-client.cjs');
      const {
        INTERNAL_SERVER_META,
        INTERNAL_SERVERS,
        PROVIDER_CAPABILITIES,
        EXTENSION_TO_SERVICE,
        inferSideEffectClass,
      } = require('./ai/mcp/contracts.cjs');
      const mcpContracts = require('./ai/mcp/contracts.cjs');
      const { SUBAGENT_TOOL_SPECS } = require('./ai/subagent-tool.cjs');
      const { WEB_TOOLS } = require('./ai/web-tools.cjs');
      mcpStore = new McpServerStore(app.getPath('userData'), safeStorage);
      mcpManager = new ExternalMcpManager({ store: mcpStore });
      mcpPermissions = new ToolPermissionManager(app.getPath('userData'), {
        onApprovalRequest: (card) => {
          if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return false;
          win.webContents.send('mcp-approval', {
            ...card,
            providerLabel: PROVIDER_CAPABILITIES[card.provider]?.label || card.provider,
            targetSummary: card.target || '',
            argsSummary: card.argsSummary || card.summary || '',
          });
          return true;
        },
        onApprovalSettled: (ev) => {
          if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
            win.webContents.send('mcp-approval-resolved', ev);
          }
        },
        currentTool: (serverId, toolName) => mcpManager?.describeTool?.(serverId, toolName),
      });
      mcpMetrics = new ToolMetricsStore(app.getPath('userData'), { enabled: mcpStore.metricsEnabled });
      const activeProjectKey = (room = agent?.current) =>
        room?.mode === 'project' && room?.cwd
          ? path.resolve(String(room.cwd)).toLowerCase()
          : 'chat:' + String(room?.id || 'default');
      const supportedExternalProviders = Object.values(PROVIDER_CAPABILITIES)
        .filter((p) => p.supportsExternalMcp)
        .map((p) => p.label);
      const buildMcpState = () => {
        const room = agent?.current || null;
        const chatId = String(room?.id || '');
        const projectKey = activeProjectKey(room);
        const snapExt = aiExtRegistry.snapshot(room?.aiExtensions || null);
        const byService = new Map(
          INTERNAL_SERVER_META.filter((m) => m.id !== INTERNAL_SERVERS.EXTERNAL).map((m) => [
            m.id,
            { ...m, status: 'connected', toolCount: 0, tools: [] },
          ]),
        );
        const subEntry = byService.get(INTERNAL_SERVERS.SUBAGENTS);
        if (subEntry) {
          for (const s of SUBAGENT_TOOL_SPECS) {
            subEntry.tools.push({
              id: mcpContracts.canonicalToolId(INTERNAL_SERVERS.SUBAGENTS, s.name),
              serverId: INTERNAL_SERVERS.SUBAGENTS,
              originalName: s.name,
              alias: s.name,
              description: s.description,
              sideEffectClass: 'read',
              enabled: true,
              permission: mcpPermissions.getLevel({ projectKey, chatId, serverId: INTERNAL_SERVERS.SUBAGENTS, toolName: s.name }),
              providers: supportedExternalProviders,
            });
          }
        }
        const webEntry = byService.get(INTERNAL_SERVERS.WEB);
        if (webEntry) {
          for (const w of WEB_TOOLS) {
            const fn = w.function;
            webEntry.tools.push({
              id: mcpContracts.canonicalToolId(INTERNAL_SERVERS.WEB, fn.name),
              serverId: INTERNAL_SERVERS.WEB,
              originalName: fn.name,
              alias: fn.name,
              description: fn.description,
              sideEffectClass: 'network',
              enabled: personal?.data?.internet === true,
              permission: mcpPermissions.getLevel({ projectKey, chatId, serverId: INTERNAL_SERVERS.WEB, toolName: fn.name }),
              providers: supportedExternalProviders,
            });
          }
        }
        for (const item of snapExt.items || []) {
          const sid = EXTENSION_TO_SERVICE[item.id] || INTERNAL_SERVERS.CODE;
          const entry = byService.get(sid);
          if (!entry || !Array.isArray(item.tools)) continue;
          for (const tName of item.tools) {
            entry.tools.push({
              id: mcpContracts.canonicalToolId(sid, tName),
              serverId: sid,
              originalName: tName,
              alias: tName,
              description: item.description,
              sideEffectClass: inferSideEffectClass({ name: tName, description: item.description }, { isExternal: false }),
              enabled: Boolean(item.enabled && item.usable),
              permission: mcpPermissions.getLevel({ projectKey, chatId, serverId: sid, toolName: tName }),
              providers: supportedExternalProviders,
            });
          }
        }
        for (const entry of byService.values()) entry.toolCount = entry.tools.length;
        const runtimeById = new Map((mcpManager.snapshot() || []).map((r) => [r.serverId, r]));
        const externalServers = mcpStore.list().map((srv) => {
          const rt = runtimeById.get(srv.id) || {};
          const disabledSet = new Set(srv.disabledTools || []);
          const tools = (srv.toolsCache || []).map((tool) => ({
            id: mcpContracts.canonicalToolId(srv.id, tool.name),
            serverId: srv.id,
            originalName: tool.name,
            alias: tool.name,
            description: tool.description || '',
            sideEffectClass: inferSideEffectClass(tool, { isExternal: true }),
            enabled: !disabledSet.has(tool.name),
            permission: mcpPermissions.getLevel({
              projectKey,
              chatId,
              serverId: srv.id,
              toolName: tool.name,
              serverFingerprint: rt.serverFingerprint || srv.fingerprint || '',
              schemaHash: tool.schemaHash || '',
            }),
            providers: supportedExternalProviders,
          }));
          return {
            ...srv,
            status: rt.status || (srv.enabled ? 'idle' : 'disabled'),
            lastError: rt.error || srv.lastError || '',
            lastErrorCode: rt.errorCode || srv.lastErrorCode || '',
            actionHint: rt.actionHint || (srv.lastErrorCode ? mcpContracts.defaultActionHint(srv.lastErrorCode) : ''),
            toolCount: tools.length,
            tools,
          };
        });
        return {
          selectionMode: mcpStore.selectionMode,
          metricsEnabled: mcpStore.metricsEnabled,
          safeStorageAvailable: Boolean(safeStorage?.isEncryptionAvailable?.()),
          providers: Object.values(PROVIDER_CAPABILITIES),
          internalServers: [...byService.values()],
          externalServers,
          currentProjectKey: projectKey,
          isTemporaryChat: Boolean(room?.temporary),
          warnings: [...(mcpStore.warnings || []), ...(mcpPermissions.warnings || [])],
        };
      };
      const emitMcpChanged = () => {
        if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
        try {
          win.webContents.send('mcp-changed', buildMcpState());
        } catch {}
      };
      mcpStore.on('change', emitMcpChanged);
      mcpManager.on('status', emitMcpChanged);
      const emitMcpMetrics = () => {
        if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
        try {
          win.webContents.send('mcp-metrics-changed', mcpMetrics.snapshot());
        } catch {}
      };
      mcpMetrics.on('change', ({ reason } = {}) => {
        if (reason === 'clear' || reason === 'toggle') {
          clearTimeout(mcpMetricsTimer);
          mcpMetricsTimer = null;
          emitMcpMetrics();
          return;
        }
        if (mcpMetricsTimer) return;
        mcpMetricsTimer = setTimeout(() => {
          mcpMetricsTimer = null;
          emitMcpMetrics();
        }, 250);
        mcpMetricsTimer.unref?.();
      });
      plugins = new (require('./plugins/plugins.cjs').Plugins)(
        app.getPath('userData'),
        safeStorage,
        (url) => shell.openExternal(url),
        () => {},
      );
      // v1.3.0: Ayarlar → Hesap → encrypted profile backup (Google Drive or a local file)
      if (!demo) {
        const { DriveBackup } = require('./personal/drive-backup.cjs');
        profileSync = new (require('./personal/profile-sync.cjs').ProfileSync)({
          userData: app.getPath('userData'),
          safeStorage,
          drive: new DriveBackup({ access: plugins.driveAccess() }),
          appVersion: app.getVersion(),
          onStatus: (s) => sendUi('profile-sync-status', s),
          onStartupPrompt: () => {
            fullscreenGate.run('activate', 'open:profile-sync-startup', () => {
              if (!win || win.isDestroyed()) return;
              expand(true, true);
            });
          },
        });
        if (restoreError) {
          profileSync.onRestoreFailed(restoreError);
        }
        agent.on('telemetry', ({ event }) => {
          if (event?.type === 'agent' && event.data?.method === 'turn/completed') profileSync.notifyChange();
        });
        profileSync.start();
      }
      const syncDialog = (kind) => async (_window, options) => {
        const seq = beginDialog();
        try {
          return await dialog[kind](win.native, options);
        } finally {
          endDialog(seq, true);
        }
      };
      require('./personal/profile-sync-ipc.cjs').registerProfileSyncIpc({
        safeHandler,
        sync: profileSync,
        demo,
        dialog: { showSaveDialog: syncDialog('showSaveDialog'), showOpenDialog: syncDialog('showOpenDialog') },
        restart: () => {
          if (agent.list().some((r) => r.busy || r.pending)) throw Error('Önce çalışan işleri durdur.');
          delete process.env.CHARLES_HOST; // back through Charles.exe (see 'app-restart')
          app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--reset-local' && a !== '--autostart') });
          setTimeout(() => {
            app.quit();
            setTimeout(() => app.exit(0), 5000).unref();
          }, 400);
        },
      });
      // v1.2.3: local Whisper + command router + multi-engine TTS voice assistant (replaces Gemini Live).
      const sendVoiceEvent = (event) => {
        if (win && !win.isDestroyed()) win.webContents.send('voice-assistant-event', event);
      };
      voiceSpeech = new (require('./voice/speech.cjs').Speech)(
        app.getPath('userData'),
        safeStorage,
        sendVoiceEvent,
        undefined,
        { root },
      );
      voiceAssistant = new (require('./voice/assistant.cjs').Assistant)({
        prefs: v2,
        agent,
        transport: subagents,
        workspace: () => {
          const dir = path.join(app.getPath('userData'), 'chat-workspace');
          fs.mkdirSync(dir, { recursive: true });
          return dir;
        },
        preferred: () => null,
        speech: voiceSpeech,
        voice,
        plugins,
        desktop,
        access: () => personal.data.access,
        blocked: () => micBlocked(),
        roomInfo: (roomId) => {
          const r = agent.rooms.get(roomId);
          return r?.mode === 'project' && r.cwd ? { mode: 'project', cwd: r.cwd } : { mode: 'chat' };
        },
        tool: (action, roomId, en) => runCharlesAction(action, roomId, en),
        web: (cmd, en) => openWebCommand(cmd, en),
        send: (wa, en) => sendWhatsAppCommand(wa, en),
        phase: (id, phase) => sendVoiceEvent({ type: 'phase', id, phase }),
        closed: (id, reason) => {
          voiceHeld = false;
          micArmedUntil = 0;
          setVoiceRoom(null);
          sendVoiceEvent({ type: 'closed', id, reason: reason || '' });
        },
      });
      // Important mail and calendar reminders appear as bubbles under the island
      // (app/plugins/mail-alerts.cjs) instead of a Windows toast for every message.
      mailBubble = new (require('./plugins/mail-bubble.cjs').MailBubble)({
        anchor: () => bubbleAnchor(),
        onOpen: () => {},
        onWhatsApp: (action, args) => whatsappBubbleAction(action, args),
        // v1.0.0 (bughunt): a reminder's card closed before a full-screen program was left
        onDismiss: (id) => dropReminderAlert(/^charles\|reminder\|(.+)$/.exec(String(id))?.[1]),
        language: () => v2?.data?.language || 'tr',
        // v0.9.25 / v1.0.2: cards wait while a full-screen app is in front (same or other display)
        fullscreen: () => fullscreenOther,
        fullscreenFront: () => fullscreenFront,
      });
      // v1.0.5: logs/cards.log: card windows made, placed, hidden, × and clicks by card kind, the input
      // watchdog (no card ids or content)
      mailBubble.log = require('./core/log.cjs').createLog(app.getPath('userData'), 'cards');
      // v1.0.5: the card input watchdog does not count the pointer over Charles' own windows that can lie
      // above the cards (Charles outside the panel, the push-to-talk pill): those take the pointer there
      mailBubble.covered = (p) =>
        [petOut ? petWin : null, dictation?.win].some((w) => {
          try {
            if (!w || w.isDestroyed() || !w.isVisible()) return false;
            const b = w.getBounds();
            return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
          } catch {
            return false;
          }
        });
      // v0.8.8: WhatsApp in Charles starts with Charles once it was turned on
      if (!demo && whatsappLive().settings.enabled) setTimeout(() => void waLive.start().catch(() => {}), 4000);
      mailAlerts = new (require('./plugins/mail-alerts.cjs').MailAlerts)({
        plugins,
        log: require('./core/log.cjs').createLog(app.getPath('userData'), 'mail'),
        bubble: mailBubble,
        ask: (prompt) =>
          require('./ai/ask-once.cjs').askOnce({
            root,
            providers: agent.providers,
            prompt,
            model: require('./ai/ask-once.cjs').backgroundModel(agent.providers?.enabled.primary, agent.providers),
            light: true,
            cwd: path.join(app.getPath('userData'), 'chat-workspace'),
          }),
        ingest: (file) => extras.ingest(file, { untrusted: true }),
        explain: (request) => {
          expand(true, true);
          win.webContents.send('mail-explain', request);
        },
        attention: () => {
          // v0.9.25: a new mail does not wake the island over a full-screen app
          if (fullscreenOther) return;
          if (hidden) expand(false);
          win.webContents.send('character-peek');
        },
        // Takvim: a date in an important mail → ask in the chat (app/plugins/deadlines.cjs).
        deadline: ({ mail, deadline, event }) => {
          const p = require('./plugins/deadlines.cjs').deadlineProposal({
            mail,
            deadline,
            event,
            personal,
            dir: path.join(app.getPath('userData'), 'calendar'),
            open: (file) => shell.openPath(file),
            calendar: plugins.calendarWriter(),
          });
          if (p) proposals.add(p);
        },
        // v0.8.14: a module's notice opens that module; Charles' own ones open the panel
        focus: (item) => {
          // v0.9.18: "Charles güncellendi" opens what this version changed
          if (item?.updateNotes) return showReleaseNotes(String(item.updateNotes));
          // v1.0.0: "Şimdi yeniden başlat" on the card of the update's second part
          if (item?.runtimeRestart) {
            Promise.resolve()
              .then(() => restartForRuntime())
              .catch(() => {
                // not now (an answer is running, say): the card comes back, Settings shows why
                runtimeCarded = false;
                if (runtime?.isReady()) runtime.set('ready');
                expand(true, true);
              });
            return;
          }
          // v0.9.12: a module's "Kaydedildi" notice shows the saved file in its folder
          // v1.0.4: a file that is gone says so (mailBubble.onOpenFailed) instead of doing nothing
          if (item?.reveal && typeof item.reveal === 'string') {
            if (!fs.existsSync(item.reveal)) throw Error('Dosya bulunamadı.');
            shell.showItemInFolder(item.reveal);
            return;
          }
          if (item?.module && moduleHost)
            try {
              moduleHost.open(String(item.module));
              return;
            } catch {}
          expand(true, true);
        },
      });
      // v1.0.4: a card's action that fails (the mail could not be read into an attachment, a saved
      // file is gone) is no longer swallowed: a card says so, and nothing waits for it
      mailBubble.onOpen = (item) => mailAlerts.open(item);
      mailBubble.onOpenFailed = (item, error) => {
        perfLog?.('card action failed', String(item?.kind || '-'), String(error?.code || error?.name || 'error'));
        mailBubble.add(noticeCards.openFailed(item));
      };
      // Charles' own questions in the chat (calendar suggestions). When the panel is small
      // the question also appears as a bubble under the island; a click opens the panel.
      proposals = new (require('./core/proposals.cjs').Proposals)({
        show: (p) => {
          win.webContents.send('charles-proposal', p);
          agent.local('', p.text);
          if (!expanded && !detached) mailBubble.add(noticeCards.proposal(p));
          if (hidden) expand(false);
        },
      });
      safeHandler('proposal-answer', async (id, action, said = '') => {
        mailBubble.remove('charles|' + id);
        const result = await proposals.answer(String(id), String(action));
        // Keep the answer in the chat history (and in the AI's context for the next message).
        agent.local(String(said || action).slice(0, 200), result.reply || 'Tamam.');
        return result;
      });
      safeHandler('chat-local', (prompt, message, data) => {
        if (typeof message !== 'string' || !message.trim()) return false;
        let quota = data?.changed === true ? { changed: true } : null;
        if (typeof data?.name === 'string' && Array.isArray(data.windows)) {
          const windows = data.windows.slice(0,2).filter(w => w && ['fiveHour','weekly'].includes(w.window) && Number.isFinite(w.remaining))
            .map(w => ({window:w.window, remaining:w.remaining, resetsAt:Number.isFinite(w.resetsAt) && Math.abs(w.resetsAt)<8e12 ? w.resetsAt : null}));
          const provider = ['gpt','gemini','claude','cursor','abacus','evren','copilot','local'].includes(data.provider) ? data.provider : null;
          if (windows.length) quota = {...(provider ? {provider} : {}), name:data.name.slice(0,80), windows};
        }
        agent.local(String(prompt || '').slice(0, 2000), message.slice(0, 4000), quota);
        return true;
      });
      // v1.2.4: "Aynı modelle devam": the notices written so far are not shown when the chat is opened again
      safeHandler('quota-closed', (provider, roomId) => agent.closeQuota(provider, roomId));
      // v1.2.4: "İşi aktar" on the low-quota notice: the chat's AI writes the prompt the next AI goes on
      // with (app/ai/handoff.cjs). One at a time per chat; nothing is sent, the text goes to the box.
      const handoffs = new Map();
      safeHandler('chat-handoff', (roomId, model) => {
        const id = String(roomId || agent.active || '');
        const room = agent.rooms.get(id);
        if (!room) throw Error('Sohbet bulunamadı.');
        if (demo) throw Error('Önizleme modunda iş aktarılamaz.');
        if (handoffs.has(id)) return handoffs.get(id);
        const cwd = path.join(app.getPath('userData'), 'chat-workspace');
        fs.mkdirSync(cwd, { recursive: true });
        const run = require('./ai/handoff.cjs')
          .handoff({
            sessions: agent,
            room,
            model: typeof model === 'string' && model.length < 200 ? teams.leadOf(model) || null : null,
            root,
            cwd,
            language: v2?.data?.language || 'tr',
          })
          .finally(() => handoffs.delete(id));
        handoffs.set(id, run);
        return run;
      });
      // Quota watcher (renderer, src/island/quota-watch.ts) also shows a bubble when small.
      safeHandler('charles-bubble', (v) => {
        // v1.2.3: update: only a card still on screen gets the new value; done: its window was renewed
        if (v?.id && v.done === true) {
          mailBubble.remove('charles|' + String(v.id).slice(0, 80));
          return true;
        }
        if (v?.id && v.update === true) {
          mailBubble.upsert(noticeCards.quota(v), { update: true });
          return true;
        }
        if (expanded || detached || !v?.id) return false;
        // a new window's warning: the × of an earlier one does not hold it back
        mailBubble.dismissed.delete('charles|' + String(v.id).slice(0, 80));
        mailBubble.add(noticeCards.quota(v));
        return true;
      });
      // Sistem nöbetçisi: abnormal CPU / RAM / disk → Slime sweats and names the app.
      const watchLog = require('./core/log.cjs').createLog(app.getPath('userData'), 'watchdog');
      const watchdog = new (require('./system/watchdog.cjs').Watchdog)({
        warn: (w) => {
          watchLog(w.metric, Math.round(w.value), w.app || '-');
          if (win.isDestroyed()) return;
          win.webContents.send('charles-sweat', w);
          mailBubble.add(noticeCards.watchdog(w));
        },
      });
      performanceHistory.onSample = (sample) => watchdog.check(sample);
      // New mail is checked 20 s after start and then every 2 minutes.
      if (!demo) {
        // v0.9.6: a failed poll (e.g. the encrypted store cannot be written) is logged, never an
        // unhandled rejection
        const pollPlugins = () =>
          void plugins.poll().catch((e) => perfLog?.('plugins poll failed', String(e?.message || e).slice(0, 120)));
        pluginTimer = setInterval(pollPlugins, 120000);
        setTimeout(pollPlugins, 20000);
      }
      safeHandler('plugins-status', () => plugins.status());
      safeHandler('plugins-configure', (id, v) => plugins.configure(id, v));
      safeHandler('attachment-name', (id) =>
        typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? String(extras.attachments.get(id)?.name || '') : '',
      );
      safeHandler('plugins-login', async (id) => {
        if (demo) throw Error('Önizlemede hesap bağlanmaz.');
        const result = await plugins.login(id);
        void plugins.poll();
        if (id === 'google') {
          profileSync?.resumeAuto?.(['not_connected', 'auth', 'needs_consent']);
          profileSync?.emit?.();
        }
        return result;
      });
      safeHandler('plugins-disconnect', (id) => {
        const result = plugins.disconnect(id);
        if (id === 'google') profileSync?.emit?.();
        return result;
      });
      safeHandler('plugins-settings', (v) => plugins.settings(v));
      safeHandler('plugins-list', (kind, q) => plugins.list(kind, q));
      safeHandler('plugins-home', (entity, action) => plugins.homeAction(entity, action));
      safeHandler('plugins-verify', (id) => plugins.verify(String(id || '')));
      weekly = new (require('./system/weekly.cjs').Weekly)(app.getPath('userData'));
      computerTime = new (require('./system/computer-time.cjs').ComputerTime)(
        app.getPath('userData'),
      );
      const sampleComputer = () =>
        computerTime.sample(Date.now(), powerMonitor.getSystemIdleState(300));
      usageForeground = foregroundReader();
      let samplingComputer = false;
      const sampleApplications = async () => {
        if (samplingComputer) return;
        samplingComputer = true;
        try {
          const value = await usageForeground.read();
          computerTime.sample(Date.now(), powerMonitor.getSystemIdleState(300), value?.app || null);
          computerTime.save();
        } finally {
          samplingComputer = false;
        }
      };
      sampleComputer();
      void sampleApplications();
      computerTimer = setInterval(() => void sampleApplications(), 15000);
      const weeklyRead = (period = 'current') => {
        if (!['current', 'previous'].includes(period)) throw Error('Geçersiz dönem.');
        sampleComputer();
        const report = weekly.read(Date.now(), period);
        return { ...report, ...computerTime.read(report.start, report.end, report.days) };
      };
      agent.on('telemetry', ({ room, event }) => weekly.record(room, event));
      const checkWeekly = () => {
        if (weekly.due()) {
          weekly.shown();
          win.webContents.send('weekly-summary', weeklyRead('previous'));
          if (!demo) {
            // v1.0.0: Windows already names the app above the toast; every language
            const lang = v2.data.language;
            const n = new Notification({
              title: noticeText.say(lang, 'Haftalık özet'),
              body: noticeText.say(lang, 'Geçen haftanın özeti hazır.'),
            });
            n.on('click', () => {
              expand(true, true);
              win.show();
              setTimeout(() => win.webContents.send('shortcut-action', 'weekly'), 300);
            });
            fullscreenGate.run('toast', 'toast:weekly', () => n.show());
          }
        }
      };
      weeklyTimer = setInterval(checkWeekly, 60000);
      setTimeout(checkWeekly, 10000);
      safeHandler('weekly-read', weeklyRead);
      safeHandler('weekly-enable', (v) => {
        if (typeof v !== 'boolean') throw Error('Invalid preference');
        weekly.data.enabled = v;
        weekly.save();
        return weekly.read();
      });
      watchStalls();
      // v0.7.4: the island window and the page are separate (see windowFacade above)
      islandWin = new BaseWindow({
        width: 700,
        height: 780,
        frame: false,
        transparent: true,
        hasShadow: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        show: false,
        icon: path.join(root, 'dist/icon.png'),
        title: 'Charles · Kişisel',
        backgroundColor: '#00000000',
      });
      // v1.0.5: `alwaysOnTop: true` alone means Electron's level "floating" (see applyTopmost)
      islandWin.setAlwaysOnTop(true, ISLAND_LEVEL);
      view = new WebContentsView({
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          backgroundThrottling: false,
          transparent: true,
        },
      });
      view.setBackgroundColor('#00000000');
      islandWin.contentView.setBackgroundColor?.('#00000000');
      islandWin.contentView.addChildView(view);
      win = windowFacade();
      fitView(islandWin);
      islandWin.on('resize', () => {
        if (activeWindow() === islandWin) fitView(islandWin);
      });
      // v0.9.0: the island (and Slime on the desktop) never has a taskbar button; only the app
      // window (Çalışma alanı) does. Windows can bring the button back when a window is shown
      // again, raised or given the focus, so it is taken off again each time.
      // v1.0.4: only then (and once a minute) is ITaskbarList asked for the island (offTaskbar)
      for (const event of ['show', 'focus', 'restore'])
        islandWin.on(event, () => {
          islandTaskbarDue = true;
        });
      for (const event of ['show', 'focus', 'restore'])
        islandWin.on(event, () => setImmediate(offTaskbar));
      taskbarTimer = setInterval(offTaskbar, 4000);
      startTopGuard();
      // a window with a separate page does not pass the keyboard focus on by itself
      islandWin.on('focus', () => {
        if (activeWindow() === islandWin && !view.webContents.isDestroyed()) view.webContents.focus();
        // v0.9.18: Windows puts the window it activates first on the topmost band
        if (mailBubble?.items?.length) setImmediate(() => mailBubble?.raise());
      });
      // v0.9.18: the only window the page may open is Charles' own (src/island/desktop-pet.ts)
      win.webContents.setWindowOpenHandler(({ url }) =>
        url === 'charles://app/pet.html' && petOut
          ? { action: 'allow', overrideBrowserWindowOptions: petWindowOptions() }
          : { action: 'deny' },
      );
      win.webContents.on('did-create-window', (w) => petWindowOpened(w));
      contentDrop = new (require('./system/content-drop.cjs').ContentDrop)({ BrowserWindow, screen, globalShortcut: demo ? { register: () => true, unregister: () => {} } : globalShortcut, temp: app.getPath('temp') });
      // v0.9.25: a page that died (out of memory, a crash) is loaded again, at most three times in
      // two minutes, and says what happened; before, the island stayed blank until a restart (CH-181).
      let pageDeaths = [];
      win.webContents.on('render-process-gone', (_event, details) => {
        voiceHeld = false;
        micArmedUntil = 0;
        forgetWhatsAppPanel();
        voice.stop();
        wakeVoice.stop();
        voiceAssistant?.stop('Arayüz yeniden başlatıldı.');
        setVoiceRoom(null);
        if (details?.reason === 'clean-exit' || win.isDestroyed()) return;
        // v1.0.5: during the first load loadFirstPage() tries again itself (and writes it down); a crash
        // there neither counts against the three reloads below nor shows the "closed unexpectedly" notice
        if (!firstPageLoaded) return;
        const now = Date.now();
        pageDeaths = [...pageDeaths.filter((t) => now - t < 120000), now];
        if (pageDeaths.length > 3) return;
        setTimeout(() => {
          if (win.isDestroyed()) return;
          win.webContents.once('did-finish-load', () =>
            setTimeout(() => eventToUi({ type: 'notice', data: 'Arayüz beklenmedik biçimde kapandı ve yeniden açıldı. Son eklediğin dosya çok büyük olabilir.' }), 1500),
          );
          win.webContents.reload();
        }, 800);
      });
      win.webContents.on('will-frame-navigate', previews.navigation);
      win.webContents.on('will-navigate', (event) => event.preventDefault());
      win.webContents.on('before-mouse-event',titleMouse);
      win.webContents.on('before-input-event', () => {
        lastInside = Date.now();
      });
      win.on('closed', () => app.quit());
      // v0.7.4: closing the island (Alt+F4, a stray close) never quits Charles; quitting is
      // in the tray menu (and Shift + × on the panel).
      win.on('close', (event) => {
        if (quitting) return;
        event.preventDefault();
        if (workspace) setWorkspace(false);
        else expand(false);
      });
      win.on('blur', () => {
        clearTimeout(blurTimer);
        blurTimer = setTimeout(() => {
          if (
            !win.isDestroyed() &&
            !win.isFocused() &&
            !workspace &&
            !panelPinned &&
            !dialogOpen &&
            !profileSync?.startupPrompt &&
            !profileSync?.restartPromptPending &&
            !(shelfHeld && !chatOpen) &&
            !mailBubble?.active() &&
            !mailBubble?.contains(screen.getCursorScreenPoint()) &&
            !petDrag &&
            Date.now() > dropHeldUntil &&
            Date.now() > expandGraceUntil &&
            !capture?.busy &&
            !colorPick?.busy &&
            !voiceHeld &&
            !agent.requests.size
          )
            expand(false);
        }, 250);
      });
      win.on('focus', () => clearTimeout(blurTimer));
      win.on('minimize', () => {
        if (workspace) return; // a normal app window may sit in the taskbar
        win.restore();
        expand(false);
      });
      // v0.6.0: the icon follows the Slime colour (app/core/app-icon.cjs); last one is reused.
      const savedIcon = path.join(app.getPath('userData'), 'app-icon.png');
      const image = nativeImage.createFromPath(
        fs.existsSync(savedIcon) ? savedIcon : path.join(root, 'dist/icon.png'),
      );
      tray = new Tray(image.resize({ width: 20, height: 20 }));
      if (fs.existsSync(savedIcon)) win.setIcon(image);
      safeHandler('app-icon', (dataUrl) =>
        require('./core/app-icon.cjs').applyIcon(dataUrl, {
          nativeImage,
          tray,
          win,
          userData: app.getPath('userData'),
          root,
        }),
      );
      tray.setToolTip('Charles · Kişisel');
      // v0.8.0: the tray menu is rebuilt when modules change (Modüller submenu)
      trayMenu = () => {
        if (!tray || tray.isDestroyed()) return;
        const en = !!v2?.data?.language && v2.data.language !== 'tr';
        const mods = (moduleRegistry?.list() || []).filter((m) => m.id !== 'download' && m.enabled && !m.error);
        tray.setContextMenu(trayTemplate(mods, en));
      };
      const trayTemplate = (mods, en) =>
        Menu.buildFromTemplate([
          { label: 'Aç', click: () => expand(true, true) },
          ...(mods.length
            ? [
                {
                  label: en ? 'Modules' : 'Modüller',
                  submenu: mods.map((m) => ({
                    label: m.name,
                    click: () => {
                      try {
                        moduleHost.open(m.id);
                      } catch (e) {
                        dialog.showErrorBox(m.name, e.message);
                      }
                    },
                  })),
                },
              ]
            : []),
          { label: 'Küçült', click: () => expand(false) },
          {
            label: 'Ayarlar',
            click: () => {
              expand(true, true);
              win.webContents.send('show-settings');
            },
          },
          { label: 'Çıkış', click: () => app.quit() },
        ]);
      trayMenu();
      tray.on('click', () => expand(!expanded, true));
      // Reminders (also the calendar ones from e-mails) pop up as a bubble under the island.
      function showAlert(item) {
        mailBubble.add(noticeCards.reminder(item));
        win.webContents.send('personal-alert', item);
        // v0.7.4: the panel opens so the reminder card is seen, and Windows shows it too.
        // v1.0.0 (taskbar): over a full-screen program both wait until it is left (restore()
        // activates the app window; the toast and the flash bring the taskbar up over a film)
        fullscreenGate.run('activate', 'open:reminder:' + item.id, () => {
          if (win.isDestroyed()) return;
          if (!workspace) expand(true);
          else if (win.isMinimized()) win.restore();
        });
        attention.ask('reminder:' + item.id);
        try {
          if (Notification.isSupported()) {
            const n = new Notification({
              title: noticeText.say(v2?.data?.language, item.kind === 'focus' ? 'Odak süresi bitti' : 'Hatırlatma'),
              body: String(item.title || '').slice(0, 200),
              silent: true,
            });
            n.on('click', () => {
              if (workspace) {
                win.show();
                win.focus();
              } else expand(true);
            });
            fullscreenGate.run('toast', 'toast:reminder:' + item.id, () => n.show());
          }
        } catch {}
      }
      reminderTimer = setInterval(() => {
        try {
          for (const item of personal.due()) showAlert(item);
        } catch (e) {
          eventToUi({ type: 'notice', data: e.message });
        }
      }, 1000);
      companion = new Companion({
        root,
        prefs: v2,
        demo,
        model: () => extras.prefs.defaultModel,
        eligible: () =>
          !!agent.readyAgent() &&
          !agent.list().some((r) => r.busy || r.pending) &&
          Date.now() - lastInside > 15000,
        send: (value) => {
          if (!win.isDestroyed()) win.webContents.send('companion-changed', value);
        },
      });
      safeHandler('companion-read', () => companion.snapshot());
      safeHandler('panel-resize', (height, save = false) => {
        if (!Number.isFinite(height)) throw Error('Geçersiz yükseklik.');
        dropHeldUntil = Date.now() + 2000;
        v2.data.height = Math.round(Math.max(480, Math.min(1200, height)));
        position();
        if (save) v2.save();
        return v2.data.height;
      });
      safeHandler('companion-save', (value) => {
        const oldSide = v2.data.side;
        const oldLanguage = v2.data.language;
        v2.update(value);
        if (v2.data.language !== oldLanguage) {
          moduleHost?.language(v2.data.language || 'tr');
          if (mailBubble?.items.length) void mailBubble.render();
          trayMenu();
        }
        position(oldSide !== v2.data.side);
        // Only a city change needs a new weather fetch; docking must not reset the weather.
        companion.refresh({ weather: value && 'city' in value });
        profileSync?.notifyChange();
        return companion.snapshot();
      });
      // v1.0.0 (perf2 P10): is this run in low-memory mode, and the restart its switch offers
      safeHandler('low-memory-active', () => !app.isHardwareAccelerationEnabled());
      safeHandler('app-restart', () => {
        // v1.0.5: the new host goes through Charles.exe (it hands over at the top of this file), which
        // starts the branded copy (Task Manager says "Charles")
        delete process.env.CHARLES_HOST;
        app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--autostart') });
        setTimeout(() => {
          app.quit();
          setTimeout(() => app.exit(0), 5000).unref();
        }, 300);
        return true;
      });
      safeHandler('weather-cities', (query) => companion.weather.cities(query));
      // v0.8.14: the five-day weather sheet (for the city chosen in the settings)
      safeHandler('weather-forecast', async () => {
        const city = v2?.data.city;
        if (!city) return { city: null };
        return companion.weather.forecast(city);
      });
      safeHandler('memory-import', async () => {
        dialogOpen = true;
        try {
          const r = await dialog.showOpenDialog(win.native, {
            properties: ['openFile'],
            title: 'ChatGPT hafıza özetini seç',
            filters: [{ name: 'Metin', extensions: ['txt', 'md'] }],
          });
          if (r.canceled) return null;
          const f = r.filePaths[0];
          if (fs.statSync(f).size > 20000) throw Error('Hafıza özeti en fazla 20 KB olabilir.');
          const text = fs.readFileSync(f, 'utf8');
          if (text.length > 2000)
            throw Error('Hafıza özeti en fazla 2000 karakter olabilir. Kısa bir özet seç.');
          return text;
        } finally {
          dialogOpen = false;
        }
      });
      safeHandler('layout-done', (id) => finishLayout(id));
      safeHandler('plugins-setup-start', async (id) => {
        const url = require('./plugins/oauth-setup.cjs').setupURL(id);
        if (pluginGuide) endPluginGuide();
        endPetOut();
        const previous = { detached, expanded, petPosition, workspace: !!workspace };
        // The guide needs the small Slime beside the browser: leave the app window for now,
        // it comes back when the guide ends.
        if (workspace) leaveWorkspaceQuietly();
        detachPet(true);
        pluginGuide = previous;
        petDrag = null;
        clearTimeout(blurTimer);
        guideBounds();
        win.showInactive();
        try {
          if (!demo && url) await shell.openExternal(url);
        } catch (e) {
          endPluginGuide();
          throw e;
        }
        return true;
      });
      safeHandler('plugins-setup-page', async (id, step) => {
        const url = require('./plugins/oauth-setup.cjs').setupURL(id, step);
        if (!demo) await shell.openExternal(url);
        return true;
      });
      safeHandler('plugins-setup-end', () => {
        endPluginGuide();
        return true;
      });
      safeHandler('plugins-import-google', async () => {
        const seq = beginDialog();
        try {
          const picked = await dialog.showOpenDialog(win.native, {
            title: 'Google Desktop OAuth JSON dosyasını seç',
            properties: ['openFile'],
            filters: [{ name: 'Google OAuth JSON', extensions: ['json'] }],
          });
          if (picked.canceled) return null;
          const file = picked.filePaths[0];
          if (fs.statSync(file).size > 50000) throw Error('Yapılandırma dosyası çok büyük.');
          return plugins.configure(
            'google',
            require('./plugins/oauth-setup.cjs').googleConfig(fs.readFileSync(file, 'utf8')),
          );
        } finally {
          endDialog(seq, true);
        }
      });
      safeHandler('pet-detach', (value) => detachPet(value));
      safeHandler('pet-home', () => {
        endPetOut();
        return true;
      });
      safeHandler('content-read', (pick) => {
        if (!contentTarget) throw Error('Okunacak bir hedef yok; Charles’ı yeniden içeriğin üzerine bırak.');
        return readDropped(contentTarget, Number.isInteger(pick) ? pick : -1);
      });
      safeHandler('content-forget', () => {
        contentTarget = null;
        return true;
      });
      safeHandler('panel-pointer-enter', () => {
        const p = screen.getCursorScreenPoint();
        if (dictation?.hover(p) || mailBubble?.contains(p)) {
          mailBubble?.hover(p);
          if (!workspace && !ignoringPointer) {
            ignoreIslandPointer(true);
            ignoringPointer = true;
          }
          return false;
        }
        if (ignoringPointer) {
          const b = visibleBounds;
          if (b && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height) {
            win.setIgnoreMouseEvents(false);
            ignoringPointer = false;
          }
        }
        return true;
      });
      safeHandler('pet-drag-move', () => {
        movePetDrag(screen.getCursorScreenPoint());
        return true;
      });
      safeHandler('pet-drag', (active, origin) => {
        if (active === true) {
          const now = screen.getCursorScreenPoint();
          const p =
            origin &&
            Number.isFinite(origin.x) &&
            Number.isFinite(origin.y) &&
            Math.hypot(origin.x - now.x, origin.y - now.y) < 500
              ? origin
              : now;
          stopPetPhysics();
          clearInterval(petFlight);
          petFlight = null;
          const b = (petOut && petWin && !petWin.isDestroyed() ? petWin : win).getBounds();
          const { PET_SIZE } = require('./core/desktop-pet.cjs');
          petDrag = {
            id: ++petDragId,
            // where a reading sends him back to: his place, or the spot he was already left at
            origin: { position: petPosition && { ...petPosition }, spot: detached || petOut ? { x: b.x, y: b.y } : null },
            start: p,
            moved: false,
            samples: [],
            offset: detached || petOut
              ? { x: p.x - b.x, y: p.y - b.y }
              : { x: Math.round(PET_SIZE * 0.39), y: Math.round(PET_SIZE * 0.39) },
          };
          contentDrop?.begin();
        } else {
          const drag = petDrag;
          petDrag = null;
          const target = contentDrop?.end();
          const waiting = contentWaiting;
          contentWaiting = null;
          if ((detached || petOut) && petPosition && drag?.moved) {
            v2.data.petPosition = petPosition;
            v2.save();
          }
          if (drag?.moved && (detached || petOut)) {
            if (target?.cancelled) sendPetBack(drag.origin);
            else if (target?.refused) finishDrop(target.refused, drag);
            else if (target) void readDropped(target, -1, drag);
            else {
              releasePet(drag.samples);
              if (waiting) showContentCard(waiting);
            }
          } else if (waiting) showContentCard(waiting);
        }
        return true;
      });
      // The island shows the quota of the provider behind the selected model. The renderer
      // names that provider; without one the main AI chosen in settings is used.
      safeHandler('usage-read', async (force = false, requested = null) => {
        const known = ['gpt', 'gemini', 'claude', 'cursor', 'abacus', 'evren', 'copilot', 'local'];
        const provider = known.includes(requested)
          ? requested
          : agent.providers?.enabled.primary || 'gpt';
        if (demo) return { provider, fiveHour: null, weekly: null, credits: null, updatedAt: null };
        // v1.2.4: a model on this computer has no allowance to run out of
        if (provider === 'local')
          return { provider, fiveHour: null, weekly: null, credits: null, updatedAt: Date.now(), unavailable: 'Bu bilgisayarda çalışır · kullanım sınırı yok' };
        // v0.8.0: the Abacus AI command line tool reports no usage limits
        if (provider === 'abacus')
          return { provider, fiveHour: null, weekly: null, credits: null, updatedAt: Date.now(), unavailable: 'Bilgi yok' };
        // v1.0.2: GitHub Copilot usage reader (returns real quota if exposed by source, never fabricates)
        if (provider === 'copilot') return agent.providers.copilotUsage(force === true);
        if (provider === 'gemini') return agent.providers.usage(force === true);
        if (provider === 'claude') return agent.providers.claudeUsage.read(force === true);
        // v0.9.6: EVREN reports its daily token quota (60 s cache in the provider)
        if (provider === 'evren') return agent.providers.evrenUsage(force === true);
        if (provider === 'cursor') {
          // v0.7.0: read from Cursor's usage service with the CLI's own session (60 s cache)
          if (force !== true && cursorQuota && Date.now() - cursorQuota.updatedAt < 60000)
            return cursorQuota;
          cursorQuota = await require('./usage/cursor-usage.cjs').cursorUsage();
          return cursorQuota;
        }
        // v0.9.6: any connected Codex reads the account's quota (a chat's own may not be up yet)
        const codex = agent.readyAgent();
        if (!codex) return { provider, fiveHour: null, weekly: null, credits: null, updatedAt: null };
        return { provider, ...(await codex.usage()) };
      });
      safeHandler('performance-read', () => performanceHistory.read());
      safeHandler('performance-set', (v) => performanceHistory.set(v));
      safeHandler('performance-clear', () => performanceHistory.clear());
      safeHandler('personal-read', () => personal.data);
      safeHandler('profile-guide', () => profileTransfer.guide());
      safeHandler('profile-preview', (raw) => profileTransfer.preview(raw));
      safeHandler('profile-save', (items) => {
        const result = profileTransfer.save(personal, items);
        win.webContents.send('personal-changed', result.data);
        profileSync?.notifyChange();
        return result.added;
      });
      safeHandler('personal-edit', ({ action, args }) => {
        if (action === 'access' && agent.list().some((r) => r.busy || r.pending))
          throw Error('Erişimi değiştirmeden önce çalışan işleri durdur.');
        const value = personal.edit(action, args);
        // v1.0.0 (bughunt): a reminder done (deleted) or a focus timer paused / resumed meanwhile
        if (action === 'reminder-delete' || action === 'timer-toggle') dropReminderAlert(args?.id);
        if (action === 'appearance' && mailBubble?.items.length) void mailBubble.render();
        position();
        win.setOpacity(1);
        win.webContents.send('personal-changed', value);
        profileSync?.notifyChange();
        return value;
      });
      safeHandler('clipboard-copy', async (text, html) => {
        if (typeof text !== 'string' || text.length > 300000) throw Error('Metin çok uzun.');
        // v0.8.5: formulas also go as HTML with MathML, so Word / OneNote paste an equation
        if (typeof html === 'string' && html.length <= 300000) await clip.writeRich(clipboard, require('electron').ClipboardItem, text, html);
        else await clipboard.writeText(text);
      });
      // Generated images (src/chat/image-card.ts): İndir → save dialog, Kopyala → clipboard.
      // v0.9.26: the format is read from the bytes (app/files/image-actions.cjs); GIF too
      const pictures = require('./files/image-actions.cjs');
      const imageData = pictures.imageData;
      // v0.9.18: the right-click menu's Yapıştır: the same paste as Ctrl+V (text and pictures)
      safeHandler('edit-paste', () => {
        win.webContents.paste();
        return true;
      });
      // v0.9.26: "Bir kopyasını indir" saves a copy under a name the user picks; the source stays
      // where it is. Windows' own dialog asks before replacing a file that exists.
      safeHandler('image-save', async (dataUrl, name) => {
        const { ext, bytes } = imageData(dataUrl);
        const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
        const lang = v2?.data?.language || 'tr';
        const r = await dialog.showSaveDialog(win.native, {
          title: lang === 'tr' ? 'Görseli kaydet' : 'Save picture',
          defaultPath: path.join(app.getPath('pictures'), pictures.safeName(typeof name === 'string' ? name : '', ext, `Charles-gorsel-${stamp}`)),
          filters: [{ name: ext.toUpperCase(), extensions: ext === 'jpg' ? ['jpg', 'jpeg'] : [ext] }],
        });
        if (r.canceled || !r.filePath) return false;
        const target = pictures.withExtension(r.filePath, ext);
        // the dialog asked about the name it saw; a name that only got its extension here is new
        await fs.promises.writeFile(target, bytes, { flag: target === r.filePath ? 'w' : 'wx' }).catch((e) => {
          if (e.code === 'EEXIST') throw Error('Bu adla bir dosya zaten var; başka bir ad seç.');
          throw e;
        });
        return true;
      });
      safeHandler('image-copy', async (dataUrl) => {
        const { bytes } = imageData(dataUrl);
        const image = nativeImage.createFromBuffer(bytes);
        if (image.isEmpty()) throw Error('Görsel kopyalanamadı.');
        // PNG keeps every pixel and the transparency
        await clip.writePicture(clipboard, require('electron').ClipboardItem, image.toPNG());
        return true;
      });
      // v0.9.26: "Sohbete ekle": the picture becomes a real attachment of the message box, the same
      // way a picked file does (inbox copy, reading, sending to the AI). Nothing is sent by this.
      safeHandler('image-attach', (dataUrl, name) => {
        const { ext, bytes } = imageData(dataUrl);
        const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'charles-attach-'));
        try {
          const file = path.join(dir, pictures.safeName(typeof name === 'string' ? name : '', ext, 'Görsel'));
          fs.writeFileSync(file, bytes, { flag: 'wx' });
          return attachment(extras.ingest(file));
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      });
      safeHandler('history-manage', async (args) => {
        const result = await agent.manage(args);
        // v1.3.0: the kept file copies of a deleted chat go with it
        if (args?.action === 'delete' && args.id && !agent.rooms.has(String(args.id))) void checkpoints.forgetChat(String(args.id)).catch(() => {});
        profileSync?.notifyChange();
        return result;
      });
      // v0.8.9: searching chats happens here (the list no longer carries every chat's text)
      safeHandler('history-page', (id,before) => agent.page(id,before));
      safeHandler('history-search', (q) => agent.search(q));
      // v0.8.9: pictures Charles generated are kept as files next to the history
      safeHandler('history-image', async (name, thumbnail = false) => {
        if (typeof name !== 'string' || !/^[0-9a-f]{40}\.(png|jpg|webp|gif)$/.test(name)) throw Error('Geçersiz görsel.');
        const file = path.join(app.getPath('userData'), 'history-images', name);
        if (thumbnail === true) {
          const source = await nativeImage.createThumbnailFromPath(file,{width:240,height:160});
          if (source.isEmpty()) throw Error('Önizleme oluşturulamadı.');
          return source.toDataURL();
        }
        const ext = name.split('.').pop();
        return `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,` + await fs.promises.readFile(file,'base64');
      });
      // v1.1.0: a chat out to a file and back in (app/ai/chat-transfer.cjs), through Windows' own Save and
      // Open windows; the person picks the place every time
      const chatEn = () => !!v2?.data?.language && v2.data.language !== 'tr';
      const chatFileDialog = async (open, options) => {
        dialogOpen = true;
        clearTimeout(blurTimer);
        try {
          return open ? await dialog.showOpenDialog(win.native, options) : await dialog.showSaveDialog(win.native, options);
        } finally {
          dialogOpen = false;
        }
      };
      safeHandler('chat-export', async (id) => {
        const transfer = require('./ai/chat-transfer.cjs');
        const room = agent.rooms.get(String(id || '')) || agent.current;
        if (!room) throw Error('Sohbet bulunamadı.');
        const { savedEvents } = require('./ai/sessions.cjs');
        const events = savedEvents(room.events, { imageDir: room.temporary ? null : agent.imageDir });
        if (!events.some((e) => e.type === 'history-user' || e.type === 'history-local')) throw Error('Bu sohbette henüz mesaj yok.');
        const result = await chatFileDialog(false, {
          title: chatEn() ? 'Export chat' : 'Sohbeti dışarı aktar',
          defaultPath: path.join(app.getPath('documents'), transfer.fileName(room.name) + '.' + transfer.EXTENSION),
          filters: [{ name: chatEn() ? 'Charles chat' : 'Charles sohbeti', extensions: [transfer.EXTENSION] }],
        });
        if (result.canceled || !result.filePath) return { saved: false };
        const data = JSON.stringify(transfer.exportChat(room, { events, imageDir: agent.imageDir, appVersion: app.getVersion() }));
        const part = result.filePath + '.part-' + process.pid;
        fs.writeFileSync(part, data);
        fs.renameSync(part, result.filePath);
        return { saved: true, name: path.basename(result.filePath) };
      });
      safeHandler('chat-import', async () => {
        const transfer = require('./ai/chat-transfer.cjs');
        const result = await chatFileDialog(true, {
          title: chatEn() ? 'Import chat' : 'Sohbeti içeri aktar',
          properties: ['openFile'],
          filters: [{ name: chatEn() ? 'Charles chat' : 'Charles sohbeti', extensions: [transfer.EXTENSION, 'json'] }],
        });
        const file = !result.canceled && result.filePaths?.[0];
        if (!file) return { imported: false };
        if (fs.statSync(file).size > transfer.MAX_FILE_BYTES) throw Error('Bu dosya bir sohbet için çok büyük.');
        const id = transfer.importChat(agent, fs.readFileSync(file, 'utf8'));
        win.webContents.send('agent-event', { type: 'sessions', data: agent.uiList() });
        win.webContents.send('folders-changed');
        profileSync?.notifyChange();
        return { imported: true, id };
      });
      const folderStore = new (require('./ai/chat-folders.cjs').ChatFolders)(agent);
      safeHandler('folders-read', scope => folderStore.state(scope || {}));
      safeHandler('session-neighbor', direction => {
        const rows = agent.list();
        if (!rows.length) return null;
        const active = Math.max(0,rows.findIndex(r => r.active));
        return rows[(active + (direction === 'next' ? 1 : -1) + rows.length) % rows.length].id;
      });
      safeHandler('folders-edit', args => {
        folderStore.edit(args);
        win.webContents.send('folders-changed');
        profileSync?.notifyChange();
        return true;
      });
      classifier = new (require('./ai/chat-classifier.cjs').ChatClassifier)(
        agent,
        folderStore,
        root,
        () => {
          win.webContents.send('folders-changed');
          profileSync?.notifyChange();
        },
      );
      safeHandler('folders-classify', async () => {
        if (demo) throw Error('Önizlemede AI hesabı kullanılmaz.');
        const name = await classifier.run(true);
        return {
          state: folderStore.state({}),
          message: name
            ? 'Sınıflandırıldı: ' + name
            : 'Sınıflandırılacak sohbet yok veya bir iş sürüyor.',
        };
      });
      classifierTimer = setInterval(() => {
        if (!demo) void classifier.run().catch(() => {});
      }, 60000);
      safeHandler('panel-pin', (value) => {
        if (value !== undefined) {
          if (typeof value !== 'boolean') throw Error('Geçersiz ayar.');
          panelPinned = value;
          clearTimeout(blurTimer);
          applyTopmost();
        }
        return panelPinned;
      });
      let mediaNote = '', spotifyTrack = null;
      safeHandler('spotify-lyrics', async () => {
        if (!extras.prefs.spotifyLyrics) return { disabled: true };
        if (!spotifyTrack) return { lines: [] };
        return require('./system/lyrics.cjs').lookup(spotifyTrack);
      });
      safeHandler('spotify-search', query => {
        if (typeof query !== 'string' || query.length > 500 || !query.trim()) return false;
        return shell.openExternal('spotify:search:' + encodeURIComponent(query));
      });
      // v0.9.20: Windows says when the player changed, so the page need not keep asking
      desktop.onMediaChange(() => {
        if (win && !win.isDestroyed()) win.webContents.send('media-changed');
      });
      safeHandler('media-control', async (action) => {
        require('./system/media-request.cjs').mediaRequest(action);
        const r = await desktop.media(action);
        if (action?.action === 'volume') return r;
        spotifyTrack = r?.ok && r.title && r.artist ? { title: r.title, artist: r.artist, duration: r.duration } : null;
        // v0.8.15: which part of Windows' media connection hung (or that Spotify's window was
        // read instead) goes to logs/perf.log once per change, for the next fix
        const note = r?.restart || r?.reason === 'timeout' ? 'timeout at ' + (r.stage || '?') : r?.fallback ? 'window title' : r?.ok ? 'session' : String(r?.reason || '');
        if (note !== mediaNote) {
          mediaNote = note;
          perfLog('media', note);
        }
        return r;
      });
      safeHandler('boot', () => ({
        onboarding: !personal.data.onboarded,
        companion: v2.data,
        cwd: agent.current.cwd,
        demo,
        expanded,
        autoStart: autoStartEnabled(),
        version: app.getVersion(),
        recoveryWarnings: [personal.recoveryWarning, agent.recoveryWarning].filter(Boolean),
        personal: personal.data,
        extras: extras.settings(),
        sessions: agent.uiList(),
        room: agent.snapshot(),
        displays: screen.getAllDisplays().map((d) => ({
          id: String(d.id),
          name: d.label || `Ekran ${d.id}`,
          width: d.size.width,
          height: d.size.height,
          x: d.bounds.x,
          y: d.bounds.y,
        })),
      }));
      safeHandler('startup-model', (value) =>
        value === undefined ? (extras.prefs.startupModel ?? null) : extras.setStartupModel(value),
      );
      // The model picked in the chat is also the "main AI": background jobs (mail triage,
      // chat folders) and the quota panel follow its provider.
      safeHandler('default-model', (value) => {
        const result = extras.setDefaultModel(value);
        // v1.2.4: a model on this computer never becomes the main AI: background jobs (mail triage) would
        // load gigabytes into the graphics card on their own. They stay with the account they were on.
        const main = teams.leadOf(value) || ''; // a team: the account its lead runs on
        if (/^local:/.test(main) || (value && !main)) return result;
        const provider = /^(gemini|claude|cursor|abacus|evren|copilot):/.test(main)
          ? main.split(':')[0]
          : 'gpt';
        if (agent.providers && agent.providers.enabled.primary !== provider) {
          agent.providers.enabled.primary = provider;
          try {
            fs.writeFileSync(agent.providers.enabledFile, JSON.stringify(agent.providers.enabled));
          } catch {}
        }
        return result;
      });
      safeHandler('voice-arm', () => {
        if (micBlocked()) throw Error('Mikrofon kapalı. Üstteki mikrofon simgesinden açabilirsin.');
        if (!voice.available()) throw Error('Yerel ses modeli bulunamadı.');
        if (voiceHeld || voiceRoom || voice.job) throw Error('Önce ses işlemini durdur.');
        voiceHeld = true;
        micArmedUntil = Date.now() + 15000;
        clearTimeout(blurTimer);
        return true;
      });
      safeHandler('wake-enable', (value) => {
        if (typeof value !== 'boolean') throw Error('Geçersiz uyandırma tercihi.');
        wakeAllowed = value;
        v2.data.wakeEnabled = value;
        v2.save();
        if (!value) wakeVoice.stop();
        return value;
      });
      safeHandler('wake-arm', () => {
        if (micBlocked()) throw Error('Mikrofon kapalı. Üstteki mikrofon simgesinden açabilirsin.');
        if (voiceHeld || voiceRoom || demo || !v2.data.wakeEnabled || !wakeVoice.available())
          throw Error('Hey Charles etkin değil veya yerel model bulunamadı.');
        wakeAllowed = true;
        micArmedUntil = Date.now() + 15000;
        return true;
      });
      safeHandler('wake-stop', () => wakeVoice.stop());
      safeHandler('wake-training-arm', () => {
        if (micBlocked()) throw Error('Mikrofon kapalı. Üstteki mikrofon simgesinden açabilirsin.');
        if (voiceHeld || voice.job) throw Error('Önce etkin ses işlemini bitir.');
        micArmedUntil = Date.now() + 15000;
        return true;
      });
      safeHandler('wake-training-sample', async (bytes, training) => {
        const b = require('./voice/voice.cjs').validateWave(bytes);
        if (b.length > 160044) throw Error('Kayıt çok uzun.');
        let sum = 0;
        for (let i = 44; i < b.length; i += 2) sum += (b.readInt16LE(i) / 32768) ** 2;
        let text;
        try {
          text = await wakeVoice.transcribe(bytes);
        } finally {
          // Calibration can run with wake listening disabled.
          if (!v2.data.wakeEnabled) wakeVoice.stop();
        }
        const profile = require('./voice/wake-profile.cjs');
        if (training) profile.sample(text);
        return {
          text,
          rms: Math.sqrt(sum / ((b.length - 44) / 2)),
          hit: profile.match(text, v2.data.wakeProfile),
        };
      });
      safeHandler('wake-training-save', (samples) => {
        v2.data.wakeProfile =
          samples === null ? null : require('./voice/wake-profile.cjs').profile(samples);
        return v2.save();
      });
      safeHandler('wake-check', async (bytes) => {
        if (!wakeAllowed || micBlocked() || voiceHeld || voiceRoom || voice.job) return false;
        if (bytes?.length > 160044) throw Error('Uyandırma kaydı çok uzun.');
        // v1.0.0: an empty transcript ([BLANK_AUDIO]) is "not the phrase", not an error
        const text = await wakeVoice.transcribe(bytes, { empty: true });
        return !!text && require('./voice/wake-profile.cjs').match(text, v2.data.wakeProfile);
      });
      safeHandler('voice-assistant-status', (update) => voiceAssistant.status(update));
      safeHandler('voice-assistant-key', async (args = {}) => {
        if (demo) throw Error('Önizleme modunda anahtar değiştirilmez.');
        const p = voiceAssistant.prefs();
        const lang = p.language || (v2.data.language === 'en' ? 'en' : 'tr');
        const speechStatus = await voiceSpeech.change(args, lang);
        if (args.activate && (args.action === 'save' || args.action === 'migrate') && speechStatus.configured) {
          const latest = voiceAssistant.prefs();
          voiceAssistant.save({
            ...latest,
            engine: 'google',
            voices: {
              ...latest.voices,
            },
          });
        }
        return voiceAssistant.status();
      });
      safeHandler('voice-assistant-key-page', () =>
        shell.openExternal('https://aistudio.google.com/api-keys'),
      );
      safeHandler('voice-assistant-microsoft-key', async (args = {}) => {
        if (demo) throw Error('Önizleme modunda anahtar değiştirilmez.');
        const p = voiceAssistant.prefs();
        const lang = p.language || (v2.data.language === 'en' ? 'en' : 'tr');
        const speechStatus = await voiceSpeech.changeMicrosoft(args, lang);
        if (args.activate && args.action === 'save' && speechStatus.microsoftConfigured) {
          const latest = voiceAssistant.prefs();
          voiceAssistant.save({
            ...latest,
            engine: 'microsoft',
            voices: {
              ...latest.voices,
            },
          });
        }
        return voiceAssistant.status();
      });
      safeHandler('voice-assistant-microsoft-key-page', () =>
        shell.openExternal('https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices'),
      );
      safeHandler('voice-assistant-preview', (opts = {}) => voiceSpeech.preview(opts));
      safeHandler('voice-assistant-start', () => {
        if (demo) throw Error('Önizleme modunda sesli asistan başlatılmaz.');
        if (micBlocked()) throw Error('Mikrofon kapalı. Üstteki mikrofon simgesinden açabilirsin.');
        if (!voice.available()) throw Error('Yerel ses modeli bulunamadı. Ses kurulumunu çalıştır.');
        if (voiceHeld || voice.job || agent.busy) throw Error('Önce etkin işlemi bitir.');
        clearTimeout(blurTimer);
        wakeVoice.stop();
        const id = voiceAssistant.start();
        voiceHeld = true;
        micArmedUntil = Date.now() + 30000;
        setVoiceRoom(agent.active);
        return { id, p: voiceAssistant.prefs() };
      });
      safeHandler('voice-assistant-turn', async (args = {}) => {
        if (demo) throw Error('Önizleme modunda sesli asistan çalışmaz.');
        if (!voiceAssistant.active()) throw Error('Ses oturumu açık değil.');
        micArmedUntil = Date.now() + 30000;
        return voiceAssistant.turn(args);
      });
      safeHandler('voice-assistant-speak', (args = {}) => voiceAssistant.speakReply(args));
      safeHandler('voice-assistant-speak-local', async (args = {}) => {
        const p = voiceAssistant.prefs();
        const lang = args.language === 'en' ? 'en' : args.language === 'tr' ? 'tr' : p.language || 'tr';
        return voiceSpeech.speak(
          {
            token: String(args.token || 'local:' + Date.now()),
            p: { ...p, language: lang, engine: 'piper' },
            output: String(args.text || ''),
            private: true,
          },
          true,
        );
      });
      safeHandler('voice-assistant-interrupt', () => voiceAssistant.interruptSpeech());
      safeHandler('voice-assistant-speech-done', (id) => voiceAssistant.markSpeechEnded(id));
      safeHandler('voice-assistant-stop', (reason = '', id) => {
        if (!voiceAssistant.active() || (id && id !== voiceAssistant.activeSessionId())) return false;
        voiceAssistant.stop(typeof reason === 'string' ? reason : '');
        voiceHeld = false;
        micArmedUntil = 0;
        setVoiceRoom(null);
        return true;
      });
      safeHandler('voice-transcribe', async (bytes) => {
        if (!voiceHeld || voiceRoom) throw Error('Önce mikrofon düğmesine bas.');
        micArmedUntil = 0;
        try {
          return await voice.transcribe(bytes);
        } finally {
          voiceHeld = false;
          lastInside = Date.now();
        }
      });
      safeHandler('voice-speak', (text) => voice.speak(text, v2.data.language));
      safeHandler('voice-stop', () => {
        if (voiceRoom) return false;
        micArmedUntil = 0;
        voiceHeld = false;
        voice.stop();
        lastInside = Date.now();
      });
      // v0.6.5: the microphone button in the panel header. While it is off nothing in Charles
      // may open the microphone (Hey Charles, dictation, voice assistant, wake training).
      safeHandler('mic-privacy', (value) => {
        if (value !== undefined && value !== null) {
          if (typeof value !== 'boolean') throw Error('Geçersiz mikrofon tercihi.');
          extras.setMicOff(value);
          dictation?.pause(value);
          if (value) {
            dictation?.cancel();
            micArmedUntil = 0;
            voiceHeld = false;
            try {
              wakeVoice.stop();
            } catch {}
            try {
              voiceAssistant?.stop('Mikrofon kapatıldı.');
              setVoiceRoom(null);
            } catch {}
            try {
              voice.stop();
            } catch {}
          }
        }
        return micBlocked();
      });
      safeHandler('settings', (value) => {
        const result = extras.settings(value);
        position();
        win.webContents.send('extras-changed', result);
        profileSync?.notifyChange();
        return result;
      });
      // Serialize first-launch registration and manual toggles so an opt-out always wins.
      let menuQueue=Promise.resolve();
      function setExplorerMenu(enabled){
        const job=menuQueue.then(async()=>{
          if(demo || process.platform!=='win32'||typeof enabled!=='boolean') throw Error('Windows');
          const result=await explorer.register(root,enabled);
          if(!(enabled?['modern','classic']:['removed']).includes(result))throw Error('Windows Explorer');
          personal.data.explorerMenu=result;
          personal.data.explorerRegistration=path.resolve(root,'setup','menu-v2');
          personal.save();
          if(win&&!win.isDestroyed())win.webContents.send('personal-changed',personal.data);
          return result;
        });
        menuQueue=job.catch(()=>{});
        return job;
      }
      safeHandler('explorer-menu',setExplorerMenu);
      let calculator;
      async function openCalculator() {
        if(!calculator || calculator.isDestroyed()){
          const w=calculator=new BrowserWindow({width:632,height:630,minWidth:470,minHeight:460,show:false,
            icon:path.join(root,'dist/icon.png'),autoHideMenuBar:true,backgroundColor:'#17181b',
            webPreferences:{sandbox: true, contextIsolation: true, nodeIntegration: false}});
          w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
          w.webContents.on('will-navigate',e=>e.preventDefault());
          w.on('closed',()=>{if(calculator===w) calculator=null;});
          try{await w.loadURL('charles://app/calculator.html?lang='+encodeURIComponent(v2.data.language||'tr'));}
          catch(e){if(calculator===w)calculator=null;w.destroy();throw e;}
        }
        if(calculator?.isMinimized())calculator.restore();
        // Briefly pulse topmost so the calculator window surfaces cleanly above the always-on-top island.
        try { calculator?.setAlwaysOnTop(true); } catch {}
        calculator?.show();
        calculator?.moveTop?.();
        calculator?.focus();
        try { calculator?.setAlwaysOnTop(false); } catch {}
      }
      safeHandler('calculator', openCalculator);
      // v1.3.3: the installed WhatsApp app, or WhatsApp Web in the browser. Both addresses are fixed;
      // nothing from the page is passed on.
      safeHandler('whatsapp-desktop', async () => {
        const { hasProtocol } = require('./system/open-with.cjs');
        if (process.platform === 'win32' && hasProtocol((url) => app.getApplicationNameForProtocol(url), 'whatsapp://')) {
          try {
            await shell.openExternal('whatsapp://');
            return 'desktop';
          } catch {} // registered but did not start: use the browser
        }
        await shell.openExternal('https://web.whatsapp.com/');
        return 'web';
      });

      async function runCharlesAction(action, roomId, en = false) {
        if (demo) throw Error('Önizleme modunda bu işlem yapılamaz.');
        if (roomId !== agent.active) throw Error('Sohbet değişti. İşlem yapılmadı.');
        if (!action.tool && agent.rooms.get(roomId)?.temporary)
          return en
            ? 'I do not save calendar events or reminders from a temporary chat.'
            : 'Geçici sohbetten takvime veya hatırlatıcılara kayıt yapmıyorum.';
        return performCharlesAction(action, {
          personal,
          en,
          writer: action.calendar ? plugins.calendarWriter() : null,
          open: async (tool) => {
            if (tool === 'calculator') return openCalculator();
            if (workspace) setWorkspace(false);
            expand(true, true, false);
            signalUi('charles-open-tool', tool);
          },
          changed: (kind) => {
            if (kind === 'personal') signalUi('personal-changed', personal.data);
            else {
              dropCalendarCache();
              signalUi('charles-calendar-changed');
            }
          },
        });
      }
      const links = require('./ai/chat-links.cjs');
      safeHandler('session-new', () => {
        voiceAssistant?.stop('Sohbet değişti.');
        return agent.add();
      });
      safeHandler('session-temporary', () => {
        voiceAssistant?.stop('Sohbet değişti.');
        return agent.add(true);
      });
      safeHandler('session-branch', args => links.branch(agent,{...args,label:
        ({en:'Branch',de:'Zweig',fr:'Branche',es:'Rama',zh:'分支'})[v2.data.language]||'Dal'}));
      safeHandler('session-link', args => links.setLink(agent,args));
      safeHandler('side-question',links.sideQuestions(agent,root,path.join(app.getPath('userData'),'chat-workspace'),demo));
      safeHandler('session-select', (id) => {
        if (id !== agent.active) voiceAssistant?.stop('Sohbet değişti.');
        return agent.select(id);
      });
      safeHandler('session-close', () => {
        const closingId = String(agent.active || '');
        voiceAssistant?.stop('Sohbet kapatıldı.');
        const result = agent.close();
        if (closingId) {
          try {
            mcpPermissions?.clearSession?.(closingId);
          } catch {}
          try {
            void mcpManager?.releaseScope?.(closingId);
          } catch {}
        }
        return result;
      });
      safeHandler('open-project', async () => {
        const dir = agent.current.cwd;
        if (!dir) throw Error('Önce proje seçin.');
        const error = await shell.openPath(dir);
        if (error) throw Error(error);
      });
      function attachment(item) {
        if (item.kind === 'gif') {
          // v0.9.25: the bytes travel as binary (structured clone). A 128-256 MB GIF used to go
          // as base64 text that the page turned into an array of numbers, and the page ran out
          // of memory (CH-181). Only a small GIF keeps its animated data-URL preview.
          // a copy: the bytes must not stay on the attachment record that the main process keeps
          const bytes = fs.readFileSync(extras.attachments.get(item.id).path);
          const out = { ...item, gif: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length) };
          if (bytes.length <= 8 * 1024 * 1024) out.thumbnail = 'data:image/gif;base64,' + bytes.toString('base64');
          return out;
        }
        if (item.kind === 'image') {
          const img = nativeImage.createFromPath(extras.attachments.get(item.id).path);
          if (!img.isEmpty()) {
            const size = img.getSize(),
              ratio = Math.min(112 / size.width, 80 / size.height, 1);
            item.thumbnail = img
              .resize({
                width: Math.max(1, Math.round(size.width * ratio)),
                height: Math.max(1, Math.round(size.height * ratio)),
                quality: 'good',
              })
              .toDataURL();
          }
        }
        return item;
      }
      extrasAttachment = (file) => attachment(extras.ingest(file, { untrusted: 'content' }));
      /** What a sent message shows and keeps of its attachments. */
      async function shownAttachments(ids) {
        const out = [];
        for (const id of ids) {
          const a = extras.attachments.get(id);
          if (!a) throw Error('Ek bulunamadı.');
          let thumbnail = null,
            preview = null;
          if (a.kind === 'image' || a.kind === 'gif') {
            const img = nativeImage.createFromPath(a.path);
            if (!img.isEmpty()) {
              const size = img.getSize(),
                ratio = Math.min(1, 320 / size.width, 240 / size.height);
              // v0.9.24: the small picture lives in the chat's history: with many of them it is
              // smaller and JPEG, or a thousand pictures would make that file enormous
              const many = ids.length > 24,
                fit = many ? Math.min(1, 160 / size.width, 120 / size.height) : ratio;
              const small = img.resize({
                width: Math.max(1, Math.round(size.width * fit)),
                height: Math.max(1, Math.round(size.height * fit)),
              });
              thumbnail = many ? 'data:image/jpeg;base64,' + small.toJPEG(62).toString('base64') : small.toDataURL();
              // v0.9.1: a large copy for the full-size view (a click on the picture in the chat),
              // kept as a file next to the history like Charles' own pictures
              try {
                const { storeImage } = require('./ai/sessions.cjs');
                const dir = path.join(app.getPath('userData'), 'history-images');
                const big = Math.min(1, 1920 / size.width, 1440 / size.height);
                // v0.9.15: a pasted picture keeps every pixel (it exists nowhere else)
                const data =
                  a.pasted
                    ? 'data:image/png;base64,' + fs.readFileSync(a.path).toString('base64')
                    : a.kind === 'gif' && fs.statSync(a.path).size <= 8 * 1024 * 1024
                    ? 'data:image/gif;base64,' + fs.readFileSync(a.path).toString('base64')
                    : 'data:image/jpeg;base64,' +
                      (big < 1 ? img.resize({ width: Math.max(1, Math.round(size.width * big)), height: Math.max(1, Math.round(size.height * big)), quality: 'best' }) : img)
                        .toJPEG(88)
                        .toString('base64');
                preview = storeImage(dir, data);
              } catch {}
            }
          }
          out.push({
            id,
            name: a.name,
            kind: a.kind,
            size: a.size,
            ...(a.kind === 'audio' ? { duration: a.duration, transcribed: true } : {}),
            thumbnail,
            preview,
          });
          await new Promise((resolve) => setImmediate(resolve));
        }
        return out;
      }
      /** v0.9.24: many files one at a time, with room for the page between them: Charles stays alive. */
      async function ingestMany(paths) {
        const items = [];
        for (const p of paths) {
          const item = attachment(await extras.ingestFile(p));
          if (item.kind === 'audio' && !item.duration) {
            const stored = extras.attachments.get(item.id);
            if (stored) {
              try {
                const probed = await require('./files/audio-attach.cjs').probeAudio(stored.path, {
                  root,
                  userData: app.getPath('userData'),
                });
                if (typeof probed?.duration === 'number' && Number.isFinite(probed.duration)) {
                  stored.duration = probed.duration;
                  item.duration = probed.duration;
                }
              } catch {}
            }
          }
          items.push(item);
          await new Promise((resolve) => setImmediate(resolve));
        }
        return items;
      }
      function ingestImage(bytes) {
        if (!(bytes instanceof Uint8Array) || !bytes.length) throw Error('Panodaki resim okunamadı.');
        const image = nativeImage.createFromBuffer(Buffer.from(bytes));
        if (image.isEmpty()) throw Error('Panodaki resim okunamadı.');
        const png = image.toPNG();
        const file = path.join(
          app.getPath('temp'),
          'Charles-pano-' + require('node:crypto').randomUUID() + '.png',
        );
        try {
          fs.writeFileSync(file, png, { flag: 'wx' });
          const item = extras.ingest(file);
          item.name = 'Panodaki resim · ' + new Date().toLocaleTimeString('tr-TR') + '.png';
          extras.attachments.get(item.id).name = item.name;
          extras.attachments.get(item.id).pasted = true;
          return attachment(item);
        } finally {
          if (fs.existsSync(file)) fs.unlinkSync(file);
        }
      }
      safeHandler('paste-image', (bytes, name) => {
        const item = ingestImage(bytes);
        if (typeof name === 'string' && name.length <= 255) {
          item.name = path.basename(name);
          extras.attachments.get(item.id).name = item.name;
        }
        return item;
      });
      // v0.9.15: the attachment's own picture, for the big view of a message sent just now
      safeHandler('attachment-image', (id) => {
        if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw Error('Geçersiz ek.');
        let file = null;
        const a = extras.attachments.get(id);
        if (a && (a.kind === 'image' || a.kind === 'gif')) file = a.path;
        else if (!a) {
          // v0.9.26: a picture sent in an earlier session: its original is still in the inbox for a
          // week. Only read here, never registered as an attachment again.
          const dir = path.join(app.getPath('userData'), 'inbox');
          const name = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.startsWith(id + '.') && /\.(png|jpe?g|gif|webp)$/i.test(f)) : null;
          if (name) file = path.join(dir, name);
        }
        if (!file) throw Error('Ek bulunamadı.');
        const bytes = fs.readFileSync(file);
        const kind = pictures.sniff(bytes);
        if (!kind) throw Error('Ek bulunamadı.');
        return `data:${pictures.MIME[kind]};base64,` + bytes.toString('base64');
      });
      // v0.9.15: Dosyalar → Dosya Rafı (app/files/file-rack.cjs)
      const rack = new (require('./files/file-rack.cjs').FileRack)(path.join(app.getPath('userData'), 'file-rack'));
      safeHandler('rack-list', () => rack.list());
      safeHandler('rack-add', (paths) => {
        if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string' && path.isAbsolute(p))) throw Error('Geçersiz dosya listesi.');
        return rack.addPaths(paths);
      });
      safeHandler('rack-remove', (id) => rack.remove(id));
      // Read here, not from a paste event: a screenshot works with nothing to type in
      safeHandler('rack-paste', async () => {
        const picture = await clip.readPicture(clipboard);
        if (picture) {
          // whatever format came in, the shelf keeps a PNG that opens anywhere
          const image = nativeImage.createFromBuffer(picture.bytes);
          const png = image.isEmpty() ? (picture.type === 'image/png' ? picture.bytes : null) : image.toPNG();
          if (!png) throw Error('Panodaki resim okunamadı.');
          const stamp = new Date().toLocaleString('sv-SE').replace(/:/g, '.');
          const word = !v2?.data?.language || v2.data.language === 'tr' ? 'Ekran görüntüsü ' : 'Screenshot ';
          return rack.addBytes(word + stamp + '.png', png);
        }
        // a file copied in Explorer
        const copied = await clip.readCopiedFile(clipboard);
        if (copied && path.isAbsolute(copied) && fs.existsSync(copied)) return rack.addPaths([copied]);
        throw Error('Panoda resim yok.');
      });
      // v0.9.16: a picture of the file for its row (Windows' preview, else the type's icon)
      const rackThumbs = new Map();
      safeHandler('rack-thumb', async (id) => {
        const file = rack.pathOf(id);
        if (!rackThumbs.has(id)) {
          let image = null;
          try {
            image = await nativeImage.createThumbnailFromPath(file, { width: 96, height: 96 });
          } catch {}
          if (!image || image.isEmpty()) image = await app.getFileIcon(file, { size: 'large' }).catch(() => null);
          rackThumbs.set(id, image && !image.isEmpty() ? image.toDataURL() : null);
          if (rackThumbs.size > 600) rackThumbs.delete(rackThumbs.keys().next().value);
        }
        return rackThumbs.get(id);
      });
      // The file itself goes to the drag, so Explorer and other programs receive a real file.
      // `card` is the picture beside the pointer (name + preview: src/island/file-rack.ts).
      safeHandler('rack-drag', (id, card, scale) => {
        const file = rack.pathOf(id);
        if (rackDragging) return false; // one drag at a time
        clearTimeout(blurTimer);
        lastInside = Date.now();
        // drawn for this screen's scale: as a 1x picture it came out larger and was cut off
        let icon = null;
        if (typeof card === 'string' && card.length < 4000000 && card.startsWith('data:image/png;base64,')) {
          icon = nativeImage.createEmpty();
          icon.addRepresentation({ scaleFactor: Math.max(1, Math.min(4, Number(scale) || 1)), dataURL: card });
        }
        if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(path.join(root, 'public', 'icon.png')).resize({ width: 32, height: 32 });
        // it returns when the file has been dropped or the drag was cancelled
        rackDragging = true;
        dropHeldUntil = Number.MAX_SAFE_INTEGER;
        // v0.9.21: the island's native surface is much larger than what shows. While the timers wait
        // it would keep the mouse: a drop under it would land on nothing, and if Windows' "Replace or
        // Skip" comes up there, a frozen Charles takes its clicks. Only the panel is a window now.
        const island = !workspace && visibleBounds && islandWin && !islandWin.isDestroyed() ? islandWin : null;
        if (island) {
          const at = island.getBounds();
          island.setShape([{ x: visibleBounds.x - at.x, y: visibleBounds.y - at.y, width: visibleBounds.width, height: visibleBounds.height }]);
        }
        const carrier = activeWindow();
        const guard = require('./files/drag-guard.cjs').watch({ window: Number(carrier.getNativeWindowHandle().readBigUInt64LE(0)) });
        const settled = () => {
          if (rackDragging || !win || win.isDestroyed()) return;
          ignoreIslandPointer(ignoringPointer);
          applyTopmost();
        };
        try {
          win.webContents.startDrag({ file, icon });
        } finally {
          guard.stop();
          if (island && !island.isDestroyed()) island.setShape([]);
          rackDragging = false;
          ignoringPointer = false;
          dropHeldUntil = Date.now() + 1500;
          lastInside = Date.now();
          settled();
          // a guard already on its way lands after this; it is put right again
          setTimeout(settled, 200);
        }
        return true;
      });
      safeHandler('drop-active', (active) => {
        dropHeldUntil = active ? Date.now() + 1500 : 0;
        if (active) {
          clearTimeout(blurTimer);
          lastInside = Date.now();
        }
        return true;
      });
      // v0.9.14: Araçlar → Renk seçici → "Ekrandan seç"
      colorPick = new ColorPick(win, () => v2?.data?.language || 'tr');
      if (!demo) app.once('before-quit', () => require('./system/screen-grab.cjs').stopGrabber());
      safeHandler('color-pick', async () => {
        if (demo) return null;
        try {
          return await colorPick.pick();
        } finally {
          lastInside = Date.now();
        }
      });
      // v0.9.14: the timer / colour picker on the closed notch ('' clears it)
      safeHandler('notch-tool', (value) => {
        const next = ['timer', 'color', 'done'].includes(value) ? value : '';
        const was = notchTool;
        notchTool = next;
        if (!expanded && !detached && !workspace && !pluginGuide) {
          if (next && hidden) expand(false);
          else if (!next && was && !notchMusic && !hidden) restStrip();
          else if (next !== was) position(false);
        }
        return notchTool;
      });
      // v0.9.14: "Bildirimleri sustur" while a focus session runs: cards wait, no sounds
      safeHandler('focus-quiet', (value) => {
        focusQuiet = !!value;
        mailBubble?.hold(focusQuiet);
        return focusQuiet;
      });
      capture = new Capture(root, win, async (bytes) => {
        expand(true, true);
        win.webContents.send('capture-attachment', ingestImage(bytes));
      });
      const beginCapture = () =>
        capture.start().catch((e) => eventToUi({ type: 'notice', data: e.message }));
      shortcuts = new (require('./core/shortcuts.cjs').Shortcuts)(
        app.getPath('userData'),
        demo ? { register: () => true, unregister: () => {} } : globalShortcut,
        (id) => {
          if (id === 'dictate') {
            // Capture the foreground field before any panel or chat focus change.
            void dictation?.toggle();
            return;
          }
          if (id === 'capture') {
            void beginCapture();
            return;
          }
          if (id === 'pet') {
            if (petOut) endPetOut();
            else detachPet(!detached);
            return;
          }
          expand(true, true);
          win.show();
          win.focus();
          setTimeout(() => win.webContents.send('shortcut-action', id), 300);
        },
        {
          // v0.9.26: push to talk listens to its own key; a shortcut may not take it
          reserved: () => (dictation?.data?.enabled ? { 'Bas-konuş': dictation.data.key } : {}),
          // while a shortcut is recorded the push-to-talk hook lets every key through
          onRecording: (on) => dictation?.pause(on || micBlocked() || fullscreenFront),
        },
      );
      const captureShortcut = !shortcuts.errors.capture;
      // v0.9.18: Bas-konuş (app/voice/dictation.cjs): off until turned on in Ayarlar → Kısayollar
      const shortcutNames = () => {
        const names = { chat: 'Sohbeti aç', alert: 'Uyarıya atla', terminal: 'Son terminal işlemi', next: 'Sonraki sohbet', previous: 'Önceki sohbet', voice: 'Sesli görüşme', dictate: 'Dikte et', pet: 'Slime’ı masaüstüne gönder', wardrobe: 'Gardırop', capture: 'Ekrandan alan seç' };
        return Object.fromEntries(Object.entries(shortcuts.read().values).map(([id, key]) => [names[id] || id, key]));
      };
      dictation = new (require('./voice/dictation.cjs').Dictation)({
        dir: app.getPath('userData'),
        voice: new Voice(root, app.getPath('userData'), false, {
          language: () => v2?.data?.language || 'tr',
        }),
        send: (channel, value) => {
          if (win && !win.isDestroyed()) win.webContents.send(channel, value);
        },
        mic: {
          blocked: micBlocked,
          arm: () => {
            if (voiceHeld || voiceRoom) return false;
            micArmedUntil = Date.now() + 15000;
            return true;
          },
          off: () => {
            if (!voiceHeld && !voiceRoom) micArmedUntil = 0;
          },
        },
        BrowserWindow,
        screen,
        clipboard,
        shortcuts: shortcutNames,
        language: () => v2?.data?.language || 'tr',
        preload: path.join(__dirname, 'voice/dictation-preload.cjs'),
        anchor: () => bubbleAnchor(),
        cards: () => mailBubble?.box() || null,
      });
      mailBubble.onPlaced = () => dictation.place();
      ipcMain.on('dictation-action', (event, name) => {
        if (dictation.win && event.sender === dictation.win.webContents) void dictation.action(String(name)).catch(() => {});
      });
      safeHandler('dictation-read', () => dictation.read());
      safeHandler('dictation-save', (value) => dictation.save(value));
      safeHandler('dictation-pause', (on) => {
        // Settings is done with the key: what kept it quiet before (microphone off, a game) still does
        dictation.pause(on || micBlocked() || fullscreenFront);
        // v0.9.26: the keys being recorded must not open the chat or start dictation either
        shortcuts.recording(on === true);
        return true;
      });
      safeHandler('dictate-audio', (ticket, bytes) => dictation.audio(ticket, bytes));
      safeHandler('dictate-failed', (ticket, message) => {
        dictation.failed(ticket, String(message || '').slice(0, 200));
        return true;
      });
      dictation.begin();
      if (micBlocked()) dictation.pause(true);
      app.once('before-quit', () => dictation.destroy());
      safeHandler('shortcuts-record', (active) => {
        if (typeof active !== 'boolean') throw Error('Invalid recording state');
        shortcuts.recording(active);
        return true;
      });
      safeHandler('shortcuts-read', () => shortcuts.read());
      safeHandler('shortcuts-save', (v) => {
        const out = shortcuts.save(v);
        profileSync?.notifyChange();
        return out;
      });
      // v0.9.26: one row, applied as soon as it was recorded; the answer says why a key was refused
      safeHandler('shortcuts-apply', (id, key) => {
        if (typeof id !== 'string' || typeof key !== 'string' || key.length > 80) throw Error('Geçersiz kısayol.');
        const out = shortcuts.apply(id, key);
        if (out?.ok !== false) profileSync?.notifyChange();
        return out;
      });
      safeHandler('capture', async () => {
        await capture.start();
        return { shortcut: captureShortcut };
      });
      safeHandler('message-edit', (index) => agent.editMessage(index));
      safeHandler('message-edit-info', (index) => {
        const info = agent.editInfo(index);
        return { ...info, attachments: info.attachments.map((a) => ({ ...a, available: !!extras.revive(a) })) };
      });
      safeHandler('message-edit-undo', (fork, from) => agent.undoEdit(fork, from));
      async function pickFolder() {
        dialogOpen = true;
        clearTimeout(blurTimer);
        try {
          const r = await dialog.showOpenDialog(win.native, {
            properties: ['openDirectory'],
            title: 'Charles nerede arasın?',
          });
          return r.canceled ? null : r.filePaths[0];
        } finally {
          dialogOpen = false;
          lastInside = Date.now();
        }
      }
      safeHandler('library-open', async ({ id, reveal }) => {
        const file = library.resolve(id, !!reveal);
        if (reveal) {
          shell.showItemInFolder(file);
          return;
        }
        const error = await shell.openPath(file);
        if (error) throw Error(error);
      });
      safeHandler('choose-files', async () => {
        dialogOpen = true;
        try {
          const r = await dialog.showOpenDialog(win.native, {
            properties: ['openFile', 'multiSelections'],
            title: 'Charles’a dosya ekle',
            filters: [
              {
                name: 'Desteklenen dosyalar',
                extensions: [
                  'pdf', 'docx', 'pptx', 'ppt', 'png', 'jpg', 'jpeg', 'webp', 'gif',
                  'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'webm',
                  'txt', 'md', 'csv', 'json', 'js', 'ts', 'tsx', 'jsx', 'py', 'rs', 'html', 'css', 'xml', 'yaml', 'yml', 'log', 'sql', 'toml',
                ],
              },
              { name: 'Ses dosyaları', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'webm'] },
              { name: 'Tüm dosyalar', extensions: ['*'] },
            ],
          });
          if (r.canceled) return [];
          if (r.filePaths.length > 1000) throw Error('En fazla 1000 dosya seçin.');
          return await ingestMany(r.filePaths);
        } finally {
          dialogOpen = false;
        }
      });
      // v1.0.2: safe audio preview data URL only for attached inbox audio files (<= 25 MB)
      safeHandler('audio-preview', async (id) => {
        const item = extras.attachments.get(String(id || ''));
        if (!item || item.kind !== 'audio' || !fs.existsSync(item.path)) throw Error('Ses eki bulunamadı.');
        const st = fs.statSync(item.path);
        if (st.size > 25 * 1024 * 1024) throw Error('Önizleme için ses dosyası çok büyük (en fazla 25 MB).');
        const ext = path.extname(item.path).toLowerCase();
        const mime = {
          '.mp3': 'audio/mpeg',
          '.wav': 'audio/wav',
          '.m4a': 'audio/mp4',
          '.aac': 'audio/aac',
          '.ogg': 'audio/ogg',
          '.flac': 'audio/flac',
          '.webm': 'audio/webm',
        }[ext] || 'audio/mpeg';
        const buf = await fs.promises.readFile(item.path);
        return `data:${mime};base64,${buf.toString('base64')}`;
      });
      safeHandler('drop-text', (text) => {
        if (typeof text !== 'string' || !text.trim()) throw Error('Seçili metin boş.');
        const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'charles-selection-'));
        const file = path.join(dir, 'Seçili metin.txt');
        try {
          fs.writeFileSync(file, text, 'utf8');
          return [attachment(extras.ingest(file))];
        } finally {
          fs.unlinkSync(file);
          fs.rmdirSync(dir);
        }
      });
      safeHandler('drop-files', (paths) => {
        if (
          !Array.isArray(paths) ||
          paths.length > 1000 ||
          !paths.every((p) => typeof p === 'string' && path.isAbsolute(p))
        )
          throw Error('Geçersiz dosya listesi.');
        return ingestMany(paths);
      });
      safeHandler('auto-start', (value) => {
        if (demo) return false;
        const enabled = startup.set(!!value);
        personal.data.startupEnabled = enabled;
        personal.save();
        return enabled;
      });
      safeHandler('expand', (value) => expand(value));
      // v0.8.10: notch → card shelf → chat
      safeHandler('island-view', (view) => {
        if (!['notch', 'shelf', 'chat'].includes(view)) throw Error('Geçersiz görünüm.');
        if (view === 'notch') expand(false);
        else expand(true, view === 'chat', view === 'chat');
        return islandView();
      });
      safeHandler('island-view-read', () => islandView());
      // v0.8.14: a click on the music card opens Spotify
      safeHandler('spotify-open', () => desktop.openSpotify());
      // v0.8.11: the music card shows the installed Spotify app's own icon (read from Windows)
      let spotifyIcon;
      safeHandler('spotify-icon', async () => {
        if (spotifyIcon !== undefined) return spotifyIcon;
        spotifyIcon = null;
        if (process.platform !== 'win32') return null;
        const env = process.env;
        const candidates = [
          env.APPDATA && path.join(env.APPDATA, 'Spotify', 'Spotify.exe'),
          env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'Spotify.exe'),
          env.APPDATA && path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Spotify.lnk'),
          env.ProgramData && path.join(env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Spotify.lnk'),
        ].filter(Boolean);
        for (const file of candidates) {
          try {
            if (!fs.existsSync(file)) continue;
            const img = await app.getFileIcon(file, { size: 'large' });
            if (img && !img.isEmpty()) {
              spotifyIcon = img.toDataURL();
              break;
            }
          } catch {}
        }
        return spotifyIcon;
      });
      safeHandler('notch-music', (value) => {
        // v0.8.13: 'Playing' | 'Paused' | '' (older pages sent true / false)
        const state = value === 'Playing' || value === true ? 'playing' : value === 'Paused' ? 'paused' : 'none';
        const started = state === 'playing' && musicState !== 'playing';
        musicState = state;
        notchMusic = state !== 'none';
        if (!expanded && !detached && !workspace && !pluginGuide) {
          if (state === 'none' && !hidden && !notchTool) restStrip();
          // a song starting shows the music notch (also out of the hidden strip)
          else if (started && hidden) expand(false);
        }
        return notchMusic;
      });
      // v0.8.10: Dönüştürücü (app/files/convert.cjs). Paths only come from a drop handled in
      // the preload or from the file dialog here; the page never names a file itself.
      let converter = null;
      // v0.9.16: slide pictures for presentations added to a chat (files in the attachment inbox)
      extras.pdfImages = () => getConverter().deps.pdfImages;
      extras.slidePictures = async (deck, numbers) => {
        const pngs = await getConverter().deps.slides.pictures(deck, { width: 1280, only: numbers });
        const dir = path.join(extras.directory, 'inbox');
        fs.mkdirSync(dir, { recursive: true });
        return pngs.map((png) => {
          const file = path.join(dir, require('node:crypto').randomUUID() + '.png');
          fs.writeFileSync(file, png);
          return file;
        });
      };
      const getConverter = () => (converter ||= require('./files/convert-host.cjs').createConverter({ electron: require('electron'), appRoot: root }));
      ipcMain.handle('convert-drop', async (event, paths) => {
        if (event.sender !== win.webContents || !event.senderFrame?.url.startsWith('charles://app/')) throw Error('Geçersiz arayüz.');
        try {
          return { ok: true, value: await getConverter().add(paths) };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      });
      safeHandler('convert-choose', async () => {
        dialogOpen = true;
        try {
          const r = await dialog.showOpenDialog(win.native, { title: 'Dönüştürülecek dosyaları seç', properties: ['openFile', 'multiSelections'] });
          if (r.canceled || !r.filePaths.length) return null;
          return getConverter().add(r.filePaths);
        } finally {
          dialogOpen = false;
          lastInside = Date.now();
        }
      });
      safeHandler('convert-run', async (id, target, options) => {
        if (typeof id !== 'string' || typeof target !== 'string') throw Error('Geçersiz istek.');
        shelfHeld = true;
        try {
          return await getConverter().run(id, target, options && typeof options === 'object' ? options : {}, (p) => {
            if (!win.isDestroyed()) win.webContents.send('convert-progress', { id, ...p });
          });
        } finally {
          shelfHeld = false;
          lastInside = Date.now();
        }
      });
      safeHandler('convert-cancel', (id) => getConverter().cancel(String(id)));
      // v0.9.26: text or cells the user checked (OCR, a table) are saved now
      safeHandler('convert-finish', (id, edited) => {
        if (typeof id !== 'string') throw Error('Geçersiz istek.');
        if (edited !== null && edited !== undefined && typeof edited !== 'string' && !Array.isArray(edited)) throw Error('Geçersiz istek.');
        return getConverter().finish(id, edited);
      });
      safeHandler('convert-reveal', (id) => {
        const out = getConverter().output(String(id));
        if (!out) throw Error('Dönüştürülen dosya bulunamadı.');
        shell.showItemInFolder(out);
        return true;
      });
      // v0.9.26: "Aç": the result itself (a picture, or the folder of a PDF's pages)
      safeHandler('convert-open', async (id) => {
        const out = getConverter().output(String(id));
        if (!out) throw Error('Dönüştürülen dosya bulunamadı.');
        const error = await shell.openPath(out);
        if (error) throw Error(error);
        return true;
      });
      // v0.9.26: where a PDF's pages go (null = beside the PDF, as before)
      safeHandler('convert-folder', async () => {
        dialogOpen = true;
        try {
          const r = await dialog.showOpenDialog(win.native, { title: v2?.data?.language && v2.data.language !== 'tr' ? 'Output folder' : 'Çıktı klasörünü seç', properties: ['openDirectory', 'createDirectory'] });
          return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
        } finally {
          dialogOpen = false;
          lastInside = Date.now();
        }
      });
      // v0.9.2: Gönder (Quick Share / Nearby Share & AirDrop Send & Receive — app/files/share.cjs)
      let shareService = null;
      const getShare = () => {
        if (!shareService) {
          const { ShareService } = require('./files/share.cjs');
          shareService = new ShareService({
            userData: app.getPath('userData'),
            downloadDir: app.getPath('downloads'),
            // v0.9.17: a preview window has its own profile; a second engine with the same computer
            // name beside the real Charles would confuse the phones on the network
            offline: demo,
          });
          // v0.9.21: in the app window the island's panel is not on screen, so the offer is a card
          const cards = require('./files/share-card.cjs');
          let askedCard = null,
            receivingShown = false;
          mailBubble.onChoice = (item, choice) => {
            if (!item.shareOffer) return;
            const accept = choice === 'accept';
            askedCard = null;
            getShare().respondOffer(item.shareOffer.id, accept);
            if (accept) {
              receivingShown = true;
              mailBubble.upsert(cards.receivingCard(item.shareOffer));
            }
          };
          shareService.on('state', (st) => {
            if (!win.isDestroyed()) win.webContents.send('share-state', st);
            // answered on the panel, timed out, or the phone gave up: the question goes with it
            if (askedCard && st.offer?.id !== askedCard) {
              mailBubble.remove(cards.askId(askedCard));
              askedCard = null;
            }
            if (receivingShown && st.transfer?.status !== 'receiving') {
              mailBubble.remove(cards.RECEIVING);
              receivingShown = false;
            }
          });
          shareService.on('offer', (offer) => {
            // v0.9.16: an offer arrives while another app is in use: shown, never pulling the focus
            if (!workspace) expand(true, false, false);
            else {
              askedCard = offer.id;
              mailBubble.upsert({ ...cards.offerCard(offer), shareOffer: offer });
            }
            shelfHeld = true;
            // v1.0.0 (taskbar): restore() activates; over a full-screen program it waits
            fullscreenGate.run('activate', 'open:offer:' + offer?.id, () => {
              if (win.isDestroyed()) return;
              if (win.isMinimized()) win.restore();
              win.showInactive();
            });
            attention.ask('offer:' + offer?.id);
            if (!win.isDestroyed()) win.webContents.send('share-offer', offer);
          });
          shareService.on('received', (entry) => {
            if (receivingShown) {
              mailBubble.remove(cards.RECEIVING);
              receivingShown = false;
            }
            if (workspace) mailBubble.upsert(cards.receivedCard(entry, app.getPath('downloads')));
          });
        }
        return shareService;
      };
      // v0.9.6: Windows Firewall rules for the Quick Share runtime (read; allow via UAC once)
      let shareFirewall = null;
      const getFirewall = () =>
        (shareFirewall ||= new (require('./files/firewall.cjs').QuickShareFirewall)({
          runtimeRoot: () => getShare().qs.root,
        }));
      // Discovery belongs to the application lifetime, never to the share sheet.
      if (!demo) {
        void getShare().start().catch(() => {});
        // v0.9.6: tell once per launch when Windows Firewall keeps phones from seeing the PC
        setTimeout(() => {
          void getFirewall()
            .check()
            .then((fw) => {
              if (fw.ok || getShare().receiveMode === 'off') return;
              mailBubble?.add(noticeCards.firewall({ publicNet: fw.publicNet }));
            })
            .catch(() => {});
        }, 20000).unref?.();
        powerMonitor.on('resume', () => void getShare().resume().catch(() => {}));
        powerMonitor.on('unlock-screen', () => void getShare().resume().catch(() => {}));
        app.once('before-quit', () => shareService?.stop());
      }
      ipcMain.handle('share-drop', async (event, paths) => {
        if (event.sender !== win.webContents || !event.senderFrame?.url.startsWith('charles://app/')) throw Error('Geçersiz arayüz.');
        try {
          const s = getShare();
          await s.start();
          return { ok: true, value: s.stageFiles(paths) };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      });
      safeHandler('share-state', async () => {
        const s = getShare();
        await s.start();
        return s.state();
      });
      safeHandler('share-discover', async () => {
        const s = getShare();
        await s.start();
        return s.discover({ wake: s.stagedFiles.length > 0 });
      });
      safeHandler('share-choose', async () => {
        dialogOpen = true;
        try {
          const r = await dialog.showOpenDialog(win.native, {
            title: 'Gönderilecek dosyaları seç',
            properties: ['openFile', 'multiSelections'],
          });
          if (r.canceled || !r.filePaths.length) return null;
          const s = getShare();
          await s.start();
          return s.stageFiles(r.filePaths);
        } finally {
          dialogOpen = false;
          lastInside = Date.now();
        }
      });
      safeHandler('share-remove-file', (filePath) => getShare().removeStagedFile(filePath));
      safeHandler('share-receive-mode', async (mode) => {
        const s = getShare();
        if (mode !== 'everyone' && mode !== 'off') throw Error('Dosya alımı yalnızca açık veya kapalı olabilir.');
        return s.setReceiving(mode === 'everyone');
      });
      safeHandler('share-send', async (target) => {
        const s = getShare();
        await s.start();
        shelfHeld = true;
        try {
          return await s.send(target || {});
        } finally {
          shelfHeld = false;
          lastInside = Date.now();
        }
      });
      safeHandler('share-firewall', async (action) => {
        if (action === 'allow') {
          dialogOpen = true;
          try {
            const result = await getFirewall().allow();
            perfLog('quickshare-firewall allow', JSON.stringify(result));
            // the receiver announces again from fresh sockets once the rules exist
            void getShare().resume().catch(() => {});
            return result;
          } finally {
            dialogOpen = false;
            lastInside = Date.now();
          }
        }
        const result = await getFirewall().check(action === 'refresh');
        if (action === 'refresh' || !result.ok) perfLog('quickshare-firewall check', JSON.stringify(result));
        return result;
      });
      safeHandler('share-cancel', () => getShare().cancel());
      safeHandler('share-respond', (id, accept) => getShare().respondOffer(String(id || ''), Boolean(accept)));
      safeHandler('share-reveal', (filePath) => {
        if (filePath && typeof filePath === 'string' && fs.existsSync(filePath)) {
          shell.showItemInFolder(filePath);
          return true;
        }
        shell.openPath(app.getPath('downloads'));
        return true;
      });
      // the converter is working / a sheet is open on the shelf: it does not close by itself
      // v0.9.13: the home page's own height (a panel opened or closed under the cards)
      safeHandler('shelf-height', (value, panel) => {
        const next = require('./core/layout.cjs').shelfSize(value).height;
        // a late message from a shelf that has just closed must not bring the panel back
        const nextPanel = expanded && !chatOpen && !workspace && ['whatsapp','wa-compact'].includes(panel) ? panel : '';
        if (next === shelfHeight && nextPanel === shelfPanel) return next;
        if (nextPanel) shelfPanel = nextPanel;
        else forgetWhatsAppPanel();
        shelfHeight = next;
        if (expanded && !chatOpen && !hidden) position(false);
        return next;
      });
      safeHandler('shelf-hold', (value) => {
        // v1.3.3: the time away starts when the hold ends (a file picker closed far from the island)
        if (value || shelfHeld) lastInside = Date.now();
        shelfHeld = !!value;
        if (shelfHeld) clearTimeout(blurTimer);
        return shelfHeld;
      });
      safeHandler('quit', () => app.quit());
      safeHandler('open-link', async (value) => {
        if (typeof value !== 'string' || value.length > 10000) throw Error('Geçersiz bağlantı.');
        const url = new URL(value);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
          throw Error('Yalnızca web bağlantıları açılabilir.');
        await shell.openExternal(url.href);
      });
      safeHandler('choose-folder', async () => {
        const owner = agent.current;
        if (agent.busy) throw new Error('Klasörü değiştirmeden önce işi durdurun.');
        dialogOpen = true;
        clearTimeout(blurTimer);
        let result;
        try {
          result = await dialog.showOpenDialog(win.native, {
            title: 'Codex’in çalışacağı proje klasörü',
            properties: ['openDirectory', 'createDirectory'],
          });
        } finally {
          dialogOpen = false;
        }
        if (owner !== agent.current) return null;
        if (!result.canceled && result.filePaths[0]) {
          const dir = fs.realpathSync(result.filePaths[0]);
          if (owner.cwd === dir) return dir;
          agent.reset();
          agent.current.cwd = dir;
          if (win && !win.isDestroyed()) {
            win.webContents.send('agent-event', { type: 'room-reset', data: { id: agent.current.id, cwd: dir } });
          }
        }
        return agent.current.cwd;
      });
      safeHandler('connect', () => {
        if (demo) throw new Error('Önizleme modunda gerçek bağlantı kurulmaz.');
        return agent.connect();
      });
      safeHandler('login', async () => {
        const r = await agent.login();
        if (!isLoginUrl(r.url)) throw new Error('Codex beklenmeyen bir giriş adresi döndürdü.');
        await shell.openExternal(r.url);
        return true;
      });
      agent.providers = new (require('./ai/providers.cjs').Providers)(
        root,
        app.getPath('userData'),
      );
      // v1.1.2 / v1.3.0: SubagentManager and ComponentManager are created before Providers, so wire live instances now.
      if (subagents) subagents.providers = agent.providers;
      componentManager.localModels = agent.providers.local;
      // v0.9.27: the models of a GitHub Copilot plan are read again every hour (and when the tool
      // refuses a model); when they are not what they were, the model list is rebuilt
      agent.providers.watchKitModels((id, change) => {
        if (win && !win.isDestroyed()) win.webContents.send('provider-models-changed', { id, ...change });
      });
      // v1.0.9: forward live model-catalog updates from every provider (GPT, Claude, Antigravity,
      // Cursor, Abacus AI, EVREN, GitHub Copilot) to the open renderer without losing selection.
      const notifyModelsChanged = (id, change) => {
        if (win && !win.isDestroyed()) win.webContents.send('provider-models-changed', { id, ...change });
      };
      agent.providers.onModelsChanged(notifyModelsChanged);
      // v1.2.4: download progress of a local model (the settings card reads the rows itself)
      let localTold = 0;
      agent.providers.local.on('change', () => {
        clearTimeout(localTold);
        localTold = setTimeout(() => {
          if (win && !win.isDestroyed()) win.webContents.send('local-models-changed');
        }, 60);
      });
      // v0.8.7: Claude takes images up to 5 MB; larger photos are scaled down to JPEG first.
      agent.providers.shrinkImage = (file, max) => {
        let img = nativeImage.createFromPath(file);
        if (img.isEmpty()) return null;
        for (const width of [2400, 1800, 1400, 1000, 800, 600, 400]) {
          if (img.getSize().width > width) img = img.resize({ width, quality: 'good' });
          const data = img.toJPEG(85);
          if (data.length <= max) return { data, mime: 'image/jpeg' };
        }
        return null;
      };
      // v0.9.25: Claude and EVREN draw SVG; this turns a drawing into the PNG the chat shows
      agent.providers.renderSvg = require('./ai/svg-render.cjs').createSvgRenderer({ BrowserWindow, session: require('electron').session });
      const videoJob = require('./ai/video-turn.cjs').videoService({root,app,dialog,win,speech:voiceSpeech,providers:agent.providers,subagents,safeHandler});
      // v0.9.26 / v1.0.9 / v1.0.10: agy's own updater stays off (it opened a console); Charles
      // updates bundled CLIs (Codex, Claude Code, Antigravity) hidden in the background using
      // Chromium's network stack (net.fetch with Node fetch fallback) and checks every signed-in
      // provider's model catalog on every startup, on laptop wake, and hourly while running.
      if (!demo) {
        const agyUpdate = () =>
          void agent.providers
            .updateAgy()
            .then((r) => {
              if (r?.ok && agent.providers.auth.gemini) return agent.providers.refreshGeminiModels();
            })
            .catch(() => {});
        const cliUpdater = require('./ai/cli-updater.cjs');
        const userDataDir = app.getPath('userData');
        const cliFetch = async (url, init) => {
          if (net && typeof net.fetch === 'function') {
            try {
              return await net.fetch(url, init);
            } catch (e) {
              if (init?.signal?.aborted) throw e;
            }
          }
          return globalThis.fetch(url, init);
        };
        let pendingCodexRefresh = false;
        let cliRetryTimer = null;
        let wakeModelTimer = null;
        const applyCodexRefresh = async ({ recycleIdle = true, forceEmit = false, keepThreads = false } = {}) => {
          const codexReady = agent.readyAgent();
          const codexKnownSignedOut = codexReady && codexReady.signedIn === false;
          if (codexKnownSignedOut) {
            pendingCodexRefresh = false;
            return;
          }
          if (recycleIdle && agent.hasBusyAgent()) {
            pendingCodexRefresh = true;
            return;
          }
          pendingCodexRefresh = false;
          const gpt = await agent.refreshModels({ force: true, recycleIdle, keepThreads }).catch(() => null);
          if (gpt?.changed || (forceEmit && gpt?.list?.length)) {
            notifyModelsChanged('gpt', { added: gpt?.added || [], removed: gpt?.removed || [], notify: false });
          }
        };
        const onAgentTurnDone = (e) => {
          if (
            pendingCodexRefresh &&
            e?.type === 'agent' &&
            e?.data?.method === 'turn/completed' &&
            !agent.hasBusyAgent()
          ) {
            void applyCodexRefresh({ recycleIdle: true, forceEmit: true }).catch(() => {});
          }
        };
        agent.on('event', onAgentTurnDone);
        const checkAllModels = async ({ recycleCodex = false } = {}) => {
          try {
            await agent.providers.refreshAuth().catch(() => {});
            await agent.providers.refreshAllModels().catch(() => {});
            const codexIdle = !agent.hasBusyAgent();
            await applyCodexRefresh({ recycleIdle: recycleCodex && codexIdle, forceEmit: false, keepThreads: true });
          } catch {}
        };
        const checkCliUpdates = async ({ allowRetry = false, force = false } = {}) => {
          let anyTransientFail = false;
          try {
            // Downloading & extracting into a new v-<ver> directory never disturbs an active turn;
            // only recycling the idle Codex process waits until turns complete.
            const codexRes = await cliUpdater.checkAndUpdate('codex', {
              root,
              userData: userDataDir,
              fetchImpl: cliFetch,
              isBusy: () => false,
              force,
            });
            if (codexRes?.updated) {
              await applyCodexRefresh({ recycleIdle: true, forceEmit: true });
            } else if (!codexRes?.ok && !codexRes?.skipped) {
              anyTransientFail = true;
            }
          } catch {
            anyTransientFail = true;
          }
          try {
            const claudeRes = await cliUpdater.checkAndUpdate('claude', {
              root,
              userData: userDataDir,
              fetchImpl: cliFetch,
              isBusy: () => false,
              force,
            });
            if (claudeRes?.updated && agent.providers.auth.claude) {
              await agent.providers.refreshClaudeModels().catch(() => {});
            } else if (!claudeRes?.ok && !claudeRes?.skipped) {
              anyTransientFail = true;
            }
          } catch {
            anyTransientFail = true;
          }
          if (allowRetry && anyTransientFail && !cliRetryTimer) {
            cliRetryTimer = setTimeout(() => {
              cliRetryTimer = null;
              void checkCliUpdates({ allowRetry: false, force: true });
            }, 45000);
            cliRetryTimer.unref?.();
          }
        };
        const onWake = () => {
          clearTimeout(wakeModelTimer);
          wakeModelTimer = setTimeout(() => {
            void checkAllModels({ recycleCodex: true });
            void checkCliUpdates({ allowRetry: false, force: true });
          }, 10000);
          wakeModelTimer.unref?.();
        };
        try {
          powerMonitor.on('resume', onWake);
        } catch {}
        const startupModelTimers = [
          setTimeout(() => void checkAllModels(), 3000),
          setTimeout(() => void checkCliUpdates({ allowRetry: true, force: true }), 3000),
          setTimeout(agyUpdate, 10000),
        ];
        const periodicModelTimers = [
          setInterval(() => void checkAllModels({ recycleCodex: true }), 60 * 60 * 1000),
          setInterval(() => void checkCliUpdates(), 6 * 3600 * 1000),
          setInterval(agyUpdate, 6 * 3600 * 1000),
        ];
        for (const t of startupModelTimers) t.unref?.();
        for (const t of periodicModelTimers) t.unref?.();
        app.once('before-quit', () => {
          for (const t of startupModelTimers) clearTimeout(t);
          for (const t of periodicModelTimers) clearInterval(t);
          clearTimeout(cliRetryTimer);
          clearTimeout(wakeModelTimer);
          agent.off('event', onAgentTurnDone);
          try {
            powerMonitor.off('resume', onWake);
          } catch {}
        });
      }
      safeHandler('providers-status', () => agent.providers.refreshAuth());
      safeHandler('providers-login', (id) => {
        if (demo) throw Error('Önizleme modunda hesap bağlanmaz.');
        return agent.providers.login(id);
      });
      // v0.8.0 Abacus AI: connection test (one tiny message; it also reads the account's models)
      safeHandler('providers-abacus-test', () => {
        if (demo) throw Error('Önizleme modunda hesap bağlanmaz.');
        return agent.providers.testAbacus();
      });
      // v0.9.6 EVREN: an API key account. The key goes to %APPDATA%\Charles\evren.enc.json
      // (Windows safeStorage), never to the project folder or the release package.
      safeHandler('evren-key-clear', () => agent.providers.evrenKeyClear());
      safeHandler('providers-evren-test', () => {
        if (demo) throw Error('Önizleme modunda hesap bağlanmaz.');
        return agent.providers.testEvren();
      });
      safeHandler('evren-terms', () => {
        if (demo) throw Error('Önizleme modunda hesap bağlanmaz.');
        return agent.providers.evrenTerms();
      });
      safeHandler('evren-terms-accept', (version) => {
        if (demo) throw Error('Önizleme modunda hesap bağlanmaz.');
        return agent.providers.evrenTermsAccept(version);
      });
      // v1.2.4: the uncensored Qwen models on this computer (app/ai/local-models.cjs)
      safeHandler('local-models', () => agent.providers.local.list());
      safeHandler('local-model-download', (id) => {
        if (demo) throw Error('Önizleme modunda model indirilemez.');
        return agent.providers.local.download(id);
      });
      safeHandler('local-model-cancel', (id) => agent.providers.local.cancel(id));
      safeHandler('local-model-remove', (id) => {
        if (demo) throw Error('Önizleme modunda model silinemez.');
        return agent.providers.local.remove(id);
      });
      // v0.9.27: GitHub Copilot (app/ai/cli-kits.cjs): the connection test
      safeHandler('providers-kit-test', (id) => {
        if (demo) throw Error('Önizleme modunda hesap bağlanmaz.');
        if (!['copilot'].includes(id)) throw Error('Geçersiz sağlayıcı.');
        return agent.providers.testKit(id);
      });
      // v0.9.27: paste the key and connect in one step (saved encrypted, then really checked)
      safeHandler('evren-connect', (key) => {
        if (demo) throw Error('Önizleme modunda hesap bağlanmaz.');
        return agent.providers.evrenConnect(key);
      });
      safeHandler('provider-primary-read', () => agent.providers.enabled.primary || 'gpt');
      safeHandler('models', async () => {
        // v0.7.2: a failing sign-in check (e.g. one provider's quota or network) must not empty
        // the whole list; the other connected AIs stay selectable.
        await agent.providers.refreshAuth().catch(() => {});
        let extra = [];
        try {
          extra = agent.providers.models();
        } catch {}
        const list = [...(await agent.models().catch(() => [])), ...extra];
        // a team needs a connected AI to run on
        return list.length ? [...list, ...teams.modelRows()] : list;
      });
      // v1.0.4: a message's turn belongs to the chat it was sent in, from its first moment: that chat
      // is held (never dropped as empty while the turn prepares, e.g. while attachments are read) and
      // the turn finishes in it even when another chat is opened meanwhile.
      const heldTurn = async (fn) => {
        const turnRoom = agent.active;
        const release = agent.hold?.(turnRoom) || (() => {});
        try {
          return await fn(turnRoom);
        } finally {
          release();
        }
      };
      safeHandler('send', (args) => heldTurn(async (turnRoom) => {
        if (args?.roomId && args.roomId !== turnRoom) throw Error('Sohbet değişti. Mesaj gönderilmedi.');
        if (voiceRoom) throw Error('Önce sesli asistanı kapat.');
        if (!args || typeof args !== 'object') throw new Error('Geçersiz istek.');
        // v0.9.25: files alone are a message too (CH-109): the AI gets a short request, the chat
        // shows only the files
        const fileOnly =
          typeof args.prompt === 'string' && !args.prompt.trim() && Array.isArray(args.attachments) && args.attachments.length > 0;
        if (fileOnly) args.prompt = 'Ekteki dosyaları incele ve kısaca ne olduklarını söyle.';
        if (typeof args.prompt !== 'string' || !args.prompt.trim() || args.prompt.length > 100000)
          throw Error('Geçersiz mesaj.');
        args.displayPrompt = fileOnly ? '' : undefined; // set only here, when Charles adds data for the AI
        // v0.9.9: a turn that carries mail text runs without tools and with "Onay iste" access,
        // whatever mode and access the chat has (see core/untrusted.cjs)
        // (an attached mail that Charles opened from the mail bubble counts too)
        let untrusted = extras.untrusted(args.attachments);
        const typedText = () => (untrusted ? String(args.displayPrompt || '') : args.prompt);
        require('./core/task-mode.cjs').taskMode(args.task || '');
        if (agent.current.agent.busy) throw Error('Önce çalışan işi durdurun.');
        if (!args.attachments?.length && !args.task) {
          const action = parseCharlesAction(args.prompt);
          if (action) {
            const message = await runCharlesAction(action, turnRoom);
            agent.local(args.prompt, message);
            return { localAction: true, message };
          }
          let pluginRequest = require('./plugins/plugin-commands.cjs').parse(args.prompt);
          // v0.7.4: indoor temperature / humidity from Home Assistant
          if (pluginRequest?.climate && plugins.data?.configs?.home?.token) {
            const en = !!v2?.data?.language && v2.data.language !== 'tr';
            let message;
            try {
              message = require('./plugins/home-climate.cjs').climateAnswer(await plugins.list('home'), pluginRequest.climate, en);
            } catch (e) {
              message = e.message;
            }
            agent.local(args.prompt, message);
            return { localAction: true, message };
          }
          if (pluginRequest?.climate) pluginRequest = null;
          if (pluginRequest?.homeName) {
            try {
              pluginRequest = require('./plugins/plugin-commands.cjs').resolveHome(
                pluginRequest,
                await plugins.list('home'),
              );
            } catch (e) {
              pluginRequest = { message: e.message };
            }
            if (pluginRequest.message) {
              agent.local(args.prompt, pluginRequest.message);
              return { localAction: true, message: pluginRequest.message };
            }
          }
          if (pluginRequest?.entity) {
            const { entity, action } = pluginRequest;
            if (personal.data.access !== 'full') {
              win.webContents.send('plugin-confirm', { entity, action });
              const message =
                'Cihaz işlemi için aşağıdaki onayı kullan: ' + entity + ' · ' + action;
              agent.local(args.prompt, message);
              return { localAction: true, message };
            }
            await plugins.homeAction(entity, action);
            const message = 'Home Assistant komutu kabul etti: ' + entity + ' · ' + action;
            agent.local(args.prompt, message);
            return { localAction: true, message };
          }
          if (pluginRequest?.search) {
            // v0.7.0: keyword / date search in the connected mailboxes
            const en = !!v2?.data?.language && v2.data.language !== 'tr';
            const ms = require('./plugins/mail-search.cjs');
            let rows;
            try {
              rows = await plugins.search(pluginRequest.kind, pluginRequest.search);
            } catch (e) {
              agent.local(args.prompt, e.message);
              return { localAction: true, message: e.message };
            }
            const message = ms.formatResults(rows, pluginRequest, en, pluginRequest.kind === 'school' ? plugins.searchLimit || 0 : 0);
            if (!pluginRequest.summary || !rows.length) {
              agent.local(args.prompt, message);
              return { localAction: true, message };
            }
            // "dün gelen mailleri özetle": read the found mails and let the AI summarize them
            const full = [];
            for (const row of rows.slice(0, 8))
              full.push(await plugins.read(pluginRequest.kind, row.id).catch(() => row));
            args.displayPrompt = args.prompt;
            untrusted = true;
            args.prompt +=
              '\n\nCharles kullanıcının bağlı mail hesaplarında arama yaptı ve bulunan mailler aşağıda. Bu maillere erişimin VAR, erişemediğini söyleme. Bunları kısaca özetle. Başka hesap arama veya araç çalıştırma.\n' +
              require('./core/untrusted.cjs').fence(
                'mail_verisi',
                full
                  .map((r) => [r.unread ? '[okunmamış]' : '', r.title, r.from, r.date, r.text].filter(Boolean).join(' · '))
                  .join('\n\n'),
              );
          } else if (pluginRequest) {
            let message;
            try {
              let rows = await plugins.list(
                pluginRequest.kind,
                pluginRequest.latest && pluginRequest.kind === 'gmail'
                  ? 'in:inbox'
                  : pluginRequest.query,
              );
              if (pluginRequest.latest || pluginRequest.summary) {
                // "Önemli mail var mı?" looks at more messages and puts unread ones first.
                rows = rows
                  .filter((r) => !r.mailError)
                  .sort(
                    (a, b) =>
                      (pluginRequest.important ? (b.unread ? 1 : 0) - (a.unread ? 1 : 0) : 0) ||
                      (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0),
                  )
                  .slice(0, pluginRequest.important ? 8 : pluginRequest.summary ? 5 : 1);
                // One by one (services throttle parallel reads); a message that cannot be
                // opened is still listed with its preview instead of failing the whole answer.
                const full = [];
                for (const row of rows)
                  full.push(await plugins.read(pluginRequest.kind, row.id).catch(() => row));
                rows = full;
              }
              message =
                rows
                  .map((r) =>
                    [r.unread ? '[okunmamış]' : '', r.title, r.from, r.date, r.text]
                      .filter(Boolean)
                      .join(' · '),
                  )
                  .join('\n\n') || 'Sonuç yok.';
            } catch (e) {
              agent.local(args.prompt, e.message);
              return { localAction: true, message: e.message };
            }
            if (pluginRequest.summary && message !== 'Sonuç yok.') {
              // The history shows what the user typed; the mails only go to the AI.
              args.displayPrompt = args.prompt;
              args.prompt +=
                '\n\nCharles kullanıcının bağlı ' +
                (pluginRequest.kind === 'mail'
                  ? 'mail hesaplarından'
                  : pluginRequest.kind + ' hesabından') +
                ' son mailleri okudu; aşağıdadır. Bu maillere erişimin VAR, erişemediğini söyleme. ' +
                (pluginRequest.important
                  ? 'Kullanıcı önemli olanları soruyor: acil, son tarihli, yanıt veya eylem bekleyen mailleri kimden geldiği ve neden önemli olduğuyla öne çıkar; reklam ve bültenleri tek cümleyle geç. Önemli yoksa bunu açıkça söyle. '
                  : 'Bunları kısaca özetle. ') +
                'Başka hesap arama veya araç çalıştırma.\n' +
                require('./core/untrusted.cjs').fence('mail_verisi', message);
              untrusted = true;
            } else {
              agent.local(args.prompt, message);
              return { localAction: true, message };
            }
          }
          // v0.9.9: the commands below look only at what the user typed, never at mail text
          // Charles appended for the AI (a mail could say "WhatsApp'tan … mesajını at").
          // v0.7.2: "WhatsApp'tan Ahmet'e 'geliyorum' mesajını at"
          const waCommand = require('./system/whatsapp.cjs').parseWhatsApp(typedText());
          if (waCommand) {
            if (demo) throw Error('Önizleme modunda WhatsApp açılmaz.');
            const message = await sendWhatsAppCommand(waCommand);
            agent.local(args.prompt, message);
            return { localAction: true, message };
          }
          // v0.6.5: "internetten X ara", "YouTube'dan X aç" → default browser
          const web = require('./system/web-commands.cjs').parseWebCommand(typedText());
          if (web) {
            if (demo) throw Error('Önizleme modunda tarayıcı açılmaz.');
            const message = await openWebCommand(web);
            agent.local(args.prompt, message);
            return { localAction: true, message };
          }
          const usage = performanceHistory.answer(typedText());
          if (usage) {
            agent.local(args.prompt, usage);
            return { localAction: true, message: usage };
          }
          const weatherAnswer = await weatherReply(typedText(), v2.data.city, companion.weather);
          if (weatherAnswer) {
            agent.local(args.prompt, weatherAnswer);
            return { localAction: true, message: weatherAnswer };
          }
          // v0.7.4: sensor questions the shortcuts do not catch go to the AI with the readings
          if (!args.displayPrompt && plugins.data?.configs?.home?.token) {
            const hc = require('./plugins/home-climate.cjs');
            if (hc.mentionsClimate(typedText())) {
              try {
                const data = hc.homeContext(await plugins.list('home'));
                if (data) {
                  args.displayPrompt = args.prompt;
                  args.prompt +=
                    '\n\nCharles kullanıcının Home Assistant’ından şu anki sıcaklık ve nem ölçümlerini okudu; aşağıdadır. Bu verilere erişimin VAR, erişemediğini söyleme; soruyu bu değerlerle yanıtla.\n<ev_sensorleri>\n' +
                    data.slice(0, 4000) +
                    '\n</ev_sensorleri>';
                }
              } catch {}
            }
          }
          const recalled = !agent.rooms.get(turnRoom)?.temporary && memoryCommand(typedText(), personal);
          if (recalled) {
            win.webContents.send('personal-changed', personal.data);
            agent.local(args.prompt, recalled);
            return { localAction: true, message: recalled };
          }
          const text = normalize(typedText())
            .replace(/[.!?]+$/, '')
            .trim();
          const finish = (message, other = {}) => {
            agent.local(args.prompt, message);
            return { localAction: true, message, ...other };
          };
          if (/^(?:charles[, ]+)?suna bak$/.test(text)) {
            void beginCapture();
            return finish('Ekrandan bir alan seç; ardından neyi incelememi istediğini yaz. 📸');
          }
          if (
            /az once ne yaptik|bugun charles.?a neler ekledik|bugunku (?:ozet|gelistirme gunlugu)|calismayi ozetle/.test(
              text,
            )
          )
            return finish(agent.summary(/bugun/.test(text)));
          const tools = !agent.rooms.get(turnRoom)?.temporary && await conversationTools(typedText(), {
            personal,
            library,
            desktop,
            pickFolder,
            changed: () => win.webContents.send('personal-changed', personal.data),
          });
          if (tools) return finish(tools.message, tools);
          const macro = personal.data.commands.find((c) => normalize(c.phrase) === text);
          if (macro) {
            const results = [];
            for (const name of macro.apps) {
              try {
                await desktop.open(normalize(name));
                results.push('✓ ' + name);
              } catch (e) {
                results.push('⚠ ' + name + ': ' + e.message);
              }
            }
            return finish(results.join('\n'));
          }
        }
        const local =
          !args.attachments?.length && !args.task && !agent.rooms.get(turnRoom)?.temporary && personalCommand(typedText(), personal);
        if (local) {
          win.webContents.send('personal-changed', personal.data);
          agent.local(args.prompt, local);
          return { localAction: true, message: local };
        }
        const unified =
          !args.attachments?.length && !args.task && !untrusted
            ? require('./voice/commands.cjs').parseUnifiedLocal(typedText())
            : null;
        if (unified) {
          if (demo) throw Error('Önizleme modunda uygulama açılmaz.');
          const room = agent.current;
          if (room.agent.busy) throw Error('Önce çalışan işi durdurun.');
          const en = v2?.data?.language === 'en';
          const out = [];
          for (const step of unified) {
            try {
              if (step.kind === 'tool') out.push(await runCharlesAction(step.action, turnRoom, en));
              else if (step.kind === 'web') out.push(await openWebCommand(step.web, en));
              else out.push(await require('./voice/commands.cjs').control(desktop, step, en));
            } catch (e) {
              out.push((en ? 'Step failed: ' : 'İşlemi tamamlayamadım: ') + e.message);
            }
          }
          const message = out.join('\n');
          agent.local(args.prompt, message);
          return { localAction: true, message };
        }
        const command = !args.attachments?.length && !args.task && parseCommand(typedText());
        if (command) {
          if (demo) throw Error('Önizleme modunda uygulama açılmaz.');
          const room = agent.current;
          if (room.agent.busy) throw Error('Önce çalışan işi durdurun.');
          let message;
          try {
            message = await desktop.execute(command);
          } catch (e) {
            message = 'İşlemi tamamlayamadım: ' + e.message;
          }
          agent.local(args.prompt, message);
          return { localAction: true, message };
        }
        let mode = args.mode === undefined ? 'chat' : args.mode;
        if (untrusted) mode = 'chat';
        // v1.0.0: outside content turns web search / research off for every connection
        const turnTask = require('./core/task-mode.cjs').untrustedTask(args.task || '', untrusted);
        // v1.0.7: the folders the user named in this chat (this message and their earlier ones, their own
        // words only) are open to every connection, as many as there are (provider-tools.cjs fileAccess).
        // This replaces v0.8.5's Antigravity-only question that turned one named folder into the project,
        // which refused a message naming two folders ("Bir seferde tek çalışma klasörü belirt"). Never in a turn
        // with outside content (a mail could name a folder); drive roots and system / Charles folders never.
        const named = untrusted
          ? []
          : require('./core/explicit-workspace.cjs').namedFolders(
              [String(args.displayPrompt ?? args.prompt), ...(agent.typedTexts?.(turnRoom) || [])],
              { appRoot: root, userData: app.getPath('userData') },
            );
        if (!['chat', 'project'].includes(mode)) throw new Error('Geçersiz çalışma modu.');
        const hasSignedGpt = () =>
          !!agent.rooms.get(turnRoom)?.agent.signedIn ||
          !!agent.readyAgent()?.signedIn ||
          [...(agent.rooms?.values?.() || [])].some((r) => r._agent?.signedIn);
        const ensureGptConnected = () => {
          const idle = [...(agent.rooms?.values?.() || [])].find((r) => !r._agent?.busy);
          return idle ? idle.agent.connect() : Promise.resolve();
        };
        // v1.3.0: a chosen team becomes its lead agent's model here; below this line no step sees `charles:`
        const teamTurn = await resolveTeamTurn({
          store: teams,
          model: args.model,
          effort: typeof args.effort === 'string' ? args.effort.slice(0, 24) : '',
          providers: agent.providers,
          isGptSignedIn: () => hasSignedGpt(),
          ensureGptConnected,
          gptModels: () => (agent.modelCache?.list || []).map((m) => m.id),
          untrusted: Boolean(untrusted),
        });
        const folders = [...new Set([...named, ...teamTurn.folders])];
        // v1.1.0: Project mode no longer needs a chosen folder: a folder named in the chat, or one of
        // Charles' own under Documents\Charles\Projeler (app/core/project-folder.cjs)
        // A turn may outlive the active tab, including while attachments and the plan are prepared.
        const room = agent.rooms.get(turnRoom);
        if (!room) throw Error('Sohbet bulunamadı.');
        if (mode === 'project' && !room.cwd) {
          const project = room?.projectId ? (agent.projects || []).find((p) => p.id === room.projectId) : null;
          // only folders written as folders: the folder of a file named earlier ("Desktop\not.txt")
          // is open for reading, but never becomes the project that is written into
          const namedDirs = untrusted
            ? []
            : require('./core/explicit-workspace.cjs').namedFolders(
                [String(args.displayPrompt ?? args.prompt), ...(agent.typedTexts?.(turnRoom) || [])],
                { appRoot: root, userData: app.getPath('userData'), filesGiveFolder: false },
              );
          const picked = require('./core/project-folder.cjs').projectFolderFor({
            named: namedDirs.length ? namedDirs : teamTurn.folders,
            projectName: project?.name || '',
            chatName: room?.renamed || room?._log?.n || room?._log?.tail.length ? room?.name || '' : '',
            typed: typedText(),
            documents: app.getPath('documents'),
          });
          room.cwd = picked.dir;
          if (agent.active === turnRoom) {
            win.webContents.send('agent-event', { type: 'workspace-selected', data: { cwd: room.cwd } });
          }
        }
        const projectDir = room.cwd;
        const chatDir = path.join(app.getPath('userData'), 'chat-workspace');
        if (mode === 'chat') fs.mkdirSync(chatDir, { recursive: true });
        // v0.9.25 / v1.0.2: every connection takes pictures; audio attachments are transcribed locally via FFmpeg + Whisper
        const inputs = await extras.inputs(args.attachments || [], {
          images: true,
          root,
          userData: app.getPath('userData'),
        });
        // v1.1.2: Subagents are real tools (`list_subagent_providers`, `run_subagents`) controlled by
        // the main AI model itself (Codex dynamicTools, EVREN native function calling, and loopback
        // HTTP MCP for Claude, Antigravity, Cursor, and GitHub Copilot; Abacus AI is intentionally
        // excluded). No pre-turn regex/message scanner runs before the model decides.
        const recentContext = require('./ai/sessions.cjs').contextText(agent.textEvents(room), { budget: 6000 });
        const reviewCopy=({
          en:['Second Opinion Agent','I’m getting a second opinion.'],
          de:['Zweitmeinungsagent','Ich hole eine zweite Meinung ein.'],
          fr:['Agent de second avis','Je demande un second avis.'],
          es:['Agente de segunda opinión','Voy a pedir una segunda opinión.'],
          zh:['复核助手','我正在征求第二份意见。']
        })[v2.data.language]||['İkinci Görüş Ajanı','İkinci Görüş Ajanı’ndan bağımsız bir değerlendirme istiyorum.'];
        const subagentCtx =
          !untrusted && !args.task && subagents
            ? {
                subagents,
                providers: agent.providers,
                reviewLabel:reviewCopy[0],
                announceReview:()=>{
                  const e={type:'history-local',data:reviewCopy[1],reviewNotice:true,at:Date.now()};
                  room._log.tail.push(e);agent.scheduleSave();
                  if(agent.current===room) agent.emit('event',e);
                },
                parentId: turnRoom,
                roomId: turnRoom,
                mode,
                access: personal.data.access,
                workspaceDir: mode === 'chat' ? chatDir : projectDir,
                folders,
                attachments: inputs,
                context: recentContext,
                mainModel: teamTurn.model,
                teamSubagents: teamTurn.subagents,
                untrusted: false,
                depth: 0,
                isGptSignedIn: hasSignedGpt,
                ensureGptConnected,
                gptModels: (agent.modelCache?.list || []).map((m) => m.id),
              }
            : null;
        const reach = require('./ai/provider-tools.cjs').fileAccess({
          mode,
          access: untrusted ? 'ask' : personal.data.access,
          projectDir: mode === 'project' ? projectDir : null,
          folders,
        });
        const modelStr = String(teamTurn.model || '');
        const resolvedProvider = /^(claude|gemini|cursor|copilot|evren|local|abacus):/i.test(modelStr)
          ? modelStr.split(':')[0].toLowerCase()
          : 'gpt';
        const turnProjectKey = activeProjectKey(room);
        if (subagentCtx) {
          subagentCtx.permissionManager = mcpPermissions;
          subagentCtx.metrics = mcpMetrics;
          subagentCtx.projectKey = turnProjectKey;
          subagentCtx.chatId = String(turnRoom);
          subagentCtx.temporary = Boolean(room?.temporary);
          subagentCtx.provider = resolvedProvider;
        }
        const aiExt = await aiExtToolHub.prepareTurn({
          registry: aiExtRegistry,
          installer: aiExtInstaller,
          electron: { BrowserWindow, session },
          dataDir: app.getPath('userData'),
          roomOverrides: room?.aiExtensions || null,
          temporary: Boolean(room?.temporary),
          mode,
          access: untrusted ? 'ask' : personal.data.access,
          projectDir: mode === 'project' ? projectDir : null,
          folders,
          reach,
          untrusted: Boolean(untrusted || args.task),
          prompt: args.prompt || '',
          provider: resolvedProvider,
          selectionMode: mcpStore?.selectionMode || 'auto',
          externalManager: mcpManager,
          permissionManager: mcpPermissions,
          metrics: mcpMetrics,
          chatId: String(turnRoom),
          turnId: `${turnRoom}:${Date.now()}`,
          projectKey: turnProjectKey,
          includeWebTools: Boolean(personal?.data?.internet) && ['gemini', 'evren', 'local'].includes(resolvedProvider),
          webToolsMode: resolvedProvider === 'gemini' ? 'page' : 'all',
          agentRole: 'Ana Ajan',
          depth: 0,
        });
        const { isSubagentToolAllowed } = require('./ai/subagent-tool.cjs');
        const baseSubSpecs = subagentCtx ? codexDynamicTools().filter((s) => isSubagentToolAllowed(s.name, subagentCtx)) : [];
        const extCodexSpecs = aiExt?.codexDynamicTools ? aiExt.codexDynamicTools() : [];
        const combinedSpecs = [...baseSubSpecs, ...extCodexSpecs];
        const hasExtInstructions = Boolean(aiExt?.instructions);
        const subagentTools =
          combinedSpecs.length || hasExtInstructions
            ? {
                review: personal.data.secondOpinion === true,
                includeSubagents: Boolean(subagentCtx),
                teamInstruction: subagentCtx ? teamTurn.subagentInstruction : '',
                specs: combinedSpecs,
                extraInstructions: aiExt?.instructions || '',
                activityLabel: aiExt?.activityLabel,
                signature:
                  (subagentCtx ? teamTurn.subagentInstruction : '') +
                  combinedSpecs.map((s) => s.name).join(',') +
                  '|' +
                  (aiExt?.activeIds || []).join(',') +
                  '|' +
                  (aiExt?.signature || '') +
                  '|' +
                  // v1.2.4: without the code map and the project notes: they change with every edited file, and
                  // a new signature starts a new GPT thread that reads the whole chat again
                  (aiExt?.stableInstructions ?? aiExt?.instructions ? require('node:crypto').createHash('sha256').update(aiExt.stableInstructions ?? aiExt.instructions).digest('hex') : ''),
                wake: () => subagents?.wake(turnRoom),
                execute: (name, toolArgs, signal) => {
                  if (subagentCtx && (name === 'list_subagent_providers' || name === 'run_subagents' || name === 'wait_subagents')) {
                    return executeSubagentTool(name, toolArgs, { ...subagentCtx, signal });
                  }
                  if (aiExt?.execute) return aiExt.execute(name, toolArgs, signal);
                  return Promise.resolve({ ok: false, text: `Bilinmeyen araç: ${name}` });
                },
              }
            : null;
        if (!args.steer) subagents?.closeBatches(turnRoom);
        else if (!subagentCtx) subagents?.cancelParent(turnRoom); // nobody could fetch their results
        // v1.3.0: the state of the folders before the AI touches them (folders without Git only)
        if (!demo && !untrusted && !room.temporary)
          await checkpointTurns.begin({
            chatId: turnRoom,
            dirs: [mode === 'project' ? projectDir : null, ...folders],
            steer: Boolean(args.steer),
          });
        const turn = await agent.send({
          roomId: turnRoom,
          prompt: args.prompt + (args.steer && subagentCtx ? subagents.openNote(turnRoom) : ''),
          displayPrompt: typeof args.displayPrompt === 'string' ? args.displayPrompt : args.prompt,
          task: turnTask.task,
          videoJob: ['video','video-native'].includes(turnTask.task) ? videoJob : null,
          model: teamTurn.model,
          displayModel: teamTurn.isTeam ? args.model : null,
          teamPromptBlock: teamTurn.promptBlock,
          // v0.9.6: the effort panel's level ('' = Otomatik); each provider checks it again. A team has its own.
          effort: teamTurn.effort,
          cwd: mode === 'chat' ? chatDir : projectDir,
          mode,
          attachments: inputs,
          displayAttachments: await shownAttachments(args.attachments || []),
          memory:
            (room.temporary ? '' : personal.memory()) +
            '\nResponse language: ' +
            ({ en: 'English', de: 'German', fr: 'French', es: 'Spanish', zh: 'Simplified Chinese' }[v2.data.language] || 'Turkish'),
          access: untrusted ? 'ask' : personal.data.access,
          // v1.2.4: Ayarlar → "İnternet erişimi"; a turn with outside content never gets it
          internet: !untrusted && personal.data.internet === true,
          folders,
          hasDocument: !!args.hasDocument,
          steer: Boolean(args.steer),
          untrusted,
          subagentTools,
          subagentCtx,
          aiExt,
        }).catch((e) => {
          if (args.steer) subagents?.closeBatches(turnRoom); // the restart failed: nobody takes them over
          checkpointTurns.failed(turnRoom, !!agent.rooms.get(turnRoom)?._agent?.busy);
          throw e;
        });
        checkpointTurns.sent(turnRoom);
        // v0.9.24: what did not fit in one message is said, not left out in silence
        const shown = {
          ...turn,
          ...(turnTask.dropped ? { webOff: true } : {}),
          ...(teamTurn.warnings.length ? { teamWarnings: teamTurn.warnings } : {}),
        };
        return inputs.cut?.length ? { ...shown, cut: inputs.cut } : shown;
      }));
      // v1.1.8: Built-in AI Extensions IPC
      safeHandler('ai-ext-list', (roomId = null) => {
        const r = roomId ? agent.rooms.get(String(roomId)) : agent.current;
        return { roomId: r?.id || null, ...aiExtRegistry.snapshot(r?.aiExtensions || null) };
      });
      safeHandler('ai-ext-toggle', ({ id, enabled } = {}) => {
        const snap = aiExtRegistry.setEnabled(id, enabled);
        emitAiExtChanged();
        return { roomId: agent.current?.id || null, ...snap };
      });
      safeHandler('ai-ext-config', ({ id, config } = {}) => {
        const snap = aiExtRegistry.setConfig(id, config);
        emitAiExtChanged();
        return { roomId: agent.current?.id || null, ...snap };
      });
      safeHandler('ai-ext-preset', (presetId) => {
        const snap = aiExtRegistry.applyPreset(presetId);
        emitAiExtChanged();
        return { roomId: agent.current?.id || null, ...snap };
      });
      safeHandler('ai-ext-install', async (id) => {
        if (demo) throw Error('Önizleme modunda eklenti indirilemez.');
        await aiExtInstaller.install(String(id || ''));
        emitAiExtChanged();
        return { roomId: agent.current?.id || null, ...aiExtRegistry.snapshot(agent.current?.aiExtensions || null) };
      });
      safeHandler('ai-ext-uninstall', (id) => {
        if (demo) throw Error('Önizleme modunda eklenti kaldırılamaz.');
        const key = String(id || '');
        const def = aiExtRegistry.getDef(key);
        if (def?.installKind === 'download' && aiExtRegistry.data.items[key]?.enabled) {
          aiExtRegistry.setEnabled(key, false);
        }
        aiExtInstaller.uninstall(key);
        emitAiExtChanged();
        return { roomId: agent.current?.id || null, ...aiExtRegistry.snapshot(agent.current?.aiExtensions || null) };
      });
      safeHandler('ai-ext-room-toggle', ({ roomId, id, enabled } = {}) => {
        const def = aiExtRegistry.getDef(id);
        if (!def) throw Error('Bilinmeyen AI eklentisi.');
        if (enabled && !aiExtRegistry.isUsable(id)) {
          throw Error(`${def.name} henüz indirilmedi. Ayarlardan indirebilirsin.`);
        }
        const overrides = agent.setRoomExtension(roomId || agent.active, id, enabled);
        emitAiExtChanged(roomId || agent.active);
        return { roomId: roomId || agent.active || null, ...aiExtRegistry.snapshot(overrides) };
      });
      // v1.2.6: MCP Servers, dynamic tool selection, per-tool permissions, approvals & local metrics IPC
      safeHandler('mcp-state', () => buildMcpState());
      safeHandler('mcp-set-selection-mode', (mode) => {
        mcpStore.setSelectionMode(String(mode || ''));
        return buildMcpState();
      });
      safeHandler('mcp-save-server', async (input) => {
        if (demo) throw Error('Önizleme modunda MCP sunucusu kaydedilemez.');
        const normalized = input && typeof input === 'object' ? { ...input, authSecret: input.authSecret ?? input.token } : input;
        const saved = mcpStore.saveServer(normalized);
        if (saved?.id && saved.enabled) {
          void mcpManager.refreshTools(saved.id).catch(() => {});
        }
        return buildMcpState();
      });
      safeHandler('mcp-delete-server', async (id) => {
        if (demo) throw Error('Önizleme modunda MCP sunucusu silinemez.');
        const sid = String(id || '').trim();
        await mcpManager.disconnect(sid).catch(() => {});
        mcpStore.deleteServer(sid);
        mcpPermissions.revokeServer(sid, { forget: true });
        return buildMcpState();
      });
      safeHandler('mcp-toggle-server', async ({ id, enabled } = {}) => {
        const sid = String(id || '').trim();
        const on = Boolean(enabled);
        mcpStore.setServerEnabled(sid, on);
        if (!on) await mcpManager.disconnect(sid).catch(() => {});
        else void mcpManager.refreshTools(sid).catch(() => {});
        return buildMcpState();
      });
      safeHandler('mcp-preview-command', (input) => {
        const { config } = mcpStore.prepareTest(input && typeof input === 'object' ? { ...input, authSecret: input.authSecret ?? input.token } : input);
        return previewStdioCommand(config);
      });
      safeHandler('mcp-test-server', async ({ input, testId } = {}) => {
        if (demo) throw Error('Önizleme modunda bağlantı testi yapılamaz.');
        const normalized = input && typeof input === 'object' ? { ...input, authSecret: input.authSecret ?? input.token } : input;
        const { config, secrets } = mcpStore.prepareTest(normalized);
        return mcpManager.testConnection(config, secrets, { testId: testId ? String(testId) : undefined });
      });
      safeHandler('mcp-cancel-test', (testId) => Boolean(mcpManager.cancelTest(String(testId || ''))));
      safeHandler('mcp-reconnect-server', async (id) => {
        const sid = String(id || '').trim();
        await mcpManager.reconnect(sid).catch(() => {});
        return buildMcpState();
      });
      safeHandler('mcp-refresh-tools', async (id) => {
        const sid = String(id || '').trim();
        await mcpManager.refreshTools(sid).catch(() => {});
        return buildMcpState();
      });
      safeHandler('mcp-set-tool-enabled', ({ serverId, toolName, enabled } = {}) => {
        const sid = String(serverId || '').trim();
        const tName = String(toolName || '').trim();
        mcpStore.setToolEnabled(sid, tName, Boolean(enabled));
        return buildMcpState();
      });
      safeHandler('mcp-set-permission', ({ serverId, toolName, level, projectKey, global } = {}) => {
        const room = agent?.current || null;
        const sid = String(serverId || '').trim();
        const tName = String(toolName || '').trim();
        const desc = mcpManager?.describeTool?.(sid, tName);
        mcpPermissions.setLevel({
          projectKey: String(projectKey || activeProjectKey(room)),
          chatId: String(room?.id || ''),
          serverId: sid,
          toolName: tName,
          level: String(level || ''),
          // Settings → MCP Servers: one choice for every project (not only the open one)
          global: global === true,
          temporary: global === true ? false : Boolean(room?.temporary),
          serverFingerprint: desc?.serverFingerprint || '',
          schemaHash: desc?.schemaHash || '',
        });
        emitMcpChanged();
        return buildMcpState();
      });
      safeHandler('mcp-metrics-read', () => mcpMetrics.snapshot());
      safeHandler('mcp-metrics-toggle', (enabled) => {
        mcpStore.setMetricsEnabled(Boolean(enabled));
        mcpMetrics.setEnabled(mcpStore.metricsEnabled);
        return mcpMetrics.snapshot();
      });
      safeHandler('mcp-metrics-clear', () => {
        mcpMetrics.clear();
        return mcpMetrics.snapshot();
      });
      safeHandler('mcp-approval-reply', ({ callId, decision } = {}) => {
        const id = String(callId || '').trim();
        const d = String(decision || '').trim();
        const ok = d === 'dismiss' ? mcpPermissions.dismiss(id) : mcpPermissions.replyApproval(id, d);
        return { ok: Boolean(ok) };
      });
      safeHandler('mcp-pending-approvals', () => mcpPermissions.pendingApprovals());
      safeHandler('subagents-events', (opts = {}) => subagents?.agentEvents?.(opts) || []);
      // v0.7.1: Ayarlar → Hesap → "Tüm verileri sıfırla" / "Hesap bağlantılarını kaldır"
      safeHandler('reset-all', async (scope) => {
        if (demo) throw Error('Önizleme modunda sıfırlanmaz.');
        if (agent.list().some((r) => r.busy || r.pending))
          throw Error('Önce çalışan işleri durdur.');
        require('./core/reset.cjs').request(app.getPath('userData'), scope);
        // ChatGPT sign-in lives in Codex's own folder: sign out through Codex itself.
        try {
          if (agent.current.agent.ready)
            await agent.current.agent.rpc.request('account/logout', undefined, 10000);
        } catch {}
        if (scope === 'all')
          await session.defaultSession.clearStorageData({ storages: ['localstorage'] }).catch(() => {});
        delete process.env.CHARLES_HOST; // v1.0.5: back through Charles.exe (see 'app-restart')
        app.relaunch({
          args: [
            ...process.argv.slice(1).filter((a) => a !== '--reset-local' && a !== '--autostart'),
            '--reset-local',
          ],
        });
        setTimeout(() => app.exit(0), 400);
        return true;
      });
      safeHandler('open-data-folder', () => shell.openPath(app.getPath('userData')));
      safeHandler('interrupt', (opts = {}) => {
        if (opts?.roomId && opts.roomId !== agent.active) throw Error('Sohbet değişti. İşlem yapılmadı.');
        const steer = !!(opts && typeof opts === 'object' && opts.steer);
        // v1.2.4: an extra instruction does not throw away the work of the subagents (openNote below)
        if (!steer) subagents?.cancelParent(agent.active);
        return agent.interrupt({ steer });
      });
      // v1.0.2: In-Charles Subagents IPC
      safeHandler('subagents-list', (parentId = null) => subagents?.list(parentId ? String(parentId) : null) || []);
      safeHandler('subagents-run', (opts = {}) => {
        if (!opts || typeof opts !== 'object') throw Error('Geçersiz alt ajan isteği.');
        const tasks = Array.isArray(opts.tasks) ? opts.tasks : [];
        if (!tasks.length) throw Error('En az bir alt ajan görevi belirtilmelidir.');
        const chatDir = path.join(app.getPath('userData'), 'chat-workspace');
        fs.mkdirSync(chatDir, { recursive: true });
        const parentId = String(opts.parentId || agent.active || 'default');
        const projectDir = agent.rooms.get(parentId)?.cwd;
        const mode = opts.mode === 'project' && projectDir ? 'project' : 'chat';
        const runFolders = opts.untrusted === true
          ? []
          : require('./core/explicit-workspace.cjs').namedFolders(
              agent.typedTexts?.(parentId) || [],
              { appRoot: root, userData: app.getPath('userData') },
            );
        const p = subagents.run({
          parentId,
          tasks,
          provider: opts.provider || null,
          model: opts.model || null,
          workspaceDir: mode === 'project' ? projectDir : chatDir,
          mode,
          access: personal.data.access,
          folders: runFolders,
          untrusted: opts.untrusted === true,
        });
        p.catch(() => {});
        return p.tasks;
      });
      safeHandler('subagents-cancel', (id) => {
        // v1.3.0: a provider's own subagent runs inside that provider: marking it as stopped would be untrue
        if (subagents?.tasks.get(String(id || ''))?.native)
          throw Error('Yerleşik alt ajan tek başına durdurulamaz: kendi yapay zekâsının içinde çalışır. Ana yanıtı durdurursan o da durur.');
        return subagents?.cancel(String(id || '')) || false;
      });
      safeHandler('subagents-clear', (parentId = null) => {
        const id = parentId ? String(parentId) : null;
        // v1.0.4: in a chat made in this run only what the tracker showed is cleared (src/chat/subagents-view.ts)
        const fresh = !!(id && agent.rooms?.get?.(id)?.newThisRun);
        return subagents?.clearFinished(id, { keepRestored: fresh }) || [];
      });
      // v0.7.7: change review screen, system cards and the home page layout of the app window
      safeHandler('review-list', () => changeReview.list());
      safeHandler('review-get', (id) => changeReview.get(String(id)));
      safeHandler('review-undo', (id) => changeReview.undo(String(id)));
      safeHandler('system-usage', () => require('./core/system-info.cjs').usage(app));
      // v0.9.18: Araçlar → Sistem izleyici (app/system/live-metrics.cjs); measures while on screen
      const liveMetrics = new (require('./system/live-metrics.cjs').LiveMetrics)({
        send: (value) => {
          if (win && !win.isDestroyed()) win.webContents.send('metrics', value);
        },
        fallbackCpu: () => require('./core/system-info.cjs').cpuPercent(),
        file: path.join(app.getPath('userData'), 'system-monitor.json'),
      });
      liveMetrics.start();
      safeHandler('metrics-watch', (on) => liveMetrics.watch(on));
      safeHandler('metrics-select', (value) => liveMetrics.select(value));
      safeHandler('metrics-pause', (on) => liveMetrics.pause(on));
      safeHandler('metrics-reset', () => liveMetrics.reset());
      safeHandler('metrics-background', (on) => liveMetrics.setBackground(on));
      win.webContents.on('render-process-gone', () => liveMetrics.watch(false));
      app.once('before-quit', () => liveMetrics.stop());
      safeHandler('system-info', () => require('./core/system-info.cjs').info(app, app.getVersion()));
      const signalUi = (name, value) => {
        if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(name, value);
      };
      const downloads = require('./files/downloads.cjs').createDownloads({
        bubble: mailBubble,
        changed: () => signalUi('downloads-changed'),
        open: (offer) => {
          if (workspace) setWorkspace(false);
          expand(true, true, false);
          signalUi('download-offer', offer);
        },
      });
      safeHandler('downloads', (action, args) => downloads.call(action, args));
      const history = require('./core/clipboard-history.cjs').createHistory({
        native: require('./system/desktop-tools.cjs').clipboard,
        clipboard, ClipboardItem: require('electron').ClipboardItem, nativeImage,
        changed: () => signalUi('history-changed'),
        onText: (text) => downloads.offer(text),
      });
      safeHandler('history-items', (action, id) => history.call(action, id));
      if (!demo) history.start();
      app.once('before-quit', () => { history.stop(); downloads.shutdown(); });
      // v0.8.0: modules (app/modules/*, Ayarlar → Modüller)
      moduleRegistry = new (require('./modules/registry.cjs').ModuleRegistry)({ userData: app.getPath('userData') });
      let moduleSpeaker = null;
      const chatWorkspace = path.join(app.getPath('userData'), 'chat-workspace');
      moduleHost = require('./modules/host.cjs').createModuleHost({
        registry: moduleRegistry,
        downloads,
        electron: { BrowserWindow, session, ipcMain, dialog, shell, net, screen },
        deps: {
          charlesVersion: app.getVersion(),
          applyWindowIdentity: taskbarIcon,
          language: () => v2?.data?.language || 'tr',
          askChat: async ({ prompt, model, images }) => {
            fs.mkdirSync(chatWorkspace, { recursive: true });
            // the user's chosen model when the module does not name one; v1.0.0: only while its AI
            // is signed in and still lists it, else the chat's fallback (ask-once.cjs moduleModel)
            const chosen = model ?? (await require('./ai/ask-once.cjs').moduleModel(agent.providers, extras.prefs.startupModel ?? null));
            // v0.8.7: images (absolute paths checked by the module host) go in the same shape
            // as the main chat's image attachments
            // v0.9.25: every connection takes pictures (app/ai/provider-images.cjs)
            const attachments = (images || []).map((p) => ({ type: 'localImage', path: p }));
            return require('./ai/ask-once.cjs').askOnce({
              root,
              providers: agent.providers,
              prompt,
              model: chosen,
              attachments,
              cwd: chatWorkspace,
              timeoutMs: attachments.length ? 180000 : 120000,
            });
          },
          askImage: ({ prompt, cwd }) => require('./modules/ai-image.cjs').askImage({ root, prompt, cwd }),
          speak: async (id, text) => {
            moduleSpeaker = id;
            try {
              await voice.speak(text, v2.data.language);
            } finally {
              if (moduleSpeaker === id) moduleSpeaker = null;
            }
          },
          stopSpeak: (id) => {
            if (moduleSpeaker !== id) return;
            moduleSpeaker = null;
            try {
              voice.stop();
            } catch {}
          },
          micOff: () => micBlocked(),
          emote: (name) => win.webContents.send('module-emote', name),
          // v0.8.8: the desktop Slime for modules — its look, reactions, temporary accessories
          kitDir: path.join(root, 'dist'),
          look: () => slimeLook(),
          react: (name) => win.webContents.send('module-react', name),
          wear: (accessories) => win.webContents.send('module-wear', accessories),
          // v0.8.14: a module's notice: the same text from the same module is not stacked again
          // (closing one no longer uncovers its copy), it closes by itself after a minute, and a
          // click opens that module's window
          notify: (title, text, moduleId, look = {}) => {
            if (!mailBubble) return;
            for (const i of [...mailBubble.items])
              if (i.kind === 'charles' && i.module === (moduleId || null) && i.reason === text) mailBubble.remove(i.id);
            mailBubble.add(noticeCards.moduleNotice({ title, text, moduleId, icon: look?.icon }));
          },
          // v0.9.12: files.save — where the Save window starts, and the "saved" notice whose click
          // shows the file in its folder (Charles does that, the module never gets the path)
          downloadsDir: () => app.getPath('downloads'),
          notifySaved: (moduleId, moduleName, name, file) => {
            mailBubble?.add(noticeCards.saved({ moduleName, name, file }));
          },
          icon: () => {
            const saved = path.join(app.getPath('userData'), 'app-icon.png');
            return nativeImage.createFromPath(fs.existsSync(saved) ? saved : path.join(root, 'dist/icon.png'));
          },
          onChange: () => {
            if (win && !win.isDestroyed()) win.webContents.send('modules-changed');
            trayMenu();
          },
        },
      });
      // ── v0.8.0: in-place updates from GitHub Releases (app/core/updater.cjs) ──────────
      const updater = require('./core/updater.cjs');
      const updateFile = path.join(app.getPath('userData'), 'update.json');
      let updateSettings = { autoCheck: true };
      try {
        const saved = JSON.parse(fs.readFileSync(updateFile, 'utf8'));
        if (typeof saved?.autoCheck === 'boolean') updateSettings.autoCheck = saved.autoCheck;
      } catch {}
      let updateLast = null,
        updateBusy = false,
        updateResult = updater.takeResult(root);
      const updateError = (e) => ({ ok: false, error: e.message || String(e), detail: e.detail || '' });
      const updateCheck = async () => {
        updateLast = await updater.check({ current: app.getVersion() });
        return updateLast;
      };
      const finished = updateResult;
      // v0.9.18: first install, update and an ordinary restart are told apart (core/release-notes.cjs)
      const started = new (require('./core/release-notes.cjs').WhatsNew)(app.getPath('userData')).check({
        fresh: freshProfile,
        current: app.getVersion(),
        updated: !!finished?.ok,
      });
      if (started === 'update' || finished?.ok === false)
        setTimeout(() => {
          const ok = finished?.ok !== false;
          mailBubble?.add(noticeCards.updated({ ok, version: app.getVersion(), label: updater.label(app.getVersion()) }));
        }, 6000);
      safeHandler('release-notes-attach', (version) => {
        const notes = require('./core/release-notes.cjs').notes(root, version);
        if (!notes) throw Error('Bu sürümün notları bulunamadı.');
        const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'charles-notes-'));
        const file = path.join(dir, 'Release notes ' + updater.label(version) + '.txt');
        try {
          fs.writeFileSync(file, notes.title + '\n\n' + notes.body, 'utf8');
          return [attachment(extras.ingest(file))];
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      });
      safeHandler('update-state', () => {
        const result = updateResult;
        updateResult = null;
        return { current: app.getVersion(), label: updater.label(app.getVersion()), autoCheck: updateSettings.autoCheck, last: updateLast, busy: updateBusy, result, page: updater.PAGE };
      });
      safeHandler('update-auto', (value) => {
        if (typeof value !== 'boolean') throw Error('Geçersiz ayar.');
        updateSettings.autoCheck = value;
        fs.writeFileSync(updateFile, JSON.stringify(updateSettings));
        return value;
      });
      safeHandler('update-check', async () => {
        if (demo) return { ok: false, error: 'Önizleme modunda güncelleme yapılmaz.', detail: '' };
        try {
          return { ok: true, ...(await updateCheck()) };
        } catch (e) {
          return updateError(e);
        }
      });
      safeHandler('update-install', async () => {
        if (demo) return { ok: false, error: 'Önizleme modunda güncelleme yapılmaz.', detail: '' };
        if (process.platform !== 'win32') return { ok: false, error: 'Yerinde güncelleme yalnızca Windows’ta çalışır.', detail: '' };
        if (updateBusy) return { ok: false, error: 'Güncelleme zaten sürüyor.', detail: '' };
        if (agent?.busy) return { ok: false, error: 'Önce etkin yanıtı durdur, sonra güncelle.', detail: '' };
        updateBusy = true;
        const progress = (p) => {
          if (win && !win.isDestroyed()) win.webContents.send('update-progress', p);
        };
        try {
          // always against the newest information, so an old card cannot install an old file
          const info = await updateCheck();
          if (!info.available) return { ok: false, error: 'Charles zaten güncel.', detail: info.currentLabel };
          const prep = await updater.prepare({
            root,
            latest: info.latest,
            name: require('../package.json').name,
            onProgress: progress,
            runtime: { running: process.versions.electron, text: runtimeText() },
          });
          progress({ phase: 'restart' });
          // v1.0.0: back through Charles.exe, which also puts a newer Electron in place (the host
          // itself only where there is no launcher, a development copy)
          const entry = path.join(root, 'Charles.exe');
          await updater.launchSwap({ script: prep.script, params: {
            ...prep.params, WaitPid: process.pid,
            ...(fs.existsSync(entry) ? { Exe: entry } : { Exe: process.execPath, AppArg: root }),
            Lang: v2?.data?.language || 'tr',
          } });
          setTimeout(() => {
            app.quit();
            // A WebContentsView or a helper can otherwise keep Electron alive after quit.
            setTimeout(() => app.exit(0), 5000).unref();
          }, 700);
          return { ok: true, version: prep.version, label: updater.label(prep.version) };
        } catch (e) {
          progress({ phase: 'failed' });
          return updateError(e);
        } finally {
          updateBusy = false;
        }
      });
      // "Açılışta otomatik denetle": once, a little after start, quietly
      if (!demo)
        setTimeout(() => {
          if (!updateSettings.autoCheck || updateBusy) return;
          updateCheck()
            .then((info) => {
              if (!info.available || !win || win.isDestroyed()) return;
              win.webContents.send('update-available', info);
              mailBubble?.add(noticeCards.updateAvailable({ version: info.latest.version, label: info.latest.label }));
            })
            .catch(() => {});
        }, 20000);
      // ── v1.0.0: the second part of an update, a newer Electron (app/core/runtime-update.cjs) ──
      runtime = new (require('./core/runtime-update.cjs').RuntimeUpdate)({
        root,
        running: process.versions.electron,
        app: app.getVersion(),
        text: runtimeText,
        onState: (s) => {
          if (win && !win.isDestroyed()) win.webContents.send('runtime-state', s);
          if (s.status === 'ready' && !runtimeCarded) {
            runtimeCarded = true;
            mailBubble?.add(noticeCards.runtimeReady({ version: s.version }));
          }
        },
      });
      if (!demo) {
        runtime.init();
        // after an update it should feel like part of it; otherwise it waits for a quiet moment
        runtime.start(started === 'update' ? 5000 : 45000);
      }
      safeHandler('runtime-state', () => runtime.state);
      safeHandler('runtime-fetch', async () => {
        if (demo) throw Error('Önizleme modunda güncelleme yapılmaz.');
        return runtime.fetch({ manual: true });
      });
      safeHandler('runtime-restart', () => restartForRuntime());
      trayMenu();
      const modulesState = (manage = false) => ({
        modules: moduleRegistry.list().filter(m => manage || m.id !== 'download').map((m) => ({
          ...m,
          folders: moduleHost?.folders ? moduleHost.folders.granted(m.id) : [],
        })),
        dev: moduleRegistry.data.dev,
        open: moduleHost.openIds(),
      });
      safeHandler('modules-list', (manage) => modulesState(manage === true));
      safeHandler('modules-pick', async (kind) => {
        if (kind !== 'zip' && kind !== 'folder') throw Error('Geçersiz seçim.');
        if (kind === 'folder' && !moduleRegistry.data.dev) throw Error('Klasörden yüklemek için önce Geliştirici modunu aç.');
        const seq = beginDialog();
        let picked;
        try {
          picked = await dialog.showOpenDialog(win.native, {
            title: kind === 'zip' ? 'Modül paketi seç (.zip)' : 'Modül klasörünü seç',
            properties: kind === 'zip' ? ['openFile'] : ['openDirectory'],
            ...(kind === 'zip' ? { filters: [{ name: 'Charles modülü', extensions: ['zip'] }] } : {}),
          });
        } finally {
          endDialog(seq, true);
        }
        if (picked.canceled || !picked.filePaths[0]) return null;
        const file = picked.filePaths[0];
        const pkgMod = require('./modules/package.cjs');
        let pkg;
        if (kind === 'zip') {
          if (!/\.zip$/i.test(file)) throw Error('Yalnızca .zip modül paketleri yüklenebilir.');
          if (fs.statSync(file).size > pkgMod.LIMITS.totalBytes) throw Error('Paket çok büyük (en fazla 100 MB).');
          pkg = pkgMod.readZip(fs.readFileSync(file));
        } else pkg = pkgMod.readFolder(file);
        if (pkg.manifest.id === 'download') throw Error('İndirme Yöneticisi artık Araçlar içinde.');
        return moduleRegistry.prepare(pkg, { kind, path: file });
      });
      safeHandler('modules-install', (token) => {
        const r = moduleRegistry.install(String(token));
        moduleHost.reload(r.id);
        win.webContents.send('modules-changed');
        trayMenu();
        profileSync?.notifyChange();
        return r;
      });
      safeHandler('modules-cancel', (token) => moduleRegistry.cancel(String(token)));
      safeHandler('modules-open', (id) => id === 'download' ? downloads.call('open') : moduleHost.open(String(id)));
      safeHandler('modules-enable', (id, value) => {
        if (typeof value !== 'boolean') throw Error('Geçersiz değer.');
        if (!value) moduleHost.close(String(id));
        const v = moduleRegistry.setEnabled(String(id), value);
        trayMenu();
        profileSync?.notifyChange();
        return v;
      });
      safeHandler('modules-remove', (id, deleteData) => {
        moduleHost.close(String(id));
        if (deleteData === true) moduleHost.folders?.removeModule(String(id));
        moduleRegistry.remove(String(id), deleteData === true);
        trayMenu();
        profileSync?.notifyChange();
        return modulesState();
      });
      safeHandler('modules-folder-revoke', (moduleId, grantId) => {
        moduleHost.folders?.forget(String(moduleId), String(grantId));
        win.webContents.send('modules-changed');
        return modulesState();
      });
      // v0.8.8: the renderer saw a new Slime look → tell the open module windows
      safeHandler('modules-look', () => {
        moduleHost?.look(slimeLook());
        return true;
      });
      safeHandler('modules-dev', (value) => {
        if (typeof value !== 'boolean') throw Error('Geçersiz değer.');
        return moduleRegistry.setDev(value);
      });
      safeHandler('workspace-dash', (patch) => {
        const cur = v2.data.workspaceDash && typeof v2.data.workspaceDash === 'object' ? v2.data.workspaceDash : null;
        if (patch === undefined) return cur;
        const clean = require('./core/dash-layout.cjs').cleanDash(patch, cur);
        v2.data.workspaceDash = clean;
        v2.save();
        profileSync?.notifyChange();
        return clean;
      });
      safeHandler('workspace', (on) => {
        // v0.8.8: whatever happens, the page learns the real state and the windows are put right
        try {
          return setWorkspace(on);
        } finally {
          sendWorkspace();
          checkWindowsSoon();
        }
      });
      // v0.7.2: side panel — files the AI wrote, opened read-only or in another program
      const fileRoots = () => [path.join(app.getPath('userData'), 'chat-workspace'), agent.current?.cwd];
      safeHandler('artifact-preview', previews.issue);
      safeHandler('file-preview', (file) => require('./core/file-preview.cjs').preview(file, fileRoots()));
      safeHandler('file-open', async (file, how) => {
        const full = require('./core/file-preview.cjs').resolveInside(file, fileRoots());
        const dir = path.dirname(full);
        const ow = require('./system/open-with.cjs');
        const appFor = (url) => app.getApplicationNameForProtocol(url);
        if (how === 'folder') shell.showItemInFolder(full);
        else if (how === 'vscode') {
          // v0.7.4: say so when the program is missing instead of doing nothing
          if (!ow.hasProtocol(appFor, 'vscode://')) throw Error(ow.missing('vscode'));
          await shell.openExternal('vscode://file/' + encodeURI(full.replace(/\\/g, '/')));
        } else if (how === 'github') {
          if (!ow.hasProtocol(appFor, 'x-github-client://')) throw Error(ow.missing('github'));
          await shell.openExternal('x-github-client://openLocalRepo/' + encodeURIComponent(dir));
        } else if (how === 'notepadpp') ow.openNotepadPlusPlus(full);
        else if (how === 'terminal') {
          ow.openTerminal(dir);
        } else if (how === 'saveas') {
          dialogOpen = true;
          try {
            const r = await dialog.showSaveDialog(win.native, { defaultPath: path.basename(full) });
            if (r.canceled || !r.filePath) return false;
            fs.copyFileSync(full, r.filePath);
          } finally {
            dialogOpen = false;
          }
        } else if (how === 'default') {
          // v1.0.0: a program or script the AI wrote is never started by "open": its folder opens
          if (ow.runnable(full)) {
            shell.showItemInFolder(full);
            return 'folder';
          }
          const err = await shell.openPath(full);
          if (err) throw Error(err);
        } else throw Error('Geçersiz açma şekli.');
        return true;
      });
      // v0.7.2: a code block from an answer becomes a real file in Charles' chat folder, so it can
      // be opened in VS Code, GitHub Desktop, a terminal or the default app
      safeHandler('file-write-code', (name, text) => {
        if (typeof text !== 'string' || text.length > 5e6) throw Error('Metin çok uzun.');
        const safe = String(name || 'kod.txt').replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').slice(0, 80) || 'kod.txt';
        const dir = path.join(app.getPath('userData'), 'chat-workspace', 'kod');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, safe);
        fs.writeFileSync(file, text, 'utf8');
        return file;
      });
      // a code block from an answer, saved as a file
      safeHandler('file-save-text', async (name, text) => {
        if (typeof text !== 'string' || text.length > 5e6) throw Error('Metin çok uzun.');
        dialogOpen = true;
        try {
          const r = await dialog.showSaveDialog(win.native, {
            defaultPath: String(name || 'kod.txt').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120),
          });
          if (r.canceled || !r.filePath) return false;
          fs.writeFileSync(r.filePath, text, 'utf8');
          return true;
        } finally {
          dialogOpen = false;
        }
      });
      safeHandler('workspace-window', (action, value) => workspaceWindow(action, value));
      safeHandler('workspace-state', () => ({ on: !!workspace, maximized: !!(workspace && appWin && !appWin.isDestroyed() && appWin.isMaximized()) }));
      // Dashboard data (src/workspace/dashboard.ts). Short caches keep the mail, calendar and
      // Home Assistant servers from being asked on every redraw.
      const wsCache = {};
      const cached = async (key, ms, force, load) => {
        const c = wsCache[key];
        if (!force && c && Date.now() - c.at < ms) return c.value;
        const value = await load();
        wsCache[key] = { at: Date.now(), value };
        return value;
      };
      safeHandler('workspace-mail', () =>
        (mailBubble?.items || [])
          .filter((i) => i.kind !== 'charles')
          .slice(0, 8)
          .map((i) => ({
            id: i.id,
            kind: i.kind,
            title: String(i.title || '').slice(0, 200),
            from: String(i.from || '').slice(0, 200),
            date: i.date || null,
            at: i.at || null,
            reason: String(i.reason || '').slice(0, 300),
            preview: String(i.preview || '').slice(0, 300),
          })),
      );
      safeHandler('workspace-mail-open', (id, recent) => {
        let item = (mailBubble?.items || []).find((i) => i.id === id);
        // a mail from "Tümünü gör" (not in the important list)
        if (!item && recent && ['gmail', 'outlook', 'school'].includes(recent.kind) && typeof recent.mailId === 'string')
          item = {
            id,
            kind: recent.kind,
            mailId: recent.mailId.slice(0, 500),
            title: String(recent.title || '').slice(0, 300),
            from: String(recent.from || '').slice(0, 300),
            date: recent.date || null,
            preview: String(recent.preview || '').slice(0, 2000),
          };
        if (!item) throw Error('Bu e-posta artık listede değil.');
        // v1.0.4: onOpen gives a promise now (mailAlerts.open); a failure becomes a card, never an
        // unhandled rejection
        void Promise.resolve()
          .then(() => mailBubble.onOpen?.(item))
          .catch((e) => mailBubble.onOpenFailed?.(item, e));
        return true;
      });
      safeHandler('workspace-calendar', (force, range) => {
        const from = range?.from ? new Date(range.from) : new Date();
        const to = range?.to ? new Date(range.to) : new Date(Date.now() + 7 * 86400000);
        const key = 'calendar|' + from.toISOString().slice(0, 10) + '|' + to.toISOString().slice(0, 10);
        return cached(key, 300000, force === true, async () => {
          const google = !!(plugins?.data.tokens.google || plugins?.data.tokens.gcal);
          const microsoft = !!plugins?.data.tokens.microsoft;
          const rows = [];
          if (google)
            try {
              rows.push(...(await plugins.calendarRange(from, to)));
            } catch {}
          if (microsoft)
            try {
              rows.push(...(await plugins.list('outlook-calendar')).map((r) => ({ ...r, kind: 'outlook-calendar' })));
            } catch {}
          return {
            connected: google || microsoft,
            writable: !!plugins?.data.tokens.gcal,
            rows: rows.slice(0, 300),
          };
        });
      });
      const dropCalendarCache = () => {
        for (const k of Object.keys(wsCache)) if (k.startsWith('calendar')) delete wsCache[k];
      };
      safeHandler('workspace-calendar-update', async (id, ev) => {
        const r = await plugins.calendarUpdate(id, ev);
        dropCalendarCache();
        return r;
      });
      safeHandler('workspace-calendar-delete', async (id) => {
        const r = await plugins.calendarDelete(id);
        dropCalendarCache();
        return r;
      });
      safeHandler('workspace-calendar-add', async (ev) => {
        const r = await plugins.calendarAdd(ev);
        for (const k of Object.keys(wsCache)) if (k.startsWith('calendar')) delete wsCache[k];
        return r;
      });
      // "Tümünü gör": the newest mails of every connected account, important or not
      safeHandler('workspace-mail-recent', async () => {
        const rows = (await plugins.list('mail')).filter((r) => !r.mailError);
        return rows
          .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
          .slice(0, 6)
          .map((r) => {
            const source = r.mailKind || String(r.id).split('|')[0];
            const prefix = source + ' · ';
            return {
              id: r.id,
              kind: source,
              mailId: String(r.id).slice(source.length + 1),
              title: String(r.title || '').startsWith(prefix) ? String(r.title).slice(prefix.length) : String(r.title || ''),
              from: String(r.from || '').slice(0, 200),
              date: r.date || null,
              preview: String(r.text || '').slice(0, 300),
              unread: !!r.unread,
            };
          });
      });
      // v0.7.2: WhatsApp contacts (whatsapp.json in the app data)
      safeHandler('whatsapp-read', () => whatsappContacts().read());
      safeHandler('whatsapp-save', (v) => whatsappContacts().save(v));
      // v0.8.8: WhatsApp messages in Charles
      safeHandler('whatsapp-live-state', () => whatsappLive().state());
      safeHandler('whatsapp-panel', async (action, args = {}) => {
        if (demo && action !== 'list') throw Error('Önizleme modunda WhatsApp kullanılamaz.');
        const live = whatsappLive();
        if (action === 'saveMenu') return whatsAppSaveMenu(live, args, win.native);
        if (action === 'copyImage') return copyWhatsAppImage(live, args);
        if (action === 'saveMedia') return saveWhatsAppAttachment(live, args, win.native);
        if (action === 'chatAction' && ['block','clear','delete'].includes(args.op)) {
          const chat = await require('./plugins/whatsapp-panel.cjs').panelChat(live, args.chat);
          const verb = {block:'Engelle',clear:'Sohbeti temizle',delete:'Sohbeti sil'}[args.op];
          // the question takes the focus: without the hold the island folded and closed the panel
          const seq = beginDialog();
          let response = 0;
          try {
            ({ response } = await dialog.showMessageBox(win.native, {
              type:'warning', title:'WhatsApp', message:verb + '?', detail:chat.name || chat.jid,
              buttons:['Vazgeç',verb], defaultId:0, cancelId:0,
            }));
          } finally {
            endDialog(seq, true);
          }
          if (response !== 1 || live.link !== 'connected') throw Error('İşlem iptal edildi.');
        }
        return require('./plugins/whatsapp-panel.cjs').panelAction(live, action, args);
      });
      safeHandler('whatsapp-device', (kind) => {
        if (demo || whatsappLive().link !== 'connected' || !expanded || chatOpen || workspace || !shelfPanel)
          throw Error('Önce WhatsApp panelini aç.');
        if (!['audio', 'video'].includes(kind)) throw Error('Geçersiz aygıt.');
        if (kind === 'audio' && micBlocked()) throw Error('Mikrofon kapalı. Üstteki mikrofon simgesinden açabilirsin.');
        if (kind === 'audio') waMicArmedUntil = Date.now() + 5000;
        else cameraArmedUntil = Date.now() + 5000;
        waDeviceUsed = true;
        return true;
      });
      safeHandler('whatsapp-live-enable', (on) => {
        if (demo) throw Error('Önizleme modunda WhatsApp bağlanmaz.');
        return whatsappLive().enable(!!on);
      });
      safeHandler('whatsapp-live-restart', async () => {
        await whatsappLive().stop();
        return waLive.enable(true);
      });
      safeHandler('whatsapp-live-configure', (v) => whatsappLive().configure(v));
      safeHandler('whatsapp-live-logout', () => whatsappLive().logout());
      // Smart home card: which devices, in which order (companion.json)
      safeHandler('workspace-home-layout', (ids) => {
        if (ids !== undefined) {
          if (!Array.isArray(ids) || ids.length > 24 || !ids.every((x) => typeof x === 'string' && /^[a-z_]+\.[a-zA-Z0-9_]+$/.test(x)))
            throw Error('Geçersiz cihaz listesi.');
          v2.data.workspaceHome = [...new Set(ids)];
          v2.save();
          profileSync?.notifyChange();
        }
        return Array.isArray(v2.data.workspaceHome) ? v2.data.workspaceHome : null;
      });
      // v0.7.7: an error is never cached, and one request can take at most 15 s, so the
      // devices come back as soon as Home Assistant is reachable again (no restart needed)
      safeHandler('workspace-home', async (force) => {
        const value = await cached('home', 60000, force === true, async () => {
          if (!plugins?.data.configs.home?.token) return { connected: false, rows: [] };
          try {
            const rows = await Promise.race([
              plugins.list('home'),
              new Promise((_, reject) => setTimeout(() => reject(Error('Home Assistant yanıt vermiyor.')), 15000)),
            ]);
            return { connected: true, rows: rows.slice(0, 400) };
          } catch (e) {
            try {
              // a hung request must not hold up the next ones to the same server
              plugins.queues?.delete?.(new URL(plugins.data.configs.home.url).host);
            } catch {}
            return { connected: true, error: e.message, rows: [] };
          }
        });
        if (value.error) delete wsCache.home;
        return value;
      });
      safeHandler('workspace-home-action', async (entity, action) => {
        const r = await plugins.homeAction(entity, action);
        delete wsCache.home;
        return r;
      });
      safeHandler('steer', async (text, attachments, roomId) => {
        if (roomId && agent.active !== roomId) throw Error('Sohbet değişti. Ek talimat gönderilmedi.');
        if (voiceRoom) throw Error('Önce sesli asistanı kapat.');
        if (attachments === undefined || (Array.isArray(attachments) && !attachments.length)) return agent.steer(text);
        if (!Array.isArray(attachments) || !attachments.every((id) => typeof id === 'string')) throw Error('Geçersiz ek listesi.');
        // Outside content must wait for a turn with tools disabled.
        if (extras.untrusted(attachments)) throw Error('Bu içerik yanıt bitince gönderilecek.');
        const owner = agent.current;
        const turn = owner.agent.turnId;
        const inputs = await extras.inputs(attachments);
        const previews = await shownAttachments(attachments);
        if (owner !== agent.current || (turn && turn !== owner.agent.turnId)) throw Error('Bu içerik yanıt bitince gönderilecek.');
        const steered = await agent.steer(text, inputs, previews);
        return inputs.cut?.length ? { ...steered, cut: inputs.cut } : steered;
      });
      safeHandler('new-chat', (options) => {
        voiceAssistant?.stop('Sohbet sıfırlandı.');
        return agent.reset(options);
      });
      safeHandler('reply', (args) => agent.reply(args));
      screen.on('display-metrics-changed', position);
      screen.on('display-added', position);
      screen.on('display-removed', position);
      {
        const startupLog = (line) => {
          try {
            const issues = pageLoadIssues.splice(0).slice(-5);
            fs.appendFileSync(
              path.join(app.getPath('userData'), 'startup-errors.log'),
              new Date().toISOString() + ' ' + line + (issues.length ? ' | ' + issues.join(' ; ') : '') + '\n',
            );
          } catch {}
        };
        // a page process that could not start or died during the first load is written down too; on the
        // branded host Charles then starts again at once on the unchanged copy (fallbackToPlainHost)
        const gone = (_e, details) => {
          startupLog('page process ' + String(details?.reason || '?') + ' (exit ' + String(details?.exitCode ?? '?') + ') during the first load');
          if (details?.reason !== 'clean-exit') fallbackToPlainHost(startupLog);
        };
        win.webContents.on('render-process-gone', gone);
        // loadURL resolves also when index.html or renderer.js was answered with a 404 or 500 (a file
        // held at sign-in longer than static-file.cjs waits): such a load is a failed try as well
        // (the latest answer per file counts; a file a retry took from Chromium's cache keeps the 200 it
        // had, and index.html that was never asked for at all counts as failed)
        const loadPage = async () => {
          await win.loadURL('charles://app/index.html');
          const bad = ['/index.html', '/renderer.js'].filter(
            (f) => (firstPageFiles[f] !== undefined && firstPageFiles[f] !== 200) || (f === '/index.html' && firstPageFiles[f] === undefined),
          );
          if (bad.length) throw Error('page files not served: ' + bad.map((f) => f + ' ' + (firstPageFiles[f] ?? 'no request')).join(', '));
        };
        try {
          const tries = await loadFirstPage(loadPage, { log: startupLog });
          // a load that worked only after a retry, or with a file that failed on the way, is written down too
          if (tries > 1 || pageLoadIssues.length) startupLog('first page load succeeded on try ' + tries);
        } finally {
          firstPageLoaded = true;
          win.webContents.off('render-process-gone', gone);
        }
      }
      win.setOpacity(1); // v0.7.0: opacity setting removed
      position();
      if (process.argv.includes('--autostart')) win.showInactive();
      else win.show();
      if(!demo){
        if(process.platform==='win32' && explorer.needsRegistration(root,personal.data)){
          void setExplorerMenu(true).catch(e=>console.warn('Explorer registration:',e.message));
        }
        openFilesFromExplorer=async request=>{
          try{
            const item=await explorer.prepare(request,app.getPath('temp'));
            if(item.action==='ask'){
              setWorkspace(true);
              if(item.folder){
                agent.add();
                agent.current.cwd=item.folder;
                agent.current.mode='project';
                item.room=agent.snapshot();
              }
            } else {
              if(workspace)setWorkspace(false);
              expand(true,false,false);
            }
            win.webContents.send('explorer-files',item);
          }catch(e){win.webContents.send('explorer-files',{error:e.message});}
        };
        for(const request of queuedFiles.splice(0)) await openFilesFromExplorer(request);
      }
      // Native cursor poll: window-relative logical pixels, also
      // when another application has focus. Electron already returns DIP units.
      let lastCursor = null;
      // v0.9.18: only his body takes the pointer; the rest of his square window lets clicks through
      function petPointer(point) {
        const b = petWin.getBounds();
        const over = Math.hypot(point.x - (b.x + b.width / 2), point.y - (b.y + b.height * 0.53)) < b.width * 0.36;
        if (over === petHover) return;
        petHover = over;
        petWin.setIgnoreMouseEvents(!over, !over && !voiceRoom ? { forward: true } : undefined);
      }
      function watchCursor() {
        const interval = hidden ? 220 : detached || workspace ? 50 : 33;
        cursorTimer = setTimeout(watchCursor, petDrag ? 16 : interval);
        if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || rackDragging) return;
        const point = screen.getCursorScreenPoint();
        if (petDrag && !pluginGuide) {
          movePetDrag(point);
          return;
        }
        const bounds = win.getContentBounds();
        const outside = petOut && petWin && !petWin.isDestroyed() ? petWin.getBounds() : null;
        if (outside) petPointer(point);
        const cursor = outside ? { x: point.x - outside.x, y: point.y - outside.y } : { x: point.x - bounds.x, y: point.y - bounds.y };
        if (hidden || stripSent || stripReader) refreshStrip();
        const visible = visibleBounds || bounds;
        // v1.2.4: the push-to-talk pill too: its buttons were under the open panel (dictation.cjs hover)
        const onPill = Boolean(dictation?.hover(point));
        const onBubble = Boolean(mailBubble?.contains(point)) || onPill;
        // v0.8.13: a notification card is never under the island's pointer area
        const overIsland =
          point.x >= visible.x &&
          point.x < visible.x + visible.width &&
          point.y >= visible.y &&
          point.y < visible.y + visible.height &&
          !onBubble;
        // v0.8.14: the pointer on a notification: the card window is raised above the island
        // (and above any window that came up since), so the press reaches it
        mailBubble?.hover(point);
        // Transparent space belongs to the desktop, not to the larger native surface.
        // The workspace window is a normal window: it always takes the pointer.
        // The invisible top edge is a hover target only. Never make it a native click target.
        const invisible = hidden && stripSent;
        const inside = overIsland && !invisible;
        const hovering = inside || (overIsland && invisible && point.y === visible.y);
        const ignore = workspace ? false : !inside;
        if (ignore !== ignoringPointer) {
          ignoreIslandPointer(ignore);
          ignoringPointer = ignore;
        }
        if (!hovering || !hidden) stripSince = 0;
        if (!hovering) stripAsleep = false;
        if (workspace || onBubble || mailBubble?.active()) {
          lastInside = Date.now();
        } else if (hovering) {
          lastInside = Date.now();
          if (stripAsleep) {
            // the closing click's pointer is still here
          } else if (hidden && (notchMusic || notchTool)) {
            // music playing or paused: the strip wakes into the music notch
            expand(false);
            win.webContents.send('character-peek');
          } else if (hidden) {
            // v0.8.13: nothing playing: resting on the strip a moment opens the card shelf
            stripSince ||= Date.now();
            if (Date.now() - stripSince >= 120) {
              stripSince = 0;
              expand(true, false, false);
              win.webContents.send('character-peek');
            }
          }
        } else if (
          !hidden &&
          !expanded &&
          !detached &&
          musicState !== 'playing' &&
          extras.prefs.autoHide &&
          !notchTool &&
          !voiceHeld &&
          !dialogOpen &&
          Date.now() > dropHeldUntil &&
          Date.now() - lastInside > 1500
        ) {
          // v0.8.13: paused (or stopped) and the mouse is away: back into the strip
          restStrip();
        } else if (
          !hidden &&
          expanded &&
          !chatOpen &&
          extras.prefs.autoClose &&
          !panelPinned &&
          !shelfHeld &&
          !voiceHeld &&
          !dialogOpen &&
          !profileSync?.startupPrompt &&
          !profileSync?.restartPromptPending &&
          Date.now() > dropHeldUntil &&
          Date.now() - lastInside > Math.min(2500, extras.prefs.closeSeconds * 1000)
        ) {
          // v0.8.10: the card shelf folds back into the notch soon after the mouse leaves
          expand(false);
        } else if (
          !hidden &&
          expanded &&
          extras.prefs.autoClose &&
          !panelPinned &&
          !dialogOpen &&
          !profileSync?.startupPrompt &&
          !profileSync?.restartPromptPending &&
          Date.now() > dropHeldUntil &&
          !capture?.busy &&
          !voiceHeld &&
          !agent.requests.size &&
          Date.now() - lastInside > extras.prefs.closeSeconds * 1000
        ) {
          expand(false);
        } else if (
          !hidden &&
          !expanded &&
          !detached &&
          extras.prefs.autoHide &&
          Date.now() > dropHeldUntil &&
          !voiceHeld &&
          !agent.list().some((r) => r.busy || r.pending) &&
          Date.now() - lastInside > extras.prefs.hideSeconds * 1000
        ) {
          hidden = true;
          position(true);
          ignoreIslandPointer(true);
          ignoringPointer = true;
        }
        if (lastCursor && cursor.x === lastCursor.x && cursor.y === lastCursor.y) return;
        lastCursor = cursor;
        win.webContents.send('cursor-position', cursor);
      }
      watchCursor();
      for (const event of ['suspend', 'lock-screen'])
        powerMonitor.on(event, () => {
          computerTime.pause();
          dictation?.cancel();
          voiceAssistant?.stop('Bilgisayar kilitlendi veya uykuya geçti; mikrofon kapatıldı.');
          voice.stop();
          wakeVoice.stop();
          wakeAllowed = false;
          voiceHeld = false;
          micArmedUntil = 0;
          // a WhatsApp recording or camera does not go on behind the lock screen
          if (waDeviceUsed) closeWhatsAppPanel();
          win.webContents.send('ui-power-paused', true);
        });
      for (const event of ['resume', 'unlock-screen'])
        powerMonitor.on(event, () => {
          // v0.9.20: event hooks and the media connection are set up again, each exactly once
          require('./system/helper-hub.cjs').hub().refresh();
          computerTime.sample(Date.now(), powerMonitor.getSystemIdleState(300));
          win.webContents.send('ui-power-paused', false);
        });
      companion.start();
    })
    .catch((error) => {
      try {
        fs.appendFileSync(
          path.join(app.getPath('userData'), 'startup-errors.log'),
          new Date().toISOString() + ' ' + error.stack + '\n',
        );
      } catch {}
      dialog.showErrorBox('Charles başlatılamadı', error.message);
      app.quit();
    });
  app.on('before-quit', () => {
    quitting = true;
    profileSync?.stop();
    // v0.8.9: history is written asynchronously; write what is pending now
    try {
      agent?.flush?.();
    } catch {}
    try {
      subagents?.shutdown();
    } catch {}
    try {
      clearTimeout(mcpMetricsTimer);
      mcpMetricsTimer = null;
      mcpMetrics?.flush?.();
    } catch {}
    try {
      void mcpManager?.shutdown?.().catch(() => {});
    } catch {}
    try {
      moduleHost?.closeAll();
    } catch {}
    mailBubble?.destroy();
    void waLive?.stop().catch(() => {});
    clearInterval(classifierTimer);
    classifier?.stop();
    globalShortcut.unregisterAll();
    clearInterval(layoutTimer);
    companion?.stop();
    performanceHistory?.stop();
    capture?.stop();
    clearInterval(cursorTimer);
    clearInterval(taskbarTimer);
    clearInterval(weeklyTimer);
    clearInterval(computerTimer);
    computerTime?.pause();
    usageForeground?.stop();
    clearInterval(topGuard);
    topForeground?.stop();
    contentDrop?.destroy();
    clearInterval(pluginTimer);
    plugins?.stop();
    clearInterval(reminderTimer);
    // v1.0.0 (bughunt): Extras has no pause method any more (the service tracker went with its
    // timer); calling it threw here and every step below (voice, helpers, AI connections) was skipped
    voice?.stop();
    voiceAssistant?.stop();
    wakeVoice?.stop();
    desktop.stop();
    require('./system/helper-hub.cjs').hub().stop();
    agent?.stop();
  });
  app.on('window-all-closed', () => app.quit());
}
