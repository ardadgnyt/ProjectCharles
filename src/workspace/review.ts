// "Değişiklikleri incele" — the files Charles changed, before and after.
// v1.1.0: a plain column on the right of the chat (as in the Codex app) instead of a dialog: one row
// per file (name, folder, +added −removed); a row opens its diff under it. Code: a line diff with
// line numbers. Text documents: the changed paragraphs with the changed words marked. Images:
// before and after. "Geri al" puts the file back when the earlier version was kept and the file was
// not changed again since (app/core/change-review.cjs checks this).
import { el, icon, iconButton } from './icons';
import { lineRows, unifiedRows, paragraphChanges, stats, type Row, type Op } from './diff';

export type ReviewDeps = {
  api: any;
  notice: (s: string) => void;
  /** The chat view the column sits in (its `with-panel` class gives the column its room). */
  host: () => HTMLElement;
};

const hm = (t: number) => {
  const d = new Date(t);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
};
const folderOf = (file: string) => {
  const parts = String(file || '').split(/[\\/]/);
  parts.pop();
  return parts.slice(-2).join('/');
};

export function reviewScreen(d: ReviewDeps) {
  const { api } = d;
  const pane = el('aside', 'ws-panel ws-review-pane');
  pane.hidden = true;
  pane.setAttribute('aria-label', 'Değişiklikleri incele');
  const total = el('span', 'ws-review-total');
  const refreshB = iconButton('refresh', 'Yenile', () => void refresh(), 'ws-icon');
  const closeB = iconButton('x', 'Kapat', () => hide(), 'ws-icon');
  const head = el('div', 'ws-review-bar', el('strong', '', 'Değişiklikler'), total, el('span', 'ws-review-bar-actions', refreshB, closeB));
  const list = el('div', 'ws-review-files');
  pane.append(head, list);

  let items: any[] = [];
  const open = new Set<string>();
  let generation = 0;
  const loaded = new Map<string, Promise<any>>();
  const confirmUndo = new Set<string>();

  function show() {
    const host = d.host();
    if (pane.parentElement !== host) host.append(pane);
    // the files / code / terminal panel and this column share the right side: one at a time
    for (const other of host.querySelectorAll<HTMLElement>(':scope > .ws-panel:not(.ws-review-pane)')) other.hidden = true;
    pane.hidden = false;
    host.classList.add('with-panel');
  }
  function hide() {
    generation++;
    confirmUndo.clear();
    pane.hidden = true;
    const host = d.host();
    if (![...host.querySelectorAll<HTMLElement>(':scope > .ws-panel')].some((p) => !p.hidden)) host.classList.remove('with-panel');
  }

  async function refresh(select?: string) {
    const request = ++generation;
    try {
      const result = await api.reviewList();
      if (request !== generation) return;
      items = result;
    } catch (e) {
      if (request !== generation) return;
      items = [];
      d.notice((e as Error).message);
    }
    loaded.clear();
    confirmUndo.clear();
    if (select) open.add(select);
    else if (!open.size && items[0]) open.add(items[0].id);
    for (const id of [...open]) if (!items.some((x) => x.id === id)) open.delete(id);
    paint();
  }

  function paint() {
    list.replaceChildren();
    total.replaceChildren();
    if (!items.length) {
      list.append(el('p', 'ws-review-empty', 'Henüz değişiklik yok. Charles bir dosyayı değiştirince burada görünür.'));
      return;
    }
    total.textContent = items.length === 1 ? '1 dosya' : items.length + ' dosya';
    for (const it of items) list.append(fileRow(it));
  }

  function fileRow(it: any) {
    const section = el('section', 'ws-review-file' + (it.undone ? ' undone' : ''));
    const name = el('span', 'ws-review-name', it.name);
    name.translate = false;
    const where = el('span', 'ws-review-path', folderOf(it.file));
    where.translate = false;
    const counts = el('span', 'ws-review-counts');
    const tag = it.undone ? 'Geri alındı' : it.created ? 'Yeni' : it.deleted ? 'Silindi' : '';
    const row = el(
      'button',
      'ws-review-row',
      icon(open.has(it.id) ? 'chevronDown' : 'chevronRight', 'ws-review-chev'),
      name,
      where,
      tag ? el('span', 'ws-review-tag', tag) : el('span'),
      counts,
      el('small', 'ws-review-time', hm(it.at)),
    );
    row.type = 'button';
    row.dataset.tip = it.file || it.name;
    row.setAttribute('aria-expanded', String(open.has(it.id)));
    const body = el('div', 'ws-review-body');
    body.hidden = !open.has(it.id);
    row.onclick = () => {
      if (open.has(it.id)) open.delete(it.id);
      else open.add(it.id);
      const next = fileRow(it);
      section.replaceWith(next);
      next.querySelector('button')?.focus({ preventScroll: true });
    };
    section.append(row, body);
    void fill(it.id, body, counts);
    return section;
  }

  async function fill(id: string, body: HTMLElement, counts: HTMLElement) {
    // An old response must not repopulate a refreshed list or arm undo on a detached row.
    const request = generation;
    let r;
    try {
      if (!loaded.has(id)) loaded.set(id, api.reviewGet(id));
      r = await loaded.get(id);
    } catch (e) {
      if (generation !== request) return;
      loaded.delete(id);
      if (!body.hidden) body.append(el('p', 'ws-review-empty', (e as Error).message));
      return;
    }
    if (request !== generation || !body.isConnected) return;
    const view = render(r, counts, !body.hidden);
    if (!view || body.hidden) return;
    body.replaceChildren(view, actions(id, r));
  }

  function actions(id: string, r: any) {
    const bar = el('div', 'ws-review-actions');
    if (r.canUndo) {
      const sure = confirmUndo.has(id);
      const undo = el('button', 'ws-review-undo' + (sure ? ' confirm' : ''), icon('undo'), el('span', '', sure ? 'Eminim, geri al' : 'Geri al'));
      undo.type = 'button';
      undo.setAttribute('aria-description', r.created ? 'Charles’ın oluşturduğu bu dosyayı sil' : 'Dosyayı Charles’ın değişikliğinden önceki haline döndür');
      undo.onclick = () =>
        void (async () => {
          if (!confirmUndo.has(id)) {
            confirmUndo.add(id);
            return paint();
          }
          confirmUndo.delete(id);
          undo.disabled = true;
          try {
            await api.reviewUndo(id);
            d.notice(r.created ? 'Dosya silindi; Charles’ın değişikliği geri alındı.' : 'Değişiklik geri alındı.');
          } catch (e) {
            d.notice((e as Error).message);
          }
          await refresh(id);
        })();
      bar.append(undo);
    } else if (!r.undone) bar.append(el('small', 'ws-review-noundo', 'Bu değişiklik için geri alma yok'));
    return bar;
  }

  /** The diff of one change; fills `counts` with +added −removed (or the changed paragraphs). */
  function render(r: any, counts: HTMLElement, expanded: boolean): HTMLElement | null {
    const b = r.before,
      a = r.after;
    if (r.kind === 'image') {
      if (!expanded) return null;
      const side = (label: string, v: any) =>
        el(
          'figure',
          'ws-review-image',
          v?.image ? Object.assign(el('img'), { src: v.image, alt: label }) : el('div', 'ws-review-noimg', v?.missing ? 'Dosya yoktu' : v?.tooLarge ? 'Çok büyük' : 'Önceki hali kaydedilmedi'),
          el('figcaption', '', label),
        );
      return el('div', 'ws-review-images', side('Önce', b), side('Sonra', a));
    }
    if (r.kind === 'binary' || b?.tooLarge || a?.tooLarge)
      return el('p', 'ws-review-empty', 'Bu dosyanın içeriği burada gösterilemiyor (ikili dosya ya da 4 MB’tan büyük).');
    const beforeText = b?.text ?? (b?.missing ? '' : null);
    const afterText = a?.text ?? (a?.missing ? '' : null);
    if (r.kind === 'text' && beforeText !== null && afterText !== null) {
      const paras = paragraphChanges(beforeText, afterText);
      const changed = paras.filter((p) => p.t !== '=').length;
      counts.replaceChildren(el('span', '', String(changed)), ' ', el('span', '', '¶'));
      return expanded ? paragraphView(paras) : null;
    }
    const rows: Row[] = beforeText !== null && afterText !== null ? lineRows(beforeText, afterText) : r.diff ? unifiedRows(r.diff) : [];
    if (!rows.length) return el('p', 'ws-review-empty', 'Önceki hali kaydedilmediği için fark gösterilemiyor.');
    const s = stats(rows);
    counts.replaceChildren(el('b', 'add', '+' + s.add), ' ', el('b', 'del', '−' + s.del));
    return expanded ? codeView(rows) : null;
  }
  function codeView(rows: Row[]) {
    const table = el('div', 'ws-diff');
    table.translate = false;
    for (const r of rows) {
      if (r.t === 'skip') {
        table.append(el('div', 'ws-diff-skip', r.count ? `… ${r.count}` : '…'));
        continue;
      }
      table.append(
        el(
          'div',
          'ws-diff-line ' + (r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''),
          el('span', 'ws-diff-n', r.old ? String(r.old) : ''),
          el('span', 'ws-diff-n', r.new ? String(r.new) : ''),
          el('span', 'ws-diff-sign', r.t === '=' ? ' ' : r.t === '+' ? '+' : '−'),
          el('code', '', r.a || ' '),
        ),
      );
    }
    return table;
  }
  function words(ops: Op[], side: '-' | '+') {
    const p = el('p');
    p.translate = false;
    for (const o of ops) {
      if (o.t === '=') p.append(o.a);
      else if (o.t === side) p.append(el(side === '-' ? 'del' : 'ins', '', o.a));
    }
    return p;
  }
  function paragraphView(paras: ReturnType<typeof paragraphChanges>) {
    const box = el('div', 'ws-paras');
    let same = 0;
    const flush = () => {
      if (same) box.append(el('div', 'ws-diff-skip', `… ${same} ¶`));
      same = 0;
    };
    for (const p of paras) {
      if (p.t === '=') {
        same++;
        continue;
      }
      flush();
      if (p.t === 'changed')
        box.append(el('div', 'ws-para changed', el('div', 'ws-para-side', el('small', '', 'Önce'), words(p.words!, '-')), el('div', 'ws-para-side', el('small', '', 'Sonra'), words(p.words!, '+'))));
      else {
        const text = el('p', '', p.t === '-' ? p.before! : p.after!);
        text.translate = false;
        box.append(el('div', 'ws-para ' + (p.t === '-' ? 'del' : 'add'), el('small', '', p.t === '-' ? 'Silindi' : 'Eklendi'), text));
      }
    }
    flush();
    if (!box.childElementCount) box.append(el('p', 'ws-review-empty', 'Metinde görünür bir değişiklik yok.'));
    return box;
  }

  // a file Charles just wrote shows up while the column is open
  let again = 0;
  document.addEventListener('charles-activity', (e: any) => {
    const item = e.detail?.item;
    if (pane.hidden || e.detail?.replaying || item?.type !== 'fileChange' || item?.status !== 'completed') return;
    window.clearTimeout(again);
    again = window.setTimeout(() => void refresh(), 600);
  });

  return {
    element: pane,
    async open(id?: string) {
      show();
      await refresh(id);
    },
    async toggle() {
      if (!pane.hidden) return hide();
      show();
      await refresh();
    },
    hide,
    count: async () => {
      try {
        return (await api.reviewList()).length as number;
      } catch {
        return 0;
      }
    },
  };
}
