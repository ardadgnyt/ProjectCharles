import MarkdownIt from 'markdown-it';
import { mathPlugin, mathReady } from './math';
import { splitQuestions, type AiQuestion } from './ai-questions';
import { highlightInto, LANGUAGE_NAMES } from './highlight';
import { t } from '../settings/i18n';
import { stickToBottom } from './follow';
import { prepareAnswer, placeCitations } from './answer-text';
import { morphChildren } from './morph';

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });
markdown.use(mathPlugin);
export const renderMarkdown = (text: string) =>
  markdown.render(prepareAnswer(text).text.replace(/\u2063CITE\d+\u2063/g, ''));
markdown.validateLink = (href: string) => {
  try {
    const u = new URL(href);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
  } catch {
    return false;
  }
};
// Display alt text without fetching remote content from a model response.
markdown.renderer.rules.image = (tokens: any[], index: number) =>
  markdown.utils.escapeHtml(tokens[index].content || '[Görsel]');
// Discord reserves double underscores for underline in messages written by the user.
const userMarkdown = new MarkdownIt({ html: false, linkify: true, breaks: true }).use(mathPlugin);
userMarkdown.validateLink = markdown.validateLink;
userMarkdown.renderer.rules.image = markdown.renderer.rules.image;
for (const type of ['strong_open', 'strong_close']) {
  userMarkdown.renderer.rules[type] = (tokens, i, options, env, renderer) => {
    if (tokens[i].markup === '__') return type === 'strong_open' ? '<u>' : '</u>';
    return renderer.renderToken(tokens, i, options);
  };
}
// Discord ends a single-line quote at the newline. Keep fenced examples literal.
export function renderUserMarkdown(text: string) {
  let fence = '';
  let quote = false;
  let rest = false;
  const lines = text.split('\n').map(line => {
    if (rest) return '> ' + line;
    if (fence) {
      const end = line.trim();
      if (end.startsWith(fence) && [...end].every(c => c === fence[0])) fence = '';
      return line;
    }
    const wasQuote = quote;
    quote = /^> /.test(line);
    if (/^>>> /.test(line)) {
      rest = true;
      return line.slice(2);
    }
    fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] || '';
    return wasQuote && !quote && line ? '\n' + line : line;
  });
  return userMarkdown.render(lines.join('\n'));
}

