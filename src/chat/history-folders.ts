import { icon } from '../workspace/icons';

export const FOLDER_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.2c0-1 .8-1.7 1.7-1.7h4.1l2 2.2h7.5c1 0 1.7.8 1.7 1.7v8.4c0 1-.8 1.7-1.7 1.7H5.2c-1 0-1.7-.8-1.7-1.7Z"/><path d="M3.5 10h17"/></svg>';

export function historyFolders(
  api: any,
  open: (id: string) => Promise<void>,
  changed: (s: any) => Promise<void>,
  notice: (text: string) => void,
) {
  const list = document.getElementById('history-list')!;
  const search = document.getElementById('history-search') as HTMLInputElement;
  let state: any = { folders: [], rooms: [], auto: true },
    current: string | null = null,
    request = 0,
    hits: Set<string> | null = null,
    timer = 0,
    seq = 0;
  // v1.0.0: the folder name editor; empty (and hidden) unless a folder is being created
  const toolbar = document.createElement('div');
  toolbar.className = 'folder-toolbar';
  list.before(toolbar);
  const breadcrumbs = document.createElement('nav');
  breadcrumbs.className = 'folder-path';
  breadcrumbs.setAttribute('aria-label', 'Klasör yolu');
  list.before(breadcrumbs);
  const run = async (fn: () => Promise<any>) => {
    try {
      await fn();
    } catch (e) {
      notice((e as Error).message);
    }
  };
  const button = (text: string, fn: () => any, label = text) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.setAttribute('aria-label', label);
    b.onclick = () => void run(fn);
    return b;
  };
  async function refresh() {
    const seq = ++request;
    const value = await api.foldersRead({island:true,current,folders:current?[current]:[],
      search:!!search.value.trim(),hits:hits ? [...hits] : []});
    if (seq !== request) return;
    state = value;
    if (current && !state.folders.some((f: any) => f.id === current)) { current = null; await refresh(); return; }
    paint();
  }
  async function edit(value: any) {
    await api.foldersEdit(value);
    await refresh();
  }
  function editor(container: HTMLElement, value: string, save: (name: string) => Promise<void>) {
    const input = document.createElement('input');
    input.value = value;
    input.maxLength = 60;
    input.setAttribute('aria-label', 'Klasör veya sohbet adı');
    container.replaceChildren(
      input,
      button('Kaydet', () => save(input.value)),
      button('Vazgeç', async () => paint()),
    );
    input.focus();
    input.select();
    input.onkeydown = (e) => {
      if (e.key === 'Enter') void run(() => save(input.value));
      if (e.key === 'Escape') {
        e.stopPropagation();
        paint();
      }
    };
  }
  function drop(target: HTMLElement, parentId: string | null) {
    target.ondragover = (e) => {
      if (!e.dataTransfer?.types.includes('application/x-charles-history')) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      target.classList.add('drop-target');
    };
    target.ondragleave = () => target.classList.remove('drop-target');
    target.ondrop = (e) => {
      const raw = e.dataTransfer?.getData('application/x-charles-history');
      if (!raw) return;
      e.preventDefault();
      e.stopPropagation();
      target.classList.remove('drop-target');
      void run(async () => {
        const data = JSON.parse(raw);
        await edit(
          data.kind === 'folder'
            ? { action: 'move-folder', id: data.id, parentId }
            : { action: 'move-chat', roomId: data.id, parentId },
        );
      });
    };
  }
  function draggable(target: HTMLElement, kind: string, id: string) {
    target.draggable = true;
    target.ondragstart = (e) => {
      e.dataTransfer!.setData('application/x-charles-history', JSON.stringify({ kind, id }));
      e.dataTransfer!.effectAllowed = 'move';
    };
  }
  function destination(
    actions: HTMLElement,
    save: (id: string | null) => Promise<void>,
    exclude?: string,
  ) {
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Hedef klasör');
    select.add(new Option('Klasörsüz', ''));
    const path = (f: any): string => {
      const p = state.folders.find((x: any) => x.id === f.parentId);
      return p ? path(p) + ' / ' + f.name : f.name;
    };
    for (const f of state.folders.filter((f: any) => f.id !== exclude))
      select.add(new Option(path(f), f.id));
    actions.replaceChildren(
      select,
      button('Taşı', () => save(select.value || null)),
      button('Vazgeç', async () => paint()),
    );
  }
  // v1.0.0: one header row: search, "Yeni sohbet" and "Yeni klasör" as icon buttons, and one
  // "Düzenle" menu with "AI ile düzenle" and the "AI ile otomatik" switch (it was four styles in a row).
  const head = search.parentElement!;
  const create = button('', async () => {
    closeMenu();
    editor(toolbar, '', async (name) => edit({ action: 'create', name, parentId: current }));
  }, 'Yeni klasör');
  create.className = 'history-icon';
  // no title (the page turns titles into names, ui/no-native-tooltips.ts): the icon says it, a
  // folder with a plus, beside the chat bubble with a plus of "Yeni sohbet"
  const glyph = icon('folder');
  const plus = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  plus.setAttribute('d', 'M12 12.2v5M9.5 14.7h5');
  glyph.append(plus);
  create.append(glyph);
  const menuButton = button('Düzenle', () => (menu.hidden ? openMenu() : closeMenu()));
  menuButton.className = 'history-menu-button';
  menuButton.setAttribute('aria-haspopup', 'true');
  menuButton.setAttribute('aria-expanded', 'false');
  const menu = document.createElement('div');
  menu.className = 'history-menu';
  menu.id = 'history-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', 'Düzenle');
  menuButton.setAttribute('aria-controls', menu.id);
  const classify = button('AI ile düzenle', async () => {
    classify.disabled = true;
    classify.textContent = 'Sınıflandırılıyor…';
    try {
      const r = await api.foldersClassify();
      await refresh();
      notice(r.message);
    } finally {
      classify.disabled = false;
      classify.textContent = 'AI ile düzenle';
      closeMenu();
      paint();
    }
  });
  const auto = document.createElement('label');
  auto.className = 'folder-auto';
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.setAttribute('role', 'switch');
  check.onchange = () => void run(() => edit({ action: 'auto', enabled: check.checked }));
  auto.append(check, 'AI ile otomatik');
  menu.append(classify, auto);
  // v1.1.0: a chat exported on this or another computer (.charles-chat) comes back as a new chat; an
  // icon in the header row, beside "Yeni sohbet" and "Yeni klasör" (its name is its tooltip)
  const importChat = button('', async () => {
    closeMenu();
    const result = await api.chatImport();
    if (!result?.imported) return;
    notice('Sohbet içeri aktarıldı.');
    await refresh();
    await open(result.id);
  }, 'Sohbeti içeri aktar');
  importChat.className = 'history-icon';
  importChat.append(icon('download'));
  const wrap = document.createElement('div');
  wrap.className = 'history-menu-wrap';
  wrap.append(menuButton, menu);
  document.getElementById('add-session')!.after(create, importChat, wrap);
  function openMenu() {
    menu.hidden = false;
    menuButton.setAttribute('aria-expanded', 'true');
    classify.focus();
  }
  function closeMenu(focus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    menuButton.setAttribute('aria-expanded', 'false');
    if (focus) menuButton.focus();
  }
  // Escape closes the menu first (not the whole dialog); a click elsewhere closes it too
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    }
  });
  head.closest('dialog')?.addEventListener('click', (e) => {
    if (!wrap.contains(e.target as Node)) closeMenu();
  });
  head.closest('dialog')?.addEventListener('close', () => closeMenu());
  function paint() {
    toolbar.replaceChildren();
    check.checked = state.auto;
    breadcrumbs.replaceChildren();
    const root = button('Sohbetler', async () => {
      current = null;
      await refresh();
    });
    drop(root, null);
    breadcrumbs.append(root);
    const chain: any[] = [];
    let f = state.folders.find((f: any) => f.id === current);
    while (f) {
      chain.unshift(f);
      f = state.folders.find((x: any) => x.id === f.parentId);
    }
    for (const f of chain) {
      const b = button(f.name, async () => {
        current = f.id;
        await refresh();
      });
      drop(b, f.id);
      breadcrumbs.append(document.createTextNode(' / '), b);
    }
    list.replaceChildren();
    const query = search.value.trim().toLocaleLowerCase('tr');
    for (const f of state.folders.filter((f: any) =>
      query ? f.name.toLocaleLowerCase('tr').includes(query) : f.parentId === current,
    )) {
      const row = document.createElement('div');
      row.className = 'folder-entry';
      row.dataset.folderId = f.id;
      draggable(row, 'folder', f.id);
      drop(row, f.id);
      // v0.7.1 SpecialBeta: a folder icon (like the projects in Claude and Codex) instead of
      // the side arrow, so folders and chats are told apart at a glance.
      const enter = button('', async () => {
        current = f.id;
        search.value = '';
        hits = null;
        ++seq;
        window.clearTimeout(timer);
        await refresh();
      }, f.name);
      enter.className = 'folder-open';
      const icon = document.createElement('span');
      icon.className = 'folder-icon';
      icon.innerHTML = FOLDER_ICON;
      const name = document.createElement('span');
      name.className = 'folder-name';
      name.translate = false;
      name.textContent = f.name;
      enter.append(icon, name);
      const count = document.createElement('small');
      count.className = 'folder-count';
      count.textContent = String(f.count ?? 0);
      enter.append(count);
      const actions = document.createElement('div');
      actions.className = 'utility-actions';
      actions.append(
        button(
          '⋯',
          async () => {
            actions.replaceChildren(
              button('Adlandır', async () =>
                editor(actions, f.name, async (name) => edit({ action: 'rename', id: f.id, name })),
              ),
              button('Taşı', async () =>
                destination(
                  actions,
                  (id) => edit({ action: 'move-folder', id: f.id, parentId: id }),
                  f.id,
                ),
              ),
              button('Kaldır', async () => {
                actions.replaceChildren(
                  document.createTextNode('İçerik üst klasöre taşınır.'),
                  button('Kaldır', () => edit({ action: 'delete', id: f.id })),
                  button('Vazgeç', async () => paint()),
                );
              }),
            );
          },
          f.name + ' klasör işlemleri',
        ),
      );
      row.append(enter, actions);
      list.append(row);
    }
    for (const r of state.rooms.filter((r: any) =>
      query
        ? r.name.toLocaleLowerCase('tr').includes(query) || !!hits?.has(r.id)
        : (r.folderId || null) === current,
    )) {
      const row = document.createElement('div');
      row.className = 'history-entry' + (r.active ? ' selected' : '');
      row.dataset.roomId = r.id;
      draggable(row, 'chat', r.id);
      const b = button('', () => open(r.id));
      b.className = 'history-open';
      const title = document.createElement('strong');
      title.textContent = (r.pinned ? '★ ' : '') + r.name;
      const meta = document.createElement('small');
      const folder = state.folders.find((f: any) => f.id === r.folderId);
      meta.textContent = [
        query ? folder?.name : null,
        r.busy
          ? 'Çalışıyor'
          : new Date(r.updatedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }),
      ]
        .filter(Boolean)
        .join(' · ');
      b.append(title, meta);
      const actions = document.createElement('div');
      actions.className = 'utility-actions';
      const manage = async (action: string, name?: string) => {
        const result = await api.historyManage({ id: r.id, action, name });
        if (action === 'delete' && r.active) await changed(result);
        await refresh();
      };
      actions.append(
        button(
          '⋯',
          async () => {
            actions.replaceChildren(
              button('Taşı', async () =>
                destination(actions, (id) =>
                  edit({ action: 'move-chat', roomId: r.id, parentId: id }),
                ),
              ),
              button(r.pinned ? 'Ayır' : 'Sabitle', () => manage('pin')),
              button('Adlandır', async () =>
                editor(actions, r.name, (name) => manage('rename', name)),
              ),
              // v1.1.0: to a .charles-chat file, to open it on another computer
              button('Dışarı aktar', async () => {
                const result = await api.chatExport(r.id);
                if (result?.saved) notice('Sohbet dışarı aktarıldı: ' + result.name);
                paint();
              }),
              button('Sil', async () => {
                actions.replaceChildren(
                  button('Silmeyi onayla', () => manage('delete')),
                  button('Vazgeç', async () => paint()),
                );
              }),
            );
          },
          r.name + ' sohbet işlemleri',
        ),
      );
      row.append(b, actions);
      list.append(row);
    }
    if (!list.children.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'Henüz sohbet yok. Bir sohbeti buraya taşıyabilirsin.';
      list.append(empty);
    }
  }
  search.oninput = () => {
    window.clearTimeout(timer);
    const q = search.value.trim(), n = ++seq;
    hits = null;
    if (!q) { void run(refresh); return; }
    timer = window.setTimeout(async () => {
      try {
        const ids = await api.historySearch(q);
        if (n === seq) hits = new Set(ids);
      } catch { if (n === seq) hits = new Set(); }
      if (n === seq) void run(refresh);
    },160);
  };
  const panel = document.getElementById('sessions-panel') as HTMLDialogElement;
  const updateOpen = () => { if (panel.open) void run(refresh); };
  panel.addEventListener('close', () => {
    ++request; ++seq; window.clearTimeout(timer);
    state.rooms = [];
    hits = null;
    search.value = '';
    list.replaceChildren();
  });
  api.onFoldersChanged(updateOpen);
  new MutationObserver(() => {
    if (document.getElementById('sessions-panel')!.hasAttribute('open')) void run(refresh);
  }).observe(document.getElementById('sessions-panel')!, {
    attributes: true,
    attributeFilter: ['open'],
  });
  return updateOpen;
}
