// v0.7.2: the side panel of the app window's chat (like the Codex and ChatGPT apps): files the
// AI wrote, code blocks from the answers and the terminal output open on the right, in tabs,
// with line numbers, copy and "open in" buttons (VS Code, the default app, the folder).
import { el, icon, iconButton } from './icons';
import { highlightInto, languageOfFile, LANGUAGE_NAMES } from '../chat/highlight';
import { liveText, stickToBottom } from '../chat/follow';

import { artifact, answerArtifacts, previewInto } from './artifacts';
import {sideThread} from '../chat/links';
import {t as translate} from '../settings/i18n';
type Tab = {
  question?:ReturnType<typeof sideThread>;
  id: string;
  kind: 'file' | 'code' | 'terminal' | 'question';
  title: string;
  path?: string;
  language: string;
  text: string;
  note?: string;
  preview?: boolean;
  interactive?: boolean;
};

export type SidePanelDeps = { api: any; notice: (s: string) => void; isOpen: () => boolean };

export function sidePanel(d: SidePanelDeps) {
  const { api } = d;
  const tabs: Tab[] = [];
  let active = '';
  let paintedTab = '';
  let codeCount = 0;

  const panel = el('aside', 'ws-panel');
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Yan panel');
  const splitter = el('div', 'ws-panel-split');
  splitter.setAttribute('role', 'separator');
  splitter.setAttribute('aria-orientation', 'vertical');
  const tabBar = el('div', 'ws-panel-tabs');
  tabBar.setAttribute('role', 'tablist');
  const closePanel = iconButton('x', 'Paneli kapat', () => hide(), 'ws-icon ws-panel-close');
  const ask = iconButton('chat', translate('Yan soru'), () => requestQuestion(), 'ws-icon ws-panel-ask');
  const head = el('div', 'ws-panel-head', tabBar, ask, closePanel);
  const crumbs = el('div', 'ws-panel-crumbs');
  const copyB = iconButton('copy', 'Kopyala', () => void copy());
  const reloadB = iconButton('refresh', 'Dosyayı yeniden oku', () => void reload());
  const openB = el('button', 'ws-open-menu', icon('external'), el('span', '', 'Aç'), icon('chevronDown'));
  openB.type = 'button';
  openB.title = 'Başka bir programda aç';
  const openMenu = el('div', 'ws-menu ws-open-list');
  openMenu.hidden = true;
  const menuItems = new Map<string, HTMLButtonElement>();
  for (const [how, ic, label] of [
    ['vscode', 'code', 'Visual Studio Code ile aç'],
    ['github', 'github', 'GitHub Desktop ile aç'],
    ['default', 'window', 'Varsayılan uygulamada aç'],
    ['notepadpp', 'file', 'Notepad++ ile aç'],
    ['terminal', 'terminal', 'Terminalde aç'],
    ['-', '', ''],
    ['folder', 'folder', 'Klasörde aç'],
    ['saveas', 'download', 'Farklı kaydet…'],
  ]) {
    if (how === '-') {
      openMenu.append(el('i', 'ws-menu-sep'));
      continue;
    }
    const b = el('button', '', icon(ic, 'app-' + how), el('span', '', label));
    b.type = 'button';
    b.onclick = () => {
      openMenu.hidden = true;
      void openWith(how);
    };
    menuItems.set(how, b);
    openMenu.append(b);
  }
  openB.onclick = (e) => {
    e.stopPropagation();
    openMenu.hidden = !openMenu.hidden;
  };
  document.addEventListener('pointerdown', (e) => {
    if (!openMenu.hidden && !openMenu.contains(e.target as Node) && !openB.contains(e.target as Node)) openMenu.hidden = true;
  });
  const openWrap = el('span', 'ws-open-wrap', openB, openMenu);
  const findB = iconButton('searchFile', 'Dosyada ara', () => toggleFind());
  const findBox = el('input', 'ws-panel-find');
  findBox.type = 'search';
  findBox.placeholder = 'Dosyada ara';
  findBox.setAttribute('aria-label', 'Dosyada ara');
  // v0.7.4: the search box is its own row under the toolbar (in the toolbar it pushed the
  // buttons out of a narrow panel)
  const findClose = iconButton('x', 'Aramayı kapat', () => toggleFind(), 'ws-icon ws-find-x');
  const findCount = el('small', 'ws-find-count', '');
  const findRow = el('div', 'ws-panel-findrow', icon('search'), findBox, findCount, findClose);
  findRow.hidden = true;
  const switchView = el('button', 'ws-artifact-switch');
  switchView.type = 'button';
  switchView.hidden = true;
  switchView.onclick = () => {
    const t = current();
    if (!t?.interactive) return;
    t.preview = !t.preview;
    paint();
  };
  const toolbar = el('div', 'ws-panel-bar', crumbs, el('span', 'ws-panel-actions', switchView, findB, reloadB, copyB, openWrap));
  const top = el('div', 'ws-panel-top', toolbar, findRow);
  const body = el('div', 'ws-panel-body');
  const empty = el(
    'div',
    'ws-panel-empty',
    icon('window'),
    el('strong', '', 'Yan panel'),
    el('p', '', 'Charles bir dosya yazınca, kod verince ya da komut çalıştırınca burada açılır. Kod kutularındaki panel düğmesiyle de açabilirsin.'),
  );
  panel.append(splitter, head, top, body);

  // width, remembered on this computer
  let width = 520;
  try {
    width = Number(localStorage.getItem('charles-side-panel')) || 520;
  } catch {}
  const setWidth = (w: number) => {
    width = Math.max(340, Math.min(Math.round(window.innerWidth * 0.62), Math.round(w)));
    panel.parentElement?.style.setProperty('--panel-w', width + 'px');
  };
  setWidth(width);
  splitter.onpointerdown = (e) => {
    e.preventDefault();
    splitter.setPointerCapture(e.pointerId);
    const x0 = e.clientX,
      w0 = width;
    splitter.onpointermove = (m) => setWidth(w0 + (x0 - m.clientX));
    splitter.onpointerup = () => {
      splitter.onpointermove = null;
      splitter.onpointerup = null;
      try {
        localStorage.setItem('charles-side-panel', String(width));
      } catch {}
    };
  };

  function current() {
    return tabs.find((t) => t.id === active) || null;
  }
  function show() {
    // v1.1.0 / v1.1.2: review, subagents, and files share the right column; one open at a time.
    for (const other of panel.parentElement?.querySelectorAll<HTMLElement>(':scope > .ws-panel') || []) {
      if (other !== panel) other.hidden = true;
    }
    setWidth(width);
    panel.hidden = false;
    panel.closest('.ws-chat-view')?.classList.add('with-panel');
  }
  function dropQuestion(){
    const q=tabs.find(x=>x.question);
    if(!q)return;
    q.question!.dispose();
    tabs.splice(tabs.indexOf(q),1);
    if(active===q.id)active=tabs[0]?.id||'';
    paint();
  }
  function requestQuestion(){
    const existing=tabs.find(t=>t.question);
    if(existing){
      active=existing.id;
      show();
      paint();
      existing.question!.focus();
    } else document.dispatchEvent(new CustomEvent('charles-request-side'));
  }
  document.addEventListener('charles-side-question',(e:any)=>{
    dropQuestion();
    const question=sideThread(api,e.detail);
    open({id:'side-ask',kind:'question',title:translate('Yan soru'),language:'',text:'',question});
    window.setTimeout(()=>question.focus(),60);
  });
  let generation = 0;
  document.addEventListener('charles-conversation-reset', () => {
    generation++;
    hide();
    tabs.length = 0;
    commands.clear();
    active = paintedTab = terminal = '';
    paint();
  });
  new MutationObserver(()=>{if(panel.hidden)dropQuestion();}).observe(panel,{attributeFilter:['hidden']});
  function hide() {
    dropQuestion();
    panel.hidden = true;
    const view = panel.closest('.ws-chat-view');
    if (view && ![...view.querySelectorAll<HTMLElement>(':scope > .ws-panel')].some((p) => !p.hidden)) view.classList.remove('with-panel');
  }
  function toggle() {
    if (panel.hidden) {
      show();
      paint();
    } else hide();
  }

  /** `reveal` false: the tab is added or updated but the panel stays as it is (v0.7.4). */
  function open(tab: Tab, reveal = true) {
    const old = tabs.findIndex((t) => t.id === tab.id);
    if (old >= 0) tabs[old] = tab;
    else tabs.push(tab);
    while (tabs.length > 8) tabs.splice(tabs.findIndex(t=>!t.question),1);
    if (reveal || panel.hidden || !active) active = tab.id;
    if (reveal) show();
    if (!panel.hidden) {
      if (!reveal && (current()?.question || (current()?.preview && current()?.id !== tab.id))) paintTabs();
      else paint();
    }
  }
  function closeTab(id: string) {
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    tabs[i].question?.dispose();
    tabs.splice(i, 1);
    if (active === id) active = tabs[Math.max(0, i - 1)]?.id || '';
    if (!tabs.length) hide();
    paint();
  }

  function paintTabs() {
    ask.hidden=tabs.some(t=>t.question);
    tabBar.replaceChildren(
      ...tabs.map((t) => {
        const name = el('span', 'ws-tab-name', t.title);
        name.translate = false;
        const b = el(
          'div',
          'ws-tab' + (t.id === active ? ' on' : ''),
          icon(t.question?'chat':t.interactive ? 'window' : t.kind === 'terminal' ? 'terminal' : t.kind === 'file' ? 'file' : 'code'),
          name,
        );
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(t.id === active));
        b.title = t.path || t.title;
        b.onclick = () => {
          active = t.id;
          paint();
        };
        const x = iconButton('x', t.title + ' sekmesini kapat', () => closeTab(t.id), 'ws-icon ws-tab-x');
        x.addEventListener('click', (e) => e.stopPropagation());
        b.append(x);
        return b;
      }),
    );
    const selected=tabBar.querySelector<HTMLElement>('.on');
    if(selected)tabBar.scrollLeft=Math.max(0,selected.offsetLeft-tabBar.offsetLeft+selected.offsetWidth-tabBar.clientWidth);
  }
  function paint() {
    paintTabs();
    const t = current();
    // v0.9.16: a redraw of the tab being read keeps its place
    const same = t && t.id === paintedTab;
    const top = body.scrollTop, left = body.scrollLeft;
    paintedTab = t?.id || '';
    if (!same || t?.preview) {
      findRow.hidden = selBar.hidden = editBar.hidden = openMenu.hidden = true;
      findBox.value = '';
    }
    switchView.hidden = !t?.interactive;
    switchView.textContent = translate(t?.preview ? 'Kaynak kodu' : 'Önizleme');
    findB.hidden = !!t?.preview;
    body.classList.toggle('is-artifact', !!t?.preview);
    crumbs.replaceChildren();
    body.replaceChildren();
    toolbar.hidden = !t || !!t.question;
    panel.classList.toggle('question-panel',!!t?.question);
    if(t?.question){body.append(t.question.box);return;}
    if (!t) {
      body.append(empty);
      return;
    }
    if (t.path) {
      const parts = t.path.split(/[\\/]/).filter(Boolean);
      const shown = parts.slice(-3);
      shown.forEach((p, i) => {
        if (i) crumbs.append(icon('chevronRight'));
        const s = el('span', i === shown.length - 1 ? 'last' : '', p);
        s.translate = false;
        crumbs.append(s);
      });
      crumbs.title = t.path;
    } else crumbs.append(el('span', 'last', t.kind === 'terminal' ? 'Terminal' : LANGUAGE_NAMES[t.language] || 'Kod'));
    // files open in other programs; code from an answer can only be saved
    openWrap.hidden = t.kind === 'terminal';
    // code from an answer: "Klasörde aç" only once it has been written to a file
    for (const [how, b] of menuItems) b.hidden = !t.path && how === 'folder';
    reloadB.hidden = !t.path;
    if (t.preview) {
      void previewInto(body, api, t.text);
      return;
    }
    if (t.note) body.append(el('p', 'ws-panel-note', t.note));
    if (t.kind === 'terminal') {
      const pre = el('pre', 'ws-term');
      pre.textContent = t.text;
      body.append(pre);
      // the panel body scrolls here (.ws-term has no scroll of its own)
      if (same) body.scrollTop = top;
      stickToBottom(body, !same);
      return;
    }
    // code with line numbers
    const lines = t.text.split('\n');
    if (lines.length > 1 && lines.at(-1) === '') lines.pop();
    const gutter = el('pre', 'ws-gutter');
    gutter.textContent = lines.map((_, i) => i + 1).join('\n');
    gutter.setAttribute('aria-hidden', 'true');
    const code = el('code');
    highlightInto(code, lines.join('\n'), t.language);
    const pre = el('pre', 'ws-code', code);
    pre.translate = false;
    body.append(el('div', 'ws-code-view', gutter, pre));
    if (same) body.scrollTo(left, top);
  }

  async function copy() {
    const t = current();
    if (!t) return;
    try {
      await api.copy(t.text);
      copyB.classList.add('done');
      window.setTimeout(() => copyB.classList.remove('done'), 1200);
    } catch (e) {
      d.notice((e as Error).message);
    }
  }
  async function openWith(how: string) {
    const t = current();
    if (!t) return;
    try {
      if (!t.path) {
        const ext =
          ({ python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', html: 'html', css: 'css', json: 'json', bash: 'sh', sh: 'sh', powershell: 'ps1', sql: 'sql', java: 'java', cpp: 'cpp', c: 'c', cs: 'cs', go: 'go', rust: 'rs' } as Record<string, string>)[t.language] || 'txt';
        const name = 'kod-' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.' + ext;
        if (how === 'saveas') {
          await api.fileSaveText(name, t.text);
          return;
        }
        // write it once into Charles' chat folder; from then on it is a normal file tab
        t.path = await api.fileWriteCode(name, t.text);
        t.title = name;
        t.kind = 'file';
        paint();
      }
      // v1.0.0: a program or script is shown in its folder, never run (main.cjs file-open)
      if ((await api.fileOpen(t.path, how)) === 'folder')
        d.notice('Bu bir program ya da betik dosyası; çalıştırılmadı, bulunduğu klasör açıldı.');
    } catch (e) {
      d.notice((e as Error).message);
    }
  }

  // ── in-file search ─────────────────────────────────────────────────────────
  function toggleFind() {
    findRow.hidden = !findRow.hidden;
    findB.classList.toggle('on', !findRow.hidden);
    selBar.hidden = true;
    if (!findRow.hidden) findBox.focus();
    else {
      findBox.value = '';
      findCount.textContent = '';
      (CSS as any).highlights?.delete('ws-find');
      paint();
    }
  }
  findBox.oninput = () => markFind();
  findBox.onkeydown = (e) => {
    if (e.key === 'Enter') markFind(true);
    if (e.key === 'Escape') toggleFind();
  };
  let findAt = -1;
  function markFind(next = false) {
    const pre = body.querySelector<HTMLElement>('.ws-code, .ws-term');
    const q = findBox.value.trim().toLocaleLowerCase('tr');
    if (!pre || !q) {
      (CSS as any).highlights?.delete('ws-find');
      findCount.textContent = '';
      return;
    }
    const text = (pre.textContent || '').toLocaleLowerCase('tr');
    const total = text.split(q).length - 1;
    findAt = text.indexOf(q, next ? findAt + 1 : 0);
    if (findAt < 0) findAt = text.indexOf(q);
    if (findAt < 0) {
      (CSS as any).highlights?.delete('ws-find');
      findCount.textContent = '0';
      return;
    }
    findCount.textContent = text.slice(0, findAt).split(q).length + ' / ' + total;
    const range = rangeAt(pre, findAt, findAt + q.length);
    if (!range) return;
    // v0.7.4: marked with a CSS highlight, not the text selection, so typing in the search
    // box keeps going (selecting moved the focus into the code after the first letters)
    const reg = (CSS as any).highlights;
    const H = (window as any).Highlight;
    if (reg && H) reg.set('ws-find', new H(range));
    else {
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    range.startContainer.parentElement?.scrollIntoView({ block: 'nearest' });
  }
  function rangeAt(root: HTMLElement, start: number, end: number) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let pos = 0;
    const range = document.createRange();
    let started = false;
    while (walk.nextNode()) {
      const n = walk.currentNode as Text;
      const len = n.data.length;
      if (!started && start <= pos + len) {
        range.setStart(n, start - pos);
        started = true;
      }
      if (started && end <= pos + len) {
        range.setEnd(n, end - pos);
        return range;
      }
      pos += len;
    }
    return null;
  }

  // ── selection: "Sohbete ekle" and "Düzenle" (with "Düzenlemeyi açıkla…") ──
  const selBar = el('div', 'ws-sel-bar');
  selBar.hidden = true;
  const addChat = el('button', '', 'Sohbete ekle');
  addChat.type = 'button';
  const editSel = el('button', '', 'Düzenle');
  editSel.type = 'button';
  // v0.7.4: "Düzeltme öner" asks the AI to review the selected part and suggest a fix
  const fixSel = el('button', '', 'Düzeltme öner');
  fixSel.type = 'button';
  selBar.append(addChat, editSel, fixSel);
  const editBar = el('form', 'ws-edit-bar');
  editBar.hidden = true;
  const editInput = el('input');
  editInput.placeholder = 'Düzenlemeyi açıkla…';
  editInput.setAttribute('aria-label', 'Düzenlemeyi açıkla');
  const editSend = iconButton('arrowUp', 'Gönder', () => editBar.requestSubmit(), 'ws-icon ws-send');
  editSend.type = 'submit';
  editBar.append(editInput, editSend);
  panel.append(selBar, editBar);
  let picked: { text: string; from: number; to: number } | null = null;
  function selectionInCode() {
    const sel = getSelection();
    const pre = body.querySelector<HTMLElement>('.ws-code, .ws-term');
    if (!sel || sel.isCollapsed || !pre || !pre.contains(sel.anchorNode) || !pre.contains(sel.focusNode)) return null;
    const text = sel.toString();
    if (!text.trim()) return null;
    const r = sel.getRangeAt(0);
    const before = document.createRange();
    before.setStart(pre, 0);
    before.setEnd(r.startContainer, r.startOffset);
    const from = before.toString().split('\n').length;
    return { text, from, to: from + text.replace(/\n$/, '').split('\n').length - 1, rect: r.getBoundingClientRect() };
  }
  body.addEventListener('mouseup', () =>
    window.setTimeout(() => {
      const s = selectionInCode();
      if (!s) {
        if (editBar.hidden) selBar.hidden = true;
        return;
      }
      picked = { text: s.text, from: s.from, to: s.to };
      const box = panel.getBoundingClientRect();
      selBar.hidden = false;
      selBar.style.left = Math.max(8, Math.min(box.width - 300, s.rect.left - box.left)) + 'px';
      selBar.style.top = Math.max(8, s.rect.bottom - box.top + 8) + 'px';
    }, 0),
  );
  body.addEventListener('scroll', () => {
    selBar.hidden = true;
  });
  // clicking anywhere else closes the selection buttons
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Node;
    if (!selBar.hidden && !selBar.contains(t) && !body.contains(t)) selBar.hidden = true;
  });
  function quote() {
    const t = current();
    if (!t || !picked) return '';
    const where = t.path
      ? `\`${t.path}\` (satır ${picked.from}${picked.to > picked.from ? '–' + picked.to : ''})`
      : t.kind === 'terminal'
        ? 'Terminal çıktısı'
        : 'Koddan bir parça';
    return `${where}:\n\`\`\`${t.kind === 'terminal' ? 'text' : t.language || ''}\n${picked.text.replace(/\n$/, '')}\n\`\`\``;
  }
  addChat.onclick = () => {
    const prompt = document.getElementById('prompt') as HTMLTextAreaElement | null;
    const q = quote();
    if (!prompt || !q) return;
    prompt.value = (prompt.value.trim() ? prompt.value.trimEnd() + '\n\n' : '') + q + '\n\n';
    prompt.dispatchEvent(new Event('input'));
    selBar.hidden = true;
    getSelection()?.removeAllRanges();
    prompt.focus();
    prompt.setSelectionRange(prompt.value.length, prompt.value.length);
  };
  fixSel.onclick = () => {
    const q = quote();
    const prompt = document.getElementById('prompt') as HTMLTextAreaElement | null;
    if (!q || !prompt) return;
    prompt.value = `${q}\n\nBu kısmı incele: hataları, riskli yerleri ve iyileştirilebilecek noktaları kısaca açıkla, ardından düzeltilmiş hâlini kod kutusunda öner. Dosyayı değiştirme.`;
    prompt.dispatchEvent(new Event('input'));
    selBar.hidden = true;
    picked = null;
    getSelection()?.removeAllRanges();
    (document.getElementById('composer') as HTMLFormElement | null)?.requestSubmit();
  };
  editSel.onclick = () => {
    selBar.hidden = true;
    editBar.hidden = false;
    editInput.value = '';
    editInput.focus();
  };
  editInput.onkeydown = (e) => {
    if (e.key === 'Escape') {
      editBar.hidden = true;
      picked = null;
    }
  };
  editBar.onsubmit = (e) => {
    e.preventDefault();
    const what = editInput.value.trim();
    const q = quote();
    if (!what || !q) return;
    const t = current();
    const prompt = document.getElementById('prompt') as HTMLTextAreaElement | null;
    if (!prompt) return;
    prompt.value =
      (t?.path ? `${q}\n\nBu dosyada yalnızca seçili kısmı düzenle: ${what}` : `${q}\n\nBu kodu düzenle: ${what}`);
    prompt.dispatchEvent(new Event('input'));
    editBar.hidden = true;
    picked = null;
    getSelection()?.removeAllRanges();
    (document.getElementById('composer') as HTMLFormElement | null)?.requestSubmit();
  };
  async function loadFile(file: string, note = '', { silent = false } = {}) {
    const room = generation;
    try {
      const f = await api.filePreview(file);
      if (room !== generation) return;
      const interactive = !f.truncated && !f.binary && /\.(?:html?|svg)$/i.test(f.name) && !!artifact(f.text, languageOfFile(f.name));
      open({
        id: 'file:' + f.path,
        interactive, preview: interactive,
        kind: 'file',
        title: f.name,
        path: f.path,
        language: languageOfFile(f.name),
        text: f.binary ? '' : f.text,
        note: f.binary
          ? 'Bu dosya metin değil; “Aç” ile ilgili programda açabilirsin.'
          : f.truncated
            ? 'Dosya büyük: ilk 600 KB gösteriliyor.'
            : note,
      }, interactive && d.isOpen() && !current()?.question);
    } catch (e) {
      // the file may be outside the allowed folders or deleted again
      const msg = String((e as Error)?.message || '');
      if (silent || /çalışma klasörünün veya seçili projenin dışında/i.test(msg)) return;
      if (d.isOpen()) d.notice(msg);
    }
  }
  async function reload() {
    const t = current();
    if (t?.path) await loadFile(t.path);
  }

  function addPreview(value: NonNullable<ReturnType<typeof artifact>>, reveal: boolean) {
    const existing = tabs.find(t => t.interactive && t.text.trim() === value.text);
    if (existing) {
      if (reveal) open({ ...existing, preview: true });
      return;
    }
    open({ id: 'preview:' + ++codeCount, kind: 'code', title: value.title || translate('Etkileşimli önizleme'),
      language: value.language, text: value.text, interactive: true, preview: true }, reveal);
  }
  document.addEventListener('charles-answer-ready', (event: CustomEvent<string>) => {
    const values = answerArtifacts(event.detail);
    for (const value of values) addPreview(value, d.isOpen() && !current()?.question);
  });

  // code blocks: "Yan panelde aç"
  document.addEventListener('charles-code-panel', (e: any) => {
    if (!d.isOpen()) return;
    const { code, language } = e.detail || {};
    const value = artifact(code, language, true);
    if (value) return addPreview(value, true);
    codeCount++;
    open({
      id: 'code:' + codeCount,
      kind: 'code',
      title: (LANGUAGE_NAMES[language] || 'Kod') + (codeCount > 1 ? ' ' + codeCount : ''),
      language: language || '',
      text: String(code || ''),
    });
  });
  // what the AI does: written files and commands
  let terminal = '';
  const commands = new Map<string, string>();
  // v0.7.4: Charles' own work (drawing a picture, its chat folder, its data) is not shown; the
  // panel collects tabs silently. Only an explicit click reveals it.
  const internal = (p: string) =>
    /(chat-workspace|AppData[\\/]Roaming[\\/]Charles|[\\/]\.codex[\\/]|generated_images|[\\/]providers[\\/]workspace)/i.test(String(p || '')) ||
    /\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(String(p || ''));
  document.addEventListener('charles-activity', (e: any) => {
    const { item, replaying } = e.detail || {};
    if (!item || replaying || !d.isOpen()) return;
    if (item.type === 'fileChange' && item.status === 'completed') {
      for (const c of (item.changes || []).slice(0, 4))
        if (c?.path && c.kind?.type !== 'delete' && (!internal(c.path) || /\.(?:html?|svg)$/i.test(c.path))) void loadFile(c.path, '', { silent: true });
    }
    if (item.type === 'commandExecution') {
      if (!item.cwd || internal(item.cwd) || internal(item.command || '')) return;
      commands.set(item.id, `$ ${item.command || ''}\n${item.aggregatedOutput || ''}`.trimEnd());
      terminal = [...commands.values()].slice(-20).join('\n\n');
      const was = tabs.find((t) => t.id === 'terminal');
      if (was) {
        was.text = terminal;
        // v0.9.16: running output is added in place; a redraw per line reset the scroll
        const live = active === 'terminal' && !panel.hidden ? body.querySelector<HTMLElement>('.ws-term') : null;
        if (live) {
          liveText(live, terminal);
          stickToBottom(body);
        } else if (active === 'terminal' && !panel.hidden) paint();
      } else open({ id: 'terminal', kind: 'terminal', title: 'Terminal', language: '', text: terminal }, false);
    }
  });

  paint();
  return { element: panel, toggle, hide, open, loadFile, requestQuestion, clear: () => {dropQuestion();tabs.length=0;} };
}
