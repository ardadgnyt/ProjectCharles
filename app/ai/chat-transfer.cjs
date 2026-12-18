'use strict';
// v1.1.0: a chat out to a file and back in, to take it to another computer. The file (.charles-chat) is
// JSON: what the history keeps of the chat (its messages, answers and steps, as savedEvents() writes
// them) and the pictures those name in history-images, as base64. Importing makes a NEW chat in plain
// chat mode: no project folder, no folder or project of the other computer, and every part is checked
// (types, sizes, picture bytes), so a damaged or hand-made file cannot put anything else into the
// history. What the chat said stays text the page draws as before (answers are never HTML).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FORMAT = 'charles-chat';
const VERSION = 1;
const EXTENSION = 'charles-chat';
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const MAX_EVENTS = 50000;
const MAX_TEXT = 2 * 1024 * 1024;
const IMAGE_NAME = /^[0-9a-f]{40}\.(png|jpg|webp|gif)$/;
const THUMBNAIL = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/** A name Windows accepts for the file (the chat's name, shortened). */
function fileName(name) {
  const s = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/, '');
  return (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s) ? s + ' sohbet' : s) || 'Sohbet';
}

/** The picture names the events point at (a generated picture, the large copy of a sent one). */
function imageNames(events) {
  const names = new Set();
  for (const e of events) {
    if (e?.type === 'history-user') for (const a of e.attachments || []) if (IMAGE_NAME.test(String(a?.preview || ''))) names.add(a.preview);
    const item = e?.data?.params?.item;
    if (Array.isArray(item?.stepImages)) for (const file of item.stepImages.slice(0,12))
      if (typeof file === 'string' && IMAGE_NAME.test(file)) names.add(file);
    if (item && IMAGE_NAME.test(String(item.resultFile || ''))) names.add(item.resultFile);
  }
  return [...names];
}

// Preserve the portable v1 format. Internal filenames are never accepted from
// imported attachments, and only the exported room needs the actual image bytes.
function inlineThumbnails(events, dir) {
  if (!dir) return events;
  return events.map(e => {
    if (e.type !== 'history-user' || !Array.isArray(e.attachments)) return e;
    return {...e, attachments:e.attachments.map(a => {
      const m = typeof a?.thumbnailFile === 'string' && IMAGE_NAME.exec(a.thumbnailFile);
      if (!m) return a;
      const {thumbnailFile,...rest} = a;
      try {
        const mime = m[1] === 'jpg' ? 'jpeg' : m[1];
        return {...rest,thumbnail:'data:image/'+mime+';base64,'+fs.readFileSync(path.join(dir,thumbnailFile)).toString('base64')};
      } catch { return rest; }
    })};
  });
}

/** The export of one chat: { format, version, app, exportedAt, chat, images }. */
function exportChat(room, { events, imageDir, appVersion = '' }) {
  if (!room) throw Error('Sohbet bulunamadı.');
  const images = {};
  for (const name of imageNames(events)) {
    try {
      if (imageDir) images[name] = fs.readFileSync(path.join(imageDir, name)).toString('base64');
    } catch {}
  }
  return {
    format: FORMAT,
    version: VERSION,
    app: ('Charles ' + appVersion).trim(),
    exportedAt: new Date().toISOString(),
    chat: {
      name: room.name,
      model: room.model || null,
      updatedAt: room.updatedAt || Date.now(),
      events:inlineThumbnails(events,imageDir),
    },
    images,
  };
}

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v, max = MAX_TEXT) => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);

function cleanAttachment(a) {
  if (!isObject(a)) return null;
  const out = { name: text(a.name, 300) || 'dosya' };
  if (typeof a.kind === 'string') out.kind = a.kind.slice(0, 20);
  if (typeof a.thumbnail === 'string' && a.thumbnail.length < 8 * 1024 * 1024 && THUMBNAIL.test(a.thumbnail)) out.thumbnail = a.thumbnail;
  if (IMAGE_NAME.test(String(a.preview || ''))) out.preview = a.preview;
  if (typeof a.size === 'number' && Number.isFinite(a.size)) out.size = a.size;
  return out;
}

