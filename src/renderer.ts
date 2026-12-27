import { settingsCards } from './settings/settings-cards';
import { chatLinks } from './chat/links';
import { aiExtPicker } from './chat/ai-ext-picker';
import { aiExtensionsUI } from './settings/ai-extensions';
import { mcpServersUI } from './settings/mcp-servers';
import { mcpApprovalsUI } from './chat/mcp-approvals';
import { languageUI, t } from './settings/i18n';
import { wakeTraining } from './voice/wake-training';
import { pluginsUI } from './settings/plugins';
import { shortcutsUI } from './settings/shortcuts';
import { animationLoop } from './island/animation-loop';
import { slimeFrameRate } from './island/frame-rate';
import { desktopPet, petMirror, petIsOut, PET_RECT } from './island/desktop-pet';
import { wardrobeUI } from './island/wardrobe';
import { voiceAssistantUI } from './voice/voice-assistant';
import { providersUI } from './settings/providers';
import { wakeUI } from './voice/wake';
import { usageUI, LOW_QUOTA, lowQuotaText, type LowQuota, type LowWindow } from './island/usage';
import { percent } from './settings/time-units';
import { proposalsUI } from './chat/proposals';
import { closeQuotaCards, quotaCard, quotaActions, quotaLive } from './chat/quota-card';
import { publishUsage, onUsage, windowNow } from './island/usage-feed';
import { stoppedText } from './chat/stop-text';
import { paintSoundButton } from './ui/sound-button';
import { micPrivacyUI } from './ui/mic-button';
import { Jelly } from './island/jelly';
import { onboardingUI } from './island/onboarding';
import { showGenerating, showImage, showFailed, lightbox, closeLightbox, setPreviewActions, setImageText } from './chat/image-card';
import { sentFile } from './chat/attachment-card';
import { panelMotion } from './island/panel-motion';
import { settingsPages } from './settings/settings-pages';
import { workspaceUI } from './settings/workspace';
import { noNativeTooltips } from './ui/no-native-tooltips';
import { tooltips } from './ui/tooltip';
import { enhanceSettingsSelects } from './ui/custom-select';
import { profileTransferUI } from './settings/profile-transfer';
import { statusScroll } from './chat/status-scroll';
import { stepGallery } from './chat/step-gallery';
import { stepLists } from './chat/steps';
import { stickToBottom, liveText, restore as restoreFeed, readerAtTop, keepPlace } from './chat/follow';
import { companionUI } from './island/companion';
import { ActivityState } from './chat/activity';
import { modelPicker, markOption } from './chat/model-picker';
import { providerOf as modelProviderOf } from './chat/capabilities';
import { subagentsSettingsUI } from './settings/subagents-tab';
import { effortPicker, setModelEfforts, modelEfforts } from './chat/effort-picker';
import { personalUI } from './settings/personal';
import { voiceUI } from './voice/voice';
import { dictationUI } from './voice/dictation';
import { BotEngine } from './vendor/slime/engine';
import { Sound } from './vendor/core/sound';
import type { BotStateName } from './vendor/core/layout';
import { extraUI } from './settings/extras';
import { copyIcon, updateMarkdown, setPanelDragging, messageSource, setQuestionHandler, renderUserMarkdown } from './chat/markdown';
import { formulaClip, copySelection } from './chat/math-copy';
import { promptMath } from './chat/prompt-math';
import { videoCard } from './chat/video-card';
import { questionCard } from './chat/ai-questions';
import { steerUI } from './chat/steer';
import { settingsPolish } from './settings/polish-070';
import { workspaceUI as appWindowUI } from './workspace/workspace';
import { gcalCard } from './settings/gcal-card';
import { whatsappCard } from './settings/whatsapp-card';
import { modulesPage } from './settings/modules-page';
import { updatePage } from './settings/update-page';
import { accountTab } from './settings/account-tab';
import { checkpointsCard } from './settings/checkpoints-card';
import { componentsCard } from './settings/components-card';
import { stepRestoreUI } from './chat/step-restore';
import { islandShelf } from './island/shelf';
import { textReaction, answerReaction } from './chat/reactions';
import { contextMenu, quoteFor } from './ui/context-menu';
import { contentContext } from './chat/content-context';
import { messageEditor } from './chat/message-editor';
import { releaseNotes } from './chat/release-notes';
import { profileSyncPrompt } from './chat/profile-sync-prompt';
import { showConnected } from './settings/connected-state';
import { agentDetail } from './chat/agent-detail';
import { syncAgentPets } from './chat/agent-pets';
import { createSubagentsView } from './chat/subagents-view';

declare global {
  interface Window {
    charles: any;
  }
}
const api = window.charles;
api.onPowerPaused((v: boolean) => document.body.classList.toggle('power-paused', !!v));
// v1.0.0 (perffix): a full-screen program in front covers Charles; his frames wait until it is left
api.onFullscreenOther?.((v: boolean) => document.body.classList.toggle('fullscreen-other', !!v));
noNativeTooltips();
tooltips();
profileTransferUI(api);
statusScroll();
settingsPages(api);
panelMotion(api);
desktopPet(api);
const pin = document.createElement('button');
pin.id = 'panel-pin';
pin.setAttribute('aria-label', 'Paneli açık tut');
pin.setAttribute('aria-pressed', 'false');
pin.innerHTML =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 4 4v2H6v-2l4-4-1-6ZM12 15v6"/></svg>';
document.getElementById('sessions-toggle')!.after(pin);
pin.onclick = async () => {
  const active = await api.panelPin(pin.getAttribute('aria-pressed') !== 'true');
  pin.setAttribute('aria-pressed', String(active));
};
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const feed = $('feed');
// v1.3.0: "Geri Al" on the steps that changed files in a folder without Git
const stepRestore = stepRestoreUI(api, notice);
stepRestore.observe(feed);
restoreFeed(feed); // v0.9.10: starts remembering its place (chat/follow.ts)
const prompt = $<HTMLTextAreaElement>('prompt');
const model = $<HTMLSelectElement>('model');
modelPicker(model);
effortPicker(model);
const mode = $<HTMLSelectElement>('mode');
const bot = new BotEngine();
// v0.6.2: jelly physics of the desktop Slime (squash, stick, hop, wobble).
const jelly = new Jelly();
wardrobeUI(api, bot);
const canvas = $<HTMLCanvasElement>('slime');
const ctx = canvas.getContext('2d')!;
let dispatching = false;
let defaultModel = '';
let startupModel: string | null = null;
let ready = false,
  signedIn = false,
  busy = false,
  cwd: string | null = null,
  expanded = true,
  demo = false;
const requests = new Map<string | number, HTMLElement>();
let messages = new Map<string, HTMLElement>();
// v0.9.27: the steps of each answer (chat/steps.ts): one compact list per turn
const steps = stepLists({
  images: (files, label) => stepGallery(api, files, label),
  replaying: () => replaying,
  busy: () => busy,
  append: (node) => {
    $('welcome')?.remove();
    feed.append(node);
  },
  liveText: (box, value) => liveText(box, value),
  changed: (pre) => {
    if (replaying) return;
    if (pre) stickToBottom(pre);
    stickToBottom(feed);
  },
});
const activityState = new ActivityState();
let readingDocument = false,
  documentContext = false;
let userOrdinal = 0;
let focusUntil = 0;
let musicPlaying = false;
let last = performance.now();
let cursorMoved = last;
document.addEventListener('keydown', () => (cursorMoved = performance.now()), true);
function animate(now: number) {
  if (quotaBlocked) {
    bot.setState('ratelimit');
    bot.interruptGreet();
    bot.eyeOverride = null;
    bot.eyeOverrideUntil = 0;
  }
  const calm = Date.now() < focusUntil && !busy;
  // v0.9.6: never dancing and sleeping at once
  bot.setDancing(!quotaBlocked && musicPlaying && !busy && !calm && !sleeping && bot.reading < 0.01);
  // v0.9.24: wide enough for the slowest pace (12 frames a second), or he would breathe in slow motion
  const frameDt = Math.min((now - last) / 1000, 0.1);
  bot.update(frameDt * (calm ? 0.55 : 1));
  jelly.step(frameDt);
  last = now;
  bot.reading +=
    ((busy &&
    (activityState.station === 'read' || (readingDocument && activityState.station === 'none')) &&
    !requests.size &&
    // v0.9.8: the sheet comes out once the previous prop (laptop, easel…) has been put away
    bot.stationAlpha < 0.05
      ? 1
      : 0) -
      bot.reading) *
    0.1;
  bot.station = busy && !requests.size ? activityState.station : 'none';
  bot.eureka = busy && performance.now() < activityState.eurekaUntil;
  ctx.clearRect(0, 0, 240, 240);
  ctx.save();
  jelly.apply(ctx);
  const tallOutfit = ['partyHat', 'witchHat', 'santaHat', 'bunnyEars', 'fedora'].includes(
    bot.outfit,
  );
  if (tallOutfit) {
    ctx.translate(28.8, 62);
    ctx.scale(0.76, 0.76);
  } else ctx.translate(0, 8);
  bot.applyDance(ctx, 240, 240);
  // v0.9.22: the shadow belongs to his place on the panel; out on the desktop nothing is under him
  bot.contactShadow = !petIsOut() && !document.body.classList.contains('desktop-pet');
  bot.draw(ctx, 240, 240);
  ctx.restore();
  petMirror(canvas);
}
// v1.0.0 (perffix P3): in the app window the canvas sits in the sidebar; with the sidebar hidden (or
// any ancestor display:none) it was still drawn about 13 times a second. Its size, reported by a
// ResizeObserver (0 x 0 while not rendered), says whether it can be seen: no layout read per frame,
// and the loop starts again the moment it is shown, whatever class or element did it.
let canvasShown = true;
const slimeLoop = animationLoop(
  animate,
  () =>
    !document.body.classList.contains('fullscreen-other') &&
    (petIsOut() ||
      (canvasShown && document.visibilityState === 'visible' && !document.body.classList.contains('hidden-island'))),
  () =>
    slimeFrameRate({
      dragging: document.body.classList.contains('pet-dragging'),
      hovering,
      jelly: jelly.active,
      costumeMoving: bot.outfit !== 'none' && bot.motionBesidesLook,
      aiBusy: busy,
      asleep: sleeping && bot.state === 'sleeping',
      sinceInput: performance.now() - cursorMoved,
      compact: document.body.classList.contains('compact'),
      focused: document.hasFocus(),
    }),
);
slimeLoop.start();
new ResizeObserver((entries) => {
  const box = entries[entries.length - 1].contentRect;
  const shown = box.width > 0 && box.height > 0;
  if (shown === canvasShown) return;
  canvasShown = shown;
  slimeLoop.start();
}).observe(canvas);
bot.greet();
let hoverTimer: number | undefined;
let hovering = false,
  hoverOrigin = { x: 0, y: 0 },
  lastLove = -Infinity;
let lastInteraction = Date.now(),
  idlePhase = 0,
  sleeping = false;
let idleLabelTimer: number | undefined;
let replaying = false;
let dizzy = false;
let reactionTimer: number | undefined;
let quotaBlocked = false;
// v0.9.16: the model that is answering: a limit error belongs to its AI, not to the one selected now
let turnModel = '';
/** v1.1.0: the submit came from Ctrl+Enter (an extra instruction goes at once, not into the queue) */
let steerNow = false;
let turnMode = ''; // v1.0.0: the stopped-turn text depends on whether the turn could change files
let quota: ReturnType<typeof usageUI> = { limitError: () => false, answered: () => {} };
let desiredState: BotStateName = 'idle';
let desiredLabel = 'Senin küçük kod arkadaşın.';
let cursorPosition: { x: number; y: number } | null = null;
function cancelHover() {
  window.clearTimeout(hoverTimer);
  hoverTimer = undefined;
  bot.tgEs = 1;
}
function scheduleLove() {
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(() => {
    hoverTimer = undefined;
    if (quotaBlocked || !hovering || dizzy || performance.now() - lastLove < 6000) return;
    lastLove = performance.now();
    bot.triggerEmote('love');
    Sound.play('love');
  }, 1900);
}
let lastPoke = { x: 0, y: 0, t: 0, over: false, at: 0 };
// v0.9.10: the pointer arrives up to 60 times a second from the main process and again from
// the page's own pointer events; each one measured the canvas (a forced layout). In the app
// window, with a long chat being written, that made Slime and the panel stutter. Positions are
// now handled once per frame and the canvas box is measured at most four times a second.
let canvasRect: DOMRect | null = null,
  canvasRectAt = 0;
function canvasBox() {
  const t = performance.now();
  if (!canvasRect || t - canvasRectAt > 250) {
    canvasRect = canvas.getBoundingClientRect();
    canvasRectAt = t;
  }
  return canvasRect;
}
window.addEventListener('resize', () => (canvasRect = null));
new MutationObserver(() => (canvasRect = null)).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-view'] });
let queuedCursor: { x: number; y: number } | null = null,
  cursorFrame = 0;
