// v1.3.0: Ayarlar → Hesap → Profil yedeği. An encrypted profile backup on Google Drive (the
// hidden app folder) or in a local .chbk file. The password never comes back from the main
// process; the page only sends it. A few renderer settings live in localStorage, so they are
// read here and passed along as `local`; after a restore they come back as status.localRestore.
import { t } from './i18n';
import { refreshOnShow } from './refresh-on-show';

// localStorage keys that travel with a backup (same list as LOCAL_KEYS / LOCAL_PREFIXES in
// app/personal/profile-backup.cjs)
const LOCAL_KEYS = ['charles-side-panel', 'charles-subagents-panel-compact'];
const LOCAL_PREFIXES = ['charles-effort:'];
const MIN_PASSWORD = 10;

const INCLUDE: [string, string][] = [
  ['chats', 'Sohbetler ve resimler'],
  ['projects', 'Projeler ve klasörler'],
  ['dashboard', 'Gösterge paneli'],
  ['settings', 'Ayarlar ve kısayollar'],
  ['teams', 'Alt ajan ekipleri'],
  ['modules', 'Modül listesi'],
];

const clean = (e: any) =>
  String(e?.message || e || '').replace(/^Error invoking remote method[^:]*: (?:\w*Error: )?/, '');

function readLocal(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (!LOCAL_KEYS.includes(k) && !LOCAL_PREFIXES.some((p) => k.startsWith(p))) continue;
      const v = localStorage.getItem(k);
      if (v !== null) out[k] = v;
    }
  } catch {}
  return out;
}
function writeLocal(values: Record<string, string>) {
  for (const [k, v] of Object.entries(values || {})) {
    if (typeof v !== 'string') continue;
    if (!LOCAL_KEYS.includes(k) && !LOCAL_PREFIXES.some((p) => k.startsWith(p))) continue;
    try {
      localStorage.setItem(k, v);
    } catch {}
  }
}
const when = (ms: any) => (Number(ms) > 0 ? new Date(Number(ms)).toLocaleString() : t('hiç'));
const size = (n: any) => (Number(n) > 0 ? (Number(n) / (1024 * 1024)).toFixed(1) + ' MB' : '');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = t(text);
  return node;
}
function button(text: string, onClick: () => void, className = ''): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}
function toggle(text: string, hint = ''): { row: HTMLLabelElement; input: HTMLInputElement } {
  const row = el('label', 'profile-sync-toggle');
  const input = el('input');
  input.type = 'checkbox';
  const body = el('span');
  body.append(el('strong', '', text));
  if (hint) body.append(el('small', '', hint));
  row.append(input, body);
  return { row, input };
}
function passwordInput(placeholder: string): HTMLInputElement {
  const input = el('input', 'profile-sync-password');
  input.type = 'password';
  input.autocomplete = 'new-password';
  input.spellcheck = false;
  input.maxLength = 1024;
  input.placeholder = t(placeholder);
  input.setAttribute('aria-label', t(placeholder));
  return input;
}

