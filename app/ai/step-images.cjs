'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { resolveInside } = require('../core/file-preview.cjs');
const LOCAL = /^[a-z]:[\\/]/i;
const LIMIT = 10 * 1024 * 1024;
const TYPE = /^data:image\/(png|jpeg|gif|webp);base64,/i;
const IMAGE = new Set(['input_image','inputImage','image','image_url','output_image']);
function picture(bytes) {
  if (bytes.length < 100 || bytes.length > LIMIT) return null;
  const type = bytes.readUInt32BE(0) === 0x89504e47 ? 'png'
    : bytes.readUInt16BE(0) === 0xffd8 ? 'jpeg'
    : bytes.toString('ascii',0,3)==='GIF' ? 'gif'
    : bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' ? 'webp' : null;
  return type && 'data:image/'+type+';base64,'+bytes.toString('base64');
}
function decode(block) {
  const raw = block.image_url?.url ?? block.image_url ?? block.imageUrl ?? block.url ?? block.data ?? block.source?.data;
  if (typeof raw !== 'string' || raw.length > LIMIT * 1.4) return null;
  const data = raw.replace(TYPE,'');
  if (!/^[a-zA-Z0-9+/=\r\n]+$/.test(data)) return null;
  return picture(Buffer.from(data,'base64'));
}
// `anywhere`: the turn had "Tam erişim", so the agent could open any picture on a local drive (never a
// network path: opening one would sign in to that computer).
function locate(file, roots, anywhere) {
  try { return resolveInside(file,roots); } catch (error) {
    if (!anywhere || typeof file !== 'string' || file.length > 2000 || file.includes('\0') || !LOCAL.test(file)) throw error;
    const real = fs.realpathSync(file);
    if (!LOCAL.test(real)) throw error;
    return real;
  }
}
// Called only for events directly received from an agent. Never read paths from imported chats,
// arbitrary tool text, arguments, URLs or hidden reasoning. Store pictures like generated images.
function capture(item, {dir,roots=[],anywhere=false,store,seen}) {
  if (!dir || !item) return item;
  const files = new Set();
  function save(data) {
    if (!data || files.size >= 12) return;
    const file = store(dir,data);
    // Inspections belong to the specific call, even if a preview already used these bytes.
    if (item.type === 'imageView') { if (file) files.add(file); return; }
    if (file && !seen?.has(file)) { files.add(file); seen?.add(file); }
  }
  const next = {...item};
  delete next.stepImages;
  delete next.pictures;
  if (item.type === 'imageView' && !item.error && item.status !== 'failed') {
    try {
      const full = locate(item.path,roots,anywhere);
      const stat = fs.statSync(full);
      if (stat.isFile() && stat.size <= LIMIT && /\.(png|jpg|jpeg|gif|webp)$/i.test(full))
        save(picture(fs.readFileSync(full)));
    } catch { /* a remote Codex process can supply the bytes in a separate output event */ }
    // The path is out of reach or the file is gone: what the tool itself returned to the model.
    if (!files.size && Array.isArray(item.pictures))
      for (const block of item.pictures) if (IMAGE.has(block?.type)) save(decode(block));
  }
  function clean(value) {
    if (Array.isArray(value)) return value.flatMap(block=>{
      if (!IMAGE.has(block?.type)) return [block];
      if (files.size < 12) save(decode(block));
      return [];
    });
    if (!value || typeof value !== 'object') return value;
    const result = {...value};
    for (const k of ['content','contentItems']) if (Array.isArray(result[k])) result[k] = clean(result[k]);
    return result;
  }
  if (['dynamicToolCall','mcpToolCall','functionCallOutput','toolImages'].includes(item.type)) {
    for (const k of ['result','contentItems','output']) if (item[k] != null) next[k] = clean(item[k]);
  }
  if (files.size) {
    next.stepImages = [...files];
    if (item.type === 'functionCallOutput') next.type = 'toolImages';
  }
  return next;
}
// Opt-in raw items are not forwarded. Only a function's typed image output can become a step.
function rawPictures(item) {
  if (!['function_call_output','custom_tool_call_output'].includes(item?.type) || !Array.isArray(item.output)) return null;
  const output = item.output.filter(b=>IMAGE.has(b?.type));
  if (!output.length) return null;
  return {type:'toolImages',id:'pictures-'+(item.call_id || item.id || require('node:crypto').randomUUID()),output};
}
module.exports = { capture, rawPictures };
