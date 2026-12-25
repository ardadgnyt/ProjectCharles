// v1.3.2: Startup newer Drive backup choice dialog. When automatic Drive sync finds a different or
// newer backup on Google Drive at start-up, Charles asks whether to load the Drive backup (and
// restart), merge both versions (and restart), or keep this PC's version by uploading a fresh backup.
import { t } from '../settings/i18n';

const LOCAL_KEYS = ['charles-side-panel', 'charles-subagents-panel-compact'];
const LOCAL_PREFIXES = ['charles-effort:'];

const clean = (e: any) =>
  String(e?.message || e || '').replace(/^Error invoking remote method[^:]*: (?:\w*Error: )?/, '');

const isWrongPassword = (e: any, msg: string) =>
  e?.code === 'wrong_password' ||
  e?.code === 'no_password' ||
  /wrong_password|Parola yanlış|Parola veya kurtarma anahtarı yanlış|Parola gerekli|farklı bir parolayla|yedek parolasını belirle/i.test(
    String(e?.message || msg || ''),
  );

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

const when = (ms: any) => (Number(ms) > 0 ? new Date(Number(ms)).toLocaleString() : t('hiç'));
const size = (n: any) => (Number(n) > 0 ? (Number(n) / 1048576).toFixed(1) + ' MB' : '');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

