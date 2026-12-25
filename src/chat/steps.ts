// v0.9.27: "Düşünme ve işlem adımları" — what Charles did during one answer, as a compact list.
//
// One line while collapsed, a list of short rows when opened, and a row opens further only when it has
// something to show. v1.2.4: while the answer is worked on that line stands still (same title, same
// turning ring, from the first step on) and only its numbers grow; it used to change its title, its
// mark and its layout at the start and end of every step. The list is made of what the AI connection already reports for the user: command lines and their output, file
// names and diffs, search queries, tool names, the plan, and the *summary* of the reasoning when the
// model publishes one. The reasoning itself is never read here.
//
// What this replaces drew every reported item as a box that opens:
//  - an item of a kind it had no name for was titled "İşlem", and since it had no command, tool or
//    result either, the box opened onto nothing (Codex's "contextCompaction" is one: only an id);
//  - a tool's closing event that carries only its id and state (Claude's tool_result) overwrote the
//    row it closed: "Komut  npm test" turned into "Araç" with an empty box, live and in history;
//  - in a reopened chat every turn's steps were added to the first turn's list, because the event
//    that started a new list is not kept in history.
// Here an item that has nothing to show is not drawn, one that has no detail is a plain status line
// (it does not open), a closing event only adds to what is known, and each turn has its own list.

import { highlightInto } from './highlight';
import { STEP_CHECK_SVG, STEP_CHEVRON_SVG, STEP_COPY_SVG, STEP_ICONS, stepIconKey } from './step-icons';

export type StepStatus = 'running' | 'done' | 'failed' | 'cancelled';
/**
 * v1.0.1: what a whole list came to (its header). 'warning': some of its steps worked and some did not
 * (failed, declined or stopped); the header says how many of each.
 */
export type ListStatus = StepStatus | 'warning';
/** How the turn ended, as the connection reported it (turn/completed). */
export type TurnEnd = 'completed' | 'interrupted' | 'failed' | 'steered';
export type StepView = {
  type: string;
  status: StepStatus;
  /** short Turkish title (translated by the interface language layer) */
  label: string;
  /** what it is about, in the tool's own words: a command, a path, a query (never translated) */
  preview: string;
  /** the full text behind the row; '' = nothing more to show, so the row does not open */
  detail: string;
};

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const oneLine = (v: string, max = 240) => v.replace(/\s+/g, ' ').trim().slice(0, max);
const cmdPreview = (v: string, max = 240) => {
  // Keep long chains of Git queries readable. Expansion and Copy always use the original command.
  const parts = v.trim().split(/(?:;|&&|\r?\n)\s*(?=git\s)/i);
  if (parts.length > 1 && parts.every(s => /^git\s+(?:log|ls-remote|status|diff|show)\b/i.test(s))) {
    const heads = parts.map(s => s.split(/\s+/).slice(0,3).join(' '));
    const verbs = new Set<string>();
    return heads.filter(head => {
      const verb = head.split(' ')[1];
      if (verbs.has(verb)) return false;
      verbs.add(verb);
      return true;
    }).join(' · ').slice(0,max);
  }
  return v
    .split(/\r?\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ')
    .slice(0, max);
};
const LIMIT = 100000;

/** Items that are the conversation itself or the connection's own plumbing: never a step. */
const NOT_A_STEP = new Set(['userMessage', 'agentMessage', 'imageGeneration', 'hookPrompt', 'functionCallOutput']);
/** Kinds with a name of their own; anything else is only drawn when it has content. */
const LABELS: Record<string, string> = {
  commandExecution: 'Komut',
  fileChange: 'Dosya değişikliği',
  mcpToolCall: 'Araç',
  dynamicToolCall: 'Araç',
  webSearch: 'Arama',
  plan: 'Plan',
  reasoning: 'Düşünme özeti',
  contextCompaction: 'Sohbet bağlamı özetlendi',
  enteredReviewMode: 'İnceleme başladı',
  exitedReviewMode: 'İnceleme tamamlandı',
  collabAgentToolCall: 'Yardımcı ajan',
  subAgentActivity: 'Yardımcı ajan',
  imageView: 'Görsel incelendi',
  toolImages: 'Görsel önizleme',
  sleep: 'Bekleme',
};

/**
 * A closing event may carry only { id, type, status }. What was known stays; what the new event
 * really says is added. The kind stays too when the new event names none of its own content.
 */
export function mergeItem(before: any, item: any): any {
  if (!before) return { ...item };
  const next = { ...before };
  for (const [k, v] of Object.entries(item || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'type') continue;
    if (typeof v === 'string' && !v && typeof before[k] === 'string' && before[k]) continue;
    if (Array.isArray(v) && !v.length && Array.isArray(before[k]) && before[k].length) continue;
    next[k] = v;
  }
  const bare =
    !['command', 'tool', 'query', 'changes', 'summary', 'steps', 'text', 'result', 'review', 'prompt', 'path'].some(
      (k) => item?.[k] !== undefined && item[k] !== null && item[k] !== '',
    ) && !(Array.isArray(item?.stepImages) && item.stepImages.length);
  next.type = bare && before.type ? before.type : item?.type || before.type;
  return next;
}

function statusOf(item: any, completed: boolean): StepStatus {
  const s = String(item?.status || '');
  if (s === 'failed' || item?.success === false || (typeof item?.exitCode === 'number' && item.exitCode !== 0 && s !== 'inProgress')) return 'failed';
  if (s === 'declined' || s === 'interrupted' || s === 'cancelled' || s === 'canceled') return 'cancelled';
  if (s === 'completed' || s === 'success') return 'done';
  // kinds without a state of their own (reasoning, review, compaction) are over when they are reported complete
  return completed ? 'done' : 'running';
}

/** Text out of an MCP-style result ({ content: [{ type: 'text', text }] }), a string, or JSON. */
function resultText(result: unknown): string {
  if (typeof result === 'string') return result;
  if (!result || typeof result !== 'object') return '';
  const content = (result as any).content ?? (result as any).contentItems;
  if (Array.isArray(content)) {
    const parts = content.map((c: any) => text(c?.text)).filter(Boolean);
    if (parts.length) return parts.join('\n');
    if (!content.length) return '';
  }
  try {
    const json = JSON.stringify(result, null, 2);
    return json === '{}' || json === '[]' ? '' : json;
  } catch {
    return '';
  }
}
function argumentsText(args: unknown): string {
  if (typeof args === 'string') return args.trim();
  if (!args || typeof args !== 'object' || !Object.keys(args as object).length) return '';
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return '';
  }
}

