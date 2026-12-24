import { type LowQuota, type LowWindow, resetLabel, COLORS } from '../island/usage';
import { lastUsage, onUsage, publishUsage, windowNow } from '../island/usage-feed';
import { percent } from '../settings/time-units';
import { t } from '../settings/i18n';

function element(tag: string, cls: string, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const BY_NAME: Record<string, string> = {
  Codex: 'gpt', Antigravity: 'gemini', Claude: 'claude', Cursor: 'cursor', 'Abacus AI': 'abacus', EVREN: 'evren', 'GitHub Copilot': 'copilot', Qwen: 'local', Local: 'local',
};

type Line = { was: LowWindow; done: boolean; left: HTMLElement; track: HTMLElement; fill: HTMLElement; when: HTMLElement };
type Live = { provider: string; lines: Line[] };
const cards = new WeakMap<HTMLElement, Live>();

function paint(line: Line, now: number) {
  const { was, done } = line;
  const remaining = Math.min(100, Math.max(0, was.remaining));
  const text = (el: HTMLElement, value: string) => {
    if (el.textContent !== value) el.textContent = value;
  };
  text(line.left, done ? t('Yenilendi') : t('{pct} kaldı').replace('{pct}', percent(Math.round(remaining))));
  line.left.classList.toggle('done', done);
  line.track.hidden = done;
  line.fill.style.width = remaining + '%';
  const reset = done ? '' : resetLabel(was.resetsAt, now);
  line.when.hidden = !was.resetsAt;
  text(
    line.when.lastChild as HTMLElement,
    reset
      ? t('{time} sonra yenilenir').replace('{time}', reset)
      : was.resetsAt
        ? t('Yenilenme {date}').replace('{date}', new Date(was.resetsAt * 1000).toLocaleString(document.documentElement.lang || 'tr', { dateStyle: 'medium', timeStyle: 'short' }))
        : '',
  );
}

/** v1.2.3: writes a new reading (or only the clock) into a notice. A renewed window stays closed. */
export function updateQuotaCard(card: HTMLElement, value: any = null, now = Date.now()) {
  for (const line of cards.get(card)?.lines || []) {
    if (!line.done) {
      const n = windowNow(line.was, value, now);
      line.done = n.renewed;
      if (!n.renewed) line.was = { ...line.was, remaining: n.remaining, resetsAt: n.resetsAt };
    }
    paint(line, now);
  }
}

// Renders the notice, both when it is raised and when the chat is opened again. No model text as HTML.
export function quotaCard(q: LowQuota, dismiss?: (provider: string) => void) {
  const card = element('section', 'quota-card');
  const head = element('div', 'qc-head');
  const icon = element('span', 'qc-icon');
  icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18a9 9 0 1 1 16 0H4Z"/><path d="m12 14-4-4"/><circle cx="12" cy="14" r="1"/></svg>';
  head.append(icon, element('strong', 'qc-name', q.name), element('span','qc-title', t('Kullanım uyarısı')));
  card.append(head);
  const provider = q.provider || BY_NAME[q.name] || '';
  const lines = q.windows.map((w) => {
    const row = element('div','qc-line');
    const left = element('span','qc-left');
    row.append(element('span','qc-label', t(w.window === 'fiveHour' ? '5 saatlik kullanım hakkı' : 'Haftalık kullanım hakkı')), left);
    const track = element('div','qc-track');
    track.setAttribute('aria-hidden','true');
    const fill = element('div','qc-fill');
    track.append(fill);
    const when = element('div','qc-reset');
    when.innerHTML = CLOCK;
    when.append(element('span',''));
    card.append(row, track, when);
    return { was: { ...w }, done: false, left, track, fill, when };
  });
  cards.set(card, { provider, lines });
  // Replayed notices have no live proposal. Only offer dismissal, without logging another turn.
  if (dismiss && provider) {
    const stay = document.createElement('button');
    stay.type = 'button';
    stay.textContent = t('Aynı modelle devam');
    quotaActions(card, element('div', 'proposal-actions'), [stay], dismiss);
  }
  updateQuotaCard(card, lastUsage(provider)?.value);
  setTimeout(() => look?.(), 0);
  return card;
}

/** v1.2.4: "Aynı modelle devam" closes the notice: every card of that AI in this chat goes. */
export function closeQuotaCards(provider: string) {
  for (const card of document.querySelectorAll<HTMLElement>('.quota-card'))
    if (cards.get(card)?.provider === provider) (card.closest<HTMLElement>('.quota-row') || card).remove();
}

let look: (() => void) | null = null;
// How old a reading may get while a notice of that AI is on screen. Claude, Cursor and Copilot are
// cached for 60 s in the main process; Antigravity starts its command line tool for each reading.
const EVERY: Record<string, number> = { gpt: 30000, evren: 60000, gemini: 120000 };
const EVERY_OTHER = 120000;
// After an answer the reading is due sooner.
const AFTER_ANSWER: Record<string, number> = { gpt: 4000, evren: 5000, gemini: 15000 };
const AFTER_ANSWER_OTHER = 61000;

/** v1.2.3: keeps the notices on screen at the current value until their window is renewed. */
export function quotaLive(api: any) {
  const tried = new Map<string, number>();
  const answered = new Set<string>();
  const all = () => [...document.querySelectorAll<HTMLElement>('.quota-card')];
  look = () => {
    if (document.visibilityState !== 'visible') return;
    const due = new Set<string>();
    for (const card of all()) {
      updateQuotaCard(card);
      const live = cards.get(card);
      if (live?.provider && live.lines.some((l) => !l.done) && card.getClientRects().length) due.add(live.provider);
    }
    for (const provider of due) {
      const age = Date.now() - Math.max(lastUsage(provider)?.at || 0, tried.get(provider) || 0);
      const wait = answered.has(provider) ? AFTER_ANSWER[provider] ?? AFTER_ANSWER_OTHER : EVERY[provider] ?? EVERY_OTHER;
      if (age < wait) continue;
      tried.set(provider, Date.now());
      answered.delete(provider);
      void Promise.resolve(api.usageRead(provider in EVERY, provider))
        .then((v) => publishUsage(provider, v))
        .catch(() => {});
    }
  };
  onUsage((provider, value) => {
    for (const card of all()) if (cards.get(card)?.provider === provider) updateQuotaCard(card, value);
  });
  api.onEvent((e: any) => {
    // The event does not name the AI that answered: each one with a notice on screen is read again.
    if (e.type !== 'agent' || e.data?.method !== 'turn/completed') return;
    for (const card of all()) answered.add(cards.get(card)?.provider || '');
    setTimeout(() => look?.(), 1500);
  });
  document.addEventListener('visibilitychange', () => look?.());
  setInterval(() => look?.(), 5000);
}

export function quotaActions(card: HTMLElement, bar: HTMLElement, options: HTMLButtonElement[], dismiss?: (provider: string) => void) {
  if (!options.length) return;
  const stay = options.at(-1)!;
  stay.className = 'qc-stay';
  const provider = cards.get(card)?.provider;
  if (dismiss && provider) stay.onclick = () => dismiss(provider);
  // v1.2.4: "İşi aktar" is no model to switch to: it stands in the bar, not in the list
  const handoff = options.find((b) => b.dataset.kind === 'handoff');
  if (handoff) handoff.className = 'qc-handoff';
  const choices = options.slice(0,-1).filter((b) => b !== handoff);
  card.append(bar);
  if (!choices.length) {
    bar.replaceChildren(stay, ...(handoff ? [handoff] : []));
    return;
  }
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'qc-switch';
  toggle.textContent = t('Model değiştir');
  toggle.setAttribute('aria-expanded','false');
  const list = element('div','qc-list');
  list.hidden = true;
  for (const b of choices) {
    const dot = element('span','qc-dot');
    dot.style.backgroundColor = COLORS[b.dataset.provider as keyof typeof COLORS] || COLORS.gpt;
    b.prepend(dot);
    list.append(b);
  }
  const expand = (on: boolean) => {
    list.hidden = !on;
    toggle.setAttribute('aria-expanded', String(on));
    if (on) {
      choices[0].focus({preventScroll:true});
      card.scrollIntoView({block:'nearest'});
    } else toggle.focus({preventScroll:true});
  };
  toggle.onclick = () => expand(list.hidden);
  bar.onkeydown = e => {
    if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); expand(false); }
  };
  bar.replaceChildren(stay,...(handoff ? [handoff] : []),toggle,list);
}
