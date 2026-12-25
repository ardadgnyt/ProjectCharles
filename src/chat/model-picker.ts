import { watchSelect } from '../ui/watch-select';
/** v0.9.6: an upward popup may reach past the top or a side edge of the window (long model
 *  lists on a short panel); nudge it back inside before it is shown. */
export function clampMenu(menu: HTMLElement) {
  menu.style.position = '';
  menu.style.left = '';
  menu.style.top = '';
  menu.style.right = '';
  menu.style.bottom = '';
  const box = menu.getBoundingClientRect();
  const pad = 8;
  const dx =
    box.left < pad ? pad - box.left : box.right > window.innerWidth - pad ? window.innerWidth - pad - box.right : 0;
  const dy = box.top < pad ? pad - box.top : 0;
  if (!dx && !dy) return;
  menu.style.position = 'fixed';
  menu.style.left = box.left + dx + 'px';
  menu.style.top = box.top + dy + 'px';
  menu.style.right = 'auto';
  menu.style.bottom = 'auto';
}

// v0.9.6: the model menu opens on the providers; resting on one (or clicking it) opens a second
// panel beside it with that provider's models. The rows no longer repeat the provider's name.
export const PROVIDERS: [string, string][] = [
  ['gpt', 'OpenAI'],
  ['gemini', 'Antigravity'],
  ['claude', 'Claude'],
  ['cursor', 'Cursor'],
  ['abacus', 'Abacus AI'],
  ['evren', 'EVREN'],
  ['copilot', 'GitHub Copilot'],
  ['local', 'Local'],
];
const TEAM_PROVIDER: [string, string] = ['charles', 'Charles'];
const PREFIX = /^(?:Charles|Cursor|Antigravity|AntiGravity|Gemini|Claude|Abacus AI|EVREN|Evren|GitHub Copilot|Local|Qwen|OpenAI)\s*·\s*/;

/**
 * The provider an option belongs to ('' = no provider, e.g. "Önce hesap bağla").
 * v0.9.26: read from `data-provider`, set when the list is built (renderer.ts → populateModels).
 * GPT's "Otomatik · …" row used to be recognised by its Turkish text; once the interface language
 * translated it to "Auto · …" it belonged to no provider and showed up in the provider list.
 */
export function optionProvider(option: HTMLOptionElement) {
  if (option.dataset.provider !== undefined) return option.dataset.provider;
  const m = /^(charles|gemini|claude|cursor|abacus|evren|copilot|local):/.exec(option.value);
  if (m) return m[1];
  return option.value ? 'gpt' : '';
}
/** The model's own name without its provider ("Claude · Opus" → "Opus"). */
export function shortModelName(option: HTMLOptionElement) {
  // an "Auto" row, in whichever language the option text is shown now
  if (option.dataset.auto === '1') return 'Otomatik';
  const text = option.text.trim();
  return text.replace(PREFIX, '') || text;
}
/** v0.9.26: the data every row of the model list carries, whatever its text is translated to. */
export function markOption(option: HTMLOptionElement, provider: string, auto = false) {
  option.dataset.provider = provider;
  if (auto) option.dataset.auto = '1';
  else delete option.dataset.auto;
  return option;
}
const providerName = (id: string) =>
  id === TEAM_PROVIDER[0] ? TEAM_PROVIDER[1] : PROVIDERS.find(([key]) => key === id)?.[1] || '';

