import { type LowQuota, resetLabel, COLORS } from '../island/usage';
import { percent } from '../settings/time-units';
import { t } from '../settings/i18n';

function element(tag: string, cls: string, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

// Render both the live notice and its read-only history snapshot. No model text as HTML.
export function quotaCard(q: LowQuota, at = Date.now(), history = false) {
  const card = element('section', 'quota-card');
  const head = element('div', 'qc-head');
  const icon = element('span', 'qc-icon');
  icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18a9 9 0 1 1 16 0H4Z"/><path d="m12 14-4-4"/><circle cx="12" cy="14" r="1"/></svg>';
  head.append(icon, element('strong', 'qc-name', q.name), element('span','qc-title', t('Kullanım uyarısı')));
  card.append(head);
  for (const w of q.windows) {
    const remaining = Math.min(100, Math.max(0, w.remaining));
    const line = element('div','qc-line');
    const label = t(w.window === 'fiveHour' ? '5 saatlik kullanım hakkı' : 'Haftalık kullanım hakkı');
    line.append(element('span','qc-label',label), element('span','qc-left', t('{pct} kaldı').replace('{pct}',percent(Math.round(remaining)))));
    const track = element('div','qc-track');
    const fill = element('div','qc-fill');
    fill.style.width = remaining + '%';
    track.setAttribute('aria-hidden','true');
    track.append(fill);
    card.append(line, track);
    const reset = resetLabel(w.resetsAt, at);
    if (reset) {
      const when = element('div','qc-reset');
      when.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
      if (!history && w.resetsAt) when.dataset.reset = String(w.resetsAt);
      when.append(history && w.resetsAt
        ? t('Yenilenme {date}').replace('{date}', new Date(w.resetsAt*1000).toLocaleString(document.documentElement.lang || 'tr', {dateStyle:'medium',timeStyle:'short'}))
        : t('{time} sonra yenilenir').replace('{time}', reset));
      card.append(when);
    }
  }
  return card;
}

export function quotaActions(card: HTMLElement, bar: HTMLElement, options: HTMLButtonElement[]) {
  if (!options.length) return;
  const stay = options.at(-1)!;
  stay.className = 'qc-stay';
  const choices = options.slice(0,-1);
  card.append(bar);
  if (!choices.length) return;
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
  bar.replaceChildren(stay,toggle,list);
}
