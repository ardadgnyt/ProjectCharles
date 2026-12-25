// v1.3.0: "Geri Al" on a step row whose file changes Charles kept a checkpoint of (app/core/checkpoints.cjs).
// The button sits on the row's own line, after its state word, like the step's other small controls. It
// opens a compact confirmation that says what happens to every file (and which ones will be left alone)
// before anything is touched; after a restore the button reads "Geri alındı" and offers the way back.
import { t } from '../settings/i18n';

export type CheckpointFile = { path: string; change: 'modified' | 'created' | 'deleted'; restorable?: boolean; size?: number; status?: string };
export type CheckpointSummary = {
  id: string;
  timestamp: number;
  chatId: string;
  turnId?: string | null;
  stepId?: string | null;
  operationType?: string;
  label?: string;
  count?: number;
  restored?: boolean;
  undoId?: string | null;
  undoOf?: string | null;
  files: CheckpointFile[];
};
type RestoreResult = { restored: string[]; removed: string[]; skipped: { path: string; reason: string }[]; undoId: string | null };

/** an original undo mark: a curved arrow turning back over a small page edge */
const UNDO_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 5.5 4.5 9.5l4 4"/><path d="M4.75 9.5h9.5a5 5 0 0 1 0 10H11"/><path d="M18.5 4.5v3"/></svg>';
const DONE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

const ACTION: Record<string, string> = {
  modified: 'Önceki hâline döner',
  deleted: 'Geri getirilir',
  created: 'Silinir',
};
const STATUS_NOTE: Record<string, string> = {
  'changed-since': 'Bu adımdan sonra değişti; atlanacak',
  'changed-since-created': 'Bu adımdan sonra değişti; silinmeyecek',
  'changed-since-forced': 'Bu adımdan sonra değişti; üzerine yazılacak',
  unprotected: 'Yedeklenmedi (büyük, kilitli ya da hariç tutulan dosya)',
  'missing-backup': 'Yedeği bulunamadı',
  'already-restored': 'Zaten önceki hâlinde',
};
const REASON: Record<string, string> = {
  'changed-since': 'sonradan değişti',
  unprotected: 'yedeklenmedi',
  'missing-backup': 'yedeği yok',
  outside: 'klasörün dışında',
  'not-a-file': 'dosya değil',
  unreadable: 'okunamadı',
  locked: 'başka bir program kullanıyor',
  failed: 'yazılamadı',
};

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
};
const base = (p: string) => p.split(/[\\/]/).pop() || p;
const parent = (p: string) => p.slice(0, Math.max(0, p.length - base(p).length)).replace(/[\\/]+$/, '');