function queueCursor(point: { x: number; y: number }) {
  cursorMoved = performance.now();
  queuedCursor = point;
  if (cursorFrame) return;
  cursorFrame = requestAnimationFrame(() => {
    cursorFrame = 0;
    const p = queuedCursor;
    queuedCursor = null;
    if (p) onCursor(p);
  });
}
function onCursor(point: { x: number; y: number }) {
  pokeCheck(point);
  cursorPosition = point;
  const rect = petIsOut() ? PET_RECT : canvasBox();
  const dx = point.x - rect.x - rect.width / 2;
  const dy = point.y - rect.y - rect.height / 2;
  // Distance curves and vertical sign for following the cursor.
  bot.lookX = Math.tanh(dx / 260);
  bot.lookY = -Math.tanh(dy / 200);
  const over = Math.hypot(dx, dy) <= rect.width * 0.3;
  if (over) touchCharacter();
  if (over && !hovering && !dizzy) {
    hoverOrigin = point;
    if (performance.now() - lastLove >= 6000) {
      bot.blink();
      bot.tgEs = 1.08;
      Sound.play('hover');
      scheduleLove();
    }
  }
  if (!over && hovering) cancelHover();
  hovering = over;
  if (over && Math.hypot(point.x - hoverOrigin.x, point.y - hoverOrigin.y) > 40) {
    hoverOrigin = point;
    scheduleLove();
  }
}
api.onCursor(queueCursor);
// Desktop Slime: a fast cursor running into the body pokes it — it wobbles.
function pokeCheck(point: { x: number; y: number }) {
  if (
    !(document.body.classList.contains('desktop-pet') || petIsOut()) ||
    document.body.classList.contains('pet-dragging')
  )
    return;
  const rect = petIsOut() ? PET_RECT : canvasBox();
  const over =
    Math.hypot(point.x - rect.x - rect.width / 2, point.y - rect.y - rect.height / 2 - 6) <=
    rect.width * 0.3;
  const t = performance.now();
  const dt = Math.max(1, t - lastPoke.t);
  const speed = (Math.hypot(point.x - lastPoke.x, point.y - lastPoke.y) / dt) * 1000;
  if (over && !lastPoke.over && speed > 250 && t - lastPoke.at > 400) {
    jelly.poke(point.x - lastPoke.x, speed);
    bot.blink();
    lastPoke.at = t;
  }
  lastPoke = { ...lastPoke, x: point.x, y: point.y, t, over };
}
// Window physics events (app/core/pet-physics.cjs).
api.onPetPhysics((e: any) => {
  if (!e || typeof e.type !== 'string') return;
  if (e.type === 'drop') {
    jelly.drop();
    Sound.play('pop');
  } else if (e.type === 'fly') jelly.fly(Number(e.vx) || 0, Number(e.vy) || 0);
  else if (e.type === 'bounce') {
    jelly.hit(e.side, Number(e.strength) || 0);
    if ((Number(e.strength) || 0) > 0.25) Sound.play('slap');
  }
});
document.addEventListener('pointermove', (event) => {
  // while he is out his window's own positions count (they come from the main process)
  if (!petIsOut()) queueCursor({ x: event.clientX, y: event.clientY });
});
document.addEventListener('charles-pet-tap', () => {
  touchCharacter();
  if (quotaBlocked) return;
  cancelHover();
  bot.slap();
  jelly.tap();
});
bot.onDizzy = () => {
  window.clearTimeout(reactionTimer);
  bot.interruptGreet();
  bot.eyeOverride = null;
  bot.eyeOverrideUntil = 0;
  dizzy = true;
  cancelHover();
  bot.setState('dizzy', true);
  $('status').textContent = 'Başım döndü…';
  Sound.play('dizzy');
  reactionTimer = window.setTimeout(() => {
    dizzy = false;
    bot.setState(desiredState);
    $('status').textContent = desiredLabel;
    bot.triggerEmote('happy');
  }, 3300);
};
document.addEventListener(
  'pointerdown',
  () => {
    Sound.resume();
  },
  { once: true },
);
window.requestIdleCallback(() => void Sound.preload(), { timeout: 2500 });
let pointerWakeAt = 0;
document.addEventListener(
  'mousemove',
  () => {
    if (performance.now() - pointerWakeAt > 30) {
      pointerWakeAt = performance.now();
      void api.pointerEnter();
    }
  },
  { passive: true },
);
$('pet').addEventListener('click', (e) => {
  touchCharacter();
  if (quotaBlocked) return;
  cancelHover();
  bot.slap();
  jelly.tap();
  if (e.detail === 2 && !dizzy) {
    bot.triggerEmote('wink', 0.7);
    Sound.play('wink');
  }
});
$('sound').addEventListener('click', () => {
  Sound.setEnabled(!Sound.enabled);
  paintSoundButton(Sound.enabled);
  if (Sound.enabled) Sound.play('blip');
  features.saveSound();
});
// v0.9.16: "Tamamlandı" and an error are moments, not states to stay in. Their end has its own
// clock: the idle check below stops while music plays and restarts at every click, which left the
// green (or red) dot on Charles for as long as that went on.
const SETTLE = { finished: 6000, error: 20000 } as Record<string, number>;
let settleAt = 0;
let settleLabel = 'Hazırım.';
function state(name: BotStateName, label: string, afterwards = 'Hazırım.') {
  settleAt = SETTLE[name] && !quotaBlocked ? Date.now() + SETTLE[name] : 0;
  settleLabel = afterwards;
  if (quotaBlocked) {
    name = 'ratelimit';
    label = 'Kullanım limitine ulaşıldı';
  }
  // v0.9.11: a routine "ready" again (an account or connection check, a finished background
  // job) no longer wakes a sleeping Charles: he fell asleep and was awake again two seconds later.
  // Only a real change (work starts, a question, an error) wakes him.
  const quiet =
    sleeping && (name === 'idle' || name === 'finished') && ['idle', 'finished'].includes(desiredState);
  if (!quiet) touchCharacter();
  document.body.dataset.characterState = name;
  desiredState = name;
  desiredLabel = label;
  if (!dizzy && !quiet) {
    bot.setState(name);
    $('status').textContent = label;
  }
}
function touchCharacter() {
  lastInteraction = Date.now();
  idlePhase = 0;
  window.clearTimeout(idleLabelTimer);
  if (sleeping) {
    sleeping = false;
    bot.setState(desiredState);
    // v1.0.0 (perffix P7): the first awake frame now, not at the next of the 8 sleeping frames
    slimeLoop.now();
  }
  if (!dizzy) $('status').textContent = desiredLabel;
}
document.addEventListener('pointerdown', touchCharacter);
document.addEventListener('keydown', touchCharacter);
function reactToText(text: string) {
  const reaction = textReaction(text);
  if (quotaBlocked || !reaction || dizzy || requests.size) return;
  bot.interruptGreet();
  touchCharacter(); // v0.9.10: a sleeping Charles wakes up before he reacts
  if (reaction === 'greet') bot.greet();
  else {
    bot.triggerEmote(reaction, 2.5);
    if (['love', 'proud', 'wink', 'yawn'].includes(reaction)) Sound.play(reaction as any);
  }
}
window.setInterval(() => {
  if (settleAt && Date.now() >= settleAt && !busy && !requests.size) {
    settleAt = 0;
    if (desiredState === 'finished' || desiredState === 'error') state('idle', settleLabel);
  }
  // v0.9.6: while music plays Charles dances: he neither yawns nor falls asleep, and music that
  // starts while he sleeps wakes him up
  if (musicPlaying && !quotaBlocked) {
    if (sleeping || idlePhase > 0) touchCharacter();
    else lastInteraction = Date.now();
    return;
  }
  if (
    busy ||
    requests.size ||
    dizzy ||
    document.querySelector('dialog[open]') ||
    !['idle', 'finished'].includes(desiredState)
  )
    return;
  const elapsed = Date.now() - lastInteraction;
  // Small signs of life while the user is around: a wink, a smile or a look of surprise
  // every so often (about once a minute, only while the panel is open and nothing runs).
  if (
    expanded &&
    desiredState === 'idle' &&
    elapsed > 8000 &&
    elapsed < 60000 &&
    !sleeping &&
    Math.random() < 1 / 50
  ) {
    const pick = (['wink', 'happy', 'surprised', 'love'] as const)[Math.floor(Math.random() * 4)];
    bot.triggerEmote(pick, 1.6);
  }
  if (elapsed >= 180000 && idlePhase < 2 && !musicPlaying) {
    idlePhase = 2;
    sleeping = true;
    bot.setState('sleeping');
    $('status').textContent = 'Dinleniyorum…';
  } else if (elapsed >= 60000 && idlePhase < 1 && !musicPlaying) {
    idlePhase = 1;
    bot.triggerEmote('yawn', 2.5);
    Sound.play('yawn');
    $('status').textContent = 'Biraz esnedim…';
    idleLabelTimer = window.setTimeout(() => {
      if (!sleeping && !dizzy) $('status').textContent = desiredLabel;
    }, 2500);
  }
}, 1000);
// v0.9.24: the files of a message still being sent stay in the box until it is accepted
let sendingFiles: string[] = [];
const boxHasFiles = () => features.ids().some((id: string) => !sendingFiles.includes(id));
function controls() {
  $<HTMLButtonElement>('sessions-toggle').disabled = dispatching;
  const steering = busy && !dispatching;
  $<HTMLButtonElement>('send').disabled = demo || (busy && !prompt.value.trim() && !boxHasFiles() && !features.preparing());
  $('send').dataset.tip = steering ? t('Sıraya ekle · Ctrl+Enter ile hemen gönder') : '';
  document.body.classList.toggle('steering', steering);
  mode.disabled = busy;
  $('folder').hidden = mode.value !== 'project';
  $('open-project').hidden = mode.value !== 'project' || !cwd;
  $('mode-hint').textContent =
    mode.value === 'chat'
      ? 'Sohbet etmek için proje seçmen gerekmiyor.'
      : // v1.1.0: a folder is no longer required (app/core/project-folder.cjs)
        'Klasör seçmezsen sohbette yazdığın klasör, yoksa Charles’ın açtığı bir proje klasörü kullanılır.';
  prompt.placeholder = steering
    ? // v1.0.8: short, so it is never cut off in the narrow message box
      t('Ek talimat yaz…')
    : mode.value === 'chat'
      ? 'Charles’a bir şey sor…'
      : 'Örneğin: Bu projeye koyu tema ekle…';
  // v0.7.0: one clear state per account card: "✓ ChatGPT bağlı" once signed in; the Codex
  // connect button only shows while the local connection is missing.
  $<HTMLButtonElement>('login').disabled = !ready || busy || signedIn;
  // v1.0.0: the shared connected state (settings/connected-state.ts), no glyph in the text
  // (design pass T24: hidden while connected, the card's primary while not; "Bağlı" is on its line)
  showConnected($('login'), !!signedIn, 'ChatGPT ile giriş');
  $<HTMLButtonElement>('connect').disabled = ready || busy;
  $('connect').hidden = ready;
  $<HTMLButtonElement>('folder').disabled = busy;
  $<HTMLButtonElement>('new-chat').disabled = busy;
  model.disabled = !ready || busy;
  $('stop').hidden = !busy;
}
let noticeTimer: ReturnType<typeof setTimeout>;
function notice(text: string) {
  clearTimeout(noticeTimer);
  $('notice').textContent = text;

  $('notice').hidden = !text;
  if (text)
    noticeTimer = setTimeout(() => {
      $('notice').hidden = true;
    }, 6500);
}
async function attempt(fn: () => Promise<any>) {
  try {
    await fn();
  } catch (e) {
    notice((e as Error).message);
    if (!busy) state('error', 'Bir adım gerekiyor');
  }
}
let roomBranches: any = {};
// v0.9.24: a long text that did not fit is said here; the model was told too
function tooLong(cut?: string[]) {
  if (cut?.length) notice(t('Bu dosyaların metni bu mesaja tam sığmadı:') + ' ' + cut.slice(0, 3).join(', ') + (cut.length > 3 ? ' +' + (cut.length - 3) : ''));
}
// Only load thumbnail data near the viewport, including after restoring an older page.
const previewObserver = new IntersectionObserver(entries => {
  for (const {target,isIntersecting} of entries) {
    if (!isIntersecting) continue;
    previewObserver.unobserve(target);
    const img = target as HTMLImageElement;
    void api.historyImage(img.dataset.thumb).then((src:string) => {
      if (img.isConnected) img.src = src;
    }).catch(() => { img.classList.remove('zoomable'); });
  }
}, {root:feed,rootMargin:'400px'});
const userSources = new WeakMap<HTMLElement, string>();
function row(text: string, className = '', attachments: any[] = [], sentAt = Date.now()) {
  $('welcome')?.remove();
  const el = document.createElement('div');
  el.className = `message ${className}`;
  el.textContent = text;
  if (className.split(' ').includes('agent')) el.dataset.turnIndex=String(userOrdinal-1);
  if (className === 'user') {
    el.dataset.userIndex = String(userOrdinal++);
    const copy = document.createElement('span');
    copy.innerHTML = renderUserMarkdown(text);
    copy.className = 'user-text markdown';
    copy.hidden = !text.trim(); // files sent with no words: no empty bubble under them
    const edit = document.createElement('button');
    edit.className = 'edit-message';
    edit.title = 'Mesajı düzenle';
    edit.setAttribute('aria-label', 'Mesajı düzenle');
    edit.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 5 5-11 11H4v-5ZM13 6l5 5"/></svg>';
    edit.onclick = () => void editor.start(el, text);
    el.replaceChildren(copy, edit);
    if (sentAt > 0 && Number.isFinite(sentAt)) el.dataset.sentAt = String(sentAt);
    if (text.trim()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'copy-user';
      button.dataset.answerAction = 'copy';
      button.dataset.tip = t('Kopyala');
      button.setAttribute('aria-label', button.dataset.tip);
      button.innerHTML = copyIcon;
      userSources.set(el, text);
      el.append(button);
    }
    if (attachments.length) {
      const gallery = document.createElement('div');
      gallery.className = 'message-attachments';
      for (const file of attachments) {
        const figure = document.createElement('figure');
        if (
          (typeof file.thumbnail === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(file.thumbnail)) ||
          (typeof file.thumbnailFile === 'string' && /^[a-f0-9]{40}\.(png|jpg|webp|gif)$/.test(file.thumbnailFile))
        ) {
          const img = document.createElement('img');
          // v0.9.24: hundreds of pictures are drawn as they come into view
          if (attachments.length > 24) img.loading = 'lazy';
          if (file.thumbnailFile) {
            img.dataset.thumb = file.thumbnailFile;
            img.decoding = 'async';
            previewObserver.observe(img);
          } else img.src = file.thumbnail;
          img.alt = file.name;
          img.classList.add('zoomable');
          img.tabIndex = 0;
          img.setAttribute('role', 'button');
          img.setAttribute('aria-label', file.name + ' · büyüt');
          const open = () => {
            const name = typeof file.preview === 'string' ? file.preview : '';
            // v0.9.15: a message sent just now has no history copy yet; it opens the attachment
            // itself. A GIF's thumbnail already is the whole (moving) picture.
            // v0.9.26: the original first (still in the inbox for a week), so the view's Copy and
            // Download use every pixel; the history copy (often a smaller JPEG) says that it is one.
            const thumbnail = file.thumbnail || img.getAttribute('src');
            if (!thumbnail) return;
            const gif = thumbnail.startsWith('data:image/gif');
            const byId = typeof file.id === 'string' && !gif;
            if (gif) return lightbox(thumbnail, file.name, { name: file.name, original: true });
            const preview = () =>
              name
                ? api.historyImage(name).then((src: string) => lightbox(src, file.name, { name: file.name, original: false }))
                : Promise.resolve(lightbox(thumbnail, file.name, { name: file.name, original: false }));
            void (byId ? api.attachmentImage(file.id).then((src: string) => lightbox(src, file.name, { name: file.name, original: true })) : Promise.reject())
              .catch(preview)
              .catch(() => lightbox(thumbnail, file.name, { name: file.name, original: false }));
          };
          img.onclick = (e) => {
            e.stopPropagation();
            open();
          };
          img.onkeydown = (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              open();
            }
          };
          figure.append(img);
        } else figure.append(sentFile(file));
        gallery.append(figure);
      }
      // v0.9.22: pictures and file cards stand by themselves above the text, without a bubble
      el.classList.add('with-files');
      el.prepend(gallery);
    }
    const versions = roomBranches[el.dataset.userIndex!];
    if (versions?.length > 1) {
      const nav = document.createElement('div');
      nav.className = 'branch-switch';
      const current = versions.findIndex((v: any) => v.active);
      for (const delta of [-1, 1]) {
        const b = document.createElement('button');
        b.textContent = delta < 0 ? '‹' : '›';
        b.setAttribute('aria-label', delta < 0 ? 'Önceki mesaj sürümü' : 'Sonraki mesaj sürümü');
        b.disabled = current + delta < 0 || current + delta >= versions.length;
        b.onclick = () =>
          attempt(async () => {
            if (busy) throw Error('Önce çalışan işi durdur.');
            await switchRoom(await api.sessionSelect(versions[current + delta].id));
          });
        nav.append(b);
        if (delta === -1) {
          const count = document.createElement('span');
          count.textContent = `${current + 1} / ${versions.length}`;
          nav.append(count);
        }
      }
      el.append(nav);
    }
  }
  // v0.9.27: what the user wrote ends the list of steps before it. History keeps no "turn
  // started", so a reopened chat used to add every turn's steps to the first turn's list.
  if (className === 'user') steps.next();
  feed.append(el);
  // v0.9.9: no upper limit any more. The list used to keep only its last 250 rows, so in a long
  // chat the first messages could not be reached; opening a chat still draws only its last
  // messages and the earlier ones come in as you scroll up (olderMessages).
  // v0.9.6: while a chat is being rebuilt the list is scrolled once at the end, not per row
  // (each scroll forced a full layout of the growing list); v0.9.9: your own message always
  // brings the list down, Charles' rows only while you are at the end (see chat/follow.ts)
  if (!replaying) stickToBottom(feed, /\buser\b/.test(className));
  return el;
}
const streaming = new Set<string>();
const splitAt = new Map<string, number>();
function splitAfterSteer() {
  steps.next();
  for (const id of streaming) {
    const el = messages.get(id);
    if (!el || !el.isConnected || el.classList.contains('progress-message')) continue;
    splitAt.set(id, (splitAt.get(id) || 0) + messageSource(el).length);
    messages.delete(id);
  }
}
// v1.1.0: the line above an answer in the app window says which AI wrote it and when (provider ·
// model · date and time; workspace/workspace.ts writes it). A chat drawn again from history takes
// the model of its user message (rooms of older versions: the chat's last model) and the event's time.
let historyModel = '';
let historyAt = 0;
let roomModel = '';
function markAnswer(el: HTMLElement) {
  if (el.dataset.answerModel !== undefined) return el;
  el.dataset.answerModel = replaying ? historyModel : turnModel || model.value || 'gpt';
  const at = replaying ? historyAt : Date.now();
  if (at) el.dataset.answerAt = String(at);
  return el;
}
function agentMessage(id: string, text: string, replace = false) {
  let el = messages.get(id);
  if (!el) {
    el = markAnswer(row('', 'agent'));
    messages.set(id, el);
  }
  if(replace) el.dataset.answerId=String(id||'');
  const cut = splitAt.get(id) || 0;
  if (replace && cut) text = text.slice(cut).replace(/^\s+/, '');
  updateMarkdown(el, text, replace);
}
feed.addEventListener('copy', (e) => {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !e.clipboardData) return;
  // v1.1.0: also a part of one formula (math-copy.ts)
  const clip = copySelection(sel);
  if (!clip) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', clip.text);
  if (clip.html) e.clipboardData.setData('text/html', clip.html);
});
let branching=false;
feed.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-answer-action]');
  if (action) {
    e.preventDefault();
    const message = action.closest<HTMLElement>('.message')!;
    const block = action.closest<HTMLElement>('.code-block');
    if(['branch','side'].includes(action.dataset.answerAction||'')){
      const target={id:steer.currentRoom(),index:Number(message.dataset.turnIndex),itemId:message.dataset.answerId,local:message.classList.contains('local-answer')};
      void attempt(async()=>{
        if(action.dataset.answerAction==='branch'){
          if(branching)return;
          branching=true;
          const owner=roomToken;
          action.setAttribute('aria-busy','true');
          try {
            const snapshot=await api.branch(target);
            if(owner!==roomToken)return;
            features.clear();
            await switchRoom(snapshot,true);
          } finally {
            branching=false;
            action.removeAttribute('aria-busy');
          }
        } else {
          if(!panelUI.isOpen()) await panelUI.enter();
          if(!panelUI.isOpen()) return;
          panelUI.showChat();
          document.dispatchEvent(new CustomEvent('charles-side-question',{detail:target}));
        }
      });
      return;
    }
    if (action.dataset.answerAction === 'math') {
      if (String(window.getSelection() || '').trim()) return;
      const el = action.closest<HTMLElement>('[data-tex]');
      if (!el) return;
      const clip = formulaClip(el);
      void attempt(async () => {
        await api.copy(clip.text, clip.html || undefined);
        // Apply .copied only to the copy button so global .copied rules never tint the formula green.
        if (action.classList.contains('math-copy')) {
          action.classList.add('copied');
          window.setTimeout(() => action.classList.remove('copied'), 1200);
        }
        notice(t('Formül kopyalandı.'));
      });
      return;
    }
    const text =
      action.dataset.answerAction === 'code' || action.dataset.answerAction === 'code-panel'
        ? (block || action.closest('pre'))?.querySelector('code')?.textContent || ''
        : userSources.get(message) ?? messageSource(message);
    if (action.dataset.answerAction === 'code-panel') {
      document.dispatchEvent(
        new CustomEvent('charles-code-panel', { detail: { code: text, language: block?.dataset.language || '' } }),
      );
      return;
    }
    if (action.dataset.answerAction === 'speak') void voice.read(text);
    else
      void attempt(async () => {
        await api.copy(text);
        // v1.0.0 (bughunt): the tooltip says it (data-tip, ui/tooltip.ts), then goes back. A `title`
        // here became the tip and, when the empty old title came back, no-native-tooltips.ts took
        // the button's own "Kopyala" tip away with it
        const old = action.dataset.tip;
        action.classList.add('copied');
        action.dataset.tip = t('Kopyalandı');
        window.setTimeout(() => {
          action.classList.remove('copied');
          if (old === undefined) delete action.dataset.tip;
          else action.dataset.tip = old;
        }, 1500);
      });
    return;
  }
  const link = (e.target as HTMLElement).closest('a');
  if (!link) return;
  e.preventDefault();
  void attempt(() => api.openLink(link.getAttribute('href')));
});
function activity(item: any, completed = false) {
  if (item.type === 'videoGeneration') {
    let node = messages.get(item.id);
    if (!node) {
      node = row('', 'agent generated-video');
      messages.set(item.id, node);
    }
    videoCard(node, item, api, notice, t);
    return;
  }
  if (
    item.type === 'imageGeneration' &&
    item.status === 'completed' &&
    !item.result &&
    typeof item.resultFile === 'string'
  ) {
    let node = messages.get(item.id);
    if (!node) {
      node = row('', 'agent image-card');
      messages.set(item.id, node);
    }
    showGenerating(node);
    const target = node;
    void api
      .historyImage(item.resultFile)
      .then((data: string) => {
        target.className = target.className.replace('image-card', 'generated-image');
        showImage(target, data, {
          save: (v) => api.imageSave(v),
          copy: (v) => api.imageCopy(v),
          notice,
        });
      })
      .catch(() => showFailed(target, 'Görsel bulunamadı.'));
    return;
  }
  if (item.type === 'imageGeneration' && item.status === 'completed' && item.result) {
    let node = messages.get(item.id);
    if (!node) {
      node = row('', 'agent generated-image');
      messages.set(item.id, node);
    }
    node.classList.add('generated-image');
    const data = item.result.startsWith('data:image/')
      ? item.result
      : 'data:image/png;base64,' + item.result;
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(data))
      showImage(node, data, {
        save: (v) => api.imageSave(v),
        copy: (v) => api.imageCopy(v),
        notice,
      });
    else showFailed(node, 'Görsel aracı tamamlandı; bu sonuç doğrudan önizlenemiyor.');
    return;
  }

  if (item.type === 'agentMessage') {
    if (item.phase === 'commentary') {
      let node = messages.get(item.id);
      if (!node?.classList.contains('progress-message')) {
        // Some providers report the phase only on completion, after streaming deltas.
        const partial = node ? messageSource(node) : '';
        node?.remove();
        node = document.createElement('div');
        node.className = 'message agent progress-message';
        if (partial && !item.text) updateMarkdown(node, partial, true);
        steps.note(node);
        messages.set(item.id, node);
      }
      if (item.text) updateMarkdown(node, item.text, true);
      return;
    }
    if (item.text) agentMessage(item.id, item.text, true);
    return;
  }
  if (item.type === 'userMessage') return;
  if (item.type === 'reasoning' && !item.summary?.length) return;
  if (item.type === 'imageGeneration' && item.status !== 'completed') {
    let node = messages.get(item.id);
    if (!node) {
      node = row('', 'agent image-card');
      messages.set(item.id, node);
    }
    if (item.status === 'failed') showFailed(node);
    else showGenerating(node);
    return;
  }
  // v0.9.27: drawn by chat/steps.ts. `completed` is told by the caller: a closing event may
  // carry no state of its own.
  steps.update(item, completed);
  // v0.7.2: the app window's side panel shows written files and terminal output
  document.dispatchEvent(new CustomEvent('charles-activity', { detail: { item, replaying } }));
}
function requestCard(r: any) {
  if (requests.has(r.id)) return;
  const card = document.createElement('article');
  card.className = 'request';
  const title = document.createElement('h2');
  const question = r.method.includes('requestUserInput');
  title.textContent = question ? 'Sana bir sorum var' : 'Devam etmek için iznin gerekiyor';
  card.append(title);
  const fields = new Map<string, HTMLInputElement>();
  if (question) {
    for (const q of r.params.questions || []) {
      const label = document.createElement('label');
      label.textContent = q.question;
      const input = document.createElement('input');
      input.type = q.isSecret ? 'password' : 'text';
      input.maxLength = 10000;
      label.append(input);
      fields.set(q.id, input);
      card.append(label);
      if (q.options?.length) {
        const opts = document.createElement('div');
        opts.className = 'options';
        for (const o of q.options) {
          const b = document.createElement('button');
          b.textContent = o.label;
          b.title = o.description || '';
          b.onclick = () => {
            input.value = o.label;
          };
          opts.append(b);
        }
        card.append(opts);
      }
    }
  } else {
    const p = r.params;
    if (p.reason) {
      const reason = document.createElement('p');
      reason.textContent = p.reason;
      reason.className = 'hint';
      card.append(reason);
    }
    const pre = document.createElement('pre');
    const command = p.command || r.item?.command;
    pre.textContent =
      command ||
      (r.item?.changes || []).map((c: any) => `${c.path}\n${c.diff || ''}`).join('\n\n') ||
      'Codex dosya değişikliği yapmak için izin istiyor.';
    card.append(pre);
    if (p.cwd || p.grantRoot) {
      const folder = document.createElement('p');
      folder.className = 'hint';
      folder.textContent = `Klasör: ${p.cwd || p.grantRoot}`;
      card.append(folder);
    }
    if (p.networkApprovalContext || p.additionalPermissions) {
      const extra = document.createElement('pre');
      extra.textContent = JSON.stringify(
        { ağ: p.networkApprovalContext, ekİzinler: p.additionalPermissions },
        null,
        2,
      );
      card.append(extra);
    }
  }
  const actions = document.createElement('div');
  actions.className = 'actions';
  card.append(actions);
  function button(label: string, decision: string | null, primary = false) {
    const b = document.createElement('button');
    b.textContent = label;
    if (primary) b.className = 'primary';
    actions.append(b);
    b.onclick = () =>
      attempt(async () => {
        for (const el of actions.querySelectorAll('button')) el.disabled = true;
        try {
          if (demo) {
            removeRequest(r.id);
            row('Önizleme: karar alındı. Gerçek işlem yapılmadı.');
            return;
          }
          if (question && decision === 'cancel') {
            await api.interrupt();
            return;
          }
          const answers = Object.fromEntries([...fields].map(([id, input]) => [id, input.value]));
          await api.reply({
            id: r.id,
            ...(question ? { answers } : { decision }),
          });
        } finally {
          for (const el of actions.querySelectorAll('button')) el.disabled = false;
        }
      });
  }
  if (question) {
    button('İşi durdur', 'cancel');
    button('Yanıtla', null, true);
  } else {
    const choices = r.params.availableDecisions;
    for (const [decision, label] of [
      ['decline', 'Reddet'],
      ['cancel', 'İşi iptal et'],
      ['accept', 'Bu işleme izin ver'],
    ]) {
      if (!choices || choices.includes(decision)) button(label, decision, decision === 'accept');
    }
    // Never convert an unavailable one-time approval into a persistent permission.
    if (!actions.children.length) {
      const b = document.createElement('button');
      b.textContent = 'İşi durdur';
      b.onclick = () => attempt(() => api.interrupt());
      actions.append(b);
    }
  }
  window.clearTimeout(reactionTimer);
  dizzy = false;
  bot.interruptGreet();
  bot.eyeOverride = null;
  bot.eyeOverrideUntil = 0;
  requests.set(r.id, card);
  $('requests').append(card);
  state(
    question ? 'question' : 'approval',
    question ? 'Yanıtını bekliyorum' : 'Onayını bekliyorum',
  );
  Sound.play('approval');
}
function removeRequest(id: string | number) {
  requests.get(id)?.remove();
  requests.delete(id);
  if (!requests.size) state(busy ? 'working' : 'idle', busy ? 'Çalışıyorum…' : 'Hazırım.');
}
let modelRefresh = 0;
let modelsAt = 0;
async function populateModels() {
  const generation = ++modelRefresh;
  const list = await api.models();
  if (generation !== modelRefresh) return;
  // keep the current list when nothing came back but models were already listed
  if (!list.length && [...model.options].some((o) => o.value)) return;
  const old = model.value || defaultModel;
  model.replaceChildren();
  const gpt = list.filter(
    (m: any) => !/^(charles|gemini|claude|cursor|abacus|evren|copilot|local):/.test(m.id),
  );
  // v0.9.26: each row carries its provider and whether it is that provider's "Auto" as data, so
  // the picker never has to recognise them by a text the interface language may translate
  if (gpt.length)
    model.add(markOption(new Option('Otomatik · ' + (gpt.find((m: any) => m.isDefault)?.name || 'GPT'), ''), 'gpt', true));
  for (const m of list) {
    const provider = /^(charles|gemini|claude|cursor|abacus|evren|copilot|local):/.exec(m.id)?.[1] || 'gpt';
    const option = markOption(new Option(m.name, m.id), provider, /:auto$/.test(m.id));
    // v1.3.0: a team answers with its lead's model: what that model can do counts (capabilities.ts)
    if (m.leadModel) option.dataset.leadModel = m.leadModel;
    model.add(option);
    // v0.9.6: one row per model; its effort levels live in the panel beside the picker.
    setModelEfforts(option, m);
  }
  if (!list.length) model.add(markOption(new Option('Önce hesap bağla', ''), ''));
  // v0.9.6: a stored default can be one effort level of a model that is now listed once
  // ("gemini-4-argon-high" is the "high" of "Gemini · 4 Argon"). Adopt that level instead of
  // silently falling back to the first model in the list.
  if (![...model.options].some((o) => o.value === old)) {
    for (const option of [...model.options] as HTMLOptionElement[]) {
      const hit = modelEfforts(option)?.efforts?.find((e) => e.id === old);
      if (hit) {
        option.value = hit.id;
        option.dataset.effort = hit.value;
        break;
      }
    }
  }
  // v0.9.8: the bare "claude:sonnet / opus / haiku" choices of earlier versions are now the
  // listed models with their version ("Sonnet 5.5"): keep the newest one of the same family.
  let wanted = old;
  const alias = /^claude:(opus|sonnet|haiku)$/.exec(old || '');
  if (alias && ![...model.options].some((o) => o.value === old))
    wanted = [...model.options].find((o) => o.value.startsWith('claude:claude-' + alias[1] + '-'))?.value || old;
  // v0.9.26: a saved model the provider no longer lists (EVREN's reading models, say) goes to that
  // provider's own "Auto" and says so, instead of quietly becoming the first model of the list
  const listed = (v: string) => [...model.options].some((o) => o.value === v);
  const gone = /^(gemini|claude|cursor|abacus|evren|copilot|local):/.exec(wanted || '');
  if (wanted && gone && !listed(wanted)) {
    const auto = [...model.options].find((o) => o.dataset.provider === gone[1] && o.dataset.auto === '1');
    // (GitHub Copilot: a plan may have nothing but Auto, and that is where a lost model goes)
    if (auto && (gone[1] === 'copilot' || [...model.options].some((o) => o.dataset.provider === gone[1] && o !== auto))) {
      wanted = auto.value;
      notice('Seçili model artık listede yok; aynı yapay zekânın Otomatik seçeneğine geçildi.');
    }
  }
  if (list.length && /^charles:/.test(wanted || '') && !listed(wanted)) notice(t('Seçili takım artık yok; başka bir modele geçildi.'));
  model.value = listed(wanted) ? wanted : model.options[0].value;
  model.dispatchEvent(new Event('change'));
  if (list.length) modelsAt = Date.now();
}
document.addEventListener('charles-teams-changed', () => void attempt(populateModels));
function account(a: any) {
  if (ready) void attempt(populateModels);
  document.dispatchEvent(new CustomEvent('charles-account', { detail: a }));
  signedIn = !!a.signedIn;
  $('account').textContent = signedIn
    ? `ChatGPT · ${a.plan || 'bağlı'}`
    : a.type === 'apiKey'
      ? 'ChatGPT girişi gerekli'
      : 'Giriş gerekli';
  if (signedIn) {
    if (!busy && !requests.size) state('idle', 'Hazırım. Birlikte ne yapalım?');
    notice('');
  }
  controls();
}
function event(e: any) {
  if (replaying && Number(e.at) > 0) historyAt = Number(e.at);
  switch (e.type) {
    case 'workspace-selected':
      cwd = e.data.cwd;
      notice(t('Proje klasörü: ' + cwd));
      mode.value = 'project';
      $('folder-name').textContent = cwd!;
      controls();
      break;
    case 'room-reset':
      // Sync steer and subagents tracker when choose-folder opens a fresh room in main.cjs.
      if (e.data?.id) {
        void stepRestore.refresh(String(e.data.id));
        linksUI.switchTo(e.data);
        aiExtPickerUI.switchTo(e.data);
        steer.switchTo(String(e.data.id));
        try {
          subagentsTracker?.setRoom(String(e.data.id), { newThisRun: true });
        } catch {}
      }
      break;
    case 'sessions':
      features.sessions(e.data);
      break;
    case 'background-request':
      notice(`${e.data.name} oturumu onay bekliyor. Sağ üstteki oturum simgesinden seçebilirsin.`);
      Sound.play('approval');
      break;
    case 'history-user':
      // Keep later activity below the instruction when a running chat is reopened.
      if (e.steer) steps.next();
      if (typeof e.model === 'string' && e.model) historyModel = e.model;
      markSteer(row(e.data, 'user', e.attachments || [], Number(e.at) || 0), !!e.steer);
      break;
    case 'history-local':
      if (e.quota?.closed) break; // v1.2.4: the user went on with the same model: the notice stays away
      if (e.quota?.windows?.length) { row('', 'quota-row').append(quotaCard(e.quota, closeQuota)); break; }
      if (e.quota?.changed) { row(e.data,'review-notice'); break; }
      if (e.reviewNotice) {
        const note = document.createElement('div');
        note.className = 'message review-notice';
        note.textContent = String(e.data || '');
        steps.note(note);
        if (!replaying) stickToBottom(feed);
        break;
      }
      // answered by Charles himself, not by an AI: no model on its line
      updateMarkdown(row('', 'agent local-answer'), e.data, true);
      break;
    case 'connected':
      ready = true;
      $('connect').textContent = 'Codex bağlı';
      $('connection-light').textContent = '● Codex bağlı';
      controls();
      void attempt(populateModels);
      break;
    case 'account':
      account(e.data);
      break;
    case 'login':
      if (!e.data.success) notice(e.data.error || 'Giriş tamamlanmadı.');
      break;
    case 'disconnected':
      ready = false;
      busy = false;
      signedIn = false;
      $('connect').textContent = 'Yeniden bağlan';
      $('account').textContent = 'Bağlı değil';
      $('connection-light').textContent = '● Bağlantı kapalı';
      for (const id of requests.keys()) removeRequest(id);
      // v1.0.1: a turn cut off by the connection never reports its end; its steps list stops
      // spinning and says the work was not finished (nothing happens when no list is open)
      steps.finish('failed');
      notice(e.data);
      state('error', 'Bağlantı kapandı', 'Bağlantı kapandı');
      if (!replaying) steer.restoreDraft();
      controls();
      break;
    case 'request':
      features.closeSettings();
      requestCard(e.data);
      document.dispatchEvent(new CustomEvent('charles-request', { detail: { id: e.data.id, open: true, question: String(e.data.method || '').includes('requestUserInput') } }));
      break;
    case 'resolved':
      removeRequest(e.data.id);
      document.dispatchEvent(new CustomEvent('charles-request', { detail: { id: e.data.id, open: false } }));
      break;
    case 'error':
    case 'notice':
      notice(e.data);
      break;
    case 'agent': {
      const { method, params: p } = e.data;
      if (method === 'turn/started') {
        activityState.reset();
        activityState.think();
        steps.next();
        busy = true;
        state('thinking', readingDocument ? 'Belgeyi okuyorum…' : 'Düşünüyorum…');
        controls();
        if (!replaying) void steer.started();
      }
      if (!replaying && method === 'item/completed') voice.item(p.item);
      if (method === 'item/started' || method === 'item/completed') {
        if (method === 'item/started') activityState.update(p.item);
        activity(p.item, method === 'item/completed');
        if (!readingOlder && busy && !requests.size)
          state(
            p.item.type === 'webSearch' ? 'searching' : 'working',
            p.item.type === 'webSearch'
              ? 'Araştırıyorum…'
              : p.item.type === 'commandExecution'
                ? 'Komut çalışıyor…'
                : 'Yanıtını hazırlıyorum…',
          );
      }
      if (method === 'item/agentMessage/delta') {
        if (p.phase === 'commentary' && !messages.has(p.itemId))
          activity({ id: p.itemId, type: 'agentMessage', phase: 'commentary' }, false);
        streaming.add(p.itemId);
        agentMessage(p.itemId, p.delta);
      }
      if (method === 'item/completed' && p.item?.type === 'agentMessage') {
        if (!replaying && p.item.phase !== 'commentary' && p.item.status !== 'failed') {
          const node = messages.get(p.item.id);
          const answer = p.item.text || (node && messageSource(node));
          if (answer) document.dispatchEvent(new CustomEvent('charles-answer-ready', { detail: answer }));
        }
        streaming.delete(p.item.id);
        splitAt.delete(p.item.id);
      }
      if (method === 'item/commandExecution/outputDelta') {
        steps.output(p.itemId, String(p.delta || ''));
      }
      if (method === 'turn/plan/updated') {
        const plan = (p.plan || [])
          .map((s: any) => `${s.status === 'completed' ? '✓' : '·'} ${s.step}`)
          .join('\n');
        activity({
          id: 'plan-' + (p.turnId || 'current'),
          type: 'plan',
          status: 'inProgress',
          steps: plan,
        });
      }
      if (method === 'error') {
        const message = p.error?.message || 'Bir hata oluştu.';
        notice(message);
        if (!replaying) quota.limitError(turnModel || model.value, message);
      }
      if (method === 'turn/completed') {
        const status = p.turn.status;
        const steered = status === 'interrupted' && (p.turn.reason === 'steer' || (!replaying && steer.isInterjecting()));
        // v0.9.26: decided by the turn's own state, in the interface language (it was English for
        // every language but Turkish); Stop reads as stopped, not as a failure
        for (const node of feed.querySelectorAll<HTMLElement>('.image-generating'))
          if (steered) showFailed(node, 'Ek talimata geçildi.', 'cancelled');
          else if (status === 'interrupted') showFailed(node, 'Görsel oluşturma durduruldu.', 'cancelled');
          else showFailed(node, 'Görsel oluşturma sona erdi.');
        if (!readingOlder) {
          busy = false;
          for (const id of requests.keys()) removeRequest(id);
          controls();
        }
        // a step that never reported its end is closed with the turn, not left "running"
        steps.finish(steered ? 'steered' : status);
        if (!replaying) voice.completed(status === 'completed');
        if (status === 'failed') {
          // v0.9.25: the failure stays in the chat (live and in history); the notice alone faded
          // after a few seconds and the message looked unanswered (CH-104)
          row(t('Yanıt alınamadı:') + ' ' + String(p.turn.error?.message || t('Codex işi tamamlayamadı.')).slice(0, 400));
          // v0.9.16: an old chat being drawn again says nothing about now; a limit look comes from
          // quota.limitError, for the AI that gave this answer only
          if (replaying) { if (!readingOlder) state('idle', 'Hazırım.'); }
          else {
            // (a limit of another AI than the selected one leaves Charles ready, not "thinking")
            if (quota.limitError(turnModel || model.value, p.turn.error?.message || '')) state('idle', 'Hazırım.');
            else state('error', 'İş tamamlanamadı');
            notice(p.turn.error?.message || 'Codex işi tamamlayamadı.');
          }
        } else if (status === 'interrupted') {
          if (steered) {
            if (!readingOlder) state(replaying ? 'idle' : 'thinking', replaying ? 'Hazırım.' : 'Ek talimatı iletiyorum…');
          } else {
            if (!readingOlder) state('idle', 'İş durduruldu');
            // v1.0.0: a turn that could change no files (EVREN, a CLI in chat mode) says only that the
            // answer stopped; an old chat drawn again keeps the full sentence (its model is not known)
            row(replaying ? stoppedText('', 'project') : stoppedText(turnModel || model.value, turnMode || mode.value));
          }
        } else if (replaying) { if (!readingOlder) state('idle', 'Hazırım.'); }
        else {
          quota.answered(turnModel || model.value);
          state('finished', 'Tamamlandı');
          {
            // React to the tone of the answer when it has one, otherwise a happy finish.
            const answer = [...feed.querySelectorAll('.message.agent')].at(-1)?.textContent || '';
            const tone = answerReaction(answer);
            if (tone === 'proud' || tone === 'love' || tone === 'wink' || tone === 'surprised') {
              bot.triggerEmote(tone, 2.5);
              if (tone !== 'surprised') Sound.play(tone as any);
            } else if (tone === 'annoyed') bot.triggerEmote('annoyed', 1.6);
            else bot.triggerEmote(mode.value === 'project' ? 'proud' : 'happy', 2.5);
            Sound.play('finish');
          }
        }
        // v0.7.0: queued extra instructions go out after a finished answer; after a stop or
        // an error they come back into the message box to be edited or sent again.
        if (!replaying) {
          lastTurnStatus = status;
          const immediate = steer.takeInterjection();
          if (status === 'failed' || (status !== 'completed' && !immediate)) steer.restoreDraft();
          else scheduleQueue(immediate ? 0 : 500);
        }
      }
      break;
    }
  }
}
api.onEvent(event);
let readingOlder = false;
let roomToken = 0;
let queueTurn = 0;
let lastTurnStatus = '';
// A historical slice owns no references to the running turn or to previous slices.
function renderSlice(page:any, anchor:HTMLElement) {
  let nodes:HTMLElement[] = [];
  const keep = document.createDocumentFragment();
  keep.append(...Array.from(feed.childNodes));
  const ordinal = userOrdinal, model = historyModel, at = historyAt, live = messages;
  const group = steps.hold();
  steps.next();
  messages = new Map();
  userOrdinal = page.ordinal;
  historyModel = page.model || roomModel;
  historyAt = page.at || 0;
  readingOlder = replaying = true;
  try {
    for (const e of page.events) event(e);
  } finally {
    readingOlder = replaying = false;
    messages = live;
    historyModel = model;
    historyAt = at;
    steps.restore(group);
    userOrdinal = ordinal;
    nodes = Array.from(feed.children) as HTMLElement[];
    feed.append(keep);
    anchor.before(...nodes);
    anchor.remove();
  }
  return nodes;
}
// Keep the live tail intact. Replace distant history pages with height-preserving
// placeholders and fetch the same range again as the reader scrolls back.
type Slice = { id:string; before:number; token:number; nodes:HTMLElement[] };
const slices = new Set<Slice>();
const restorePages = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const gap = entry.target as HTMLButtonElement;
    restorePages.unobserve(gap);
    gap.click();
  }
}, {root:feed,rootMargin:'1200px'});
let olderObserver:IntersectionObserver | undefined;
function resetSlices() {
  olderObserver?.disconnect();
  slices.clear();
  previewObserver.disconnect();
  restorePages.disconnect();
}
function rememberSlice(id:string,before:number,token:number,nodes:HTMLElement[]) {
  if (!nodes.length) return;
  slices.add({id,before,token,nodes});
  requestAnimationFrame(trimSlices);
}
// The placeholder must not retain the nodes it replaces through its click handler.
function pageGap(id:string,before:number,token:number,height:number) {
    const gap = document.createElement('button');
    gap.type = 'button';
    gap.className = 'older-messages';
    gap.style.cssText = 'display:block;flex:none;width:100%;margin:0;padding:0;border:0;height:'+height+'px';
    gap.textContent = 'Daha eski mesajlar';
    gap.onclick = async () => {
      if (gap.disabled || token !== roomToken || !gap.isConnected) return;
      gap.disabled = true;
      try {
        const page = await api.historyPage(id,before);
        if (token !== roomToken || !gap.isConnected) return;
        keepPlace(feed,() => rememberSlice(id,before,token,renderSlice(page,gap)));
      } catch { gap.disabled = false; }
    };
    return gap;
}
function trimSlices() {
  if (slices.size <= 3 || !feed.clientHeight) return;
  const view = feed.getBoundingClientRect();
  for (const slice of slices) {
    const {nodes,id,before,token} = slice;
    const first = nodes[0], last = nodes[nodes.length-1];
    if (token !== roomToken || !first.isConnected) { slices.delete(slice); continue; }
    const top = first.getBoundingClientRect().top, bottom = last.getBoundingClientRect().bottom;
    if ((bottom > view.top-1800 && top < view.bottom+1800) || bottom <= top ||
      nodes.some(n => n.contains(document.activeElement) || n.querySelector('textarea, [contenteditable=true]'))) continue;
    const gap = pageGap(id,before,token,bottom-top);
    keepPlace(feed,() => {
      first.before(gap);
      for (const n of nodes) {
        for (const img of n.querySelectorAll('img[data-thumb]')) previewObserver.unobserve(img);
        n.remove();
      }
    });
    restorePages.observe(gap);
    slices.delete(slice);
    if (slices.size <= 3) break;
  }
}
let trimTimer = 0;
feed.addEventListener('scroll',() => {
  if (slices.size <= 3) return;
  window.clearTimeout(trimTimer);
  trimTimer = window.setTimeout(trimSlices,150);
},{passive:true});
function olderMessages(id:string, before:number, token:number) {
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'older-messages';
  more.textContent = 'Daha eski mesajlar';
  feed.prepend(more);
  const draw = async () => {
    if (token !== roomToken || !more.isConnected || more.disabled) return;
    observer.disconnect();
    more.disabled = true;
    try {
      const page = await api.historyPage(id,before);
      if (token !== roomToken || !more.isConnected) return;
      keepPlace(feed, () => {
        const nodes = renderSlice(page,more);
        rememberSlice(id,before,token,nodes);
        if (page.before) olderMessages(id,page.before,token);
      });
    } catch (err:any) {
      if (token === roomToken && more.isConnected) {
        more.disabled = false;
        notice(err.message);
      }
    }
  };
  more.onclick = draw;
  // v0.9.10: only when you scrolled up to it. Moving the chat between the app window and the
  // island (or hiding it behind the island's shelf) briefly puts the list at its top: the
  // older messages were then drawn and the chat stayed at its very beginning.
  const observer = new IntersectionObserver((entries) => {
    if (
      entries.some((e) => e.isIntersecting) &&
      feed.clientHeight > 0 &&
      !document.body.classList.contains('ws-switching') &&
      readerAtTop(feed, more.offsetHeight + 8)
    )
      // v0.9.27: only when the reader is still there a moment later; a list that was being
      // re-laid passed the top for an instant and the older messages were drawn unasked
      window.setTimeout(() => readerAtTop(feed, more.offsetHeight + 8) && draw(), 60);
  }, { root: feed });
  olderObserver = observer;
  // only once the latest messages are on screen (the list opens scrolled to the bottom)
  window.setTimeout(() => token === roomToken && more.isConnected && observer.observe(more), 600);
}
async function switchRoom(r: any, branched=false) {
  document.dispatchEvent(new CustomEvent('charles-conversation-reset', { detail: { busy: !!r.busy } }));
  const token = ++roomToken;
  resetSlices();
  linksUI.switchTo(r);
  aiExtPickerUI.switchTo(r);
  steer.switchTo(r.id || r.active || '');
  dispatching = false;
  sendingFiles = [];
  // Stopping voice in the old chat must not delay rendering the selected room.
  void voice.stop().catch(()=>{});
  void voiceAssistant?.stop?.('Sohbet değişti.').catch(()=>{});
  if (token !== roomToken) return;
  for (const card of requests.values()) card.remove();
  requests.clear();
  userOrdinal = 0;
  feed.replaceChildren();
  messages.clear();
  streaming.clear();
  splitAt.clear();
  steps.clear();
  roomBranches = r.branches || {};
  try {
    subagentsTracker?.setRoom(r.id || r.active || null, { newThisRun: !!r.newThisRun });
  } catch {}
  documentContext = !!r.documentContext;
  readingDocument = false;
  cwd = r.cwd;
  mode.value = r.mode || 'chat';
  $('folder-name').textContent = cwd || 'Klasör seç · isteğe bağlı';
  ready = false;
  signedIn = false;
  busy = r.busy;
  const page = r.historyPage;
  turnModel = roomModel = r.model || 'gpt';
  historyModel = page?.model || roomModel;
  historyAt = page?.at || 0;
  userOrdinal = page?.ordinal || 0;
  replaying = true;
  try {
    for (const e of r.events || []) event(e);
  } finally {
    replaying = false;
  }
  stickToBottom(feed, true);
  void stepRestore.refresh(String(r.id || r.active || ''));
  if (page?.before) olderMessages(r.id,page.before,token);
  for (const q of r.requests) requestCard(q);
  busy = r.busy;
  if (!busy) steer.restoreDraft();
  else void steer.started();
  if (busy) steps.resume();
  features.sessions(r.sessions);
  if(branched){
    activityState.reset();
    state('idle','Hazırım.');
    const selected=r.sessions.find((x:any)=>x.id===r.id);
    if(selected)document.dispatchEvent(new CustomEvent('charles-branch-opened',{detail:selected}));
    if(panelUI.isOpen())panelUI.showChat();
    stickToBottom(feed,true);
    prompt.focus({preventScroll:true});
  }
  controls();
  if (!demo) {
    const a = await api.connect();
    if (token !== roomToken) return;
    ready = true;
    account(a);
    // v0.9.6: the model list belongs to the account; re-read it at most once a minute
    if (Date.now() - modelsAt > 60000 || ![...model.options].some((o) => o.value)) await populateModels();
    if (token !== roomToken) return;
    const requested = r.model || startupModel || defaultModel;
    if ([...model.options].some((o) => o.value === requested)) {
      model.value = requested;
      model.dispatchEvent(new Event('change'));
    }
    controls();
  }
}
const additions = workspaceUI(api, notice, attempt);
companionUI(api, notice, attempt, () => busy);
api.onPersonal((p: any) => {
  focusUntil = Math.max(
    0,
    ...p.reminders
      .filter((r: any) => r.kind === 'focus' && r.status === 'active')
      .map((r: any) => r.due),
  );
});
document.addEventListener('charles-music', (e: any) => {
  musicPlaying = e.detail;
  // v0.9.6: music wakes him at once (a dance never runs on top of the sleeping pose)
  if (musicPlaying && !quotaBlocked && (sleeping || idlePhase > 0)) touchCharacter();
});
const voice = voiceUI(api, notice, () => busy);
dictationUI(api);
const voiceAssistant = voiceAssistantUI(
  api,
  notice,
  () => busy || voice.active(),
  (category: string) => {
    if (panelUI?.openSettings) panelUI.openSettings(category);
    else {
      const dlg = document.getElementById('settings-panel') as HTMLDialogElement | null;
      if (dlg && !dlg.open) dlg.showModal?.();
      document.querySelector<HTMLButtonElement>(`#settings-categories button[data-category="${category}"]`)?.click();
    }
  },
);
providersUI(api, populateModels, notice);
shortcutsUI(api, notice);
micPrivacyUI(api, notice);
wakeUI(api, () => busy || voice.active(), notice, async (handoff) => {
  void api.expand(true).catch(() => {});
  await voiceAssistant.handoffFromWake(handoff);
});
wakeTraining(api, notice);
document.addEventListener('charles-voice-transcript', (e: any) => {
  const d = e?.detail || {};
  if (d.input) row(String(d.input), 'user');
  if (d.output) {
    const bubble = row('', 'agent local-answer');
    updateMarkdown(bubble, String(d.output), true);
    const bar = document.createElement('div');
    bar.className = 'va-reply-actions';
    const localBtn = document.createElement('button');
    localBtn.type = 'button';
    localBtn.className = 'va-local-read-btn';
    localBtn.textContent = t('Bu yanıtı bilgisayarda oku');
    localBtn.onclick = () => {
      localBtn.disabled = true;
      void voiceAssistant
        .speakLocal(String(d.output), d.language === 'en' ? 'en' : 'tr')
        .catch((err: Error) => notice(err.message))
        .finally(() => {
          localBtn.disabled = false;
        });
    };
    bar.append(localBtn);
    if (d.needsProviderChoice || d.noProviders) {
      const settingsBtn = document.createElement('button');
      settingsBtn.type = 'button';
      settingsBtn.className = 'va-local-read-btn';
      settingsBtn.textContent = d.noProviders ? t('AI Modellerine git') : t('Sesli Asistan');
      settingsBtn.onclick = () => {
        const cat = d.noProviders ? 'account' : 'voice-assistant';
        if (panelUI?.openSettings) panelUI.openSettings(cat);
        else document.querySelector<HTMLButtonElement>(`#settings-categories button[data-category="${cat}"]`)?.click();
      };
      bar.append(settingsBtn);
    }
    bubble.append(bar);
    stickToBottom(feed, true);
  }
});
pluginsUI(api, notice);
aiExtensionsUI(api, notice);
mcpServersUI(api, notice);
subagentsSettingsUI(api, notice);
mcpApprovalsUI(api, notice);
gcalCard(api, notice);
whatsappCard(api, notice);
// v0.8.0: Ayarlar → Modüller, and Slime's expressions asked for by a module
modulesPage(api, notice);
api.onModuleEmote?.((name: string) => {
  if (['love', 'surprised', 'proud', 'wink', 'yawn', 'happy', 'annoyed'].includes(name)) bot.triggerEmote(name as any, 2.5);
});
// v0.9.13: a burst of messages (a group, a reconnect) makes one sound, not a long beeping
let lastWhatsappSound = 0;
api.onWhatsappMessage?.(() => {
  if (quotaBlocked || dizzy || busy) return;
  touchCharacter();
  bot.blink();
  bot.triggerEmote('happy', 1.2);
  if (Date.now() - lastWhatsappSound < 4000) return;
  lastWhatsappSound = Date.now();
  Sound.play('pop');
});
api.onModuleReact?.((name: string) => {
  if (quotaBlocked || dizzy) return;
  touchCharacter();
  if (name === 'greet') bot.greet();
  else if (name === 'blink') bot.blink();
  else if (name === 'squash') {
    bot.squash();
    jelly.tap();
  } else if (name === 'slap') {
    bot.slap();
    jelly.tap();
    Sound.play('slap');
  } else if (name === 'dizzy') bot.onDizzy?.();
  else if (name === 'gulp') bot.gulp();
});
settingsCards();
languageUI(api);
// v0.8.0: Genel → Güncellemeler (under the language choice)
updatePage(api, notice);
accountTab(api, notice);
// v1.3.0: file restore points sit next to the access choice, the optional components under General
document.querySelector('.settings-page[data-category=access]')?.append(checkpointsCard(api, notice));
document.querySelector('.settings-page[data-category=general]')?.append(componentsCard(api, notice));
// v0.7.1 SpecialBeta: the workspace (app) window
const panelUI=appWindowUI({
  api,
  notice,
  version: document.querySelector('.version-label')?.textContent?.trim() || '',
});
const linksUI=chatLinks(api,notice);
const aiExtPickerUI = aiExtPicker(api, notice, () => panelUI.openSettings('ai-extensions'));
api.onDrag?.((active: boolean) => setPanelDragging(active));
document.addEventListener('charles-request-side',()=>{
  if(panelUI.isOpen())document.dispatchEvent(new CustomEvent('charles-side-question',{
    detail:{id:steer.currentRoom(),latest:true}
  }));
});
api.onExplorer?.((item:any)=>void attempt(async()=>{
  if(item.error)throw Error(item.error);
  if(item.action==='ask'){
    if(!panelUI.isOpen())await panelUI.enter();
    if(item.room){features.take([]);await switchRoom(item.room);}
    panelUI.showChat();
  }else await api.islandView('shelf');
  if(item.files.length)await api.explorerFiles(item.action,item.files);
}));
settingsPolish();
document.addEventListener('charles-startup-model', (e: any) => {
  startupModel = e.detail;
});
// v0.9.27: the models of the GitHub Copilot plan changed (read again every hour): rebuild the list.
// Rebuilding ends in the model's "change" event; for this one rebuild a notice says what happened to
// the plan, or nothing when it is only the first list of an account (null and '': say nothing).
let modelNotice: string | null = null;
api.onProviderModels?.((v: any) => {
  const chosen = model.value;
  modelNotice = '';
  void populateModels()
    .then(() => {
      if (v?.notify && (!v?.id || v.id === 'copilot')) {
        // one message: the list changed, and what became of a chosen model that left the plan
        const lost = /^copilot:/.test(chosen) && model.value !== chosen;
        modelNotice = lost ? 'GitHub Copilot planındaki modeller değişti; seçili model artık planda yok, Otomatik’e geçildi.' : 'GitHub Copilot planındaki modeller değişti; model listesi güncellendi.';
      }
      // a rebuild that ended early sends no "change": the next real choice gets its usual line
      window.setTimeout(() => (modelNotice = null), 3000);
    })
    .catch(() => (modelNotice = null));
});
api.onPrimary(async (v: any) => {
  defaultModel = v.model;
  await populateModels();
  model.value = v.model;
  model.dispatchEvent(new Event('change'));
});
// v0.7.4: focus frames only during keyboard navigation (see 9-special.css)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' || e.key.startsWith('Arrow')) document.body.classList.add('keyboard-nav');
}, true);
window.addEventListener('pointerdown', () => document.body.classList.remove('keyboard-nav'), true);
// v1.0.0 (CH-532): the first Tab stop leads straight to the message box (shown only on keyboard
// focus, and only where the message box is on screen: 52-v100-dchat.css)
$('skip-to-prompt').onclick = () => prompt.focus();
window.addEventListener('blur', () => document.body.classList.remove('keyboard-nav'));
personalUI(api, notice, attempt, () => {
  touchCharacter();
  bot.triggerEmote('happy', 3);
  Sound.play('finish');
});
// v1.0.3: enhance Language, Access & approvals, Island size, and Color palette selects
enhanceSettingsSelects();

