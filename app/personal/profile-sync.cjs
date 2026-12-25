'use strict';
// v1.3.0: profile backup and Google Drive sync (Ayarlar → Hesap → Profil yedeği). Keeps its own
// settings in profile-sync.json (never part of a backup). The sync password and the recovery
// key are stored only encrypted with Windows (safeStorage); without it they are not saved.
// One operation at a time. A remote backup from another device (or newer than this device's
// last one) that this device has not seen is a conflict: nothing is uploaded until the user
// picks "upload", "download" or "merge".
// v1.3.1: the revision of every upload is saved before it starts, so an upload whose answer got
// lost is recognized later and is no conflict. Automatic backups wait for a quiet moment, but never
// longer than AUTO_MAX_WAIT, and are tried again (AUTO_RETRY) after a network or server error only.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { readStore, writeStore } = require('../core/store.cjs');
const backup = require('./profile-backup.cjs');

const FILE = 'profile-sync.json';
const AUTO_MIN_INTERVAL = 30 * 60 * 1000;
const AUTO_DEBOUNCE = 2 * 60 * 1000;
const AUTO_MAX_WAIT = 10 * 60 * 1000;
const AUTO_RETRY = [2, 5, 15, 30, 60, 120, 240].map((minutes) => minutes * 60 * 1000);
const STARTUP_RETRY = [15, 30, 60, 120, 300, 900, 1800, 3600].map((seconds) => seconds * 1000);
const AUTO_BUSY_WAIT = 60 * 1000;
// chats and settings reach the disk a moment after the change: a backup started within this time
// may not hold the change yet
const WRITE_DELAY = 5000;
const MAX_UPLOADS = 8;
const MAX_IMPORT = 800 * 1024 * 1024;
const RESOLUTIONS = ['upload', 'download', 'merge'];
// errors that a new password or a new Drive permission solves
const PASSWORD_ERRORS = ['no_password', 'weak_password'];
const DRIVE_ERRORS = ['auth', 'needs_consent', 'not_connected', 'unavailable', 'forbidden'];

function fail(message, code) {
  const e = Error(message);
  e.code = code;
  return e;
}
function cleanDeviceName(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t\x00-\x1f]/g, ' ').trim().slice(0, 64);
}
function resolveDeviceName(deviceId, explicitName = null) {
  const fromOpt = cleanDeviceName(explicitName);
  if (fromOpt) return fromOpt;
  let host = '';
  try {
    host = cleanDeviceName(os.hostname());
  } catch {}
  if (!host) host = cleanDeviceName(process.env.COMPUTERNAME);
  return host || 'Bilgisayar-' + String(deviceId || '').slice(0, 4);
}
/** Goes away on its own (network, timeout, busy server); everything else needs the user. */
function isTransient(e) {
  const code = String(e?.code || '');
  if (['timeout', 'network', 'rate', 'server', 'bad_response'].includes(code)) return true;
  const status = Number(e?.status) || 0;
  if (status) return status >= 500 || [404, 408, 410, 425, 429].includes(status);
  return /^(?:E(?:CONN|HOST|NET|PIPE|TIMEDOUT|NOTFOUND|AI_)|UND_ERR)/.test(code);
}

