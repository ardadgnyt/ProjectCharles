import { el, iconButton } from '../workspace/icons';
import { renderMarkdown, renderUserMarkdown } from './markdown';
import { isActiveStatus, formatProviderModel, statusLabel, type SubagentTask } from './subagents-view';
import { stepGallery } from './step-gallery';
import { taskColor } from './agent-pets';

// Read-only task transcript in the workspace. The main chat keeps its own scroll and focus.
export function agentDetail(api: any) {
  const pane = document.querySelector<HTMLElement>('.ws-subagents-pane')!;
  const body = pane.querySelector<HTMLElement>('.ws-subagents-body')!;
  const bar = pane.querySelector<HTMLElement>('.ws-subagents-bar')!;
  const back = iconButton('chevronLeft','Alt ajanlara dön',close);
  const title = el('strong','sa-detail-title');
  let selected = '', stop: (() => void) | undefined, returnTop = 0;
  const cancel = iconButton('stop','Görevi durdur',()=>stop?.());
  const header = el('div','sa-detail-head',back,title,cancel);
  bar.prepend(header);

  const prompt = el('div','sa-request markdown');
  const model = el('span','sa-detail-model');
  const steps = el('details','sa-activity');
  const summary = el('summary');
  const events = el('div','sa-events');
  steps.append(summary,events);
  let gallery: HTMLElement | undefined;
  const reply = el('div','sa-reply markdown');
  const error = el('div','sa-detail-error');
  const busy = el('div','sa-typing',el('i'),el('i'),el('i'));
  busy.setAttribute('aria-label','Çalışıyor');
  const draft = new Map<string,string>();
  let requestText = '', replyText = '', lastSteps = '', activeId = '';
  function copy(read: () => string) {
    const b = iconButton('copy','Kopyala',async () => {
      try {
        await api.copy(read());
        b.dataset.tip = 'Kopyalandı';
      } catch { b.dataset.tip = 'Kopyalanamadı'; }
      setTimeout(()=> { b.dataset.tip = 'Kopyala'; },1500);
    });
    return b;
  }
  const copyReply = copy(()=>replyText);
  const transcript = el('div','sa-transcript',prompt,el('div','sa-credit',copy(()=>requestText),model),steps,busy,reply,copyReply,error);
  transcript.translate = false;
  title.translate = false;
  body.append(transcript);
  transcript.onclick = e => {
    const link = (e.target as Element).closest('a');
    if (!link) return;
    e.preventDefault();
    void api.openLink(link.getAttribute('href')).catch(()=>{});
  };
  function close() {
    if (!selected) return;
    selected = activeId = requestText = replyText = lastSteps = '';
    stop = undefined;
    pane.classList.remove('sa-reading');
    prompt.replaceChildren();
    reply.replaceChildren();
    events.replaceChildren();
    gallery?.remove();
    gallery = undefined;
    body.scrollTop = returnTop;
  }
  function open(id: string, cancelTask: () => void) {
    returnTop = body.scrollTop;
    selected = id;
    stop = cancelTask;
    steps.open = false;
    pane.classList.add('sa-reading');
    body.scrollTop = 0;
    back.focus({preventScroll:true});
  }
  const following = () => body.scrollHeight - body.clientHeight - body.scrollTop < 36;
  function answer(text: string, live: boolean) {
    if (text === replyText && reply.dataset.live === String(live)) return;
    reply.dataset.live = String(live);
    replyText = text;
    if (live) reply.textContent = text;
    else reply.innerHTML = renderMarkdown(text);
    copyReply.hidden = !text || live;
    reply.hidden = !text;
  }
  api.onSubagentPreview?.((v: any) => {
    if (typeof v?.text !== 'string' || typeof v.id !== 'string') return;
    draft.set(v.id,v.text.slice(0,40000));
    if (v.id !== selected || selected !== activeId) return;
    const follow = following();
    answer(v.text,true);
    if (follow) body.scrollTop = body.scrollHeight;
  });
  pane.addEventListener('keydown', e => {
    if (selected && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  function sync(tasks: SubagentTask[], cancelling: Set<string>) {
    for (const id of draft.keys()) if (!tasks.some(t=>t.id===id && t.status==='running')) draft.delete(id);
    if (!selected) return;
    const task = tasks.find(t=>t.id===selected);
    if (!task) return close();
    const follow = activeId === selected && following();
    const active = isActiveStatus(task.status);
    activeId = active ? selected : '';
    title.textContent = task.title;
    cancel.hidden = !active;
    cancel.disabled = cancelling.has(selected);
    const raw = task.prompt || task.title;
    if (raw !== requestText) {
      requestText = raw;
      prompt.innerHTML = renderUserMarkdown(raw);
    }
    transcript.style.setProperty('--agent-tint',taskColor(task));
    model.textContent = formatProviderModel(task.provider,task.model,task.effort) || task.role || 'Alt ajan';
    const lines = task.logs.filter(l => l.kind === 'step' && !/çalışıyor…$|^Yanıt yazılıyor/.test(l.text)).map(l=>l.text);
    const key = JSON.stringify(lines);
    if (key !== lastSteps) {
      events.replaceChildren(...lines.map(line=>el('div','',line)));
      lastSteps = key;
    }
    const label = active ? task.lastAction || statusLabel(task.status) : statusLabel(task.status);
    summary.textContent = label + (lines.length ? ' · ' + lines.length + ' işlem' : '');
    summary.dataset.tip = label;
    steps.classList.toggle('has-events',!!lines.length);
    summary.onclick = lines.length ? null : e=>e.preventDefault();
    const files = task.stepImages || [];
    const keyImages = JSON.stringify(files);
    if (gallery?.dataset.files !== keyImages && (gallery || files.length)) {
      gallery?.remove();
      gallery = stepGallery(api,files);
      gallery.dataset.files = keyImages;
      steps.after(gallery);
    }
    busy.hidden = !active;
    error.hidden = !task.error;
    error.textContent = task.error || '';
    answer(task.result || (active ? draft.get(selected) : '') || '', active);
    if (follow) body.scrollTop = body.scrollHeight;
  }
  return {open,close,sync};
}