export function profileSyncCard(api: any, notice: (s: string) => void): HTMLElement {
  const card = el('section', 'setting-section settings-card profile-sync-card');
  card.append(
    el('h3', '', 'Profil yedeği'),
    el(
      'p',
      'hint',
      'Sohbetlerin, projelerin, gösterge panelin, ayarların ve alt ajan ekiplerin parolanla şifrelenip yedeklenir. Yedek Google Drive’da yalnızca Charles’ın görebildiği gizli uygulama klasöründe ya da seçtiğin bir dosyada durur.',
    ),
  );
  const status = el('p', 'profile-sync-line');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const actStatus = el('p', 'profile-sync-line profile-sync-action-line');
  actStatus.setAttribute('role', 'status');
  actStatus.setAttribute('aria-live', 'polite');

  let state: any = null;
  let working = false;
  let workingProgressLabel = '';
  let lastPercent = 0;
  let statusFromProgress = false;
  let lastShownErrorAt = 0;
  const setActionLine = (text: string, kind: '' | 'ok' | 'error' = '') => {
    actStatus.textContent = text;
    actStatus.dataset.kind = kind;
  };
  const say = (text: string, kind: '' | 'ok' | 'error' = '', fromProgress = false) => {
    status.textContent = text;
    status.dataset.kind = kind;
    statusFromProgress = fromProgress;
    if (!fromProgress && kind) {
      workingProgressLabel = '';
      if (kind === 'error') lastShownErrorAt = Math.max(lastShownErrorAt, Number(state?.lastError?.at) || 0, Date.now());
    }
  };
  const sayAction = (text: string, kind: '' | 'ok' | 'error' = '') => {
    say(text, kind);
    setActionLine(text, kind);
  };
  const fail = (e: any, showInActions = false) => {
    const message = t(clean(e) || 'İşlem tamamlanamadı.');
    say(message, 'error');
    if (showInActions) setActionLine(message, 'error');
    notice(message);
  };
  const run = async (label: string, fn: () => Promise<any>, showProgress = false) => {
    if (working) return;
    working = true;
    workingProgressLabel = showProgress ? label : '';
    lastPercent = 0;
    if (showProgress) setActionLine('');
    say(t(label));
    paint();
    try {
      return await fn();
    } catch (e) {
      fail(e, showProgress);
      return undefined;
    } finally {
      working = false;
      workingProgressLabel = '';
      lastPercent = 0;
      await refresh();
    }
  };

  // ── Password and recovery key ──
  const pwBox = el('div', 'profile-sync-block');
  const pwInfo = el('p', 'profile-sync-info');
  const pw1 = passwordInput('Yedek parolası (en az 10 karakter)');
  const pw2 = passwordInput('Parolayı tekrar yaz');
  const pwWarn = el(
    'p',
    'profile-sync-warn',
    'Parolayı unutursan yedek açılamaz; Charles da Google da parolayı kurtaramaz. Bir kurtarma anahtarı oluşturup güvenli bir yerde sakla.',
  );
  const savePw = button('Parolayı kaydet', () => {
    const a = pw1.value;
    const b = pw2.value;
    if ([...a].length < MIN_PASSWORD) return fail(t('Parola en az 10 karakter olmalı.'));
    if (a !== b) return fail(t('Parolalar eşleşmiyor.'));
    void run('Parola kaydediliyor…', async () => {
      await api.profileSyncPassword({ password: a, confirm: b });
      pw1.value = pw2.value = '';
      pwEdit = false;
      say(t('Parola bu bilgisayarda Windows şifrelemesiyle saklandı.'), 'ok');
    });
  });
  const changePw = button('Parolayı değiştir', () => {
    pwEdit = true;
    paint();
    pw1.focus();
  });
  const cancelPw = button('Vazgeç', () => {
    pwEdit = false;
    pw1.value = pw2.value = '';
    paint();
  });
  const forgetPw = button('Parolayı bu bilgisayardan sil', () =>
    void run('Parola siliniyor…', async () => {
      await api.profileSyncPassword({ forget: true });
      say(t('Parola silindi. Otomatik senkronizasyon kapatıldı.'), 'ok');
    }),
  );
  const keyBox = el('div', 'profile-sync-key');
  keyBox.hidden = true;
  const makeKey = button('Kurtarma anahtarı oluştur', () =>
    void run('Kurtarma anahtarı oluşturuluyor…', async () => {
      const r = await api.profileSyncRecoveryKey();
      showKey(String(r?.recoveryKey || ''));
      say(t('Kurtarma anahtarı oluşturuldu. Bundan sonraki yedekler bu anahtarla da açılabilir.'), 'ok');
    }),
  );
  function showKey(key: string) {
    keyBox.replaceChildren();
    if (!key) return void (keyBox.hidden = true);
    const code = el('code', 'profile-sync-key-text');
    code.textContent = key;
    const copy = button('Kopyala', () => void navigator.clipboard?.writeText(key).then(() => say(t('Kurtarma anahtarı kopyalandı.'), 'ok')));
    const done = button('Sakladım, gizle', () => {
      keyBox.replaceChildren();
      keyBox.hidden = true;
    });
    const row = el('div', 'button-row');
    row.append(copy, done);
    keyBox.append(el('strong', '', 'Kurtarma anahtarın'), el('p', 'profile-sync-warn', 'Bu anahtar yalnızca şimdi gösterilir. Yaz ya da bir parola yöneticisine kaydet.'), code, row);
    keyBox.hidden = false;
  }
  const pwRow = el('div', 'button-row');
  const pwFields = el('div', 'profile-sync-fields');
  pwFields.append(pw1, pw2);
  pwBox.append(el('h4', '', 'Yedek parolası'), pwInfo, pwFields, pwWarn, pwRow, keyBox);
  let pwEdit = false;

  // ── Google Drive ──
  const driveBox = el('div', 'profile-sync-block');
  const driveInfo = el('p', 'profile-sync-info');
  const drive = toggle('Drive yedeği', 'Yedek Google Drive’ın gizli uygulama klasörüne yüklenir; Drive’daki diğer dosyalarını göremez.');
  drive.input.onchange = () => {
    // Capture the toggled value before run() calls paint(), which restores controls from saved state.
    const driveEnabled = drive.input.checked;
    void run('Ayar kaydediliyor…', async () => {
      await api.profileSyncConfigure({ driveEnabled });
      say(t('Kaydedildi.'), 'ok');
    });
  };
  const connect = button('Drive iznini ver', () =>
    void run('Google hesabında izin bekleniyor…', async () => {
      await api.profileSyncConnect();
      say(t('Google Drive yedeği bağlandı.'), 'ok');
    }),
  );
  // v1.3.2 (v1.3.0: Değişikliklerden birkaç dakika sonra, en fazla yarım saatte bir Drive’a yedekler. Kayıtlı parola gerekir.)
  const auto = toggle(
    'Otomatik Senkronizasyon',
    'Açılışta Drive’ı kontrol eder; yerel daha yeniyse yedekler, Drive’da yeni yedek varsa sorar. Değişikliklerden sonra da otomatik yedekler.',
  );
  auto.input.onchange = () => {
    // Capture the toggled value before run() calls paint(), which restores controls from saved state.
    const autoEnabled = auto.input.checked;
    void run('Ayar kaydediliyor…', async () => {
      await api.profileSyncConfigure({ auto: autoEnabled });
      say(t('Kaydedildi.'), 'ok');
    });
  };
  const driveRow = el('div', 'button-row');
  driveBox.append(el('h4', '', 'Google Drive'), driveInfo, drive.row, auto.row, driveRow);

  // ── What is included ──
  const incBox = el('div', 'profile-sync-block');
  const incList = el('div', 'profile-sync-include');
  const incInputs: Record<string, HTMLInputElement> = {};
  for (const [key, label] of INCLUDE) {
    const item = toggle(label);
    incInputs[key] = item.input;
    item.input.onchange = () => void saveInclude(key, item.input.checked);
    incList.append(item.row);
  }
  const keys = toggle(
    'API anahtarları ve hesap bağlantıları',
    'Kapalıyken anahtarlar, girişler ve çerezler yedeğe hiç girmez. Açarsan yalnızca yedek parolası onları korur; parolası olan herkes hesaplarına erişebilir.',
  );
  keys.row.classList.add('profile-sync-keys');
  incInputs.keys = keys.input;
  keys.input.onchange = () => void saveInclude('keys', keys.input.checked);
  async function saveInclude(key: string, on: boolean) {
    await run('Ayar kaydediliyor…', async () => {
      await api.profileSyncConfigure({ include: { [key]: on } });
      say(t('Kaydedildi.'), 'ok');
    });
  }
  incBox.append(el('h4', '', 'Yedeğe girenler'), incList, keys.row);

  // ── Actions ──
  const actBox = el('div', 'profile-sync-block');
  const once = passwordInput('Bu işlem için parola veya kurtarma anahtarı (boşsa kayıtlı parola)');
  once.autocomplete = 'off';
  const takeOnce = () => {
    const v = once.value;
    once.value = '';
    return v || undefined;
  };
  const backupNow = button(
    'Şimdi Yedekle',
    () =>
      void run(
        'Yedekleniyor…',
        async () => {
          const r = await api.profileSyncBackup({ local: readLocal(), password: takeOnce() });
          if (r?.conflict) sayAction(t('Drive’da bu bilgisayarın görmediği bir yedek var. Aşağıdan ne yapılacağını seç.'), 'error');
          else if (r?.uploaded) sayAction(t('Drive’a yedeklendi.') + ' ' + size(r.size), 'ok');
        },
        true,
      ),
    'primary',
  );
  const restore = button('Yedekten Geri Yükle', () => ask('drive'));
  const exportFile = button('Yerel Şifreli Yedek Dışa Aktar', () =>
    void run(
      'Şifreli yedek hazırlanıyor…',
      async () => {
        const r = await api.profileSyncExport({ local: readLocal(), password: takeOnce() });
        if (r?.exported) sayAction(t('Şifreli yedek dosyası kaydedildi.') + ' ' + size(r.size), 'ok');
        else if (r?.canceled) sayAction('');
      },
      true,
    ),
  );
  const importFile = button('İçe Aktar', () => ask('file'));
  const actRow = el('div', 'button-row');
  actRow.append(backupNow, restore, exportFile, importFile);

  const progBox = el('div', 'profile-sync-progress');
  progBox.hidden = true;
  const progHead = el('div', 'profile-sync-progress-head');
  const progLabel = el('span', 'profile-sync-progress-label');
  const progPct = el('span', 'profile-sync-progress-pct');
  progHead.append(progLabel, progPct);
  const progBar = el('div', 'profile-sync-bar');
  progBar.setAttribute('role', 'progressbar');
  progBar.setAttribute('aria-valuemin', '0');
  progBar.setAttribute('aria-valuemax', '100');
  progBar.setAttribute('aria-valuenow', '0');
  const progFill = el('span', 'profile-sync-bar-fill');
  progBar.append(progFill);
  progBox.append(progHead, progBar);

  const askBox = el('div', 'profile-sync-ask');
  askBox.hidden = true;
  actBox.append(el('h4', '', 'Yedekle ve geri yükle'), once, actRow, progBox, actStatus, askBox);

  // restore: replace or merge, then "are you sure?"
  function ask(source: 'drive' | 'file') {
    askBox.replaceChildren();
    askBox.hidden = false;
    const p = el(
      'p',
      '',
      'Geri yükleme Charles yeniden açıldığında uygulanır. Şu anki dosyaların önce restore-backup-… klasörüne taşınır.',
    );
    const go = (mode: 'replace' | 'merge') =>
      void run(
        source === 'drive' ? 'Drive’dan indiriliyor…' : 'Yedek dosyası açılıyor…',
        async () => {
          const args = { mode, password: takeOnce(), restart: false };
          const r = source === 'drive' ? await api.profileSyncRestore(args) : await api.profileSyncImport(args);
          if (r?.canceled) return sayAction('');
          askBox.hidden = true;
          if (r?.staged) sayAction(t('Geri yükleme hazır. Charles yeniden açıldığında uygulanacak.'), 'ok');
        },
        true,
      );
    const cancel = button('Vazgeç', () => (askBox.hidden = true));
    const merge = button('Birleştir', () => go('merge'));
    merge.dataset.tip = t('Bu bilgisayardaki sohbetler kalır, yedekteki sohbet ve ekipler eklenir. Ayarlar değişmez.');
    const replace = button('Yedekle değiştir', () => go('replace'), 'danger');
    replace.dataset.tip = t('Sohbetler, projeler ve seçili ayarlar yedektekiyle değiştirilir.');
    const row = el('div', 'button-row');
    row.append(cancel, merge, replace);
    askBox.append(el('strong', '', 'Nasıl geri yüklensin?'), p, row);
    cancel.focus();
  }

  // ── Conflict ──
  const conflictBox = el('div', 'profile-sync-conflict');
  conflictBox.setAttribute('role', 'alert');
  conflictBox.hidden = true;
  const resolve = (resolution: 'upload' | 'download' | 'merge') =>
    void run(
      resolution === 'upload' ? 'Yedekleniyor…' : 'Drive’dan indiriliyor…',
      async () => {
        const r = await api.profileSyncBackup({ resolution, local: readLocal(), password: takeOnce() });
        if (r?.uploaded) sayAction(t('Drive’a yedeklendi.') + ' ' + size(r.size), 'ok');
        else if (r?.staged) sayAction(t('Geri yükleme hazır. Charles yeniden açıldığında uygulanacak.'), 'ok');
      },
      true,
    );
  function paintConflict(c: any) {
    conflictBox.replaceChildren();
    conflictBox.hidden = !c;
    if (!c) return;
    const p = el('p');
    p.textContent =
      t('Drive’daki yedek başka bir cihazdan ya da bu bilgisayarın son yedeğinden sonra geldi.') +
      ' ' +
      t('Uzak yedek:') +
      ' ' +
      String(c.remote?.deviceName || '') +
      ', ' +
      when(c.remote?.createdAt) +
      '. ' +
      t('Bu bilgisayar:') +
      ' ' +
      String(c.local?.deviceName || '') +
      ', ' +
      t('son yedek') +
      ' ' +
      when(c.local?.lastBackupAt) +
      '.';
    const row = el('div', 'button-row');
    row.append(
      button('Uzak sürümü indir', () => resolve('download')),
      button('Yerel sürümü yükle', () => resolve('upload')),
      button('Yedek alarak birleştir', () => resolve('merge'), 'primary'),
    );
    conflictBox.append(el('strong', '', 'Yedek çakışması'), p, row);
  }

  // ── Pending restore ──
  const pendingBox = el('div', 'profile-sync-pending');
  pendingBox.hidden = true;
  pendingBox.append(
    el('p', '', 'Bir geri yükleme hazır; Charles yeniden açıldığında uygulanacak.'),
    button(
      'Şimdi yeniden başlat',
      () =>
        void run('Charles yeniden başlatılıyor…', async () => {
          await api.profileSyncRestore({ restartOnly: true });
        }),
      'primary',
    ),
  );

  // ── Missing folders ──
  const missingBox = el('div', 'profile-sync-missing');
  missingBox.hidden = true;
  async function paintMissing() {
    let rows: any[] = [];
    try {
      rows = (await api.profileSyncMissingPaths?.()) || [];
    } catch {}
    missingBox.replaceChildren();
    missingBox.hidden = !rows.length;
    if (!rows.length) return;
    const list = el('ul');
    for (const r of rows.slice(0, 50)) {
      const li = el('li');
      const name = el('strong');
      name.textContent = String(r.name || '') + ' ';
      const kind = el('small', '', r.kind === 'team' ? 'ekip' : 'sohbet');
      const where = el('code');
      where.textContent = String(r.path || '');
      li.append(name, kind, where);
      list.append(li);
    }
    missingBox.append(
      el('strong', '', 'Bu bilgisayarda bulunamayan klasörler'),
      el('p', 'hint', 'Bu sohbet ve ekipler başka bir bilgisayardaki klasörleri gösteriyor. Klasörleri buraya kopyala ya da sohbetin çalışma klasörünü değiştir.'),
      list,
    );
  }

  // ── Paint ──
  function paint() {
    const s = state || {};
    const demo = !!s.demo;
    const off = working || !!s.busy || demo || s.available === false;
    const has = !!s.hasPassword;
    pwInfo.textContent = demo
      ? t('Önizleme modunda profil yedeği kullanılamaz.')
      : !s.encryptionAvailable && s.encryptionAvailable !== undefined
        ? t('Windows şifrelemesi kullanılamıyor; parola bu bilgisayarda saklanamaz. Her işlemde parolayı yaz.')
        : has
          ? t('Parola bu bilgisayarda Windows şifrelemesiyle saklanıyor.') + (s.hasRecoveryKey ? ' ' + t('Kurtarma anahtarı oluşturuldu.') : '')
          : t('Yedekler bu parolayla şifrelenir. Diğer bilgisayarında da aynı parolayı kullan.');
    const editing = !has || pwEdit;
    pwFields.hidden = !editing;
    pwWarn.hidden = !editing;
    pwRow.replaceChildren(...(editing ? [savePw, ...(has ? [cancelPw] : [])] : [changePw, forgetPw]), ...(has ? [makeKey] : []));
    for (const b of [savePw, cancelPw, changePw, forgetPw, makeKey]) b.disabled = off;
    pw1.disabled = pw2.disabled = off;

    const d = s.drive || {};
    driveInfo.textContent = !d.available
      ? t('Google Drive bağlantısı kullanılamıyor.')
      : !d.connected
        ? t('Önce Ayarlar’daki Servisler sayfasından Google hesabını bağla.')
        : d.needsConsent
          ? t('Drive yedeği için ek izin gerekli')
          : t('Google Drive bağlı.') + ' ' + t('Son yedek:') + ' ' + when(s.lastBackup?.at) + (s.lastRemote ? ' · ' + t('Drive’daki son yedek:') + ' ' + String(s.lastRemote.deviceName || '') + ', ' + when(s.lastRemote.createdAt) : '');
    driveRow.replaceChildren(...(d.available && d.needsConsent ? [connect] : []));
    connect.disabled = off;
    drive.input.checked = !!s.driveEnabled;
    drive.input.disabled = off || !d.available;
    auto.input.checked = !!s.auto;
    auto.input.disabled = off || !s.driveEnabled || !has;

    for (const [key, input] of Object.entries(incInputs)) {
      input.checked = key === 'keys' ? s.include?.keys === true : s.include?.[key] !== false;
      input.disabled = off;
    }
    once.disabled = off;
    backupNow.disabled = off || !s.driveEnabled || !!d.needsConsent;
    restore.disabled = off || !d.available || !d.connected || !!d.needsConsent;
    exportFile.disabled = importFile.disabled = off;
    paintConflict(s.conflict);
    conflictBox.querySelectorAll('button').forEach((b) => (b.disabled = off));
    pendingBox.hidden = !s.pendingRestore;
    pendingBox.querySelectorAll('button').forEach((b) => (b.disabled = working));
    const prog = s.progress && typeof s.progress === 'object' ? s.progress : null;
    const showProg = Boolean(prog || workingProgressLabel || (s.busy && s.busy !== 'check'));
    progBox.hidden = !showProg;
    if (showProg) {
      const pct = prog
        ? Math.max(lastPercent, Math.max(0, Math.min(100, Math.round(Number(prog.percent) || 0))))
        : lastPercent;
      lastPercent = pct;
      const lbl = t(String(prog?.label || workingProgressLabel || 'Yedek işlemi sürüyor…'));
      progLabel.textContent = lbl;
      progPct.textContent = pct + '%';
      progBar.setAttribute('aria-valuenow', String(pct));
      progFill.style.width = pct + '%';
      if (!status.dataset.kind || statusFromProgress) say(lbl + ' ' + pct + '%', '', true);
    } else {
      if (statusFromProgress) say('');
      if (!working && s.lastError?.message) {
        const errAt = Number(s.lastError.at) || 0;
        if (!status.textContent || errAt > lastShownErrorAt) {
          lastShownErrorAt = errAt || Date.now();
          const prefix = s.lastError.auto === false ? '' : t('Son otomatik yedek başarısız:') + ' ';
          say(prefix + t(s.lastError.message), 'error');
        }
      } else if (!working && s.busy && !status.textContent) {
        say(t('Yedek işlemi sürüyor…'), '', true);
      }
    }
  }
  // settings saved by a restore that live in this page's localStorage
  let applyingLocal = false;
  async function applyLocal(s: any) {
    if (!s?.localRestore || applyingLocal) return;
    applyingLocal = true;
    try {
      writeLocal(s.localRestore);
      await api.profileSyncConfigure({ clearLocalRestore: true });
    } catch {
    } finally {
      applyingLocal = false;
    }
  }
  async function refresh() {
    try {
      state = await api.profileSyncStatus();
    } catch {
      state = { available: false };
    }
    void applyLocal(state);
    paint();
  }
  api.onProfileSync?.((s: any) => {
    if (!s || typeof s !== 'object') return;
    state = s;
    void applyLocal(s);
    paint();
  });

  card.append(status, conflictBox, pendingBox, pwBox, driveBox, incBox, actBox, missingBox);
  refreshOnShow(card, () => {
    if (!working) void refresh();
  });
  paint();
  void refresh();
  void paintMissing();
  return card;
}
