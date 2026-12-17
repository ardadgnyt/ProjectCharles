// Copying formulas out of the chat. A whole formula is copied as its LaTeX source ($…$ or $$…$$) with
// its MathML beside it. v1.1.0: a selection that takes only part of a formula (say "x^2 - 5x" out of
// $$x^2 - 5x + 6 = 0$$) is copied as the LaTeX of just that part. It used to come out as the bare text
// of the MathML pieces, one per line ("x", "2", …), which then landed in the message box like that.

const mathOf = (el: Element) => el.querySelector('math')?.outerHTML || '';

export function formulaClip(el: HTMLElement) {
  const tex = el.dataset.tex || el.querySelector('annotation[encoding="application/x-tex"]')?.textContent || '';
  const display = el.dataset.display === '1';
  return { text: display ? '$$' + tex + '$$' : '$' + tex + '$', html: mathOf(el) || '' };
}

// ── MathML → LaTeX (enough for the MathML KaTeX writes) ─────────────────────────────────────────
const SYMBOLS: Record<string, string> = {
  '−': '-',
  '×': '\\times',
  '÷': '\\div',
  '·': '\\cdot',
  '⋅': '\\cdot',
  '±': '\\pm',
  '∓': '\\mp',
  '≤': '\\le',
  '≥': '\\ge',
  '≠': '\\ne',
  '≈': '\\approx',
  '≡': '\\equiv',
  '∼': '\\sim',
  '∝': '\\propto',
  '→': '\\to',
  '←': '\\leftarrow',
  '⇒': '\\Rightarrow',
  '⇔': '\\Leftrightarrow',
  '↦': '\\mapsto',
  '∞': '\\infty',
  '∑': '\\sum',
  '∏': '\\prod',
  '∫': '\\int',
  '∬': '\\iint',
  '∭': '\\iiint',
  '∮': '\\oint',
  '∂': '\\partial',
  '∇': '\\nabla',
  '∈': '\\in',
  '∉': '\\notin',
  '⊂': '\\subset',
  '⊆': '\\subseteq',
  '∪': '\\cup',
  '∩': '\\cap',
  '∅': '\\emptyset',
  '∀': '\\forall',
  '∃': '\\exists',
  '¬': '\\neg',
  '∧': '\\land',
  '∨': '\\lor',
  '…': '\\ldots',
  '⋯': '\\cdots',
  '′': "'",
  '°': '^\\circ',
  '∘': '\\circ',
  '∠': '\\angle',
  '⊥': '\\perp',
  '∥': '\\parallel',
  '⁡': '',
  '⁢': '',
  '⁣': ',',
  ' ': ' ',
};
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho varsigma sigma tau upsilon phi chi psi omega'.split(' ');
for (let i = 0; i < GREEK.length; i++) {
  if (GREEK[i] !== 'omicron' && GREEK[i] !== 'varsigma') SYMBOLS[String.fromCharCode(0x3b1 + i)] = '\\' + GREEK[i];
}
for (const [ch, name] of [['Γ', 'Gamma'], ['Δ', 'Delta'], ['Θ', 'Theta'], ['Λ', 'Lambda'], ['Ξ', 'Xi'], ['Π', 'Pi'], ['Σ', 'Sigma'], ['Φ', 'Phi'], ['Ψ', 'Psi'], ['Ω', 'Omega'], ['ϕ', 'phi'], ['φ', 'varphi'], ['ϵ', 'epsilon'], ['ε', 'varepsilon']])
  SYMBOLS[ch] = '\\' + name;
const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'deg', 'arg', 'dim', 'ker']);
const ACCENTS: Record<string, string> = { '^': '\\hat', 'ˆ': '\\hat', '¯': '\\bar', '‾': '\\overline', '→': '\\vec', '⃗': '\\vec', '˙': '\\dot', '¨': '\\ddot', '~': '\\tilde', '˜': '\\tilde' };

