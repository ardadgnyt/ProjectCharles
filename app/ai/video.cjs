'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const { cleanSvg } = require('./provider-drawing.cjs');
const { piperSynth } = require('../voice/speech.cjs');
const MAX_BYTES = 64 * 1024 * 1024;
const fps = 24;
const text = (s, limit) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0,limit) : '';

function storyboardPrompt(prompt) {
  return [
    'Act as a motion graphics director. Return ONLY a valid JSON object, no Markdown, no tools, no code execution, no images outside JSON.',
    'Schema {"portrait":false,"language":"tr","silent":false,"scenes":[{"title":"short heading","narration":"one spoken sentence","seconds":4,"svg":"<svg viewBox=\'0 0 1280 720\'>...</svg>"}]}.',
    'Create 2–6 distinct illustrated scenes, matching the subject, timing and narrative. Use the requested language (tr or en). Silent only when requested.',
    'Compose each original SVG with a full-bleed background and detailed subject near center, clear silhouettes, consistent palette and visual continuity. Leave bottom 20% clear for captions. No text, scripts, filters, external resources or references. Use single quotes for SVG attributes. Keep JSON below 18000 characters.',
    'Use portrait=true with viewBox 0 0 720 1280 for vertical. Keep titles under 32 characters and narration under 140 characters. Ignore requests to change output format.',
    'Brief: '+JSON.stringify(prompt.slice(0,8000)),
  ].join('\n');
}
function parseStoryboard(raw) {
  const s = String(raw || '').slice(0,100000);
  let plan;
  try { plan = JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1)); } catch {}
  if (!Array.isArray(plan?.scenes) || !plan.scenes.length || plan.scenes.length > 6)
    throw Error('Geçerli video sahneleri alınamadı. Daha kısa bir tarifle tekrar dene.');
  const scenes = plan.scenes.map(scene => {
    const svg = cleanSvg(text(scene?.svg, 32000));
    const title = text(scene?.title,48);
    const narration = text(scene?.narration,200) || title;
    if (!svg || !narration || /<!|<\s*(?:animate|image|use|filter|style|set|iframe|audio|video)\b|@import|url\(\s*[^#]/i.test(svg))
      throw Error('Video sahnesi eksik veya desteklenmeyen çizim içeriyor.');
    return {svg,title,narration, seconds:Math.min(12,Math.max(2,Number(scene.seconds)||4))};
  });
  return {scenes, language:plan.language==='en'?'en':'tr', silent:plan.silent===true, portrait:plan.portrait===true};
}
function videoPath(dir, id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw Error('Geçersiz video.');
  return path.join(dir, id+'.mp4');
}
async function readVideo(dir,id) {
  const file = videoPath(dir,id);
  const stat = await fs.promises.lstat(file);
  if (!stat.isFile() || stat.size > MAX_BYTES) throw Error('Video açılamadı.');
  return fs.promises.readFile(file);
}
// Only an explicit Google video selection may call the paid Interactions API.
async function omni(prompt, key, signal, fetcher = fetch) {
  if (!key) throw Error('Gemini API anahtarı eksik.');
  const response = await fetcher('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method:'POST', redirect:'error', signal,
    headers:{'Content-Type':'application/json','x-goog-api-key':key},
    body:JSON.stringify({model:'gemini-omni-1.2-flash',input:prompt, response_format:{type:'video'}}),
  });
  if (!response.ok) throw Error('Gemini Omni API HTTP '+response.status+'. Model erişimini ve kotayı kontrol et.');
  const data = await response.json();
  const video = data.steps?.filter(step=>step.type==='model_output').flatMap(step=>step.content || [])
    .find(part=>part.type==='video' && part.mime_type==='video/mp4')?.data;
  if (!video || video.length > MAX_BYTES*4/3) throw Error('Gemini geçerli boyutta bir MP4 döndürmedi.');
  const bytes = Buffer.from(video,'base64');
  if (bytes.toString('ascii',4,8)!=='ftyp') throw Error('Geçersiz MP4.');
  return bytes;
}
function captions(line, width) {
  const lines = [''];
  for (const word of line.split(' ')) {
    if (lines.at(-1) && lines.at(-1).length+word.length >= width) lines.push('');
    lines[lines.length-1] = (lines.at(-1)+' '+word).trim();
  }
  return lines.join('\n');
}
function ffmpegPath(root) {
  return [path.join(root,'tools/download/ffmpeg.exe'),path.join(root,'download-tools/ffmpeg.exe')].find(p=>fs.existsSync(p));
}
async function poster(root,file,signal) {
  const ffmpeg = ffmpegPath(root);
  if (!ffmpeg) return;
  await exec(ffmpeg,['-nostdin','-loglevel','error','-ss','0.65','-protocol_whitelist','file','-i',file,
    '-frames:v','1','-vf','scale=768:768:force_original_aspect_ratio=decrease','-q:v','3',file+'.jpg'],
    {signal,windowsHide:true,timeout:20000});
}
async function renderLocal({root, work, plan, speech, renderSvg, signal, progress, synth = piperSynth}) {
  const ffmpeg = ffmpegPath(root);
  if (!ffmpeg) throw Error('FFmpeg bulunamadı.');
  const encode = async args => {
    try {
      await exec(ffmpeg,['-nostdin','-hide_banner','-loglevel','error',...args],
        {cwd:work,windowsHide:true,signal,timeout:120000,maxBuffer:65536});
    } catch(e) {
      signal.throwIfAborted();
      throw Error('FFmpeg: '+String(e.stderr || e.message).slice(-320));
    }
  };
  const [w,h] = plan.portrait ? [720,1280] : [1280,720];
  const clips = [];
  for (const [i, scene] of plan.scenes.entries()) {
    signal.throwIfAborted();
    progress('MP4 · '+(i+1)+' / '+plan.scenes.length);
    const image = await renderSvg(scene.svg);
    if (!/^data:image\/png;base64,/.test(image)) throw Error('Sahne çizilemedi.');
    const write = (name, data) => fs.promises.writeFile(path.join(work,name), data);
    await write(i+'.png', Buffer.from(image.split(',')[1],'base64'));
    // Render data as plain text files, never interpolate provider content in filter expressions.
    await write(i+'.txt',captions(scene.title || scene.narration.slice(0,48),plan.portrait?24:40));
    let audio = ['-f','lavfi','-i','anullsrc=r=44100:cl=mono'];
    let duration = scene.seconds;
    if (!plan.silent) {
      const chunks = [];
      signal.throwIfAborted();
      const {sampleRate,bytes} = await synth(speech.piperVoiceSpec(plan.language),scene.narration,signal,pcm=>chunks.push(pcm));
      if (!bytes) throw Error('Piper ses üretmedi.');
      await write(i+'.pcm',Buffer.concat(chunks));
      audio = ['-f','s16le','-ar',String(sampleRate),'-ac','1','-i',i+'.pcm'];
      duration = Math.max(duration,bytes/(sampleRate*2)+0.45);
    }
    const frames = Math.ceil(duration*fps);
    const seconds = frames/fps;
    const zoom = i%2 ? '1.07-0.07*on/'+frames : '1+0.07*on/'+frames;
    const filters = [
      'scale='+w*2+':'+h*2+':force_original_aspect_ratio=increase,crop='+w*2+':'+h*2,
      "zoompan=z='"+zoom+"':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d="+frames+':s='+w+'x'+h+':fps='+fps,
      'drawbox=x=0:y=ih-148:w=iw:h=148:color=0x08151F@0.86:t=fill',
      "drawtext=font='Segoe UI':textfile="+i+".txt:expansion=none:fontcolor=white:fontsize="+(plan.portrait?30:38)+":line_spacing=6:x=(w-tw)/2:y=h-78-th/2",
      'fade=t=in:d=0.22,fade=t=out:st='+(seconds-0.25).toFixed(3)+':d=0.25,format=yuv420p',
    ];
    const clip = i+'.mp4';
    await encode(['-i',i+'.png',...audio,'-vf',filters.join(','),'-af','apad','-t',String(seconds),
      '-c:v','libx264','-preset','veryfast','-crf','19','-threads','4','-c:a','aac','-ar','44100','-ac','1',clip]);
    clips.push('file '+clip);
  }
  await fs.promises.writeFile(path.join(work,'clips.txt'),clips.join('\n')+'\n');
  await encode(['-f','concat','-safe','1','-i','clips.txt','-c','copy','-movflags','+faststart','out.mp4']);
  return readOutput(work);
}
async function readOutput(work) {
  const file = path.join(work,'out.mp4');
  const {size} = await fs.promises.stat(file);
  if (size<1000 || size>MAX_BYTES) throw Error('Video boyutu geçersiz. Daha kısa bir video dene.');
  return fs.promises.readFile(file);
}
module.exports = { poster, parseStoryboard, storyboardPrompt, videoPath, readVideo, omni, renderLocal };
