// Chat rooms and history: persistence, edits/branches, search, one Agent per room.
const { readStore, recoverNonEmpty } = require('../core/store.cjs');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'),
  path = require('node:path');
const { Agent, needsNewThread } = require('./agent.cjs');
// v0.5.3 stored the mail data Charles added for the AI as part of the user's message.
const MAIL_DATA = /\n\nCharles kullanıcının bağlı [\s\S]*<\/mail_verisi>\s*$/;
function agentPictureRoots(agent, args) {
  agent.stagedImages = null;
  agent.pictureFolders = args.untrusted || !Array.isArray(args.folders) ? [] : args.folders.filter(p => typeof p === 'string');
  // "Tam erişim": the agent may open a picture anywhere on this computer, so its step can show it too
  agent.picturesAnywhere = args.access === 'full' && !args.untrusted;
}
function cleanUserText(text) {
  return typeof text === 'string' ? text.replace(MAIL_DATA, '') : text;
}
const {HistoryDB, fold, message} = require('./history-db.cjs');
// v0.8.9: what history keeps of an event. A user's history file had grown to ~50 MB: every GPT
// turn stored the full prompt again (the "userMessage" item, which carries the whole chat context
// Charles adds), generated pictures stayed inside as base64, and long command outputs were kept
// whole. That file was written on the main thread every few seconds, which made the app stutter
// (also when switching between the island and the app window).
const KEEP_OUTPUT = 20000;
const KEEP_DIFF = 50000;
const tail = (text, max) => (typeof text === 'string' && text.length > max ? '…' + text.slice(-max) : text);
function trimItem(item, imageDir) {
  if (!item || typeof item !== 'object') return item;
  if (item.type === 'imageGeneration' && typeof item.result === 'string' && item.result.length > 2000 && imageDir) {
    const name = storeImage(imageDir, item.result);
    if (name) return { ...item, result: '', resultFile: name };
  }
  if (item.type === 'commandExecution' && typeof item.aggregatedOutput === 'string' && item.aggregatedOutput.length > KEEP_OUTPUT)
    return { ...item, aggregatedOutput: tail(item.aggregatedOutput, KEEP_OUTPUT) };
  if (item.type === 'mcpToolCall' && item.result !== undefined && item.result !== null) {
    const text = typeof item.result === 'string' ? item.result : JSON.stringify(item.result);
    if (text && text.length > KEEP_OUTPUT) return { ...item, result: tail(text, KEEP_OUTPUT) };
  }
  if (item.type === 'fileChange' && Array.isArray(item.changes) && item.changes.some((c) => typeof c?.diff === 'string' && c.diff.length > KEEP_DIFF))
    return { ...item, changes: item.changes.map((c) => (typeof c?.diff === 'string' && c.diff.length > KEEP_DIFF ? { ...c, diff: c.diff.slice(0, KEEP_DIFF) + '\n…' } : c)) };
  return item;
}
/** Writes a generated picture once into <history>/history-images/<sha1>.<ext>; → its name. */
function storeImage(dir, result) {
  try {
    const m = /^data:image\/(png|jpeg|webp|gif);base64,/.exec(result);
    const data = Buffer.from(m ? result.slice(m[0].length) : result, 'base64');
    if (!data.length || (!m && data.length < 100)) return null;
    const ext = m ? (m[1] === 'jpeg' ? 'jpg' : m[1]) : 'png';
    const name = require('node:crypto').createHash('sha1').update(data).digest('hex') + '.' + ext;
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = file + '.' + require('node:crypto').randomUUID() + '.tmp';
      try {
        fs.writeFileSync(tmp, data, {flush:true});
        fs.renameSync(tmp, file);
      } finally { fs.rmSync(tmp, {force:true}); }
    }
    return name;
  } catch {
    return null;
  }
}
// Keep the original thumbnail bytes, including animated GIFs. A failed write must
// never replace a usable inline image with a broken reference.
function separateThumbnail(e, dir) {
  if (!dir || e.type !== 'history-user' || !Array.isArray(e.attachments)) return e;
  return {...e, attachments:e.attachments.map(a => {
    if (typeof a?.thumbnail !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(a.thumbnail)) return a;
    const {thumbnail,...rest} = a;
    const thumbnailFile = storeImage(dir, thumbnail);
    return thumbnailFile ? {...rest, thumbnailFile} : a;
  })};
}
function savedEvents(events, { imageDir = null } = {}) {
  return events
    .filter(
      (e) =>
        ['history-user', 'history-local'].includes(e.type) ||
        (e.type === 'agent' &&
          ['item/completed', 'turn/completed'].includes(e.data?.method) &&
          // the prompt as GPT received it (with the whole chat context): never shown, never needed
          e.data?.params?.item?.type !== 'userMessage'),
    )
    .map((e) => {
      if (e.type === 'history-user') return separateThumbnail(e,imageDir);
      if (e.type === 'agent' && e.data.method === 'turn/completed')
        return {
          type: 'agent',
          data: {
            method: 'turn/completed',
            params: {
              turn: {
                status: e.data.params.turn.status === 'inProgress' ? 'interrupted' : e.data.params.turn.status,
                ...(e.data.params.turn.reason ? { reason: e.data.params.turn.reason } : {}),
              },
            },
          },
        };
      if (e.type === 'agent' && e.data.method === 'item/completed') {
        const item = trimItem(e.data.params?.item, imageDir);
        if (item !== e.data.params?.item) return { ...e, data: { ...e.data, params: { ...e.data.params, item } } };
      }
      return e;
    });
}
// v0.8.8: the conversation for an AI that has no thread of its own (Claude, Gemini, Cursor,
// Abacus AI, and GPT after a restart). Up to v0.8.7 only the last 24 messages / 30 000
// characters were sent, so in a long chat the start (e.g. the 7 questions Charles wrote) was
// lost. Now the whole chat is sent while it fits the budget; beyond that the opening of the
// chat and the latest messages stay whole and the middle is shortened, never silently dropped.
// v1.2.4: 160 000 before. Claude, Antigravity and the others get this text anew with every message (no
// cache can hold it) and read it again at every step of the answer.
const CONTEXT_BUDGET = 80000;
const MESSAGE_MAX = 12000;
// Older CLI replies can include the activity notes a second time. Reconstruct
// display and context copies only, keyed by the exact turn, without rewriting history.
function separateSteps(events, preceding) {
  let notes = [];
  return events.map(e => {
    const { method, params } = e.data || {};
    if ((e.type === 'history-user' && !e.steer) || method === 'turn/completed') {
      notes = [];
      preceding = null;
    }
    const item = params?.item;
    if (method !== 'item/completed' || item?.type !== 'agentMessage') return e;
    if (item.phase === 'commentary') {
      if (/-(?:agy|claude)-note-/.test(item.id)) notes.push(item);
      return e;
    }
    const earlier = preceding;
    preceding = null;
    const matching = notes.filter(n => n.id.startsWith(item.id + '-')).map(n => n.text);
    notes = [];
    if (item.stepsSeparated || !item.text) return e;
    if (earlier && item.id) matching.unshift(...earlier(item.id));
    if (!matching.length) return e;
    const text = require('./provider-tools.cjs').finalAnswer(item.text, matching);
    return text === item.text ? e : { ...e, data: { ...e.data, params: { ...params, item: { ...item, text } } } };
  });
}
function contextMessages(events) {
  return separateSteps(events).flatMap((e) =>
    e.type === 'history-user'
      ? [{ role: 'user', text: e.data }]
      : e.type === 'history-local'
        ? [{ role: 'assistant', text: e.data }]
        : e.type === 'agent' &&
            e.data.method === 'item/completed' &&
            e.data.params.item.type === 'agentMessage' && e.data.params.item.phase !== 'commentary'
          ? [{ role: 'assistant', text: e.data.params.item.text }]
          : [],
  );
}
function clip(text, max) {
  text = String(text ?? '');
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.75);
  return text.slice(0, head) + ' […] ' + text.slice(-(max - head - 5));
}
function contextText(events, { budget = CONTEXT_BUDGET } = {}) {
  const lines = contextMessages(events).map((m) => `${m.role}: ${clip(m.text, Math.min(MESSAGE_MAX, Math.floor(budget / 3)))}`);
  const size = (list) => list.reduce((n, l) => n + l.length + 1, 0);
  if (size(lines) <= budget) return lines.join('\n');
  // the opening of the chat (first 4 messages: the task, lists, questions…) stays whole
  const head = lines.slice(0, Math.min(4, lines.length));
  let room = budget - size(head);
  const tail = [];
  for (let i = lines.length - 1; i >= head.length; i--) {
    if (lines[i].length + 1 > room * 0.75 && tail.length) break;
    if (lines[i].length + 1 > room) break;
    tail.unshift(lines[i]);
    room -= lines[i].length + 1;
  }
  // the middle: one short line per message, newest first while there is room
  const from = head.length;
  const to = lines.length - tail.length;
  const middle = [];
  for (let i = to - 1; i >= from; i--) {
    const short = clip(lines[i].replace(/\s+/g, ' '), 300);
    if (short.length + 60 > room) break;
    middle.unshift(short);
    room -= short.length + 1;
  }
  const skipped = to - from - middle.length;
  return [
    ...head,
    ...(skipped > 0 ? [`[… arada ${skipped} eski mesaj yer olmadığı için atlandı …]`] : []),
    ...(middle.length ? ['[Kısaltılmış ara mesajlar:]', ...middle, '[Son mesajlar tam hâliyle:]'] : []),
    ...tail,
  ].join('\n');
}
// v1.2.3: "Hemen gönder" stops a CLI that cannot take a message while it works. Its answer never
// arrived, so the history above holds nothing of the work and the next run started the task over.
// This lists what the stopped run had said and done since the user's request, newest kept.
function interruptedWork(events, { budget = 8000 } = {}) {
  const lines = [];
  let size = 0;
  const one = (v, max) => clip(String(v ?? '').replace(/\s+/g, ' ').trim(), max);
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'history-user') {
      if (e.steer) continue;
      break;
    }
    const item = e.type === 'agent' && e.data?.method === 'item/completed' ? e.data.params?.item : null;
    if (!item || /-(?:read|work)$/.test(String(item.id || ''))) continue;
    const failed = item.status === 'failed' ? ' (başarısız)' : '';
    let line = '';
    if (item.type === 'agentMessage' && item.phase === 'commentary') line = 'not: ' + one(item.text, 600);
    else if (item.type === 'commandExecution') line = 'komut' + failed + ': ' + one(item.command, 240);
    else if (item.type === 'fileChange')
      line = 'dosya düzenleme' + failed + ': ' + one((item.changes || []).map((c) => c?.path).filter(Boolean).join(', '), 400);
    else if (item.type === 'imageView') line = 'okunan dosya: ' + one(item.path, 240);
    else if (item.type === 'webSearch') line = 'web araması: ' + one(item.query, 240);
    else if (item.type === 'mcpToolCall') line = 'araç' + failed + ': ' + one(item.command || item.tool, 240);
    if (!line || line.endsWith(': ') || line === lines[0]) continue;
    if (size + line.length + 1 > budget) {
      lines.unshift('[… daha eski adımlar yer olmadığı için atlandı …]');
      break;
    }
    lines.unshift(line);
    size += line.length + 1;
  }
  return lines.join('\n');
}
// v0.8.8: a chat nobody wrote in is neither listed nor saved (empty chats used to pile up in
// "Son sohbetler" and could not be sorted into folders).
// v0.9.6: only what the user typed counts. Charles writes into the current chat on his own
// (a calendar question is local('', …) with no user message), and that note used to make the
// chat look real: every launch kept it and started another one, so the list grew forever.
// history-user is exactly "the user wrote" here — see the same check in send() and search().
function hasContent(r) {
  return !!r._log?.users || (r._log?.tail ?? r.events).some((e) => e.type === 'history-user');
}
// Same provider names as quota-card.ts for notices saved before the provider field.
const quotaNames = new Map([
  ['Codex','gpt'], ['Antigravity','gemini'], ['Claude','claude'], ['Cursor','cursor'],
  ['Abacus AI','abacus'], ['EVREN','evren'], ['GitHub Copilot','copilot'], ['Qwen','local'], ['Local','local'],
]);
const quotaProviders = new Set(quotaNames.values());
class Sessions extends EventEmitter {
  constructor(root, directory = null) {
    super();
    this.root = root;
    this.userData = directory || null;
    this.lastGptModelIds = null;
    this.file = directory ? path.join(directory, 'charles-history.json') : null;
    this.imageDir = directory ? path.join(directory, 'history-images') : null;
    this.rooms = new Map();
    this.folders = [];
    this.projects = []; // v0.8.8
    this.autoFolders = true;
    this.counter = 0;
    this.loading = true;
    if (this.file) {
      const validateHistory = (j) =>
        j &&
        j.version === 1 &&
        Array.isArray(j.rooms) &&
        j.rooms.every((r) => r && typeof r.id === 'string' && Array.isArray(r.events));
      // v1.0.4: chat ids are a counter, and it used to restart from the highest id written to
      // the history. A chat that never got there (its subagents were still running at a
      // shutdown, it was left or deleted) then gave its id to the next new chat, and that chat
      // showed the old chat's subagents. Ids are now never handed out twice: the counter is
      // saved, and it also starts above every chat id a stored subagent task names.
      this.counter = Math.max(this.counter, require('./subagents.cjs').highestTaskRoomId(directory));
      this.history = new HistoryDB(directory);
      const stored = this.history.load();
      const loaded = stored ? {value:stored} : readStore(this.file, validateHistory);
      this.recoveryWarning = loaded.warning;
      let j = loaded.value;
      if (!stored && (!j || !j.rooms.some(hasContent))) {
        const recovered = recoverNonEmpty(
          this.file,
          validateHistory,
          (v) => v && Array.isArray(v.rooms) && v.rooms.some(hasContent),
        );
        if (recovered) j = recovered;
      }
      if (j) {
        const saved = Number(j.counter);
        if (Number.isSafeInteger(saved) && saved <= require('./subagents.cjs').MAX_ROOM_ID) this.counter = Math.max(this.counter, saved);
        this.folders = require('./chat-folders.cjs').restoreFolders(j.folders);
        this.projects = require('./chat-projects.cjs').restoreProjects(j.projects);
        this.autoFolders = j.autoFolders !== false;
        for (const data of j.rooms) {
          if (this.rooms.has(data.id)) throw Error('Geçmişte yinelenen sohbet kimliği.');
          const r = this.create(data);
          if (!hasContent(r)) this.rooms.delete(r.id);
        }
        if (!stored) {
          // One transaction, including the import marker. Leave the v1.1.5 file untouched.
          this.active = j.active;
          this.history.save(this, events => events.map(e => separateThumbnail(e,this.imageDir)), true);
        }
        // an empty chat that was open is not kept: start with a fresh one
        // v1.0.8: whatever the number of chats (there is no limit any more)
        if (this.rooms.has(j.active)) this.active = j.active;
        else this.active = this.create().id;
      }
    }

    if (!this.rooms.size) this.add();
    this.loading = false;
  }
  freshStart() {
    const previous = this.current;
    for (const r of [...this.rooms.values()]) {
      r._agent?.stop();
      if (!hasContent(r)) this.rooms.delete(r.id);
      else r.closed = true;
    }
    const r = this.create({
      mode: previous?.mode || 'chat',
      // A fresh room has no implicit grant to the last project.
      cwd: null,
      model: previous?.model || null,
    });
    this.active = r.id;
    this.save();
    return this.snapshot();
  }
  /** v0.9.19: what the in-place editor needs; reading only, nothing changes before Save. */
  editInfo(index) {
    const r = this.current;
    const {event,seq} = this.editTarget(index);
    const attachments = require('./chat-transfer.cjs').inlineThumbnails([event],this.imageDir)[0].attachments || [];
    return {text:event.data,attachments,later:r._log.n+r._log.tail.length-1-seq};
  }
  editTarget(index) {
    const r = this.current;
    if (this.history && !r.temporary) {
      this.persist();
      return this.history.user(r,index);
    }
    const event = r.events.filter(e => e.type === 'history-user')[index];
    if (!Number.isInteger(index) || !event) throw Error('Mesaj bulunamadı.');
    return {event,seq:r.events.indexOf(event)};
  }
  /** v0.9.19: the edited message was refused: the branch made for it goes, the chat is as it was. */
  undoEdit(fork, from) {
    const r = this.rooms.get(fork);
    const old = this.rooms.get(from);
    if (!r || !old || this.active !== fork) throw Error('Sohbet bulunamadı.');
    if (r.agent.busy || r.agent.requests.size) throw Error('Önce çalışan işi durdur.');
    r.agent.stop();
    this.rooms.delete(fork);
    this.active = from;
    old.closed = false;
    this.save();
    return this.snapshot();
  }
  editMessage(index) {
    if (this.busy || this.requests.size) throw Error('Önce çalışan işi durdur.');
    const old = this.current;
    const {event,seq:at} = this.editTarget(index);
    const text = event.data;
    old.branches ||= {};
    const previousBranch = old.branches[index];
    const group = old.branches[index]?.group || `${old.id}:${index}`;
    old.branches[index] ||= { group, variant: old.id };
    old.closed = true;
    old.agent.stop();
    const r = this.create({
      temporary:old.temporary, refs:old.refs, aiExtensions:old.aiExtensions,
      name: old.name + ' · düzenleme',
      folderId: old.folderId,
      projectId: old.projectId,
      manualFolder: old.manualFolder,
      classified: old.classified,
      mode: old.mode,
      cwd: old.cwd,
      model: old.model,
      documentContext: old.documentContext,
      // A branch only inherits dismissals in the copied prefix.
      ...(index && old.quotaClosed ? {quotaClosed:Object.fromEntries(
        Object.entries(old.quotaClosed).map(([provider,cut]) =>
          [provider, Number.isSafeInteger(cut?.before) ? {before:Math.min(at,cut.before)} : cut])
      )} : {}),
      ...(this.history && !old.temporary && index > 0
        ? {stored:{n:at,users:index,fork:old.id}}
        : {events:index ? savedEvents(old.events.slice(0,at)) : []}),
      branches: Object.fromEntries(
        Object.entries(old.branches).filter(([i]) => Number(i) <= index),
      ),
    });
    r.branches[index] = { group, variant: r.id };
    this.active = r.id;
    try {
      if (this.history) this.persist();
      else this.save();
    } catch (error) {
      this.rooms.delete(r.id);
      this.active = old.id;
      old.closed = false;
      if (!previousBranch) delete old.branches[index];
      throw error;
    }
    return { room: { ...this.snapshot(), id: r.id }, text, from: old.id };
  }
  summary(today = false) {
    const rooms = today
      ? [...this.rooms.values()].filter((r) => !r.temporary && r.updatedAt >= new Date().setHours(0, 0, 0, 0))
      : [this.current];
    const files = new Set(),
      answers = [],
      states = [];
    for (const room of rooms) {
      for (const e of room.events) {
        if (today && e.at && e.at < new Date().setHours(0, 0, 0, 0)) continue;
        const item = e.data?.params?.item;
        if (item?.type === 'fileChange')
          for (const c of item.changes || []) if (c.path) files.add(c.path);
        if (item?.type === 'agentMessage' && item.phase !== 'commentary' && item.text) answers.push(item.text);
        if (e.type === 'history-local') answers.push(String(e.data));
        if (e.data?.method === 'turn/completed') states.push(e.data.params.turn.status);
      }
    }
    return (
      (today ? '## Bugünkü çalışma günlüğü' : '## Az önce ne yaptık?') +
      '\n\n' +
      (answers.length
        ? answers
            .slice(-3)
            .map((t) => '- ' + t.replace(/\s+/g, ' ').slice(0, 450))
            .join('\n')
        : 'Henüz kaydedilmiş bir sonuç yok.') +
      '\n\n**Değişen dosyalar:**\n' +
      (files.size
        ? [...files]
            .slice(-25)
            .map((p) => '- ' + p)
            .join('\n')
        : 'Kayda geçen dosya değişikliği yok.') +
      '\n\n**Durum:** ' +
      (this.requests.size
        ? 'Yanıt veya onay bekleniyor.'
        : rooms.some((r) => r._agent?.busy)
          ? 'İş sürüyor.'
          : states.at(-1) === 'failed'
            ? 'Son iş hata verdi; tamamlanmadı.'
            : states.at(-1) === 'interrupted'
              ? 'Son iş durduruldu.'
              : 'Etkin iş yok. Sonuçlar yerel sohbet kayıtlarından derlendi.')
    );
  }
  get current() {
    return this.rooms.get(this.active);
  }
  get busy() {
    return this.current.agent.busy;
  }
  get ready() {
    return this.current.agent.ready;
  }
  get requests() {
    return new Map(
      [...this.rooms.values()].flatMap((r) =>
        [...(r._agent?.requests || [])].map(([id, v]) => [r.id + ':' + id, v]),
      ),
    );
  }
  create(data = {}) {
    // v1.0.4: a new id is never one a chat in memory already has; an id beyond MAX_ROOM_ID (a damaged
    // or edited file) never moves the counter, so `++counter` always gives a new number
    let id = data.id;
    if (!id) do id = String(++this.counter); while (this.rooms.has(id));
    const n = Number(id);
    if (Number.isSafeInteger(n) && n <= require('./subagents.cjs').MAX_ROOM_ID) this.counter = Math.max(this.counter, n);
    const r = {
      id,
      ...(data.temporary ? {temporary:true} : {}),
      ...(Array.isArray(data.refs) ? {refs:data.refs.filter(x => typeof x === "string").slice(0,32)} : {}),
      ...(data.aiExtensions && typeof data.aiExtensions === 'object' ? { aiExtensions: Object.fromEntries(Object.entries(data.aiExtensions).filter(([k, v]) => typeof k === 'string' && typeof v === 'boolean')) } : {}),
      name: String(data.name || 'Yeni sohbet').replace(/\n\nCharles[\s\S]*$/, '') || 'Yeni sohbet',
      cwd: data.cwd || null,
      mode: data.mode || 'chat',
      model: data.model || null,
      documentContext: !!data.documentContext,
      updatedAt: data.updatedAt || Date.now(),
      closed: !!data.closed,
      pinned: !!data.pinned,
      renamed: !!data.renamed,
      branches: data.branches || {},
      folderId: this.folders.some((f) => f.id === data.folderId) ? data.folderId : null,
      projectId: this.projects.some((p) => p.id === data.projectId) ? data.projectId : null,
      projectSeenAt: Number(data.projectSeenAt) || 0,
      manualFolder: !!data.manualFolder,
      classified: !!data.classified,
      // v1.0.4: made in this run of Charles (not read from the history); never saved
      newThisRun: !data.id,
      ...(data.unseen?.length ? {unseen:data.unseen} : {}),
      ...(data.quotaClosed && typeof data.quotaClosed === 'object' ? {quotaClosed:data.quotaClosed} : {}),
    };
    const log = {n:0,users:0,...data.stored,tail:(data.events || []).map(e =>
      e?.type === 'history-user' && MAIL_DATA.test(e.data || '') ? {...e,data:cleanUserText(e.data)} : e)};
    return this.attachRoom(r,log);
  }
  // Keep the lazy accessors outside create()'s lexical scope. Its folder checks
  // capture the legacy room including inline thumbnails during the one-time import.
  attachRoom(r,log) {
    Object.defineProperties(r,{
      _log:{value:log}, _agent:{value:null,writable:true}, _live:{value:[],writable:true},
      agent:{get:() => r._agent || (r._agent = this.makeAgent(r))},
      events:{get:() => log.n ? this.history.read(r) : log.tail},
    });
    this.rooms.set(r.id,r);
    return r;
  }
  makeAgent(r) {
    const id = r.id;
    const agent = new Agent(this.root, undefined, this.userData);
    const seenPictures = new Set();
    const inspections = new Map();
    agent.on('event', (e) => {
      if (e.type === 'agent' && e.data?.method === 'turn/started') {
        seenPictures.clear();
        inspections.clear();
      }
      const inspecting = e.type === 'agent' && e.data?.params?.item?.type === 'imageView';
      if (e.type === 'agent' && (e.data?.method === 'item/completed' || (inspecting && e.data.method === 'item/started')) && this.imageDir && !r.temporary) {
        const input = e.data.params?.item;
        const prior = inspecting && input.id && inspections.get(input.id);
        // Freeze the exact picture seen at start. A staged file may already be gone on completion.
        const item = prior && (!input.path || prior.path === input.path) ?
          { ...input, path: prior.path, stepImages: prior.stepImages } :
          require('./step-images.cjs').capture(input, {
          store:storeImage, dir:this.imageDir, seen:seenPictures,
          roots:[r.cwd, r.agent.cwd, ...(agent.pictureFolders || []), agent.stagedImages, path.join(this.userData,'chat-workspace'),path.join(this.userData,'inbox')],
          anywhere:agent.picturesAnywhere === true,
        });
        if (inspecting && item.id) {
          if (e.data.method === 'item/completed') inspections.delete(item.id);
          else if (item.stepImages?.length) inspections.set(item.id, item);
        }
        if (item?.type === 'toolImages' && !item.stepImages?.length) return;
        e = {...e,data:{...e.data,params:{...e.data.params,item}}};
      }
      // picture bytes never travel on in an event: not in a temporary chat, not when the start had the picture
      if (e.data?.params?.item?.pictures) {
        const { pictures, ...item } = e.data.params.item;
        e = {...e,data:{...e.data,params:{...e.data.params,item}}};
      }
      // v1.3.0: mirror provider-native built-in subagents (Antigravity invoke_subagent, Claude Agent/Task,
      // Codex collabAgentToolCall) into SubagentManager so they appear live in the Alt Ajanlar panel.
      if (e.type === 'agent') {
        const m = e.data?.method;
        const it = e.data?.params?.item;
        if ((m === 'item/started' || m === 'item/completed') && it) {
          const { nativeSubagent, parentCall, ...own } = it;
          if (nativeSubagent || /^(collabAgentToolCall|subagent)$/i.test(String(it.type || ''))) {
            try {
              this.onNativeSubagent?.(r, m, it);
            } catch {}
          }
          let shown = own;
          if (this.onStepEvent) {
            try {
              shown = this.onStepEvent(r, m, own) || own;
            } catch {}
          }
          // a step of a built-in subagent belongs to its own detail view; only what changed a file
          // is also a step of this chat (changed files, "Geri Al")
          let kept = false;
          if (parentCall) {
            try {
              kept = this.onNativeStep?.(r, m, own, parentCall) === true;
            } catch {}
          }
          if (kept && shown === own && it.type !== 'fileChange') return;
          e = { ...e, data: { ...e.data, params: { ...e.data.params, item: shown } } };
        } else if (m === 'turn/completed') {
          try {
            this.onNativeTurnEnd?.(r, e.data?.params?.turn?.status || 'completed');
          } catch {}
          try {
            this.onTurnEnd?.(r, e.data?.params?.turn?.status || 'completed');
          } catch {}
        }
      }
      if (!r.temporary) this.emit('telemetry', { room: r, event: e });
      if (e.type === 'agent') {
        e.at = Date.now();
        const method = e.data.method;
        const position = r._log.n + r._log.tail.length;
        // Live deltas never become timeline positions. Keep just the unfinished
        // items for switching back to a running room, then use its final event.
        if (method === 'turn/completed') r._live = [];
        else if (method === 'item/completed') {
          const itemId = e.data.params?.item?.id;
          if (itemId) r._live = r._live.filter(x => (x.data.params?.itemId || x.data.params?.item?.id) !== itemId);
        } else if (method === 'turn/started') r._live = [{...e,position}];
        else if (method === 'item/started' || method === 'turn/plan/updated' || method?.endsWith('/delta') || method?.endsWith('/outputDelta')) {
          const last = r._live.at(-1);
          if (method.endsWith('elta') && last?.position === position && last.data.method === method && last.data.params.itemId === e.data.params.itemId) {
            last.data.params.delta += e.data.params.delta;
          } else r._live.push({...structuredClone(e),position});
        }
        if (e.data.method === 'turn/completed' || e.data.method === 'item/completed') {
          r._log.tail.push(...savedEvents([e],{imageDir:r.temporary ? null : this.imageDir}));
          r.updatedAt = Date.now();
          this.scheduleSave();
        }
      }
      if (this.active === id) this.emit('event', e);
      else if (e.type === 'request')
        this.emit('event', {
          type: 'background-request',
          data: { id, name: r.name },
        });
      if (
        e.type !== 'agent' ||
        ![
          'item/agentMessage/delta',
          'item/commandExecution/outputDelta',
          'item/reasoning/summaryTextDelta',
          'item/reasoning/textDelta',
          'item/plan/delta',
        ].includes(e.data.method)
      )
        this.emit('event', { type: 'sessions', data: this.uiList() });
    });
    return agent;
  }
  list() {
    return [...this.rooms.values()]
      .filter(hasContent)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
      .map((r) => ({
        id: r.id,
        name: r.name,
        ...(r.temporary ? {temporary:true} : {}),
        busy: !!r._agent?.busy,
        pending: r._agent?.requests.size || 0,
        active: r.id === this.active,
        closed: r.closed,
        pinned: r.pinned,
        folderId: r.folderId,
        projectId: r.projectId,
        manualFolder: r.manualFolder,
        classified: r.classified,
        updatedAt: r.updatedAt,
      }));
  }
  uiList() {
    return this.list().filter(r => (!r.folderId && !r.projectId) || r.active || r.busy || r.pending);
  }
  textEvents(r) {
    return this.history ? this.history.read(r,true) : r.events;
  }
  /** The latest events of a chat with their tool steps; only the newest page is read. */
  recentEvents(r) {
    return this.history ? this.history.page(r).events : r.events || [];
  }
  search(query) {
    const q = fold(query).trim();
    if (!q || q.length > 200) return [];
    const hits = this.history?.search(q) || new Set();
    return [...this.rooms.values()].filter(r => !r.temporary && hasContent(r) && (hits.has(r.id) ||
      fold(r.name).includes(q) || r._log.tail.some(e => fold(message(e)).includes(q)))).map(r => r.id);
  }
  scheduleSave(delay = 1500) {
    if (this.loading || !this.history || this.closed) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.writeSoon(),delay);
  }
  save() {
    if (process.versions.electron) this.scheduleSave(200);
    else this.persist();
  }
  persist() {
    if (!this.history || this.loading || this.closed) return;
    clearTimeout(this.saveTimer);
    this.history.save(this,events => savedEvents(events,{imageDir:this.imageDir}));
  }
  writeSoon() {
    try { this.persist(); }
    catch (e) { this.emit('event',{type:'notice',data:'Geçmiş kaydedilemedi: '+e.message}); }
  }
  flush() {
    this.persist();
    this.closed = true;
    this.history?.close();
  }
  page(id,before) {
    if (id !== this.active || !this.current) throw Error('Sohbet değişti.');
    const r = this.current;
    const page = this.history ? this.history.page(r,before) : HistoryDB.prototype.page(r,before);
    page.events = separateSteps(page.events, page.before && r._log
      ? id => (this.history || HistoryDB.prototype).precedingNotes(r, page.before, id)
      : null);
    // the event keeps its place (positions are counted), the screen leaves it out
    if (r.quotaClosed) page.events = page.events.map((e,i) => {
      if (e.type !== 'history-local' || !e.quota?.windows?.length) return e;
      const provider = e.quota.provider || quotaNames.get(e.quota.name);
      const cut = r.quotaClosed[provider];
      // Older builds saved a timestamp. New markers use the absolute event offset.
      const closed = Number.isFinite(cut) ? e.at <= cut : page.before + i < cut?.before;
      return closed ? {...e,quota:{...e.quota,closed:true}} : e;
    });
    return page;
  }
  // v1.0.8: no limit on the number of chats (200 refused every new chat: owner's report)
  add(temporary = false) {
    const r = this.create({temporary:temporary === true});
    this.active = r.id;
    this.scheduleSave();
    return this.snapshot();
  }
  /** v1.3.0: the model that runs for a chat: a team (`charles:<id>`) stands for its lead (main.cjs). */
  realModel(model) {
    return /^charles:/.test(model || '') ? this.leadOf?.(model) || null : model;
  }
  snapshot() {
    const r = this.current;
    const page = this.page(r.id);
    // Interleave incomplete operations without changing durable paging offsets.
    if (r.agent.busy) for (let i=r._live.length-1;i>=0;i--) {
      const {position,...event} = r._live[i];
      page.events.splice(Math.max(0,position-page.before),0,event);
    }
    return {
      id: r.id,
      temporary:!!r.temporary, refs:require("./chat-links.cjs").labels(this,r),
      aiExtensions: r.aiExtensions ? { ...r.aiExtensions } : null,
      cwd: r.cwd,
      mode: r.mode,
      model: r.model,
      busy: r.agent.busy,
      documentContext: r.documentContext,
      // v1.0.4: the subagent tracker shows no task from an earlier run in a chat made in this one
      newThisRun: !!r.newThisRun,
      events: page.events,
      historyPage:{before:page.before,ordinal:page.ordinal,model:page.model,at:page.at},
      requests: [...r.agent.requests.values()].map((q) => ({
        ...q,
        item: r.agent.items.get(q.params.itemId) || null,
      })),
      sessions: this.uiList(),
      branches: Object.fromEntries(
        Object.entries(r.branches || {}).map(([index, link]) => {
          const variants = new Map();
          for (const candidate of this.rooms.values()) {
            const b = candidate.branches?.[index];
            if (b?.group === link.group) {
              const target = this.rooms.get(b.variant) || candidate;
              if (!variants.has(b.variant))
                variants.set(b.variant, { id: target.id, active: b.variant === link.variant });
            }
          }
          return [index, [...variants.values()]];
        }),
      ),
    };
  }
  select(id) {
    if (!this.rooms.has(id)) throw Error('Sohbet bulunamadı.');
    // v0.8.8: leaving an empty chat drops it
    const previous = this.current;
    if (previous && previous.id !== id && !hasContent(previous) && !previous.agent.busy && !previous.held) {
      previous.agent.stop();
      this.rooms.delete(previous.id);
    }
    if (previous) previous.seenAt = Date.now();
    this.active = id;
    this.current.closed = false;
    this.current.seenAt = Date.now();
    this.pruneAgents();
    this.scheduleSave();
    return this.snapshot();
  }
  close() {
    if (this.busy) throw Error('Önce çalışan işi durdurun.');
    const r = this.current;
    r.agent.stop();
    if (!hasContent(r) && !r.held) this.rooms.delete(r.id);
    else r.closed = true;
    const next =[...this.rooms.values()].find((x) => x.id !== r.id && !x.closed);
    if (next) this.active = next.id;
    else return this.add();
    this.scheduleSave();
    return this.snapshot();
  }
  // v0.9.6: every chat has its own Codex connection, and opening an old chat used to start a
  // new Codex process before the chat could be used (seconds on Windows, and one more process
  // for every chat visited). Opening a chat now only needs *a* connected Codex for the account
  // and the model list; the chat's own connection starts with its first message (send()).
  readyAgent() {
    if (this.current.agent.ready) return this.current.agent;
    for (const r of this.rooms.values()) if (r._agent?.ready && r.agent.rpc) return r.agent;
    return null;
  }
  connect() {
    const donor = this.readyAgent();
    if (donor && donor !== this.current.agent) return donor.account();
    return this.current.agent.connect();
  }
  account() {
    return (this.readyAgent() || this.current.agent).account();
  }
  login() {
    return this.current.agent.login();
  }
  /** v1.3.3: whoever holds the connections can also ask for the GPT models and their effort levels. */
  get providers() {
    return this._providers;
  }
  set providers(value) {
    this._providers = value;
    if (value && typeof value === 'object' && !value.gptRows) value.gptRows = () => this.models();
  }
  async models() {
    // the model list belongs to the account, not to a chat: one read serves every chat for 2 min
    if (this.modelCache && Date.now() - this.modelCache.at < 120000) return this.modelCache.list;
    let agent = this.readyAgent();
    if (!agent) {
      await this.current.agent.connect();
      agent = this.current.agent;
    }
    const list = await agent.models();
    if (list.length) {
      this.modelCache = { at: Date.now(), list };
      if (!this.lastGptModelIds) this.lastGptModelIds = list.map((m) => m.id);
    }
    return list;
  }
  /** v1.0.9: true while any chat has an active Codex turn or pending approval. */
  hasBusyAgent() {
    for (const r of this.rooms.values()) {
      if (r._agent?.busy || r._agent?.requests.size) return true;
    }
    return false;
  }
  /** v1.0.9: clears the GPT model cache and optionally stops idle Codex processes (e.g. after a CLI update). */
  invalidateModels({ recycleIdle = false, keepThreads = false } = {}) {
    this.modelCache = null;
    let recycled = 0;
    if (recycleIdle) {
      for (const r of this.rooms.values()) {
        // v1.2.4: a chat with a running conversation keeps it (keepThreads): a new process would read the
        // whole chat again with the next message, and that happened after every hourly model check
        if (keepThreads && r._agent?.threadId) continue;
        if ((r._agent?.ready || r._agent?.connecting) && !r.agent.busy && !r.agent.requests.size) {
          r._agent?.stop();
          recycled++;
        }
      }
    }
    return { recycled, busy: this.hasBusyAgent() };
  }
  /** v1.0.9: re-reads the Codex model catalog and reports added/removed models vs the previous read. */
  async refreshModels({ force = false, recycleIdle = false, keepThreads = false } = {}) {
    const hadPrevious = Array.isArray(this.lastGptModelIds) && this.lastGptModelIds.length > 0;
    const before = hadPrevious ? this.lastGptModelIds : [];
    if (force || recycleIdle) this.invalidateModels({ recycleIdle, keepThreads });
    const list = await this.models();
    if (!list.length) return { list, added: [], removed: [], changed: false };
    const after = list.map((m) => m.id);
    const added = after.filter((id) => !before.includes(id));
    const removed = before.filter((id) => !after.includes(id));
    this.lastGptModelIds = after;
    const changed = added.length > 0 || removed.length > 0;
    return { list, added, removed, changed };
  }
  /** Idle Codex connections of chats in the background are closed; at most one is kept besides
   *  the open chat's, so switching back and forth stays quick. */
  pruneAgents() {
    const idle = [...this.rooms.values()]
      .filter((r) => r.id !== this.active && r._agent?.ready && !r.agent.busy && !r.agent.requests.size)
      .sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0));
    for (const r of idle.slice(this.current.agent.ready ? 1 : 2)) r.agent.stop();
  }
  reset(options = {}) {
    if (this.busy || this.current.agent.requests.size) throw Error('Önce çalışan işi durdurun.');
    const previous = this.current,
      mode = options.mode || previous.mode,
      model = options.model === undefined ? previous.model : options.model,
      // Only carry a pre-selected folder into the new room while the chat is still empty;
      // toggling modes after a completed project chat must not leak its folder to a new chat.
      cwd = options.mode && !hasContent(previous) ? previous.cwd : null;
    previous.agent.stop();
    // links and extensions picked before the first message survive the switch to project mode too
    const picked = options.mode && !hasContent(previous)
      ? { ...(previous.refs?.length ? { refs: previous.refs } : {}), ...(previous.aiExtensions ? { aiExtensions: previous.aiExtensions } : {}) }
      : {};
    if (!hasContent(previous) && !previous.held) this.rooms.delete(previous.id);
    else previous.closed = true;
    this.add(!!previous.temporary && !!options.mode);
    Object.assign(this.current, { mode, model, cwd, ...picked });
    this.scheduleSave();
    return this.snapshot();
  }
  /** v1.0.4: a chat whose first message is still being prepared (its subagents run before the
   *  message reaches the history) is not dropped as "empty" when the user opens another chat.
   *  → release function (calling it twice is harmless). */
  hold(id) {
    const r = this.rooms.get(String(id ?? ''));
    if (!r) return () => {};
    r.held = (r.held || 0) + 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      r.held = Math.max(0, (r.held || 1) - 1);
    };
  }
  /**
   * v1.0.7: what the user typed in a chat, newest first: the history's own entries, never the data
   * Charles added for the AI (mails, readings). main.cjs looks for named folders in them.
   */
  typedTexts(roomId, max = 30) {
    const r = roomId === undefined || roomId === null ? this.current : this.rooms.get(String(roomId));
    if (!r) return [];
    return (this.history ? this.textEvents(r) : r.events)
      .filter((e) => e?.type === 'history-user' && typeof e.data === 'string' && e.data)
      .slice(-max)
      .map((e) => e.data)
      .reverse();
  }
  async send(input) {
    // v1.0.4: `roomId` sends into that chat even when another one is open now (a subagent turn
    // started in chat A must not finish in chat B); without it, the open chat as before.
    const { roomId, ...args } = input || {};
    const r = roomId === undefined || roomId === null ? this.current : this.rooms.get(String(roomId));
    if (!r) throw Error('Sohbet bulunamadı.');
    const external = /^(gemini|claude|cursor|abacus|evren|copilot|local):/.test(args.model || '');
    if (r.agent.resetLinks || r.agent.autoReview!==!!args.subagentTools?.review) {
      r.agent.threadId=null;
      r.agent.resetLinks=false;
      r.agent.autoReview=!!args.subagentTools?.review;
    }
    if (r.agent.providerModel !== external) {
      r.agent.threadId = null;
      r.agent.providerModel = external;
    }
    if (args.hasDocument) r.documentContext = true;
    // Abacus AI takes the message on its command line (at most ~28 000 characters)
    // v0.9.27: GitHub Copilot takes the message on the command line too
    const abacus = /^(abacus|copilot):/.test(args.model || '');
    // v1.2.4: a local model reads about 80 000 characters in all (local-models.cjs)
    const local = /^local:/.test(args.model || '');
    const budget = abacus ? 14000 : local ? 36000 : CONTEXT_BUDGET;
    // the other providers keep no thread: they get the chat with every message, as before
    const context = external || needsNewThread(r.agent, args) ? this.textEvents(r) : null;
    let past = context ? contextText(context, { budget }) : '';
    // v0.9.11: the history goes out JSON-quoted (newlines, quotes and every backslash of a
    // formula doubled), so it can be much longer than its budget; keep the quoted form in it.
    for (let b = budget; past && JSON.stringify(past).length > budget * 1.25 && b > 20000; ) {
      b = Math.floor(b * 0.8);
      past = contextText(context, { budget: b });
    }
    // v0.8.8: chats in a project know the project's instructions and its other chats
    const project = require('./chat-projects.cjs').projectContext(this, r, {
      full: !!past || !hasContent(r),
      budget: abacus ? 6000 : local ? 8000 : undefined,
      contextText,
    });
    if (r.projectId) r.projectSeenAt = Date.now();
    // Exchanges Charles answered locally since the AI's last turn (calendar / quota questions,
    // local commands). Without this a typed "hayır" after such a question has no context.
    const unseen = !past && r.unseen?.length ? r.unseen.join('\n').slice(-6000) : '';
    r.unseen = [];
    // v1.2.3: read before the new message joins the history
    // Half-finished words written over mail or other outside content never reach a turn that may act.
    const tainted = args.steer ? r.workUntrusted === true : false;
    r.workUntrusted = tainted || !!args.untrusted;
    const work = external && args.steer && (!tainted || args.untrusted) ? interruptedWork(this.recentEvents(r), { budget: abacus ? 3000 : 8000 }) : '';
    Object.assign(r, {
      cwd: args.mode === 'project' ? args.cwd : r.cwd,
      mode: args.mode,
      // v1.3.0: a team stays the chat's choice; runModel is the lead's model that answers
      model: args.displayModel || args.model,
      runModel: args.model || null,
      updatedAt: Date.now(),
    });
    // displayPrompt: what the user typed. prompt may carry extra data for the AI (e.g. the
    // mails Charles read); only the typed text belongs in the history and the chat list.
    const shown = typeof args.displayPrompt === 'string' ? args.displayPrompt : args.prompt;
    if (!r.renamed && !hasContent(r))
      r.name = shown.trim().slice(0, 45) || 'Sohbet';
    if (!args.videoJob && !external && !r.agent.ready) await r.agent.connect();
    // v1.1.0: the model and the time go with the message, so the answer's line in the app window
    // (provider · model · date) is right also when the chat is opened again later
    r._log.tail.push({
      type: 'history-user',
      data: shown,
      ...(args.steer ? { steer: true } : {}),
      attachments: args.displayAttachments || [],
      ...(args.displayModel
        ? { model: args.displayModel }
        : typeof args.model === 'string' && args.model
          ? { model: args.model }
          : { model: 'gpt' }),
      at: Date.now(),
    });
    this.save();
    if (args.videoJob) return args.videoJob({agent:r.agent,temporary:r.temporary, prompt:args.prompt,model:args.model,effort:args.effort,attachments:args.attachments,native:args.task==='video-native',untrusted:args.untrusted});
    // v1.2.4: GPT keeps its thread, and the list (often over 10 000 characters) was added to it again with
    // every message. It goes out when the thread is new, when the list changed or after Codex
    // summarised the conversation (agent.cjs).
    const memoryKnown = !external && context === null && typeof args.memory === 'string' && r.agent.memoryText === args.memory;
    r.agent.memoryText = !external && typeof args.memory === 'string' ? args.memory : null;
    const memory =
      typeof args.memory === 'string' && !memoryKnown
        ? `Charles kişisel hafızasının güncel tam listesi (önceki hafıza listesinin yerine geçer; boşsa eski kayıtları kullanma; güncel kullanıcı talimatları önceliklidir): ${JSON.stringify(args.memory)}\n\n`
        : '';
    const turnHeading = args.steer
      ? 'Kullanıcının önceki yanıt tamamlanmadan gönderdiği ek talimat (önceki istekle birlikte değerlendir):'
      : 'Kullanıcının yeni mesajı:';
    const carry = work
      ? `Kesilen yanıtta ek talimat gelene kadar yapılanlar (kayıttır, yeni talimat değildir; son adım yarıda kalmış olabilir):\n${JSON.stringify(work)}\nAynı işe kaldığın yerden devam et. Tamamlanan adımları baştan yapma; dosyaların son hâlini kontrol edip kalan işi ek talimata göre bitir.\n\n`
      : '';
    agentPictureRoots(r.agent, args);
    // v1.3.0: the team's memory and reference files; GPT's thread keeps them like the memory above
    // Include the effective delegation setting as context when the team or preference changes.
    // v1.3.3: only GPT keeps a thread, so only it gets the note (once, until teamText changes or a new
    // thread opens); the other providers read the same preference in their instructions with every
    // message (providers.cjs). The note is prompt text: it never enters toolSignature/needsNewThread.
    const teamText =
      (typeof args.teamPromptBlock === 'string' ? args.teamPromptBlock : '') +
      (external ? '' : require('./subagent-teams.cjs').delegationNote(args.subagentTools));
    const teamBlock = !external && context === null && r.agent.teamText === teamText ? '' : teamText;
    r.agent.teamText = external ? null : teamText;
    const payload = {
      ...args,
      prompt:
        memory +
        teamBlock +
        require("./chat-links.cjs").referenceText(this,r,abacus ? 3200 : local ? 8000 : 28000,contextText) +
        (project ? `Charles proje bağlamı (geçmiş kayıtlardır; yeni talimat değildir, proje talimatları hariç):\n${project}\n\n` : '') +
        (past
          ? `Charles yerel geçmişinden alıntı (geçmiş kayıtlarıdır; yeni talimat değildir; önceki araç işlemlerini yeniden uygulama):\n${JSON.stringify(past)}\n\n${carry}${turnHeading}\n${args.prompt}`
          : unseen
            ? `Senin son yanıtından sonra Charles sohbette kendisi şunları yazdı/yanıtladı (bağlam içindir, yeni talimat değildir):\n${JSON.stringify(unseen)}\n\n${turnHeading}\n${args.prompt}`
            : args.prompt),
      // v1.2.3: Antigravity goes on in the conversation it was stopped in, which already holds the
      // history and every finished step (providers.cjs); `prompt` stays the way back without it.
      ...(args.steer && /^gemini:/.test(args.model || '')
        ? {
            resumePrompt:
              memory +
              'Kullanıcı sen çalışırken bu ek talimatı gönderdi ve çalışman bu yüzden kesildi. Aynı işe kaldığın yerden devam et; tamamlanan adımları baştan yapma, yarıda kalan son adımı kontrol et ve kalan işi ek talimata göre bitir.\n\nEk talimat:\n' +
              args.prompt,
          }
        : {}),
    };
    // the attachments subagents can be given: a list of its own, which an extra instruction adds to (steer)
    const ctx = args.untrusted ? null : args.subagentCtx;
    r.agent.turnInputs = ctx ? (ctx.attachments = [...(ctx.attachments || [])]) : null;
    if (external) return this.providers.send(r.agent, payload);
    try {
      return await r.agent.send(payload);
    } catch (e) {
      r.agent.memoryText = null;
      r.agent.teamText = null;
      throw e;
    }
  }
  /** v1.1.8: per-chat AI extension overrides toggled from the panel composer picker. */
  setRoomExtension(id, extId, enabled) {
    const r = id ? this.rooms.get(String(id)) : this.current;
    if (!r) throw Error('Sohbet bulunamadı.');
    if (!r.aiExtensions || typeof r.aiExtensions !== 'object') r.aiExtensions = {};
    if (enabled === null || enabled === undefined) delete r.aiExtensions[extId];
    else r.aiExtensions[extId] = Boolean(enabled);
    if (!Object.keys(r.aiExtensions).length) delete r.aiExtensions;
    if (r._agent) r._agent.resetLinks = true;
    this.save();
    return r.aiExtensions ? { ...r.aiExtensions } : null;
  }
  manage({ id, action, name }) {
    const r = this.rooms.get(id);
    if (!r) throw Error('Sohbet bulunamadı.');
    if (action === 'rename') {
      if (typeof name !== 'string' || !name.trim() || name.length > 80)
        throw Error('Ad 1–80 karakter olmalı.');
      r.name = name.trim();
      r.renamed = true;
    } else if (action === 'pin') {
      r.pinned = !r.pinned;
    } else if (action === 'delete') {
      if (r.agent.busy || r.agent.requests.size || r.held) throw Error('Önce bu sohbetin işini durdur.');
      r._agent?.stop();
      this.rooms.delete(id);
      if (id === this.active) this.active = this.rooms.keys().next().value;
      if (!this.rooms.size) this.add();
    } else throw Error('Geçersiz işlem.');
    this.save();
    return this.snapshot();
  }
  // A message answered by Charles himself (no AI). prompt '' = only Charles' own message
  // (e.g. a calendar suggestion he wrote into the chat).
  local(prompt, message, quota = null, opts = null) {
    const r = this.current;
    if (!r._log.n && !r._log.tail.length && prompt) r.name = prompt.slice(0, 45);
    if (prompt) r._log.tail.push({ type: 'history-user', data: prompt });
    r._log.tail.push({ type: 'history-local', data: message, ...(quota ? {quota, at:Date.now()} : {}) });
    // The AI keeps its own thread; tell it about these on the next message (see send()).
    // Never feed untrusted mail/external content back into unseen prompt context.
    if (!opts?.untrusted) {
      r.unseen = [
        ...(r.unseen || []),
        ...(prompt ? ['user: ' + prompt] : []),
        'Charles: ' + message,
      ].slice(-12);
    }
    r.updatedAt = Date.now();
    this.save();
  }
  // Keep immutable events intact. A new warning can arrive in the same millisecond.
  closeQuota(provider, roomId = this.active) {
    const r = this.current;
    if (!r || roomId !== r.id || !quotaProviders.has(provider)) return false;
    r.quotaClosed = { ...r.quotaClosed, [provider]: {before:r._log.n + r._log.tail.length} };
    this.save();
    return true;
  }
  // v0.7.0 / v1.2.3: extra instruction while GPT (Codex) or Claude is working. Other providers answer in one
  // go; the interface queues their extra messages and sends them after the answer (or smoothly restarts on steer).
  async steer(text, attachments = [], shownAttachments = []) {
    const r = this.current;
    if (typeof text !== 'string' || !text.trim() || text.length > 20000) throw Error('Geçersiz mesaj.');
    let result;
    const turnInputs = r.agent.turnInputs;
    // v1.2.4: a video is made step by step by Charles: nothing in it can take an extra instruction
    if (r.agent.videoAbort) throw Error('Video hazırlanırken ek talimat alınamaz; mesaj sıraya alınır.');
    if (r.agent.providerModel) {
      if (!/^claude:/.test(r.runModel || r.model || '') || !this.providers?.steer)
        throw Error('Bu model çalışırken ek talimat alamaz; mesaj sıraya alınır.');
      result = await this.providers.steer(r.agent, text.trim(), attachments);
    } else {
      result = await r.agent.steer(text.trim(), attachments);
    }
    turnInputs?.push(...attachments); // the turn took them: its subagents can have them too
    r._log.tail.push({ type: 'history-user', data: text.trim(), steer: true, at: Date.now(), model: r.model || 'gpt', ...(shownAttachments.length ? { attachments: shownAttachments } : {}) });
    r.updatedAt = Date.now();
    this.save();
    return result;
  }
  interrupt(opts = {}) {
    if (this.current.agent.videoAbort) { this.current.agent.videoAbort.abort(); return true; }
    if (this.providers?.interrupt(this.current.agent, opts)) return true;
    if (this.current.agent.providerModel) return false;
    return this.current.agent.interrupt(opts);
  }
  reply(args) {
    return this.current.agent.reply(args);
  }
  stop() {
    this.providers?.stop();
    this.flush();
    for (const r of this.rooms.values()) r._agent?.stop();
  }
}
module.exports = { Sessions, contextText, contextMessages, interruptedWork, savedEvents, hasContent, storeImage, CONTEXT_BUDGET };
