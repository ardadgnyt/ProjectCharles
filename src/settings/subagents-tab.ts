// v1.3.0: Settings -> Alt Ajanlar (global subagent pool, encouragement switch, and custom AI Teams).
import { t } from './i18n';
import { el } from '../workspace/icons';

type AgentSpec = {
  provider: string;
  model: string;
  effort?: string;
  role?: string;
  label?: string;
};

type TeamRecord = {
  id: string;
  name: string;
  lead: AgentSpec;
  subagents: AgentSpec[];
  encourageMode: 'inherit' | 'on' | 'off';
  memory: string;
  folders: string[];
  referenceFiles: string[];
  missingFolders?: string[];
  missingFiles?: string[];
  createdAt?: number;
  updatedAt?: number;
};

type ModelChoice = {
  id: string;
  name: string;
  provider: string;
  efforts?: { value: string; label?: string }[];
};

const PROVIDER_NAMES: Record<string, string> = {
  gpt: 'OpenAI',
  gemini: 'Antigravity',
  claude: 'Claude',
  cursor: 'Cursor',
  abacus: 'Abacus AI',
  evren: 'EVREN',
  copilot: 'GitHub Copilot',
  local: 'Local',
};

const ENCOURAGE_LABELS: Record<string, string> = {
  inherit: 'Genel ayarı devral',
  on: 'Açık',
  off: 'Kapalı',
};

function providerFromId(modelId: string): string {
  const m = /^(gemini|claude|cursor|abacus|evren|copilot|local):/i.exec(String(modelId || ''));
  return m ? m[1].toLowerCase() : 'gpt';
}

function modelDisplay(spec: AgentSpec, choices: ModelChoice[]): string {
  const hit = choices.find((c) => c.id === spec.model);
  const prov = PROVIDER_NAMES[spec.provider || providerFromId(spec.model)] || spec.provider;
  const base = hit ? hit.name : spec.label || spec.model.replace(/^[a-z]+:/i, '');
  const eff = spec.effort && spec.effort !== 'auto' ? ` (${spec.effort})` : '';
  return base.startsWith(prov) ? `${base}${eff}` : `${prov} · ${base}${eff}`;
}

