import { promptMath } from '../chat/prompt-math';
// v0.7.1 SpecialBeta: "Genel bakış" — the home page of the workspace window.
// v1.0.0: the message box across the top; Spotify, reminders and a calendar in the first column;
// important mail, Home Assistant and the remaining AI usage in the second. Every card reads data
// Charles already has (no new accounts or servers).
import { el, icon, iconButton } from './icons';
import { resetLabel } from '../island/usage';
import { percent } from '../settings/time-units';
import { calendarCard } from './calendar';
import { homeCard } from './home';
import { t } from '../settings/i18n';
import { commandsCard, notesCard, systemUsageCard, systemInfoCard } from './extra-cards';
import { modulesCard } from './modules-card';
import { dashEditor } from './dash-edit';
import { hub, type FilesSub } from '../island/tools-hub';
import { usageNote } from '../island/usage-all';
import { publishUsage } from '../island/usage-feed';
import { weatherView } from '../island/weather-view';

export type DashboardDeps = {
  api: any;
  notice: (s: string) => void;
  /** Sends a message in the chat and shows the chat (a new chat when `fresh`). */
  ask: (text: string, fresh?: boolean) => Promise<void>;
  /** Shows the chat view (after a mail was handed to the chat). */
  showChat: () => void;
  openSettings: (category: string) => void;
  /** v0.7.7: the edit mode of the home page was turned on / off. */
  editing?: (on: boolean) => void;
};

const PROVIDERS: [string, string, string][] = [
  ['gpt', 'Codex', '#f2f2f5'],
  ['claude', 'Claude', '#e8a27c'],
  ['gemini', 'Antigravity', '#a8c7fa'],
  ['cursor', 'Cursor', '#3fd8c8'],
  ['abacus', 'Abacus AI', '#b9a6ff'],
  ['evren', 'EVREN', '#E30A17'],
  ['copilot', 'GitHub Copilot', '#A3E635'],
];
/** The page before the user changes it; the same as DEFAULT in app/core/dash-layout.cjs. */
export const DEFAULT_LAYOUT = [
  ['music', 'reminders', 'calendar'],
  ['mail', 'ask', 'home', 'usage'],
];
const SOURCES: Record<string, string> = {
  gmail: 'Gmail',
  outlook: 'Outlook',
  school: 'Okul e-postası',
  calendar: 'Google Takvim',
  'outlook-calendar': 'Outlook Takvim',
};

