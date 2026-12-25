// v0.7.1 SpecialBeta: the workspace window — Charles as a normal desktop app, like the Codex
// and Claude apps on Windows. The button next to "Paneli açık tut" turns the island into this
// window; "Adacığa dön" (top right) turns it back.
//
// The same window and the same chat code are used: the conversation, the message box and
// Slime are moved into the app layout and moved back when the island returns, so chats,
// answers, approvals and settings keep working exactly as before.
//
// Layout: title bar · left column (Charles, chats with folders) · main area that shows either
// "Genel bakış" (dashboard.ts) or the open chat.
import { el, icon, iconButton } from './icons';
import { workspaceSidebar } from './sidebar';
import { workspaceDashboard } from './dashboard';
import { sidebarUsageFlyout } from './usage-flyout';
import { sidePanel } from './side-panel';
import { reviewScreen } from './review';
import { dropSlime } from './drop-slime';
import { roomActions } from './bridge';
import { restore as restoreFeed, hold as holdFeed, release as releaseFeed } from '../chat/follow';

export type WorkspaceDeps = {
  api: any;
  notice: (s: string) => void;
  version: string;
};

const SETTINGS_ICONS: Record<string, string> = {
  general: 'sliders',
  subagents: 'subagentHub',
  'voice-assistant': 'mic',
  account: 'brain',
  look: 'palette',
  memory: 'bulb',
  access: 'lock',
  'ai-extensions': 'puzzle',
  'mcp-servers': 'server',
  connections: 'globe',
  modules: 'blocks',
  shortcuts: 'keyboard',
  weekly: 'chart',
  performance: 'bolt',
  profile: 'user',
};

const PROVIDER_LABEL: Record<string, string> = {
  charles: 'Charles',
  claude: 'Claude',
  gemini: 'Antigravity',
  cursor: 'Cursor',
  abacus: 'Abacus AI',
  evren: 'EVREN',
  copilot: 'GitHub Copilot',
  local: 'Local',
};
const clock = (d: Date) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');

/** v1.1.0: the model's own name: the text of its row in the model list, or a tidy form of its id. */
export function modelLabel(model: string) {
  if (!model) return '';
  const option = [...((document.getElementById('model') as HTMLSelectElement | null)?.options || [])].find((o) => o.value === model);
  if (option && option.dataset.auto !== '1') {
    const text = option.text.replace(/^(?:Charles|Cursor|Antigravity|AntiGravity|Gemini|Claude|Abacus AI|EVREN|Evren|GitHub Copilot|Local|Qwen|OpenAI)\s*·\s*/, '').trim();
    if (text) return text;
  }
  if (model.startsWith('charles:')) return ''; // a team deleted since: its id says nothing
  const id = model.replace(/^[a-z]+:/, '').replace(/@.*$/, '');
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => (/^\d/.test(w) ? w : w === 'gpt' ? 'GPT' : w[0].toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/(\d) (\d)/g, '$1.$2');
}

