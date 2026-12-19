'use strict';
// v1.1.8: Built-in Electron Visual UI Inspector (`inspect_ui`).
// Renders a local HTML file (inside open project folders) OR a loopback dev server
// (`http://127.0.0.1:<port>/...` or `http://localhost:<port>/...`) inside an isolated,
// sandboxed hidden Electron BrowserWindow (zero external internet access!) to give the AI
// real visual feedback: PNG screenshot path, DOM/accessibility outline, console errors,
// horizontal overflow, and broken image detection.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { resolveRoot } = require('./path-guard.cjs');

let previewPartition = null;

function isLoopbackUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '[::1]';
  } catch {
    return false;
  }
}

function getIsolatedSession(electron) {
  if (previewPartition) return previewPartition;
  const s = electron.session.fromPartition('charles-ui-preview');
  s.webRequest.onBeforeRequest((details, done) => {
    const u = String(details.url || '');
    const allowed =
      /^(file|data|blob|devtools):/i.test(u) ||
      /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/|$)/i.test(u);
    done({ cancel: !allowed });
  });
  s.setPermissionRequestHandler((_wc, _p, done) => done(false));
  previewPartition = s;
  return s;
}

const AUDIT_SCRIPT = `(() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const docEl = document.documentElement;
  const overflowX = Math.max(0, Math.round((docEl.scrollWidth || 0) - vw));
  const brokenImages = [...document.querySelectorAll('img')]
    .filter(img => !img.complete || img.naturalWidth === 0)
    .slice(0, 12)
    .map(img => img.getAttribute('src') || img.alt || '(img)');
  const unlabeled = [...document.querySelectorAll('button, a, input, select, textarea')]
    .filter(el => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const text = (el.textContent || '').trim();
      const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '';
      return !text && !label && el.tagName !== 'INPUT';
    })
    .slice(0, 10)
    .map(el => el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\\s+/).slice(0, 2).join('.') : ''));
  const headings = [...document.querySelectorAll('h1,h2,h3')]
    .slice(0, 15)
    .map(h => h.tagName + ': ' + (h.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80));
  const landmarks = {
    buttons: document.querySelectorAll('button').length,
    links: document.querySelectorAll('a').length,
    inputs: document.querySelectorAll('input,textarea,select').length,
    images: document.querySelectorAll('img,svg').length,
  };
  return {
    title: document.title || '',
    viewport: { width: vw, height: vh },
    scrollHeight: Math.round(docEl.scrollHeight || 0),
    overflowX,
    brokenImages,
    unlabeledControls: unlabeled,
    headings,
    landmarks,
  };
})()`;

const LOAD_MS = 20000;
const KEEP_SHOTS = 40;

/** A warning or error of the page. Electron gives one event object ('warning' / 'error'); older ones numbers. */
function consoleEntry(event, [level, message, line] = []) {
  const kind = typeof event?.level === 'string' ? event.level : Number(level) >= 3 ? 'error' : Number(level) === 2 ? 'warning' : '';
  if (kind !== 'error' && kind !== 'warning') return '';
  if (/Electron Security Warning/.test(String(event?.message ?? message ?? ''))) return ''; // about Electron, not the page
  return `${kind === 'error' ? 'error' : 'warn'} (line ${event?.lineNumber ?? line ?? '?'}): ${String(event?.message ?? message ?? '').slice(0, 220)}`;
}

function within(promise, ms, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => end(() => reject(Error('Arayüz incelemesi durduruldu.')));
    const timer = setTimeout(() => end(() => reject(Error(`Sayfa ${Math.round(ms / 1000)} saniyede yüklenmedi.`))), ms);
    function end(act) {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', stop);
      act();
    }
    promise.then((v) => end(() => resolve(v)), (e) => end(() => reject(e)));
    if (signal?.aborted) return stop();
    signal?.addEventListener?.('abort', stop, { once: true });
  });
}

/** Screenshots of earlier looks: the newest ones stay, the rest go. */
function pruneShots(dir, keep = KEEP_SHOTS) {
  try {
    const shots = fs.readdirSync(dir).filter((n) => /^preview-[a-z0-9]+-(desktop|mobile)\.png$/.test(n)).map((n) => ({ n, at: fs.statSync(path.join(dir, n)).mtimeMs }));
    for (const { n } of shots.sort((a, b) => b.at - a.at).slice(keep)) fs.rmSync(path.join(dir, n), { force: true });
  } catch {}
}

