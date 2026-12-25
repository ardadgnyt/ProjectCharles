import { el, iconButton } from '../workspace/icons';
import { renderMarkdown, renderUserMarkdown } from './markdown';
import { isActiveStatus, formatProviderModel, statusLabel, taskStepItems, NATIVE_LABEL, type SubagentTask } from './subagents-view';
import { stepGallery } from './step-gallery';
import { taskSteps, type TaskState } from './steps';
import { liveText } from './follow';
import { taskColor } from './agent-pets';

/** v1.3.0: the list's state of a task (chat/steps.ts taskSteps) */
const taskState = (status: string): TaskState =>
  isActiveStatus(status) ? 'active' : status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'cancelled';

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
  // v1.3.0: a provider's own built-in subagent says so beside the provider's name
  const nativeChip = el('span','sa-native-chip',NATIVE_LABEL);
  nativeChip.hidden = true;
  // v1.3.0: the task's steps are drawn like the main agent's (chat/steps.ts), rows updated in place
  const steps = el('div','sa-steps');
  const stepRing = el('span','step-icon');
  stepRing.setAttribute('aria-hidden','true');
  const stepWord = el('span','sa-step-status-text');
  // nothing reported yet: one quiet line says where the task stands (queued, starting)
  const stepStatus = el('div','sa-step-status',stepRing,stepWord);
  stepStatus.setAttribute('role','status');
  const list = taskSteps({
    host: steps,
    images: (files, label) => stepGallery(api,files,label),
    liveText,
    note: (node, text) => {
      node.translate = false;
      node.innerHTML = renderMarkdown(text);
    },
  });
  let fresh = false;
  let gallery: HTMLElement | undefined;
  const reply = el('div','sa-reply markdown');
  const error = el('div','sa-detail-error');
  const busy = el('div','sa-typing',el('i'),el('i'),el('i'));
  busy.setAttribute('aria-label','Çalışıyor');
  const draft = new Map<string,string>();
  let requestText = '', replyText = '', activeId = '';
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
  const transcript = el('div','sa-transcript',prompt,el('div','sa-credit',copy(()=>requestText),model,nativeChip),stepStatus,steps,busy,reply,copyReply,error);
  // v1.3.0: what the task and the AI wrote is not interface text; the steps' titles and states are, as in the main chat
  for (const own of [prompt,model,reply,error,title]) own.translate = false;
  body.append(transcript);
  transcript.onclick = e => {
    const link = (e.target as Element).closest('a');
    if (!link) return;
    e.preventDefault();
    void api.openLink(link.getAttribute('href')).catch(()=>{});
  };
  function close() {
    if (!selected) return;
    selected = activeId = requestText = replyText = '';
    stop = undefined;
    pane.classList.remove('sa-reading');
    prompt.replaceChildren();
    reply.replaceChildren();
    list.reset();
    gallery?.remove();
    gallery = undefined;
    body.scrollTop = returnTop;
  }
  function open(id: string, cancelTask: () => void) {
    if (!selected) returnTop = body.scrollTop;
    if (selected !== id) {
      // another task: its own list, drawn from the start
      list.reset();
      gallery?.remove();
      gallery = undefined;
      requestText = replyText = '';
      fresh = true;
    }
    selected = id;
    stop = cancelTask;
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
    cancel.hidden = !active || task.native === true;
    cancel.disabled = cancelling.has(selected);
    const raw = task.prompt || task.title;
    if (raw !== requestText) {
      requestText = raw;
      prompt.innerHTML = renderUserMarkdown(raw);
    }
    transcript.style.setProperty('--agent-tint',taskColor(task));
    model.textContent = formatProviderModel(task.provider,task.model,task.effort) || task.role || 'Alt ajan';
    nativeChip.hidden = task.native !== true;
    // v1.3.0: the same rows as the main agent's steps; only what changed is drawn again
    const items = taskStepItems(task);
    const drawn = list.sync(items,taskState(task.status),fresh);
    fresh = false;
    const word = task.lastAction && !/çalışıyor…$/.test(task.lastAction) && task.status === 'running' ? task.lastAction : statusLabel(task.status);
    if (stepWord.textContent !== word) {
      stepWord.translate = word === statusLabel(task.status);
      stepWord.textContent = word;
    }
    stepStatus.dataset.status = task.status;
    stepStatus.hidden = drawn || !active;
    // pictures a step row already shows are not shown twice; the rest stay under the list
    const shown = new Set(items.flatMap(i => Array.isArray(i?.stepImages) ? i.stepImages : []));
    const files = (task.stepImages || []).filter(f => !shown.has(f));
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