/** v1.1.0: "Claude · Opus 5.5 · 17 Ara 2026 14:32" */
export function answerLine(model: string, at: number) {
  const prefix = /^([a-z]+):/.exec(model)?.[1] || '';
  const provider = model ? PROVIDER_LABEL[prefix] || 'OpenAI' : '';
  const label = modelLabel(model);
  const parts = [provider, label === provider ? '' : label].filter(Boolean);
  if (at) {
    const d = new Date(at);
    let lang = document.documentElement.lang || 'tr';
    let date = '';
    try {
      date = d.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      lang = 'tr';
      date = d.toLocaleDateString('tr', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    parts.push(date + ' ' + clock(d));
  }
  return parts.join(' · ');
}

export function workspaceUI(d: WorkspaceDeps) {
  const { api } = d;
  const $ = (id: string) => document.getElementById(id)!;
  let on = false;
  let view: 'home' | 'chat' = 'home';
  let maximized = false;

  // ── Button on the island (next to "Paneli açık tut") ─────────────────────────
  const openButton = el('button', '', icon('window'));
  openButton.id = 'workspace-open';
  openButton.type = 'button';
  openButton.dataset.tip = 'Uygulama penceresinde aç';
  openButton.setAttribute('aria-label', 'Uygulama penceresinde aç');
  openButton.onclick = () => void enter();
  const pin = document.getElementById('panel-pin');
  if (pin) pin.after(openButton);
  else document.querySelector('header')?.append(openButton);

  // ── Window ─────────────────────────────────────────────────────────────────
  const root = el('div');
  root.id = 'workspace';
  root.hidden = true;

  const titlebar = el('div', 'ws-titlebar');
  // v0.7.7: "Ana sayfayı düzenle" — the cards of the home page (dash-edit.ts)
  const editB = iconButton('pencil', 'Ana sayfayı düzenle', () => {
    if (view !== 'home') showHome();
    dashboard.setEditing(!dashboard.isEditing());
  }, 'ws-icon ws-edit-home');
  // v0.9.8: on a narrow window the left column is hidden by default; the button shows it
  const sidebarB = iconButton('sidebar', 'Kenar çubuğunu gizle veya göster', () => {
    if (window.innerWidth <= 900) {
      root.classList.remove('no-side');
      root.classList.toggle('side-shown');
    } else root.classList.toggle('no-side');
  });
  const islandB = el('button', 'ws-island', icon('island'), el('span', '', 'Adacığa dön'));
  islandB.type = 'button';
  islandB.setAttribute('aria-label', 'Adacığa dön');
  islandB.onclick = () => void leave();
  const minB = iconButton('minimize', 'Simge durumuna küçült', () => void api.workspaceWindow('minimize'), 'ws-icon ws-win');
  const maxB = iconButton('maximize', 'Ekranı kapla', () => void api.workspaceWindow('maximize'), 'ws-icon ws-win');
  const closeB = iconButton('x', 'Kapat · Charles adacıkta çalışmaya devam eder', () => void leave(), 'ws-icon ws-win ws-close');
  titlebar.append(
    el('div', 'ws-title-left', sidebarB, editB),
    el('div', 'ws-title-actions', islandB, minB, maxB, closeB),
  );
  titlebar.ondblclick = (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    void api.workspaceWindow('maximize');
  };

  // left column
  const petSlot = el('div', 'ws-pet-slot');
  const profile = el('section', 'ws-card ws-profile', petSlot,
    el('div', 'ws-name', 'Charles'), el('div', 'ws-version', d.version));
  const sidebar = workspaceSidebar({ api, notice: d.notice, opened: () => showChat(), refreshed: () => on && chatInfo() });
  // Settings stays reachable when the chat list scrolls.
  const usageFlyout = sidebarUsageFlyout(api);
  const settingsB = el('button', 'ws-settings', icon('gear'), el('span', '', 'Ayarlar'));
  settingsB.type = 'button';
  settingsB.setAttribute('aria-haspopup', 'dialog');
  settingsB.setAttribute('aria-controls', 'settings-panel');
  settingsB.onclick = () => openSettings();
  const side = el('aside', 'ws-side', profile, sidebar.element, usageFlyout.button, settingsB);

  // main area
  const main = el('main', 'ws-main');
  const dashboard = workspaceDashboard({
    api,
    notice: d.notice,
    ask: (text, fresh) => ask(text, fresh),
    showChat: () => showChat(),
    openSettings: (c) => openSettings(c),
    editing: (v) => {
      editB.classList.toggle('on', v);
      editB.setAttribute('aria-pressed', String(v));
    },
  });
  const home = el('div', 'ws-view ws-home-view', dashboard.element);
  const back = el('button', 'ws-back', icon('chevronLeft'), el('span', '', 'Genel bakış'));
  back.type = 'button';
  back.setAttribute('aria-label', 'Genel bakış');
  back.onclick = () => showHome();
  const chatTitle = el('strong', 'ws-chat-title', 'Yeni sohbet');
  const chatPath = el('small', 'ws-chat-path');
  chatPath.translate = false;
  const findBox = el('input', 'ws-find');
  findBox.type = 'search';
  findBox.placeholder = 'Bu sohbette ara';
  findBox.setAttribute('aria-label', 'Bu sohbette ara');
  findBox.hidden = true;
  const syncFindBtn = () => {
    const active = !findBox.hidden;
    findB.classList.toggle('on', active);
    findB.setAttribute('aria-pressed', String(active));
  };
  const findB = iconButton('search', 'Bu sohbette ara', () => {
    findBox.hidden = !findBox.hidden;
    if (!findBox.hidden) findBox.focus();
    else clearFind();
    syncFindBtn();
  });
  findB.setAttribute('aria-pressed', 'false');
  const moreB = iconButton('dots', 'Sohbet işlemleri', () =>
    sidebar.popup(moreB, [
      ['pencil', 'Adlandır', () => renameChat()],
      ['move', 'Klasöre taşı', () => sidebar.moveTo(moreB)],
      ['pin', 'Sabitle / ayır', () => sidebar.manage('pin')],
      // v1.1.0: the open chat to a .charles-chat file
      [
        'upload',
        'Dışarı aktar',
        async () => {
          try {
            const result = await api.chatExport(sidebar.active().room?.id);
            if (result?.saved) d.notice('Sohbet dışarı aktarıldı: ' + result.name);
          } catch (e) {
            d.notice((e as Error).message);
          }
        },
      ],
      ['plus', 'Yeni sohbet', () => ($('add-session') as HTMLButtonElement).click()],
      ['trash', 'Sohbeti sil', () => sidebar.popup(moreB, [['trash', 'Silmeyi onayla', () => sidebar.manage('delete')], ['x', 'Vazgeç', () => {}]])],
    ]),
  );
  // v0.7.2: files, code and terminal output on the right (side-panel.ts)
  const panelSide = sidePanel({ api, notice: d.notice, isOpen: () => on });
  const questionB = iconButton('chat', 'Yan soru', () => panelSide.requestQuestion(), 'ws-icon ws-question');
  const panelB = iconButton('panelRight', 'Yan paneli aç veya kapat', () => panelSide.toggle());
  // v1.1.0: change review opens in the right column (review.ts). The "Şu an ne yapıyorum?" strip and
  // the work queue (work.ts, v0.7.7) are gone: the steps list of each answer already says what runs.
  const review = reviewScreen({ api, notice: d.notice, host: () => chat });
  const reviewB = iconButton('diff', 'Değişiklikleri incele', () => void review.toggle());
  // v1.1.2: subagents live in the right column alongside files and change review (never above #composer).
  const subagentsPane = el('aside', 'ws-panel ws-subagents-pane');
  subagentsPane.hidden = true;
  subagentsPane.setAttribute('aria-label', 'Alt ajanlar');
  const subagentsSplit = el('div', 'ws-panel-split');
  subagentsSplit.setAttribute('role', 'separator');
  subagentsSplit.setAttribute('aria-orientation', 'vertical');
  const subagentsClearB = el('button', 'ws-subagents-clear', 'Bitenleri temizle');
  subagentsClearB.type = 'button';
  subagentsClearB.hidden = true;
  subagentsClearB.onclick = () => document.dispatchEvent(new CustomEvent('charles-subagents-clear'));
  const subagentsCloseB = iconButton('x', 'Kapat', () => hideSubagentsPane(), 'ws-icon');
  const subagentsBar = el(
    'div',
    'ws-subagents-bar',
    el('strong', '', 'Alt ajanlar'),
    el('span', 'ws-subagents-bar-actions', subagentsClearB, subagentsCloseB),
  );
  const subagentsSlot = el('div', 'ws-subagents-slot');
  subagentsSlot.id = 'subagents-panel';
  const subagentsEmpty = el(
    'p',
    'ws-subagents-empty',
    'Bu sohbette henüz alt ajan çalışmadı. Alt ajan atadığında görevler ve sonuçlar burada görünür.',
  );
  const subagentsBody = el('div', 'ws-subagents-body', subagentsSlot, subagentsEmpty);
  subagentsPane.append(subagentsSplit, subagentsBar, subagentsBody);

  let subagentsWidth = 288;
  try {
    // New compact default also applies to existing installations.
    subagentsWidth = Number(localStorage.getItem('charles-subagents-panel-compact')) || 288;
  } catch {}
  const setSubagentsWidth = (w: number) => {
    subagentsWidth = Math.max(248, Math.min(Math.round(window.innerWidth * 0.52), Math.round(w)));
    chat.style.setProperty('--subagents-w', subagentsWidth + 'px');
  };
  let returnToAgents=false;
  let subagentsPinnedManual = false;
  function syncSubagentsButton() {
    const visible = !subagentsPane.hidden;
    agentsB.classList.toggle('on', visible);
    agentsB.setAttribute('aria-pressed', String(visible));
  }
  function showSubagentsPane(manual = false) {
    if (manual) subagentsPinnedManual = true;
    for (const other of chat.querySelectorAll<HTMLElement>(':scope > .ws-panel')) {
      if (other !== subagentsPane) other.hidden = true;
    }
    subagentsPane.hidden = false;
    chat.classList.add('with-panel');
    syncSubagentsButton();
  }
  function hideSubagentsPane() {
    subagentsPinnedManual = false;
    subagentsPane.hidden = true;
    if (![...chat.querySelectorAll<HTMLElement>(':scope > .ws-panel')].some((p) => !p.hidden)) {
      chat.classList.remove('with-panel');
    }
    syncSubagentsButton();
  }
  function toggleSubagentsPane() {
    if (subagentsPane.hidden) showSubagentsPane(true);
    else hideSubagentsPane();
  }
  const agentsB = iconButton('agents', 'Alt ajan panelini aç veya kapat', () => toggleSubagentsPane(), 'ws-icon ws-agents-btn');
  agentsB.setAttribute('aria-pressed', 'false');
  subagentsSplit.onpointerdown = (e) => {
    e.preventDefault();
    subagentsSplit.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = subagentsWidth;
    subagentsSplit.onpointermove = (m) => setSubagentsWidth(w0 + (x0 - m.clientX));
    subagentsSplit.onpointerup = () => {
      subagentsSplit.onpointermove = null;
      subagentsSplit.onpointerup = null;
      try {
        localStorage.setItem('charles-subagents-panel-compact', String(subagentsWidth));
      } catch {}
    };
  };
  new MutationObserver(() => syncSubagentsButton()).observe(subagentsPane, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('charles-subagents-state', (e) => {
    const detail = (e as CustomEvent).detail || {};
    const total = Number(detail.total) || 0;
    const active = Number(detail.active) || 0;
    const hasFinished = Boolean(detail.hasFinished);
    subagentsClearB.hidden = !hasFinished;
    subagentsEmpty.hidden = total > 0;
    agentsB.classList.toggle('has-active', active > 0);
    agentsB.classList.toggle('has-tasks', total > 0);
    agentsB.dataset.tone = total ? String(detail.tone || '') : '';
    if(!total) returnToAgents=false;
    if(!on && total) returnToAgents=true;
    if (detail.autoOpen && on && !chat.querySelector('.side-ask')) {
      if (view === 'home') showChat();
      showSubagentsPane(false);
    } else if (detail.roomChanged && total === 0 && !subagentsPane.hidden && !subagentsPinnedManual) {
      hideSubagentsPane();
    }
  });
  // v1.0.0 (T12): "Sohbet | Proje" and "Yeni konuşma" sit in the chat's title row (moved in by apply)
  const modeSlot = el('div', 'ws-chat-modes');
  const chatHead = el(
    'div',
    'ws-chat-head',
    back,
    el('i', 'ws-vsep'),
    el('div', 'ws-chat-heading', chatTitle, chatPath),
    modeSlot,
    el('div', 'ws-chat-tools', findBox, findB, agentsB, reviewB, questionB, panelB, moreB),
  );
  const chatBody = el('div', 'ws-chat-body');
  const chat = el('div', 'ws-view ws-chat-view', chatHead, chatBody, panelSide.element, subagentsPane);
  const syncTopBarStates = () => {
    const sideOpen = !panelSide.element.hidden;
    panelB.classList.toggle('on', sideOpen);
    panelB.setAttribute('aria-pressed', String(sideOpen));
    const reviewPane = chat.querySelector<HTMLElement>(':scope > .ws-review-pane');
    const reviewOpen = Boolean(reviewPane && !reviewPane.hidden);
    reviewB.classList.toggle('on', reviewOpen);
    reviewB.setAttribute('aria-pressed', String(reviewOpen));
    syncFindBtn();
  };
  new MutationObserver(syncTopBarStates).observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  syncTopBarStates();
  setSubagentsWidth(subagentsWidth);
  chat.hidden = true;
  main.append(home, chat);
  const body = el('div', 'ws-body', side, main);
  root.append(titlebar, body, usageFlyout.panel);

  // v0.9.8: moving the window. Windows drags it through the title bar's drag region; when it
  // does not (the press then reaches the page), Charles moves it himself. The empty margins
  // around the cards move it too.
  const dragFrom = (e: PointerEvent) => {
    if (e.button !== 0 || !on) return;
    const t = e.target as HTMLElement;
    const blank = t === body || t === side || t === root || titlebar.contains(t) ||
      t===chatHead || t.classList.contains('ws-chat-heading') || t===modeSlot;
    if (!blank || t.closest('button, input, textarea, select, a')) return;
    e.preventDefault();
    e.stopPropagation();
    const controller=new AbortController();
    const end=()=>{
      controller.abort();
      void api.workspaceWindow('drag-end');
    };
    // Let the OS take capture for Snap. The main process watches release during fallback.
    void api.workspaceWindow('drag-start');
    const opts={capture:true,signal:controller.signal};
    for(const name of ['pointerup','pointercancel','lostpointercapture','blur'])window.addEventListener(name,end,opts);
    window.addEventListener('pointermove',ev=>{if(!(ev.buttons&1))end();},opts);
    window.addEventListener('pointerdown',end,{...opts,once:true});
  };
  // Supply only the empty title strip to main so streamed output cannot delay a drag.
  function publishTitle(){
    if(!on || !titlebar.isConnected)return;
    const left=titlebar.querySelector('.ws-title-left')!.getBoundingClientRect();
    const right=titlebar.querySelector('.ws-title-actions')!.getBoundingClientRect();
    const rect=titlebar.getBoundingClientRect();
    const disabled=document.querySelector('dialog[open],.ws-modal-back:not([hidden])');
    titlebar.classList.toggle('ws-drag-reset', Boolean(disabled));
    chatHead.classList.toggle('ws-drag-reset', Boolean(disabled));
    void api.workspaceWindow('title-area',disabled?null:{left:left.right,right:right.left,bottom:rect.bottom});
  }
  const watchTitle=new ResizeObserver(publishTitle);
  for(const el of [titlebar,...titlebar.children]) watchTitle.observe(el);
  new MutationObserver(records=>{if(records.some(r=>r.target instanceof HTMLElement && r.target.matches('dialog,.ws-modal-back'))) publishTitle();})
    .observe(document.body,{attributes:true,subtree:true,attributeFilter:['open','hidden']});
  titlebar.addEventListener('pointerdown', dragFrom);
  body.addEventListener('pointerdown', dragFrom);

  // resize edges (the window is frameless and transparent, so Charles resizes it himself)
  for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
    const h = el('div', 'ws-edge ws-edge-' + edge);
    h.dataset.edge = edge;
    h.onpointerdown = (e) => {
      if (maximized || e.button !== 0) return;
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      const sx = e.screenX,
        sy = e.screenY;
      let start: any = null,
        frame = 0,
        last = { dx: 0, dy: 0 };
      void api.workspaceWindow('bounds').then((b: any) => (start = b));
      h.onpointermove = (m) => {
        last = { dx: m.screenX - sx, dy: m.screenY - sy };
        if (!start || frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          void api.workspaceWindow('resize', { edge, start, ...last });
        });
      };
      h.onpointerup = () => {
        h.onpointermove = null;
        h.onpointerup = null;
        void api.workspaceWindow('resize-end');
      };
    };
    root.append(h);
  }
  document.body.append(root);

  // v0.7.7: a dragged file → the + of the message box becomes Slime (drop-slime.ts)
  dropSlime({
    api,
    buttons: () => [document.getElementById('composer-plus'), dashboard.element.querySelector<HTMLElement>('.ws-ask > button')],
    onDrop: () => {
      if (on && view === 'home') showChat();
    },
  });

  // ── Moving the chat and Slime in and out ──────────────────────────────────
  const content = document.querySelector('main.island > .content') as HTMLElement;
  const contentHome = { parent: content.parentElement!, next: content.nextSibling };
  const pet = $('pet');
  const petHome = { parent: pet.parentElement!, next: pet.nextSibling };
  // v1.0.0 (T12): the island's mode switch and "Yeni konuşma" visit the chat title row (same nodes,
  // so their handlers and the renderer's state keep working) and go back to the island's mode row
  let modesHome: [Element, Node, Node | null][] = [];
  function borrowModes() {
    for (const n of [document.querySelector('.mode-row > .mode-seg'), document.getElementById('new-chat')]) {
      if (!n || n.parentElement === modeSlot) continue;
      modesHome.push([n, n.parentElement!, n.nextSibling]);
      modeSlot.append(n);
    }
  }
  function returnModes() {
    for (const [n, parent, next] of modesHome) parent.insertBefore(n, next?.parentNode === parent ? next : null);
    modesHome = [];
  }
  function chatInfo() {
    const { room, path } = sidebar.active();
    chatTitle.textContent = room?.name || 'Yeni sohbet';
    chatTitle.translate = !room;
    chatPath.replaceChildren();
    // v1.0.0: a chat in a project shows the project's icon (its path starts with the project)
    if (path.length) chatPath.append(icon(room?.projectId ? 'project' : 'folder'), el('span', '', path.join(' / ')));
  }
  function showHome() {
    view = 'home';
    home.hidden = false;
    chat.hidden = true;
    root.dataset.view = 'home';
    dashboard.show();
    chatInfo();
  }
  function showChat() {
    view = 'chat';
    if (window.innerWidth <= 900) root.classList.remove('side-shown');
    home.hidden = true;
    chat.hidden = false;
    root.dataset.view = 'chat';
    dashboard.hide();
    chatInfo();
    // v0.9.27: back to where the reader was (the end, when they were there); it used to force the end
    restoreFeed($('feed'));
    window.setTimeout(() => ($('prompt') as HTMLTextAreaElement).focus(), 30);
  }
  async function ask(text: string, fresh = false) {
    try {
      const feed = $('feed');
      if (fresh && feed.querySelector('.message')) await roomActions().create();
      showChat();
      const prompt = $('prompt') as HTMLTextAreaElement;
      prompt.value = text;
      prompt.dispatchEvent(new Event('input'));
      ($('composer') as HTMLFormElement).requestSubmit();
      void sidebar.refresh();
    } catch (e) {
      d.notice((e as Error).message);
    }
  }
  function renameChat() {
    const input = el('input', 'ws-inline');
    input.value = chatTitle.textContent || '';
    chatTitle.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      input.replaceWith(chatTitle);
      if (save && input.value.trim()) void sidebar.rename(input.value.trim()).then(chatInfo);
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    };
    input.onblur = () => finish(true);
  }

  // in-chat search
  let hits: HTMLElement[] = [];
  let hit = -1;
  function clearFind() {
    for (const m of document.querySelectorAll('.message.ws-hit, .message.ws-hit-now'))
      m.classList.remove('ws-hit', 'ws-hit-now');
    hits = [];
    hit = -1;
    findBox.value = '';
  }
  findBox.oninput = () => {
    const q = findBox.value.trim().toLocaleLowerCase('tr');
    for (const m of document.querySelectorAll('.message.ws-hit, .message.ws-hit-now'))
      m.classList.remove('ws-hit', 'ws-hit-now');
    hits = q
      ? [...document.querySelectorAll<HTMLElement>('#feed .message')].filter((m) =>
          (m.textContent || '').toLocaleLowerCase('tr').includes(q),
        )
      : [];
    for (const m of hits) m.classList.add('ws-hit');
    hit = -1;
    step();
  };
  function step() {
    if (!hits.length) return;
    hits[hit]?.classList.remove('ws-hit-now');
    hit = (hit + 1) % hits.length;
    hits[hit].classList.add('ws-hit-now');
    hits[hit].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  findBox.onkeydown = (e) => {
    if (e.key === 'Enter') step();
    if (e.key === 'Escape') {
      clearFind();
      findBox.hidden = true;
    }
  };

  const feed = $('feed');
  function stamp(m: HTMLElement) {
    if (m.classList.contains('agent') && m.dataset.answerModel !== undefined)
      m.dataset.wsMeta = answerLine(m.dataset.answerModel, Number(m.dataset.answerAt) || 0);
    else if (m.classList.contains('user'))
      m.dataset.wsMeta = answerLine('', Number(m.dataset.sentAt) || 0);
  }
  new MutationObserver((records) => {
    let added = false;
    for (const r of records)
      for (const n of r.addedNodes)
        if (n instanceof HTMLElement && n.classList.contains('message')) {
          stamp(n);
          added = true;
        }
    if (added && on) chatInfo();
  }).observe(feed, { childList: true });
  document.addEventListener('charles-language', () => {
    for (const m of feed.querySelectorAll<HTMLElement>('.message[data-ws-meta]')) stamp(m);
  });

  // ── Settings: a roomier window with a side menu ───────────────────────────
  function decorateSettings() {
    const nav = document.getElementById('settings-categories');
    if (!nav || nav.dataset.wsIcons) return;
    nav.dataset.wsIcons = '1';
    for (const b of nav.querySelectorAll<HTMLButtonElement>('button[data-category]')) {
      const ic = icon(SETTINGS_ICONS[b.dataset.category || ''] || 'sliders', 'ws-nav-icon');
      b.prepend(ic);
    }
  }
  function openSettings(category?: string) {
    decorateSettings();
    $('settings-toggle').click();
    if (category)
      window.setTimeout(
        () => (document.querySelector(`#settings-categories [data-category=${category}]`) as HTMLElement | null)?.click(),
        30,
      );
  }

  // ── Enter / leave ──────────────────────────────────────────────────────────
  let switchTimer = 0;
  function switching() {
    // v0.9.27: the chat's place is kept by chat/follow.ts (the message on screen, not a pixel count)
    holdFeed($('feed'), 'workspace');
    document.body.classList.add('ws-switching');
    window.clearTimeout(switchTimer);
    switchTimer = window.setTimeout(switched, 1500);
  }
  function switched() {
    window.clearTimeout(switchTimer);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.body.classList.remove('ws-switching');
        // hidden right now (the island shows its shelf, the app window its home page):
        // chat/follow.ts puts it back in place when it is shown
        releaseFeed($('feed'), 'workspace');
      }),
    );
  }
  async function enter() {
    switching();
    try {
      await api.workspace(true);
      if(!on) apply(await api.workspaceState());
    } catch (e) {
      switched();
      d.notice((e as Error).message);
    }
  }
  async function leave() {
    switching();
    try {
      await api.workspace(false);
    } catch (e) {
      d.notice((e as Error).message);
      // v0.7.2: never leave the user without Charles: fall back to the island
      try {
        apply(await api.workspaceState());
      } catch {
        apply({ on: false });
      }
      if (!on) void api.expand?.(true).catch(() => {});
    }
  }
  function apply(state: { on?: boolean; maximized?: boolean } | null) {
    maximized = !!state?.maximized;
    root.classList.toggle('maximized', maximized);
    maxB.replaceChildren(icon(maximized ? 'restore' : 'maximize'));
    maxB.dataset.tip = maximized ? 'Önceki boyuta dön' : 'Ekranı kapla';
    maxB.setAttribute('aria-label', maxB.dataset.tip);
    const next = !!state?.on;
    if (next === on) {
      if (document.body.classList.contains('ws-switching')) switched();
      return;
    }
    if (!document.body.classList.contains('ws-switching')) switching();
    document.body.classList.remove('keyboard-nav');
    $('skip-to-prompt').blur();
    on = next;
    document.body.classList.toggle('workspace', on);
    root.hidden = !on;
    for (const dlg of ['settings-panel', 'sessions-panel'])
      (document.getElementById(dlg) as HTMLDialogElement | null)?.close?.();
    document.querySelector<HTMLDialogElement>('dialog.checkpoint-dialog[open]')?.close?.();
    if (on) {
      requestAnimationFrame(publishTitle);
      decorateSettings();
      petSlot.append(pet);
      chatBody.append(content);
      borrowModes();
      void sidebar.refresh();
      // v0.9.25: an approval or a question that waits is shown, not hidden behind the home page
      if(returnToAgents) {returnToAgents=false; showChat(); showSubagentsPane(false);}
      else if (document.querySelector('#requests .request')) showChat();
      else showHome();
    } else {
      returnToAgents=agentsB.classList.contains('has-tasks');
      panelSide.hide();
      dashboard.hide();
      sidebar.closeMenu();
      usageFlyout.close();
      hideSubagentsPane();
      clearFind();
      returnModes();
      contentHome.parent.insertBefore(content, contentHome.next);
      petHome.parent.insertBefore(pet, petHome.next);
    }
    switched();
  }
  api.onWorkspace?.((v: any) => {
    apply(v);
    refreshDrag();
  });
  // Keep the OS caption active even when the renderer cannot deliver a frame.
  // Only a real modal may cover the title strip. Refresh hit bounds without
  // toggling drag on every focus, resize or workspace-state notification.
  let dragTimer = 0;
  function refreshDrag() {
    if (on) publishTitle();
  }
  window.addEventListener('focus', refreshDrag);
  window.addEventListener('resize', () => {
    window.clearTimeout(dragTimer);
    dragTimer = window.setTimeout(refreshDrag, 250);
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshDrag());
  document.addEventListener('ws-modal-closed', refreshDrag);
  for (const id of ['settings-panel', 'sessions-panel']) document.getElementById(id)?.addEventListener('close', refreshDrag);
  // Mail explained from the island bubble while the window is open → show the chat.
  api.onMailExplain?.(() => {
    if (on) showChat();
  });
  // v0.9.25: a new approval card while the home page is open brings the chat forward
  document.addEventListener('charles-request', (e) => {
    if (on && view === 'home' && (e as CustomEvent).detail?.open) showChat();
  });
  void api.workspaceState?.().then(apply).catch(() => {});

  return { isOpen: () => on, enter, leave, showChat, showHome, openSettings };
}
