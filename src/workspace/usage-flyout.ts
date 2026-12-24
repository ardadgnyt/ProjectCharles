// v1.2.6: Sidebar "AI Kullanım" toggle button + upward-opening list-style "AI Kalan Kullanım Hakkı" panel.
import { el, icon, iconButton } from './icons';
import { publishUsage } from '../island/usage-feed';
import { percent } from '../settings/time-units';
import { t, uiLanguage } from '../settings/i18n';
import { locale } from '../settings/weekly-model';

const PROVIDERS: [string, string, string][] = [
  ['gpt', 'Codex', '#f2f2f5'],
  ['claude', 'Claude', '#e8a27c'],
  ['gemini', 'Antigravity', '#a8c7fa'],
  ['cursor', 'Cursor', '#3fd8c8'],
  ['abacus', 'Abacus AI', '#b9a6ff'],
  ['evren', 'EVREN', '#E30A17'],
  ['copilot', 'GitHub Copilot', '#A3E635'],
];

function formatTokens(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const digits = String(raw).replace(/[^\d]/g, '');
  if (!digits) return '';
  const n = Number(digits);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString(locale(uiLanguage())) + ' ' + t('token');
}

function extractTokenText(u: any): string {
  if (u?.credits) return formatTokens(u.credits);
  const note = String(u?.note || u?.unavailable || '');
  const m = /token[^0-9]*([\d.,]+)/i.exec(note) || /([\d.,]+)\s*token/i.exec(note);
  return m ? formatTokens(m[1]) : '';
}

function formatUsageLine(id: string, u: any): { text: string; ok: boolean; low: boolean } {
  if (!u || typeof u !== 'object') return { text: t('Veri Alınamadı'), ok: false, low: false };
  const pctOf = (w: any) => (w && Number.isFinite(Number(w.remaining)) ? Math.max(0, Math.min(100, Math.round(Number(w.remaining)))) : null);
  const five = u.missingWindows?.includes('fiveHour') ? null : pctOf(u.fiveHour);
  const week = u.missingWindows?.includes('weekly') ? null : pctOf(u.weekly);
  const tokenText = extractTokenText(u);

  // Token-based providers (e.g. EVREN): labelled percentage + token count
  if (id === 'evren' || (tokenText && week === null)) {
    const parts: string[] = [];
    if (five !== null) {
      const label = t(tokenText ? 'Günlük' : u.labels?.fiveHour || 'Günlük token');
      parts.push(`${label} ${percent(five)}`);
    }
    if (tokenText) parts.push(five === null ? `${t('Günlük')} ${tokenText}` : tokenText);
    if (!parts.length) return { text: t('Veri Alınamadı'), ok: false, low: false };
    return { text: parts.join(' · '), ok: true, low: five !== null && five <= 15 };
  }

  const parts: string[] = [];
  if (week !== null) parts.push(`${t(u.labels?.weekly || 'Haftalık')} ${percent(week)}`);
  if (five !== null) parts.push(`${t(u.labels?.fiveHour || '5 Saatlik')} ${percent(five)}`);
  if (!parts.length) return { text: t('Veri Alınamadı'), ok: false, low: false };
  const low = (week !== null && week <= 15) || (five !== null && five <= 15);
  return { text: parts.join(' · '), ok: true, low };
}

