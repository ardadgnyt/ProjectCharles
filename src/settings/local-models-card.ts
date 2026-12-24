// v1.2.4: Ayarlar → AI Modelleri → Local. The uncensored local models that run on this computer
// (app/ai/local-models.cjs). Nothing is downloaded until a model's own İndir button is pressed; each row
// says what the model needs, how it would run on this computer, and whether its vision file is present.
import { t, uiLanguage, type Language } from './i18n';
import { percent } from './time-units';
import { stateLine } from './connected-state';

type Needs = { ram: number; vram: number };
type Row = {
  id: string;
  name: string;
  about: string;
  bytes: number;
  visionBytes?: number;
  helper?: 'vision' | 'tools' | '';
  helperVision?: boolean;
  helperTools?: boolean;
  sees?: boolean;
  min: Needs;
  rec: Needs;
  page: string;
  fit: 'good' | 'slow' | 'low';
  state: 'none' | 'partial' | 'queued' | 'runtime' | 'downloading' | 'verifying' | 'installed';
  got: number;
  total: number;
  speed: number;
  error: string;
  running: boolean;
};
type List = { hardware: Needs; models: Row[] };

const LOCALES: Record<Language, string> = { tr: 'tr-TR', en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', zh: 'zh-CN' };
const number = (n: number, digits = 1) => n.toLocaleString(LOCALES[uiLanguage()], { maximumFractionDigits: digits });
/** Decimal GB (or MB under 1 GB), as Hugging Face and drives count (a 5.63 GB / 624 MB file). */
const size = (bytes: number) => (bytes < 1e9 ? number(bytes / 1e6, 0) + ' MB' : number(bytes / 1e9) + ' GB');
const ratio = (got: number, total: number) =>
  total < 1e9 ? number(got / 1e6, 0) + ' / ' + size(total) : number(got / 1e9) + ' / ' + size(total);
const FIT = { good: 'Bu bilgisayara uygun', slow: 'Bu bilgisayarda yavaş çalışır', low: 'Bu bilgisayar için fazla büyük' };
const active = (m: Pick<Row, 'state'>) =>
  m.state === 'queued' || m.state === 'runtime' || m.state === 'downloading' || m.state === 'verifying';

/** Bytes of the model file itself (`total - visionBytes`), or `total` when there is no vision file. */
function modelBytes(m: Pick<Row, 'total' | 'visionBytes'>) {
  const vision = m.visionBytes || 0;
  return vision > 0 && m.total > vision ? m.total - vision : m.total;
}

/** Installed model whose vision file (`mmproj`) is still missing. */
export function needsVision(m: Pick<Row, 'state' | 'visionBytes' | 'sees'>) {
  return m.state === 'installed' && (m.visionBytes || 0) > 0 && !m.sees;
}

/** Active download that is already past the model file and working on the vision file. */
function visionJob(m: Pick<Row, 'state' | 'got' | 'total' | 'visionBytes' | 'sees'>) {
  const vision = m.visionBytes || 0;
  if (!vision || m.sees || !active(m) || m.state === 'runtime') return false;
  const base = modelBytes(m);
  if (base <= 0 || m.total <= base) return false;
  return m.state === 'verifying' ? m.got > base : m.got >= base;
}

/** Progress range for the bar and status text: vision-only when working on or resuming vision, total otherwise. */
function progressData(m: Pick<Row, 'state' | 'got' | 'total' | 'visionBytes' | 'sees'>) {
  const vision = m.visionBytes || 0;
  if (vision > 0 && (needsVision(m) || visionJob(m))) {
    const got = Math.max(0, Math.min(vision, m.got - modelBytes(m)));
    return { got, total: vision, vision: true };
  }
  return { got: Math.max(0, m.got), total: m.total, vision: false };
}

/** True when the model itself can already answer (even while its vision file is being added). */
function modelReady(m: Pick<Row, 'state' | 'got' | 'total' | 'visionBytes' | 'sees'>) {
  return m.state === 'installed' || visionJob(m);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
function write(n: HTMLElement, text: string) {
  if (n.textContent !== text) n.textContent = text;
}

/** "16 GB RAM · 8 GB ekran kartı belleği" */
export function needsText({ ram, vram }: Needs) {
  const parts = [t('{n} GB RAM').replace('{n}', number(ram))];
  if (vram) parts.push(t('{n} GB ekran kartı belleği').replace('{n}', number(vram)));
  return parts.join(' · ');
}

/** Label of a row's main download / stop / retry button ('' when nothing needs to be downloaded). */
export function actionText(
  m: Pick<Row, 'state' | 'got' | 'total'> & Partial<Pick<Row, 'visionBytes' | 'sees' | 'error'>>,
) {
  if (active(m)) return t('Durdur');
  if (needsVision(m)) {
    if (m.error) return t('Tekrar dene');
    return progressData(m).got > 0 ? t('Görme dosyasına devam et') : t('Görme dosyasını indir');
  }
  if (m.state === 'installed') return '';
  if (m.error) return t('Tekrar dene');
  return t(m.state === 'partial' ? 'Devam et' : 'İndir');
}

/** What a row's status line says about its download. */
export function progressText(
  m: Pick<Row, 'state' | 'got' | 'total' | 'speed' | 'running'> & Partial<Pick<Row, 'visionBytes' | 'sees'>>,
) {
  const p = progressData(m);
  const done = p.total ? Math.min(100, Math.floor((p.got / p.total) * 100)) : 0;
  if (m.state === 'queued') return p.vision ? t('Görme dosyası') + ' · ' + t('Sırada bekliyor') : t('Sırada bekliyor');
  if (m.state === 'runtime') return t('Yerel model motoru kuruluyor…');
  if (m.state === 'verifying') return p.vision ? t('Görme dosyası doğrulanıyor…') : t('Dosya doğrulanıyor…');
  if (m.state === 'partial') return t('{pct} indirildi').replace('{pct}', percent(done));
  if (m.state === 'installed') {
    const base = m.running ? t('İndirildi · Şu an bellekte') : t('İndirildi · Sohbette model listesinden seçebilirsin');
    if (!needsVision(m)) return base;
    const eye = p.got > 0 ? t('Görme dosyası {pct} indirildi').replace('{pct}', percent(done)) : t('Görme dosyası indirilmedi');
    return base + ' · ' + eye;
  }
  if (m.state !== 'downloading') return '';
  const parts = [percent(done), ratio(p.got, p.total)];
  if (m.speed > 0) parts.push(t('{n} MB/sn').replace('{n}', number(m.speed / 1e6)));
  if (p.vision) parts.unshift(t('Görme dosyası'));
  return parts.join(' · ');
}

function modelRow(api: any, act: (id: string, work: () => Promise<unknown>) => Promise<void>, id: string) {
  const root = el('article', 'local-model');
  root.dataset.model = id;
  const head = el('div', 'local-model-head');
  const name = el('strong');
  name.setAttribute('translate', 'no');
  const buttons = el('div', 'local-model-actions');
  const main = el('button');
  const drop = el('button');
  main.type = drop.type = 'button';
  buttons.append(main, drop);
  head.append(name, buttons);
  const about = el('p', 'hint');
  const facts = el('dl', 'local-model-facts');
  const fact = (label: string) => {
    const dt = el('dt', '', label);
    const dd = el('dd');
    facts.append(dt, dd);
    return { dt, dd };
  };
  const min = fact(t('En az'));
  const rec = fact(t('Önerilen'));
  const disk = fact(t('İndirme'));
  const fit = el('p', 'local-model-fit');
  const bar = el('div', 'ai-ext-bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  const fill = el('div', 'ai-ext-bar-fill');
  bar.append(fill);
  const status = el('p', 'hint local-model-status');
  const error = el('p', 'local-model-error');
  error.setAttribute('role', 'alert');
  root.append(head, about, facts, fit, bar, status, error);

  let row: Row | null = null;
  let busy = false;
  let armed: ReturnType<typeof setTimeout> | undefined;
  const disarm = () => {
    clearTimeout(armed);
    armed = undefined;
  };

  main.onclick = () => {
    if (!row || !actionText(row)) return;
    const m = row;
    void act(m.id, () => (active(m) ? api.localModelCancel(m.id) : api.localModelDownload(m.id)));
  };
  drop.onclick = () => {
    if (!row) return;
    const m = row;
    if (!armed) {
      // several gigabytes would have to be downloaded again: the second press deletes
      armed = setTimeout(() => {
        disarm();
        if (row) paint(row, busy);
      }, 4000);
      paint(m, busy);
      return;
    }
    disarm();
    void act(m.id, () => api.localModelRemove(m.id));
  };

  function paint(m: Row, working = false) {
    row = m;
    busy = working;
    write(name, m.name);
    write(about, t(m.about) + (m.helper === 'tools' ? ' ' + t('Görselleri ve araç çağrılarını yerel Qwen 4B işler.')
      : m.helper ? ' ' + t('Görselleri yerel Qwen 4B açıklar.') : ''));
    if (m.helper && !m.helperVision) {
      about.textContent += ' ' + (m.helperTools === false
        ? t('Görseller, araçlar ve alt ajanlar kapalı. Qwen3.5 4B ve görme dosyasını ayrıca indir.')
        : t('Görseller için Ayarlar → AI Modelleri bölümünden Qwen3.5 4B ve görme dosyasını indir.'));
    }
    write(min.dt, t('En az'));
    write(rec.dt, t('Önerilen'));
    write(disk.dt, t('İndirme'));
    write(min.dd, needsText(m.min));
    write(rec.dd, needsText(m.rec));
    write(
      disk.dd,
      m.visionBytes
        ? size(m.bytes) + ' · ' + t('görme dosyası {size}').replace('{size}', size(m.visionBytes))
        : size(m.bytes),
    );
    write(fit, t(FIT[m.fit]));
    fit.dataset.fit = m.fit;
    const on = active(m);
    const p = progressData(m);
    const label = actionText(m);
    if (m.state !== 'installed' && m.state !== 'partial') disarm();
    main.hidden = !label;
    write(main, label);
    main.setAttribute('aria-label', label ? label + ' · ' + m.name : m.name);
    drop.hidden = m.state !== 'installed' && m.state !== 'partial';
    write(drop, t(armed ? 'Silmek için tekrar bas' : 'Sil'));
    drop.setAttribute('aria-label', drop.textContent + ' · ' + m.name);
    main.disabled = drop.disabled = working;
    const done = p.total ? Math.min(100, (p.got / p.total) * 100) : 0;
    bar.hidden = !on && m.state !== 'partial' && !(needsVision(m) && p.got > 0);
    fill.style.width = done + '%';
    bar.setAttribute('aria-valuenow', String(Math.floor(done)));
    bar.setAttribute('aria-label', p.vision ? t('Görme dosyası') + ' · ' + m.name : m.name);
    const text = progressText(m);
    write(status, text);
    status.hidden = !text;
    write(error, m.error ? t(m.error) : '');
    error.hidden = !m.error;
  }
  return { root, paint };
}

export function localModelsCard(api: any, notice: (s: string) => void, changed: () => Promise<void>) {
  const section = el('section', 'setting-section provider-card local-models-card');
  section.dataset.provider = 'local';
  const title = el('h3', '', 'Sansürsüz yerel modeller');
  const note = el(
    'p',
    'hint',
    'Bu modeller hesap gerektirmeden bilgisayarında çalışır. Reddetme eğilimleri azaltılmıştır. Yanlış veya sakıncalı yanıtlar verebilirler.',
  );
  const limits = el('p', 'hint', 'Tüm modeller görselleri, AI Eklentilerini ve alt ajanları destekler. Bazıları ayrıca Qwen3.5 4B gerektirir. Çevrimiçi araçlar ve uzak alt ajanlar verileri bilgisayar dışına gönderebilir.');
  const pc = el('p', 'hint local-models-pc');
  const line = stateLine();
  line.textContent = 'Modeller okunuyor…';
  const list = el('div', 'local-models');
  const source = el('button', 'local-models-source', 'Modellerin kaynağı (Hugging Face)');
  source.type = 'button';
  source.onclick = () => void api.openLink('https://huggingface.co/mradermacher').catch((e: Error) => notice(e.message));
  const search = el('input', 'local-model-search');
  search.type = 'search';
  const empty = el('p', 'hint');
  empty.hidden = true;
  section.append(title, note, limits, pc, line.el, search, empty, list, source);
  search.oninput = filter;
  function filter() {
    const words = (search.value || '').toLowerCase().split(/[\s-]+/);
    let found = 0;
    for (const m of last?.models || []) {
      const row = rows.get(m.id)?.root;
      if (!row) continue;
      const text = (m.name + ' ' + m.id).toLowerCase();
      row.hidden = !words.every(word => text.includes(word));
      if (!row.hidden) found++;
    }
    empty.hidden = !last || found > 0;
    list.hidden = !found;
  }

  const rows = new Map<string, ReturnType<typeof modelRow>>();
  const working = new Set<string>();
  let last: List | null = null;
  let installed = '';

  function paint() {
    if (!last) return;
    write(
      pc,
      t('Bu bilgisayar: {needs}').replace('{needs}', needsText(last.hardware)) +
        (last.hardware.vram ? '' : ' · ' + t('ayrı ekran kartı bulunamadı')),
    );
    for (const m of last.models) {
      let r = rows.get(m.id);
      if (!r) {
        r = modelRow(api, act, m.id);
        rows.set(m.id, r);
        list.append(r.root);
      }
      r.paint(m, working.has(m.id));
    }
    search.placeholder = t('Model adıyla ara');
    search.setAttribute('aria-label', search.placeholder);
    write(empty, t('Eşleşen model bulunamadı.'));
    filter();
    const count = last.models.filter(modelReady).length;
    line.textContent = !count
      ? t('Henüz model indirilmedi')
      : count === 1
        ? t('Bir model kullanıma hazır')
        : t('{n} model kullanıma hazır').replace('{n}', String(count));
  }

  let reading: Promise<void> | null = null;
  let again = false;
  /** Reads the rows; calls while one is under way are answered by one more reading after it. */
  function refresh(): Promise<void> {
    if (reading) {
      again = true;
      return reading;
    }
    reading = (async () => {
      do {
        again = false;
        last = (await api.localModels()) as List;
        paint();
      } while (again);
      const now = last!.models.filter(modelReady).map((m) => m.id + (m.sees ? ':v' : '')).join(',');
      if (now !== installed) {
        installed = now;
        // the chat's model list gets the new model (or loses the deleted one)
        void changed().catch(() => {});
      }
    })()
      .catch((e: Error) => {
        if (last) return;
        line.textContent = e.message;
      })
      .finally(() => {
        reading = null;
      });
    return reading;
  }
  async function act(id: string, work: () => Promise<unknown>) {
    if (working.has(id)) return;
    working.add(id);
    paint();
    try {
      await work();
    } catch (e) {
      notice((e as Error).message);
    } finally {
      working.delete(id);
      await refresh();
      paint();
    }
  }

  api.onLocalModels?.(() => void refresh());
  document.addEventListener('charles-language', () => paint());
  void refresh();
  return {
    section,
    update() {
      void refresh();
    },
  };
}
