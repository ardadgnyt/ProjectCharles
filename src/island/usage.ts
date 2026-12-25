import { t } from '../settings/i18n';
import { shortMinutes, percent } from '../settings/time-units';
import { verifiedBlocked, limitErrorLasts } from './quota-state';
import { onUsage, publishUsage, sameReset } from './usage-feed';
import { providerOf as modelProvider } from '../chat/capabilities';
// Remaining-quota gauges on the compact island.
//
// The gauges always describe the provider behind the model currently selected in the
// composer (which follows the "main AI" setting when that changes). Every request carries
// that provider explicitly, and a sequence number drops answers that arrive after the
// user has already switched, so a slow Codex read can never overwrite a Gemini/Claude view.
type Provider = 'gpt' | 'gemini' | 'claude' | 'cursor' | 'abacus' | 'evren' | 'copilot' | 'local';

const NAMES: Record<Provider, string> = {
  gpt: 'Codex',
  gemini: 'Antigravity',
  claude: 'Claude',
  cursor: 'Cursor',
  abacus: 'Abacus AI',
  evren: 'EVREN',
  copilot: 'GitHub Copilot',
  local: 'Local', // v1.2.4: on this computer, no allowance
};
// Codex quota is cheap to read from the running app-server; Claude is one HTTPS call.
// Gemini, Claude, Cursor, EVREN and Copilot refresh periodically while visible (and slower when hidden).
export const PERIODIC: Partial<Record<Provider, number>> = {
  gpt: 60000,
  gemini: 300000,
  claude: 300000,
  cursor: 300000,
  evren: 300000,
  copilot: 300000,
};
// v1.0.0 (perffix P6): while no gauge is on screen the periodic read waits this long (the installed
// app made 633 slow Codex reads a day, one a minute, mostly with nothing showing them). A low-quota
// notice can then come up to this much later; it still comes from that read.
export const HIDDEN_READ_MS = 600000;
// v1.3.0: one long answer with subagents can use up the last tenth of an allowance within minutes:
// while the AI works, its quota is read at least this often, on screen or not.
export const WORKING_READ_MS = 120000;
/** v1.0.0 (perffix P6): the wait before the next periodic quota read; undefined: none. */
export function quotaReadDelay(base: number | undefined, shown: boolean, working = false): number | undefined {
  if (!base) return undefined;
  if (working) return Math.min(base, WORKING_READ_MS);
  return shown ? base : Math.max(base, HIDDEN_READ_MS);
}
/** v1.0.0 (perffix P6): a gauge has just come on screen: read now (0) when the last read is older
 *  than the visible interval, else wait for the rest of it. */
export function quotaReadOnShow(base: number | undefined, sinceRead: number): number | undefined {
  if (!base) return undefined;
  return sinceRead >= base ? 0 : base - sinceRead;
}
const MANUAL_REFRESH: Provider[] = ['gemini', 'claude', 'cursor', 'evren', 'copilot'];

export const COLORS: Record<Provider, string> = {
  gpt: '#f2f2f5',
  gemini: '#a8c7fa',
  claude: '#e8a27c',
  cursor: '#3fd8c8', // v0.7.0: turquoise
  abacus: '#b9a6ff', // v0.8.0
  evren: '#E30A17', // v0.9.6: red
  // v0.9.27: the colours the user chose
  copilot: '#A3E635',
  local: '#8b7bff', // v1.2.4
};
const REFRESH_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 6.4A5.3 5.3 0 1 0 13 10"/><path d="M13.4 2.8v3.8H9.6"/></svg>';

// "2sa 10dk", "45 dk", "3g 4sa" — short time until a usage window resets, in the UI language
// (v0.9.10: it was Turkish in every language).
export function resetLabel(resetsAt: number | null | undefined, now = Date.now()) {
  if (!resetsAt) return '';
  return shortMinutes((resetsAt * 1000 - now) / 60000);
}

