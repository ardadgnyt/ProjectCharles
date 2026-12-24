'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { providerOf } = require('./provider-drawing.cjs');
const { poster, parseStoryboard, storyboardPrompt, videoPath, readVideo, omni, renderLocal } = require('./video.cjs');

function videoService({root,app,dialog,win,speech,providers,subagents,safeHandler}) {
  const dir = path.join(app.getPath('userData'),'history-videos');
  let ephemeral;
  const privateIds = new Set();
  // work folders of a Charles that was ended in the middle of a video (a running one is minutes old)
  void (async()=>{
    const temp = app.getPath('temp');
    for (const name of await fs.promises.readdir(temp).catch(()=>[])) {
      if (!/^charles-(?:short-videos|video)-[A-Za-z0-9]{6}$/.test(name)) continue;
      const left = path.join(temp,name);
      const info = await fs.promises.lstat(left).catch(()=>null);
      if (info?.isDirectory() && Date.now()-info.mtimeMs>24*3600*1000)
        await fs.promises.rm(left,{recursive:true,force:true}).catch(()=>{});
    }
  })();
  const load = id => readVideo(privateIds.has(id) ? ephemeral : dir,id);
  app.once('will-quit',()=>{
    try { if (ephemeral) fs.rmSync(ephemeral,{recursive:true,force:true,maxRetries:2}); } catch { /* transient OS lock */ }
  });
  safeHandler('video-read',load);
  safeHandler('video-poster',async id=>{
    const thumb = videoPath(privateIds.has(id) ? ephemeral : dir,id)+'.jpg';
    const info = await fs.promises.lstat(thumb);
    if (!info.isFile() || info.size>1048576) throw Error('Önizleme yok.');
    return 'data:image/jpeg;base64,'+(await fs.promises.readFile(thumb)).toString('base64');
  });
  safeHandler('video-save',async id=>{
    const bytes = await load(id);
    const r = await dialog.showSaveDialog(win.native,{
      defaultPath:path.join(app.getPath('videos'),'Charles-'+id.slice(0,8)+'.mp4'),
      filters:[{name:'MP4',extensions:['mp4']}],
    });
    if (r.canceled || !r.filePath) return false;
    const target = /\.mp4$/i.test(r.filePath) ? r.filePath : r.filePath+'.mp4';
    await fs.promises.writeFile(target,bytes,{flag:target===r.filePath?'w':'wx'});
    return true;
  });
  return async ({agent,temporary,prompt,model,effort,attachments,native,untrusted})=>{
    if (agent.busy) throw Error('Önce çalışan işi durdurun.');
    const id = randomUUID();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12*60*1000)]);
    const emit = (method,params)=>agent.publish('agent',{method,params});
    const item = {id,type:'videoGeneration'};
    const progress = label=>emit('item/started',{item:{...item,label,status:'inProgress'}});
    agent.videoAbort = controller;
    agent.busy = true;
    agent.threadId = null;
    emit('turn/started',{turn:{id}});
    progress(native ? 'Gemini Omni' : 'Sahneler hazırlanıyor…');
    let title = '', portrait = false, narrated = false, muted = false;
    async function create() {
      if (native) {
        if (providerOf(model)!=='gemini' || untrusted || temporary || attachments?.length)
          throw Error('Gemini Omni için Gemini ile normal bir sohbette yalnızca metin kullan.');
        const secret = speech.secret(speech.file);
        if (!secret) throw Error('Sesli Asistan ayarlarında Google API anahtarı tanımla veya yerel Video oluştur seçeneğini kullan.');
        const choice = await dialog.showMessageBox(win.native,{
          type:'question',message:'Gemini Omni ile video oluşturulsun mu?',
          detail:'Yalnızca bu tarif Google’a gönderilecek. Kayıtlı Google API anahtarı kullanılacak ve ücret oluşabilir.',
          buttons:['Vazgeç','Video oluştur'],defaultId:0,cancelId:0,
        });
        if (choice.response!==1) controller.abort();
        signal.throwIfAborted();
        return omni(prompt,speech.encryption.decryptString(Buffer.from(secret,'base64')),signal);
      }
      const work = await fs.promises.mkdtemp(path.join(app.getPath('temp'),'charles-video-'));
      let planner;
      try {
        const raw = await subagents.executeWithProvider({
          task:{model,effort,provider:providerOf(model),readOnly:true,video:true,privateTurn:true,id},
          prompt:storyboardPrompt(prompt),cwd:work,mode:'chat',access:'ask',attachments,signal,
          setAgent:a=>{planner=a;},onAction:()=>{},
        });
        signal.throwIfAborted();
        const plan = parseStoryboard(raw);
        title = plan.scenes[0].title;
        portrait = plan.portrait;
        if (!plan.silent && speech?.piperAvailable && !speech.piperAvailable(plan.language)) {
          plan.silent = true;
          muted = true;
        }
        narrated = !plan.silent;
        return await renderLocal({root,work,plan,speech,renderSvg:providers.renderSvg,signal,progress});
      } finally {
        planner?.stop?.();
        await fs.promises.rm(work,{force:true,recursive:true,maxRetries:3}).catch(()=>{});
      }
    }
    void (async()=>{
      let status = 'completed', error;
      try {
        const bytes = await create();
        signal.throwIfAborted();
        if (temporary) {
          ephemeral ||= fs.mkdtempSync(path.join(app.getPath('temp'),'charles-short-videos-'));
          privateIds.add(id);
        }
        const target = temporary ? ephemeral : dir;
        await fs.promises.mkdir(target,{recursive:true});
        const file = videoPath(target,id);
        try {
          await fs.promises.writeFile(file,bytes,{flag:'wx',signal});
          await poster(root,file,signal).catch(()=>{});
          signal.throwIfAborted();
        } catch(e) {
          if (e.code!=='EEXIST') await Promise.allSettled([file,file+'.jpg'].map(f=>fs.promises.unlink(f)));
          throw e;
        }
        emit('item/completed',{item:{...item,status,videoId:id,native,title,portrait,narrated,...(muted?{muted:true}:{}),bytes:bytes.length}});
      } catch(e) {
        status = controller.signal.aborted?'interrupted':'failed';
        error = {message: status==='interrupted'?'Video oluşturma durduruldu.':signal.aborted?'Video oluşturma zaman aşımına uğradı.':String(e.message || e).slice(0,420)};
        emit('item/completed',{item:{...item,status,label:error.message}});
      } finally {
        // agent.stop() ended this turn already: the next one may be running on the same connection
        if (agent.videoAbort===controller) {
          agent.videoAbort = null;
          agent.busy = false;
          emit('turn/completed',{turn:{id,status,error}});
        }
      }
    })();
    return {turnId:id};
  };
}
module.exports = {videoService};
