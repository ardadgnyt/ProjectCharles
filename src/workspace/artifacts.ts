// Only completed assistant messages reach this parser. Never evaluate code in the app's origin.
export function artifact(text: string, language = '', explicit = false) {
  if (!text || text.length > 1024 * 1024) return;
  const html = text.trim();
  const lang = language.toLowerCase();
  if (!/^(?:html5?|svg|artifact|htm|xml|)$/.test(lang)) return;
  const page = /^(?:<!doctype\s+html\b|<html\b|<svg\b)/i.test(html);
  const fragment = /<(?:button|input|canvas|script|style|svg|select|textarea|details|form)\b/i.test(html);
  if (!page && (!lang || (!fragment && !explicit && lang !== 'artifact'))) return;
  const title = /<title\b[^>]*>([^<]{1,100})<\/title>/i.exec(html)?.[1]?.trim();
  return { text: html, language: lang === 'svg' ? lang : 'html', title };
}

export function answerArtifacts(answer: string) {
  const result: NonNullable<ReturnType<typeof artifact>>[] = [];
  if (!answer || answer.length > 2 * 1024 * 1024) return result;
  const blocks = /^ {0,3}(\x60{3,}|~{3,})[ \t]*([\w+-]*)[^\n]*\n([\s\S]*?)^ {0,3}\1[ \t]*\r?$/gm;
  for (const match of answer.matchAll(blocks)) {
    const value = artifact(match[3], match[2]);
    if (value) result.push(value);
    if (result.length === 4) break;
  }
  if (!result.length) {
    const raw = artifact(answer);
    if (raw) result.push(raw);
    else {
      const wrapper = /<(?:antartifact|artifact)\b[^>]*>([\s\S]*?)<\/(?:antartifact|artifact)>/i.exec(answer);
      const value = wrapper && artifact(wrapper[1], 'html');
      if (value) result.push(value);
    }
  }
  return result;
}

export async function previewInto(body: HTMLElement, api: any, html: string) {
  const frame = document.createElement('iframe');
  frame.title = 'Etkileşimli önizleme';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.className = 'ws-artifact-frame';
  const status = document.createElement('p');
  status.className = 'ws-panel-note';
  status.textContent = 'Yükleniyor…';
  body.append(status);
  try {
    const url = await api.artifactPreview(html);
    if (!status.isConnected) return;
    if (!/^charles-preview:\/\/local\/[a-f0-9-]{36}$/.test(url)) throw Error('Önizleme açılamadı.');
    frame.src = url;
    status.replaceWith(frame);
  } catch (error) {
    status.textContent = (error as Error).message || 'Önizleme açılamadı.';
  }
}