export function profileSyncPrompt({ api, notice }: { api: any; notice: (s: string) => void }) {
  const sheet = document.createElement('dialog');
  sheet.id = 'profile-sync-startup';
  sheet.setAttribute('aria-labelledby', 'profile-sync-startup-title');

  const title = el('h2');
  title.id = 'profile-sync-startup-title';

  const close = el('button');
  close.type = 'button';
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';

  const head = el('div', 'settings-heading');
  head.append(title, close);

  const body = el('div', 'profile-sync-startup-body');
  const lead = el('p', 'profile-sync-startup-lead');

  // 2-column comparison grid
  const compare = el('div', 'profile-sync-compare');

  const remoteCard = el('div', 'profile-sync-compare-card is-remote');
  const remoteTag = el('span', 'profile-sync-compare-tag');
  const remoteDevice = el('strong', 'profile-sync-compare-device');
  const remoteMeta = el('span', 'profile-sync-compare-meta');
  remoteCard.append(remoteTag, remoteDevice, remoteMeta);

  const localCard = el('div', 'profile-sync-compare-card is-local');
  const localTag = el('span', 'profile-sync-compare-tag');
  const localDevice = el('strong', 'profile-sync-compare-device');
  const localBackupMeta = el('span', 'profile-sync-compare-meta');
  const localUpdatedMeta = el('span', 'profile-sync-compare-meta');
  localUpdatedMeta.hidden = true;
  localCard.append(localTag, localDevice, localBackupMeta, localUpdatedMeta);

  compare.append(remoteCard, localCard);

  // Optional inline password box (shown on wrong_password)
  const pwWrap = el('div', 'profile-sync-startup-pw');
  pwWrap.hidden = true;
  const pwHint = el('p', 'profile-sync-warn');
  const pwInput = el('input', 'profile-sync-password');
  pwInput.type = 'password';
  pwInput.autocomplete = 'off';
  pwInput.spellcheck = false;
  pwInput.maxLength = 1024;
  pwWrap.append(pwHint, pwInput);

  // Live progress bar
  const progBox = el('div', 'profile-sync-progress');
  progBox.hidden = true;
  const progHead = el('div', 'profile-sync-progress-head');
  const progLabel = el('span', 'profile-sync-progress-label');
  progLabel.id = 'profile-sync-startup-prog-label';
  const progPct = el('span', 'profile-sync-progress-pct');
  progHead.append(progLabel, progPct);
  const progBar = el('div', 'profile-sync-bar');
  progBar.setAttribute('role', 'progressbar');
  progBar.setAttribute('aria-labelledby', progLabel.id);
  progBar.setAttribute('aria-valuemin', '0');
  progBar.setAttribute('aria-valuemax', '100');
  progBar.setAttribute('aria-valuenow', '0');
  const progFill = el('span', 'profile-sync-bar-fill');
  progBar.append(progFill);
  progBox.append(progHead, progBar);

  // Status / error message line
  const statusLine = el('p', 'profile-sync-line');
  statusLine.setAttribute('role', 'status');
  statusLine.setAttribute('aria-live', 'polite');

  body.append(lead, compare, pwWrap, progBox, statusLine);

  // Action buttons
  const actions = el('div', 'profile-sync-startup-actions');
  const downloadBtn = el('button', 'primary');
  downloadBtn.type = 'button';
  const mergeBtn = el('button');
  mergeBtn.type = 'button';
  const uploadBtn = el('button');
  uploadBtn.type = 'button';
  const restartBtn = el('button', 'primary');
  restartBtn.type = 'button';
  restartBtn.hidden = true;
  const dismissBtn = el('button', 'profile-sync-startup-dismiss');
  dismissBtn.type = 'button';
  actions.append(downloadBtn, mergeBtn, uploadBtn, restartBtn, dismissBtn);

  sheet.append(head, body, actions);
  document.querySelector('main.island')!.append(sheet);

  let state: any = null;
  let currentPrompt: any = null;
  let activeRev = '';
  let dismissedRev = '';
  let working = false;
  let workingLabel = '';
  let lastPercent = 0;
  let statusFromProgress = false;
  let restarting = false;
  let stagedReady = false;
  let finishing = false;
  let lastResolution: 'download' | 'merge' | 'upload' = 'download';
  let closeTimer: number | undefined;

  const say = (text: string, kind: '' | 'ok' | 'error' = '', fromProgress = false) => {
    statusLine.textContent = text;
    statusLine.dataset.kind = kind;
    statusFromProgress = fromProgress;
  };

  const takePassword = () => {
    const v = pwInput.value;
    pwInput.value = '';
    return v || undefined;
  };

  function resetTransient() {
    window.clearTimeout(closeTimer);
    closeTimer = undefined;
    working = false;
    workingLabel = '';
    lastPercent = 0;
    statusFromProgress = false;
    restarting = false;
    stagedReady = false;
    finishing = false;
    pwWrap.hidden = true;
    pwInput.value = '';
    say('');
  }

  function paintTexts() {
    title.textContent = t('Daha yeni bir yedek bulundu');
    close.setAttribute('aria-label', t('Kapat'));
    lead.textContent = t('Google Drive’da bu bilgisayardakinden farklı veya daha yeni bir profil yedeği bulundu. Hangi sürümü tercih edeceksiniz?');
    remoteTag.textContent = t('Drive yedeği (Yeni sürüm)');
    localTag.textContent = t('Bu bilgisayar (Yerel sürüm)');
    pwHint.textContent = t('Bu yedek farklı bir parolayla şifrelenmiş. Açmak için parolayı veya kurtarma anahtarını gir.');
    const ph = t('Bu işlem için parola veya kurtarma anahtarı (boşsa kayıtlı parola)');
    pwInput.placeholder = ph;
    pwInput.setAttribute('aria-label', ph);

    downloadBtn.textContent = t('Yeni sürümü yükle (Drive)');
    downloadBtn.dataset.tip = t('Drive’daki yedeği indirir ve uygulamak için Charles’ı yeniden başlatır.');
    downloadBtn.setAttribute('aria-description', downloadBtn.dataset.tip);

    mergeBtn.textContent = t('Birleştirerek yükle');
    mergeBtn.dataset.tip = t('Yerel ve Drive sohbetlerini birleştirir ve Charles’ı yeniden başlatır.');
    mergeBtn.setAttribute('aria-description', mergeBtn.dataset.tip);

    uploadBtn.textContent = t('Eski (yerel) sürümü kullan');
    uploadBtn.dataset.tip = t('Bu bilgisayardaki sürümü korur ve Drive yedeğini baştan alarak günceller.');
    uploadBtn.setAttribute('aria-description', uploadBtn.dataset.tip);

    restartBtn.textContent = t('Şimdi yeniden başlat');
    dismissBtn.textContent = t('Şimdi değil');

    paintCompare();
  }

  function paintCompare() {
    const p = currentPrompt;
    if (!p) return;
    const r = p.remote || {};
    const l = p.local || {};
    const rDev = String(r.deviceName || '—');
    remoteDevice.textContent = r.appVersion ? `${rDev} · v${String(r.appVersion)}` : rDev;
    const rSize = size(r.size);
    remoteMeta.textContent = when(r.createdAt) + (rSize ? ' · ' + rSize : '');

    localDevice.textContent = String(l.deviceName || '—');
    localBackupMeta.textContent = t('Son yedek:') + ' ' + when(l.lastBackupAt);
    const updatedAt = Number(l.localUpdatedAt) || 0;
    localUpdatedMeta.hidden = !(updatedAt > 0);
    if (updatedAt > 0) localUpdatedMeta.textContent = t('Son yerel değişiklik:') + ' ' + when(updatedAt);
  }

  function paintControls() {
    const s = state || {};
    const busyElsewhere = !working && Boolean(s.busy && s.busy !== 'check');
    const locked = working || restarting || finishing || busyElsewhere;

    close.disabled = working || restarting;
    pwInput.disabled = locked;
    downloadBtn.hidden = stagedReady;
    mergeBtn.hidden = stagedReady;
    uploadBtn.hidden = stagedReady;
    restartBtn.hidden = !stagedReady;

    downloadBtn.disabled = locked;
    mergeBtn.disabled = locked;
    uploadBtn.disabled = locked;
    restartBtn.disabled = locked;
    dismissBtn.disabled = working || restarting || finishing;

    const prog = s.progress && typeof s.progress === 'object' ? s.progress : null;
    const showProg = Boolean(sheet.open && (prog || workingLabel || busyElsewhere));
    progBox.hidden = !showProg;
    if (showProg) {
      const pct = prog
        ? Math.max(lastPercent, Math.max(0, Math.min(100, Math.round(Number(prog.percent) || 0))))
        : lastPercent;
      lastPercent = pct;
      const lbl = t(String(prog?.label || workingLabel || 'Yedek işlemi sürüyor…'));
      progLabel.textContent = lbl;
      progPct.textContent = pct + '%';
      progBar.setAttribute('aria-valuenow', String(pct));
      progFill.style.width = pct + '%';
    } else if (statusFromProgress) {
      say('');
    }
  }

  function dismiss() {
    if (working || restarting) return;
    if (activeRev) dismissedRev = activeRev;
    void Promise.resolve(api.profileSyncDismissPrompt?.()).catch(() => {});
    resetTransient();
    if (sheet.open) sheet.close();
  }

  async function choose(resolution: 'download' | 'merge' | 'upload') {
    if (working || restarting || finishing) return;
    lastResolution = resolution;
    working = true;
    workingLabel = resolution === 'upload' ? 'Yedekleniyor…' : 'Drive’dan indiriliyor…';
    lastPercent = 0;
    say(t(workingLabel), '', true);
    paintControls();
    let focusPw = false;
    try {
      const args: any = {
        resolution,
        local: readLocal(),
        expectedRevision: activeRev || undefined,
      };
      if (resolution !== 'upload') {
        args.password = takePassword();
        args.restart = true;
      }
      const r = await api.profileSyncBackup(args);
      if (r?.restarting) {
        restarting = true;
        say(t('Yedek indirildi; Charles yeniden başlatılıyor…'), 'ok');
      } else if (r?.staged) {
        stagedReady = true;
        if (r.restartError) {
          const errMsg = t(clean(r.restartError)) + ' ' + t('Geri yükleme hazır. Charles yeniden açıldığında uygulanacak.');
          say(errMsg, 'error');
          notice(errMsg);
        } else {
          say(t('Geri yükleme hazır. Charles yeniden açıldığında uygulanacak.'), 'ok');
        }
      } else if (r?.uploaded) {
        const sText = size(r.size);
        const msg = t('Drive’a yeni yedek yüklendi.') + (sText ? ' ' + sText : '');
        say(msg, 'ok');
        notice(msg);
        finishing = true;
        if (activeRev) dismissedRev = activeRev;
        window.clearTimeout(closeTimer);
        closeTimer = window.setTimeout(() => {
          finishing = false;
          resetTransient();
          if (sheet.open) sheet.close();
        }, 900);
      } else if (r?.conflict) {
        say(t('Drive’da bu bilgisayarın görmediği bir yedek var. Aşağıdan ne yapılacağını seç.'), 'error');
      }
    } catch (e) {
      const raw = clean(e);
      if (state?.pendingRestore) stagedReady = true;
      if (isWrongPassword(e, raw)) {
        pwWrap.hidden = false;
        focusPw = true;
      }
      const msg = t(raw || 'İşlem tamamlanamadı.');
      say(msg, 'error');
      notice(msg);
    } finally {
      working = false;
      workingLabel = '';
      lastPercent = 0;
      paintControls();
      if (focusPw && !pwInput.disabled) pwInput.focus();
    }
  }

  async function restartNow() {
    if (working || restarting || finishing) return;
    working = true;
    workingLabel = 'Charles yeniden başlatılıyor…';
    say(t('Charles yeniden başlatılıyor…'));
    paintControls();
    try {
      const r = await api.profileSyncRestore({ restartOnly: true });
      if (r?.restarting !== false) restarting = true;
    } catch (e) {
      restarting = false;
      const msg = t(clean(e) || 'İşlem tamamlanamadı.');
      say(msg, 'error');
      notice(msg);
    } finally {
      working = false;
      workingLabel = '';
      paintControls();
    }
  }

  close.onclick = dismiss;
  dismissBtn.onclick = dismiss;
  downloadBtn.onclick = () => void choose('download');
  mergeBtn.onclick = () => void choose('merge');
  uploadBtn.onclick = () => void choose('upload');
  restartBtn.onclick = () => void restartNow();
  pwInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !working && !restarting && !finishing) {
      e.preventDefault();
      void choose(lastResolution);
    }
  });
  sheet.addEventListener('cancel', (e) => {
    if (working || restarting) {
      e.preventDefault();
      return;
    }
    if (activeRev) dismissedRev = activeRev;
    void Promise.resolve(api.profileSyncDismissPrompt?.()).catch(() => {});
    resetTransient();
  });

  const canShowInCurrentView = () => {
    const b = document.body;
    if (b.classList.contains('workspace')) return true;
    if (b.classList.contains('hidden-island') || b.classList.contains('compact') || b.classList.contains('desktop-pet')) return false;
    return !b.dataset.view || b.dataset.view === 'chat';
  };

  function maybeOpen() {
    if (sheet.open || !canShowInCurrentView()) return;
    if (currentPrompt && !finishing && (!activeRev || activeRev !== dismissedRev)) {
      paintTexts();
      sheet.showModal();
      paintControls();
    } else if (working || restarting || stagedReady) {
      paintTexts();
      sheet.showModal();
      paintControls();
    }
  }

  function sync(s: any) {
    if (!s || typeof s !== 'object') return;
    state = s;
    const prompt = s.startupPrompt && typeof s.startupPrompt === 'object' ? s.startupPrompt : null;
    if (prompt) {
      const rev = String(prompt.revision || '');
      const changedRev = rev && rev !== activeRev;
      currentPrompt = prompt;
      if (rev) activeRev = rev;
      if (!finishing && (!rev || rev !== dismissedRev)) {
        if (changedRev && !working && !restarting && !stagedReady) {
          pwWrap.hidden = true;
          pwInput.value = '';
          say('');
        }
        paintTexts();
        if (!sheet.open && canShowInCurrentView()) sheet.showModal();
      } else {
        paintCompare();
      }
    } else if (sheet.open && !working && !restarting && !stagedReady && !finishing) {
      resetTransient();
      sheet.close();
    }
    paintControls();
  }

  new MutationObserver(() => maybeOpen()).observe(document.body, {
    attributes: true,
    attributeFilter: ['class', 'data-view'],
  });

  document.addEventListener('charles-language', () => {
    if (sheet.open || currentPrompt) paintTexts();
  });

  paintTexts();
  api.onProfileSync?.((s: any) => sync(s));
  void api.profileSyncStatus?.().then(sync).catch(() => {});
}