const features = extraUI(api, bot, notice, attempt, switchRoom);
// v1.1.5: track subagents in both modes, but mount their UI only in the workspace panel.
// Island tasks keep running and updating the shared state without adding a visible section.
const subagentsTracker = createSubagentsView(api, syncAgentPets, agentDetail(api));
{
  // v1.1.2: in the app window subagents live in the right-side column (.ws-subagents-pane > #subagents-panel),
  // never above #composer. workspaceUI creates that slot right before this block runs.
  const mountWorkspaceSubagents = () => {
    const rightSlot = document.querySelector<HTMLElement>('.ws-subagents-pane #subagents-panel');
    if (rightSlot) {
      subagentsTracker.mountPanel(rightSlot);
      return;
    }
    // Never mount into the island, even during a mode change.
  };
  mountWorkspaceSubagents();
  setTimeout(mountWorkspaceSubagents, 300);
  api.onSubagents?.(() => {
    mountWorkspaceSubagents();
  });
}
// v0.9.26: the picture card and the big view speak the interface language
setImageText(t, (n) => percent(n));
// v0.9.26: the big picture view's Sohbete ekle / Görseli kopyala / Bir kopyasını indir
setPreviewActions({
  attach: async (dataUrl, name) => {
    const item = await api.imageAttach(dataUrl, name);
    await features.addFiles([item]);
    return true;
  },
  copy: (dataUrl) => api.imageCopy(dataUrl),
  save: (dataUrl, name) => api.imageSave(dataUrl, name),
});
document.addEventListener('charles-attachments', () => controls());
function applyExpanded(value: boolean) {
  expanded = value;
  document.body.classList.toggle('compact', !value);
  cancelHover();
  hovering = false;
  if (cursorPosition) onCursor(cursorPosition);
}
api.onExpanded(applyExpanded);
// v0.9.15: the big view belongs to the chat; left open it stayed squeezed inside the closed island
api.onExpanded((value: boolean) => {
  if (!value) closeLightbox();
});
api.onView?.((view: string) => {
  if (view !== 'chat') closeLightbox();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    void attempt(() => api.expand(false));
  }
});
$<HTMLInputElement>('auto-start').onchange = () =>
  attempt(async () => {
    const el = $<HTMLInputElement>('auto-start');
    el.checked = await api.autoStart(el.checked);
  });