export function sidebarUsageFlyout(api: any) {
  const btnLabel = el('span', '', t('AI Kullanım'));
  const button = el('button', 'ws-settings ws-usage-btn', icon('chart'), btnLabel);
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');

  const refreshBtn = iconButton('refresh', 'Yenile', () => void load(true), 'ws-icon ws-usage-refresh');
  const titleEl = el('span', 'ws-usage-flyout-title', t('AI Kalan Kullanım Hakkı'));
  const head = el('div', 'ws-usage-flyout-head', titleEl, refreshBtn);
  const list = el('ul', 'ws-usage-flyout-list');
  const empty = el('p', 'ws-usage-flyout-empty', t('Bağlı yapay zekâ hesabı bulunamadı.'));
  empty.hidden = true;
  const panel = el('section', 'ws-usage-flyout', head, list, empty);
  panel.hidden = true;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', t('AI Kalan Kullanım Hakkı'));

  const rows = new Map<string, { li: HTMLLIElement; val: HTMLElement }>();
  const lastData = new Map<string, { status: 'idle' | 'loading' | 'ready' | 'error'; data?: any }>();
  for (const [id, name, color] of PROVIDERS) {
    const dot = el('i', 'ws-usage-dot');
    dot.style.background = color;
    const label = el('span', 'ws-usage-name', name);
    label.setAttribute('translate', 'no');
    const val = el('span', 'ws-usage-val', '—');
    val.setAttribute('translate', 'no');
    const li = el('li', 'ws-usage-row', el('span', 'ws-usage-prov', dot, label), val);
    li.dataset.provider = id;
    li.hidden = id !== 'gpt';
    rows.set(id, { li, val });
    lastData.set(id, { status: 'idle' });
    list.append(li);
  }

  function renderRow(id: string) {
    const r = rows.get(id);
    const state = lastData.get(id);
    if (!r || !state) return;
    if (state.status === 'loading') {
      r.val.textContent = t('Okunuyor…');
      r.li.classList.remove('is-off', 'is-low');
      return;
    }
    if (state.status === 'error') {
      r.val.textContent = t('Veri Alınamadı');
      r.li.classList.add('is-off');
      r.li.classList.remove('is-low');
      return;
    }
    if (state.status === 'ready') {
      const formatted = formatUsageLine(id, state.data);
      r.val.textContent = formatted.text;
      r.li.classList.toggle('is-off', !formatted.ok);
      r.li.classList.toggle('is-low', formatted.low);
      return;
    }
    r.val.textContent = '—';
  }

  function renderLanguage() {
    btnLabel.textContent = t('AI Kullanım');
    titleEl.textContent = t('AI Kalan Kullanım Hakkı');
    panel.setAttribute('aria-label', t('AI Kalan Kullanım Hakkı'));
    refreshBtn.setAttribute('aria-label', t('Yenile'));
    refreshBtn.title = t('Yenile');
    empty.textContent = t('Bağlı yapay zekâ hesabı bulunamadı.');
    for (const [id] of PROVIDERS) renderRow(id);
  }

  let openState = false;
  let lastLoaded = 0;
  let loading = false;

  function place() {
    const rect = button.getBoundingClientRect();
    const width = Math.max(216, Math.round(rect.width));
    const left = Math.max(8, Math.min(Math.round(rect.left), Math.max(8, window.innerWidth - width - 8)));
    const bottom = Math.max(12, Math.round(window.innerHeight - rect.top + 6));
    const maxHeight = Math.max(160, Math.round(rect.top - 18));
    panel.style.left = left + 'px';
    panel.style.bottom = bottom + 'px';
    panel.style.width = width + 'px';
    panel.style.maxHeight = maxHeight + 'px';
  }

  function open() {
    if (!openState) {
      openState = true;
      panel.hidden = false;
      button.classList.add('on');
      button.setAttribute('aria-expanded', 'true');
    }
    place();
    if (!loading && Date.now() - lastLoaded > 30000) void load(false);
  }

  function close() {
    if (!openState) return;
    openState = false;
    panel.hidden = true;
    button.classList.remove('on');
    button.setAttribute('aria-expanded', 'false');
  }

  async function load(force = false) {
    if (loading && !force) return;
    loading = true;
    if (force) refreshBtn.classList.add('spinning');
    try {
      let status: any[] = [];
      try {
        status = (await api.providersStatus?.()) || [];
      } catch {}
      const signed = new Set(status.filter((s) => s.signedIn).map((s) => s.id));
      const activeIds = PROVIDERS.map(([id]) => id).filter((id) => id === 'gpt' || signed.has(id));
      let visibleCount = 0;
      for (const [id] of PROVIDERS) {
        const r = rows.get(id)!;
        const show = activeIds.includes(id);
        r.li.hidden = !show;
        if (show) visibleCount++;
      }
      empty.hidden = visibleCount > 0;
      await Promise.all(
        activeIds.map(async (id) => {
          const r = rows.get(id)!;
          if (!r.li.dataset.loaded) {
            lastData.set(id, { status: 'loading' });
            renderRow(id);
          }
          try {
            const u = await api.usageRead(force, id);
            publishUsage(id, u);
            r.li.dataset.loaded = '1';
            lastData.set(id, { status: 'ready', data: u });
            renderRow(id);
          } catch {
            lastData.set(id, { status: 'error' });
            renderRow(id);
          }
        }),
      );
      lastLoaded = Date.now();
    } finally {
      loading = false;
      refreshBtn.classList.remove('spinning');
    }
  }

  button.addEventListener('click', () => (openState ? close() : open()));
  document.addEventListener('charles-language', renderLanguage);
  window.addEventListener('resize', () => {
    if (openState) place();
  });

  return { button, panel, close };
}
