'use strict';
const { randomUUID, createHash } = require('node:crypto');
const path = require('node:path');
const { readPicture, writePicture } = require('./clipboard.cjs');
const LIMIT = 64 * 1024 * 1024;

// Only previews and opaque ids cross the renderer boundary. No disk persistence.
function createHistory({ native, clipboard, ClipboardItem, nativeImage, changed, onText }) {
  let entries = [], seq = -1, busy = false, generation = 0, muted = '', stopped = false;
  const list = () => entries.map(({ id, kind, label, thumb, at, pinned }) => ({ id, kind, label, thumb, at, pinned }));
  async function poll() {
    if (busy || stopped) return;
    busy = true;
    const epoch = generation;
    try {
      const info = await native(String(seq));
      if (info == null || typeof info === 'number') return;
      if (info.skip) { seq = info.seq; return; }
      let kind, data, label, thumb;
      if (info.files.length) {
        kind = 'files';
        data = info.files.join('\0');
        label = info.files.map(f => path.basename(f) || f).join(' · ');
      } else {
        const pic = await readPicture(clipboard);
        if (pic) {
          const image = nativeImage.createFromBuffer(pic.bytes);
          if (image.isEmpty()) { seq = info.seq; return; }
          const { width, height } = image.getSize();
          kind = 'image';
          label = width + ' × ' + height;
          thumb = image.resize(width > height ? { width: 100 } : { height: 100 }).toDataURL();
          data = pic.type === 'image/png' ? pic.bytes : image.toPNG();
        } else {
          kind = 'text';
          data = await clipboard.readText();
          label = data;
        }
      }
      if (await native('seq') !== info.seq || stopped || epoch !== generation) return;
      seq = info.seq;
      if (!data) return;
      const size = Buffer.byteLength(data);
      if (size > LIMIT) return;
      const hash = createHash('sha256').update(kind).update(data).digest('hex');
      const previous = entries.find(e => e.hash === hash);
      entries = entries.filter(e => e !== previous);
      entries.unshift({ id: previous?.id || randomUUID(), pinned: previous?.pinned || false, hash, kind, label: label.slice(0, 260), thumb, data, size, at: Date.now() });
      entries.sort((a,b) => Number(b.pinned) - Number(a.pinned));
      let total = 0;
      const end = entries.findIndex((e,i) => i >= 100 || (total += e.size) > LIMIT);
      if (end >= 0) entries.length = end;
      changed();
      if (kind === 'text' && data.length <= 8192 && hash !== muted) onText(data.trim());
      muted = '';
    } catch { /* Explorer can hold the clipboard briefly. Retry this sequence. */ }
    finally { busy = false; }
  }
  let timer;
  return {
    poll,
    start() { timer = setInterval(poll, 320); timer.unref(); },
    stop() { stopped = true; clearInterval(timer); entries = []; },
    async call(action,id) {
      if (action === 'list') return list();
      if (action === 'clear') {
        generation++;
        muted = '';
        entries = [];
        const current = await native('seq');
        generation++;
        entries = [];
        if (typeof current === 'number') seq = current;
        changed();
        return [];
      }
      const entry = entries.find(e => e.id === id);
      if (entry && action === 'pin') {
        entry.pinned = !entry.pinned;
        entries.sort((a,b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
        changed();
        return true;
      }
      if (entry && action === 'remove') {
        entries = entries.filter(e => e !== entry);
        changed();
        return true;
      }
      if (!entry || action !== 'copy') throw Error('Pano öğesi bulunamadı.');
      muted = '';
      if (entry.kind === 'files') {
        const encoded = Buffer.from(entry.data).toString('base64');
        if (!await native('files ' + encoded)) throw Error('Dosyalar panoya kopyalanamadı.');
      } else if (entry.kind === 'text') {
        muted = entry.hash;
        try { await clipboard.writeText(entry.data); }
        catch (error) { if (muted === entry.hash) muted = ''; throw error; }
      } else await writePicture(clipboard, ClipboardItem, entry.data);
      return true;
    },
  };
}
module.exports = { createHistory };