$('toggle').onpointerdown = (e) => {
  if (e.button === 0) void attempt(() => api.expand(!expanded));
};
$('toggle').onclick = (e) => {
  if (e.detail === 0) void attempt(() => api.expand(!expanded));
};
$('collapse').onclick = () => attempt(() => api.expand(false));
// v0.7.3: × closes the big panel back to the island (it used to quit Charles, which looked
// like the island never came back). Quitting: Shift + ×, or the tray icon → Çıkış.
$('quit').onclick = (e: MouseEvent) =>
  attempt(() => (e.shiftKey ? api.quit() : document.body.classList.contains('workspace') ? api.workspace(false) : api.expand(false)));
$('connect').onclick = () =>
  attempt(async () => {
    notice('Codex bağlantısı kuruluyor…');
    $<HTMLButtonElement>('connect').disabled = true;
    try {
      const a = await api.connect();
      ready = true;
      account(a);
      notice(a.signedIn ? '' : 'ChatGPT ile giriş düğmesine tıkla.');
    } finally {
      controls();
    }
  });
// v0.7.0: Settings → Account → GPT → "Bağlantıyı kontrol et"
document.getElementById('gpt-check')?.addEventListener('click', () =>
  attempt(async () => {
    const button = $<HTMLButtonElement>('gpt-check');
    button.disabled = true;
    try {
      const a = await api.connect();
      ready = true;
      account(a);
      notice(a.signedIn ? 'ChatGPT bağlı · ' + (a.plan || 'hesap hazır') : 'ChatGPT ile giriş düğmesine tıkla.');
    } finally {
      button.disabled = false;
      controls();
    }
  }),
);
$('login').onclick = () =>
  attempt(async () => {
    await api.login();
    notice('Tarayıcıda ChatGPT girişini tamamla.');
  });
