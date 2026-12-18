import { BotEngine } from '../vendor/slime/engine';
import { COLORS } from '../island/usage';
import { type SubagentTask } from './subagents-view';
import type { Station } from './activity';

export function taskColor(task: SubagentTask) {
  const raw = (task.provider || task.model?.split(':')[0] || 'gpt').toLowerCase();
  const alias: Record<string, string> = { codex: 'gpt', openai: 'gpt', anthropic: 'claude', antigravity: 'gemini' };
  const id = alias[raw] || raw;
  return Object.hasOwn(COLORS, id) ? COLORS[id as keyof typeof COLORS] : COLORS.gpt;
}
function palette(base: string) {
  const mix = (a: number, v: number) => '#' + base.slice(1).match(/../g)!.map(s =>
    Math.round(parseInt(s, 16) * (1 - a) + v * a).toString(16).padStart(2,'0')).join('');
  return { base, top: mix(.32,255), bottom: mix(.16,0), outline: mix(.65,0), label: 'Alt ajan' };
}
export function stationFor(task: SubagentTask): Station {
  if (task.status !== 'running') return 'none';
  const act = task.lastAction || '';
  if (/^web |search|browse/i.test(act)) return 'web';
  if (/okunuyor|read_file|read_document|get-content|inceleniyor/i.test(act)) return 'read';
  if (/imagegen|görsel|image_gen/i.test(act)) return 'image';
  if (/yazılıyor|apply_patch|write_file|edit_file/i.test(act)) return 'code';
  if (/^komut|yürütülüyor|terminal|shell/i.test(act)) return 'terminal';
  const role = task.role || '';
  if (/araştır|research/i.test(role)) return 'web';
  if (/kod|code|implement/i.test(role)) return 'code';
  if (/test|debug/i.test(role)) return 'terminal';
  if (/incele|review|verif|oku|read/i.test(role)) return 'read';
  return 'none';
}

export function petState(task: SubagentTask) {
  switch (task.status) {
    case 'completed': return 'finished';
    case 'failed': return 'error';
    case 'cancelled': return 'ratelimit'; // Charles's orange dot animation
    case 'running': return stationFor(task) === 'web' ? 'searching' : 'working';
    default: return 'thinking';
  }
}

// One canvas for each task in the panel. Hidden workspaces do not run an animation loop.
const pets = new Map<string, ReturnType<typeof makePet>>();
const visible = new Set<Element>();
let observer: IntersectionObserver | undefined;
let frame = 0;
function tick(now: number) {
  for (const pet of pets.values()) pet.paint(now);
  frame = visible.size ? requestAnimationFrame(tick) : 0;
}
function makePet() {
  const bot = new BotEngine();
  bot.wholeBodyRoll = true;
  const source = document.createElement('canvas');
  source.width = source.height = 112;
  const ctx = source.getContext('2d')!;
  const button = document.createElement('button');
  button.className = 'sa-pet';
  button.type = 'button';
  // Keep the accessible name, but never turn it into a hover/focus tooltip.
  // The global tooltip delegate also derives tips from icon-only aria-labels.
  button.setAttribute('data-no-tip', '');
  button.append(source);
  let last = 0;
  let state: ReturnType<typeof petState> = 'thinking';
  let dizzy = false;
  let dizzyTimer = 0;
  bot.onDizzy = () => {
    dizzy = true;
    bot.eyeOverride = null;
    bot.eyeOverrideUntil = 0;
    bot.setState('dizzy', true);
    window.clearTimeout(dizzyTimer);
    dizzyTimer = window.setTimeout(() => {
      dizzy = false;
      bot.setState(state);
    }, 3300);
  };
  button.onclick = () => {
    bot.slap();
  };
  button.onpointerenter = () => { if (!dizzy) bot.triggerEmote('love', 1.2); };
  button.ondblclick = () => { if (!dizzy) bot.triggerEmote('wink', .7); };
  observer!.observe(button);
  return {
    button,
    update(task: SubagentTask) {
      button.setAttribute('aria-label', task.title + ' · Slime');
      const base = taskColor(task);
      if (bot.taskPalette?.base !== base) bot.taskPalette = palette(base);
      bot.station = stationFor(task);
      state = petState(task);
      if (!dizzy) bot.setState(state);
    },
    paint(now: number) {
      if (now - last < 1000 / 24 || !visible.has(button)) return;
      const dt = Math.min(.06,(now - last) / 1000);
      last = now;
      bot.update(dt);
      bot.reading += ((bot.station === 'read' && bot.stationAlpha < .05 ? 1 : 0) - bot.reading) * (1 - Math.exp(-8 * dt));
      ctx.setTransform(112/240,0,0,112/240,0,0);
      ctx.clearRect(0,0,240,240);
      ctx.save();
      bot.draw(ctx,240,240);
      ctx.restore();
    },
    destroy() {
      window.clearTimeout(dizzyTimer);
      bot.onDizzy = null;
      observer?.unobserve(button);
      visible.delete(button);
      button.remove();
    },
  };
}
export function syncAgentPets(tasks: SubagentTask[]) {
  const cards = new Map<string,HTMLElement>();
  document.querySelectorAll<HTMLElement>('#workspace .sa-card-panel').forEach(card=>{
    const top = card.querySelector<HTMLElement>('.sa-card-top');
    if (top && card.dataset.taskId) cards.set(card.dataset.taskId,top);
  });
  observer ??= new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting && e.target.isConnected) visible.add(e.target);
      else visible.delete(e.target);
    }
    if (!frame && visible.size) frame = requestAnimationFrame(tick);
  });
  const displayed = tasks.filter(t => cards.has(t.id));
  for (const [id,pet] of pets) {
    if (displayed.some(t => t.id === id)) continue;
    pet.destroy();
    pets.delete(id);
  }
  displayed.forEach(task => {
    const top = cards.get(task.id)!;
    const pet = pets.get(task.id) || makePet();
    pets.set(task.id,pet);
    pet.update(task);
    if (pet.button.parentElement !== top) top.prepend(pet.button);
  });
}