async function renderViewport({ electron, targetUrl, width, height, waitMs, outFile, signal }) {
  const { BrowserWindow } = electron;
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      session: getIsolatedSession(electron),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const errors = [];
  win.webContents.on('console-message', (e, ...old) => {
    const entry = consoleEntry(e, old);
    if (entry && errors.length < 20) errors.push(entry);
  });
  try {
    // a dev server that never finishes answering must not hold the whole turn
    await within(win.loadURL(targetUrl), LOAD_MS, signal);
    await within(new Promise((r) => setTimeout(r, waitMs)), LOAD_MS, signal);
    const audit = await within(win.webContents.executeJavaScript(AUDIT_SCRIPT, true), LOAD_MS, signal);
    let screenshot = '';
    if (outFile) {
      const img = await within(win.webContents.capturePage(), LOAD_MS, signal);
      fs.writeFileSync(outFile, img.toPNG());
      screenshot = outFile;
    }
    return { audit, errors, screenshot };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

function toolSpecs() {
  return [
    {
      name: 'inspect_ui',
      description:
        'Render a local project HTML file or localhost dev server URL in an isolated hidden Electron window (desktop/mobile) and return DOM/accessibility audit, console errors, horizontal overflow checks, and PNG screenshot paths.',
      inputSchema: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description: 'Local HTML file path inside the project OR a loopback URL (http://localhost:<port>/... or http://127.0.0.1:<port>/...).',
          },
          viewport: {
            type: 'string',
            enum: ['desktop', 'mobile', 'both'],
            description: 'Viewport preset: desktop (1280x800), mobile (390x844), or both.',
          },
          waitMs: {
            type: 'integer',
            description: 'Optional settle wait after load in ms (100-3000, default 450).',
          },
        },
        required: ['target'],
        additionalProperties: false,
      },
    },
  ];
}

async function execute(name, args, ctx) {
  if (ctx.signal?.aborted) return { ok: false, text: 'İşlem durduruldu.' };
  if (name !== 'inspect_ui') return { ok: false, text: 'Bilinmeyen araç.' };
  const raw = String(args.target || '').trim();
  if (!raw) return { ok: false, text: 'İncelenecek yerel HTML dosyası veya localhost adresi (`target`) gerekli.' };

  let targetUrl = '';
  if (/^https?:\/\//i.test(raw)) {
    if (!isLoopbackUrl(raw)) {
      return { ok: false, text: 'Güvenlik nedeniyle Görsel Arayüz Denetçisi yalnızca localhost / 127.0.0.1 adreslerini veya yerel proje dosyalarını açabilir.' };
    }
    targetUrl = raw;
  } else {
    const file = resolveRoot(raw, ctx, { write: false });
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return { ok: false, text: 'HTML dosyası bulunamadı: ' + file };
    }
    targetUrl = pathToFileURL(file).href;
  }

  if (!ctx.electron?.BrowserWindow) {
    return { ok: false, text: 'Görsel önizleme motoru yalnızca Charles masaüstü oturumunda çalışır.' };
  }

  const mode = ['desktop', 'mobile', 'both'].includes(args.viewport) ? args.viewport : 'desktop';
  const waitMs = Math.max(100, Math.min(3000, Number(args.waitMs) || 450));
  const shotsDir = path.join(ctx.dataDir || os.tmpdir(), 'ui-previews');
  fs.mkdirSync(shotsDir, { recursive: true });
  pruneShots(shotsDir);
  const stamp = Date.now().toString(36);
  const views =
    mode === 'both'
      ? [
          { label: 'desktop', width: 1280, height: 800 },
          { label: 'mobile', width: 390, height: 844 },
        ]
      : mode === 'mobile'
        ? [{ label: 'mobile', width: 390, height: 844 }]
        : [{ label: 'desktop', width: 1280, height: 800 }];

  const report = [];
  for (const v of views) {
    if (ctx.signal?.aborted) return { ok: false, text: 'İşlem durduruldu.' };
    const outFile = path.join(shotsDir, `preview-${stamp}-${v.label}.png`);
    const r = await renderViewport({
      electron: ctx.electron,
      targetUrl,
      width: v.width,
      height: v.height,
      waitMs,
      outFile,
      signal: ctx.signal,
    });
    report.push({ viewport: v.label, ...r });
  }
  return {
    ok: true,
    text: JSON.stringify({ target: raw, results: report }, null, 2).slice(0, 18000),
  };
}

module.exports = { toolSpecs, execute, isLoopbackUrl, AUDIT_SCRIPT, consoleEntry, within, pruneShots };
