// v0.7.0: extra instructions while the AI is still working.
// v1.1.0: as in the Claude Code, Codex and Antigravity apps. A message written while Charles works
// goes into a short queue right above the message box (Enter) and is sent when the answer is done.
// Each queued row has "Hemen gönder" (send it now), edit (back into the box) and remove.
//  • GPT (Codex) and Claude take "Hemen gönder" inside the running turn (turn/steer), without stopping it;
//  • Gemini, Cursor and the others answer in one go: "Hemen gönder" stops the answer and
//    sends the message right away.
// Ctrl+Enter in the box is "Hemen gönder" for what is typed. Files and photos in the box go with the
// message; a queued message keeps them and they return to the box when it goes out or is edited.

import { icon } from '../workspace/icons';

export type SteerFile = { id: string; name: string; kind?: string; thumbnail?: string };
type Held = { text: string; files: SteerFile[] };

export type SteerDeps = {
  api: any;
  composer: HTMLElement;
  bar: HTMLElement;
  prompt: HTMLTextAreaElement;
  external: () => boolean;
  shown: (text: string, files: SteerFile[]) => void; // adds the user's extra instruction to the chat
  /** Puts files back in the message box. */
  restore: (files: SteerFile[]) => void;
  /** Files whose text did not fully fit. */
  tooLong?: (names?: string[]) => void;
  notice: (s: string) => void;
  t: (s: string) => string;
  /** Is an answer running right now (for "Hemen gönder")? */
  running?: () => boolean;
  /** Stops the running answer. */
  interrupt?: (opts?: { steer?: boolean }) => Promise<void>;
  /** Called if a GPT mid-turn steer fails because the turn just ended. */
  onTurnEnded?: () => void;
};

