// Extract PDFs off the main thread. Chat providers have no local filesystem tools.
const { execFile } = require('node:child_process');
const path = require('node:path');
function pdfText(file, { details = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(__dirname, 'pdf-text.cjs'), file, ...(details ? ['--details'] : [])], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true,
      // v0.9.24: a book-sized PDF takes minutes and much more text than fits in a message
      timeout: 300000, maxBuffer: 256 * 1024 * 1024, encoding: 'utf8',
    }, (error, text) => {
      if (error) return reject(Error(path.basename(file) + ': PDF okunamadı; dosya bozuk veya parola korumalı olabilir.'));
      let doc;
      try {
        doc = details ? JSON.parse(text) : { text };
      } catch {
        return reject(Error('PDF metni çözümlenemedi.'));
      }
      if (!details && !doc.text.trim()) return reject(Error('PDF içinde okunabilir metin yok. Taranmış belgede önce OCR kullan veya sayfaları görsel olarak GPT’ye ekle.'));
      resolve(details ? doc : doc.text.slice(0, 900000));
    });
  });
}

// A batch bounds temporary disk use, never the number of pages in a document.
async function scanPages(renderer, file, numbers, signal, consume) {
  const fs = require('node:fs/promises');
  const { randomUUID } = require('node:crypto');
  const dir = path.dirname(file);
  for (let offset = 0; offset < numbers.length; offset += 16) {
    signal?.throwIfAborted();
    const batch = numbers.slice(offset, offset + 16);
    const output = await renderer.convert(file, { target: 'png', pages: batch.join(','), dpi: 150, outDir: dir, signal });
    const files = new Map();
    if (batch.length === 1) files.set(batch[0], output);
    else {
      for (const name of await fs.readdir(output)) {
        const match = /_(\d+)\.png$/i.exec(name);
        if (match) files.set(Number(match[1]), path.join(output, name));
      }
    }
    const missing = batch.filter((n) => !files.has(n));
    for (const [number, source] of files) {
      const dest = path.join(dir, randomUUID() + '.png');
      await fs.rename(source, dest);
      files.set(number, dest);
    }
    if (batch.length > 1) await fs.rmdir(output);
    if (missing.length) throw Error('PDF sayfaları çizilemedi: ' + missing.join(', '));
    for (const number of batch) {
      signal?.throwIfAborted();
      await consume(number, files.get(number));
    }
  }
}

async function readScan(file, signal) {
  const { helperJob, helperPath } = require('./helper-job.cjs');
  const helper = helperPath(path.resolve(__dirname, '..', '..'));
  const [row] = await helperJob(helper, '--ocr', { file, lang: '' }, { signal });
  return row?.lines?.map((line) => line.text).join('\n').trim() || '';
}

async function pdfPages(file, { renderer, signal, room }) {
  let pages;
  try {
    pages = await pdfText(file, { details: true });
  } catch (error) {
    if (!renderer || signal?.aborted) throw error;
    const info = await renderer.info(file, { signal });
    pages = Array(info.pages).fill(null);
  }
  if (!pages?.length) throw Error('PDF sayfaları okunamadı.');
  let left = room;
  const parts = [], render = [], pictures = [];
  function include(number, text) {
    const part = '[Sayfa ' + number + ']\n' + text + '\n';
    if (part.length > left) return false;
    left -= part.length;
    parts[number - 1] = part;
    return true;
  }
  for (let i = 0; i < pages.length; i++) {
    const text = pages[i];
    if (!text || (renderer && /^\s*\d+\s*$/.test(text)) || !include(i + 1, text)) render.push(i + 1);
  }
  if (render.length && !renderer) throw Error('PDF’nin tüm sayfalarını okumak için Windows PDF desteği gerekli.');
  await scanPages(renderer, file, render, signal, async (number, png) => {
    // OCR reduces the number of images in long scans. Keep the original page
    // when OCR is unavailable, sparse, or the text budget has been filled.
    if (left > 0 && (!pages[number - 1] || /^\d+$/.test(pages[number - 1]))) {
      const text = await readScan(png, signal).catch(() => '');
      signal?.throwIfAborted();
      if (text.length >= 60 && include(number, text)) {
        await require('node:fs/promises').unlink(png);
        return;
      }
    }
    pictures.push({ number, path: png });
  });
  return { count: pages.length, text: parts.join(''), pictures };
}
module.exports = { pdfText, pdfPages };
