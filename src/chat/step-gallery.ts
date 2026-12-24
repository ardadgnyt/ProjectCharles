import { lightbox } from './image-card';

// The renderer only accepts content-addressed pictures already held in Charles history.
export function stepGallery(api: any, files: string[], label = 'Görsel önizleme') {
  const strip = document.createElement('div');
  strip.className = 'step-gallery';
  const pending = new Map<Element, () => void>();
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      pending.get(entry.target)?.();
      pending.delete(entry.target);
    }
    if (!pending.size) observer.disconnect();
  });
  for (const name of new Set(files.slice(0, 12))) {
    if (typeof name !== 'string' || !/^[a-f0-9]{40}\.(png|jpg|webp|gif)$/.test(name)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    const alt = label + ' ' + (strip.childElementCount + 1);
    button.setAttribute('aria-label', alt);
    button.dataset.tip = alt;
    const image = document.createElement('img');
    image.alt = alt;
    image.decoding = 'async';
    button.append(image);
    strip.append(button);
    const missing = () => {
      button.classList.add('is-missing');
      button.textContent = 'Görsel açılamadı';
      delete button.dataset.tip;
      button.disabled = true;
    };
    pending.set(button, async () => {
      try {
        image.onload = () => button.classList.add('is-loaded');
        image.onerror = missing;
        image.src = await api.historyImage(name, true).catch(() => api.historyImage(name));
      } catch {
        missing();
      }
    });
    observer.observe(button);
    button.onclick = async () => {
      try {
        const src = await api.historyImage(name);
        if (button.isConnected && button.getClientRects().length) lightbox(src, image.alt, { name });
      } catch {
        missing();
      }
    };
  }
  if (!pending.size) observer.disconnect();
  return strip;
}