const chars = (s: string) => join([...s].map((c) => SYMBOLS[c] ?? (/[{}%&#$]/.test(c) ? '\\' + c : c)));
/** Joins pieces, with a space where a command would otherwise run into a letter (\times x). */
function join(parts: string[]) {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    if (/\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z0-9]/.test(p)) out += ' ';
    out += p;
  }
  return out;
}
const group = (s: string) => (s.length === 1 || /^\\[a-zA-Z]+$/.test(s) ? s : '{' + s + '}');

function texOf(n: Node): string {
  if (n.nodeType === Node.TEXT_NODE) return chars(n.nodeValue || '');
  if (n.nodeType !== Node.ELEMENT_NODE && n.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return '';
  const el = n as Element;
  const tag = n.nodeType === Node.ELEMENT_NODE ? el.localName : '#fragment';
  const kids = [...n.childNodes].filter((c) => c.nodeType === Node.ELEMENT_NODE || (c.nodeValue || '').trim());
  const k = (i: number) => (kids[i] ? texOf(kids[i]) : '');
  const all = () => join(kids.map(texOf));
  switch (tag) {
    case 'annotation':
    case 'annotation-xml':
      return '';
    case 'button':
      return '';
    case 'mi': {
      const text = (el.textContent || '').trim();
      const variant = el.getAttribute?.('mathvariant') || '';
      if (variant === 'double-struck' && /^[A-Za-z0-9]+$/.test(text)) return '\\mathbb{' + text + '}';
      if (variant === 'script' && /^[A-Za-z]+$/.test(text)) return '\\mathcal{' + text + '}';
      if (variant === 'fraktur' && /^[A-Za-z]+$/.test(text)) return '\\mathfrak{' + text + '}';
      if (variant === 'bold' && /^[A-Za-z0-9]+$/.test(text)) return '\\mathbf{' + text + '}';
      if (text.length > 1 && FUNCTIONS.has(text)) return '\\' + text;
      if (text.length > 1 && /^[A-Za-z]+$/.test(text)) return '\\mathrm{' + text + '}';
      return chars(text);
    }
    case 'mn':
    case 'mo':
      return chars((el.textContent || '').trim());
    case 'mtext': {
      const text = (el.textContent || '').replace(/[\\{}%&#$_^~]/g, (ch) =>
        ch === '\\' ? '\\textbackslash ' : ch === '^' ? '\\textasciicircum ' : ch === '~' ? '\\textasciitilde ' : '\\' + ch,
      );
      return text.trim() ? '\\text{' + text + '}' : ' ';
    }
    case 'mspace':
      return ' ';
    case 'msup': {
      if (kids.length < 2) return k(0);
      const exp = (kids[1].textContent || '').trim() === '°' ? '\\circ' : k(1);
      return group(k(0)) + '^' + group(exp);
    }
    case 'msub':
      return kids.length < 2 ? k(0) : group(k(0)) + '_' + group(k(1));
    case 'msubsup':
      return kids.length < 2 ? k(0) : group(k(0)) + '_' + group(k(1)) + (kids.length > 2 ? '^' + group(k(2)) : '');
    case 'munderover':
      return kids.length < 2 ? k(0) : group(k(0)) + '_' + group(k(1)) + (kids.length > 2 ? '^' + group(k(2)) : '');
    case 'munder': {
      if (kids.length < 2) return k(0);
      const under = (kids[1].textContent || '').trim();
      if (under === '⏟') return '\\underbrace{' + k(0) + '}';
      if (under === '‾' || under === '_') return '\\underline{' + k(0) + '}';
      const base = k(0);
      return (base.startsWith('\\underbrace{') ? base : group(base)) + '_' + group(k(1));
    }
    case 'mover': {
      if (kids.length < 2) return k(0);
      const over = (kids[1].textContent || '').trim();
      if (over === '⏞') return '\\overbrace{' + k(0) + '}';
      const base = k(0);
      if (base.startsWith('\\overbrace{')) return base + '^' + group(k(1));
      const accent = ACCENTS[over];
      return accent ? accent + '{' + base + '}' : '\\overset{' + k(1) + '}{' + base + '}';
    }
    case 'mfrac': {
      if (kids.length < 2) return k(0);
      const thick = (el.getAttribute?.('linethickness') || '').trim();
      if (thick === '0' || thick === '0px') return '\\genfrac{}{}{0pt}{}{' + k(0) + '}{' + k(1) + '}';
      return '\\frac{' + k(0) + '}{' + k(1) + '}';
    }
    case 'msqrt':
      return '\\sqrt{' + all() + '}';
    case 'mroot':
      return kids.length < 2 ? '\\sqrt{' + k(0) + '}' : '\\sqrt[' + k(1) + ']{' + k(0) + '}';
    case 'mtable':
      return '\\begin{matrix}' + kids.map(texOf).filter(Boolean).join(' \\\\ ') + '\\end{matrix}';
    case 'mtr':
      return kids.map(texOf).join(' & ');
    case 'mlabeledtr':
      return (kids.length > 1 ? kids.slice(1) : kids).map(texOf).join(' & ');
    case 'mstyle': {
      const color = (el.getAttribute?.('mathcolor') || '').trim();
      const inner = all();
      return color && /^(#[0-9a-f]{3,6}|[a-z]{3,20})$/i.test(color) && inner ? '\\textcolor{' + color + '}{' + inner + '}' : inner;
    }
    default:
      // math, semantics, mrow, mpadded, menclose, mtd, a fragment, a wrapper span
      return all();
  }
}

/** The LaTeX of a MathML tree or of the pieces of one (a part of a formula that was selected). */
export function mathmlToTex(node: Node) {
  return texOf(node).replace(/\s+/g, ' ').trim();
}

// ── Copying a selection ────────────────────────────────────────────────────────────────────────
const FORMULA = '.math-inline, .math-display';

/** Is `inner` (a range of the selection) the whole of `el`? */
function covers(range: Range, el: Element) {
  const target = el.querySelector('math') || el;
  const whole = document.createRange();
  whole.selectNodeContents(target);
  return range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0;
}

/**
 * What the copy of a selection in the chat puts on the clipboard, or null when there is no formula in
 * it (the browser then copies as usual). Formulas the selection takes in whole go as their source;
 * a formula it takes only part of goes as the LaTeX of that part.
 */
export function copySelection(sel: Selection): { text: string; html: string } | null {
  const fragment = document.createDocumentFragment();
  const marked: Element[] = [];
  let inside: Element | null = null;
  try {
    for (let i = 0; i < sel.rangeCount; i++) {
      const range = sel.getRangeAt(i);
      const common = range.commonAncestorContainer;
      const host = (common.nodeType === Node.ELEMENT_NODE ? (common as Element) : common.parentElement)?.closest(FORMULA);
      if (host && sel.rangeCount === 1 && !covers(range, host)) inside = host;
      const scope = (common.nodeType === Node.ELEMENT_NODE ? (common as Element) : common.parentElement) || document.body;
      for (const f of [scope.closest(FORMULA), ...scope.querySelectorAll(FORMULA)]) {
        if (!f || !range.intersectsNode(f) || covers(range, f)) continue;
        f.setAttribute('data-partial', '1');
        marked.push(f);
      }
      const selection = range.cloneContents();
      // cloneContents omits the common ancestor. Keep a selected fraction, power or matrix
      // structured without pulling any unselected siblings into the clipboard.
      if (inside && common.nodeType === Node.ELEMENT_NODE && (common as Element).namespaceURI === 'http://www.w3.org/1998/Math/MathML') {
        const wrapper = common.cloneNode(false);
        wrapper.appendChild(selection);
        fragment.append(wrapper);
      } else fragment.append(selection);
    }
  } finally {
    for (const f of marked) f.removeAttribute('data-partial');
  }
  if (inside) {
    // the whole selection lies inside one formula: the clone holds only its MathML pieces
    const tex = mathmlToTex(fragment);
    if (!tex) return null;
    // A fragment is pasted into a sentence, even when its source was a display equation.
    return { text: '$' + tex + '$', html: '' };
  }
  return selectionClip(fragment);
}

export function selectionClip(fragment: DocumentFragment) {
  const formulas = fragment.querySelectorAll('.math-inline, .math-display, math');
  if (!formulas.length) return null;
  const textCopy = fragment.cloneNode(true) as DocumentFragment;
  for (const el of textCopy.querySelectorAll('.math-copy')) el.remove();
  for (const el of [...textCopy.querySelectorAll<HTMLElement>('.math-inline, .math-display')]) {
    if (el.dataset.partial === '1') {
      const tex = mathmlToTex(el.querySelector('math') || el);
      const display = el.dataset.display === '1';
      el.replaceWith(document.createTextNode(tex ? (display ? '$$' + tex + '$$' : '$' + tex + '$') : ''));
    } else el.replaceWith(document.createTextNode(formulaClip(el).text));
  }
  for (const m of [...textCopy.querySelectorAll('math')]) {
    const tex = m.querySelector('annotation[encoding="application/x-tex"]')?.textContent || mathmlToTex(m);
    m.replaceWith(document.createTextNode(m.getAttribute('display') === 'block' ? '$$' + tex + '$$' : '$' + tex + '$'));
  }
  const htmlCopy = fragment.cloneNode(true) as DocumentFragment;
  for (const el of htmlCopy.querySelectorAll('.math-copy')) el.remove();
  // A partial MathML tree can still contain the original, complete TeX annotation.
  for (const annotation of htmlCopy.querySelectorAll('[data-partial] annotation')) annotation.remove();
  const box = document.createElement('div');
  box.append(htmlCopy);
  return { text: (textCopy.textContent || '').replace(/\n{3,}/g, '\n\n'), html: box.innerHTML };
}