$('folder').onclick = () =>
  attempt(async () => {
    const next = await api.chooseFolder();
    if (next && next !== cwd) {
      ++roomToken;
      steer.clear();
      cwd = next;
      $('folder-name').textContent = cwd!;
      clearConversation();
    }
    controls();
  });
function clearConversation() {
  resetSlices();
  document.dispatchEvent(new CustomEvent('charles-conversation-reset'));
  void voice.stop();
  userOrdinal = 0;
  feed.replaceChildren();
  messages.clear();
  streaming.clear();
  splitAt.clear();
  steps.clear();
  row(
    mode.value === 'chat'
      ? 'Yeni sohbet. Ne konuşalım?'
      : 'Yeni sohbet. Seçili proje üzerinden başlayabiliriz.',
  );
}
mode.onchange = () =>
  attempt(async () => {
    await switchRoom(await api.newChat({ mode: mode.value }));
    controls();
  });
$('new-chat').onclick = () =>
  attempt(async () => {
    await switchRoom(await api.newChat());
    activityState.reset();
    state('idle', 'Yeni sohbet hazır.');
  });
// v1.0.1: no "Sonraki mesaj: …" line about the next message's model any more (the owner's call):
// the model picker below already shows the chosen model
model.onchange = () =>
  attempt(async () => {
    defaultModel = await api.defaultModel(model.value);
    const said = modelNotice;
    modelNotice = null;
    if (said) notice(said);
  });