export function modelPicker(select: HTMLSelectElement) {
  const button = document.getElementById('model-button') as HTMLButtonElement;
  const menu = document.getElementById('model-menu')!;
  const home = button.parentElement!;
  const sub = document.createElement('div');
  sub.id = 'model-submenu';
  sub.setAttribute('role', 'listbox');
  sub.hidden = true;
  menu.after(sub);
  let openProvider = '';
  const isWorkspace = () => document.body.classList.contains('workspace');

  function clearBox(el: HTMLElement) {
    el.style.position = '';
    el.style.left = '';
    el.style.top = '';
    el.style.right = '';
    el.style.bottom = '';
  }
  function close() {
    menu.hidden = true;
    sub.hidden = true;
    openProvider = '';
    menu.classList.remove('ws-floating');
    sub.classList.remove('ws-floating');
    clearBox(menu);
    clearBox(sub);
    if (menu.parentElement !== home) home.append(menu);
    if (sub.parentElement !== home) menu.after(sub);
    button.setAttribute('aria-expanded', 'false');
  }
  function sync() {
    const option = select.selectedOptions[0];
    if (!option) button.textContent = 'Model';
    else {
      const short = shortModelName(option);
      // "Otomatik" alone would not say whose default it is
      button.textContent = option.dataset.auto === '1' ? `${short} · ${providerName(optionProvider(option))}` : short;
    }
    button.disabled = select.disabled;
    if (select.disabled) close();
  }
  function choose(option: HTMLOptionElement, restoreFocus = false) {
    const live = option.isConnected ? option : [...select.options].find((o) => o.value === option.value) || option;
    select.value = live.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
    close();
    if (restoreFocus) button.focus();
    else if (document.activeElement === button) button.blur();
  }
  function groups() {
    const out = new Map<string, HTMLOptionElement[]>();
    for (const option of select.options) {
      const provider = optionProvider(option);
      out.set(provider, [...(out.get(provider) || []), option]);
    }
    return out;
  }
  /** v1.0.10: in the app window, float menus on document.body (position: fixed) so ancestor
   *  container queries, backdrop-filter, and overflow: hidden can never clip or hide them behind
   *  adjacent columns (sidebar / right side panel). */
  function placeFloatingMenu() {
    menu.classList.add('ws-floating');
    sub.classList.add('ws-floating');
    if (menu.parentElement !== document.body) document.body.append(menu);
    if (sub.parentElement !== document.body) document.body.append(sub);
    menu.style.position = 'fixed';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.left = '0px';
    menu.style.top = '0px';
    const rect = button.getBoundingClientRect();
    const pad = 8;
    const mw = menu.offsetWidth || 140;
    const mh = menu.offsetHeight || 200;
    const left = Math.max(pad, Math.min(rect.right - mw, window.innerWidth - pad - mw));
    const above = rect.top - 6 - mh;
    const top = above >= pad ? above : Math.max(pad, Math.min(rect.bottom + 6, window.innerHeight - pad - mh));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }
  function placeSub(row: HTMLElement) {
    // Absolute inside .model-picker (a transformed body would shift a fixed panel). It goes
    // beside the provider panel on the side with more room inside the visible panel (the island
    // is narrower than its window), narrowing to fit; with no room at all it covers the list.
    // v0.9.6: its height is limited to the panel too (it scrolls inside instead of spilling out).
    const floating = sub.classList.contains('ws-floating');
    const parent = (sub.offsetParent as HTMLElement | null) || button.parentElement!;
    const base = floating ? { left: 0, top: 0 } : parent.getBoundingClientRect();
    // v0.9.8: in the app window the area is the window itself. The page element's own box can
    // be much shorter than the window (the app window lays out in fixed panes), which put the
    // model list far above the provider list.
    const island = document.body.classList.contains('workspace') ? null : document.querySelector('main.island');
    const area = island
      ? island.getBoundingClientRect()
      : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const box = menu.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    // the panel's own header (Charles, the bar buttons) is drawn above the chat: stay below it
    const feed = document.getElementById('feed')?.getBoundingClientRect();
    const ceiling = feed && feed.height > 0 ? Math.max(area.top, feed.top) : area.top;
    const gap = 4;
    // keep clear of the island's rounded corners and its edge
    const margin = 16;
    const leftRoom = box.left - area.left - margin - gap;
    const rightRoom = area.right - box.right - margin - gap;
    const room = Math.max(leftRoom, rightRoom);
    let width = Math.min(200, room);
    let left: number;
    if (width >= 140) left = leftRoom >= rightRoom ? box.left - gap - width : box.right + gap;
    else {
      width = Math.max(140, box.width);
      left = box.left;
    }
    pointArrows(left < box.left ? 'left' : 'right');
    sub.style.width = width + 'px';
    // never taller than the space between the panel's top and the message box
    const bottom = Math.min(area.bottom - margin, box.bottom);
    const maxHeight = Math.max(120, bottom - (ceiling + 8));
    sub.style.maxHeight = maxHeight + 'px';
    const height = Math.min(sub.scrollHeight, maxHeight);
    const top = Math.max(ceiling + 8, Math.min(r.top - 4, bottom - height));
    if (floating) {
      sub.style.position = 'fixed';
      sub.style.right = 'auto';
      sub.style.bottom = 'auto';
    }
    sub.style.left = left - base.left + 'px';
    sub.style.top = top - base.top + 'px';
  }
  // v0.9.7: the provider rows' arrows point to the side the model panel actually opens on
  // (it opens on the left when the island has no room on the right).
  function pointArrows(side: 'left' | 'right') {
    menu.classList.toggle('opens-left', side === 'left');
    for (const i of menu.querySelectorAll<HTMLElement>('[data-provider] > i')) i.textContent = side === 'left' ? '‹' : '›';
  }
  function showModels(provider: string, row: HTMLElement, focus = false) {
    openProvider = provider;
    for (const b of menu.querySelectorAll<HTMLElement>('[data-provider]'))
      b.classList.toggle('open', b.dataset.provider === provider);
    sub.replaceChildren();
    for (const option of groups().get(provider) || []) {
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = shortModelName(option);
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.selected));
      item.onclick = (e) => choose(option, e.detail === 0);
      sub.append(item);
    }
    sub.hidden = false;
    placeSub(row);
    if (focus) ((sub.querySelector('[aria-selected=true]') || sub.querySelector('button')) as HTMLElement)?.focus();
  }
  function open() {
    if (select.disabled) return;
    menu.replaceChildren();
    sub.hidden = true;
    const all = groups();
    const current = select.selectedOptions[0];
    const currentProvider = current ? optionProvider(current) : '';
    for (const [id, name] of [TEAM_PROVIDER, ...PROVIDERS] as [string, string][]) {
      if (!all.get(id)?.length) continue;
      const row = document.createElement('button');
      row.type = 'button';
      row.dataset.provider = id;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-haspopup', 'listbox');
      row.setAttribute('aria-selected', String(id === currentProvider));
      row.append(Object.assign(document.createElement('span'), { textContent: name }));
      row.append(Object.assign(document.createElement('i'), { textContent: '›', ariaHidden: 'true' }));
      row.addEventListener('pointerenter', () => showModels(id, row));
      row.onclick = () => showModels(id, row, true);
      menu.append(row);
    }
    // options that belong to no provider ("Önce hesap bağla")
    for (const option of all.get('') || []) {
      // an "Auto" row is always a provider's model, never a row of the provider list itself
      if (option.dataset.auto === '1') continue;
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = option.text;
      item.setAttribute('role', 'option');
      item.onclick = (e) => choose(option, e.detail === 0);
      menu.append(item);
    }
    menu.hidden = false;
    if (isWorkspace()) placeFloatingMenu();
    else clampMenu(menu);
    button.setAttribute('aria-expanded', 'true');
    const start = (menu.querySelector('[aria-selected=true]') || menu.querySelector('button')) as HTMLElement | null;
    start?.focus();
    if (start?.dataset.provider) showModels(start.dataset.provider, start);
  }
  button.onclick = () => (menu.hidden ? open() : close());
  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      open();
    }
  });
  const move = (list: HTMLElement, e: KeyboardEvent) => {
    const items = [...list.querySelectorAll('button')];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    const next =
      items[
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      ];
    next?.focus();
    return next;
  };
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      button.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const row = move(menu, e);
      if (row?.dataset.provider) showModels(row.dataset.provider, row);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const row = document.activeElement as HTMLElement;
      if (row?.dataset.provider) {
        e.preventDefault();
        showModels(row.dataset.provider, row, true);
      }
    } else if (e.key === 'Tab') close();
  });
  sub.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      (menu.querySelector(`[data-provider="${openProvider}"]`) as HTMLElement)?.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) move(sub, e);
    else if (e.key === 'Tab') close();
  });
  document.addEventListener('pointerdown', (e) => {
    const target = e.target as Node;
    if (!button.parentElement?.contains(target) && !menu.contains(target) && !sub.contains(target)) close();
  });
  window.addEventListener('resize', () => {
    if (!menu.hidden) close();
  });
  let wasWs = isWorkspace();
  new MutationObserver(() => {
    const nowWs = isWorkspace();
    if (nowWs !== wasWs) {
      wasWs = nowWs;
      if (!menu.hidden) close();
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true });
  select.addEventListener('change', sync);
  // Programmatic selection changes do not fire DOM events (session restore, default load).
  watchSelect(select, sync);
  sync();
}
