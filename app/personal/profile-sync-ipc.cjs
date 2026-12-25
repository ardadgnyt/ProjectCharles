'use strict';
// v1.3.0: IPC of Ayarlar → Hesap → Profil yedeği (src/settings/profile-sync-card.ts).
// safeHandler(channel, fn) calls fn with the arguments, without the event. Every input is
// checked here; the preview (demo) refuses every change; a password or stored secret is never
// sent back to the page (only a new recovery key, once, from profile-sync-recovery-key).
const { cleanLocal } = require('./profile-backup.cjs');

const DEMO = 'Önizleme modunda profil yedeği kullanılamaz.';
const MODES = ['replace', 'merge'];
const RESOLUTIONS = ['upload', 'download', 'merge'];
const INCLUDE = ['chats', 'projects', 'dashboard', 'settings', 'teams', 'modules', 'keys'];
const FILTERS = [{ name: 'Charles profil yedeği', extensions: ['chbk'] }];

function options(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw Error('Geçersiz istek.');
  return value;
}
function password(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 1024) throw Error('Geçersiz parola.');
  return value;
}
function mode(value) {
  const m = value === undefined ? 'replace' : value;
  if (!MODES.includes(m)) throw Error('Geçersiz geri yükleme türü.');
  return m;
}
function local(value) {
  if (value === undefined) return undefined;
  return cleanLocal(value) || {};
}
// last line of defence: no secret-carrying field goes back to the page (hasPassword etc. stay)
const SECRET_FIELDS = new Set(['password', 'confirm', 'passwordEnc', 'recoveryEnc', 'recoveryKey', 'secret', 'token', 'tokens']);
function scrub(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_FIELDS.has(k)) continue;
    out[k] = scrub(v, depth + 1);
  }
  return out;
}

function registerProfileSyncIpc({ safeHandler, sync, dialog, getWindow = () => null, demo = false, restart = null }) {
  const guard = () => {
    if (demo) throw Error(DEMO);
    if (!sync) throw Error('Profil yedeği kullanılamıyor.');
  };
  const win = () => {
    try {
      const w = getWindow();
      return w && !w.isDestroyed?.() ? w : undefined;
    } catch {
      return undefined;
    }
  };
  const afterStage = async (result, opts) => {
    if (opts.restart === true && result?.staged && restart) {
      try {
        await restart();
        sync.dismissStartupPrompt?.();
        return scrub({ ...result, restarting: true });
      } catch (e) {
        sync.holdPromptForRestart?.();
        return scrub({ ...result, restarting: false, restartError: String(e?.message || e || 'Yeniden başlatılamadı.') });
      }
    }
    return scrub(result);
  };

  safeHandler('profile-sync-status', () => {
    if (demo || !sync) return { demo: !!demo, available: false };
    return scrub(sync.status());
  });
  safeHandler('profile-sync-configure', (value) => {
    guard();
    const v = options(value);
    const clean = {};
    for (const key of ['driveEnabled', 'auto', 'clearLocalRestore'])
      if (v[key] !== undefined) {
        if (typeof v[key] !== 'boolean') throw Error('Geçersiz ayar.');
        clean[key] = v[key];
      }
    if (v.include !== undefined) {
      const inc = options(v.include);
      clean.include = {};
      for (const key of Object.keys(inc)) {
        if (!INCLUDE.includes(key) || typeof inc[key] !== 'boolean') throw Error('Geçersiz yedek seçimi.');
        clean.include[key] = inc[key];
      }
    }
    if (v.local !== undefined) clean.local = local(v.local);
    return scrub(sync.configure(clean));
  });
  safeHandler('profile-sync-password', (value) => {
    guard();
    const v = options(value);
    if (v.forget === true) return scrub(sync.forgetPassword());
    if (typeof v.password !== 'string' || v.password.length > 1024) throw Error('Geçersiz parola.');
    if (v.confirm !== undefined && v.confirm !== v.password) throw Error('Parolalar eşleşmiyor.');
    return scrub(sync.setPassword(v.password));
  });
  safeHandler('profile-sync-recovery-key', () => {
    guard();
    return { recoveryKey: sync.createRecoveryKey() };
  });
  safeHandler('profile-sync-connect', async () => {
    guard();
    return scrub(await sync.connectDrive());
  });
  safeHandler('profile-sync-backup', async (value) => {
    guard();
    const v = options(value);
    if (v.resolution !== undefined && !RESOLUTIONS.includes(v.resolution)) throw Error('Geçersiz çakışma seçimi.');
    if (v.expectedRevision !== undefined && (typeof v.expectedRevision !== 'string' || v.expectedRevision.length > 128))
      throw Error('Geçersiz yedek sürümü.');
    const result = await sync.backupNow({
      resolution: v.resolution,
      local: local(v.local),
      password: password(v.password),
      expectedRevision: v.expectedRevision,
    });
    return afterStage(result, v);
  });
  safeHandler('profile-sync-check', async () => {
    guard();
    return scrub(await sync.checkRemote());
  });
  safeHandler('profile-sync-restore', async (value) => {
    guard();
    const v = options(value);
    // "Şimdi yeniden başlat" for a restore that is already staged
    if (v.restartOnly === true) {
      if (!sync.status().pendingRestore) throw Error('Bekleyen bir geri yükleme yok.');
      if (!restart) throw Error('Charles’ı kapatıp yeniden aç; geri yükleme açılışta uygulanır.');
      await restart();
      sync.dismissStartupPrompt?.();
      return { restarting: true };
    }
    const result = await sync.restoreFromDrive({ mode: mode(v.mode), password: password(v.password) });
    return afterStage(result, v);
  });
  safeHandler('profile-sync-export', async (value) => {
    guard();
    const v = options(value);
    const pw = password(v.password);
    const day = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(win(), {
      title: 'Şifreli profil yedeğini kaydet',
      defaultPath: `Charles-profil-${day}.chbk`,
      filters: FILTERS,
    });
    if (r.canceled || !r.filePath) return { canceled: true };
    return scrub(await sync.exportLocal(r.filePath, pw, { local: local(v.local) }));
  });
  safeHandler('profile-sync-import', async (value) => {
    guard();
    const v = options(value);
    const m = mode(v.mode);
    const pw = password(v.password);
    const r = await dialog.showOpenDialog(win(), {
      title: 'Şifreli profil yedeğini içe aktar',
      properties: ['openFile'],
      filters: FILTERS,
    });
    if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
    const result = await sync.importLocal(r.filePaths[0], pw, { mode: m });
    return afterStage(result, v);
  });
  safeHandler('profile-sync-missing-paths', () => {
    if (demo || !sync) return [];
    return sync.missingPaths();
  });
  safeHandler('profile-sync-dismiss-prompt', () => {
    guard();
    return scrub(sync.dismissStartupPrompt());
  });
}

module.exports = { registerProfileSyncIpc };