class ProfileSync {
  /**
   * drive: DriveBackup (or null); collectOptions: extra options for backup.collect.
   * kdf / timers: for the unit tests only (small scrypt N, fake timers); main.cjs never sets them.
   */
  constructor({
    userData,
    safeStorage,
    drive = null,
    appVersion = '',
    deviceName = null,
    now = () => Date.now(),
    onStatus = () => {},
    onStartupPrompt = () => {},
    collectOptions = {},
    kdf = null,
    timers = null,
  } = {}) {
    if (typeof userData !== 'string' || !userData) throw Error('Profil klasörü bilinmiyor.');
    this.userData = userData;
    this.safeStorage = safeStorage || null;
    this.drive = drive;
    this.appVersion = String(appVersion || '');
    this.now = now;
    this.onStatus = onStatus;
    this.onStartupPrompt = onStartupPrompt;
    this.collectOptions = collectOptions || {};
    this.kdf = kdf;
    this.timers = timers || { setTimeout, clearTimeout };
    this.file = path.join(userData, FILE);
    this.busy = null;
    this.progress = null;
    this.timer = null;
    this.dueAt = 0; // when the timer fires
    this.startupTimer = null;
    this.startupPrompt = null;
    this.restartPromptPending = false;
    this.startupPending = false;
    this.dirtySince = null; // the first change that no backup holds yet
    this.lastChange = null;
    this.retries = 0; // failed automatic tries in a row
    let saved = null;
    try {
      saved = readStore(this.file, (v) => v && typeof v === 'object' && !Array.isArray(v)).value;
    } catch {}
    const deviceId = typeof saved?.deviceId === 'string' && /^[0-9a-f-]{36}$/.test(saved.deviceId) ? saved.deviceId : crypto.randomUUID();
    const resolvedDeviceName = resolveDeviceName(deviceId, deviceName);
    this.state = {
      version: 1,
      driveEnabled: saved?.driveEnabled === true,
      auto: saved?.auto === true,
      include: backup.normalizeInclude(saved?.include || {}),
      deviceId,
      deviceName: resolvedDeviceName,
      lastBackup: plain(saved?.lastBackup),
      lastRemote: plain(saved?.lastRemote),
      preRestoreRemote: plain(saved?.preRestoreRemote),
      conflict: plain(saved?.conflict),
      lastError: plain(saved?.lastError),
      lastAuto: Number(saved?.lastAuto) || 0,
      lastLocalChange: Number(saved?.lastLocalChange) || 0,
      needsUploadAfterMerge: saved?.needsUploadAfterMerge === true,
      // the last uploads of this device, noted before they start; pending: no answer from Drive yet
      uploads: (Array.isArray(saved?.uploads) ? saved.uploads : [])
        .filter((u) => plain(u) && typeof u.rev === 'string' && u.rev)
        .map((u) => ({ rev: u.rev.slice(0, 64), createdAt: Number(u.createdAt) || 0, size: Number(u.size) || 0, pending: u.pending === true }))
        .slice(-MAX_UPLOADS),
      passwordEnc: typeof saved?.passwordEnc === 'string' ? saved.passwordEnc : null,
      recoveryEnc: typeof saved?.recoveryEnc === 'string' ? saved.recoveryEnc : null,
      local: backup.cleanLocal(saved?.local) || {},
    };
    if (!saved || saved.deviceName !== resolvedDeviceName) this.save();
  }
  save() {
    writeStore(this.file, this.state);
  }
  emit() {
    try {
      this.onStatus(this.status());
    } catch {}
  }
  encryptionAvailable() {
    try {
      return !!this.safeStorage?.isEncryptionAvailable?.();
    } catch {
      return false;
    }
  }
  secret(field) {
    const value = this.state[field];
    if (!value || !this.encryptionAvailable()) return null;
    try {
      return String(this.safeStorage.decryptString(Buffer.from(value, 'base64')));
    } catch {
      return null;
    }
  }
  storeSecret(field, value) {
    if (!this.encryptionAvailable()) throw fail('Windows şifrelemesi kullanılamıyor; parola bu bilgisayarda kaydedilmedi.', 'no_encryption');
    this.state[field] = Buffer.from(this.safeStorage.encryptString(value)).toString('base64');
    this.save();
  }
  password() {
    return this.secret('passwordEnc');
  }