/** Only the kinds of events the history keeps, as plain data. */
function cleanEvents(list) {
  if (!Array.isArray(list)) throw Error('Bu dosya bir Charles sohbeti değil.');
  const out = [];
  for (const e of list.slice(0, MAX_EVENTS)) {
    if (!isObject(e)) continue;
    if (e.type === 'history-user') {
      const ev = { type: 'history-user', data: text(e.data) };
      const files = Array.isArray(e.attachments) ? e.attachments.slice(0, 1000).map(cleanAttachment).filter(Boolean) : [];
      if (files.length) ev.attachments = files;
      if (e.steer === true) ev.steer = true;
      if (typeof e.model === 'string' && e.model.length < 200) ev.model = e.model;
      if (time(e.at)) ev.at = time(e.at);
      out.push(ev);
    } else if (e.type === 'history-local') {
      out.push({ type: 'history-local', data: text(e.data) });
    } else if (e.type === 'agent' && isObject(e.data)) {
      const method = e.data.method;
      if (method === 'turn/completed') {
        const status = String(e.data.params?.turn?.status || 'completed');
        out.push({ type: 'agent', data: { method, params: { turn: { status: ['completed', 'failed', 'interrupted'].includes(status) ? status : 'completed' } } }, ...(time(e.at) ? { at: time(e.at) } : {}) });
      } else if (method === 'item/completed' && isObject(e.data.params?.item) && typeof e.data.params.item.type === 'string') {
        // the item as JSON data (the page draws it as text); a picture result only as a picture
        const item = JSON.parse(JSON.stringify(e.data.params.item));
        if (item.type === 'userMessage') continue;
        if (item.stepImages) item.stepImages = Array.isArray(item.stepImages)
          ? item.stepImages.filter(n=>typeof n === 'string' && IMAGE_NAME.test(n)).slice(0,12) : [];
        if (item.type === 'imageGeneration') {
          if (typeof item.result === 'string' && item.result && !/^(data:image\/(png|jpeg|webp);base64,)?[A-Za-z0-9+/=\r\n]+$/.test(item.result)) item.result = '';
          if (item.resultFile !== undefined && !IMAGE_NAME.test(String(item.resultFile))) delete item.resultFile;
        }
        if (JSON.stringify(item).length > MAX_TEXT * 4) continue;
        out.push({ type: 'agent', data: { method, params: { item } }, ...(time(e.at) ? { at: time(e.at) } : {}) });
      }
    }
  }
  return out;
}

const MAGIC = {
  png: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  jpg: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: (b) => b.length > 6 && b.toString('ascii', 0, 4) === 'GIF8',
  webp: (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
};

/**
 * Reads an exported chat (the file's text) and makes it a new chat of `sessions`; → the new chat's id.
 * Pictures are written to history-images under the name of their own bytes (sha1), as the history does.
 */
function importChat(sessions, raw) {
  if (typeof raw !== 'string' || !raw.length) throw Error('Dosya boş.');
  let j;
  try {
    j = JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    throw Error('Bu dosya bir Charles sohbeti değil.');
  }
  if (!isObject(j) || j.format !== FORMAT || !isObject(j.chat)) throw Error('Bu dosya bir Charles sohbeti değil.');
  if (Number(j.version) > VERSION) throw Error('Bu sohbet Charles’ın daha yeni bir sürümüyle dışarı aktarılmış. Önce Charles’ı güncelle.');
  const events = cleanEvents(j.chat.events);
  if (!events.some((e) => e.type === 'history-user' || e.type === 'history-local')) throw Error('Bu sohbette mesaj yok.');
  // pictures: kept only when the bytes are a picture of the named type and the name is their hash
  const images = isObject(j.images) ? j.images : {};
  const known = new Set();
  if (sessions.imageDir) {
    for (const [name, data] of Object.entries(images)) {
      const m = IMAGE_NAME.exec(name);
      if (!m || typeof data !== 'string' || data.length > 100 * 1024 * 1024) continue;
      const bytes = Buffer.from(data, 'base64');
      if (!MAGIC[m[1]](bytes)) continue;
      if (crypto.createHash('sha1').update(bytes).digest('hex') !== name.slice(0, 40)) continue;
      const file = path.join(sessions.imageDir, name);
      try {
        if (!fs.existsSync(file)) {
          fs.mkdirSync(sessions.imageDir, { recursive: true });
          fs.writeFileSync(file, bytes);
        }
        known.add(name);
      } catch {}
    }
    // a name whose picture is neither in the file nor already here is dropped (the page then says so)
    for (const name of imageNames(events)) if (!known.has(name) && fs.existsSync(path.join(sessions.imageDir, name))) known.add(name);
  }
  for (const e of events) {
    if (e.type === 'history-user') for (const a of e.attachments || []) if (a.preview && !known.has(a.preview)) delete a.preview;
  }
  const room = sessions.create({
    name: text(j.chat.name, 80).trim() || 'İçeri aktarılan sohbet',
    renamed: true,
    mode: 'chat',
    cwd: null,
    model: typeof j.chat.model === 'string' && j.chat.model.length < 200 ? j.chat.model : null,
    events,
    updatedAt: Date.now(),
  });
  sessions.save();
  return room.id;
}

module.exports = { inlineThumbnails, FORMAT, VERSION, EXTENSION, MAX_FILE_BYTES, fileName, imageNames, exportChat, importChat, cleanEvents };