/** Dates in the interface language. */
const LOCALES: Record<string, string> = { tr: 'tr-TR', en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', zh: 'zh-CN' };
const loc = () => LOCALES[document.documentElement.lang] || 'tr-TR';
const hm = (d: Date) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const mmss = (n: number) =>
  Number.isFinite(n) ? Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0') : '—';

function cardShell(cls: string, ic: string, title: string, ...extra: (Node | null)[]) {
  const card = el('section', 'ws-card ws-dash ' + cls);
  const head = el('div', 'ws-card-head', el('span', 'ws-card-icon', icon(ic)), el('h2', '', title));
  for (const x of extra) if (x) head.append(x);
  card.append(head);
  return card;
}

export function workspaceDashboard(d: DashboardDeps) {
  const { api } = d;
  const root = el('div', 'ws-home');
  // v1.0.0 (T19): the message box, the page's main action, sits across the top; the cards below it
  const top = el('div', 'ws-home-top');
  const colA = el('div', 'ws-col');
  const colB = el('div', 'ws-col');
  root.append(top, colA, colB);
  const timers: number[] = [];
  let visible = false;

  // ── Spotify ────────────────────────────────────────────────────────────────
  const musicState = el('span', 'ws-pill-state', el('i', 'ws-dot'), el('span', '', 'Kapalı'));
  const music = cardShell('ws-music', 'music', 'Spotify', musicState);
  const art = el('div', 'ws-art', icon('music'));
  const artImg = el('img');
  artImg.alt = '';
  artImg.hidden = true;
  art.append(artImg);
  const trackTitle = el('strong', 'ws-track', 'Spotify');
  const trackArtist = el('small', 'ws-artist', 'Spotify’da bir parça başlat.');
  trackTitle.translate = false;
  const click = (id: string) => () => (document.getElementById(id) as HTMLButtonElement | null)?.click();
  const shuffleB = iconButton('shuffle', 'Karıştır', click('music-shuffle'));
  const prevB = iconButton('prev', 'Önceki parça', click('music-previous'));
  const playB = iconButton('play', 'Oynat', () => {
    const playing = playB.dataset.playing === '1';
    click(playing ? 'music-pause' : 'music-play')();
  }, 'ws-icon ws-play');
  const nextB = iconButton('next', 'Sonraki parça', click('music-next'));
  const repeatB = iconButton('repeat', 'Tekrar', click('music-repeat'));
  const controls = el('div', 'ws-music-controls', shuffleB, prevB, playB, nextB, repeatB);
  const bar = el('div', 'ws-progress', el('i'));
  const times = el('div', 'ws-times', el('small', '', '0:00'), el('small', '', '0:00'));
  music.append(el('div', 'ws-music-body', art, el('div', 'ws-music-info', trackTitle, trackArtist, controls, bar, times)));
  let media: any = null,
    mediaAt = 0;
  function paintMedia() {
    const r = media;
    const ok = !!r?.ok;
    const playing = ok && r.state === 'Playing';
    musicState.classList.toggle('on', ok);
    musicState.lastChild!.textContent = ok ? (playing ? 'Çalıyor' : 'Bağlı') : 'Kapalı';
    trackTitle.textContent = ok ? r.title || 'Spotify' : 'Spotify';
    trackArtist.textContent = ok ? r.artist || '' : 'Spotify’da bir parça başlat.';
    trackArtist.translate = !ok;
    const hasArt = ok && /^data:image\/(png|jpeg|webp);base64,/.test(r.art || '');
    artImg.hidden = !hasArt;
    if (hasArt) artImg.src = r.art;
    playB.dataset.playing = playing ? '1' : '0';
    playB.replaceChildren(icon(playing ? 'pause' : 'play'));
    playB.dataset.tip = playing ? 'Duraklat' : 'Oynat';
    playB.setAttribute('aria-label', playB.dataset.tip);
    for (const b of [prevB, nextB, playB]) b.disabled = !ok && b !== playB;
    shuffleB.disabled = !ok || !r.capabilities?.shuffle;
    repeatB.disabled = !ok || !r.capabilities?.repeat;
    shuffleB.classList.toggle('on', r?.shuffle === true);
    repeatB.classList.toggle('on', r?.repeat === 'List' || r?.repeat === 'Track');
    tick();
  }
  function tick() {
    const r = media;
    const dur = r?.ok ? Number(r.duration) || 0 : 0;
    const pos = dur
      ? Math.min(dur, (Number(r.position) || 0) + (r.state === 'Playing' ? (Date.now() - mediaAt) / 1000 : 0))
      : 0;
    (bar.firstChild as HTMLElement).style.width = dur ? (pos / dur) * 100 + '%' : '0%';
    times.firstChild!.textContent = dur ? mmss(pos) : '0:00';
    times.lastChild!.textContent = dur ? mmss(dur) : '0:00';
  }
  bar.onclick = (e) => {
    const p = document.getElementById('music-progress') as HTMLInputElement | null;
    if (!p || !media?.duration || !media?.capabilities?.seek) return;
    const r = bar.getBoundingClientRect();
    p.value = String(Math.round(((e.clientX - r.left) / r.width) * media.duration));
    p.dispatchEvent(new Event('change'));
  };
  document.addEventListener('charles-media-state', (e: any) => {
    media = e.detail;
    mediaAt = Date.now();
    paintMedia();
  });

  // ── Reminders ──────────────────────────────────────────────────────────────
  const remAdd = iconButton('plus', 'Hatırlatıcı ekle', () => openAdd());
  const remList = el('div', 'ws-list');
  const remForm = el('form', 'ws-rem-form');
  remForm.hidden = true;
  const remTitle = el('input');
  remTitle.placeholder = 'Ne hatırlatılsın?';
  remTitle.maxLength = 200;
  const remWhen = el('input');
  remWhen.type = 'datetime-local';
  remWhen.setAttribute('aria-label', 'Zaman');
  const remSave = el('button', 'primary', 'Ekle');
  remSave.type = 'submit';
  const remCancel = el('button', '', 'Vazgeç');
  remCancel.type = 'button';
  remForm.append(remTitle, remWhen, el('div', 'ws-rem-actions', remCancel, remSave));
  const reminders = cardShell('ws-reminders', 'checklist', 'Hatırlatıcılar', el('span', 'ws-chip', 'Yaklaşan'), remAdd);
  reminders.append(remForm, remList);
  let personal: any = null;
  function openAdd() {
    remForm.hidden = false;
    const t = new Date(Date.now() + 3600000);
    t.setMinutes(0, 0, 0);
    remWhen.value = new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    remTitle.focus();
  }
  remCancel.onclick = () => {
    remForm.hidden = true;
    remTitle.value = '';
  };
  remForm.onsubmit = (e) => {
    e.preventDefault();
    void (async () => {
      try {
        const due = new Date(remWhen.value).getTime();
        personal = await api.personalEdit('reminder-add', { title: remTitle.value, due });
        remTitle.value = '';
        remForm.hidden = true;
        paintReminders();
        paintCalendar();
      } catch (err) {
        d.notice((err as Error).message);
      }
    })();
  };
  function upcoming() {
    return (personal?.reminders || [])
      .filter((r: any) => r.status === 'active' || r.status === 'paused')
      .sort((a: any, b: any) => a.due - b.due);
  }
  function paintReminders() {
    remList.replaceChildren();
    const list = upcoming().slice(0, 5);
    const now = new Date();
    for (const r of list) {
      const due = new Date(r.due);
      const check = el('button', 'ws-check', icon('check'));
      check.type = 'button';
      check.title = 'Tamamlandı · listeden kaldır';
      check.setAttribute('aria-label', r.title + ' · tamamlandı');
      check.onclick = () =>
        void (async () => {
          check.classList.add('on');
          try {
            personal = await api.personalEdit('reminder-delete', { id: r.id });
            window.setTimeout(() => {
              paintReminders();
              paintCalendar();
            }, 250);
          } catch (err) {
            d.notice((err as Error).message);
          }
        })();
      const when = sameDay(due, now)
        ? hm(due)
        : due.toLocaleDateString(loc(), { day: 'numeric', month: 'short' }) + ' ' + hm(due);
      // v1.0.0: a focus reminder carries the timer icon of the icon set (it was a stopwatch character)
      const title = el('span', 'ws-rem-title', r.kind === 'focus' && icon('timer', 'ws-rem-kind'), r.title);
      title.translate = false;
      remList.append(el('div', 'ws-rem', check, title, el('small', 'ws-time', when)));
    }
    if (!list.length) remList.append(el('p', 'ws-empty', 'Yaklaşan hatırlatıcı yok.'));
  }
  api.onPersonal?.((v: any) => {
    personal = v;
    paintReminders();
    paintCalendar();
  });

  // ── Calendar (v0.7.2: calendar.ts — card + "Takvimi düzenle") ───────────────
  const cal = calendarCard({
    api,
    notice: d.notice,
    ask: (text) => void d.ask(text),
    openSettings: d.openSettings,
    reminders: () => upcoming(),
    setPersonal: (p) => {
      personal = p;
      paintReminders();
    },
  });
  const calendar = cal.element;
  const paintCalendar = () => cal.paint();
  const loadCalendar = (force = false) => cal.load(force);

  // ── Important mail · "Tümünü gör" = the newest mails of every account ──────
  let mailMode: 'important' | 'recent' = 'important';
  const mailBadge = el('span', 'ws-badge');
  mailBadge.hidden = true;
  const mailList = el('div', 'ws-list ws-mail-list');
  const mailAll = el('button', 'ws-link', el('span', '', 'Tümünü gör'), icon('arrowRight'));
  mailAll.type = 'button';
  mailAll.onclick = () => {
    mailMode = mailMode === 'important' ? 'recent' : 'important';
    void loadMail();
  };
  const mail = cardShell(
    'ws-mail',
    'mail',
    'Önemli e-postalar',
    mailBadge,
    iconButton('refresh', 'Yenile', () => void loadMail()),
  );
  const mailTitle = mail.querySelector('h2')!;
  mail.append(mailList, mailAll);
  const initials = (s: string) =>
    (s.replace(/<.*?>/g, '').replace(/["']/g, '').trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('') || '✉').toLocaleUpperCase('tr');
  function mailRow(m: any, recent: boolean) {
    const calendarItem = String(m.kind).includes('calendar');
    const sender = calendarItem ? t(SOURCES[m.kind] || 'Takvim') : (m.from || SOURCES[m.kind] || 'E-posta').replace(/<.*?>/g, '').replace(/"/g, '').trim();
    const when = m.date || m.at ? new Date(m.date || m.at) : null;
    const from = el('span', 'ws-mail-from', sender);
    from.translate = false;
    const text = el('span', 'ws-mail-text', el('strong', '', m.title || '(Konusuz)'), el('small', '', recent ? m.preview || SOURCES[m.kind] || '' : m.reason || m.preview || ''));
    text.translate = false;
    const b = el(
      'button',
      'ws-mail-row' + (recent && m.unread ? ' unread' : ''),
      el('span', 'ws-avatar', calendarItem ? icon('calendar') : initials(sender)),
      from,
      text,
      el('small', 'ws-time', when && !Number.isNaN(+when) ? (sameDay(when, new Date()) ? hm(when) : when.toLocaleDateString(loc(), { day: 'numeric', month: 'short' })) : ''),
    );
    b.type = 'button';
    b.title = 'Charles bu e-postayı anlatsın';
    b.onclick = () =>
      void (async () => {
        try {
          await api.workspaceMailOpen(m.id, recent ? m : undefined);
          d.showChat();
        } catch (err) {
          d.notice((err as Error).message);
        }
      })();
    return b;
  }
  async function loadMail() {
    const recent = mailMode === 'recent';
    mailTitle.textContent = recent ? 'Son e-postalar' : 'Önemli e-postalar';
    (mailAll.firstChild as HTMLElement).textContent = recent ? 'Önemlilere dön' : 'Tümünü gör';
    mailAll.classList.toggle('back', recent);
    try {
      if (recent) mailList.replaceChildren(el('p', 'ws-empty', 'E-postalar okunuyor…'));
      const rows: any[] = recent ? await api.workspaceMailRecent() : await api.workspaceMail();
      if (recent !== (mailMode === 'recent')) return;
      mailList.replaceChildren();
      mailBadge.hidden = recent || !rows.length;
      mailBadge.textContent = rows.length + ' yeni';
      for (const m of rows.slice(0, recent ? 6 : 4)) mailList.append(mailRow(m, recent));
      if (!rows.length)
        mailList.append(
          el(
            'p',
            'ws-empty',
            recent ? 'Bağlı hesaplarda e-posta bulunamadı.' : 'Önemli e-posta yok.',
          ),
        );
    } catch (err) {
      mailList.replaceChildren(el('p', 'ws-empty', (err as Error).message));
    }
  }

  // ── Message box ────────────────────────────────────────────────────────────
  const ask = el('form', 'ws-ask');
  const askAttach = iconButton('plus', 'Ekle ve araçlar', () => {
    d.showChat();
    window.setTimeout(() => document.getElementById('composer-plus')?.click(), 50);
  });
  const askInput = el('textarea');
  askInput.id = 'home-prompt';
  askInput.rows = 1;
  askInput.placeholder = 'Charles’a bir şey sor…';
  askInput.setAttribute('aria-label', 'Charles’a bir şey sor');
  const askModel = el('button', 'ws-model', el('span', '', 'Model'), icon('chevronDown'));
  askModel.type = 'button';
  askModel.onclick = () => {
    d.showChat();
    window.setTimeout(() => document.getElementById('model-button')?.click(), 50);
  };
  const askMic = iconButton('mic', 'Konuş', () => {
    d.showChat();
    window.setTimeout(() => document.getElementById('voice-mic')?.click(), 50);
  });
  const askLive = iconButton('wave', 'Sesli sohbet', () => {
    d.showChat();
    window.setTimeout(() => document.getElementById('voice-call')?.click(), 50);
  });
  const askSend = iconButton('arrowUp', 'Gönder', () => {}, 'ws-icon ws-send');
  askSend.type = 'submit';
  ask.append(askAttach, askInput, askModel, askMic, askLive, askSend);
  promptMath(askInput, ask);
  askInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    ask.requestSubmit();
  });
  ask.onsubmit = (e) => {
    e.preventDefault();
    const text = askInput.value.trim();
    if (!text) return;
    askInput.value = '';
    void d.ask(text, true);
  };
  const syncModel = () => {
    const label = document.getElementById('model-button')?.textContent?.trim() || 'Model';
    (askModel.firstChild as HTMLElement).textContent = label;
  };
  const modelButton = document.getElementById('model-button');
  if (modelButton) new MutationObserver(syncModel).observe(modelButton, { childList: true, characterData: true, subtree: true });
  syncModel();
  const askCard = el('section', 'ws-card ws-ask-card', ask);

  // ── Home Assistant (v0.7.2: home.ts — card + "Akıllı evi düzenle") ───────────
  const homeView = homeCard({ api, notice: d.notice, openSettings: d.openSettings });
  const home = homeView.element;
  const loadHome = (force = false) => homeView.load(force);
  // v0.9.14: the same cards in the island's Araçlar (the app window takes them back when it opens)
  const readPersonal = async () => {
    try {
      personal = await api.personalRead();
    } catch {}
    paintReminders();
    paintCalendar();
  };
  hub.cards = {
    reminders: { element: reminders, load: () => void readPersonal() },
    calendar: { element: calendar, load: () => void readPersonal().then(() => loadCalendar(true)) },
    mail: {
      element: mail,
      load: () => {
        mailMode = 'important';
        void loadMail();
      },
    },
    home: { element: home, load: () => void loadHome(true) },
  };

  // ── AI usage (remaining quota): rings like the island (5 hours and week) ──────────────
  const usageRefresh = iconButton('refresh', 'Yenile', () => void loadUsage(true));
  // v0.8.0: which AIs the card shows. By default every connected AI; the user can pick.
  const usagePick = iconButton('sliders', 'Gösterilecek yapay zekâlar', () => toggleUsageMenu());
  usagePick.setAttribute('aria-haspopup', 'true');
  usagePick.setAttribute('aria-expanded', 'false');
  const usage = cardShell('ws-usage', 'chart', 'AI kullanımı',usagePick, usageRefresh);
  const usageMenu = el('div', 'ws-usage-menu');
  usageMenu.hidden = true;
  usageMenu.setAttribute('role', 'group');
  const usageGrid = el('div', 'ws-usage-grid');
  const usageEmpty = el('p', 'ws-usage-empty', 'Gösterilecek yapay zekâ seçilmedi.');
  usageEmpty.hidden = true;
  usage.append(usageMenu, usageGrid, usageEmpty);
  let usageShow: string[] | null = null; // null: every connected AI
  let usageSigned = new Set<string>(['gpt']);
  const shown = (id: string) => (usageShow ? usageShow.includes(id) : id === 'gpt' || usageSigned.has(id));
  function paintUsageMenu() {
    usageMenu.replaceChildren();
    const all = el('label', 'ws-usage-opt ws-usage-all');
    const allBox = el('input') as HTMLInputElement;
    allBox.type = 'checkbox';
    allBox.checked = usageShow === null;
    allBox.onchange = () => void saveUsageShow(allBox.checked ? null : PROVIDERS.map(([id]) => id).filter(shown));
    all.append(allBox, el('span', '', 'Bağlı olanların hepsi (varsayılan)'));
    usageMenu.append(all);
    for (const [id, name, color] of PROVIDERS) {
      const row = el('label', 'ws-usage-opt');
      row.style.setProperty('--c', color);
      const box = el('input') as HTMLInputElement;
      box.type = 'checkbox';
      box.checked = shown(id);
      box.onchange = () => {
        const base = PROVIDERS.map(([p]) => p).filter(shown);
        void saveUsageShow(box.checked ? [...base, id] : base.filter((p) => p !== id));
      };
      const label = el('span', '', name);
      label.setAttribute('translate', 'no');
      const state = el('small', '', id === 'gpt' || usageSigned.has(id) ? 'Bağlı' : 'Bağlı değil');
      row.append(box, el('i', 'ws-prov-dot'), label, state);
      usageMenu.append(row);
    }
  }
  function toggleUsageMenu(open: boolean = !!usageMenu.hidden) {
    usageMenu.hidden = !open;
    usagePick.setAttribute('aria-expanded', String(open));
    usagePick.classList.toggle('on', open);
    if (!open) return;
    paintUsageMenu();
    // the connected accounts right now, so the ticks match what the card can show
    void Promise.resolve(api.providersStatus?.())
      .then((rows: any[]) => {
        if (!Array.isArray(rows)) return;
        usageSigned = new Set(rows.filter((r) => r.signedIn).map((r) => r.id));
        applyUsageShow();
        if (!usageMenu.hidden) paintUsageMenu();
      })
      .catch(() => {});
  }
  document.addEventListener('pointerdown', (e) => {
    if (!usageMenu.hidden && !usageMenu.contains(e.target as Node) && !usagePick.contains(e.target as Node)) toggleUsageMenu(false);
  });
  async function saveUsageShow(value: string[] | null) {
    const before = usageShow;
    usageShow = value;
    applyUsageShow();
    paintUsageMenu();
    try {
      await saveDash({ usageShow: value });
      void readUsage(false);
    } catch (e) {
      usageShow = before;
      applyUsageShow();
      paintUsageMenu();
      d.notice((e as Error).message);
    }
  }
  function applyUsageShow() {
    let any = false;
    for (const [id] of PROVIDERS) {
      const c = usageCols.get(id);
      if (!c) continue;
      c.col.hidden = !shown(id);
      any ||= !c.col.hidden;
    }
    usageEmpty.hidden = any;
  }
  const RING = 2 * Math.PI * 26;
  function ring(label: string) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML =
      '<circle class="track" cx="32" cy="32" r="26"/><circle class="value" cx="32" cy="32" r="26" transform="rotate(-90 32 32)" stroke-dasharray="' +
      RING.toFixed(1) +
      '" stroke-dashoffset="' +
      RING.toFixed(1) +
      '"/>';
    const box = el('div', 'ws-ring', svg, el('strong', 'ws-ring-pct', '—'), el('span', 'ws-ring-label', label), el('small', 'ws-ring-reset', ''));
    return box;
  }
  const usageCols = new Map<string, { col: HTMLElement; five: HTMLElement; week: HTMLElement; note: HTMLElement }>();
  for (const [id, name, color] of PROVIDERS) {
    const five = ring('5 saatlik');
    const week = ring('Haftalık');
    const note = el('small', 'ws-usage-note', '');
    const col = el('div', 'ws-usage-col', el('div', 'ws-prov', el('i', 'ws-prov-dot'), el('span', '', name)), el('div', 'ws-rings', five, week), note);
    col.style.setProperty('--c', color);
    col.dataset.provider = id;
    usageCols.set(id, { col, five, week, note });
    usageGrid.append(col);
  }
  function setRing(box: HTMLElement, w: any, label: string) {
    const value = box.querySelector('circle.value') as SVGCircleElement;
    const pct = box.querySelector('.ws-ring-pct')!;
    const reset = box.querySelector('.ws-ring-reset')!;
    box.querySelector('.ws-ring-label')!.textContent = label;
    if (!w) {
      value.setAttribute('stroke-dashoffset', RING.toFixed(1));
      pct.textContent = '—';
      reset.textContent = '';
      box.classList.add('empty');
      return;
    }
    const left = Math.max(0, Math.min(100, Math.round(w.remaining)));
    box.classList.remove('empty');
    box.classList.toggle('low', left <= 15);
    value.setAttribute('stroke-dashoffset', (RING * (1 - left / 100)).toFixed(1));
    pct.textContent = percent(left);
    const r = resetLabel(w.resetsAt);
    reset.textContent = r ? '↻ ' + r : w.idle ? 'Henüz başlamadı' : '';
  }
  // v0.7.7: the refresh arrow turns while the quotas are read (at least one full turn)
  let usageRuns = 0;
  async function loadUsage(force = false) {
    const started = Date.now();
    if (force) {
      usageRuns++;
      usageRefresh.classList.add('spinning');
      usageRefresh.setAttribute('aria-busy', 'true');
      usageRefresh.title = 'Yenileniyor…';
    }
    try {
      await readUsage(force);
    } finally {
      if (force) {
        await new Promise((r) => window.setTimeout(r, Math.max(0, 800 - (Date.now() - started))));
        if (--usageRuns <= 0) {
          usageRuns = 0;
          // stop at the end of a turn, so the arrow does not jump back
          let done = false;
          const stop = () => {
            if (done || usageRuns) return;
            done = true;
            usageRefresh.classList.remove('spinning');
            usageRefresh.removeAttribute('aria-busy');
            usageRefresh.title = 'Yenile';
          };
          usageRefresh.addEventListener('animationiteration', stop, { once: true });
          window.setTimeout(stop, 1000);
        }
      }
    }
  }
  async function readUsage(force: boolean) {
    let status: any[] = [];
    try {
      status = await api.providersStatus();
    } catch {}
    const signed = new Set(status.filter((s) => s.signedIn).map((s) => s.id));
    if (status.length) usageSigned = signed;
    applyUsageShow();
    if (!usageMenu.hidden) paintUsageMenu();
    await Promise.all(
      PROVIDERS.filter(([id]) => shown(id)).map(async ([id]) => {
        const c = usageCols.get(id)!;
        if (id !== 'gpt' && !signed.has(id)) {
          c.col.classList.add('off');
          c.five.hidden = false;
          setRing(c.five, null, '5 saatlik');
          setRing(c.week, null, 'Haftalık');
          c.note.textContent = 'Bağlı değil';
          return;
        }
        if (id === 'gemini' && !c.col.dataset.loaded) c.note.textContent = 'Okunuyor…';
        try {
          const u = await api.usageRead(force, id);
          publishUsage(id, u);
          c.col.dataset.loaded = '1';
          c.col.classList.toggle('off', !u.fiveHour && !u.weekly);
          c.five.hidden = !!u.missingWindows?.includes('fiveHour');
          // EVREN has one window (daily tokens): its weekly ring is never shown.
          c.week.hidden = !!u.missingWindows?.includes('weekly');
          setRing(c.five, u.fiveHour, u.labels?.fiveHour || '5 saatlik');
          setRing(c.week, u.weekly, u.labels?.weekly || 'Haftalık');
          c.note.textContent =
            !u.fiveHour && !u.weekly
              ? usageNote(u.unavailable, 'Bilgi yok')
              : u.stale
                ? 'Son bilinen değer'
                : u.note || '';
        } catch (err) {
          c.col.classList.add('off');
          c.note.textContent = usageNote((err as Error).message, 'Bilgi yok');
        }
      }),
    );
  }

  // ── v0.7.7: customizable page ──────────────────────────────────────────────
  const saveDash = async (patch: any) => {
    const v = await api.workspaceDash(patch);
    dash = v;
    return v;
  };
  const extra = { api, notice: d.notice, ask: d.ask, save: saveDash };
  const commands = commandsCard(extra);
  const notes = notesCard(extra);
  const sysUsage = systemUsageCard(extra);
  const sysInfo = systemInfoCard(extra);
  const modules = modulesCard({ api, notice: d.notice, openSettings: d.openSettings, save: saveDash });

  // ── v0.9.14: Renk seçici, Zamanlayıcı, Dosyalar and Hava durumu ─────────────
  // The colour picker, the timer, the converter and the sender are the island's own (one of
  // each, src/island/tools-hub.ts): these cards show them while the app window is open.
  const toolSlot = () => el('span', 'ws-tool-slot');
  const colorsSlot = toolSlot(), timerSlot = toolSlot();
  const colorsCard = cardShell('ws-colors ws-tools13', 'pipette', 'Renk seçici', colorsSlot);
  const colorsBody = el('div', 'ws-tool-body');
  colorsCard.append(colorsBody);
  const timerCard = cardShell('ws-timer ws-tools13', 'timer', 'Zamanlayıcı', timerSlot);
  const timerBody = el('div', 'ws-tool-body');
  timerCard.append(timerBody);
  const filesSeg = el('div', 'h13-seg ws-files-seg');
  const filesTools = toolSlot();
  const filesCard = cardShell('ws-files ws-tools13', 'folder', 'Dosyalar', filesTools, filesSeg);
  const filesBody = el('div', 'ws-tool-body');
  filesCard.append(filesBody);
  let filesSub: FilesSub = 'convert';
  let shareClose: (() => void) | null = null;
  const segB = (sub: FilesSub, text: string) => {
    const b = el('button', 'h13-seg-btn', text);
    b.type = 'button';
    b.onclick = () => (sub === 'share' ? hub.share?.open() : showFiles('convert'));
    b.dataset.sub = sub;
    return b;
  };
  filesSeg.append(segB('convert', 'Dönüştür'), segB('share', 'Gönder'));
  function showFiles(sub: FilesSub, onClose?: () => void) {
    if (sub !== 'share' && shareClose) {
      const done = shareClose;
      shareClose = null;
      done();
    }
    if (onClose) shareClose = onClose;
    filesSub = sub;
    for (const b of filesSeg.querySelectorAll<HTMLElement>('.h13-seg-btn')) b.classList.toggle('on', b.dataset.sub === sub);
    const part = sub === 'share' ? hub.share : hub.converter;
    if (part) filesBody.replaceChildren(part.root);
    filesTools.replaceChildren(...(sub === 'share' && hub.share ? [hub.share.receive] : []));
  }
  const weatherCard = cardShell('ws-weather ws-tools13', 'thermo', 'Hava durumu');
  const wsWeather = weatherView(api, () => document.getElementById('weather-idle')?.click());
  weatherCard.append(wsWeather.root);
  /** The shared tools move into their cards (the app window is open and the card is on it). */
  function mountTools() {
    if (!visible) return;
    if (placed('colors') && hub.color) {
      colorsBody.replaceChildren(hub.color.root);
      colorsSlot.replaceChildren(hub.color.action);
    }
    if (placed('timer') && hub.timer) {
      timerBody.replaceChildren(hub.timer.root);
      timerSlot.replaceChildren(hub.timer.tabs);
      hub.timer.open();
    }
    if (placed('files')) showFiles(filesSub);
    hub.filesHost = (sub, onClose) => {
      if (!visible || !placed('files')) return false;
      showFiles(sub, onClose);
      return true;
    };
  }
  function releaseTools() {
    hub.filesHost = null;
    if (shareClose) {
      const done = shareClose;
      shareClose = null;
      done();
    }
  }
  let dash: any = null;
  const editor = dashEditor({
    root,
    cols: [colA, colB],
    top: { element: top, ids: ['ask'] },
    defaults: DEFAULT_LAYOUT,
    cards: [
      { id: 'music', title: 'Spotify', text: 'Çalan parça ve oynatma tuşları', icon: 'music', element: music },
      { id: 'reminders', title: 'Hatırlatıcılar', text: 'Yaklaşan hatırlatıcılar, hızlı ekleme', icon: 'checklist', element: reminders },
      { id: 'calendar', title: 'Takvim', text: 'Ay görünümü ve günün etkinlikleri', icon: 'calendar', element: calendar, placed: (v) => v && visible && void loadCalendar() },
      { id: 'mail', title: 'Önemli e-postalar', text: 'Charles’ın önemli bulduğu e-postalar', icon: 'mail', element: mail, placed: (v) => v && visible && void loadMail() },
      { id: 'ask', title: 'Mesaj kutusu', text: 'Charles’a buradan hızlıca yaz', icon: 'chat', element: askCard },
      { id: 'home', title: 'Akıllı ev', text: 'Home Assistant cihazları', icon: 'home', element: home, placed: (v) => v && visible && void loadHome() },
      { id: 'usage', title: 'AI kullanımı',text: 'Bağlı yapay zekâların kalan kullanım hakları', icon: 'chart', element: usage, placed: (v) => v && visible && void loadUsage() },
      { id: 'commands', title: 'Hızlı komutlar', text: 'Tek tıkla Charles’a gönderilen hazır mesajlar', icon: 'bolt', element: commands.element },
      { id: 'notes', title: 'Notlar', text: 'Kendiliğinden kaydedilen not defteri', icon: 'pencil', element: notes.element },
      { id: 'sysusage', title: 'Sistem kullanımı', text: 'İşlemci, bellek ve disk doluluğu', icon: 'bolt', element: sysUsage.element, placed: (v) => (v && visible ? sysUsage.start() : sysUsage.stop()) },
      { id: 'sysinfo', title: 'Sistem bilgileri', text: 'Windows sürümü, işlemci, bellek, ekran', icon: 'window', element: sysInfo.element, placed: (v) => v && visible && void sysInfo.load() },
      { id: 'modules', title: 'Modüller', text: 'Yüklü modüllerin, hızlı açma tuşlarıyla', icon: 'puzzle', element: modules.element, placed: (v) => v && visible && void modules.load() },
      { id: 'colors', title: 'Renk seçici', text: 'Ekrandan renk al, HEX · RGB · HSL olarak kopyala', icon: 'pipette', element: colorsCard, placed: (v) => v && mountTools() },
      { id: 'timer', title: 'Zamanlayıcı', text: 'Odak modu, mola, geri sayım ve kronometre', icon: 'timer', element: timerCard, placed: (v) => v && mountTools() },
      { id: 'files', title: 'Dosyalar', text: 'Dosya dönüştür veya yakındaki cihaza gönder', icon: 'folder', element: filesCard, placed: (v) => v && mountTools() },
      { id: 'weather', title: 'Hava durumu', text: 'Şimdi, saatlik tahmin ve 5 gün', icon: 'thermo', element: weatherCard, placed: (v) => v && visible && wsWeather.load() },
    ],
    save: async (cols) => {
      try {
        await saveDash({ cols });
      } catch (e) {
        d.notice((e as Error).message);
      }
    },
    editing: (v) => d.editing?.(v),
  });
  // until the saved layout is read: the classic page (new cards are not on it)
  editor.set(DEFAULT_LAYOUT);
  async function loadDash() {
    try {
      dash = await api.workspaceDash();
    } catch {}
    if (dash?.cols) editor.set(dash.cols);
    usageShow = Array.isArray(dash?.usageShow) ? dash.usageShow : null;
    applyUsageShow();
    commands.set(dash);
    notes.set(dash);
    modules.set(dash);
  }
  const placed = (id: string) => editor.placed(id);

  async function loadAll(force = false) {
    try {
      personal = await api.personalRead();
    } catch {}
    paintReminders();
    paintCalendar();
    if (placed('mail')) void loadMail();
    if (placed('home')) void loadHome(force);
    if (placed('usage')) void loadUsage(force);
    if (placed('sysinfo')) void sysInfo.load();
    if (placed('modules')) void modules.load();
    if (placed('calendar') || placed('reminders')) await loadCalendar(force);
  }

  return {
    element: root,
    show() {
      visible = true;
      // the cards the island borrowed for Araçlar come back to their columns
      editor.set(editor.layout());
      void loadDash().then(() => {
        if (visible && placed('sysusage')) sysUsage.start();
      });
      void loadAll();
      window.setTimeout(() => {
        mountTools();
        if (placed('weather')) wsWeather.load();
      }, 0);
      timers.push(window.setInterval(() => visible && placed('weather') && wsWeather.load(), 30 * 60000));
      timers.push(window.setInterval(() => visible && tick(), 1000));
      timers.push(window.setInterval(() => visible && placed('mail') && void loadMail(), 30000));
      timers.push(window.setInterval(() => visible && void loadAll(), 300000));
      window.setTimeout(() => placed('ask') && askInput.focus(), 80);
    },
    hide() {
      visible = false;
      releaseTools();
      sysUsage.stop();
      void notes.flush();
      editor.setEditing(false);
      for (const t of timers.splice(0)) window.clearInterval(t);
    },
    refresh: () => loadAll(true),
    setEditing: (v: boolean) => editor.setEditing(v),
    isEditing: () => editor.isEditing(),
  };
}
