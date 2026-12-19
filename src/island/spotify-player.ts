import { el, icon, iconButton } from '../workspace/icons';
import { t } from '../settings/i18n';

type Track = { title: string; artist: string; art: string; duration: number };
type Line = { time: number; text: string };

export function spotifyPlayer(card: HTMLElement, api: any, beforeOpen: () => void,
  position: () => number, time: (seconds: number) => string, attempt: (fn: () => Promise<any>) => Promise<void>) {
  const heading = el('strong', 'sp-heading');
  const content = el('div', 'sp-content');
  const roll = el('div', 'sp-roll');
  roll.translate = false;
  const close = iconButton('chevronLeft', 'Geri', () => { toggle(false); card.focus(); }, 'sp-action');
  const open = iconButton('external', 'Spotify’ı aç', () => void attempt(() => api.spotifyOpen()), 'sp-action');
  const middle = el('section', 'sp-middle', el('div', 'sp-header', close, heading, open), content);
  const level = el('input');
  level.type = 'range';
  level.min = '0';
  level.max = '100';
  level.setAttribute('aria-label', t('Windows ses seviyesi'));
  const percent = el('output', '', '—');
  const volume = el('div', 'sp-volume', percent, level, icon('speaker'));
  card.append(middle, volume);
  card.tabIndex = 0;
  card.setAttribute('aria-expanded', 'false');
  card.setAttribute('aria-label', 'Spotify oynatıcısı');
  let expanded = false, active = false, current: Track | undefined;
  let recent: Track[] = [];
  let request = 0, timer = 0, volumeTimer = 0;
  let busy = false, pending: number | undefined;
  let lines: Line[] = [], index = -2;
  const key = 'charles-recent-spotify';
  try {
    const items = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(items)) recent = items.filter(x => typeof x?.title === 'string' && typeof x?.artist === 'string').slice(0, 3);
  } catch {}
  function remember(track: Track) {
    recent = [track, ...recent.filter(x => x.title !== track.title || x.artist !== track.artist)].slice(0, 3);
    try { localStorage.setItem(key, JSON.stringify(recent)); } catch {}
  }
  // Keep only the latest drag position while a Windows volume request is in flight.
  async function mixer() {
    if (busy) return;
    busy = true;
    do {
      const value = pending;
      pending = undefined;
      const r = await api.media({ action: 'volume', level: value }).catch(() => null);
      if (!expanded || pending !== undefined) continue;
      level.disabled = !r?.ok || !Number.isFinite(r.level);
      volume.title = level.disabled ? t('Windows ses çıkışı kullanılamıyor') : t('Windows ses seviyesi');
      if (!level.disabled) level.value = String(r.level);
      percent.textContent = level.disabled ? '—' : level.value + '%';
    } while (pending !== undefined);
    busy = false;
  }
  level.oninput = () => {
    percent.textContent = level.value + '%';
    pending = +level.value;
    void mixer();
  };
  function tick() {
    if (!lines.length) return;
    const pos = position();
    const i = lines.findLastIndex(line => line.time <= pos);
    if (index === i) return;
    const old = index;
    index = i;
    if (old >= 0) roll.children[old]?.classList.remove('sp-current');
    for (let j = Math.max(0, Math.min(old, i)); j <= Math.max(old, i); j++)
      roll.children[j]?.classList.toggle('sp-past', j < i);
    if (i >= 0) roll.children[i].classList.add('sp-current');
    centerLine();
  }
  function centerLine() {
    const row = roll.children[Math.max(index, 0)] as HTMLElement;
    if (!row || !expanded) return;
    const offset = content.clientHeight / 2 - row.offsetTop - row.offsetHeight / 2;
    roll.style.transform = 'translateY(' + offset + 'px)';
  }
  new ResizeObserver(centerLine).observe(content);
  function showRecent() {
    if (!recent.length) content.textContent = t('Henüz dinlenen bir şarkı yok');
    for (const track of recent) {
      const thumb = el('img');
      thumb.alt = '';
      const art = /^data:image\/(png|jpeg|webp);base64,/.test(track.art);
      if (art) thumb.src = track.art;
      const row = el('button', 'sp-track', art ? thumb : icon('music'),
        el('span', '', el('strong', '', track.title), el('small', '', track.artist)),
        el('small', '', time(track.duration)), icon('external'));
      row.title = t('Spotify’da ara') + ' · ' + track.title;
      row.onclick = () => void attempt(() => api.spotifySearch((track.title + ' ' + track.artist).slice(0, 500)));
      content.append(row);
    }
  }
  async function refresh() {
    const id = ++request;
    index = -2;
    lines = [];
    heading.textContent = t(active ? 'Şarkı Sözleri' : 'Son Çalınanlar');
    content.classList.remove('sp-lines');
    content.replaceChildren();
    roll.replaceChildren();
    if (!active) return showRecent();
    content.textContent = t('Şarkı sözleri aranıyor…');
    const result = await api.spotifyLyrics().catch(() => null);
    if (id !== request || !expanded) return;
    lines = result?.lines || [];
    if (lines.length) {
      content.classList.add('sp-lines');
      roll.replaceChildren(...lines.map(line => el('div', '', line.text)));
      content.replaceChildren(roll);
      tick();
    } else if (result?.error || !result) {
      const retry = el('button', 'sp-retry', t('Yeniden dene'));
      retry.onclick = () => void refresh();
      content.replaceChildren(t('Şarkı Sözü Bulunamadı'), retry);
    } else content.textContent = t(result.disabled ? 'Şarkı sözleri kapalı' : 'Şarkı Sözü Bulunamadı');
  }
  function toggle(on: boolean) {
    if (expanded === on) return;
    if (on) beforeOpen();
    expanded = on;
    card.setAttribute('aria-expanded', String(on));
    card.closest('.h13')?.classList.toggle('sp-expanded', on);
    clearInterval(timer);
    clearInterval(volumeTimer);
    ++request;
    if (on) {
      close.focus({ preventScroll: true });
      level.disabled = true;
      void mixer();
      volumeTimer = window.setInterval(mixer, 1000);
      void refresh();
      timer = window.setInterval(tick, 200);
    } else {
      lines = [];
      roll.replaceChildren();
      content.replaceChildren();
    }
  }
  card.addEventListener('click', e => {
    if (!expanded && !e.composedPath().some(n => n instanceof Element && n.matches('button,input'))) toggle(true);
  });
  card.addEventListener('keydown', e => {
    if (!expanded && e.target === card && ['Enter', ' '].includes(e.key)) {
      e.preventDefault();
      toggle(true);
    }
  });
  document.addEventListener('keydown', e => {
    if (expanded && e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close.click();
    }
  }, true);
  return {
    open: () => toggle(true),
    close: () => toggle(false),
    update(r: any, live: boolean) {
      const changed = active !== live || (live && (current?.title !== r.title || current?.artist !== r.artist));
      active = live;
      if (live && r.title && (changed || (!current?.art && r.art))) {
        current = { title: r.title, artist: r.artist || '', duration: r.duration || 0,
          art: typeof r.art === 'string' && r.art.length < 500000 ? r.art : '' };
        remember(current);
      }
      if (expanded && changed) void refresh();
    },
  };
}