/** How one item is shown, or null when there is nothing a person could read in it. */
export function describe(item: any, completed = false): StepView | null {
  const type = String(item?.type || '');
  if (!type || NOT_A_STEP.has(type)) return null;
  const status = statusOf(item, completed);
  const error = text(item?.error?.message) || text(item?.error);
  let label = LABELS[type] || '';
  let preview = '';
  let detail = '';
  if (type === 'reasoning') {
    // the published summary only; `content` (the reasoning itself) is never shown
    const parts = (Array.isArray(item.summary) ? item.summary : []).map((s: any) => (typeof s === 'string' ? s : text(s?.text))).filter((s: string) => s.trim());
    if (!parts.length) return null;
    detail = parts.join('\n\n');
    preview = oneLine(parts[0].replace(/[*_`#]+/g, ''), 120);
  } else if (type === 'commandExecution') {
    const command = text(item.command);
    const output = text(item.aggregatedOutput);
    const cwd = text(item.cwd).trim();
    preview = cmdPreview(command);
    const more = command.trim() || output.trim() || cwd;
    const code = typeof item.exitCode === 'number' && item.exitCode !== 0 ? 'Çıkış kodu: ' + item.exitCode : '';
    if (more || error || (code && status === 'failed'))
      detail = [command, cwd && 'Klasör: ' + cwd, output, code, error].filter(Boolean).join('\n\n');
  } else if (type === 'fileChange') {
    const changes = Array.isArray(item.changes) ? item.changes : [];
    const paths = changes.map((c: any) => text(c?.path)).filter(Boolean);
    preview = oneLine(paths.join(', '));
    if (changes.some((c: any) => text(c?.diff).trim()) || paths.length > 1 || error)
      detail = [changes.map((c: any) => [text(c?.path), text(c?.diff)].filter(Boolean).join('\n')).join('\n\n'), error].filter(Boolean).join('\n\n');
  } else if (type === 'mcpToolCall' || type === 'dynamicToolCall') {
    const tool = text(item.tool);
    const about = text(item.command);
    if (tool === 'read_file') label = 'Dosya okuma';
    else if (tool === 'project') label = 'Proje';
    preview = oneLine(about && about !== tool ? (label === 'Araç' && tool ? tool + ' · ' + about : about) : [text(item.server || item.namespace), tool].filter(Boolean).join(' · '));
    detail = [argumentsText(item.arguments), resultText(item.result ?? item.contentItems), error].filter(Boolean).join('\n\n');
    // a closing event kept without its opening one (older history): a tool with no name and
    // nothing to show says nothing, unless it failed
    if (!preview && !detail && !item.stepImages?.length && status === 'done') return null;
  } else if (type === 'webSearch') {
    const action = item.action && typeof item.action === 'object' ? item.action : {};
    const queries = Array.isArray(action.queries) ? action.queries.map(text).filter(Boolean) : [];
    const query = text(item.query) || text(action.query) || queries[0] || text(action.url) || text(action.pattern);
    preview = oneLine(query);
    const lines = [...new Set([query, ...queries, text(action.url)].filter(Boolean))];
    if (lines.length > 1 || query.trim().length > preview.length || error) detail = [lines.join('\n'), error].filter(Boolean).join('\n\n');
  } else if (type === 'plan') {
    detail = text(item.steps) || text(item.text);
    if (!detail.trim()) return null;
    const rows = detail.split('\n').filter((r) => r.trim());
    preview = oneLine(rows.find((r) => !/^\s*✓/.test(r)) || rows[rows.length - 1] || '', 120).replace(/^[·✓]\s*/, '');
  } else if (type === 'enteredReviewMode' || type === 'exitedReviewMode') {
    const review = text(item.review);
    preview = oneLine(review, 120);
    if (review.trim().length > preview.length || review.includes('\n')) detail = review;
  } else if (type === 'collabAgentToolCall') {
    preview = oneLine(text(item.tool));
    detail = [text(item.prompt), error].filter(Boolean).join('\n\n');
  } else if (type === 'subAgentActivity') {
    preview = oneLine(text(item.agentPath) || text(item.kind));
  } else if (type === 'toolImages') {
    if (!item.stepImages?.length) return null;
  } else if (type === 'imageView') {
    preview = oneLine(text(item.path).split(/[\\/]/).pop() || '');
  } else if (!label) {
    // a kind this version has no name for: shown only when it says something
    const about = text(item.command) || text(item.tool) || text(item.query) || text(item.title) || text(item.name);
    const body = [text(item.text), resultText(item.result), error].filter(Boolean).join('\n\n');
    if (!about.trim() && !body.trim()) return null;
    label = 'İşlem';
    preview = oneLine(about || body, about ? 240 : 120);
    detail = body.trim() && body.trim() !== preview ? body : '';
  }
  // an error with nowhere else to go is the row's own text, so a failed step never looks empty
  if (error && !detail) {
    if (preview) detail = error;
    else preview = oneLine(error);
  }
  return { type, status, label, preview, detail: detail.slice(-LIMIT) };
}

const STATE_TEXT: Record<StepStatus, string> = { running: 'Çalışıyor', done: 'Tamamlandı', failed: 'Hata', cancelled: 'Durduruldu' };
/** a failed row that was run again with the same command or tool, and worked the second time */
const RETRIED_TEXT = 'Hata · yeniden denendi';

type Line = { type: string; status: StepStatus; preview: string };

/**
 * v1.0.1: the failed rows that were tried again: a later row of the same kind about the same thing
 * (command, path, query, tool) finished well. Indexes into `rows`.
 */
export function retriedRows(rows: Line[]): Set<number> {
  const out = new Set<number>();
  rows.forEach((r, i) => {
    if (r.status !== 'failed' || !r.preview) return;
    if (rows.some((later, j) => j > i && later.status === 'done' && later.type === r.type && later.preview === r.preview)) out.add(i);
  });
  return out;
}

/** v1.2.4: how many steps of a list worked, failed and were stopped. A summary of the thinking is no step here. */
export function listTally(rows: Line[]) {
  const tally = { done: 0, failed: 0, cancelled: 0 };
  for (const r of rows) if (r.type !== 'reasoning' && r.status !== 'running') tally[r.status]++;
  return tally;
}

/**
 * v1.2.4: the header's colour. One failed step no longer turns the whole list into an error: green when every
 * step worked, red when none did, yellow for anything in between (while the answer is being worked on too).
 * An answer that was stopped or never finished says so (v1.0.1): that is about the answer, not its steps.
 */
export function listStatus(rows: Line[], turn: TurnEnd | null): ListStatus {
  if (!turn && rows.some((r) => r.status === 'running')) return 'running';
  if (turn === 'interrupted') return 'cancelled';
  if (turn === 'failed') return 'failed';
  const { done, failed, cancelled } = listTally(rows);
  if (!failed && !cancelled) return 'done';
  if (done) return 'warning';
  return failed ? 'failed' : 'cancelled';
}

/** The word after the step count; '' = none (a running list, or one whose counts say it all). */
export function listStateText(status: ListStatus, turn: TurnEnd | null) {
  if (turn === 'steered') return 'Ek talimata geçildi';
  if (turn === 'interrupted') return 'Durduruldu';
  if (turn === 'failed') return 'Tamamlanamadı';
  // a list whose turn never said how it ended keeps its tick alone, as before
  return status === 'done' && turn ? 'Tamamlandı' : '';
}

type Term = {
  cwd: HTMLElement;
  code: HTMLElement;
  out: HTMLElement;
  command: string;
};
type Row = {
  gallery?: HTMLElement;
  /** v1.3.0: the item's own id ('' when the connection gave none) */
  id: string;
  item: any;
  view: StepView;
  el: HTMLElement;
  pre: HTMLElement | null;
  term: Term | null;
  completed: boolean;
  group: Group;
};
type Group = {
  el: HTMLDetailsElement;
  body: HTMLElement;
  title: HTMLElement;
  count: HTMLElement;
  state: HTMLElement;
  tally: HTMLElement;
  rows: Row[];
  /** v1.2.4: drawn while its turn ran, so it has its header line also with one step */
  live: boolean;
  notes: number;
  over: StepStatus | null;
  /** v1.0.1: how the turn ended (null while it runs, or when it never said) */
  turn: TurnEnd | null;
  listed: boolean;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, content = '') => {
  const n = document.createElement(tag);
  n.className = cls;
  if (content) n.textContent = content;
  return n;
};
const setText = (n: HTMLElement, value: string) => {
  if (n.textContent !== value) n.textContent = value;
};

async function copyCommand(value: string) {
  const bridge = (globalThis as any).charles;
  if (typeof bridge?.copy === 'function') return bridge.copy(value);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
}

function buildTerminal(): { box: HTMLElement; pre: HTMLElement; term: Term } {
  const box = el('div', 'step-detail step-terminal');
  const head = el('div', 'step-term-head');
  const cmd = el('div', 'step-term-cmd');
  cmd.setAttribute('translate', 'no');
  const prefix = el('span', 'step-term-prefix');
  const cwd = el('span', 'step-term-cwd');
  cwd.hidden = true;
  const dollar = el('span', 'step-term-prompt', '$');
  dollar.setAttribute('aria-hidden', 'true');
  prefix.append(cwd, dollar);
  const code = el('code', 'step-term-code');
  cmd.append(prefix, code);
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'step-term-copy';
  copy.setAttribute('aria-label', 'Kopyala');
  copy.dataset.tip = 'Kopyala';
  copy.innerHTML = STEP_COPY_SVG;
  const out = document.createElement('pre');
  out.className = 'step-term-out';
  out.tabIndex = 0;
  out.hidden = true;
  const term: Term = { cwd, code, out, command: '' };
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  copy.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!term.command) return;
    void Promise.resolve(copyCommand(term.command))
      .then(() => {
        copy.classList.toggle('copied', true);
        copy.innerHTML = STEP_CHECK_SVG;
        copy.dataset.tip = 'Kopyalandı';
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copy.classList.toggle('copied', false);
          copy.innerHTML = STEP_COPY_SVG;
          copy.dataset.tip = 'Kopyala';
        }, 1500);
      })
      .catch(() => {});
  };
  head.append(cmd, copy);
  box.append(head, out);
  return { box, pre: out, term };
}

function paintPreview(box: HTMLElement, v: StepView, item: any) {
  const preview = v.preview;
  box.hidden = !preview;
  if (!preview) {
    if (box.dataset.key !== '') {
      box.dataset.key = '';
      box.classList.toggle('has-code', false);
      box.replaceChildren();
    }
    return;
  }
  const isFileOrImage = v.type === 'imageView' || v.type === 'fileChange' || v.label === 'Dosya okuma';
  const isTool = v.type === 'mcpToolCall' || v.type === 'dynamicToolCall';
  const tool = isTool ? text(item?.tool) : '';
  const sep = ' · ';
  let mode = 'text';
  let chip = '';
  let rest = '';
  if (isFileOrImage) {
    mode = 'code';
    chip = preview;
  } else if (isTool) {
    mode = 'code';
    if (tool && preview.startsWith(tool + sep)) {
      chip = tool;
      rest = preview.slice(tool.length);
    } else if (v.label === 'Proje' && preview.includes(sep)) {
      const idx = preview.indexOf(sep);
      chip = preview.slice(0, idx);
      rest = preview.slice(idx);
    } else {
      chip = preview;
    }
  }
  const key = mode + '|' + chip + '|' + rest + '|' + preview;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.classList.toggle('has-code', mode === 'code');
  if (mode === 'code') {
    const nodes: HTMLElement[] = [el('code', 'step-code', chip)];
    if (rest) nodes.push(el('span', 'step-preview-note', rest));
    box.replaceChildren(...nodes);
  } else {
    box.replaceChildren(el('span', 'step-preview-text', preview));
  }
}

/**
 * The lists of one chat. `append` puts a new list at the end of the chat; `liveText` writes a row's
 * output so that a selection in it survives; `changed` is called after anything grew.
 */
export function stepLists(deps: {
  images?: (files: string[], label: string) => HTMLElement;
  replaying?: () => boolean;
  /** is an answer being worked on now? */
  busy?: () => boolean;
  /** v1.3.0: every row says which item it is (data-step-id); off for lists outside the main chat */
  stepIds?: boolean;
  append: (node: HTMLElement) => void; liveText: (box: HTMLElement, text: string) => void; changed: (pre?: HTMLElement | null) => void }) {
  let group: Group | null = null;
  /** v1.0.1: the list whose turn ended last, until the next turn starts (late items go there) */
  let last: Group | null = null;
  let rows = new Map<string, Row>();
  let serial = 0;

  function open(): Group {
    if (group && group.el.isConnected) return group;
    const box = document.createElement('details');
    box.className = 'steps';
    const head = document.createElement('summary');
    head.className = 'steps-head';
    const icon = el('span', 'step-icon');
    icon.setAttribute('aria-hidden', 'true');
    const title = el('span', 'steps-title');
    const count = el('span', 'steps-count');
    const state = el('span', 'steps-state');
    const tally = el('span', 'steps-tally');
    const chevron = el('span', 'steps-chevron');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = STEP_CHEVRON_SVG;
    head.append(icon, title, count, state, tally, chevron);
    const body = el('div', 'steps-body');
    box.append(head, body);
    deps.append(box);
    group = { el: box, body, title, count, state, tally, rows: [], live: false, notes: 0, over: null, turn: null, listed: false };
    return group;
  }

  /** v1.2.4: "34 başarılı · 3 hata", shown as soon as something went wrong; without it the tick says it all. */
  function paintTally(g: Group, t: ReturnType<typeof listTally>) {
    const parts: [string, string][] = t.failed || t.cancelled
      ? ([['done', t.done && t.done + ' başarılı'], ['failed', t.failed && t.failed + ' hata'], ['cancelled', t.cancelled && t.cancelled + ' durduruldu']]
          .filter(([, words]) => words) as [string, string][])
      : [];
    g.tally.hidden = !parts.length;
    const key = parts.map(([, words]) => words).join('|');
    if (g.tally.dataset.key === key) return;
    g.tally.dataset.key = key;
    if (parts.length === g.tally.childElementCount &&
        parts.every(([kind], i) => g.tally.children[i].className === 'tally-' + kind)) {
      parts.forEach(([, words], i) => setText(g.tally.children[i] as HTMLElement, words));
    } else {
      g.tally.replaceChildren(...parts.map(([kind, words]) => el('span', 'tally-' + kind, words)));
    }
  }

  /** v1.2.4: the list of the answer that is being worked on right now. */
  const working = (g: Group) => g === group && !g.over && !deps.replaying?.() && (deps.busy?.() ?? true);

  /** The collapsed line: how many steps so far, or what the whole list came to. */
  function paintHead(g: Group) {
    const n = g.rows.length;
    const images = g.rows.reduce((sum,r)=>sum+(r.gallery?.childElementCount || 0),0);
    const lines = g.rows.map((r) => r.view);
    // a failed row that worked when it was run again says so; its error stays behind it
    const retried = retriedRows(lines);
    g.rows.forEach((r, i) => {
      const again = retried.has(i);
      if (again) r.el.dataset.retried = 'true';
      else delete r.el.dataset.retried;
      const word = r.el.querySelector<HTMLElement>(':scope > .step-line > .step-state');
      if (word) setText(word, again ? RETRIED_TEXT : STATE_TEXT[r.view.status]);
    });
    // v1.2.4: between two steps the answer is still being worked on, so the ring keeps turning
    const now = working(g);
    if (now) g.live = true;
    // a list over (or with nothing running) is decided by its turn's end (v1.0.1)
    const status: ListStatus = now ? 'running' : listStatus(lines, g.turn);
    if (g.el.dataset.status !== status) g.el.dataset.status = status;
    // one step in an older answer: the list is that step itself, with no header line above it
    const single = n === 1 && !g.notes && !g.live;
    g.el.classList.toggle('single', single);
    if (single) g.el.open = true;
    else if (n && !g.listed) {
      // decided once: a later step never opens or closes the list. Live explanations stay visible.
      g.listed = true;
      g.el.open = !deps.replaying?.() && (!!images || (g.notes > 0 && g.el.open));
    }
    const thinking = g.rows.some((r) => r.view.type === 'reasoning');
    const doing = g.rows.some((r) => r.view.type !== 'reasoning');
    setText(g.title, status === 'running' || !thinking ? 'İşlem adımları' : doing ? 'Düşünme ve işlem adımları' : 'Düşünme özeti');
    const steps = lines.filter((r) => r.type !== 'reasoning').length || n; // as listTally counts them
    const previews = g.rows.reduce((sum,r) => sum + (r.view.type === 'imageView' ? 0 : r.gallery?.childElementCount || 0), 0);
    setText(g.count, n ? steps + ' adım' + (previews ? ' · ' + previews + ' görsel' : '') : '');
    if (images) g.count.title = images + ' görsel';
    g.count.hidden = !n;
    const word = listStateText(status, g.turn);
    setText(g.state, word);
    g.state.hidden = !word;
    paintTally(g, listTally(lines));
    g.el.setAttribute('aria-busy', String(status === 'running'));
  }

  function build(view: StepView, inspected = false): { node: HTMLElement; pre: HTMLElement | null; term: Term | null } {
    const icon = el('span', 'step-icon');
    icon.setAttribute('aria-hidden', 'true');
    const kind = el('span', 'step-kind-icon');
    kind.setAttribute('aria-hidden', 'true');
    const label = el('span', 'step-label');
    const preview = el('span', 'step-preview');
    preview.setAttribute('translate', 'no');
    const state = el('span', 'step-state');
    const line = [icon, kind, label, preview, state];
    if (!view.detail && !inspected) {
      // nothing behind it: a status line, not something that opens onto an empty box
      const node = el('div', 'step plain');
      const row = el('div', 'step-line');
      row.append(...line);
      node.append(row);
      return { node, pre: null, term: null };
    }
    const node = document.createElement('details');
    node.className = 'step';
    const head = document.createElement('summary');
    head.className = 'step-line';
    const chevron = el('span', 'step-chevron');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = STEP_CHEVRON_SVG;
    head.append(...line, chevron);
    if (view.type === 'commandExecution') {
      const made = buildTerminal();
      node.append(head, made.box);
      return { node, pre: made.pre, term: made.term };
    }
    if (inspected && !view.detail) {
      node.append(head);
      return { node, pre: null, term: null };
    }
    const pre = document.createElement('pre');
    pre.className = 'step-detail';
    pre.tabIndex = 0;
    node.append(head, pre);
    return { node, pre, term: null };
  }

  function paint(r: Row) {
    const v = r.view;
    const inspected = v.type === 'imageView' && !!deps.images && !!r.item.stepImages?.length;
    const wantDetail = !!v.detail;
    const wantTerm = wantDetail && v.type === 'commandExecution';
    // a row that got its first detail becomes one that opens (or switches into its terminal view)
    if (wantDetail !== !!r.pre || wantTerm !== !!r.term || (inspected && !(r.el instanceof HTMLDetailsElement))) {
      const wasOpen = r.el instanceof HTMLDetailsElement && r.el.open;
      const made = build(v, inspected);
      r.el.replaceWith(made.node);
      r.el = made.node;
      r.pre = made.pre;
      r.term = made.term;
      if (wasOpen && made.node instanceof HTMLDetailsElement) made.node.open = true;
    }
    r.el.dataset.type = v.type;
    r.el.dataset.status = v.status;
    // v1.3.0: one row is one item; other parts of the chat (e.g. "Geri Al") find it by this id
    if (deps.stepIds !== false && r.id && r.el.dataset.stepId !== r.id) r.el.dataset.stepId = r.id;
    const q = (c: string) => r.el.querySelector<HTMLElement>(':scope > .step-line > .' + c)!;
    const iconKey = stepIconKey(v.type, v.label);
    const kindIcon = q('step-kind-icon');
    if (kindIcon && kindIcon.dataset.icon !== iconKey) {
      kindIcon.dataset.icon = iconKey;
      kindIcon.innerHTML = STEP_ICONS[iconKey];
    }
    setText(q('step-label'), v.label);
    paintPreview(q('step-preview'), v, r.item);
    if (v.type === 'commandExecution') q('step-preview').classList.toggle('shell-code', /^[$@]|\r?\n\s*[$@]/.test(v.preview));
    setText(q('step-state'), STATE_TEXT[v.status]);
    if (r.term) {
      const command = text(r.item.command);
      const cwd = text(r.item.cwd).trim();
      const output = text(r.item.aggregatedOutput);
      const code = typeof r.item.exitCode === 'number' && r.item.exitCode !== 0 ? 'Çıkış kodu: ' + r.item.exitCode : '';
      const err = text(r.item.error?.message) || text(r.item.error);
      const outText = [output, code, err].filter(Boolean).join('\n\n').slice(-LIMIT);
      if (r.term.command !== command) {
        r.term.command = command;
        if (typeof document.createTextNode === 'function' && command.length <= 8000) highlightInto(r.term.code, command, 'sh');
        else setText(r.term.code, command);
      }
      r.term.cwd.hidden = !cwd;
      setText(r.term.cwd, cwd);
      if (cwd) r.term.cwd.dataset.tip = cwd;
      else delete r.term.cwd.dataset.tip;
      r.term.out.hidden = !outText.trim();
      deps.liveText(r.term.out, outText);
    } else if (r.pre) deps.liveText(r.pre, v.detail);
    const files = r.item.stepImages;
    if (deps.images && Array.isArray(files) && files.length) {
      const key = JSON.stringify(files);
      if (r.gallery?.dataset.files !== key) {
        r.gallery?.remove();
        const gallery = deps.images(files, inspected ? 'Görsel incelendi' : 'Görsel önizleme');
        gallery.dataset.files = key;
        r.gallery = gallery;
        // An inspection is independently collapsible. Other previews stay outside command output.
        if (gallery.childElementCount) {
          if (inspected && r.el instanceof HTMLDetailsElement) {
            r.el.append(gallery);
            r.el.open = true;
          } else r.el.after(gallery);
          if (!deps.replaying?.()) r.group.el.open = true;
        }
      }
    }
    if (inspected && r.gallery && r.gallery.parentElement !== r.el) r.el.append(r.gallery);
    r.el.classList.toggle('has-gallery', Boolean(r.gallery?.childElementCount));
  }

  /** One reported item, at its start or its end. Returns false when it is not drawn. */
  function update(item: any, completed = false): boolean {
    const id = String(item?.id ?? '');
    const key = id || 'x' + ++serial;
    const known = rows.get(key);
    const merged = mergeItem(known?.item, item);
    const done = completed || !!known?.completed;
    const view = describe(merged, done);
    if (!view) return false;
    // a list that is over stays as it was reported: a late event may add output or a detail, but no
    // longer turns a row (and with it the list) back to running or to an error (v1.0.1)
    if (known) {
      known.item = merged;
      known.view = known.group.over ? { ...view, status: known.view.status } : view;
      known.completed = done;
      paint(known);
      paintHead(known.group);
      deps.changed(known.pre);
      return true;
    }
    // v1.0.1: an item that arrives after its turn ended (and before the next one started) joins that
    // turn's list as a finished row; it used to open a new list after the answer whose header,
    // with no turn end of its own, could spin for good
    const late = !group && last?.el.isConnected ? last : null;
    const g = late || open();
    if (late && late.over && view.status === 'running') view.status = late.over;
    const made = build(view, view.type === 'imageView' && !!deps.images && !!merged.stepImages?.length);
    g.body.append(made.node);
    const r: Row = { id, item: merged, view, el: made.node, pre: made.pre, term: made.term, completed: done || !!late, group: g };
    g.rows.push(r);
    rows.set(key, r);
    paint(r);
    paintHead(g);
    deps.changed(r.pre);
    return true;
  }

  /** More output for a running command. */
  function output(id: string, delta: string) {
    const r = rows.get(String(id));
    if (!r || !delta) return;
    update({ id, type: r.item.type, aggregatedOutput: (text(r.item.aggregatedOutput) + delta).slice(-LIMIT) });
  }

  /** A note Charles wrote between steps: it stands in the list, at the place it was written. */
  function note(node: HTMLElement) {
    const g = open();
    g.notes++;
    g.body.append(node);
    // the first explanation at the start of an answer opens the list, so it is read; later ones leave it as it is
    if (g.notes === 1 && (!g.rows.length || (g.rows.length === 1 && !deps.replaying?.()))) g.el.open = true;
    paintHead(g);
  }

  /**
   * A list that is over folds its progress notes away, also when it holds nothing else, so they do not
   * read like a second answer. Pictures and a lone second-opinion notice stay in view.
   */
  function fold(g: Group) {
    if (!g.notes || g.rows.some((row) => row.gallery?.childElementCount)) return;
    if (!g.rows.length && !g.body.querySelector(':scope > .progress-message')) return;
    g.el.open = false;
  }

  /**
   * The turn is over. A step that never reported its end is not left "running" for good: it was
   * stopped with the turn, or it finished with it.
   */
  function finish(turn: 'completed' | 'interrupted' | 'failed' | 'steered' | string) {
    const g = group;
    group = null;
    if (!g || !g.el.isConnected) return;
    // v1.0.1: the turn's own end is kept (a failed turn used to be stored as "cancelled")
    const end: TurnEnd =
      turn === 'completed'
        ? 'completed'
        : turn === 'steered'
          ? 'steered'
          : turn === 'failed'
            ? 'failed'
            : 'interrupted';
    const to: StepStatus = end === 'completed' || end === 'steered' ? 'done' : 'cancelled';
    for (const r of g.rows)
      if (r.view.status === 'running') {
        r.view = { ...r.view, status: to };
        r.completed = true;
        paint(r);
      }
    g.over = to;
    g.turn = end;
    last = g;
    paintHead(g);
    fold(g);
  }

  /** The next step starts a list of its own (a new turn, a message in between). */
  function next() {
    const g = group;
    group = null;
    last = null;
    if (!g) return;
    paintHead(g); // no longer the one being worked on: its ring stops
    fold(g);
  }
  /** v1.2.4: a chat reopened while its answer is being worked on: its last list goes on. */
  const resume = () => {
    if (group?.rows.length) paintHead(group);
  };
  function clear() {
    group = null;
    last = null;
    rows.clear();
  }
  /** For code that fills the chat out of order (older messages drawn above): keep and put back. */
  const hold = () => { const state = {group,last,rows}; group = last = null; rows = new Map(); return state; };
  const restore = (kept: ReturnType<typeof hold>) => {
    rows = kept.rows;
    group = kept.group;
    last = kept.last;
  };
  return { update, output, note, finish, next, resume, clear, hold, restore, has: (id: string) => rows.has(String(id)) };
}

/** v1.3.0: where a subagent task stands, for its list of steps. */
export type TaskState = 'active' | 'completed' | 'failed' | 'cancelled';

/**
 * v1.3.0: the steps of one subagent task, drawn with the very list and rows of the main chat (stepLists).
 * `sync` is given the task's whole list of items each time. Only an item that changed is passed on, and a
 * row changes in place: what the reader opened stays open, the place in the page stays, nothing blinks.
 * A task that ended closes its list like a finished turn (completed, failed, or stopped).
 */
export function taskSteps(deps: {
  host: HTMLElement;
  images?: (files: string[], label: string) => HTMLElement;
  liveText?: (box: HTMLElement, text: string) => void;
  /** a progress note of the task (commentary): fill `node` with `text` */
  note?: (node: HTMLElement, text: string) => void;
}) {
  let active = false;
  let filling = false;
  let given = new Map<string, string>();
  let notes = new Map<string, HTMLElement>();
  let ended = '';
  const lists = stepLists({
    images: deps.images,
    replaying: () => filling,
    busy: () => active,
    stepIds: false,
    append: (node) => deps.host.append(node),
    // a command's output and a tool's result are not interface text (in the main chat `#feed pre` says so)
    liveText: (box, value) => {
      if (box.getAttribute?.('translate') !== 'no') box.setAttribute('translate', 'no');
      if (deps.liveText) deps.liveText(box, value);
      else setText(box, value);
    },
    changed: () => {},
  });
  function reset() {
    lists.clear();
    deps.host.replaceChildren();
    given = new Map();
    notes = new Map();
    ended = '';
  }
  /** Draws what is new. `first`: the task was just opened (a finished one is then shown like history). */
  function sync(items: any[], state: TaskState, first = false): boolean {
    // a task that runs again after it ended starts a list of its own
    if (ended && state === 'active') reset();
    active = state === 'active';
    filling = first && !active;
    let changed = false;
    for (const item of Array.isArray(items) ? items : []) {
      const id = String(item?.id ?? '');
      if (!id || !item.type) continue;
      const key = JSON.stringify(item);
      if (given.get(id) === key) continue;
      given.set(id, key);
      changed = true;
      if (item.type === 'agentMessage') {
        const words = text(item.text);
        if (!deps.note || !words.trim()) continue;
        let node = notes.get(id);
        if (!node) {
          node = el('div', 'message agent progress-message');
          notes.set(id, node);
          lists.note(node);
        }
        deps.note(node, words);
        continue;
      }
      lists.update(item, item.completed === true);
    }
    if (!active && ended !== state) {
      ended = state;
      lists.finish(state === 'completed' ? 'completed' : state === 'failed' ? 'failed' : 'interrupted');
    } else if (changed && active) lists.resume();
    filling = false;
    return deps.host.childElementCount > 0;
  }
  return { sync, reset };
}