$('stop').onclick = () => attempt(() => api.interrupt());
document.querySelectorAll<HTMLButtonElement>('[data-prompt]').forEach(
  (b) =>
    (b.onclick = () => {
      prompt.value = b.dataset.prompt!;
      prompt.focus();
    }),
);
// v0.6.5: a question from the AI (any provider) becomes a card with answer buttons; the
// answer goes out as the user's next message.
setQuestionHandler((element, questions) => {
  const card = questionCard(
    questions,
    (text) => {
      // While another answer is running this goes out as an extra instruction (steer).
      prompt.value = text;
      ($('composer') as HTMLFormElement).requestSubmit();
    },
    t,
  );
  // Only the newest message's questions can still be answered.
  const last = [...feed.querySelectorAll('.message')].at(-1);
  if (last !== element) {
    card.classList.add('answered', 'expired');
    for (const b of card.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button,input'))
      b.disabled = true;
  } else if (!replaying) {
    state('question', 'Yanıtını bekliyorum');
    Sound.play('question');
  }
  return card;
});
/**
 * v0.9.19: everything that sends a message comes through here. `out` is a message that does not
 * come from the box (an edited bubble, a button on the content card): the box and its draft are
 * left alone then. Resolves true once the chat accepted the message; what happens to the answer
 * after that is the chat's business, and it can be retried there.
 */
type Outgoing = { text: string; attachments?: { id?: string; name: string; kind?: string; thumbnail?: string }[]; steer?: boolean };
let awaitingFiles: number | null = null;
async function sendMessage(out?: Outgoing): Promise<boolean> {
  {
    if (!out) {
      const now = steerNow;
      steerNow = false;
      if (awaitingFiles === roomToken) return false;
      if (features.preparing()) {
        const owner = roomToken;
        awaitingFiles = owner;
        try {
          while (features.preparing()) await features.preparing();
        } finally {
          if (awaitingFiles === owner) awaitingFiles = null;
        }
        if (owner !== roomToken) return false;
      }
      // v0.7.0: while the AI is working, a message is an extra instruction (see chat/steer.ts);
      // v1.1.0: it is queued for after the answer, Ctrl+Enter sends it at once
      if (busy && !demo && !voice.active() && (prompt.value.trim() || boxHasFiles())) {
        await steer.send(prompt.value, features.take(sendingFiles), now);
        return false;
      }
    }
    if (busy || demo || voice.active()) return false;
    const owner = roomToken;
    const text = out ? out.text : prompt.value.trim();
    // v0.9.25: files alone can be sent (the Send button was enabled but did nothing, CH-109)
    if (!text && !(out?.attachments?.length || (!out && boxHasFiles()))) return false;
    const own = out?.attachments;
    if (!own) await dropped.ensure();
    if (owner !== roomToken) return false;
    const sentIds: string[] = own ? own.map((a) => a.id!) : features.ids();
    const hasDocument = own ? own.some((a) => ['pdf', 'docx', 'presentation'].includes(String(a.kind))) : features.hasDocument();
    // Any new message closes the AI's open question cards.
    for (const c of feed.querySelectorAll<HTMLElement>('.ai-questions:not(.answered)')) {
      c.classList.add('answered');
      for (const b of c.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button,input'))
        b.disabled = true;
    }
    // A short answer ("evet", "hayır", "sadece hatırlat") to Charles' open question
    // (calendar / quota) is answered by Charles himself, with the question as context.
    if (!out && !features.hasDocument() && !$('composer').dataset.task) {
      const reply = await proposals.typed(text).catch(() => null);
      if (owner !== roomToken) return false;
      if (reply !== null) {
        prompt.value = '';
        if (reply) {
          row(text, 'user');
          updateMarkdown(row('', 'agent'), reply, true);
        }
        state('finished', 'Tamamlandı');
        return true;
      }
    }
    readingDocument =
      hasDocument ||
      (documentContext && /belge|pdf|word|metin|rapor|bunu|bu |sayfa|devam/i.test(text));
    documentContext = documentContext || hasDocument;
    const sentPreviews = own || features.previews();
    // v1.0.3: clear sent attachments from the composer immediately on submit (so long subagent or
    // audio turns never leave already-sent files sitting in #attachments), restoring on send error.
    const takenFiles = !own ? features.take([]) : [];
    ++queueTurn;
    voice.begin();
    busy = true;
    dispatching = true;
    sendingFiles = sentIds;
    turnModel = model.value;
    turnMode = mode.value;
    controls();
    notice('');
    const sentRow = markSteer(row(text, 'user', sentPreviews), Boolean(out?.steer));
    if (!out) prompt.value = '';
    state('thinking', readingDocument ? 'Belgeyi okuyorum…' : 'Düşünüyorum…');
    reactToText(text);
    try {
      const result = await api.send({
        roomId: steer.currentRoom(),
        prompt: text,
        task: out ? '' : $('composer').dataset.task || '',
        model: model.value || null,
        // v0.9.6: the level the effort panel picked ('' = Otomatik). It rides beside the model
        // id — a provider that spells the level in the id sends both consistently.
        effort: model.selectedOptions[0]?.dataset.effort || '',
        mode: mode.value,
        attachments: sentIds,
        hasDocument,
        ...(out?.steer ? { steer: true } : {}),
      });
      if (owner !== roomToken) return true;
      if (!own) features.removeMany(sentIds);
      tooLong(result?.cut);
      // v1.0.0: web search / research is off for a turn that carries outside content (main.cjs)
      if (result?.webOff && !result?.cut?.length)
        notice(t('Dışarıdan gelen içerik eklendiği için web araması bu mesajda kapalı.'));
      // v1.3.0: the team ran, but some of what it names was not there (a subagent, a folder, a file)
      if (result?.teamWarnings?.length) notice(result.teamWarnings.map((w: string) => t(w)).join('\n'));
      // v0.9.19: handed to the chat: the card of the content that went with it has done its job
      dropped.sent(sentIds);
      if (!out) {
        $('composer').dataset.task = '';
        $('composer-task').hidden = true;
      }
      if (result?.localAction) {
        updateMarkdown(row('', 'agent local-answer'), result.message, true);
        if (result.search) {
          const results = document.createElement('div');
          feed.append(results);
          additions.renderSearch(result.search, results);
        }
        voice.local(result.message);
        busy = false;
        controls();
        state('finished', 'Tamamlandı');
        scheduleQueue(300);
      }
      return true;
    } catch (e) {
      if (owner !== roomToken) return false;
      busy = false;
      if (!out) {
        prompt.value = [text, prompt.value].filter(Boolean).join('\n\n');
        steer.restoreDraft();
      }
      controls();
      if (takenFiles.length) features.putBack(takenFiles);
      // the row drawn for it above was not accepted; text and attachments are back in the box
      sentRow.remove();
      userOrdinal--;
      throw e;
    } finally {
      if (owner === roomToken) {
        dispatching = false;
        sendingFiles = [];
        void steer.started();
        controls();
      }
    }
  }
}
$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  void attempt(async () => {
    await sendMessage();
  });
});
// v0.9.19: the message goes out, and an error stays on screen; false: it did not go
async function sendQuietly(out: Outgoing) {
  let accepted = false;
  await attempt(async () => {
    accepted = await sendMessage(out);
  });
  return accepted;
}
const editor = messageEditor({
  api,
  feed,
  notice,
  blocked: () => (busy || dispatching ? 'Önce çalışan işi durdur.' : voice.active() ? 'Önce sesli görüşmeyi bitir.' : ''),
  // Saved means: the chat branched and took the edited message. Until then nothing has changed, and
  // if the message is refused, the branch made for it goes away again.
  save: async (index, text, attachments) => {
    const r = await api.editMessage(index);
    await switchRoom(r.room);
    if (await sendQuietly({ text, attachments })) return true;
    const message = $('notice').textContent || '';
    await switchRoom(await api.editUndo(r.room.id, r.from));
    const el = feed.querySelector<HTMLElement>('.message.user[data-user-index="' + index + '"]');
    if (el) await editor.start(el, r.text, text, message);
    else {
      // an old message that is no longer drawn: the text waits in the box instead of being lost
      prompt.value = prompt.value.trim() ? prompt.value + '\n\n' + text : text;
      notice(message);
    }
    return false;
  },
});
// A click on an important-mail bubble: the mail arrives as a text attachment and
// Charles is asked to explain it, exactly as if the user had typed the request.
api.onMailExplain((request: any) =>
  attempt(async () => {
    if (voice.active()) {
      notice('Sesli görüşme açıkken e-posta açılamaz. Görüşme bitince tekrar dene.');
      return;
    }
    if (dispatching) {
      notice('Bir mesaj gönderiliyor; birkaç saniye sonra e-postayı tekrar aç.');
      return;
    }
    const draft = prompt.value;
    if (busy || feed.querySelector('.message')) {
      features.clear();
      await switchRoom(await api.sessionNew());
      mode.value = 'chat';
      controls();
    }
    features.clear();
    await features.addFiles(request.items || []);
    prompt.value = request.prompt;
    ($('composer') as HTMLFormElement).requestSubmit();
    if (draft.trim() && draft !== request.prompt) {
      const started = Date.now();
      const wait = window.setInterval(() => {
        if (prompt.value === '' || Date.now() - started > 15000) {
          window.clearInterval(wait);
          if (prompt.value === '') prompt.value = draft;
        }
      }, 100);
    }
  }),
);
// v0.9.18: attachments Charles made (release notes) go out like a message the user asked for
async function explainFiles(items: any[], text: string) {
  if (voice.active()) throw Error('Önce sesli görüşmeyi bitir.');
  if (busy || dispatching) throw Error('Önce çalışan iş bitsin.');
  features.clear();
  if (feed.querySelector('.message')) {
    await switchRoom(await api.sessionNew());
    mode.value = 'chat';
    controls();
  }
  await features.addFiles(items);
  prompt.value = text;
  ($('composer') as HTMLFormElement).requestSubmit();
}
releaseNotes({ api, notice, explain: explainFiles });
profileSyncPrompt({ api, notice });
// v0.9.18: Charles dropped on a page, a document or a mail (chat/content-context.ts)
const dropped = contentContext({
  api,
  notice,
  features,
  model,
  blocked: () => (busy || dispatching ? 'Önce çalışan iş bitsin.' : voice.active() ? 'Önce sesli görüşmeyi bitir.' : ''),
  submit: (text) => sendQuietly({ text }),
});
api.onContentReading?.((on: boolean) => {
  if (busy) return;
  if (on) state('searching', 'İçeriği okuyorum…');
  else state('idle', 'Hazırım.');
});
// v0.9.18: the right-click menu; "Charles'a sor" only puts the quote in the box, nothing is sent
contextMenu({
  api,
  notice,
  ask: (text, code) =>
    void attempt(async () => {
      if (!document.body.classList.contains('workspace')) await api.islandView('chat');
      const before = prompt.value.replace(/\s+$/, '');
      prompt.value = (before ? before + '\n\n' : '') + quoteFor(text, code);
      prompt.dispatchEvent(new Event('input', { bubbles: true }));
      prompt.focus();
      prompt.selectionStart = prompt.selectionEnd = prompt.value.length;
      prompt.scrollTop = prompt.scrollHeight;
    }),
});
// Steering: extra instructions while the AI works (Enter or Ctrl+Enter).
function markSteer(el: HTMLElement, on = true) {
  if (!on) return el;
  el.classList.add('steer');
  return el;
}
document.addEventListener('charles-language', () => controls());
const steer = steerUI({
  api,
  composer: $('composer'),
  bar: $('composer-bar'),
  prompt,
  external: () => /^(gemini|cursor|abacus|evren|copilot|local)$/.test(modelProviderOf(turnModel || model.value || '')),
  shown: (text, files) => {
    markSteer(row(text, 'user', files));
    splitAfterSteer();
    stickToBottom(feed, true);
    dropped.sent(files.map((f) => f.id));
  },
  restore: (files) => features.putBack(files),
  tooLong,
  notice,
  t,
  running: () => busy && !dispatching,
  interrupt: async (opts) => {
    const accepted = await api.interrupt({ ...opts, roomId: steer.currentRoom() });
    if (accepted === false) throw Error(t('Bu yanıt tamamlanmak üzere; mesaj sıraya alınır.'));
  },
  onTurnEnded: () => {
    if (lastTurnStatus === 'completed') scheduleQueue(0);
    else steer.restoreDraft();
  },
});
// Keep a delayed completion tied to its original room and leave any new draft intact.
function scheduleQueue(delay: number) {
  if (!steer.size()) return;
  const owner = roomToken;
  const ownerRoom = steer.currentRoom();
  const turn = queueTurn;
  window.setTimeout(async () => {
    if (owner !== roomToken || busy || turn !== queueTurn) return;
    if (dispatching) return scheduleQueue(100);
    if (requests.size || voice.active()) return steer.restoreDraft();
    const held = steer.next();
    if (!held) return;
    const ok = await sendQuietly({ text: held.text, attachments: held.files, steer: Boolean(held.steer) });
    if (!ok) {
      if (owner === roomToken) steer.restoreDraft(held);
      else steer.parkBack(ownerRoom, held);
    }
  }, delay);
}
prompt.addEventListener('input', () => controls());
prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.ctrlKey && !e.isComposing) {
    e.preventDefault();
    // v1.1.0: while Charles works, Ctrl+Enter sends the message at once instead of queueing it
    steerNow = true;
    ($('composer') as HTMLFormElement).requestSubmit();
    steerNow = false;
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    ($('composer') as HTMLFormElement).requestSubmit();
  }
});
// v1.1.0: a formula in the box is drawn as a formula (chat/prompt-math.ts)
promptMath(prompt, $('composer'));
void attempt(async () => {
  const b = await api.boot();
  // A model chosen in Ayarlar → Varsayılan model wins at start; otherwise the last used one.
  startupModel = typeof b.extras.startupModel === 'string' ? b.extras.startupModel : null;
  defaultModel = startupModel ?? (b.extras.defaultModel || '');
  steer.switchTo(b.room?.id || '');
  cwd = b.cwd;
  mode.value = b.room?.mode || 'chat';
  focusUntil = Math.max(
    0,
    ...b.personal.reminders
      .filter((r: any) => r.kind === 'focus' && r.status === 'active')
      .map((r: any) => r.due),
  );
  demo = b.demo;
  features.init(b.extras, b.displays, b.sessions);
  applyExpanded(b.expanded);
  $<HTMLInputElement>('auto-start').checked = b.autoStart;
  if (cwd) $('folder-name').textContent = cwd;
  controls();
  // v1.0.3: always bind the subagent tracker to the active boot room (including a fresh empty
  // chat after reboot) so previous chats' subagents never appear in a new chat.
  // v1.0.4: the boot chat is made in this run, so tasks read back from disk are never its own
  // (room ids are also no longer handed out twice: app/ai/sessions.cjs).
  linksUI.switchTo(b.room || {});
  aiExtPickerUI.switchTo(b.room || {});
  subagentsTracker.setRoom(b.room?.id || null, { newThisRun: !!b.room?.newThisRun });
  if (b.room?.events?.length) {
    await switchRoom(b.room);
  }
  if (demo) {
    notice('TASARIM ÖNİZLEMESİ · Hesabına bağlanmaz, kod çalıştırmaz.');
    state('idle', 'Merhaba, ben Charles.');
    $('account').textContent = 'Önizleme';
  } else {
    try {
      const a = await api.connect();
      ready = true;
      account(a);
    } catch (e: any) {
      notice(e?.message || 'Codex bağlantısı kurulamadı.');
    }
    await populateModels().catch(() => {});
    const requested = b.room?.model || startupModel || defaultModel;
    if (requested && [...model.options].some((o) => o.value === requested)) {
      model.value = requested;
      model.dispatchEvent(new Event('change'));
    }
    controls();
    if (!signedIn && ![...model.options].some((o) => o.value)) {
      notice('Sohbete başlamak için ChatGPT ile giriş yap.');
    }
  }
  if (b.recoveryWarnings?.length) notice(b.recoveryWarnings.join(' '));
  // v0.6.2: first start after a fresh install → Slime introduces itself.
  if (b.onboarding && !demo) setTimeout(() => tour.start(), 900);
});

