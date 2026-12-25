// v1.3.0: Ayarlar → "Dosya geri alma noktaları": on/off, how much room and how many days the file
// checkpoints may keep (app/core/checkpoints.cjs), what they use now and an inline-confirmed clear.
import { t } from './i18n';

type Settings = { enabled: boolean; maxMB: number; maxDays: number };
type Usage = { bytes: number; count: number; oldest: number | null };

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
};
const size = (n: number) => {
  const loc = document.documentElement.lang || 'tr-TR';
  if (n < 1024 * 1024) return Math.max(0, Math.round(n / 1024)).toLocaleString(loc) + ' KB';
  return (n / 1024 / 1024).toLocaleString(loc, { maximumFractionDigits: 1 }) + ' MB';
};

export function checkpointsCard(api: any, notice: (s: string) => void): HTMLElement {
  const card = h('section', 'setting-section settings-card checkpoints-card');
  card.append(
    h('h3', '', t('Dosya geri alma noktaları')),
    h(
      'p',
      'hint',
      t('Yapay zekâ Git deposu olmayan bir klasörde dosya değiştirdiğinde, dosyaların önceki hâli bu bilgisayarda saklanır. Her adımı sohbetteki Geri Al düğmesiyle geri alabilirsin.'),
    ),
  );
  if (!api || typeof api.checkpointsSettings !== 'function') return card;

  const box = document.createElement('input');
  box.type = 'checkbox';
  box.id = 'checkpoints-enabled';
  const toggle = h('label', 'toggle-row checkpoints-toggle');
  toggle.append(box, h('span', '', t('Geri alma noktalarını kaydet')));

  const number = (id: string, label: string, min: number, max: number, step: number) => {
    const input = document.createElement('input');
    input.type = 'number';
    input.id = id;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.inputMode = 'numeric';
    const lab = h('label', '', t(label));
    lab.htmlFor = id;
    const row = h('div', 'row');
    row.append(lab, input);
    return { input, row };
  };
  const mb = number('checkpoints-max-mb', 'En fazla kullanılacak alan (MB)', 50, 20000, 50);
  const days = number('checkpoints-max-days', 'Saklama süresi (gün)', 1, 365, 1);

  const usage = h('p', 'hint checkpoints-usage');
  usage.setAttribute('aria-live', 'polite');

  const clear = h('button', 'danger', t('Kontrol noktalarını temizle'));
  clear.type = 'button';
  const actions = h('div', 'button-row');
  actions.append(clear);
  const confirmBox = h('div', 'reset-confirm checkpoints-confirm');
  confirmBox.hidden = true;

  card.append(toggle, mb.row, days.row, usage, actions, confirmBox);

  let current: Settings = { enabled: true, maxMB: 500, maxDays: 14 };
  const paint = (s: Settings) => {
    current = s;
    box.checked = !!s.enabled;
    mb.input.value = String(s.maxMB);
    days.input.value = String(s.maxDays);
    mb.input.disabled = days.input.disabled = !s.enabled;
  };
  const paintUsage = (u: Usage | null) => {
    if (!u) {
      usage.textContent = '';
      return;
    }
    usage.textContent = t('Kullanılan alan: {size} · {n} geri alma noktası').replace('{size}', size(u.bytes || 0)).replace('{n}', String(u.count || 0));
    clear.disabled = !u.count && !u.bytes;
  };
  const refresh = async () => {
    try {
      paint(await api.checkpointsSettings());
    } catch {}
    try {
      paintUsage(await api.checkpointsUsage());
    } catch {
      paintUsage(null);
    }
  };
  const save = async (patch: Partial<Settings>) => {
    try {
      paint(await api.checkpointsSettings({ ...patch }));
      paintUsage(await api.checkpointsUsage());
    } catch (e) {
      paint(current);
      notice((e as Error)?.message || t('Ayar kaydedilemedi.'));
    }
  };
  box.onchange = () => void save({ enabled: box.checked });
  const commit = (input: HTMLInputElement, keyName: 'maxMB' | 'maxDays') => {
    const n = Number(input.value);
    if (!Number.isFinite(n) || input.value.trim() === '') return paint(current);
    const v = Math.round(n);
    void save(keyName === 'maxMB' ? { maxMB: v } : { maxDays: v });
  };
  mb.input.onchange = () => commit(mb.input, 'maxMB');
  days.input.onchange = () => commit(days.input, 'maxDays');

  clear.onclick = () => {
    confirmBox.replaceChildren();
    confirmBox.hidden = false;
    const p = h('p', '', t('Bütün sohbetlerin dosya geri alma noktaları silinir. Bundan sonra eski adımlar geri alınamaz; dosyalarının şimdiki hâli değişmez.'));
    const no = h('button', '', t('Vazgeç'));
    no.type = 'button';
    no.onclick = () => {
      confirmBox.hidden = true;
      clear.focus();
    };
    const yes = h('button', 'danger', t('Evet, temizle'));
    yes.type = 'button';
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      try {
        paintUsage(await api.checkpointsClear());
        confirmBox.hidden = true;
        notice(t('Kontrol noktaları temizlendi.'));
        clear.focus();
      } catch (e) {
        p.textContent = (e as Error)?.message || t('Temizlenemedi.');
        yes.disabled = no.disabled = false;
      }
    };
    confirmBox.onkeydown = (e) => {
      if (e.key === 'Escape' && !yes.disabled) {
        e.stopPropagation();
        no.click();
      }
    };
    const row = h('div', 'button-row');
    row.append(no, yes);
    confirmBox.append(h('strong', '', t('Emin misin?')), p, row);
    no.focus();
  };

  void refresh();
  // the numbers are read again whenever the card comes into view (Settings opened, page switched)
  if (typeof IntersectionObserver !== 'undefined') {
    new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void refresh();
    }).observe(card);
  }
  return card;
}