export const copyIcon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/></svg>';
const codeIcon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5"/></svg>';
const panelIcon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M14 5v14"/></svg>';
const speakIcon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m11 5-6 4H2v6h3l6 4zM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/></svg>';
const sources = new WeakMap<HTMLElement, string>();
// v0.6.5: questions from the AI are shown as a card (src/chat/ai-questions.ts)
const cards = new WeakMap<HTMLElement, HTMLElement>();
let questionHandler: ((element: HTMLElement, questions: AiQuestion[]) => HTMLElement) | null = null;
export function setQuestionHandler(
  fn: (element: HTMLElement, questions: AiQuestion[]) => HTMLElement,
) {
  questionHandler = fn;
}
const pending = new WeakSet<HTMLElement>();
const renderedAt = new WeakMap<HTMLElement, number>();
// answers still being written: their code boxes follow the text (a finished one opens at its top)
const growing = new WeakSet<HTMLElement>();
// v1.1.8: while the workspace panel is being dragged, ease streaming redraw cadence so dragging stays silky smooth
let panelDragging = false;
export function setPanelDragging(active: boolean) {
  panelDragging = Boolean(active);
}
export function updateMarkdown(element: HTMLElement, text: string, replace = false) {
  sources.set(element, (replace ? text : (sources.get(element) || '') + text).slice(-300000));
  if (replace) growing.delete(element);
  else growing.add(element);
  if (pending.has(element)) return;
  pending.add(element);
  // v0.9.10 / v1.1.8: throttle full Markdown + highlight + reflow redraws while streaming so
  // both short and long answers leave the UI/compositor responsive during window dragging.
  const length = (sources.get(element) || '').length;
  const normalGap = length > 4000
      ? Math.min(400, 60 + length / 100)
      : !replace && length > 500
        ? 36
        : 0;
  const gap = panelDragging ? Math.max(110, normalGap) : normalGap;
  const wait = Math.max(0, (renderedAt.get(element) || 0) + gap - performance.now());
  const frame = (cb: FrameRequestCallback) =>
    wait > 0 ? window.setTimeout(() => requestAnimationFrame(cb), wait) : requestAnimationFrame(cb);
  frame(() => {
    renderedAt.set(element, performance.now());
    pending.delete(element);
    if (!element.isConnected) return;
    element.classList.add('markdown');
    const { visible, questions } = splitQuestions(sources.get(element) || '');
    // v0.9.10: file citations become chips; formulas with "|" no longer break tables
    const prepared = prepareAnswer(visible);
    // v0.9.16: built apart and then merged into the message (src/chat/morph.ts)
    const draft = document.createElement('div');
    draft.innerHTML = markdown.render(prepared.text);
    // v1.0.0 (perf2): the first formula waits for KaTeX (a local file) instead of showing its source
    if (draft.querySelector('.math-wait')) {
      pending.add(element);
      void mathReady().then(() => {
        pending.delete(element);
        const grow = growing.has(element);
        updateMarkdown(element, sources.get(element) || '', true);
        if (grow) growing.add(element);
      });
      return;
    }
    placeCitations(draft, prepared.citations);
    const actions = document.createElement('div');
    actions.className = 'answer-tools';
    for (const [label, type] of [
      ['Kopyala', 'copy'],
      ['Sohbeti dallandır','branch'],
      ['Yan soru','side'],
      ['Seslendir', 'speak'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      // v1.0.0: the tooltip is data-tip (ui/tooltip.ts), never a `title`: the draft is merged into
      // the message on every streamed frame (morph.ts), which put a removed title back each time
      // until no-native-tooltips.ts gave up and left the native one in place
      b.dataset.tip = t(label);
      b.setAttribute('aria-label', t(label));
      b.innerHTML = type === 'copy' ? copyIcon : type==='speak'? speakIcon :
        '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+
        (type==='branch'?'<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M6 8v8m0-1c0-5 12 0 12-6"/>':'<path d="M4 4h16v13H10l-6 4zM10 9a2 2 0 1 1 3 1.7L12 12m0 2h.01"/>')+'</svg>';
      b.dataset.answerAction = type;
      actions.append(b);
    }
    draft.append(actions);
    // v0.7.2: code and text to copy sit in a box with a header (language, open in the side
    // panel, copy) like ChatGPT, Claude and Gemini
    for (const pre of draft.querySelectorAll('pre')) {
      const code = pre.querySelector('code');
      const lang = (/language-([\w+#-]+)/.exec(code?.className || '')?.[1] || '').toLowerCase();
      const box = document.createElement('div');
      box.className = 'code-block';
      box.dataset.language = lang;
      const head = document.createElement('div');
      head.className = 'code-head';
      const label = document.createElement('span');
      label.className = 'code-lang';
      label.innerHTML = codeIcon;
      label.append(document.createTextNode(t(LANGUAGE_NAMES[lang] || (lang ? lang.toUpperCase() : 'Metin'))));
      const tools = document.createElement('span');
      tools.className = 'code-tools';
      const panel = document.createElement('button');
      panel.type = 'button';
      panel.className = 'code-panel';
      panel.dataset.tip = t('Yan panelde aç');
      panel.setAttribute('aria-label', t('Yan panelde aç'));
      panel.innerHTML = panelIcon;
      panel.dataset.answerAction = 'code-panel';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'code-copy';
      b.dataset.tip = t('Kopyala');
      b.setAttribute('aria-label', t('Kopyala'));
      b.innerHTML = copyIcon;
      b.dataset.answerAction = 'code';
      tools.append(panel, b);
      head.append(label, tools);
      pre.before(box);
      box.append(head, pre);
      if (code && lang) highlightInto(code, code.textContent || '', lang);
    }
    morphChildren(element, draft);
    if (growing.has(element)) for (const pre of element.querySelectorAll<HTMLElement>('.code-block pre')) stickToBottom(pre);
    if (questions.length && questionHandler && !growing.has(element)) {
      let card = cards.get(element);
      if (!card || card.dataset.count !== String(questions.length)) {
        card = questionHandler(element, questions);
        card.dataset.count = String(questions.length);
        cards.set(element, card);
      }
      element.append(card);
    }
    stickToBottom(element.parentElement);
  });
}

// v1.0.0 (perf2): a code box's header is written with t() inside a message, which the page's
// translator leaves alone: it is written again in the new language
if (typeof document !== 'undefined') document.addEventListener('charles-language', () => {
  for (const box of document.querySelectorAll<HTMLElement>('.code-block')) {
    const lang = box.dataset.language || '';
    const label = box.querySelector('.code-lang');
    const text = [...(label?.childNodes || [])].find((n) => n.nodeType === Node.TEXT_NODE);
    if (text) text.textContent = t(LANGUAGE_NAMES[lang] || (lang ? lang.toUpperCase() : 'Metin'));
    for (const [selector, word] of [['.code-panel', 'Yan panelde aç'], ['.code-copy', 'Kopyala']]) {
      const b = box.querySelector(selector);
      if (!b) continue;
      b.setAttribute('aria-label', t(word));
      b.setAttribute('data-tip', t(word));
    }
  }
  // the answer's own Kopyala / Seslendir row
  for (const b of document.querySelectorAll<HTMLElement>('.answer-tools button[data-answer-action], .copy-user')) {
    const word = b.dataset.answerAction === 'copy' ? 'Kopyala' : b.dataset.answerAction === 'speak' ? 'Seslendir' : b.dataset.answerAction==='branch'?'Sohbeti dallandır':b.dataset.answerAction==='side'?'Yan soru':'';
    if (!word) continue;
    b.setAttribute('aria-label', t(word));
    b.setAttribute('data-tip', t(word));
  }
});

export function messageSource(element: HTMLElement) {
  const source = sources.get(element);
  return source ? splitQuestions(source).visible : element.textContent || '';
}