  /** What the page may see: never the password or the recovery key. */
  status() {
    const s = this.state;
    let localRestore = null;
    try {
      const file = path.join(this.userData, backup.LOCAL_RESTORE_FILE);
      if (fs.existsSync(file)) localRestore = backup.cleanLocal(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {}
    return {
      driveEnabled: s.driveEnabled,
      auto: s.auto,
      include: { ...s.include },
      deviceName: s.deviceName,
      hasPassword: !!s.passwordEnc,
      hasRecoveryKey: !!s.recoveryEnc,
      encryptionAvailable: this.encryptionAvailable(),
      drive: this.drive ? this.drive.state() : { available: false, connected: false, needsConsent: false },
      lastBackup: s.lastBackup ? { at: s.lastBackup.at, size: s.lastBackup.size } : null,
      lastRemote: s.lastRemote ? { createdAt: s.lastRemote.createdAt, deviceName: s.lastRemote.deviceName } : null,
      conflict: s.conflict ? { remote: { ...s.conflict.remote }, local: { ...s.conflict.local } } : null,
      startupPrompt: this.startupPrompt
        ? { revision: this.startupPrompt.revision, remote: { ...this.startupPrompt.remote }, local: { ...this.startupPrompt.local } }
        : null,
      // auto: an automatic backup failed (only those errors carry a code; a failed restore has none)
      lastError: s.lastError ? { at: s.lastError.at, message: s.lastError.message, auto: !!s.lastError.code } : null,
      busy: this.busy,
      progress: this.progress ? { ...this.progress } : null,
      pendingRestore: backup.hasPendingRestore(this.userData),
      localRestore: localRestore && Object.keys(localRestore).length ? localRestore : null,
    };
  }

  setPassword(password) {
    backup.checkPassword(password);
    this.storeSecret('passwordEnc', password);
    this.resumeAuto(PASSWORD_ERRORS);
    this.emit();
    return this.status();
  }
  forgetPassword() {
    this.state.passwordEnc = null;
    this.state.auto = false;
    this.pauseAuto();
    this.save();
    this.emit();
    return this.status();
  }
  /** A new recovery key; shown once. Later backups can also be opened with it. */
  createRecoveryKey() {
    const key = backup.generateRecoveryKey();
    this.storeSecret('recoveryEnc', key);
    this.notifyChange();
    this.emit();
    return key;
  }
  configure(value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Geçersiz ayar.');
    const s = this.state;
    // both are checked before anything changes: a refused request leaves every setting as it was
    if (value.driveEnabled === true && !this.drive) throw fail('Google Drive bağlantısı kullanılamıyor.', 'unavailable');
    if (value.auto === true && !s.passwordEnc) throw fail('Otomatik senkronizasyon için önce yedek parolasını belirle.', 'no_password');
    const wasOn = s.auto && s.driveEnabled;
    if (typeof value.driveEnabled === 'boolean') {
      s.driveEnabled = value.driveEnabled;
      if (!s.driveEnabled) s.conflict = null;
    }
    if (typeof value.auto === 'boolean') s.auto = value.auto;
    if (value.include && typeof value.include === 'object') s.include = backup.normalizeInclude({ ...s.include, ...value.include });
    if (value.local !== undefined) s.local = backup.cleanLocal(value.local) || {};
    if (value.clearLocalRestore === true) {
      try {
        fs.rmSync(path.join(this.userData, backup.LOCAL_RESTORE_FILE), { force: true });
      } catch {}
    }
    const isOn = s.auto && s.driveEnabled;
    if (!isOn) this.pauseAuto();
    this.save();
    if (isOn && !wasOn) this.resumeAuto();
    else if (isOn) this.notifyChange();
    this.emit();
    return this.status();
  }
  async connectDrive() {
    if (!this.drive) throw fail('Google Drive bağlantısı kullanılamıyor.', 'unavailable');
    await this.drive.connect();
    this.state.driveEnabled = true;
    this.save();
    this.resumeAuto(DRIVE_ERRORS);
    this.emit();
    return this.status();
  }

  setProgress(op, stage, percent, label) {
    const raw = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    const p = this.progress && this.progress.op === op ? Math.max(this.progress.percent, raw) : raw;
    if (this.progress && this.progress.op === op && this.progress.stage === stage && this.progress.percent === p && this.progress.label === label) return;
    this.progress = { op, stage, percent: p, label };
    this.emit();
  }
  rangeProgress(op, stage, label, from, to) {
    this.setProgress(op, stage, from, label);
    return (frac) => {
      const f = Math.max(0, Math.min(1, Number(frac) || 0));
      this.setProgress(op, stage, from + f * (to - from), label);
    };
  }
  async run(kind, fn) {
    if (this.busy) throw fail('Başka bir yedek işlemi sürüyor; bitmesini bekle.', 'busy');
    this.busy = kind;
    this.progress = null;
    this.emit();
    try {
      return await fn();
    } finally {
      this.busy = null;
      this.progress = null;
      this.emit();
    }
  }
  needPassword(password) {
    const pw = typeof password === 'string' && password ? password : this.password();
    if (!pw) throw fail('Önce yedek parolasını belirle.', 'no_password');
    return pw;
  }
  async build(password, local, { op = 'backup', collectRange = [5, 35], encryptRange = [35, 60], minCreatedAt = 0 } = {}) {
    const createdAt = Math.max(this.now(), Number(minCreatedAt) || 0);
    const onCollect = this.rangeProgress(op, 'collect', 'Veriler toplanıyor…', collectRange[0], collectRange[1]);
    const payload = await backup.collectAsync({
      ...this.collectOptions,
      userData: this.userData,
      include: this.state.include,
      safeStorage: this.safeStorage,
      local: local !== undefined ? local : this.state.local,
      appVersion: this.appVersion,
      deviceId: this.state.deviceId,
      deviceName: this.state.deviceName,
      now: createdAt,
      onProgress: onCollect,
    });
    const onEncrypt = this.rangeProgress(op, 'encrypt', 'Yedek şifreleniyor…', encryptRange[0], encryptRange[1]);
    const packed = backup.pack(payload);
    const data = await backup.encrypt(packed, password, {
      recoveryKey: this.secret('recoveryEnc') || undefined,
      createdAt,
      deviceId: this.state.deviceId,
      deviceName: this.state.deviceName,
      appVersion: this.appVersion,
      onProgress: onEncrypt,
      ...(this.kdf ? { testKdf: this.kdf } : {}),
    });
    return { data, createdAt };
  }
  async open(data, password, onProgress = null) {
    try {
      const { payload, info } = await backup.decrypt(data, password, {
        ...(this.kdf ? { allowTestKdf: true } : {}),
        ...(onProgress ? { onProgress: (f) => onProgress(f * 0.9) } : {}),
      });
      const unpacked = backup.unpack(payload);
      onProgress?.(1);
      return { payload: unpacked, info };
    } catch (e) {
      if (e?.code === 'wrong_password')
        throw fail('Parola yanlış. Yedek başka bir bilgisayarda farklı bir parolayla oluşturulduysa o parolayı ya da kurtarma anahtarını gir.', 'wrong_password');
      throw e;
    }
  }
  isKnownOwnUpload(remote) {
    if (!remote?.revision) return null;
    const s = this.state;
    return (
      s.uploads.find(
        (u) => u.rev === remote.revision && (!remote.deviceId || remote.deviceId === s.deviceId),
      ) || null
    );
  }
  recordUploadStart(rev, createdAt, size) {
    const s = this.state;
    s.uploads = [...s.uploads.filter((u) => u.rev !== rev), { rev, createdAt, size, pending: true }].slice(-MAX_UPLOADS);
    this.save();
  }
  localChatUpdatedAt() {
    const file = path.join(this.userData, 'charles-history.sqlite');
    if (!fs.existsSync(file)) return 0;
    let db = null;
    try {
      const { DatabaseSync } = require('node:sqlite');
      db = new DatabaseSync(file, { readOnly: true });
      let max = 0;
      for (const row of db.prepare('SELECT meta FROM rooms').all()) {
        try {
          const at = Number(JSON.parse(row.meta)?.updatedAt) || 0;
          if (at > max) max = at;
        } catch {}
      }
      return max;
    } catch {
      return 0;
    } finally {
      try {
        db?.close();
      } catch {}
    }
  }
  localUpdatedAt() {
    return Math.max(Number(this.state.lastLocalChange) || 0, this.localChatUpdatedAt());
  }
  syncedWatermark() {
    return Math.max(
      Number(this.state.lastBackup?.at) || 0,
      Number(this.state.lastRemote?.syncedAt) || 0,
      Number(this.state.lastRemote?.createdAt) || 0,
    );
  }
  holdPromptForRestart() {
    this.restartPromptPending = true;
  }
  dismissStartupPrompt() {
    this.startupPrompt = null;
    this.restartPromptPending = false;
    this.emit();
    return this.status();
  }
  recordUploadDone(rev, createdAt, size, file) {
    const s = this.state;
    const list = s.uploads.filter((u) => u.rev !== rev);
    list.push({ rev, createdAt, size, pending: false });
    s.uploads = list.slice(-MAX_UPLOADS);
    s.lastBackup = { at: createdAt, size };
    s.needsUploadAfterMerge = false;
    s.preRestoreRemote = null;
    this.seen({ ...file, revision: file?.revision || rev, createdAt, deviceName: s.deviceName, deviceId: s.deviceId }, createdAt);
    s.lastError = null;
    this.save();
  }
  reconcileOwnUpload(remote) {
    const own = this.isKnownOwnUpload(remote);
    if (!own) return false;
    const s = this.state;
    let changed = false;
    if (own.pending) {
      own.pending = false;
      changed = true;
    }
    const at = Number(remote.createdAt) || own.createdAt || 0;
    const size = Number(remote.size) || own.size || 0;
    if (at && at >= (Number(s.lastBackup?.at) || 0)) {
      if (s.lastBackup?.at !== at || s.lastBackup?.size !== size) {
        s.lastBackup = { at, size };
        changed = true;
      }
    }
    if (s.lastRemote?.revision !== remote.revision || s.conflict) {
      this.seen(remote, at || 0);
      changed = true;
    }
    if (changed) this.save();
    return true;
  }
  isConflict(remote) {
    if (!remote) return false;
    const s = this.state;
    if (remote.revision === s.lastRemote?.revision) return false;
    if (this.isKnownOwnUpload(remote)) return false;
    return remote.deviceId !== s.deviceId || remote.createdAt > (Number(s.lastBackup?.at) || 0);
  }
  setConflict(remote) {
    this.state.conflict = {
      revision: remote.revision,
      remote: {
        deviceName: remote.deviceName || 'Bilinmeyen cihaz',
        createdAt: remote.createdAt,
        size: Number(remote.size) || 0,
        appVersion: String(remote.appVersion || ''),
      },
      local: {
        deviceName: this.state.deviceName,
        lastBackupAt: Number(this.state.lastBackup?.at) || null,
        localUpdatedAt: this.localUpdatedAt() || null,
      },
    };
    this.save();
    return { conflict: { remote: { ...this.state.conflict.remote }, local: { ...this.state.conflict.local } } };
  }
  seen(remote, syncedAt = this.now()) {
    this.state.lastRemote = {
      revision: remote.revision,
      createdAt: remote.createdAt,
      deviceName: remote.deviceName,
      deviceId: remote.deviceId,
      syncedAt: Number(syncedAt) || 0,
    };
    this.state.conflict = null;
    this.startupPrompt = null;
  }
  onRestoreFailed(message) {
    if (this.state.preRestoreRemote !== undefined) {
      this.state.lastRemote = plain(this.state.preRestoreRemote);
      this.state.preRestoreRemote = null;
    }
    this.state.needsUploadAfterMerge = false;
    this.state.lastError = { at: this.now(), message: String(message || 'Geri yükleme tamamlanamadı.').slice(0, 300) };
    this.save();
  }
  async stageRemote(remote, password, mode, op = 'restore') {
    const onDownload = this.rangeProgress(op, 'download', 'Drive’dan indiriliyor…', 5, 55);
    const data = await this.drive.download(remote.id, { onProgress: onDownload, expectedSize: remote.size });
    const onDecrypt = this.rangeProgress(op, 'decrypt', 'Yedek açılıyor…', 55, 80);
    const { payload } = await this.open(data, password, onDecrypt);
    this.setProgress(op, 'stage', 85, 'Geri yükleme hazırlanıyor…');
    const result = backup.stageRestore(payload, { userData: this.userData, mode, safeStorage: this.safeStorage, now: this.now() });
    this.state.preRestoreRemote = plain(this.state.lastRemote) ? { ...this.state.lastRemote } : null;
    this.seen(remote, this.now());
    if (mode === 'replace') {
      this.state.lastLocalChange = 0;
      this.state.needsUploadAfterMerge = false;
    } else if (mode === 'merge') {
      this.state.needsUploadAfterMerge = true;
    }
    this.state.lastError = null;
    this.save();
    this.setProgress(op, 'stage', 100, 'Tamamlanıyor…');
    return { ...result, restartRequired: true };
  }

  /** resolution: undefined | 'upload' | 'download' | 'merge'. */
  async backupNow({ resolution, local, password, expectedRevision } = {}) {
    if (resolution !== undefined && !RESOLUTIONS.includes(resolution)) throw Error('Geçersiz çakışma seçimi.');
    return this.run('backup', async () => {
      if (!this.state.driveEnabled || !this.drive) throw fail('Drive yedeği kapalı. Önce “Drive yedeği”ni aç.', 'drive_off');
      // the downloaded version is not in place yet: uploading now would put the old state over it
      if (backup.hasPendingRestore(this.userData)) throw fail('Bekleyen bir geri yükleme var. Önce Charles’ı yeniden başlat.', 'pending_restore');
      const pw = this.needPassword(password);
      backup.checkPassword(pw);
      this.drive.ensure();
      if (local !== undefined) this.state.local = backup.cleanLocal(local) || {};
      this.setProgress('backup', 'check', 2, 'Drive kontrol ediliyor…');
      const remote = await this.drive.latest();
      this.reconcileOwnUpload(remote);
      const expectedRev = typeof expectedRevision === 'string' && expectedRevision ? expectedRevision : null;
      if (resolution === 'download' || resolution === 'merge') {
        if (!remote) throw fail('Drive’da Charles profil yedeği bulunamadı.', 'no_backup');
        if (expectedRev && remote.revision !== expectedRev) {
          const c = this.setConflict(remote);
          if (this.startupPrompt) {
            this.startupPrompt = { revision: remote.revision, remote: { ...this.state.conflict.remote }, local: { ...this.state.conflict.local } };
          }
          return c;
        }
        return this.stageRemote(remote, pw, resolution === 'download' ? 'replace' : 'merge', 'backup');
      }
      if (resolution === 'upload' && expectedRev && remote && remote.revision !== expectedRev) {
        const c = this.setConflict(remote);
        if (this.startupPrompt) {
          this.startupPrompt = { revision: remote.revision, remote: { ...this.state.conflict.remote }, local: { ...this.state.conflict.local } };
        }
        return c;
      }
      if (this.isConflict(remote)) {
        if (!resolution) return this.setConflict(remote);
      }
      const minCreatedAt = remote ? (Number(remote.createdAt) || 0) + 1 : 0;
      const { data, createdAt } = await this.build(pw, local, { op: 'backup', collectRange: [5, 35], encryptRange: [35, 60], minCreatedAt });
      // the remote may have changed while the backup was being made
      const again = await this.drive.latest();
      this.reconcileOwnUpload(again);
      if (again && (again.revision || null) !== (remote?.revision || null)) return this.setConflict(again);
      const rev = crypto.randomUUID();
      this.recordUploadStart(rev, createdAt, data.length);
      const onUpload = this.rangeProgress('backup', 'upload', 'Drive’a yükleniyor…', 60, 96);
      const file = await this.drive.upload(
        data,
        {
          rev,
          createdAt,
          deviceId: this.state.deviceId,
          deviceName: this.state.deviceName,
          appVersion: this.appVersion,
        },
        { onProgress: onUpload },
      );
      this.setProgress('backup', 'finish', 97, 'Tamamlanıyor…');
      try {
        await this.drive.prune();
      } catch {}
      this.recordUploadDone(rev, createdAt, data.length, file);
      this.retries = 0;
      this.dirtySince = null;
      this.setProgress('backup', 'finish', 100, 'Tamamlanıyor…');
      return { uploaded: true, at: createdAt, size: data.length };
    });
  }
  async checkRemote() {
    return this.run('check', async () => {
      if (!this.drive) throw fail('Google Drive bağlantısı kullanılamıyor.', 'unavailable');
      this.drive.ensure();
      const remote = await this.drive.latest();
      this.reconcileOwnUpload(remote);
      const conflict = this.isConflict(remote);
      if (conflict) this.setConflict(remote);
      return {
        remote: remote ? { createdAt: remote.createdAt, deviceName: remote.deviceName, size: remote.size, appVersion: remote.appVersion } : null,
        conflict,
        upToDate: !!remote && !conflict && remote.revision === this.state.lastRemote?.revision,
      };
    });
  }
  async restoreFromDrive({ mode = 'replace', password } = {}) {
    if (!['replace', 'merge'].includes(mode)) throw Error('Geçersiz geri yükleme türü.');
    return this.run('restore', async () => {
      if (!this.drive) throw fail('Google Drive bağlantısı kullanılamıyor.', 'unavailable');
      this.drive.ensure();
      const pw = this.needPassword(password);
      this.setProgress('restore', 'check', 2, 'Drive kontrol ediliyor…');
      const remote = await this.drive.latest();
      if (!remote) throw fail('Drive’da Charles profil yedeği bulunamadı.', 'no_backup');
      return this.stageRemote(remote, pw, mode, 'restore');
    });
  }
  async exportLocal(filePath, password, { local } = {}) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || filePath.length > 1024) throw Error('Geçersiz dosya yolu.');
    return this.run('export', async () => {
      const pw = this.needPassword(password);
      backup.checkPassword(pw);
      const { data, createdAt } = await this.build(pw, local, { op: 'export', collectRange: [2, 45], encryptRange: [45, 88] });
      this.setProgress('export', 'write', 90, 'Dosya kaydediliyor…');
      const tmp = filePath + '.' + crypto.randomUUID() + '.tmp';
      try {
        const fh = await fs.promises.open(tmp, 'wx');
        try {
          await fh.writeFile(data);
          await fh.sync();
        } finally {
          await fh.close();
        }
        await fs.promises.rename(tmp, filePath);
      } finally {
        await fs.promises.rm(tmp, { force: true }).catch(() => {});
      }
      this.setProgress('export', 'write', 100, 'Tamamlanıyor…');
      return { exported: true, at: createdAt, size: data.length };
    });
  }
  async importLocal(filePath, password, { mode = 'replace' } = {}) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || filePath.length > 1024) throw Error('Geçersiz dosya yolu.');
    if (!['replace', 'merge'].includes(mode)) throw Error('Geçersiz geri yükleme türü.');
    return this.run('import', async () => {
      const st = fs.statSync(filePath);
      if (!st.isFile()) throw Error('Seçilen öğe bir dosya değil.');
      if (st.size > MAX_IMPORT) throw Error('Yedek dosyası çok büyük.');
      const pw = this.needPassword(password);
      this.setProgress('import', 'read', 5, 'Yedek dosyası okunuyor…');
      const raw = await fs.promises.readFile(filePath);
      const onDecrypt = this.rangeProgress('import', 'decrypt', 'Yedek açılıyor…', 15, 65);
      const { payload, info } = await this.open(raw, pw, onDecrypt);
      this.setProgress('import', 'stage', 75, 'Geri yükleme hazırlanıyor…');
      const result = backup.stageRestore(payload, { userData: this.userData, mode, safeStorage: this.safeStorage, now: this.now() });
      this.setProgress('import', 'stage', 100, 'Tamamlanıyor…');
      return { ...result, restartRequired: true, source: { createdAt: info.createdAt, deviceName: info.deviceName } };
    });
  }
  missingPaths() {
    return backup.findMissingPaths({ userData: this.userData });
  }

  // ── auto sync ──
  canAuto() {
    const s = this.state;
    return Boolean(s.auto && s.driveEnabled && !s.conflict && s.passwordEnc && this.drive && !backup.hasPendingRestore(this.userData));
  }
  canStartupCheck() {
    const s = this.state;
    return Boolean(s.auto && s.driveEnabled && s.passwordEnc && this.drive && !backup.hasPendingRestore(this.userData));
  }
  scheduleAt(targetAt) {
    this.cancelAuto();
    const now = this.now();
    const delay = Math.max(0, Math.round(targetAt - now));
    this.dueAt = now + delay;
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      this.dueAt = 0;
      void this.autoRun();
    }, delay);
    this.timer?.unref?.();
  }
  scheduleStartup(delay) {
    this.cancelStartup();
    const ms = Math.max(0, Math.round(Number(delay) || 0));
    this.startupTimer = this.timers.setTimeout(() => {
      this.startupTimer = null;
      void this.startupCheck();
    }, ms);
    this.startupTimer?.unref?.();
  }
  cancelStartup() {
    if (this.startupTimer) this.timers.clearTimeout(this.startupTimer);
    this.startupTimer = null;
  }
  pauseAuto() {
    this.cancelAuto();
    this.cancelStartup();
    this.startupPending = false;
    this.startupPrompt = null;
    this.restartPromptPending = false;
    this.retries = 0;
    this.dirtySince = null;
    this.lastChange = null;
    if (this.state.lastError?.code) this.state.lastError = null;
  }
  resumeAuto(clearErrors = null) {
    const code = this.state.lastError?.code;
    if (code && (!clearErrors || clearErrors.includes(code))) {
      this.state.lastError = null;
      this.save();
    }
    this.retries = 0;
    if (this.startupPending && this.canStartupCheck()) {
      void this.startupCheck();
      return;
    }
    if (this.canAuto()) this.notifyChange();
  }
  /** Call after a change worth saving (chats, settings); debounced up to AUTO_MAX_WAIT, at most every 30 minutes. */
  notifyChange() {
    const now = this.now();
    const prevChange = Number(this.state.lastLocalChange) || 0;
    const watermark = this.syncedWatermark();
    const changeAt = watermark > now ? watermark + 1 : now;
    if (changeAt > prevChange) {
      this.state.lastLocalChange = changeAt;
      if (changeAt - prevChange >= 1000 || prevChange <= watermark) this.save();
    }
    if (!this.canAuto()) return;
    this.lastChange = now;
    if (this.dirtySince === null) this.dirtySince = now;
    this.retries = 0;
    const quietAt = Math.max(now + WRITE_DELAY, Math.min(now + AUTO_DEBOUNCE, this.dirtySince + AUTO_MAX_WAIT));
    const minAt = this.state.lastAuto > 0 ? this.state.lastAuto + AUTO_MIN_INTERVAL : 0;
    this.scheduleAt(Math.max(quietAt, minAt));
  }
  cancelAuto() {
    if (this.timer) this.timers.clearTimeout(this.timer);
    this.timer = null;
    this.dueAt = 0;
  }
  async runStartupBackup() {
    try {
      const result = await this.backupNow();
      if (result?.uploaded) {
        this.state.lastAuto = this.now();
        this.state.needsUploadAfterMerge = false;
        this.retries = 0;
        this.dirtySince = null;
        this.save();
      } else if (result?.conflict && this.state.conflict) {
        this.startupPrompt = {
          revision: this.state.conflict.revision,
          remote: { ...this.state.conflict.remote },
          local: { ...this.state.conflict.local },
        };
        this.cancelAuto();
        this.dirtySince = null;
        this.emit();
        try {
          this.onStartupPrompt(this.status().startupPrompt);
        } catch {}
        return result;
      }
      this.emit();
      return result;
    } catch (e) {
      this.state.lastError = { at: this.now(), message: String(e?.message || e).slice(0, 300), code: String(e?.code || 'error') };
      this.save();
      if (isTransient(e) && this.canAuto()) {
        const delay = AUTO_RETRY[Math.min(this.retries, AUTO_RETRY.length - 1)];
        this.retries++;
        this.scheduleAt(this.now() + delay);
      }
      this.emit();
      return null;
    }
  }
  async startupCheck() {
    this.cancelStartup();
    if (!this.canStartupCheck()) {
      this.startupPending = false;
      return { action: 'skip' };
    }
    if (this.busy) {
      this.startupPending = true;
      this.scheduleStartup(AUTO_BUSY_WAIT);
      return null;
    }
    let remote;
    try {
      remote = await this.run('check', async () => {
        this.drive.ensure();
        const r = await this.drive.latest();
        this.reconcileOwnUpload(r);
        return r;
      });
    } catch (e) {
      const code = String(e?.code || 'error');
      this.state.lastError = { at: this.now(), message: String(e?.message || e).slice(0, 300), code };
      this.save();
      if (isTransient(e) && this.canStartupCheck()) {
        this.startupPending = true;
        const delay = STARTUP_RETRY[Math.min(this.retries, STARTUP_RETRY.length - 1)];
        this.retries++;
        this.scheduleStartup(delay);
      } else if (DRIVE_ERRORS.includes(code)) {
        this.startupPending = true;
      } else {
        this.startupPending = false;
      }
      this.emit();
      return null;
    }
    if (!this.canStartupCheck()) {
      this.startupPending = false;
      return { action: 'skip' };
    }
    let stateChanged = false;
    if (this.state.lastError?.code) {
      this.state.lastError = null;
      stateChanged = true;
    }
    this.startupPending = false;
    this.retries = 0;
    if (!remote) {
      if (this.state.conflict) {
        this.state.conflict = null;
        stateChanged = true;
      }
      this.startupPrompt = null;
      if (stateChanged) this.save();
      const result = await this.runStartupBackup();
      return { action: 'upload', result };
    }
    if (this.isConflict(remote)) {
      this.setConflict(remote);
      this.startupPrompt = {
        revision: remote.revision,
        remote: { ...this.state.conflict.remote },
        local: { ...this.state.conflict.local },
      };
      this.cancelAuto();
      this.emit();
      const prompt = this.status().startupPrompt;
      try {
        this.onStartupPrompt(prompt);
      } catch {}
      return { action: 'prompt', prompt };
    }
    if (this.state.conflict) {
      this.state.conflict = null;
      stateChanged = true;
    }
    this.startupPrompt = null;
    if (stateChanged) this.save();
    const localAt = this.localUpdatedAt();
    const watermark = this.syncedWatermark();
    if (this.state.needsUploadAfterMerge || localAt > watermark) {
      const result = await this.runStartupBackup();
      return { action: 'upload', result };
    }
    this.emit();
    return { action: 'up_to_date' };
  }
  async autoRun() {
    if (!this.canAuto()) return null;
    if (this.busy) {
      this.scheduleAt(this.now() + AUTO_BUSY_WAIT);
      return null;
    }
    const startedAt = this.now();
    try {
      const result = await this.backupNow();
      if (result?.uploaded) {
        this.state.lastAuto = this.now();
        this.retries = 0;
        this.dirtySince = null;
        this.save();
        if (this.lastChange && this.lastChange > startedAt) {
          this.dirtySince = this.lastChange;
          this.notifyChange();
        }
      } else if (result?.conflict) {
        this.cancelAuto();
        this.dirtySince = null;
      }
      this.emit();
      return result;
    } catch (e) {
      this.state.lastError = { at: this.now(), message: String(e?.message || e).slice(0, 300), code: String(e?.code || 'error') };
      this.save();
      if (isTransient(e) && this.canAuto()) {
        const delay = AUTO_RETRY[Math.min(this.retries, AUTO_RETRY.length - 1)];
        this.retries++;
        this.scheduleAt(this.now() + delay);
      }
      this.emit();
      return null;
    }
  }
  start() {
    if (this.state.preRestoreRemote && !backup.hasPendingRestore(this.userData)) {
      this.state.preRestoreRemote = null;
      this.save();
    }
    if (this.canStartupCheck()) {
      this.startupPending = true;
      void this.startupCheck();
    }
  }
  stop() {
    this.cancelAuto();
    this.cancelStartup();
  }
}

function plain(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
}

module.exports = {
  ProfileSync,
  FILE,
  AUTO_MIN_INTERVAL,
  AUTO_DEBOUNCE,
  AUTO_MAX_WAIT,
  AUTO_RETRY,
  STARTUP_RETRY,
  AUTO_BUSY_WAIT,
  WRITE_DELAY,
  isTransient,
};
