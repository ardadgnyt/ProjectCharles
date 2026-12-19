// v1.1.8: Settings -> AI Eklentileri (built-in AI extensions: default OFF, optional download).
import { refreshOnShow } from './refresh-on-show';
import { t } from './i18n';

type ExtItem = {
  id: string;
  category: string;
  name: string;
  shortName: string;
  description: string;
  installKind: 'builtin' | 'download';
  optionalDownload: boolean;
  downloadSizeMb: number;
  scope: 'project' | 'all';
  network: boolean;
  license: string;
  tools: string[];
  estTokens: number;
  enabled: boolean;
  config: Record<string, any>;
  installed: boolean;
  installedVersion: string;
  installedBytes: number;
  usable: boolean;
};

type ExtSnapshot = {
  categories: { id: string; title: string }[];
  items: ExtItem[];
  summary: {
    enabledCount: number;
    toolCount: number;
    lazyRouter: boolean;
    estimatedTokens: number;
    savedByLazyRouter: number;
  };
};

type ProgressState = { stage: string; percent: number; message: string };

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...kids: (Node | string | null | false)[]
) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const k of kids) if (k) n.append(k);
  return n;
}

function formatSize(bytes: number) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

export function aiExtensionsUI(api: any, notice: (s: string) => void) {
  const page = document.querySelector<HTMLElement>('.settings-page[data-category=ai-extensions]');
  if (!page || !api.aiExtList) return;

  let snap: ExtSnapshot | null = null;
  const progress = new Map<string, ProgressState>();
  const busy = new Set<string>();

  const header = h('section', 'ai-ext-head');
  const title = h('h3', '', 'AI Eklentileri');
  const intro = h('p', 'hint');
  const heading = h('div', 'ai-ext-heading');
  const summaryLine = h('p', 'ai-ext-summary');
  summaryLine.setAttribute('role', 'status');
  const presetBar = h('div', 'ai-ext-presets');
  const presets: [string, string][] = [
    ['off', 'Tümünü kapat'],
    ['economic_coding', 'Ekonomik Kodlama'],
    ['ui_design', 'UI Tasarım'],
  ];
  for (const [presetId, label] of presets) {
    const b = h('button', 'ai-ext-preset', t(label));
    b.type = 'button';
    b.onclick = async () => {
      try {
        snap = await api.aiExtPreset(presetId);
        paint();
      } catch (e) {
        notice((e as Error).message);
      }
    };
    presetBar.append(b);
  }
  heading.append(title, summaryLine);
  header.append(heading, intro, presetBar);

  const listWrap = h('section', 'ai-ext-groups');
  page.replaceChildren(header, listWrap);

  function renderSummary() {
    title.textContent = t('AI Eklentileri');
    intro.textContent = t('Burada varsayılanları belirle. Her sohbet için eklenti menüsünden farklı seçim yapabilirsin.');
    presets.forEach(([, label], i) => { presetBar.children[i].textContent = t(label); });
    if (!snap) {
      summaryLine.textContent = t('Yükleniyor…');
      return;
    }
    const s = snap.summary;
    let text = t('{n} etkin · ~{tokens} token / tur')
      .replace('{n}', String(s.enabledCount))
      .replace('{tokens}', String(s.estimatedTokens));
    if (s.lazyRouter) {
      text += ' · ' + t('Dinamik yönlendirici etkin');
    }
    summaryLine.textContent = text;
  }

  function renderConfig(item: ExtItem): HTMLElement | null {
    if (!['workflow_disciplines', 'repomap', 'verify_gate', 'output_compactor'].includes(item.id)) {
      return null;
    }
    const details = h('details', 'ai-ext-config');
    details.append(h('summary', '', t('Seçenekler')));
    const saveCfg = async (patch: Record<string, any>) => {
      try {
        snap = await api.aiExtConfig(item.id, patch);
      } catch (e) {
        notice((e as Error).message);
      } finally {
        paint();
      }
    };

    if (item.id === 'workflow_disciplines') {
      const g = h('input') as HTMLInputElement;
      g.type = 'checkbox';
      g.dataset.option = 'grillMe';
      g.checked = item.config?.grillMe !== false;
      g.onchange = () => void saveCfg({ grillMe: g.checked });
      details.append(h('label', 'ai-ext-opt', g, h('span', '', t('Önce Planla ve Sorgula (Grill-Me)'))));

      const td = h('input') as HTMLInputElement;
      td.type = 'checkbox';
      td.dataset.option = 'tdd';
      td.checked = item.config?.tdd === true;
      td.onchange = () => void saveCfg({ tdd: td.checked });
      details.append(h('label', 'ai-ext-opt', td, h('span', '', t('TDD disiplini (önce doğrulama kriteri)'))));
    } else if (item.id === 'repomap') {
      const auto = h('input') as HTMLInputElement;
      auto.type = 'checkbox';
      auto.dataset.option = 'autoInject';
      auto.checked = item.config?.autoInject !== false;
      auto.onchange = () => void saveCfg({ autoInject: auto.checked });
      details.append(h('label', 'ai-ext-opt', auto, h('span', '', t('Proje açılışında haritayı otomatik ekle'))));
    } else if (item.id === 'verify_gate') {
      const inp = h('input') as HTMLInputElement;
      inp.type = 'text';
      inp.dataset.option = 'customCommand';
      inp.value = String(item.config?.customCommand || '');
      inp.placeholder = t('Boş bırakılırsa otomatik algılanır (ör. npm test)');
      inp.maxLength = 300;
      inp.onchange = () => void saveCfg({ customCommand: inp.value });
      details.append(h('label', 'ai-ext-field', h('span', '', t('Özel doğrulama komutu')), inp));
    } else if (item.id === 'output_compactor') {
      const inp = h('input') as HTMLInputElement;
      inp.type = 'number';
      inp.dataset.option = 'maxLines';
      inp.min = '30';
      inp.max = '400';
      inp.value = String(item.config?.maxLines || 120);
      inp.onchange = () => void saveCfg({ maxLines: Number(inp.value) || 120 });
      details.append(h('label', 'ai-ext-field', h('span', '', t('En fazla çıktı satırı')), inp));
    }
    return details;
  }

  function renderCard(item: ExtItem) {
    const card = h('div', 'ai-ext-card');
    card.dataset.extId = item.id;

    const top = h('div', 'ai-ext-top');
    const titleWrap = h('div', 'ai-ext-title');
    titleWrap.append(h('strong', '', t(item.name)));

    const badges = h('div', 'ai-ext-badges');
    if (item.installKind === 'download') {
      badges.append(
        h(
          'span',
          'ai-ext-badge',
          t('İsteğe bağlı · ~{mb} MB').replace('{mb}', String(item.downloadSizeMb)),
        ),
      );
    } else {
      badges.append(h('span', 'ai-ext-badge', t('Yerleşik')));
    }
    badges.append(
      h('span', 'ai-ext-badge', item.scope === 'project' ? t('Proje modu') : t('Tüm sohbetler')),
    );
    if (item.network) badges.append(h('span', 'ai-ext-badge', t('Ağ erişimi')));
    badges.append(h('span', 'ai-ext-badge', item.license));

    const toggle = h('input') as HTMLInputElement;
    toggle.type = 'checkbox';
    toggle.checked = item.enabled && item.usable;
    toggle.disabled = busy.has(item.id) || (item.installKind === 'download' && !item.installed);
    toggle.setAttribute('aria-label', t(item.name));
    toggle.onchange = async () => {
      try {
        snap = await api.aiExtToggle(item.id, toggle.checked);
        paint();
      } catch (e) {
        toggle.checked = !toggle.checked;
        notice((e as Error).message);
      }
    };
    toggle.className = 'ai-ext-switch';
    top.append(titleWrap, toggle);

    const desc = h('p', 'hint ai-ext-desc', t(item.description));
    card.append(top, desc, badges);

    // Optional download / uninstall controls
    if (item.installKind === 'download' || item.optionalDownload) {
      const dlRow = h('div', 'ai-ext-dl');
      const prog = progress.get(item.id);
      const isBusy = busy.has(item.id);
      const status = h('span', 'ai-ext-dl-status');

      if (isBusy && prog) {
        status.textContent = `${t(prog.message)} (${prog.percent}%)`;
      } else if (item.installed) {
        const sizeTxt = formatSize(item.installedBytes);
        const verTxt = item.installedVersion && item.installedVersion !== 'builtin' ? ` (${item.installedVersion})` : '';
        status.textContent =
          (item.optionalDownload ? t('Derin motor kurulu') : t('Kurulu')) +
          verTxt +
          (sizeTxt ? ` · ${sizeTxt}` : '');
        status.classList.add('ok');
      } else {
        status.textContent = item.optionalDownload
          ? t('Yerleşik motor hazır · Derin motor isteğe bağlı')
          : t('İndirilmedi');
      }

      const actions = h('div', 'ai-ext-dl-actions');
      if (!item.installed) {
        const btn = h(
          'button',
          'ai-ext-btn',
          isBusy ? t('İndiriliyor…') : item.optionalDownload ? t('Derin motoru indir') : t('İndir'),
        );
        btn.type = 'button';
        btn.disabled = isBusy;
        btn.onclick = async () => {
          busy.add(item.id);
          progress.set(item.id, { stage: 'checking', percent: 5, message: 'Hazırlanıyor…' });
          paint();
          try {
            snap = await api.aiExtInstall(item.id);
            progress.delete(item.id);
          } catch (e) {
            progress.delete(item.id);
            notice((e as Error).message);
          } finally {
            busy.delete(item.id);
            paint();
          }
        };
        actions.append(btn);
      } else {
        const rm = h('button', 'ai-ext-btn danger', item.optionalDownload ? t('Derin motoru kaldır') : t('Kaldır'));
        rm.type = 'button';
        rm.disabled = isBusy;
        rm.onclick = async () => {
          busy.add(item.id);
          paint();
          try {
            snap = await api.aiExtUninstall(item.id);
          } catch (e) {
            notice((e as Error).message);
          } finally {
            busy.delete(item.id);
            paint();
          }
        };
        actions.append(rm);
      }

      dlRow.append(status, actions);
      card.append(dlRow);

      if (isBusy && prog) {
        const track = h('div', 'ai-ext-bar');
        const fill = h('div', 'ai-ext-bar-fill');
        fill.style.width = `${prog.percent}%`;
        track.append(fill);
        card.append(track);
      }
    }

    const cfg = renderConfig(item);
    if (cfg) card.append(cfg);
    return card;
  }

  // Keep controls mounted during IPC updates. Replacing an input on blur
  // can cancel the click that caused the blur, or discard an unfinished edit.
  const rows = new Map<string, HTMLElement>();
  const downloadState = new Map<string, string>();
  function paint(rebuild = false) {
    renderSummary();
    if (!snap) return;
    const expanded = new Set<string>();
    if (rebuild) {
      rows.forEach((row, id) => { if (row.querySelector('details[open]')) expanded.add(id); });
      rows.clear();
      listWrap.replaceChildren();
    }
    if (!rows.size) {
      for (const cat of snap.categories) {
        const items = snap.items.filter((x) => x.category === cat.id);
        if (!items.length) continue;
        const sec = h('section', 'ai-ext-group');
        sec.append(h('h3', '', t(cat.title)));
        const group = h('div', 'ai-ext-list');
        for (const item of items) {
          const card = renderCard(item);
          if (expanded.has(item.id)) card.querySelector('details')?.setAttribute('open', '');
          rows.set(item.id, card);
          group.append(card);
        }
        sec.append(group);
        listWrap.append(sec);
      }
    }
    for (const item of snap.items) {
      let row = rows.get(item.id);
      if (!row) continue;
      if (item.installKind === 'download' || item.optionalDownload) {
        const key = JSON.stringify([item.installed, item.installedVersion, item.installedBytes,
          busy.has(item.id), progress.get(item.id)]);
        if (downloadState.has(item.id) && downloadState.get(item.id) !== key && !rebuild) {
          const fresh = renderCard(item);
          row.replaceWith(fresh);
          rows.set(item.id, fresh);
          row = fresh;
        }
        downloadState.set(item.id, key);
      }
      const toggle = row.querySelector<HTMLInputElement>('.ai-ext-switch')!;
      toggle.checked = item.enabled && item.usable;
      const values = item.config || {};
      row.querySelectorAll<HTMLInputElement>('input[data-option]').forEach((input) => {
        const value = values[input.dataset.option!];
        if (input.type === 'checkbox') input.checked = Boolean(value);
        else if (document.activeElement !== input) input.value = String(value ?? '');
      });
    }
  }

  async function refresh() {
    try {
      snap = await api.aiExtList();
      paint();
    } catch (e) {
      summaryLine.textContent = (e as Error).message;
    }
  }

  api.onAiExtProgress?.((ev: any) => {
    if (!ev?.id) return;
    if (ev.stage === 'done' || ev.stage === 'error') progress.delete(ev.id);
    else progress.set(ev.id, { stage: ev.stage, percent: Number(ev.percent) || 0, message: String(ev.message || '') });
    if (!page.hidden) paint();
  });

  api.onAiExtChanged?.((next: any) => {
    if (next?.items) {
      snap = next;
      if (!page.hidden) paint();
    }
  });

  document.addEventListener('charles-language', () => {
    paint(true);
  });

  refreshOnShow(page, () => void refresh());
  renderSummary();
}
