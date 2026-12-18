'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DownloadEngine, candidateURL, validURL, fileName } = require('../modules/download/engine.cjs');
const { migrateTools, findTools } = require('../modules/download/bridge.cjs');

// Only canonical video/audio paths on HTTPS are eligible for a background metadata
// request. Never probe arbitrary paths, redirects, private hosts or file links on copy.
function autoSource(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  const host = u.hostname.replace(/^(?:www|m|music)\./,'');
  const p = u.pathname;
  if (host === 'youtube.com' || host === 'youtu.be') {
    const id = host === 'youtu.be' ? p.slice(1) : p === '/watch' ? u.searchParams.get('v')
      : /^\/(?:shorts|embed|live)\/([\w-]+)/.exec(p)?.[1];
    return id && /^[\w-]{1,64}$/.test(id) ? 'https://www.youtube.com/watch?v='+id : null;
  }
  const rules = {
    'vimeo.com': /^\/\d+\/?$/,
    'soundcloud.com': /^\/(?!discover\/|search\/|redirect\/)[\w-]+\/[\w-]+\/?$/,
    'tiktok.com': /^\/@[\w.-]+\/video\/\d+\/?$/,
    'instagram.com': /^\/(?:reel|p|tv)\/[\w-]+\/?$/,
    'twitch.tv': /^\/(?:videos\/\d+|[\w-]+\/clip\/[\w-]+)\/?$/,
    'dailymotion.com': /^\/video\/[\w-]+\/?$/,
    'facebook.com': /^\/(?:reel\/\d+|[\w.-]+\/videos\/\d+)\/?$/,
    'x.com': /^\/[\w-]+\/status\/\d+\/?$/,
    'twitter.com': /^\/[\w-]+\/status\/\d+\/?$/,
    'reddit.com': /^\/r\/[\w-]+\/comments\/[\w-]+(?:\/[\w-]*)?\/?$/,
    'bilibili.com': /^\/video\/[\w-]+\/?$/,
  };
  return Object.hasOwn(rules,host) && rules[host].test(p) ? u.origin+p : null;
}
function mediaLink(text) {
  const url = candidateURL(text);
  if (!url) return null;
  const u = new URL(url);
  if (/\.(mp4|m4v|mp3|m4a|webm|mov|mkv|wav|ogg|flac|aac|opus|m3u8)$/i.test(u.pathname)) return url;
  if (/\.(zip|7z|rar|pdf|exe|msi|iso)$/i.test(u.pathname)) return null;
  if (/(^|\.)youtube\.com$/.test(u.hostname) && !u.searchParams.has('v') && !/^\/(shorts|embed|live)\//.test(u.pathname)) return null;
  // Short links can redirect, so display a local card and only resolve them on demand.
  if (/^(?:vm|vt)\.tiktok\.com$/.test(u.hostname) && /^\/[\w-]+\/?$/.test(u.pathname)) return url;
  if (/^(?:www\.|m\.)?facebook\.com$/.test(u.hostname) && /^\/(?:share\/(?:v|r)\/|watch\/?)/.test(u.pathname)) return url;
  u.protocol = 'https:';
  return autoSource(u.href) ? url : null;
}
function offerCard(id, url, info) {
  const audio = info?.kind === 'audio' || /\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i.test(new URL(url).pathname);
  return {
    id, kind: 'charles', icon: 'download', ttl: 35000, downloadOffer: true,
    thumb: info?.thumb || '', title: info?.title || fileName(url),
    source: 'İndirme Yöneticisi', reason: info?.author || new URL(url).hostname,
    choices: [
      ...(!audio ? [{ id: 'mp4', label: 'MP4', primary: true }] : []),
      { id: 'mp3', label: 'MP3', primary: audio }, { id: 'clip', label: 'Kes' }, { id: 'open', label: 'Aç' },
    ],
  };
}
function createDownloads({ bubble, changed, open }) {
  const { app, clipboard, dialog, shell } = require('electron');
  const appRoot = path.resolve(__dirname, '..', '..');
  const config = require('../modules/download/config.json');
  try { migrateTools(appRoot); } catch (e) { console.warn('Charles Download tools:', e.message); }
  const bundledNode = path.join(appRoot, 'tools', 'cursor', 'node.exe');
  const toolOptions = { appRoot, userData: app.getPath('userData'), config };
  const toolsAt = (dir) => ({
    ytdlp: dir ? path.join(dir, 'yt-dlp.exe') : '',
    ffmpeg: dir ? path.join(dir, 'ffmpeg.exe') : '',
    node: config.nodePath || (fs.existsSync(bundledNode) ? bundledNode : ''),
    dir: dir || '',
  });
  const engine = new DownloadEngine({
    dataDir: path.join(app.getPath('userData'), 'downloads'),
    outputDir: path.join(app.getPath('downloads'), 'Charles'),
    tools: toolsAt(findTools(toolOptions)),
  });
  // tools that appear later (Setup run again, folder added) are picked up without a restart
  const refreshTools = () => {
    if (engine.ready()) return;
    const dir = findTools(toolOptions);
    if (dir) engine.tools = toolsAt(dir);
  };
  // Independent of the old module. Only the built-in manager's own preference applies.
  if (!engine.settings.watchChosen) engine.settings.watch = true;
  let pending, offerId, closed = false;
  const dismiss = () => {
    if (offerId) bubble.remove(offerId);
    offerId = null;
    engine.candidate = null;
  };
  const notice = (title, reason, tone) => bubble.add({
    id: randomUUID(), kind: 'charles', icon: 'download', ttl: 7500,
    title, reason: String(reason).slice(0,160), tone,
  });
  engine.on('change', () => {
    if (!pending && !closed) pending = setTimeout(() => { pending = null; changed(); }, 180);
  });
  engine.on('completed', job => notice('İndirme tamamlandı', job.title));
  engine.on('failed', job => notice('İndirilemedi', job.error || job.title, 'error'));
  async function call(action, args) {
    refreshTools();
    switch (action) {
      case 'state': return engine.snapshot();
      case 'inspect': return engine.inspect(args?.url);
      case 'enqueue': {
        const job = engine.enqueue(args);
        if (job.url === engine.candidate?.url) dismiss();
        return job;
      }
      case 'control': return engine.control(String(args?.id), String(args?.action));
      case 'settings':
        if (args?.watch === false) dismiss();
        return engine.setSettings({ watch: args?.watch });
      case 'clipboard': return validURL(String(await clipboard.readText()).trim());
      case 'folder': {
        fs.mkdirSync(engine.settings.outputDir, { recursive: true });
        const error = await shell.openPath(engine.settings.outputDir);
        if (error) throw Error(error);
        return true;
      }
      case 'chooseFolder': {
        const result = await dialog.showOpenDialog({ title: 'İndirme klasörünü seç', defaultPath: engine.settings.outputDir, properties: ['openDirectory','createDirectory'] });
        if (!result.canceled && result.filePaths[0]) engine.setSettings({ outputDir: result.filePaths[0] });
        return engine.snapshot();
      }
      case 'reveal': {
        const job = engine.jobs.find(j => j.id === args?.id);
        if (!job || job.status !== 'done' || !fs.existsSync(job.output)) throw Error('Kaydedilen dosya bulunamadı.');
        shell.showItemInFolder(job.output);
        return true;
      }
      case 'open': open({url: engine.candidate?.url || '', clip: false}); return true;
      case 'hide': dismiss(); return true;
      default: throw Error('Bilinmeyen indirme çağrısı.');
    }
  }
  bubble.onDownloadChoice = (item, choice) => {
    if (item.id !== offerId || !engine.candidate) return;
    const url = engine.candidate.url;
    if (['mp4','mp3'].includes(choice)) {
      void call('enqueue', { url, format: choice }).then(() => notice('Kuyruğa eklendi', item.title),
        err => notice('İndirme başlatılamadı', err.message, 'error'));
    } else open({url, clip: choice === 'clip'});
  };
  function offer(text) {
    if (!engine.settings.watch || closed) return;
    const url = mediaLink(text);
    if (!url) return;
    dismiss();
    const id = offerId = randomUUID();
    engine.setCandidate(url);
    bubble.add(offerCard(id,url,engine.metadata.get(url)));
    // Arbitrary direct links can be private or single use. Only contact known services
    // automatically. A manual inspection works for direct links and local servers too.
    const source = autoSource(url);
    if (!source) return;
    void engine.inspect(source).then(info => {
      if (closed || id !== offerId) return;
      if (source !== url) engine.metadata.set(url,{...info,url});
      bubble.upsert(offerCard(id,url,info), {update:true});
    }).catch(() => {});
  }
  return { call, offer, shutdown() { closed = true; clearTimeout(pending); void engine.shutdown(); } };
}
module.exports = { autoSource, createDownloads, offerCard, mediaLink };
