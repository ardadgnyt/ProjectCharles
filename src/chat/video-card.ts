import { icon } from '../workspace/icons';

export function videoCard(node: HTMLElement, item: any, api: any, notice: (msg:string)=>void, t:(s:string)=>string) {
  node.replaceChildren();
  if (item.status !== 'completed') {
    node.setAttribute('role','status');
    node.textContent = t(item.label || 'Video oluştur');
    return;
  }
  node.removeAttribute('role');
  const play = document.createElement('button');
  const save = document.createElement('button');
  play.type = save.type = 'button';
  const frame = document.createElement('div');
  frame.className = 'clip-frame' + (item.portrait ? ' portrait' : '');
  const footer = document.createElement('div');
  footer.className = 'clip-footer';
  const info = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = item.title || (item.native ? 'Gemini Omni' : 'Charles');
  const meta = document.createElement('span');
  meta.textContent = ['MP4', item.narrated ? 'Piper' : item.muted ? t('Sessiz · Piper sesi kurulu değil') : '', item.bytes ? (item.bytes / 1048576).toFixed(1)+' MB' : ''].filter(Boolean).join('  ·  ');
  info.append(title,meta);
  play.className = 'clip-play';
  play.setAttribute('aria-label', t('Videoyu oynat'));
  play.append(icon('play'));
  save.className = 'clip-save';
  save.setAttribute('aria-label',t('MP4 olarak kaydet'));
  save.dataset.tip = t('MP4 olarak kaydet');
  save.append(icon('download'));
  const cover = document.createElement('img');
  cover.alt = '';
  void api.videoPoster(item.videoId).then((src:string)=>{
    if (/^data:image\/jpeg;base64,/.test(src)) cover.src = src;
  }).catch(()=>cover.remove());
  frame.append(cover,play);
  footer.append(info,save);
  node.append(frame,footer);
  play.onclick = async () => {
    play.disabled = true;
    try {
      const data = await api.videoRead(item.videoId);
      if (!play.isConnected) return;
      const video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      const url = URL.createObjectURL(new Blob([data],{type:'video/mp4'}));
      const cleanup = () => { URL.revokeObjectURL(url); observer.disconnect(); };
      const observer = new MutationObserver(() => {
        if (!video.isConnected) { video.pause(); cleanup(); }
      });
      observer.observe(document.body,{subtree:true,childList:true});
      video.onerror = () => {
        cleanup();
        frame.replaceChildren(cover,play);
        play.disabled = false;
        notice(t('Video yüklenemedi.'));
      };
      video.src = url;
      frame.replaceChildren(video);
      await video.play().catch(()=>{});
    } catch {
      play.disabled = false;
      notice(t('Video yüklenemedi.'));
    }
  };
  save.onclick = async () => {
    save.disabled = true;
    try { await api.videoSave(item.videoId); }
    catch(e) { notice((e as Error).message); }
    finally { save.disabled = false; }
  };
}