const tour = onboardingUI(api, bot, notice);
// v0.5.3: Charles asks things in the chat by himself (calendar dates, low quota).
const proposals = proposalsUI({
  quotaCard,
  quotaActions: (card, bar, buttons) => quotaActions(card, bar, buttons, closeQuota),
  api,
  row,
  notice,
  ask: () => {
    if (!busy && !requests.size && !quotaBlocked) state('question', 'Bir sorum var');
  },
  settle: () => {
    if (desiredState === 'question' && !requests.size) state('idle', 'Hazırım.');
  },
});
// Kota bekçisi: under 10 % left → suggest another connected provider's model.
const quotaProvider = (v: string) => modelProviderOf(v);
function onLowQuota(q: LowQuota) {
  return confirmLowQuota(q).then((low) => {
    if (!low) return false;
    // v0.7.2: the model list may not be filled yet (or a refresh failed): read it first, so the
    // other connected AIs are offered instead of "no other AI".
    if ([...model.options].filter((o) => o.value).length === 0)
      void populateModels()
        .catch(() => {})
        .then(() => lowQuota(q));
    else lowQuota(q);
    return true;
  });
}
/** v0.9.26: one fresh reading; the windows of this event that are really still low, with their values now. */
async function confirmLowQuota(q: LowQuota) {
  try {
    const v = await api.usageRead(true, q.provider);
    publishUsage(q.provider, v);
    if (v?.paid) return false;
    // This second reading failed: the one that raised the notice was good, and it warns only once.
    if (v?.unavailable || v?.stale) return true;
    const now = Date.now();
    const still: LowWindow[] = [];
    for (const low of q.windows) {
      const w = v?.[low.window];
      if (typeof w?.remaining !== 'number' || w.remaining >= LOW_QUOTA) continue;
      if (w.resetsAt && w.resetsAt * 1000 <= now) continue;
      still.push({ window: low.window, remaining: w.remaining, resetsAt: w.resetsAt ?? null });
    }
    q.windows = still;
    return still.length > 0;
  } catch {
    return true;
  }
}
function lowQuota(q: LowQuota) {
  const seen = new Set<string>([q.provider]);
  const alternatives: HTMLOptionElement[] = [];
  for (const o of Array.from(model.options)) {
    const p = quotaProvider(o.value);
    if (o.disabled || !o.value || o.dataset.provider === 'charles' || seen.has(p)) continue;
    seen.add(p);
    alternatives.push(o);
  }
  const text = lowQuotaText(q, alternatives.length).split('\n\n').slice(0,2).join('\n\n');
  const named = (o: HTMLOptionElement) => o.textContent || o.value;
  proposals.local(text, [
    ...alternatives.slice(0, 3).map((o, i) => ({
      id: o.value,
      short: named(o), provider: quotaProvider(o.value),
      label: t('{model} modeline geç').replace('{model}', named(o)),
      primary: i === 0,
      run: () => {
        if (busy) throw Error(t('Önce çalışan iş bitsin, sonra geçebilirim.'));
        model.value = o.value;
        model.dispatchEvent(new Event('change', { bubbles: true }));
        return t('{model} seçildi').replace('{model}', named(o));
      },
    })),
    ...(feed.querySelector('.message.user') ? [{ id: 'handoff', label: t('İşi aktar'), busy: t('Hazırlanıyor…'), keep: true, run: handOff }] : []),
    { id: 'stay', label: t(alternatives.length ? 'Aynı modelle devam' : 'Tamam'), run: () => closeQuota(q.provider) },
  ], q);
  // one card for the whole event (its id has no window in it: a second card would replace it)
  lowBubbles.set(q.provider, q);
  void api.charlesBubble(quotaBubble(q)).catch(() => {});
}
/**
 * v1.2.4: "İşi aktar": the AI of this chat writes what was asked for, what is done and what is left as a
 * prompt, and it is put into the message box (in front of a draft). The user picks another model and sends it.
 */
