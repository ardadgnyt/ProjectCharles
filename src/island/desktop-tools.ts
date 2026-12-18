import { el, icon, iconButton } from '../workspace/icons';

const btn = (text: string, click: () => void, cls = '') => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = click;
  return b;
};
const field = (label: string, placeholder = label) => {
  const input = el('input');
  input.placeholder = placeholder;
  input.setAttribute('aria-label', label);
  input.autocomplete = 'off';
  input.spellcheck = false;
  return input;
};
const check = (name: string) => {
  const input = field(name);
  input.type = 'checkbox';
  return {input, label: el('label','dt-check',input,name)};
};
const img = (src: string) => Object.assign(el('img'),{src,alt:''});
const row = (...children: HTMLElement[]) => el('div','dt-row',...children);
function feedback() {
  const note = el('div','dt-note');
  note.setAttribute('role','status');
  const run = async (fn: () => Promise<void>) => {
    note.textContent = '';
    try { await fn(); } catch (e: any) { note.textContent = String(e.message || e).slice(-220); }
  };
  return {note,run};
}

export function historyTool(api: any) {
  const {note,run} = feedback();
  const list = el('div','dt-list dt-grid');
  const search = field('Panoda ara');
  const clear = btn('Geçmişi temizle', () => run(async () => {
    await api.historyItems('clear');
    search.value = '';
    list.replaceChildren();
    refresh();
  }));
  clear.prepend(icon('trash'));
  const root = el('div','desktop-tool',row(el('div','dt-input',icon('search'),search),clear),note,list);
  let entries: any[] = [];
  let serial = 0;
  function paint() {
    const q = search.value.toLocaleLowerCase('tr');
    const nodes = entries.filter(e => e.label.toLocaleLowerCase('tr').includes(q)).map(e => {
      const button = btn('', () => run(async () => {
        await api.historyItems('copy',e.id);
        note.textContent = 'Panoya kopyalandı';
      }), 'dt-entry');
      const type = e.kind === 'files' ? 'Dosya' : e.kind === 'image' ? 'Görsel' : 'Metin';
      const label = el('span','dt-excerpt',e.label);
      label.translate = false;
      button.setAttribute('aria-label', type + ' · ' + e.label);
      button.append(e.thumb ? img(e.thumb) : label,
        el('small','dt-caption',icon(e.kind === 'files' ? 'folder' : e.thumb ? 'window' : 'copy'),
          type + ' · ' + new Date(e.at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})));
      const change = (action: string) => run(async () => {
        await api.historyItems(action,e.id);
        refresh();
      });
      const pin = iconButton('pin',e.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle',()=>change('pin'),'dt-icon');
      pin.setAttribute('aria-pressed',String(!!e.pinned));
      const remove = iconButton('x','Kaldır',()=>change('remove'),'dt-icon');
      return el('div','dt-tile',button,el('div','dt-tools',remove,pin));
    });
    list.replaceChildren(...(nodes.length ? nodes : [el('small','',q ? 'Eşleşme yok' : 'Bu oturumda kopyaladığın öğeler burada görünür.')]));
    clear.disabled = !entries.length;
  }
  function refresh() {
    const current = ++serial;
    void api.historyItems('list').then((data: any[]) => {
      if (current !== serial || !root.isConnected) return;
      entries = data;
      paint();
    }).catch((e: Error) => { note.textContent = e.message; });
  }
  api.onHistoryChanged?.(() => { if (root.isConnected && root.getClientRects().length) refresh(); });
  search.oninput = paint;
  return { root, refresh, hide() { serial++; entries = []; list.replaceChildren(); note.textContent = search.value = ''; } };
}

