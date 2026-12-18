// Preserve every source character for selection, copy and sending. Only decorate matched runs.
const styles: Record<string, string> = {
  '*': 'italic', '_': 'italic', '**': 'bold', '__': 'underline',
  '***': 'bold italic', '~~': 'strike',
};
export function decorateDraft(text: string) {
  const fragment = document.createDocumentFragment();
  const stack: { mark: string; node: HTMLSpanElement }[] = [];
  let parent: DocumentFragment | HTMLSpanElement = fragment;
  let pos = 0;
  let fence = '';
  function marker(value: string) {
    const el = document.createElement('span');
    el.className = 'draft-marker';
    el.textContent = value;
    parent.append(el);
  }
  for (const match of text.matchAll(/\\[^\n]|`+|^>+ |[*]{1,3}|_{1,2}|~~|\n/gm)) {
    const i = match.index!;
    const m = match[0];
    if (fence && m !== fence) continue;
    if (m.startsWith('\\')) continue;
    if (i > pos) parent.append(text.slice(pos, i));
    pos = i + m.length;
    if (m === '\n') {
      parent = fragment;
      stack.length = 0;
      parent.append(m);
    } else if (m.startsWith('>')) {
      const quote = document.createElement('span');
      quote.className = 'draft-quote';
      parent.append(quote);
      parent = quote;
      marker(m);
    } else if (m === stack.at(-1)?.mark && (fence || !/\s/.test(text[i - 1]))) {
      const { node } = stack.pop()!;
      node.className = fence ? 'draft-code' : styles[m];
      fence = '';
      node.firstElementChild!.className = 'draft-marker';
      marker(m);
      parent = node.parentNode as typeof parent;
    } else if (text[pos] && (m.startsWith('`') || !/\s/.test(text[pos])) && stack.length < 24 &&
               !(m.startsWith('_') && /[\p{L}\d]/u.test(text[i - 1] || ''))) {
      if (m.startsWith('`')) fence = m;
      const node = document.createElement('span');
      parent.append(node);
      parent = node;
      stack.push({ mark: m, node });
      marker(m);
      node.firstElementChild!.className = '';
    } else parent.append(m);
  }
  if (pos < text.length) parent.append(text.slice(pos));
  return fragment;
}