export function subagentsSettingsUI(api: any, notice: (s: string) => void) {
  const page = document.querySelector<HTMLElement>('.settings-page[data-category=subagents]');
  if (!page) return { refresh: () => Promise.resolve() };

  let state: { defaultSubagents: AgentSpec[]; encourageSubagents: boolean; teams: TeamRecord[] } = {
    defaultSubagents: [],
    encourageSubagents: false,
    teams: [],
  };
  let choices: ModelChoice[] = [];
  let editingId: string | null = null;
  let editorOpen = false;
  let draft: TeamRecord = emptyDraft();

  function emptyDraft(): TeamRecord {
    const first = choices[0];
    return {
      id: '',
      name: '',
      lead: first
        ? { provider: first.provider, model: first.id, effort: '' }
        : { provider: 'gpt', model: 'gpt', effort: '' },
      subagents: [],
      encourageMode: 'inherit',
      memory: '',
      folders: [],
      referenceFiles: [],
    };
  }

  // ── 1. Global Subagent Settings Card ──
  const globalCard = el('section', 'setting-section settings-card sa-cfg-card');
  const globalHead = el('h3', '', 'Genel Alt Ajan Ayarları');
  const globalDesc = el(
    'p',
    'hint',
    'Varsayılan alt ajan havuzunu seç ve ana ajanın çok adımlı işlerde alt ajan kullanmaya teşvik edilip edilmeyeceğini belirle.',
  );

  const encourageLabel = document.createElement('label');
  encourageLabel.className = 'sa-toggle-row';
  const encourageInput = document.createElement('input');
  encourageInput.type = 'checkbox';
  encourageInput.id = 'sa-encourage-global';
  encourageLabel.append(encourageInput, document.createTextNode('Ana ajanı subagent kullanmaya teşvik et'));
  const encourageHint = el(
    'p',
    'hint',
    'Açık olduğunda ana ajan paralel araştırma, kod inceleme ve uzun analiz görevlerinde alt ajanlara iş devretmeye yönlendirilir.',
  );

  const poolTitle = el('div', 'sa-field-label', 'Varsayılan Alt Ajanlar');
  const poolPickerRow = el('div', 'sa-inline-row');
  const globalModelSelect = document.createElement('select');
  globalModelSelect.id = 'sa-global-model-select';
  globalModelSelect.setAttribute('aria-label', 'Varsayılan alt ajan modeli');
  const globalRoleInput = document.createElement('input');
  globalRoleInput.type = 'text';
  globalRoleInput.maxLength = 80;
  globalRoleInput.placeholder = 'Rol / uzmanlık notu (isteğe bağlı)';
  globalRoleInput.setAttribute('aria-label', 'Rol veya uzmanlık notu');
  const globalAddBtn = el('button', '', 'Ekle') as HTMLButtonElement;
  globalAddBtn.type = 'button';
  poolPickerRow.append(globalModelSelect, globalRoleInput, globalAddBtn);

  const globalPoolList = el('div', 'sa-chip-list');
  const globalStatus = el('p', 'hint sa-status');
  globalStatus.setAttribute('role', 'status');

  globalCard.append(
    globalHead,
    globalDesc,
    encourageLabel,
    encourageHint,
    poolTitle,
    poolPickerRow,
    globalPoolList,
    globalStatus,
  );

  // ── 2. Teams Management Card ──
  const teamsCard = el('section', 'setting-section settings-card sa-teams-card');
  const teamsTop = el('div', 'sa-teams-head');
  const teamsTitle = el('h3', '', 'Takımlar');
  const newTeamBtn = el('button', 'primary', 'Yeni takım oluştur') as HTMLButtonElement;
  newTeamBtn.type = 'button';
  newTeamBtn.id = 'sa-team-new';
  teamsTop.append(teamsTitle, newTeamBtn);
  const teamsDesc = el(
    'p',
    'hint',
    'Oluşturduğun takımlar model seçicide Charles başlığı altında görünür. Seçildiğinde takımın ana ajanı, alt ajanları, belleği ve referans dosyaları otomatik uygulanır.',
  );
  const teamsListEl = el('div', 'sa-teams-list');
  const editorHost = el('div', 'sa-team-editor-host');
  editorHost.hidden = true;
  teamsCard.append(teamsTop, teamsDesc, editorHost, teamsListEl);

  page.append(globalCard, teamsCard);

  function fillModelSelect(select: HTMLSelectElement, selectedValue = '') {
    const prev = selectedValue || select.value;
    select.replaceChildren();
    if (!choices.length) {
      select.add(new Option(t('Bağlı model bulunamadı'), ''));
      select.disabled = true;
      return;
    }
    select.disabled = false;
    const byProv = new Map<string, ModelChoice[]>();
    for (const c of choices) {
      byProv.set(c.provider, [...(byProv.get(c.provider) || []), c]);
    }
    for (const [prov, rows] of byProv.entries()) {
      const grp = document.createElement('optgroup');
      grp.label = PROVIDER_NAMES[prov] || prov;
      for (const r of rows) {
        const opt = new Option(r.name, r.id);
        opt.dataset.provider = prov;
        grp.append(opt);
      }
      select.append(grp);
    }
    if (prev && [...select.options].some((o) => o.value === prev)) {
      select.value = prev;
    }
  }

  function renderGlobal() {
    encourageInput.checked = state.encourageSubagents === true;
    fillModelSelect(globalModelSelect);
    globalPoolList.replaceChildren();
    if (!state.defaultSubagents.length) {
      globalPoolList.append(el('p', 'hint sa-empty-note', 'Henüz varsayılan alt ajan seçilmedi.'));
      return;
    }
    state.defaultSubagents.forEach((spec, idx) => {
      const chip = el('div', 'sa-agent-row');
      const info = el('div', 'sa-agent-info');
      info.append(el('strong', '', modelDisplay(spec, choices)));
      if (spec.role) info.append(el('span', 'sa-role-badge', spec.role));
      const rm = el('button', 'sa-mini-btn', 'Kaldır') as HTMLButtonElement;
      rm.type = 'button';
      rm.onclick = () => {
        const next = state.defaultSubagents.filter((_, i) => i !== idx);
        void saveGlobal({ defaultSubagents: next });
      };
      chip.append(info, rm);
      globalPoolList.append(chip);
    });
  }

  async function saveGlobal(patch: { defaultSubagents?: AgentSpec[]; encourageSubagents?: boolean }) {
    globalStatus.textContent = t('Kaydediliyor…');
    try {
      const res = await api.subagentTeamsGlobalSave(patch);
      state = res;
      renderGlobal();
      globalStatus.textContent = t('Kaydedildi.');
    } catch (e) {
      globalStatus.textContent = (e as Error).message;
      notice((e as Error).message);
    }
  }

  encourageInput.onchange = () => {
    void saveGlobal({ encourageSubagents: encourageInput.checked });
  };

  globalAddBtn.onclick = () => {
    const model = globalModelSelect.value;
    if (!model) return;
    const provider = providerFromId(model);
    const role = globalRoleInput.value.trim().slice(0, 80);
    const hit = choices.find((c) => c.id === model);
    const next: AgentSpec[] = [
      ...state.defaultSubagents,
      { provider, model, ...(role ? { role } : {}), ...(hit?.name ? { label: hit.name } : {}) },
    ];
    globalRoleInput.value = '';
    void saveGlobal({ defaultSubagents: next });
  };

  function openEditor(team: TeamRecord | null) {
    editorOpen = true;
    editingId = team?.id || null;
    draft = team
      ? {
          ...team,
          lead: { ...team.lead },
          subagents: team.subagents.map((s) => ({ ...s })),
          folders: [...team.folders],
          referenceFiles: [...team.referenceFiles],
        }
      : emptyDraft();
    renderEditor();
  }

  function closeEditor() {
    editorOpen = false;
    editingId = null;
    editorHost.hidden = true;
    editorHost.replaceChildren();
  }

  function renderEditor() {
    editorHost.hidden = !editorOpen;
    editorHost.replaceChildren();
    if (!editorOpen) return;

    const form = el('div', 'sa-team-editor');
    const heading = el('h4', '', editingId ? 'Takımı düzenle' : 'Yeni takım oluştur');

    // Team Name
    const nameWrap = el('label', 'sa-field');
    nameWrap.append(el('span', 'sa-field-label', 'Takım Adı'));
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 80;
    nameInput.placeholder = 'Örn. Charles Geliştirme veya Rapor Takımı';
    nameInput.value = draft.name;
    nameInput.oninput = () => {
      draft.name = nameInput.value;
    };
    nameWrap.append(nameInput);

    // Lead Agent
    const leadWrap = el('div', 'sa-field');
    leadWrap.append(el('span', 'sa-field-label', 'Ana Ajan'));
    const leadRow = el('div', 'sa-inline-row');
    const leadSelect = document.createElement('select');
    fillModelSelect(leadSelect, draft.lead.model);
    if (draft.lead.model && ![...leadSelect.options].some((o) => o.value === draft.lead.model)) {
      const stale = new Option(draft.lead.model + ' (' + t('Bağlı değil') + ')', draft.lead.model);
      leadSelect.prepend(stale);
      leadSelect.value = draft.lead.model;
    }
    const leadEffort = document.createElement('select');
    leadEffort.setAttribute('aria-label', 'Ana ajan efor düzeyi');
    for (const [val, lbl] of [
      ['', 'Otomatik'],
      ['low', 'Düşük'],
      ['medium', 'Orta'],
      ['high', 'Yüksek'],
      ['xhigh', 'Çok Yüksek'],
      ['max', 'Max'],
    ]) {
      leadEffort.add(new Option(t(lbl), val));
    }
    leadEffort.value = draft.lead.effort || '';
    const syncLead = () => {
      draft.lead = {
        provider: providerFromId(leadSelect.value),
        model: leadSelect.value,
        effort: leadEffort.value,
      };
    };
    leadSelect.setAttribute('aria-label', 'Ana ajan modeli');
    leadEffort.className = 'sa-effort';
    leadSelect.onchange = syncLead;
    leadEffort.onchange = syncLead;
    leadRow.append(leadSelect, leadEffort);
    leadWrap.append(leadRow);

    // Subagents list
    const subsBlock = el('div', 'sa-field');
    subsBlock.append(el('span', 'sa-field-label', 'Alt Ajanlar'));
    const subAddRow = el('div', 'sa-inline-row');
    const subModelSelect = document.createElement('select');
    subModelSelect.setAttribute('aria-label', 'Alt ajan modeli');
    fillModelSelect(subModelSelect);
    const subEffortSelect = document.createElement('select');
    subEffortSelect.className = 'sa-effort';
    subEffortSelect.setAttribute('aria-label', 'Alt ajan efor düzeyi');
    for (const [val, lbl] of [
      ['', 'Otomatik'],
      ['low', 'Düşük'],
      ['medium', 'Orta'],
      ['high', 'Yüksek'],
      ['xhigh', 'Çok Yüksek'],
      ['max', 'Max'],
    ]) {
      subEffortSelect.add(new Option(t(lbl), val));
    }
    const subRoleInput = document.createElement('input');
    subRoleInput.type = 'text';
    subRoleInput.maxLength = 80;
    subRoleInput.placeholder = 'Rol / uzmanlık notu (isteğe bağlı)';
    subRoleInput.setAttribute('aria-label', 'Rol veya uzmanlık notu');
    const subAddBtn = el('button', '', 'Ekle') as HTMLButtonElement;
    subAddBtn.type = 'button';
    subAddRow.append(subModelSelect, subEffortSelect, subRoleInput, subAddBtn);

    const subChips = el('div', 'sa-chip-list');
    const paintSubs = () => {
      subChips.replaceChildren();
      if (!draft.subagents.length) {
        subChips.append(
          el('p', 'hint sa-empty-note', 'Alt ajan seçilmezse genel varsayılan alt ajan havuzu kullanılır.'),
        );
        return;
      }
      draft.subagents.forEach((s, idx) => {
        const row = el('div', 'sa-agent-row');
        const info = el('div', 'sa-agent-info');
        info.append(el('strong', '', modelDisplay(s, choices)));
        if (s.role) info.append(el('span', 'sa-role-badge', s.role));
        const rm = el('button', 'sa-mini-btn', 'Kaldır') as HTMLButtonElement;
        rm.type = 'button';
        rm.onclick = () => {
          draft.subagents.splice(idx, 1);
          paintSubs();
        };
        row.append(info, rm);
        subChips.append(row);
      });
    };
    subAddBtn.onclick = () => {
      const m = subModelSelect.value;
      if (!m) return;
      const hit = choices.find((c) => c.id === m);
      draft.subagents.push({
        provider: providerFromId(m),
        model: m,
        ...(subEffortSelect.value ? { effort: subEffortSelect.value } : {}),
        ...(subRoleInput.value.trim() ? { role: subRoleInput.value.trim().slice(0, 80) } : {}),
        ...(hit?.name ? { label: hit.name } : {}),
      });
      subRoleInput.value = '';
      paintSubs();
    };
    paintSubs();
    subsBlock.append(subAddRow, subChips);

    // Encourage Policy
    const policyWrap = el('label', 'sa-field');
    policyWrap.append(el('span', 'sa-field-label', 'Subagent teşvik politikası'));
    const policySelect = document.createElement('select');
    for (const [val, lbl] of [
      ['inherit', 'Genel ayarı devral'],
      ['on', 'Açık'],
      ['off', 'Kapalı'],
    ]) {
      policySelect.add(new Option(t(lbl), val));
    }
    policySelect.value = draft.encourageMode || 'inherit';
    policySelect.onchange = () => {
      draft.encourageMode = policySelect.value as 'inherit' | 'on' | 'off';
    };
    policyWrap.append(policySelect);

    // Team Memory
    const memWrap = el('label', 'sa-field');
    memWrap.append(el('span', 'sa-field-label', 'Takım Belleği ve Talimatları'));
    const memArea = document.createElement('textarea');
    memArea.rows = 3;
    memArea.maxLength = 12000;
    memArea.placeholder =
      'Örn. Proje çalışma kuralları, çıktı klasörü beklentileri veya rapor biçimi notları…';
    memArea.value = draft.memory;
    memArea.oninput = () => {
      draft.memory = memArea.value;
    };
    memWrap.append(memArea);

    // Fixed Folders
    const foldersBlock = el('div', 'sa-field');
    const foldersTop = el('div', 'sa-inline-head');
    foldersTop.append(el('span', 'sa-field-label', 'Sabit Klasör Yolları'));
    const pickFolderBtn = el('button', 'sa-mini-btn', 'Klasör ekle') as HTMLButtonElement;
    pickFolderBtn.type = 'button';
    foldersTop.append(pickFolderBtn);
    const foldersList = el('div', 'sa-path-list');
    const paintFolders = () => {
      foldersList.replaceChildren();
      if (!draft.folders.length) {
        foldersList.append(el('p', 'hint sa-empty-note', 'Sabit klasör eklenmedi.'));
        return;
      }
      draft.folders.forEach((dir, idx) => {
        const row = el('div', 'sa-path-row');
        const txt = el('code', 'sa-path-text', dir);
        txt.setAttribute('translate', 'no');
        if (draft.missingFolders?.includes(dir)) {
          row.classList.add('is-missing');
          txt.dataset.missing = t('bu bilgisayarda bulunamadı');
        }
        const rm = el('button', 'sa-mini-btn', 'Kaldır') as HTMLButtonElement;
        rm.type = 'button';
        rm.onclick = () => {
          draft.folders.splice(idx, 1);
          paintFolders();
        };
        row.append(txt, rm);
        foldersList.append(row);
      });
    };
    pickFolderBtn.onclick = async () => {
      try {
        const chosen = await api.subagentTeamPickFolder();
        if (chosen && !draft.folders.includes(chosen)) {
          draft.folders.push(chosen);
          paintFolders();
        }
      } catch (e) {
        notice((e as Error).message);
      }
    };
    paintFolders();
    foldersBlock.append(foldersTop, foldersList);

    // Reference Files
    const filesBlock = el('div', 'sa-field');
    const filesTop = el('div', 'sa-inline-head');
    filesTop.append(el('span', 'sa-field-label', 'Referans Dosyalar'));
    const pickFilesBtn = el('button', 'sa-mini-btn', 'Dosya ekle') as HTMLButtonElement;
    pickFilesBtn.type = 'button';
    filesTop.append(pickFilesBtn);
    const filesList = el('div', 'sa-path-list');
    const paintFiles = () => {
      filesList.replaceChildren();
      if (!draft.referenceFiles.length) {
        filesList.append(el('p', 'hint sa-empty-note', 'Referans dosya eklenmedi.'));
        return;
      }
      draft.referenceFiles.forEach((file, idx) => {
        const row = el('div', 'sa-path-row');
        const txt = el('code', 'sa-path-text', file);
        txt.setAttribute('translate', 'no');
        if (draft.missingFiles?.includes(file)) {
          row.classList.add('is-missing');
          txt.dataset.missing = t('bu bilgisayarda bulunamadı');
        }
        const rm = el('button', 'sa-mini-btn', 'Kaldır') as HTMLButtonElement;
        rm.type = 'button';
        rm.onclick = () => {
          draft.referenceFiles.splice(idx, 1);
          paintFiles();
        };
        row.append(txt, rm);
        filesList.append(row);
      });
    };
    pickFilesBtn.onclick = async () => {
      try {
        const chosen = await api.subagentTeamPickFiles();
        if (Array.isArray(chosen)) {
          for (const p of chosen) {
            if (p && !draft.referenceFiles.includes(p)) draft.referenceFiles.push(p);
          }
          paintFiles();
        }
      } catch (e) {
        notice((e as Error).message);
      }
    };
    paintFiles();
    filesBlock.append(
      filesTop,
      el('p', 'hint', 'Metin dosyaları okunur; dosya başına en çok 256 KB. Uzun içerik kısaltılır.'),
      filesList,
    );

    const errLine = el('p', 'hint sa-error-note');
    errLine.setAttribute('role', 'status');

    const actions = el('div', 'button-row');
    const saveBtn = el('button', 'primary', 'Takımı kaydet') as HTMLButtonElement;
    saveBtn.type = 'button';
    const cancelBtn = el('button', '', 'Vazgeç') as HTMLButtonElement;
    cancelBtn.type = 'button';
    cancelBtn.onclick = () => closeEditor();

    saveBtn.onclick = async () => {
      syncLead();
      if (!draft.name.trim()) {
        errLine.textContent = t('Takım adı boş olamaz.');
        nameInput.focus();
        return;
      }
      if (!draft.lead.model) {
        errLine.textContent = t('Geçerli bir ana ajan seçilmelidir.');
        return;
      }
      saveBtn.disabled = true;
      errLine.textContent = t('Kaydediliyor…');
      try {
        await api.subagentTeamSave({ ...draft, id: editingId || '' });
        closeEditor();
        await refresh();
        document.dispatchEvent(new CustomEvent('charles-teams-changed'));
        notice(t('Takım kaydedildi.'));
      } catch (e) {
        errLine.textContent = (e as Error).message;
      } finally {
        saveBtn.disabled = false;
      }
    };

    actions.append(saveBtn, cancelBtn);
    form.append(
      heading,
      nameWrap,
      leadWrap,
      subsBlock,
      policyWrap,
      memWrap,
      foldersBlock,
      filesBlock,
      errLine,
      actions,
    );
    editorHost.append(form);
    nameInput.focus();
  }

  function renderTeams() {
    teamsListEl.replaceChildren();
    if (!state.teams.length) {
      teamsListEl.append(
        el(
          'p',
          'hint sa-empty-note',
          'Henüz tanımlı bir takım yok. Yeni bir takım oluşturduğunda model seçicide Charles başlığı altında görünür.',
        ),
      );
      return;
    }
    for (const team of state.teams) {
      const card = el('article', 'sa-team-item');
      const head = el('div', 'sa-team-item-head');
      const titleWrap = el('div', 'sa-team-title-wrap');
      const nameEl = el('strong', 'sa-team-name', team.name);
      nameEl.setAttribute('translate', 'no');
      const policyBadge = el(
        'span',
        'sa-policy-badge',
        t(ENCOURAGE_LABELS[team.encourageMode] || 'Genel ayarı devral'),
      );
      titleWrap.append(nameEl, policyBadge);

      const btns = el('div', 'sa-team-actions');
      const editBtn = el('button', 'sa-mini-btn', 'Düzenle') as HTMLButtonElement;
      editBtn.type = 'button';
      editBtn.onclick = () => openEditor(team);
      const dupBtn = el('button', 'sa-mini-btn', 'Kopyala') as HTMLButtonElement;
      dupBtn.type = 'button';
      dupBtn.onclick = async () => {
        try {
          await api.subagentTeamDuplicate(team.id);
          await refresh();
          document.dispatchEvent(new CustomEvent('charles-teams-changed'));
          notice(t('Takım kopyalandı.'));
        } catch (e) {
          notice((e as Error).message);
        }
      };
      const delBtn = el('button', 'sa-mini-btn danger', 'Sil') as HTMLButtonElement;
      delBtn.type = 'button';
      delBtn.onclick = async () => {
        if (delBtn.dataset.confirm !== 'yes') {
          delBtn.dataset.confirm = 'yes';
          delBtn.textContent = t('Silmeyi onayla');
          setTimeout(() => {
            delete delBtn.dataset.confirm;
            delBtn.textContent = t('Sil');
          }, 5000);
          return;
        }
        try {
          await api.subagentTeamDelete(team.id);
          if (editingId === team.id) closeEditor();
          await refresh();
          document.dispatchEvent(new CustomEvent('charles-teams-changed'));
          notice(t('Takım silindi.'));
        } catch (e) {
          notice((e as Error).message);
        }
      };
      btns.append(editBtn, dupBtn, delBtn);
      head.append(titleWrap, btns);

      const meta = el('div', 'sa-team-meta');
      meta.append(el('div', 'sa-team-line', t('Ana Ajan') + ': ' + modelDisplay(team.lead, choices)));
      if (team.subagents.length) {
        const subNames = team.subagents
          .map((s) => modelDisplay(s, choices) + (s.role ? ` [${s.role}]` : ''))
          .join(', ');
        meta.append(el('div', 'sa-team-line', t('Alt Ajanlar') + ': ' + subNames));
      }
      if (team.folders.length || team.referenceFiles.length) {
        const counts = [
          team.folders.length ? `${team.folders.length} ${t('klasör')}` : '',
          team.referenceFiles.length ? `${team.referenceFiles.length} ${t('referans dosya')}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        meta.append(el('div', 'sa-team-line sa-team-sub', counts));
      }
      const missingCount = (team.missingFolders?.length || 0) + (team.missingFiles?.length || 0);
      if (missingCount > 0) {
        meta.append(
          el(
            'div',
            'sa-missing-warn',
            t('Bu bilgisayarda bulunamayan yerel yol var; takımı düzenleyip yolları güncelleyebilirsin.'),
          ),
        );
      }

      card.append(head, meta);
      teamsListEl.append(card);
    }
  }

  newTeamBtn.onclick = () => openEditor(null);

  async function loadModels() {
    try {
      const list = await api.models();
      const rows: ModelChoice[] = [];
      for (const m of Array.isArray(list) ? list : []) {
        if (!m?.id || String(m.id).startsWith('charles:')) continue;
        rows.push({
          id: String(m.id),
          name: String(m.name || m.id),
          provider: providerFromId(String(m.id)),
          efforts: Array.isArray(m.efforts) ? m.efforts : undefined,
        });
      }
      choices = rows;
    } catch {
      choices = [];
    }
  }

  async function refresh() {
    await loadModels();
    try {
      const snap = await api.subagentTeamsRead();
      if (snap && typeof snap === 'object') state = snap;
    } catch (e) {
      globalStatus.textContent = (e as Error).message;
    }
    renderGlobal();
    renderTeams();
    // a list read again must not take the words and the focus of someone typing in the editor
    if (editorOpen && !editorHost.contains(document.activeElement)) renderEditor();
  }

  document
    .querySelector('#settings-categories [data-category=subagents]')
    ?.addEventListener('click', () => void refresh());
  document.addEventListener('charles-providers-changed', () => void refresh());
  document.addEventListener('charles-language', () => {
    renderGlobal();
    renderTeams();
    if (editorOpen) renderEditor();
  });

  void refresh();
  return { refresh };
}
