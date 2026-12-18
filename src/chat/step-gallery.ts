import { lightbox } from './image-card';

// The renderer only accepts content-addressed pictures already held in Charles history.
export function stepGallery(api: any, files: string[]) {
  const strip = document.createElement('div');
  strip.className = 'step-gallery';
  const pending = new Map<Element,()=>void>();
  const observer = new IntersectionObserver(entries=>{
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      pending.get(entry.target)?.();
      pending.delete(entry.target);
    }
  });
  for (const name of new Set(files.slice(0,12))) {
    if (typeof name !== 'string' || !/^[a-f0-9]{40}\.(png|jpg|webp|gif)$/.test(name)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    const image = document.createElement('img');
    image.alt = 'Görsel önizleme ' + (strip.childElementCount + 1);
    image.decoding = 'async';
    button.append(image);
    strip.append(button);
    const missing = () => {
      button.textContent = 'Görsel açılamadı';
      button.disabled = true;
    };
    pending.set(button,async ()=>{
      try {
        image.onerror = missing;
        image.src = await api.historyImage(name,true).catch(()=>api.historyImage(name));
      } catch { missing(); }
    });
    observer.observe(button);
    button.onclick = async () => {
      try {
        const src = await api.historyImage(name);
        if (button.isConnected && button.getClientRects().length) lightbox(src,image.alt,{name});
      } catch { missing(); }
    };
  }
  return strip;
}