/** Formats the `updatedAt` timestamp so stale or cached quota readings always show when they were measured. */
export function updatedLabel(updatedAt: number | null | undefined, stale = false): string {
  const hasTime = typeof updatedAt === 'number' && Number.isFinite(updatedAt) && updatedAt > 1e11;
  let time = '';
  if (hasTime) {
    const lang =
      typeof document !== 'undefined' && document.documentElement?.lang
        ? document.documentElement.lang
        : 'tr-TR';
    try {
      time = new Date(updatedAt).toLocaleTimeString(lang === 'tr' ? 'tr-TR' : lang, {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {}
  }
  if (stale) return time ? t('Son bilinen değer') + ' · ' + time : t('Son bilinen değer');
  return time;
}

// Kota bekçisi (v0.5.3): called when less than 10 % is left.
// v0.9.26: once per reading, with every window that just went low: the 5-hour and the weekly
// window dropping in the same reading make one notice, not two in a row (user bug2).
export type LowWindow = { window: 'fiveHour' | 'weekly'; remaining: number; resetsAt: number | null };
export type LowQuota = {
  provider: Provider;
  name: string;
  windows: LowWindow[];
};
export const LOW_QUOTA = 10;
/** v1.3.0: nearly used up: said once more, even where the first notice was already shown. */
export const CRITICAL_QUOTA = 3;
/** v1.3.0: the open chat; working: the AI whose quota was read is answering in it now. */
export type QuotaChat = { id: string; working: boolean };

const WARNED_KEY = 'charles-low-quota-warned';
const WARNED_NO_RESET_MS = 12 * 3600 * 1000;
/**
 * v0.9.26: the windows already warned about, kept across a restart (a reopened Charles used to warn
 * again about the same window). A key carries its reset time and is dropped once that has passed.
 */
export function loadWarned(now = Date.now(), storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null) {
  const out = new Set<string>();
  try {
    const list = JSON.parse(storage?.getItem(WARNED_KEY) || '[]');
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || typeof e.id !== 'string') continue;
      const reset = Number(e.id.split('|')[2]) || 0;
      if (reset ? reset * 1000 > now : now - Number(e.at || 0) < WARNED_NO_RESET_MS) out.add(e.id);
    }
  } catch {}
  return out;
}
export function saveWarned(warned: Set<string>, now = Date.now(), storage: Pick<Storage, 'setItem'> | null = globalThis.localStorage ?? null) {
  try {
    storage?.setItem(WARNED_KEY, JSON.stringify([...warned].slice(-40).map((id) => ({ id, at: now }))));
  } catch {}
}

/** v0.9.26: the notice in the interface language: one line per window, its own value and reset. */
export function lowQuotaText(q: LowQuota, alternatives: number, now = Date.now()) {
  const lines = q.windows.map((w) => {
    const reset = resetLabel(w.resetsAt, now);
    return (
      '- ' +
      t(w.window === 'fiveHour' ? '5 saatlik kullanım hakkı' : 'Haftalık kullanım hakkı') +
      ': ' +
      t('{pct} kaldı').replace('{pct}', '**' + percent(Math.round(w.remaining)) + '**') +
      (reset ? ' · ' + t('{time} sonra yenilenir').replace('{time}', reset) : '')
    );
  });
  return (
    t('{name} kullanım hakkın azaldı.').replace('{name}', '**' + q.name + '**') +
    '\n\n' +
    lines.join('\n') +
    '\n\n' +
    (alternatives
      ? t('Kesilmeden devam etmek için başka bir yapay zekâya geçelim mi?')
      : t('Bağlı başka bir yapay zekâ yok; Ayarlar’daki AI Modelleri sayfasından ekleyebilirsin.'))
  );
}

// Keys of low windows not warned yet; the key includes the reset time, so the next
// window warns again after a reset.
// v1.3.0: provider|window|reset|level|chat. A window used to warn once and in one chat only: a new
// chat started on an AI that was already low heard nothing until the allowance ran out in the middle
// of its work (user report 2026-12-25). Now each chat the AI works in is told once, and once more
// when CRITICAL_QUOTA is reached. Merely opening another chat still repeats nothing.
export function lowWindows(v: any, warned: Set<string>, provider: string, now = Date.now(), chat: QuotaChat = { id: '', working: false }) {
  const out: { window: 'fiveHour' | 'weekly'; remaining: number; resetsAt: number | null }[] = [];
  if (v?.paid) return out;
  for (const key of ['fiveHour', 'weekly'] as const) {
    const w = v?.[key];
    if (typeof w?.remaining !== 'number' || w.remaining >= LOW_QUOTA) continue;
    if (w.resetsAt && w.resetsAt * 1000 <= now) continue;
    const level = w.remaining <= CRITICAL_QUOTA ? 'critical' : '';
    const id = [provider, key, w.resetsAt || '', level, chat.id].join('|');
    // v1.2.3: one warning per window, also when its reset time moved by some seconds since
    const seen = [...warned].some((k) => {
      const [p, win, reset, was = '', where = ''] = k.split('|');
      return (
        p === provider &&
        win === key &&
        sameReset(Number(reset) || null, w.resetsAt) &&
        (!level || was === level) &&
        (!chat.working || where === chat.id)
      );
    });
    if (seen) continue;
    warned.add(id);
    out.push({ window: key, remaining: w.remaining, resetsAt: w.resetsAt ?? null });
  }
  return out;
}

export function usageUI(
  api: any,
  onLimit: (v: boolean, celebrate?: boolean) => void,
  /** false: a second reading did not confirm it, so this notice was not given */
  onLow: (v: LowQuota) => void | Promise<boolean> = () => {},
  chatNow: (provider: string) => QuotaChat = () => ({ id: '', working: false }),
) {
  const weather = document.getElementById('weather-idle')!;
  const panel = document.createElement('section');
  panel.id = 'usage-weather';
  weather.before(panel);
  // v0.5: the weather line sits on the right above Spotify (styles: body.compact
  // #weather-idle); the left side is only quota. It stays a direct child of the header.
  // Header: coloured dot, provider name, plan badge, refresh button.
  const title = document.createElement('div');
  title.className = 'usage-title';
  const dot = document.createElement('span');
  dot.className = 'usage-dot';
  const titleText = document.createElement('span');
  titleText.className = 'usage-name';
  const plan = document.createElement('span');
  plan.className = 'usage-extra';
  title.append(dot, titleText, plan);
  panel.append(title);
  const gauges = document.createElement('div');
  gauges.className = 'usage-gauges';
  panel.append(gauges);
  for (const [id, label] of [
    ['fiveHour', '5 saat'],
    ['weekly', 'Haftalık'],
  ]) {
    const g = document.createElement('div');
    g.className = 'usage-gauge';
    g.dataset.window = id;
    g.innerHTML =
      '<svg viewBox="0 0 40 40" aria-hidden="true"><path class="gauge-track" d="M20 3a17 17 0 1 1 0 34a17 17 0 1 1 0-34"/><path class="gauge-fill" pathLength="100" d="M20 3a17 17 0 1 1 0 34a17 17 0 1 1 0-34"/></svg><strong>—</strong><small class="usage-label">' +
      label +
      '</small><small class="usage-reset"></small>';
    gauges.append(g);
  }
  const credit = document.createElement('div');
  credit.id = 'usage-credits';
  panel.append(credit);
  const renew = document.createElement('button');
  renew.id = 'usage-refresh';
  renew.type = 'button';
  renew.innerHTML = REFRESH_ICON;
  renew.hidden = true;
  title.append(renew);
  renew.onclick = () => void refresh(true);

  const selected = document.getElementById('model') as HTMLSelectElement;
  const lastValue = new Map<Provider, any>();
  // v0.9.16: "limit" errors from an AI's own answers, per AI, with the time they stop counting
  const limitErrors = new Map<Provider, number>();
  const warned = loadWarned();
  // v1.3.0: a team ("charles:…") shows the quota of its lead agent's provider
  const providerOf = (value: string) => modelProvider(value) as Provider;
  let provider: Provider = providerOf(selected.value);
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRead = 0;

  function resets(v: any) {
    for (const key of ['fiveHour', 'weekly'])
      panel.querySelector('[data-window="' + key + '"] .usage-reset')!.textContent = resetLabel(
        v?.[key]?.resetsAt,
      );
  }

  function paint(v: any) {
    resets(v);
    const name = NAMES[provider];
    titleText.textContent = name;
    panel.dataset.provider = provider;
    panel.style.setProperty('--provider', COLORS[provider]);
    // Header extra: Codex shows its extra credit balance here (it used to sit cramped at
    // the bottom edge). Other providers show nothing next to the name.
    const extra = provider === 'gpt' && !v?.unavailable ? 'kredi ' + (v?.credits ?? '—') : '';
    plan.textContent = extra;
    plan.hidden = !extra;
    panel.classList.toggle('stale', !!v?.stale);
    panel.dataset.updatedAt = v?.updatedAt ? String(v.updatedAt) : '';
    renew.hidden = !MANUAL_REFRESH.includes(provider);
    renew.setAttribute('aria-label', name + ' kotasını yenile');
    renew.dataset.tip = name + ' kotasını yenile';
    for (const key of ['fiveHour', 'weekly']) {
      const g = panel.querySelector<HTMLElement>('[data-window="' + key + '"]')!;
      g.hidden = !!v?.missingWindows?.includes(key);
      // v0.7.0: Cursor names its windows itself (Auto / Aylık)
      g.querySelector('.usage-label')!.textContent = t(
        v?.labels?.[key] || (key === 'fiveHour' ? '5 saat' : 'Haftalık'),
      );
      const remaining = v?.[key]?.remaining;
      g.querySelector('strong')!.textContent =
        typeof remaining === 'number' ? Math.round(remaining) + '%' : '—';
      (g.querySelector('.gauge-fill') as SVGElement).style.strokeDasharray =
        (remaining ?? 0) + ' 100';
      g.style.setProperty('--remaining', (remaining ?? 0) + '%');
      g.classList.toggle('empty', remaining === 0);
      g.classList.toggle('low', typeof remaining === 'number' && remaining > 0 && remaining <= 15);
      g.setAttribute(
        'aria-label',
        (key === 'fiveHour' ? '5 saatlik' : 'Haftalık') +
          ' ' +
          name +
          ' kalan kullanım: ' +
          (typeof remaining === 'number' ? remaining + '%' : 'veri alınamadı'),
      );
    }
    if (v && !v.unavailable && !v.stale) {
      const before = new Set(warned);
      const low = lowWindows(v, warned, provider, Date.now(), chatNow(provider));
      if (low.length) {
        saveWarned(warned);
        const added = [...warned].filter((id) => !before.has(id));
        void Promise.resolve(onLow({ provider, name, windows: low })).then((given) => {
          if (given !== false) return;
          for (const id of added) warned.delete(id);
          saveWarned(warned);
        });
      }
    }
    gauges.hidden = !!v?.unavailable;
    // v1.0.3: do not show a hover tooltip with the quota fetch timestamp on the usage panel
    const tipText = v?.note ? t(v.note) : '';
    if (tipText) panel.dataset.tip = tipText;
    else delete panel.dataset.tip;
    credit.textContent = v?.unavailable || (v?.stale ? updatedLabel(v?.updatedAt, true) : '');
    credit.hidden = !credit.textContent;
    judge(v, true);
  }

  // The one place that decides the "limit reached" look, always for the AI in use.
  function judge(v: any, celebrate: boolean) {
    const verified = verifiedBlocked(v);
    if (verified === false) limitErrors.delete(provider);
    const errorUntil = limitErrors.get(provider) || 0;
    onLimit(verified === true || Date.now() < errorUntil, celebrate && verified === false);
  }

  let dueAt = Infinity;
  function schedule(delay: number | undefined) {
    clearTimeout(timer);
    dueAt = delay ? Date.now() + delay : Infinity;
    if (delay) timer = setTimeout(() => void refresh(true), delay);
  }

  // v1.0.0 (perffix P6): is a quota gauge on screen? The island's (this panel, on the shelf) or the
  // app window's "AI kullanımı" card. Each is watched by a ResizeObserver (0 x 0 while not shown),
  // so coming on screen is noticed at once without polling.
  let shownBefore = false;
  const watched = new WeakSet<Element>();
  const gaugeShown = () => {
    const card = document.querySelector('.ws-usage');
    if (card && !watched.has(card)) {
      watched.add(card);
      sight.observe(card);
    }
    return (
      document.visibilityState === 'visible' &&
      (panel.getClientRects().length > 0 || !!card?.getClientRects().length)
    );
  };
  const sight = new ResizeObserver(() => {
    const now = gaugeShown();
    if (now && !shownBefore) {
      const wait = quotaReadOnShow(PERIODIC[provider], Date.now() - lastRead);
      if (wait === 0) void refresh(true);
      else if (wait !== undefined && Date.now() + wait < dueAt) schedule(wait);
    }
    shownBefore = now;
  });
  sight.observe(panel);
  watched.add(panel);

  // force: bypass the main-process cache (manual ↻, after an answer, periodic timer).
  // switching: a provider change; always asks, but the main process may answer from cache.
  async function refresh(force = false, switching = false) {
    if (!force && !switching && Date.now() - lastRead < 10000) return;
    const id = ++sequence;
    const target = provider;
    lastRead = Date.now();
    renew.disabled = true;
    panel.classList.add('loading');
    let delay = quotaReadDelay(PERIODIC[target], gaugeShown(), chatNow(target).working);
    try {
      let v = await api.usageRead(force, target);
      publishUsage(target, v);
      if (id !== sequence || target !== provider) return; // the user switched meanwhile
      // A temporary failure keeps the last good numbers on screen instead of blanking them.
      const previous = lastValue.get(target);
      // The numbers stay, but they are old now: they prove nothing about the limit (v0.9.16).
      if (v?.unavailable && !v.fiveHour && !v.weekly && (previous?.fiveHour || previous?.weekly))
        v = { ...previous, stale: true, updatedAt: previous.updatedAt };
      lastValue.set(target, v);
      paint(v);
      for (const w of [v?.fiveHour, v?.weekly])
        if (w?.remaining === 0 && w.resetsAt && delay) {
          const wait = w.resetsAt * 1000 - Date.now() + 2000;
          if (wait > 0) delay = Math.min(delay, Math.max(5000, wait));
        }
    } catch {
      if (id === sequence && !lastValue.get(target)) paint(null);
    } finally {
      if (id === sequence) {
        renew.disabled = false;
        panel.classList.remove('loading');
        schedule(delay);
      }
    }
  }

  // Switch the gauges to another provider: show what we last knew at once, then refresh.
  function show(next: Provider) {
    if (next === provider && lastRead) return;
    provider = next;
    const known = lastValue.get(next) || null;
    paint(known);
    judge(known, false);
    void refresh(false, true);
  }

  // The gauges follow the model selected in the chat. While the model list is being rebuilt
  // the select can be briefly empty or point at a fallback; only a choice that stays for
  // 600 ms counts, so the panel never flickers to another provider.
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const follow = () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (!selected.options.length || selected.selectedIndex < 0) return;
      const next = providerOf(selected.value);
      if (next !== provider) show(next);
    }, 600);
  };
  selected.addEventListener('change', follow);
  new MutationObserver(follow).observe(selected, { attributes: true, childList: true });
  setInterval(follow, 3000);

  api.onEvent((e: any) => {
    if (e.type === 'account') {
      if (e.provider && e.provider in NAMES) lastValue.delete(e.provider as Provider);
      else lastValue.delete('gpt');
      if (!e.provider ? provider === 'gpt' : provider === e.provider) void refresh(true);
    } else if (e.type === 'connected' || e.type === 'usage-changed') {
      if (!e.provider || provider === 'gpt' || provider === e.provider)
        void refresh(e.type === 'usage-changed', true);
    } else if (e.type === 'agent' && e.data?.method === 'turn/started') {
      // v1.3.0: this chat's work starts: is the allowance already low? Then it is said here and now.
      if (chatNow(provider).working) void refresh(false, true);
    } else if (e.type === 'agent' && e.data?.method === 'turn/completed') {
      // A finished answer used quota: re-read the provider that answered.
      if (provider === 'gpt') void refresh(true);
      else if (provider === 'evren' || provider === 'gemini' || provider === 'copilot') void refresh(true); // post-turn quota refresh
      else if (provider === 'claude' || provider === 'cursor') void refresh(false, true); // main process caches 60 s
    } else if (e.type === 'disconnected' && (!e.provider ? provider === 'gpt' : provider === e.provider)) paint(null);
  });
  document.addEventListener('visibilitychange', () => {
    const now = gaugeShown();
    if (now && !shownBefore) {
      const wait = quotaReadOnShow(PERIODIC[provider], Date.now() - lastRead);
      if (wait === 0) void refresh(false, true);
      else if (wait !== undefined && Date.now() + wait < dueAt) schedule(wait);
    }
    shownBefore = now;
  });
  api.onPowerPaused?.((paused: boolean) => {
    if (!paused && gaugeShown()) void refresh(false, true);
  });
  // Main AI changed in settings: switch to its quota right away.
  api.onPrimary((v: any) => show(providerOf(v?.model || '')));
  // v1.2.3: a reading made elsewhere (a usage panel, a low-quota notice) shows here too.
  onUsage((id, v) => {
    if (!(id in NAMES) || lastValue.get(id as Provider) === v) return;
    lastValue.set(id as Provider, v);
    if (id === provider) paint(v);
  });
  // Keep the "resets in" labels current between quota reads.
  setInterval(() => {
    resets(lastValue.get(provider));
    // a window reset or an error's time ran out: nothing else tells the page (Antigravity is
    // read only on demand)
    judge(lastValue.get(provider), false);
  }, 30000);
  // v1.0.0 (perf2): the window names and "resets in" texts are written with t(), which the page's
  // translator cannot map back to Turkish: they are written again in the new language
  document.addEventListener('charles-language', () => {
    const v = lastValue.get(provider);
    resets(v);
    for (const key of ['fiveHour', 'weekly'])
      panel.querySelector('[data-window="' + key + '"] .usage-label')!.textContent = t(
        v?.labels?.[key] || (key === 'fiveHour' ? '5 saat' : 'Haftalık'),
      );
  });
  paint(null);
  // Start on the main AI's quota.
  void api
    .primaryRead()
    .then((id: Provider) => {
      if (id in NAMES && id !== provider) show(id);
    })
    .catch(() => {});
  void refresh(true);
  return {
    /** An answer of `who` failed. True when the message is a limit error. */
    limitError(who: string, message: string) {
      const lasts = limitErrorLasts(message);
      if (!lasts) return false;
      limitErrors.set(providerOf(who), Date.now() + lasts);
      judge(lastValue.get(provider), false);
      return true;
    },
    /** An answer of `who` went through: its old limit error is over. */
    answered(who: string) {
      limitErrors.delete(providerOf(who));
      judge(lastValue.get(provider), false);
    },
  };
}