async function handOff() {
  const owner = roomToken;
  const id = steer.currentRoom();
  const r = await api.chatHandoff(id, (busy && turnModel) || model.value || turnModel || null);
  const text = String(r?.text || '').trim();
  if (!text) throw Error(t('Aktarım metni hazırlanamadı.'));
  if (owner !== roomToken || steer.currentRoom() !== id) {
    // the user went on to another chat meanwhile: its box is not touched
    await api.copy(text);
    notice(t('Aktarım metni hazır. Sohbet değiştiği için panoya kopyalandı.'));
    return t('Aktarım metni panoya kopyalandı.');
  }
  const draft = prompt.value.trim();
  const limit = prompt.maxLength > 0 ? prompt.maxLength : Infinity;
  prompt.value = (draft && draft.length + text.length + 2 <= limit ? text + '\n\n' + draft : draft ? draft : text).slice(0, limit);
  if (draft && draft.length + text.length + 2 > limit) {
    await api.copy(text);
    return t('Aktarım metni panoya kopyalandı.');
  }
  prompt.dispatchEvent(new Event('input', { bubbles: true }));
  prompt.focus({ preventScroll: true });
  prompt.selectionStart = prompt.selectionEnd = 0;
  prompt.scrollTop = 0;
  return t(
    r.by === 'ai'
      ? 'Aktarım metni mesaj kutusunda. Modeli değiştirip gönder.'
      : 'Yapay zekâ yanıt veremediği için metni Charles sohbet geçmişinden hazırladı. Mesaj kutusunda; modeli değiştirip gönder.',
  );
}
/** v1.2.4: the notice has been answered: it leaves the chat, its history and the small bubble. */
function closeQuota(provider: string) {
  closeQuotaCards(provider);
  lowBubbles.delete(provider);
  void api.charlesBubble({ id: 'quota|' + provider, done: true }).catch(() => {});
  void api.quotaClosed(provider, steer.currentRoom()).catch((e: Error) => notice(e.message));
  prompt.focus({ preventScroll: true }); // the pressed button is gone
  return '';
}
const lowBubbles = new Map<string, LowQuota>();
const quotaBubble = (q: LowQuota) => ({
  id: 'quota|' + q.provider,
  title: t('{name} kotası azaldı').replace('{name}', q.name),
  reason: q.windows
    .map((w) => t(w.window === 'fiveHour' ? '5 saat' : 'Haftalık') + ': ' + t('{pct} kaldı').replace('{pct}', percent(Math.round(w.remaining))))
    .join(' · '),
});
// v1.2.3: the notice's own values follow every new reading (they used to stay at the value of the
// moment it was written), in the chat (quotaLive) and in the bubble while it is on screen.
quotaLive(api);
onUsage((provider, value) => {
  const q = lowBubbles.get(provider);
  if (!q) return;
  const before = quotaBubble(q).reason;
  const windows = q.windows.flatMap((w) => {
    const n = windowNow(w, value);
    return n.renewed ? [] : [{ ...w, remaining: n.remaining, resetsAt: n.resetsAt }];
  });
  if (!windows.length) {
    lowBubbles.delete(provider);
    void api.charlesBubble({ id: 'quota|' + provider, done: true }).catch(() => {});
    return;
  }
  const next = { ...q, windows };
  lowBubbles.set(provider, next);
  if (quotaBubble(next).reason !== before) void api.charlesBubble({ ...quotaBubble(next), update: true }).catch(() => {});
});
// Sistem nöbetçisi: the main process saw CPU / RAM / disk under pressure → Slime sweats.
let sweatTimer: ReturnType<typeof setInterval> | undefined;
api.onSweat((w: any) => {
  const started = Date.now();
  bot.sweat = 1;
  clearInterval(sweatTimer);
  sweatTimer = setInterval(() => {
    if (Date.now() - started < 12000) return;
    bot.sweat = Math.max(0, bot.sweat - 0.04);
    if (bot.sweat <= 0) clearInterval(sweatTimer);
  }, 100);
  if (!dizzy) $('status').textContent = String(w?.text || 'Bilgisayar zorlanıyor');
  notice(String(w?.text || ''));
});

quota = usageUI(
  api,
  (value, celebrate = true) => {
    const changed = quotaBlocked !== value;
    quotaBlocked = value;
    document.body.classList.toggle('quota-blocked', !!value);
    if (value) state('ratelimit', 'Kullanım limitine ulaşıldı');
    else if (changed || desiredState === 'ratelimit') {
      state(busy ? 'thinking' : 'idle', busy ? 'Düşünüyorum…' : 'Hazırım.');
      if (changed && celebrate) {
        bot.triggerEmote('proud', 2.8);
        document.body.dataset.quotaCelebration = String(Date.now());
      }
    }
  },
  onLowQuota,
  (provider) => ({ id: steer.currentRoom(), working: busy && quotaProvider(turnModel || model.value) === provider }),
);
islandShelf({ api, notice, attempt, whatsappSettings: () => {
  panelUI.openSettings('connections');
  // the dialog and its page open a moment later (workspace.ts openSettings, extras.ts): scroll once
  // the card is on screen, not in the next frame, when it was still hidden and nothing moved
  const until = Date.now() + 3000;
  const show = () => {
    const card = document.querySelector<HTMLElement>('.plugin-card[data-plugin=whatsapp]');
    if (card?.offsetParent) card.scrollIntoView({ block: 'center' });
    else if (Date.now() < until) window.setTimeout(show, 50);
  };
  window.setTimeout(show, 50);
} });
// v1.3.3: a Windows file picker opened from the WhatsApp panel takes the focus; the island folded behind
// it and the chosen file had no chat left to go to. The shelf is held until the picker is closed.
const waPicker = (e: Event) =>
  e.target instanceof HTMLInputElement && e.target.type === 'file' && !!e.target.closest('.wp-root');
const waHold = (on: boolean) => void Promise.resolve(api.shelfHold?.(on)).catch(() => {});
document.addEventListener('click', (e) => waPicker(e) && waHold(true), true);
for (const type of ['change', 'cancel']) document.addEventListener(type, (e) => waPicker(e) && waHold(false), true);