export function steerUI(d: SteerDeps) {
  const box = document.createElement('div');
  box.id = 'steer-queue';
  box.className = 'steer-queue';
  box.hidden = true;
  box.setAttribute('aria-live', 'polite');
  box.setAttribute('aria-label', 'Sıradaki mesajlar');
  d.composer.insertBefore(box, d.bar);
  const parked = new Map<string, Held[]>();
  const paused = new WeakMap<Held[], { priority: Held; interjecting: boolean }>();
  let room = '';
  let queue: Held[] = [];
  let priority: Held | undefined;
  const pending = new Map<string, Held>();
  const steering = () => pending.has(room);
  // A Ctrl+Enter during turn startup or another RPC must keep its immediate intent.
  const immediate = new WeakSet<Held>();
  function flushImmediate() {
    if (steering() || interjecting || !d.running?.()) return;
    const i = queue.findIndex(item => immediate.has(item));
    if (i >= 0) void sendNow(i);
  }
  function switchTo(id: string) {
    if (id !== room) {
      if (queue.length) {
        parked.set(room, queue);
        if (priority) paused.set(queue, { priority, interjecting });
      }
      queue = parked.get(id) || [];
      parked.delete(id);
      room = id;
      const saved = paused.get(queue);
      paused.delete(queue);
      interjecting = !!saved?.interjecting;
      priority = saved?.priority;
    }
    paint();
  }
  const together = () => {
    const items = queue.splice(0);
    return { text: items.map((i) => i.text).join('\n\n'), files: items.flatMap((i) => i.files) };
  };
  let interjecting = false;
  const button = (cls: string, label: string, content: Node | string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.setAttribute('aria-label', label);
    b.append(content);
    return b;
  };

  function paint() {
    box.replaceChildren();
    const inFlight = pending.get(room);
    box.hidden = !queue.length && !inFlight;
    if (box.hidden) return;
    const head = document.createElement('div');
    head.className = 'steer-head';
    head.textContent = d.t(inFlight ? 'Gönderiliyor…' : 'Sıradaki mesajlar');
    box.append(head);
    const rows = inFlight ? [inFlight, ...queue] : queue;
    rows.forEach(({ text, files }, index) => {
      const i = index - (inFlight ? 1 : 0);
      const item = document.createElement('div');
      item.className = 'steer-item';
      const body = document.createElement('span');
      body.className = 'steer-text';
      body.setAttribute('translate', 'no');
      body.textContent = text;
      for (const file of files.filter(f => f.thumbnail).slice(0, 3)) {
        if (!/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(file.thumbnail!)) continue;
        const image = document.createElement('img');
        image.className = 'steer-thumb';
        image.src = file.thumbnail!;
        image.alt = file.name;
        item.append(image);
      }
      item.append(body);
      item.title = text;
      // the number of files with the file icon
      if (files.length) {
        const count = document.createElement('span');
        count.className = 'steer-files';
        count.append(icon('file'), String(files.length));
        count.setAttribute('aria-label', d.t('{n} dosya').replace('{n}', String(files.length)));
        item.append(count);
      }
      if (i < 0 || (interjecting && rows[index] === priority)) {
        item.setAttribute('aria-busy', 'true');
        box.append(item);
        return;
      }
      if (d.running?.() && !interjecting && !steering()) {
        const now = button('steer-now', d.t('Hemen gönder'), d.t('Hemen gönder'));
        now.setAttribute('aria-description', d.t(d.external() ? 'Yanıtı durdur ve bunu hemen gönder' : 'Yanıtı beklemeden şimdi gönder'));
        now.onclick = () => {
          now.disabled = true;
          void sendNow(i);
        };
        item.append(now);
      }
      const edit = button('steer-icon', d.t('Düzenle'), icon('pencil'));
      edit.onclick = () => {
        queue.splice(i, 1);
        d.prompt.value = d.prompt.value ? d.prompt.value + '\n' + text : text;
        d.prompt.dispatchEvent(new Event('input'));
        if (files.length) d.restore(files);
        d.prompt.focus();
        paint();
      };
      const remove = button('steer-icon', d.t('Sıradan çıkar'), icon('x'));
      remove.onclick = () => {
        queue.splice(i, 1);
        paint();
      };
      item.append(edit, remove);
      box.append(item);
    });
  }

  // Providers without a live input stream hand the turn to this exact queued row.
  async function interject(held: Held) {
    const owner = queue;
    priority = held;
    interjecting = true;
    paint();
    try {
      await d.interrupt!({ steer: true });
    } catch (e) {
      if (owner !== queue) { paused.delete(owner); return; }
      if (priority !== held) return;
      priority = undefined;
      interjecting = false;
      d.notice((e as Error).message);
    }
    if (owner === queue) paint();
  }

  /** "Hemen gönder" on the queued message at `i`. */
  async function sendNow(i: number) {
    const held = queue[i];
    if (!held || interjecting || steering()) return;
    immediate.delete(held);
    const owner = queue;
    const ownerId = room;
    if (!d.running?.()) return paint();
    if (!d.external()) {
      pending.set(ownerId, held);
      queue.splice(i, 1);
      paint();
      try {
        const result = await d.api.steer(held.text, held.files.map(f => f.id), ownerId);
        if (pending.get(ownerId) !== held) return;
        pending.delete(ownerId);
        // The backend recorded this instruction in the original room. A rendering
        // failure must never requeue an already delivered message.
        if (ownerId !== room) return;
        try {
          d.shown(held.text, held.files);
          d.tooLong?.(result?.cut);
        } catch (err) {
          d.notice((err as Error).message);
        } finally { paint(); }
      } catch (error) {
        if (pending.get(ownerId) !== held) return;
        pending.delete(ownerId);
        const target = ownerId === room ? queue : parked.get(ownerId) || owner;
        target.splice(Math.min(i, target.length), 0, held);
        if (ownerId !== room) {
          parked.set(ownerId, target);
          return;
        }
        paint();
        if (!d.running?.()) {
          if (d.onTurnEnded) d.onTurnEnded();
          else restoreDraft();
        } else if (d.interrupt && /çalışırken ek talimat alamaz/i.test(String((error as Error)?.message || ''))) {
          await interject(held);
        } else {
          paint();
          d.notice((error as Error).message);
        }
      } finally {
        if (ownerId === room) flushImmediate();
      }
      return;
    }
    await interject(held);
  }

  /** A message written while an answer runs: queued; `now` (Ctrl+Enter) sends it at once. */
  async function send(text: string, files: SteerFile[] = [], now = false) {
    text = text.trim() || (files.length ? d.t('Eklediğim dosyalara da bak.') : '');
    if (!text) return;
    d.prompt.value = '';
    d.prompt.dispatchEvent(new Event('input'));
    const item = { text, files };
    queue.push(item);
    if (now && !steering() && !interjecting && d.running?.()) await sendNow(queue.length - 1);
    else {
      if (now) immediate.add(item);
      paint();
    }
  }

  /** Keeps text for after the current request (used while a message is still being sent). */
  function hold(text: string, files: SteerFile[] = []) {
    text = text.trim() || (files.length ? d.t('Eklediğim dosyalara da bak.') : '');
    if (!text) return;
    d.prompt.value = '';
    d.prompt.dispatchEvent(new Event('input'));
    queue.push({ text, files });
    paint();
  }

  /** A turn just started: the rows get their "Hemen gönder". */
  async function started() {
    paint();
    flushImmediate();
  }

  /** True once after "Hemen gönder" stopped the answer: the queue should go out right away. */
  function takeInterjection() {
    const was = interjecting && !!priority && queue.includes(priority);
    interjecting = false;
    return was;
  }

  /** The queued text to send next (all queued messages together), or null. Its files go back in the box. */
  function take(): string | null {
    if (!queue.length) return null;
    const { text, files } = together();
    if (files.length) d.restore(files);
    paint();
    return text;
  }
  // Do not borrow files or text from the unsent draft when advancing the queue.
  function next() {
    const wasPriority = Boolean(priority && queue.includes(priority));
    const index = wasPriority ? queue.indexOf(priority!) : 0;
    priority = undefined;
    if (index < 0 || !queue.length) return;
    const [held] = queue.splice(index, 1);
    paint();
    return { ...held, steer: wasPriority };
  }
  function restoreDraft(first?: Held) {
    priority = undefined;
    interjecting = false;
    if (first) queue.unshift(first);
    const text = take();
    if (!text) return;
    d.prompt.value = [d.prompt.value, text].filter(Boolean).join('\n\n');
    d.prompt.dispatchEvent(new Event('input'));
  }
  function parkBack(roomId: string, held: Held) {
    if (!held) return;
    if (roomId === room) {
      restoreDraft(held);
      return;
    }
    const list = parked.get(roomId) || [];
    list.unshift(held);
    parked.set(roomId, list);
  }
  function clear() {
    queue.length = 0;
    priority = undefined;
    interjecting = false;
    pending.delete(room);
    paint();
  }
  return {
    send,
    hold,
    take,
    next,
    restoreDraft,
    parkBack,
    switchTo,
    clear,
    paint,
    started,
    takeInterjection,
    isInterjecting: () => interjecting,
    currentRoom: () => room,
    size: () => queue.length,
  };
}