type Offer = { url: string; clip: boolean };
const states: Record<string,string> = {
  queued:'Sırada', downloading:'İndiriliyor', processing:'Dönüştürülüyor', done:'Tamamlandı',
  pausing:'Duraklatılıyor', paused:'Duraklatıldı', canceled:'İptal edildi', error:'Hata',
};
export function downloadTool(api: any) {
  const {note,run} = feedback();
  const link = field('Medya bağlantısı','https://…');
  link.type = 'url';
  const preview = el('div','dt-preview');
  const watch = check('Bağlantıları algıla');
  const trim = check('Kes');
  const start = field('Başlangıç','00:00');
  start.value = '00:00';
  const end = field('Bitiş','00:30');
  const range = row(el('small','','Başlangıç'),start,el('small','','Bitiş'),end);
  range.hidden = true;
  const quality = el('select');
  let format = 'mp4';
  const formats = el('div','dt-formats');
  formats.setAttribute('role','group');
  const modes = ['mp4','mp3','file'].map((key,i) => {
    const b = btn(['MP4','MP3','Dosya'][i], () => { if (format !== key) { format = key; options(); } });
    b.prepend(icon(['play','music','file'][i]));
    b.value = key;
    formats.append(b);
    return b;
  });
  formats.setAttribute('aria-label','Biçim');
  quality.setAttribute('aria-label','Kalite');
  const jobs = el('div','dt-list dt-jobs');
  const call = (action: string,args?: any) => api.downloads(action,args);
  let meta: any = null, probe = 0, seq = 0, lastOffer = 0;
  const submit = btn('İndir', () => run(async () => {
    submit.disabled = true;
    try {
      const url = link.value.trim();
      if (!url) throw Error('Bir bağlantı gir veya panodan yapıştır.');
      await call('enqueue',{url, format,
        ...(format === 'mp3' ? {bitrate:+quality.value} : {quality:+quality.value || 1080}),
        clip: trim.input.checked ? {start:start.value.trim(),end:end.value.trim()} : null});
      note.textContent = 'Kuyruğa eklendi';
      void refresh();
    } finally { submit.disabled = false; }
  }),'dt-primary');
  function updateClip() {
    range.hidden = !trim.input.checked;
    submit.replaceChildren(icon('download'),range.hidden ? 'İndir' : 'Kes ve indir');
  }
  function options() {
    for (const b of modes) {
      b.hidden = b.value === 'mp4' && meta?.kind === 'audio';
      b.setAttribute('aria-pressed',String(b.value === format));
    }
    const audio = format === 'mp3', file = format === 'file';
    const values = audio ? [320,192,128] : meta?.heights?.length ? meta.heights : [2160,1440,1080,720,480,360];
    quality.replaceChildren(...values.map((n: number) => new Option(n + (audio ? ' kbps' : 'p'),String(n))));
    if (!audio && values.includes(1080)) quality.value = '1080';
    quality.hidden = trim.label.hidden = file;
    if (file) trim.input.checked = false;
    updateClip();
  }
  function reset() {
    probe++;
    meta = null;
    preview.replaceChildren();
    format = 'mp4';
    options();
  }
  reset();
  function inspect() {
    const url = link.value.trim();
    const mine = ++probe;
    preview.replaceChildren(el('small','','Bağlantı inceleniyor…'));
    void run(async () => {
      let info;
      try { info = await call('inspect',{url}); }
      catch(e) { if (mine !== probe) return; preview.replaceChildren(); throw e; }
      if (mine !== probe) return;
      meta = info;
      const desc = [info.author,info.duration ? Math.floor(info.duration/60) + ':' + String(Math.floor(info.duration%60)).padStart(2,'0') : ''].filter(Boolean).join(' · ');
      const title = el('strong','dt-cut',info.title);
      title.translate = false;
      preview.replaceChildren(row(...(info.thumb ? [img(info.thumb)] : []), el('div','dt-details',title,el('small','dt-cut',desc))));
      if (info.kind === 'audio') { format = 'mp3'; }
      if (info.kind === 'file') format = 'file';
      options();
    });
  }
  function load(offer: Offer) {
    if (!offer.url) return;
    link.value = offer.url;
    trim.input.checked = offer.clip;
    start.value = '00:00';
    end.value = '';
    reset();
    inspect();
  }
  link.oninput = reset;
  link.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); inspect(); } };
  trim.input.onchange = () => {
    updateClip();
    if (!range.hidden) start.focus();
  };
  watch.input.onchange = () => run(async () => { await call('settings',{watch:watch.input.checked}); await refresh(); });
  const paste = btn('Yapıştır',() => run(async () => load({url:await call('clipboard'),clip:false})));
  const copy = btn('Kopyala',() => run(async () => {
    if (!link.value.trim()) throw Error('Önce bir bağlantı gir.');
    await api.copy(link.value.trim());
    note.textContent = 'Panoya kopyalandı';
  }));
  const folder = btn('Klasörü aç',() => run(async () => { await call('folder'); }));
  const choose = btn('Konum',() => run(async () => { await call('chooseFolder'); await refresh(); }));
  function compact(button: HTMLButtonElement, glyph: string) {
    button.dataset.tip = button.textContent || '';
    button.setAttribute('aria-label',button.dataset.tip);
    button.className = 'dt-icon';
    button.replaceChildren(icon(glyph));
    return button;
  }
  paste.prepend(icon('clipboard'));
  folder.prepend(icon('folder'));
  choose.prepend(icon('location'));
  trim.label.classList.add('dt-trim');
  trim.label.insertBefore(icon('scissors'),trim.input.nextSibling);
  range.classList.add('dt-range');
  const source = el('div','dt-input',icon('link'),link,compact(copy,'copy'),paste,compact(btn('İncele',inspect),'search'));
  const controls = row(formats,quality,trim.label,submit);
  controls.classList.add('dt-controls');
  const settings = row(watch.label,choose,folder);
  settings.classList.add('dt-settings');
  const root = el('div','desktop-tool dt-download',source,preview,controls,range,settings,note,jobs);
  function jobRow(job: any) {
    const pending = ['queued','downloading'].includes(job.status);
    const control = (label: string, action: string, glyph: string) => compact(btn(label, () => run(async () => {
      await call(action === 'reveal' ? 'reveal' : 'control',{id:job.id,action});
      await refresh();
    })), glyph);
    const name = el('span','dt-cut',job.title);
    name.translate = false;
    const percent = Math.round(job.progress || 0);
    const status = [job.format.toUpperCase(),states[job.status],pending || job.status === 'processing' ? percent+'%' : ''].filter(Boolean).join(' · ');
    const details = el('div','dt-details',name,el('small','',status));
    if (job.status === 'error') details.append(el('small','dt-error',String(job.error).slice(-180)));
    if (pending || job.status === 'processing') {
      const track = el('progress');
      track.max = 100;
      track.value = percent;
      track.setAttribute('aria-label',job.title);
      details.append(track);
    }
    const line = row(details);
    if (pending) line.append(control('Duraklat','pause','pause'));
    if (['paused','error'].includes(job.status)) line.append(control('Devam','resume','play'));
    if (job.status === 'done') line.append(control('Göster','reveal','folder'));
    else if (!['pausing','canceled'].includes(job.status)) line.append(control('İptal','cancel','x'));
    return line;
  }
  async function refresh(offer?: Offer) {
    const own = ++seq;
    if (offer) load(offer);
    try {
      const state = await call('state');
      if (own !== seq || !root.isConnected) return;
      watch.input.checked = state.settings.watch;
      choose.dataset.tip = state.settings.outputDir;
      if (state.candidate && state.candidate.at > lastOffer) {
        lastOffer = state.candidate.at;
        if (!offer && !link.value && state.settings.watch) {
          link.value = state.candidate.url;
          reset();
        }
      }
      jobs.replaceChildren(...state.jobs.slice().reverse().filter((j:any) => j.status !== 'canceled').map(jobRow));
      if (!state.ready) note.textContent = 'yt-dlp veya FFmpeg bulunamadı.';
    } catch(e: any) { note.textContent = e.message; }
  }
  api.onDownloadsChanged?.(() => {
    if (root.isConnected && root.getClientRects().length) void refresh();
  });
  return {root,refresh};
}
