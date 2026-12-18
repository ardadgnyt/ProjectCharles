import { decorateDraft } from './draft-markdown';
// v1.1.0: formulas in the message box. A formula pasted into the box (one copied from an answer, or
// any "$…$" / "$$…$$" LaTeX) is drawn as a formula there too, not left as "\frac{…}" source.
//
// The box is a <textarea> (#prompt), and much of Charles reads and writes it (sending, the queue of
// extra instructions, dictation, quotes from the right-click menu). It stays the one source of the
// text. For math and inline Markdown, an editable box takes its place on screen: plain
// text plus formulas as single pieces (a formula is removed whole with Backspace). Every change there is
// written back into the textarea as text with the formulas as $…$, so what is sent is unchanged. When no
// formula is left (or the box is emptied after sending) the textarea is back.
import { formulaMathML, mathReady } from './math';
import { mathmlToTex } from './math-copy';

type Piece = { text: string } | { tex: string; display: boolean };

/** Splits a draft into text and formulas ($$…$$, $…$, \[…\], \(…\)) with the rules answers use. */
export function mathPieces(src: string, sources?: string[]): Piece[] {
  const out: Piece[] = [];
  let text = '';
  // Repeated unmatched openers in pasted source should not rescan the rest of the file.
  const unmatched = new Set<string>();
  for (let i = 0; i < src.length; ) {
    const rest = src.slice(i, i + 2);
    if (src[i] === '`') {
      const fence = /^`+/.exec(src.slice(i))![0];
      const close = src.indexOf(fence, i + fence.length);
      const end = close < 0 ? i + fence.length : close + fence.length;
      text += src.slice(i, end);
      i = end;
      continue;
    }
    const open = rest.startsWith('$$') ? '$$' : rest.startsWith('\\[') ? '\\[' : rest.startsWith('\\(') ? '\\(' : rest[0] === '$' && src[i - 1] !== '\\' ? '$' : '';
    if (open && !unmatched.has(open) && src[i - 1] !== '\\') {
      const close = open === '\\[' ? '\\]' : open === '\\(' ? '\\)' : open;
      const start = i + open.length;
      let end = src.indexOf(close, start);
      while (end >= 0 && src[end - 1] === '\\' && open === '$') end = src.indexOf(close, end + 1);
      if (end < 0) unmatched.add(open);
      const ok =
        end > start &&
        !(open === '$' && (/\s/.test(src[start]) || /\s/.test(src[end - 1]) || /\d/.test(src[end + 1] || '') || src.slice(start, end).includes('\n')));
      if (ok) {
        if (text) out.push({ text });
        text = '';
        sources?.push(src.slice(i, end + close.length));
        out.push({ tex: src.slice(start, end).trim(), display: open === '$$' || open === '\\[' });
        i = end + close.length;
        continue;
      }
    }
    text += src[i++];
  }
  if (text) out.push({ text });
  return out;
}
export const hasMath = (src: string) => mathPieces(src).some((p) => 'tex' in p);

const drawFormula = (tex: string) => formulaMathML(tex);

/** The LaTeX a paste carries: its text, or the formula inside MathML-only HTML (other apps). */
function pastedTex(data: DataTransfer | null): string {
  const text = data?.getData('text/plain') || '';
  if (text.length > 100000) return '';
  if (hasMath(text)) return text;
  const html = data?.getData('text/html') || '';
  if (html.length > 500000 || !/<math[\s>]/i.test(html)) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const maths = [...doc.querySelectorAll('math')];
  if (!maths.length || (doc.body.textContent || '').trim() !== maths.map((m) => m.textContent || '').join('').trim()) return '';
  return maths
    .map((m) => {
      const tex = m.querySelector('annotation[encoding="application/x-tex"]')?.textContent || mathmlToTex(m);
      return m.getAttribute('display') === 'block' ? '$$' + tex + '$$' : '$' + tex + '$';
    })
    .join(' ');
}

const hasImageFile = (data: DataTransfer | null) =>
  Array.from(data?.items || []).some((item) => item.kind === 'file' && item.type.startsWith('image/'));

function needsEditor(text: string) {
  return hasMath(text) || /[`*_~]|^>+ /m.test(text);
}

export function promptMath(prompt: HTMLTextAreaElement, composer: HTMLElement) {
  const rich = document.createElement('div');
  rich.id = prompt.id + '-rich';
  rich.className = 'prompt-rich';
  rich.contentEditable = 'plaintext-only';
  rich.spellcheck = false;
  rich.setAttribute('translate', 'no');
  rich.setAttribute('role', 'textbox');
  rich.setAttribute('aria-multiline', 'true');
  rich.hidden = true;
  prompt.after(rich);

  const field = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!;
  const read = () => field.get!.call(prompt) as string;
  let on = false;
  let revision = 0;
  let composing = false;
  let internalInput = false;
  const limit = prompt.maxLength > 0 ? prompt.maxLength : 100000;
  type Snap = { text: string; caret: number };
  const undoStack: Snap[] = [];
  const redoStack: Snap[] = [];
  let lastSnap: Snap | null = null;
  function pushUndo(snap: Snap | null) {
    if (!snap) return;
    const top = undoStack[undoStack.length - 1];
    if (top && top.text === snap.text) return;
    undoStack.push(snap);
    if (undoStack.length > 50) undoStack.shift();
    redoStack.length = 0;
  }
  function clearHistory() {
    undoStack.length = 0;
    redoStack.length = 0;
    lastSnap = null;
  }

  /** The text of the editable box: formulas as $…$, line breaks as \n. */
  function serialize(node: Node = rich): string {
    let out = '';
    node.childNodes.forEach((n, i) => {
      if (n.nodeType === Node.TEXT_NODE) out += n.nodeValue || '';
      else if (n instanceof HTMLElement) {
        if (n.classList.contains('prompt-formula')) {
          out += n.dataset.source || '';
        } else if (n.tagName === 'BR') out += '\n';
        else {
          if (i > 0 && /^(DIV|P)$/.test(n.tagName) && !out.endsWith('\n')) out += '\n';
          out += serialize(n);
        }
      }
    });
    return out;
  }
  function formulaNode(tex: string, display: boolean, source: string) {
    const html = tex.length <= 8192 ? drawFormula(tex) : null;
    if (html === null) return document.createTextNode(source);
    const chip = document.createElement('span');
    chip.className = 'prompt-formula';
    chip.contentEditable = 'false';
    chip.dataset.source = source;
    chip.dataset.tex = tex;
    chip.dataset.display = display ? '1' : '0';
    chip.setAttribute('aria-label', source);
    chip.innerHTML = html;
    return chip;
  }
  function nodesOf(src: string) {
    const frag = document.createDocumentFragment();
    const sources: string[] = [];
    let index = 0;
    for (const p of mathPieces(src, sources)) {
      if ('text' in p) frag.append(decorateDraft(p.text));
      else {
        const source = sources[index++];
        frag.append(index <= 128 ? formulaNode(p.tex, p.display, source) : document.createTextNode(source));
      }
    }
    return frag;
  }
  function caretAfter(node: Node | null) {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    if (node && node.parentNode) range.setStartAfter(node);
    else {
      range.selectNodeContents(rich);
      range.collapse(false);
    }
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  function offset() {
    const sel = window.getSelection();
    if (!sel?.rangeCount || !rich.contains(sel.focusNode)) return read().length;
    const before = document.createRange();
    before.selectNodeContents(rich);
    before.setEnd(sel.focusNode!, sel.focusOffset);
    return serialize(before.cloneContents()).length;
  }
  function placeBefore(node: Node) {
    const sel = window.getSelection();
    if (!sel || !node.parentNode) return;
    const range = document.createRange();
    range.setStartBefore(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  function placeIn(container: Node, target: number): number {
    let remaining = Math.max(0, target);
    let endedNl = false;
    const children = [...container.childNodes];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.nodeValue || '';
        if (remaining <= text.length) {
          window.getSelection()?.collapse(child, remaining);
          return -1;
        }
        remaining -= text.length;
        endedNl = text.endsWith('\n');
        continue;
      }
      if (!(child instanceof HTMLElement)) continue;
      if (child.classList.contains('prompt-formula')) {
        const len = (child.dataset.source || '').length;
        if (remaining <= len) {
          if (remaining === 0) placeBefore(child);
          else caretAfter(child);
          return -1;
        }
        remaining -= len;
        endedNl = false;
        continue;
      }
      if (child.tagName === 'BR') {
        if (remaining === 0) {
          placeBefore(child);
          return -1;
        }
        if (remaining === 1) {
          caretAfter(child);
          return -1;
        }
        remaining -= 1;
        endedNl = true;
        continue;
      }
      if (i > 0 && /^(DIV|P)$/.test(child.tagName) && !endedNl) {
        if (remaining === 0) {
          placeBefore(child);
          return -1;
        }
        remaining -= 1;
      }
      const next = placeIn(child, remaining);
      if (next < 0) return -1;
      remaining = next;
      endedNl = serialize(child).endsWith('\n');
    }
    return remaining;
  }
  function place(caret: number) {
    if (placeIn(rich, caret) >= 0) caretAfter(null);
  }
  // A late KaTeX result must neither revive a sent draft nor steal focus from another control.
  function start(src: string) {
    const ticket = ++revision;
    const wasOn = on;
    const go = () => {
      if (ticket !== revision || composing || read() !== src) return;
      const focused = document.activeElement === prompt || document.activeElement === rich;
      const caret = prompt.selectionEnd;
      const frag = nodesOf(src);
      if (!frag.querySelector('.prompt-formula, .draft-marker')) {
        stop(caret);
        if (wasOn) changed();
        return;
      }
      on = true;
      lastSnap = { text: src, caret };
      composer.classList.add('math-draft');
      prompt.closest('#composer-bar')?.classList.add('multiline');
      rich.replaceChildren(frag);
      rich.hidden = false;
      reflect();
      if (focused) {
        rich.focus({ preventScroll: true });
        place(caret);
        // Replacing styled nodes can leave the cursor outside a long, scrolled draft.
        const selection = window.getSelection();
        if (selection?.rangeCount && rich.scrollHeight > rich.clientHeight) {
          const rect = selection.getRangeAt(0).getBoundingClientRect();
          const box = rich.getBoundingClientRect();
          if (rect.height && rect.bottom > box.bottom) rich.scrollTop += rect.bottom - box.bottom + 6;
          else if (rect.height && rect.top < box.top) rich.scrollTop -= box.top - rect.top + 6;
        }
      }
    };
    if (!hasMath(src)) go();
    else void mathReady().then(go);
  }
  function stop(caret = read().length) {
    ++revision;
    if (!on) return;
    on = false;
    const hadFocus = document.activeElement === rich;
    rich.hidden = true;
    rich.replaceChildren();
    composer.classList.remove('math-draft');
    if (hadFocus) {
      HTMLTextAreaElement.prototype.focus.call(prompt, { preventScroll: true });
      prompt.setSelectionRange(caret, caret);
    }
  }
  function changed() {
    internalInput = true;
    try {
      prompt.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      internalInput = false;
    }
  }
  function write(text: string) {
    field.set!.call(prompt, text);
    changed();
  }

  // whatever sets the text from code (sending empties it, a queued instruction comes back, dictation)
  Object.defineProperty(prompt, 'value', {
    configurable: true,
    get: () => read(),
    set: (v: string) => {
      const prev = read();
      const prevCaret = on ? offset() : prompt.selectionEnd;
      field.set!.call(prompt, v);
      const text = read();
      const wasRich = on;
      if (!text) clearHistory();
      else if (prev !== text && (wasRich || needsEditor(text))) pushUndo({ text: prev, caret: prevCaret });
      if (needsEditor(text)) start(text);
      else {
        stop();
        if (text) lastSnap = { text, caret: text.length };
      }
      if (wasRich && !on) changed();
    },
  });
  // code that focuses the box focuses what is on screen
  prompt.focus = (options?: FocusOptions) => {
    if (!on) return HTMLTextAreaElement.prototype.focus.call(prompt, options);
    if (document.activeElement === rich) return;
    rich.focus(options);
    place(prompt.selectionEnd);
  };

  function applyHistory(snap: Snap) {
    lastSnap = snap;
    field.set!.call(prompt, snap.text);
    prompt.setSelectionRange(snap.caret, snap.caret);
    if (needsEditor(snap.text)) start(snap.text);
    else stop(snap.caret);
    changed();
  }
  function handleUndoKey(e: KeyboardEvent): boolean {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || composing || prompt.disabled || prompt.readOnly) return false;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      if (!undoStack.length) return false;
      e.preventDefault();
      const cur: Snap = { text: read(), caret: on ? offset() : prompt.selectionEnd };
      const prev = undoStack.pop()!;
      redoStack.push(cur);
      if (redoStack.length > 50) redoStack.shift();
      applyHistory(prev);
      return true;
    }
    if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
      if (!redoStack.length) return false;
      e.preventDefault();
      const cur: Snap = { text: read(), caret: on ? offset() : prompt.selectionEnd };
      const next = redoStack.pop()!;
      undoStack.push(cur);
      if (undoStack.length > 50) undoStack.shift();
      applyHistory(next);
      return true;
    }
    return false;
  }

  // Native typing and undo change value without going through the instance setter.
  prompt.addEventListener('compositionstart', () => { composing = true; });
  prompt.addEventListener('compositionend', () => {
    composing = false;
    if (needsEditor(read())) start(read());
  });
  prompt.addEventListener('keydown', (e) => {
    if (!on && undoStack.length) handleUndoKey(e);
  });
  prompt.addEventListener('input', () => {
    if (on || composing || internalInput) return;
    ++revision;
    const text = read();
    if (needsEditor(text)) {
      if (lastSnap && lastSnap.text !== text) pushUndo(lastSnap);
      start(text);
    } else if (undoStack.length || redoStack.length) {
      // Plain typing in the textarea diverges from rich-editor history.
      clearHistory();
    } else {
      lastSnap = { text, caret: prompt.selectionEnd };
    }
  });
  prompt.addEventListener('paste', (e) => {
    if (hasImageFile(e.clipboardData)) return;
    const tex = pastedTex(e.clipboardData);
    if (!tex || prompt.disabled || prompt.readOnly) return;
    e.preventDefault();
    if (read().length + tex.length - (prompt.selectionEnd - prompt.selectionStart) > limit) return;
    pushUndo({ text: read(), caret: prompt.selectionEnd });
    prompt.setRangeText(tex, prompt.selectionStart, prompt.selectionEnd, 'end');
    if (needsEditor(read())) start(read());
    changed();
  });
  function selected() {
    const sel = window.getSelection();
    if (!sel?.rangeCount || !rich.contains(sel.anchorNode) || !rich.contains(sel.focusNode)) return;
    return sel.getRangeAt(0);
  }
  rich.addEventListener('paste', (e) => {
    if (hasImageFile(e.clipboardData)) return;
    const range = selected();
    if (!range || prompt.disabled || prompt.readOnly) return;
    const tex = pastedTex(e.clipboardData);
    if (!tex) return;
    e.preventDefault();
    if (read().length + tex.length - serialize(range.cloneContents()).length > limit) return;
    pushUndo({ text: read(), caret: offset() });
    range.deleteContents();
    const frag = nodesOf(tex);
    const last = frag.lastChild;
    range.insertNode(frag);
    caretAfter(last);
    sync();
  });
  function sync() {
    const text = serialize();
    const caret = offset();
    if (text.length > limit) return start(read());
    if (lastSnap && lastSnap.text !== text) pushUndo(lastSnap);
    lastSnap = { text, caret };
    write(text);
    prompt.setSelectionRange(caret, caret);
    if (composing) return;
    if (needsEditor(text)) start(text);
    else {
      stop(caret);
      changed();
    }
  }
  rich.addEventListener('compositionstart', () => { composing = true; });
  rich.addEventListener('compositionend', () => { composing = false; sync(); });
  rich.addEventListener('input', sync);
  // the keys the box answers (Enter sends, Ctrl+Enter, Shift+Enter is a new line) are the textarea's
  rich.addEventListener('keydown', (e) => {
    if (handleUndoKey(e)) return;
    if (e.key !== 'Enter' || e.isComposing || composing || e.keyCode === 229) return;
    if (e.shiftKey) {
      e.preventDefault();
      document.execCommand('insertText', false, '\n');
      return;
    }
    const copy = new KeyboardEvent('keydown', {
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      repeat: e.repeat,
      isComposing: e.isComposing,
      bubbles: false,
      cancelable: true,
    });
    prompt.dispatchEvent(copy);
    if (copy.defaultPrevented) e.preventDefault();
  });
  // copying out of the box keeps the formulas as $…$
  function clipboard(e: ClipboardEvent) {
    const range = selected();
    if (!range || range.collapsed || !e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', serialize(range.cloneContents()));
    if (e.type === 'cut' && !prompt.disabled && !prompt.readOnly) {
      pushUndo({ text: read(), caret: offset() });
      range.deleteContents();
      sync();
    }
  }
  rich.addEventListener('copy', clipboard);
  rich.addEventListener('cut', clipboard);
  function reflect() {
    rich.setAttribute('aria-label', prompt.getAttribute('aria-label') || prompt.placeholder || '');
    rich.setAttribute('aria-description', prompt.getAttribute('aria-description') || '');
    rich.contentEditable = prompt.disabled || prompt.readOnly ? 'false' : 'plaintext-only';
    rich.tabIndex = prompt.disabled ? -1 : 0;
  }
  new MutationObserver(reflect).observe(prompt, {
    attributes: true, attributeFilter: ['placeholder', 'aria-label', 'aria-description', 'disabled', 'readonly'],
  });

  return { active: () => on, element: rich };
}