export function stepRestoreUI(api: any, notice: (s: string) => void) {
  const ok = !!api && typeof api.checkpointsList === 'function';
  let chat = '';
  /** stepId -> the step's checkpoints (restore records excluded), oldest first */
  let byStep = new Map<string, CheckpointSummary[]>();
  /** id -> any checkpoint of this chat */
  let byId = new Map<string, CheckpointSummary>();
  let observer: MutationObserver | null = null;
  let feed: HTMLElement | null = null;
  let queued = 0;
  let dialog: HTMLDialogElement | null = null;
  let running = false;

  function index(list: CheckpointSummary[]) {
    byStep = new Map();
    byId = new Map();
    for (const c of list) add(c);
  }
  function add(c: CheckpointSummary) {
    if (!c?.id) return;
    byId.set(c.id, c);
    if (c.operationType === 'restore' || !c.stepId) return;
    const arr = (byStep.get(c.stepId) || []).filter((x) => x.id !== c.id);
    arr.push(c);
    arr.sort((a, b) => a.timestamp - b.timestamp);
    byStep.set(c.stepId, arr);
  }

  /** what the button of a step stands for: every checkpoint of it restored = "Geri alındı" */
  const stateOf = (list: CheckpointSummary[]) => {
    const open = list.filter((c) => !c.restored);
    return open.length ? { restored: false, target: open[open.length - 1] } : { restored: true, target: list[list.length - 1] };
  };

  function paintButton(b: HTMLButtonElement, restored: boolean) {
    const want = restored ? 'done' : 'undo';
    if (b.dataset.state === want) return;
    b.dataset.state = want;
    const label = t(restored ? 'Geri alındı' : 'Geri Al');
    b.innerHTML = restored ? DONE_SVG : UNDO_SVG;
    b.append(h('span', 'step-restore-text', label));
    b.setAttribute('aria-label', restored ? t('Geri alındı. Geri almayı kaldırmak için aç') : t('Bu adımdaki dosya değişikliklerini geri al'));
    b.dataset.tip = restored ? t('Geri almayı kaldır') : t('Bu adımdaki dosya değişikliklerini geri al');
  }

  /** Adds or updates the button on every step row under root that has a checkpoint. Cheap when there is none. */
  let decorating = false;
  function decorate(root: ParentNode | null = feed) {
    if (!ok || !root || !byStep.size || decorating) return;
    decorating = true;
    try {
      for (const [stepId, list] of byStep) {
        const rows = root.querySelectorAll<HTMLElement>('.step[data-step-id="' + CSS.escape(stepId) + '"]');
        for (const row of rows) {
          if (row.classList.contains('step-restore')) continue;
          const line = row.querySelector<HTMLElement>(':scope > .step-line');
          if (!line) continue;
          let b = line.querySelector<HTMLButtonElement>(':scope > .step-restore');
          const { restored } = stateOf(list);
          if (!b) {
            b = h('button', 'step-restore') as HTMLButtonElement;
            b.type = 'button';
            b.dataset.restoreStepId = stepId;
            b.addEventListener('click', (e) => {
              // inside a <summary>: the row must not open or close
              e.preventDefault();
              e.stopPropagation();
              void open(stepId);
            });
            b.addEventListener('keydown', (e) => {
              if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
            });
            const chevron = line.querySelector(':scope > .step-chevron');
            if (chevron) line.insertBefore(b, chevron);
            else line.append(b);
          }
          paintButton(b, restored);
        }
      }
    } finally {
      decorating = false;
    }
  }
  function schedule() {
    if (queued || !byStep.size) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      decorate();
    });
  }

  function hasStepNode(node: Node): boolean {
    if (node.nodeType !== 1) return false;
    const el = node as HTMLElement;
    if (el.classList?.contains('step-restore') || el.closest?.('.step-restore')) return false;
    return Boolean(el.matches?.('.step[data-step-id]') || el.querySelector?.('.step[data-step-id]'));
  }

  /** Watches the chat feed so rows drawn later (history replay, a row rebuilt when it got detail) get their button. */
  function observe(el: HTMLElement | null) {
    observer?.disconnect();
    feed = el;
    if (!el || typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver((records) => {
      if (decorating || !byStep.size) return;
      // only real step rows matter; our own button and its children are skipped
      if (
        records.some(
          (r) =>
            !(r.target instanceof Element && r.target.closest('.step-restore')) &&
            [...r.addedNodes].some(hasStepNode),
        )
      )
        schedule();
    });
    observer.observe(el, { childList: true, subtree: true });
    decorate();
  }

  /** Re-reads the chat's checkpoints and decorates its rows. */
  async function refresh(chatId: string) {
    if (!ok) return;
    chat = String(chatId || '');
    if (!chat) {
      index([]);
      return;
    }
    const asked = chat;
    try {
      const list = await api.checkpointsList(asked);
      if (asked !== chat) return;
      index(Array.isArray(list) ? list : []);
      decorate();
    } catch {}
  }

  // ── the confirmation ───────────────────────────────────────────────────────────────────────────
  function sheet(): HTMLDialogElement {
    if (dialog) return dialog;
    const d = document.createElement('dialog');
    d.className = 'checkpoint-dialog';
    d.setAttribute('aria-labelledby', 'checkpoint-dialog-title');
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!running) d.close();
        return;
      }
      if (e.key !== 'Tab') return;
      // focus stays inside the sheet
      const items = [...d.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex="0"]')].filter((n) => !n.hidden && n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    d.addEventListener('cancel', (e) => {
      if (running) e.preventDefault();
    });
    d.addEventListener('click', (e) => {
      if (e.target === d && !running) d.close();
    });
    document.body.append(d);
    dialog = d;
    return d;
  }

  async function open(stepId: string) {
    const list = byStep.get(stepId);
    if (!list?.length) return;
    const { restored, target } = stateOf(list);
    // a restored step offers to undo the restore (its own checkpoint)
    const id = restored ? target.undoId : target.id;
    if (!id) return notice(t('Bu geri alma işlemi geri alınamıyor: değişen bir dosya yoktu.'));
    let preview: CheckpointSummary;
    try {
      preview = await api.checkpointPreview(id);
    } catch (e) {
      return notice((e as Error)?.message || t('Geri alma noktası okunamadı.'));
    }
    show(preview, restored, stepId);
  }

  function show(cp: CheckpointSummary, undoing: boolean, stepId: string) {
    const d = sheet();
    const title = h('h2', 'checkpoint-title', t(undoing ? 'Geri almayı kaldır' : 'Bu adımı geri al'));
    title.id = 'checkpoint-dialog-title';
    const when = new Date(cp.timestamp || Date.now()).toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });
    const sub = h('p', 'checkpoint-sub', [cp.label, when].filter(Boolean).join(' · '));
    const files = cp.files || [];
    const changedSince = files.filter((f) => f.status === 'changed-since' && f.change !== 'created');
    const listBox = h('ul', 'checkpoint-files');
    listBox.tabIndex = 0;
    listBox.setAttribute('aria-label', t('Etkilenen dosyalar'));
    const notes: HTMLElement[] = [];
    let force = false;
    const noteFor = (f: CheckpointFile) => {
      const s = f.status || 'ready';
      if (s === 'ready') return '';
      if (s === 'changed-since') return STATUS_NOTE[f.change === 'created' ? 'changed-since-created' : force ? 'changed-since-forced' : 'changed-since'];
      return STATUS_NOTE[s] || '';
    };
    for (const f of files) {
      const li = h('li', 'checkpoint-file');
      li.dataset.change = f.change;
      li.dataset.status = f.status || 'ready';
      const name = h('span', 'checkpoint-file-name', base(f.path));
      name.setAttribute('translate', 'no');
      name.dataset.tip = f.path;
      const where = h('span', 'checkpoint-file-dir', parent(f.path));
      where.setAttribute('translate', 'no');
      const act = h('span', 'checkpoint-file-action', t(ACTION[f.change] || ''));
      const note = h('span', 'checkpoint-file-note');
      notes.push(note);
      li.append(h('span', 'checkpoint-file-main'), act, note);
      li.firstElementChild!.append(name, where);
      listBox.append(li);
    }
    const paintNotes = () =>
      files.forEach((f, i) => {
        const text = noteFor(f);
        notes[i].textContent = text ? t(text) : '';
        notes[i].hidden = !text;
        const dim = !!text && !(f.status === 'changed-since' && force && f.change !== 'created');
        notes[i].parentElement!.classList.toggle('skipped', dim);
      });
    paintNotes();
    const extra = h('div', 'checkpoint-extra');
    if (changedSince.length) {
      const label = h('label', 'checkpoint-force');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.onchange = () => {
        force = box.checked;
        paintNotes();
      };
      label.append(box, h('span', '', t('Sonradan değişen dosyaların üzerine de yaz')));
      extra.append(label);
    }
    const ready = files.filter((f) => f.status === 'ready').length;
    const status = h('p', 'checkpoint-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    if (!ready && !changedSince.length) status.textContent = t('Geri alınacak bir değişiklik kalmadı.');
    const no = h('button', 'checkpoint-cancel', t('Vazgeç')) as HTMLButtonElement;
    no.type = 'button';
    no.onclick = () => d.close();
    const yes = h('button', 'checkpoint-confirm primary', t(undoing ? 'Geri almayı kaldır' : 'Geri al')) as HTMLButtonElement;
    yes.type = 'button';
    yes.disabled = !ready && !changedSince.length;
    yes.onclick = async () => {
      if (running) return;
      running = true;
      yes.disabled = no.disabled = true;
      status.textContent = t('Geri alınıyor…');
      try {
        const r: RestoreResult = await api.checkpointRestore(cp.id, { force });
        running = false;
        d.close();
        notice(resultText(r));
        // the list is read again: the restored mark and the new undo record
        await refresh(chat);
        const b = feed?.querySelector<HTMLButtonElement>('.step-restore[data-restore-step-id="' + CSS.escape(stepId) + '"]');
        b?.focus();
      } catch (e) {
        running = false;
        no.disabled = false;
        yes.disabled = false;
        status.textContent = (e as Error)?.message || t('Geri alma tamamlanamadı.');
      }
    };
    const foot = h('div', 'checkpoint-foot');
    foot.append(no, yes);
    const close = h('button', 'checkpoint-x') as HTMLButtonElement;
    close.type = 'button';
    close.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    close.setAttribute('aria-label', t('Kapat'));
    close.onclick = () => {
      if (!running) d.close();
    };
    const head = h('div', 'checkpoint-head');
    const titles = h('div', 'checkpoint-titles');
    titles.append(title, sub);
    head.append(titles, close);
    d.replaceChildren(head, listBox, extra, status, foot);
    if (!d.open) d.showModal();
    (yes.disabled ? no : yes).focus();
  }

  function resultText(r: RestoreResult) {
    const parts: string[] = [];
    if (r?.restored?.length) parts.push(t('{n} dosya geri yüklendi').replace('{n}', String(r.restored.length)));
    if (r?.removed?.length) parts.push(t('{n} dosya silindi').replace('{n}', String(r.removed.length)));
    if (r?.skipped?.length) {
      const why = [...new Set(r.skipped.map((s) => t(REASON[s.reason] || s.reason)))].join(', ');
      parts.push(t('{n} dosya atlandı ({why})').replace('{n}', String(r.skipped.length)).replace('{why}', why));
    }
    return parts.length ? parts.join(' · ') : t('Değişen bir dosya olmadı.');
  }

  // a new checkpoint of the open chat (a step just finished, or a restore)
  api?.onCheckpoint?.((v: { chatId: string; checkpoint: CheckpointSummary }) => {
    if (!v?.checkpoint || String(v.chatId) !== chat) return;
    add(v.checkpoint);
    // a restore changes the restored mark of its original too (only on creation, not when the undo itself is undone)
    if (v.checkpoint.undoOf && !v.checkpoint.restored) {
      const orig = byId.get(v.checkpoint.undoOf);
      if (orig) add({ ...orig, restored: true, undoId: v.checkpoint.id });
    }
    decorate();
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('charles-conversation-reset', () => {
      if (dialog?.open && !running) dialog.close();
    });
  }

  return { refresh, decorate, observe };
}
