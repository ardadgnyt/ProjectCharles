// SPDX-License-Identifier: GPL-3.0-or-later
// v1.3.0: Ayarlar → "İsteğe bağlı bileşenler" (app/core/component-manager.cjs, app/core/component-ipc.cjs).
// Name, purpose, size on disk and state of every large part; download and remove only where the main process
// allows it, removal after an inline confirmation. Texts are Turkish; the page translator and t() translate them
// (i18n-130-components.ts, lang/130-components.ts). Numbers stay in elements of their own.
import { t } from './i18n';
import { icon } from '../workspace/icons';

type Progress = { id: string; stage: string; percent: number; message: string };
type Row = {
  id: string;
  name: string;
  purpose: string;
  state: 'installed' | 'missing' | 'partial' | 'busy';
  inUse: boolean;
  bytes: number;
  sizeText: string;
  version: string;
  downloadable: boolean;
  downloadNote: string;
  removable: boolean;
  removeNote: string;
  progress: Progress | null;
};

const STATE: Record<string, string> = {
  installed: 'Kurulu',
  missing: 'Kurulu değil',
  partial: 'Yarım kaldı',
  busy: 'İşlem sürüyor',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = t(text);
  return node;
}

function sizeText(bytes: number): string {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
}

export function componentsCard(api: any, notice: (s: string) => void): HTMLElement {
  const card = el('section', 'setting-section settings-card components-card');
  card.append(
    el('h3', '', 'İsteğe bağlı bileşenler'),
    el('p', 'hint', 'Charles’ın büyük parçaları ve bu bilgisayarda kapladıkları yer. İndirme ve kaldırma yalnızca güvenli olan bileşenlerde açıktır; kullanılan bir bileşen kaldırılmaz.'),
  );
  const total = el('p', 'components-total');
  const list = el('ul', 'components-list');
  list.setAttribute('aria-label', t('İsteğe bağlı bileşenler'));
  const refreshBtn = el('button', '', 'Yenile');
  refreshBtn.type = 'button';
  const tools = el('div', 'button-row');
  tools.append(refreshBtn);
  card.append(total, list, tools);

  let rows: Row[] = [];
  const live = new Map<string, Progress>();
  const confirming = new Set<string>();
  const errors = new Map<string, string>();
  let loading = false;

  const say = (e: unknown) => {
    const message = t((e as Error)?.message || 'İşlem başarısız oldu.');
    notice(message);
    return message;
  };

  async function refresh() {
    if (loading) return;
    loading = true;
    refreshBtn.disabled = true;
    try {
      const out = await api.componentsList();
      rows = Array.isArray(out?.items) ? out.items : [];
      for (const r of rows) if (r.progress && !live.has(r.id)) live.set(r.id, r.progress);
      paintTotal(Number(out?.totalBytes) || 0);
      paint();
    } catch (e) {
      list.replaceChildren(el('li', 'components-empty', 'Bileşen listesi okunamadı.'));
      say(e);
    } finally {
      loading = false;
      refreshBtn.disabled = false;
    }
  }
  refreshBtn.onclick = () => void refresh();

  function paintTotal(bytes: number) {
    const label = el('span', '', 'Toplam');
    const value = el('strong', 'components-total-size');
    value.textContent = sizeText(bytes);
    total.replaceChildren(label, document.createTextNode(': '), value);
  }

  function paint() {
    list.replaceChildren(...rows.map(rowOf));
  }

  function rowOf(r: Row): HTMLElement {
    const li = el('li', 'component-row');
    li.dataset.id = r.id;
    const busy = r.state === 'busy' || live.has(r.id);
    li.classList.toggle('busy', busy);

    const head = el('div', 'component-head');
    const name = el('strong', 'component-name', r.name);
    const state = el('span', 'component-state state-' + (busy ? 'busy' : r.state), busy ? STATE.busy : STATE[r.state] || STATE.missing);
    if (r.state === 'installed') state.prepend(icon('check', 'state-icon'));
    head.append(name, state);
    if (r.inUse) head.append(el('span', 'component-state state-busy', 'Kullanımda'));

    const purpose = el('p', 'component-purpose', r.purpose);
    const meta = el('div', 'component-meta');
    const size = el('span', 'component-size');
    size.setAttribute('aria-label', t('Diskte kapladığı yer'));
    size.textContent = r.bytes > 0 ? r.sizeText || sizeText(r.bytes) : '—';
    meta.append(size);
    if (r.version) {
      const version = el('span', 'component-version');
      version.textContent = r.version;
      meta.append(version);
    }
    li.append(head, purpose, meta);

    const p = live.get(r.id);
    if (p) li.append(progressOf(p));

    const actions = el('div', 'button-row component-actions');
    if (r.downloadable && r.state !== 'installed') {
      const get = el('button', '', r.state === 'partial' ? 'Kaldığı yerden indir' : 'İndir');
      get.type = 'button';
      get.disabled = busy;
      get.onclick = () => void install(r.id);
      actions.append(get);
    }
    if (r.removable && r.bytes > 0) {
      const drop = el('button', 'danger', 'Kaldır');
      drop.type = 'button';
      drop.disabled = busy || r.inUse;
      if (r.inUse) drop.setAttribute('data-tip', t('Bileşen şu anda kullanılıyor. İş bitince yeniden dene.'));
      drop.onclick = () => {
        confirming.add(r.id);
        paint();
        (list.querySelector(`.component-row[data-id="${r.id}"] .reset-confirm button`) as HTMLButtonElement | null)?.focus();
      };
      actions.append(drop);
    }
    if (actions.childElementCount) li.append(actions);

    const notes = [!r.downloadable && r.state !== 'installed' ? r.downloadNote : '', !r.removable && r.bytes > 0 ? r.removeNote : ''].filter(Boolean);
    for (const n of notes) li.append(el('p', 'hint component-note', n));
    const err = errors.get(r.id);
    if (err) {
      const e = el('p', 'component-error');
      e.setAttribute('role', 'alert');
      e.textContent = err;
      li.append(e);
    }
    if (confirming.has(r.id) && r.removable) li.append(confirmOf(r));
    return li;
  }

  function progressOf(p: Progress): HTMLElement {
    const box = el('div', 'component-progress');
    const bar = el('div', 'component-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(p.percent));
    const fill = el('span', 'component-bar-fill');
    fill.style.width = Math.max(0, Math.min(100, p.percent)) + '%';
    bar.append(fill);
    const text = el('span', 'component-progress-text');
    text.textContent = (p.message ? t(p.message) + ' ' : '') + p.percent + '%';
    box.append(bar, text);
    return box;
  }

  function confirmOf(r: Row): HTMLElement {
    const box = el('div', 'reset-confirm');
    const h = el('strong', '', 'Emin misin?');
    const p = el('p', '', 'Bileşen bu bilgisayardan silinir. Yeniden kullanmak için tekrar indirmen gerekir.');
    const no = el('button', '', 'Vazgeç');
    no.type = 'button';
    no.onclick = () => {
      confirming.delete(r.id);
      paint();
    };
    const yes = el('button', 'danger', 'Evet, kaldır');
    yes.type = 'button';
    yes.onclick = () => void remove(r.id, yes, no);
    const row = el('div', 'button-row');
    row.append(no, yes);
    box.append(h, p, row);
    return box;
  }

  async function install(id: string) {
    errors.delete(id);
    live.set(id, { id, stage: 'starting', percent: 0, message: 'Hazırlanıyor…' });
    paint();
    try {
      await api.componentsInstall(id);
    } catch (e) {
      errors.set(id, say(e));
    } finally {
      live.delete(id);
      await refresh();
    }
  }

  async function remove(id: string, yes: HTMLButtonElement, no: HTMLButtonElement) {
    yes.disabled = no.disabled = true;
    errors.delete(id);
    try {
      await api.componentsRemove(id, { confirmed: true });
      confirming.delete(id);
    } catch (e) {
      confirming.delete(id);
      errors.set(id, say(e));
    } finally {
      await refresh();
    }
  }

  api.onComponentProgress?.((p: Progress) => {
    if (!p || typeof p.id !== 'string') return;
    if (p.stage === 'done' || p.stage === 'error') live.delete(p.id);
    else live.set(p.id, p);
    const old = list.querySelector(`.component-row[data-id="${CSS.escape(p.id)}"]`);
    const r = rows.find((x) => x.id === p.id);
    if (old && r) old.replaceWith(rowOf(r));
  });

  list.replaceChildren(el('li', 'components-empty', 'Bileşenler okunuyor…'));
  void refresh();
  return card;
}
