'use strict';
// Compatibility adapter for permissioned modules. The island owns the download engine.
const fs = require('node:fs');
const path = require('node:path');
const TOOL_FILES = ['yt-dlp.exe', 'ffmpeg.exe'];
const hasTools = (dir) => !!dir && TOOL_FILES.every((f) => { try { return fs.statSync(path.join(dir, f)).isFile(); } catch { return false; } });

/**
 * v0.8.5: where yt-dlp / FFmpeg are. Charles ships them in tools/download (Setup). An in-app
 * update delivers them in <app>/download-tools (older updaters replace whole top-level
 * folders, so tools/ itself cannot be sent); they are moved into tools/download on start.
 */
function toolCandidates({ appRoot, userData, config = {}, env = process.env }) {
  return [
    config.toolsDir,
    env.CHARLES_DOWNLOAD_TOOLS,
    path.join(appRoot, 'tools', 'download'),
    path.join(appRoot, 'download-tools'),
    userData && path.join(userData, 'download-tools'),
  ].filter((d) => typeof d === 'string' && d && path.isAbsolute(d));
}
function findTools(options) {
  return toolCandidates(options).find(hasTools) || null;
}
/** <app>/download-tools (from an update) → <app>/tools/download. Never overwrites. */
function migrateTools(appRoot) {
  const from = path.join(appRoot, 'download-tools'), to = path.join(appRoot, 'tools', 'download');
  try {
    if (!fs.statSync(from).isDirectory()) return false;
  } catch {
    return false;
  }
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const a = path.join(from, name), b = path.join(to, name);
    if (fs.existsSync(b)) {
      // the same file already in place: the copy from the update is not needed
      if (fs.statSync(a).size === fs.statSync(b).size) fs.rmSync(a, { force: true });
      else { fs.rmSync(b, { force: true }); fs.renameSync(a, b); }
    } else fs.renameSync(a, b);
  }
  try {
    fs.rmdirSync(from);
  } catch {
    // Windows may hold the empty folder a moment (indexer, antivirus): wait, then retry.
    for (let i = 0; i < 20 && fs.existsSync(from); i++) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      try {
        fs.rmdirSync(from);
      } catch {}
    }
  }
  return true;
}

function createDownloadBridge({ registry, downloads }) {
  const permitted = (id) => {
    const m = registry.get(id);
    return !!m && m.enabled !== false && (m.permissions || []).includes('download');
  };
  return {
    async call(id, method, args) {
      if (!permitted(id)) throw Error('Bu modülün indirme izni yok.');
      return downloads.call(method.slice('download.'.length), args);
    },
  };
}
module.exports = { createDownloadBridge, toolCandidates, findTools, migrateTools, hasTools };
