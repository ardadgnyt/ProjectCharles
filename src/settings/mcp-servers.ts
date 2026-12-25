// v1.2.6: Settings -> MCP Sunucuları: Charles's own services and the external MCP servers the user adds
// (stdio / Streamable HTTP), a permission for every tool, the tool-selection mode and the local statistics.
// Colours, radii and type come from 00-tokens.css. Our own texts go through t() (i18n-126); what a server
// or the user wrote is shown as plain text and is never translated.
//
// api (preload.cjs):
//   mcpState() -> { internalServers, externalServers, selectionMode, providers, safeStorageAvailable,
//                   currentProjectKey, warnings? }
//     server { id, name, description?, status, tools, toolCount?, error | lastError, errorCode | lastErrorCode,
//              actionHint?, diagnostics?, lastConnectedAt? }; an external one also brings what was saved, without
//              the secrets: { transport, enabled, command, args, cwd, env, secretEnvKeys, url, authType, headerName,
//              hasAuthSecret, allowLoopbackHttp, timeoutMs }
//     tool   { originalName, description?, sideEffectClass, permission, enabled?, providers? }
//   mcpSaveServer(input), mcpDeleteServer(id), mcpToggleServer(id, on), mcpReconnectServer(id), mcpRefreshTools(id),
//   mcpSetToolEnabled(serverId, toolName, on), mcpSetPermission({ serverId, toolName, level, projectKey }),
//   mcpSetSelectionMode(mode)
//     -> the new state (its `notice` is shown) or anything else; then the state is read again
//   mcpPreviewCommand(input), mcpTestServer(input, { testId }), mcpCancelTest(testId)
//   mcpMetricsRead(), mcpMetricsToggle(on), mcpMetricsClear() -> summary() of metrics.cjs
//   onMcpChanged(listener), copy(text)
//
// mcpSaveServer input: { id?, name, transport: 'stdio' | 'http', timeoutMs,
//   stdio: command, args, cwd, env, secretEnv, secretEnvKeys
//   http:  url, authType: 'none' | 'bearer' | 'header', headerName, allowLoopbackHttp, authSecret?, token? }
// A secret travels only when it was typed; left blank, the saved one stays. A secret variable has its name in
// secretEnvKeys and its value in secretEnv, never in env as well: the store refuses a name that is both.
// `token` is the same text as `authSecret`, under the name this page used first.
import { refreshOnShow } from './refresh-on-show';
import { t, uiLanguage } from './i18n';
import { locale } from './weekly-model';
import { el, icon, iconButton } from '../workspace/icons';

type Transport = 'stdio' | 'http';
type TabId = 'servers' | 'selection' | 'stats';
/** `stored`: the variable name whose secret value is already saved. */
type EnvDraft = { key: string; value: string; secret: boolean; stored: string };
/** What stands in the form; a language change draws the form again from it. */
type Draft = {
  transport: Transport;
  name: string;
  command: string;
  args: string;
  cwd: string;
  env: EnvDraft[];
  url: string;
  loopback: boolean;
  authType: string;
  headerName: string;
  token: string;
  timeout: string;
};
type OpenForm = { id: string; server: any; draft: () => Draft; stop: () => void; focus: () => void };

const SIDE_EFFECT_LABELS: Record<string, string> = {
  read: 'Okuma',
  write: 'Yazma',
  delete: 'Silme',
  command: 'Komut',
  network: 'Ağ',
  exfiltrate: 'Dışa aktarım',
};

const PERMISSIONS: [string, string][] = [
  ['deny', 'Engelle'],
  ['ask', 'Her seferinde sor'],
  ['session', 'Bu oturumda izin ver'],
  // v1.2.6: Settings are for every project, so the allow choice here is "always", not "this project"
  ['always', 'Her zaman izin ver'],
];

const STATUS_LABELS: Record<string, string> = {
  connected: 'Bağlı',
  connecting: 'Bağlanıyor',
  degraded: 'Sorunlu',
  idle: 'Boşta',
  waiting_permission: 'İzin bekliyor',
  offline: 'Çevrimdışı',
  paused: 'Duraklatıldı',
  error: 'Hata',
  disabled: 'Devre dışı',
};

const ERROR_TITLES: Record<string, string> = {
  connection_refused: 'Sunucuya bağlanılamadı',
  auth_required: 'Kimlik doğrulama gerekli',
  protocol_mismatch: 'Protokol uyuşmuyor',
  timeout: 'Zaman aşımı',
  malformed_response: 'Sunucudan geçersiz yanıt',
  circuit_open: 'Sunucu geçici olarak duraklatıldı',
  unknown_write_outcome: 'Yazma işleminin sonucu belirsiz',
  server_unavailable: 'Sunucu kullanılamıyor',
  response_too_large: 'Sunucunun yanıtı çok büyük',
  invalid_config: 'Sunucu ayarları geçersiz',
};

const MODES: [string, string, string][] = [
  ['auto', 'Otomatik', 'Charles araçları gerektiğinde arar; varsayılan ve dengeli seçenektir.'],
  ['direct', 'Doğrudan', 'Tüm etkin araçlar her turda doğrudan modele verilir; çok araç varsa bağlamı büyütür.'],
  ['search', 'Aramayla', 'Model yalnızca bir arama aracıyla gereken aracı bulur; bağlamı küçük tutar.'],
];

/** How a provider receives the tools (PROVIDER_CAPABILITIES in contracts.cjs). */
const PROVIDER_TRANSPORTS: Record<string, string> = {
  dynamic_tools: 'Dinamik araçlar',
  mcp_multi: 'Çoklu MCP',
  mcp_compat: 'Tek MCP',
  openai_functions: 'Function calling',
  prompt_only: 'Yalnız metin',
};

/** t() with values put into the {slots}. */
function tf(key: string, params: Record<string, string | number>): string {
  return t(key).replace(/\{(\w+)\}/g, (all, slot) => (slot in params ? String(params[slot]) : all));
}

/** Text a server or the user wrote: shown as it is, never translated. */
export function raw<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string): HTMLElementTagNameMap[K] {
  const node = el(tag, cls, text);
  node.setAttribute('translate', 'no');
  return node;
}

/** Charles's own services are named in the interface language, an added server the way its owner named it. */
export function serverLabel(id: unknown, name: unknown): string {
  const label = String(name || id || '');
  return String(id || '').startsWith('charles_') ? t(label) : label;
}

/** What a tool may do, as a badge. */
export function effectBadge(kind: string) {
  const badge = el('span', 'mcp-badge mcp-effect', t(SIDE_EFFECT_LABELS[kind] || kind));
  badge.dataset.effect = kind;
  return badge;
}

/** The reason inside an error, without Electron's wrapper text. */
export const reasonOf = (e: any) =>
  String(e?.message || '').replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '');

function draftOf(server: any): Draft {
  const secrets: string[] = server?.secretEnvKeys || [];
  return {
    transport: server?.transport === 'http' ? 'http' : 'stdio',
    name: server?.name || '',
    command: server?.command || '',
    args: (server?.args || []).join('\n'),
    cwd: server?.cwd || '',
    env: [
      ...Object.entries(server?.env || {})
        .filter(([key]) => !secrets.includes(key))
        .map(([key, value]) => ({ key, value: String(value ?? ''), secret: false, stored: '' })),
      ...secrets.map((key) => ({ key, value: '', secret: true, stored: key })),
    ],
    url: server?.url || '',
    loopback: !!server?.allowLoopbackHttp,
    authType: ['bearer', 'header'].includes(server?.authType) ? server.authType : 'none',
    headerName: server?.headerName || '',
    token: '',
    timeout: server?.timeoutMs ? String(Math.round(Number(server.timeoutMs) / 1000)) : '30',
  };
}

export function mcpServersUI(api: any, notice: (s: string) => void) {
  const page = document.querySelector<HTMLElement>('.settings-page[data-category="mcp-servers"]');
  if (!page || typeof api?.mcpState !== 'function') return;

  let snap: any = null;
  let unread = false; // the state could not be read
  let metrics: any = null; // null: not read yet
  let tab: TabId = 'servers';
  let opened: OpenForm | null = null;
  // these three outlive a redraw
  const asking = new Set<string>(); // questions that wait for an answer
  const openTools = new Set<string>(); // servers whose tool list is open
  const busy = new Set<string>(); // buttons whose work still runs

  // ---- skeleton ----
  const head = el('section', 'setting-section mcp-head');
  const tabs = (
    [
      ['servers', 'Sunucular'],
      ['selection', 'Araç Seçimi'],
      ['stats', 'İstatistikler'],
    ] as [TabId, string][]
  ).map(([id, label]) => {
    const button = keyed(el('button', 'mcp-tab'), 'tab:' + id);
    button.type = 'button';
    button.id = 'mcp-tab-' + id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', 'mcp-panel-' + id);
    button.onclick = () => selectTab(id);
    const panel = el('div', 'mcp-panel');
    panel.id = 'mcp-panel-' + id;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    return { id, label, button, panel };
  });
  const panelOf = (id: TabId) => tabs.find((x) => x.id === id)!.panel;
  const tabbar = el('div', 'mcp-tabs', ...tabs.map((x) => x.button));
  tabbar.setAttribute('role', 'tablist');
  tabbar.onkeydown = (e) => {
    const at = tabs.findIndex((x) => x.id === tab);
    let next = -1;
    if (e.key === 'ArrowRight') next = (at + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (at - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    selectTab(tabs[next].id);
    tabs[next].button.focus();
  };
  const internalHost = el('div', 'mcp-internal-host');
  const formHost = el('div', 'mcp-form-host');
  const externalHost = el('div', 'mcp-external-host');
  panelOf('servers').append(internalHost, formHost, externalHost);
  const sayHost = el('div', 'mcp-say-host');
  sayHost.setAttribute('role', 'status');
  const root = el('div', 'mcp-root', head, tabbar, ...tabs.map((x) => x.panel), sayHost);
  page.replaceChildren(root);

  function renderHead() {
    head.replaceChildren(
      el('h3', '', t('MCP Sunucuları')),
      el(
        'p',
        'hint',
        t('Charles’ın kendi servisleri ve eklediğin harici MCP sunucuları burada yönetilir. Araç izinleri hemen uygulanır.'),
      ),
    );
    tabbar.setAttribute('aria-label', t('MCP Sunucuları'));
    for (const x of tabs) x.button.textContent = t(x.label);
  }

  // ---- focus: a redraw replaces the control that was just used ----
  function keyed<T extends HTMLElement>(node: T, key: string): T {
    node.dataset.mcpKey = key;
    return node;
  }
  const focusLost = () => !document.activeElement || document.activeElement === document.body;
  /** The first of these controls that is on the page takes the focus, unless something else has it. */
  function refocus(...keys: string[]) {
    if (!focusLost()) return;
    const controls = [...root.querySelectorAll<HTMLElement>('[data-mcp-key]')];
    for (const key of keys) {
      const node = controls.find((n) => n.dataset.mcpKey === key && n.getClientRects().length);
      if (node) return node.focus();
    }
  }

  // ---- messages and changes ----
  let sayTimer = 0;
  /** The chat's notice line lies behind the settings window, so the text is shown on this page too. */
  function say(text: string, stay = false) {
    window.clearTimeout(sayTimer);
    const close = iconButton(
      'x',
      t('Kapat'),
      () => {
        sayHost.replaceChildren();
        refocus('tab:' + tab);
      },
      'mcp-say-close',
    );
    const bar = el('div', 'mcp-say', el('span', '', text), close);
    bar.dataset.tone = stay ? 'warn' : 'done';
    sayHost.replaceChildren(bar);
    if (!stay) sayTimer = window.setTimeout(() => sayHost.replaceChildren(), 6500);
    notice(text);
  }
  const fail = (e: any) => say(t(reasonOf(e) || 'İşlem tamamlanamadı.'), true);

  /** Runs a change, shows what it answered and draws the new state. False when it did not happen. */
  async function change(run: () => Promise<any>, done = ''): Promise<boolean> {
    try {
      const s = await run();
      const refused = s?.ok === false;
      const text = (refused ? [s.text || s.error || 'İşlem tamamlanamadı.'] : [done, s?.notice])
        .filter(Boolean)
        .map((x) => t(String(x)))
        .join(' ');
      if (text) say(text, refused || !!s?.notice);
      if (Array.isArray(s?.externalServers)) {
        snap = s;
        render();
      } else await load();
      return !refused;
    } catch (e) {
      fail(e);
      render(); // the control shows the saved value again
      return false;
    }
  }

  // ---- small builders ----
  function btn(cls: string, label: string, onclick: () => void, iconName = '') {
    const b = el('button', ('mcp-btn ' + cls).trim(), iconName && icon(iconName), label);
    b.type = 'button';
    b.onclick = onclick;
    return b;
  }

  /** A button whose work takes a while: it keeps its place and the focus, a second click does nothing. */
  function workButton(key: string, label: string, enabled: boolean, run: () => Promise<any>) {
    const b = keyed(
      btn(
        '',
        label,
        () => {
          if (busy.has(key)) return;
          busy.add(key);
          b.setAttribute('aria-disabled', 'true');
          void change(async () => {
            try {
              return await run();
            } finally {
              busy.delete(key);
            }
          });
        },
        'refresh',
      ),
      key,
    );
    b.disabled = !enabled;
    if (busy.has(key)) b.setAttribute('aria-disabled', 'true');
    return b;
  }

  function switchControl(key: string, checked: boolean, text: string, name: string, onChange: (on: boolean) => void) {
    const input = keyed(el('input'), key);
    input.type = 'checkbox';
    input.checked = checked;
    if (name) input.setAttribute('aria-label', text + ': ' + name);
    input.onchange = () => onChange(input.checked);
    return el('label', 'mcp-switch', input, el('span', 'mcp-switch-text', text));
  }

  function statusBadge(status: string) {
    const badge = el('span', 'mcp-badge mcp-status', t(STATUS_LABELS[status] || status));
    badge.dataset.status = status;
    return badge;
  }
  const countBadge = (srv: any) =>
    el('span', 'mcp-badge mcp-count', tf('{n} araç', { n: srv?.toolCount ?? (srv?.tools || []).length }));

  /**
   * A question on the page itself instead of a system dialog. While it is open it stands in for `actions`;
   * “Vazgeç” gets the focus and Escape means the same.
   */
  function confirmBox(
    key: string,
    question: string,
    yesLabel: string,
    opener: HTMLButtonElement,
    actions: HTMLElement,
    onYes: () => void,
  ) {
    const no = btn('', t('Vazgeç'), () => {
      show(false);
      opener.focus();
    });
    const yes = btn('danger', yesLabel, () => {
      asking.delete(key);
      onYes();
    });
    const box = el(
      'div',
      'mcp-confirm',
      el('p', 'mcp-confirm-text', question),
      el('div', 'mcp-confirm-actions', keyed(yes, 'yes:' + key), keyed(no, 'no:' + key)),
    );
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', question);
    box.onkeydown = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // or the settings window closes with it
      e.stopPropagation();
      no.click();
    };
    function show(on: boolean) {
      if (on) asking.add(key);
      else asking.delete(key);
      box.hidden = !on;
      actions.hidden = on;
    }
    opener.onclick = () => {
      show(true);
      no.focus();
    };
    show(asking.has(key));
    return box;
  }

  function errorBlock(message: any, code: any, hint: any, diagnostics: any) {
    const box = el(
      'div',
      'mcp-error',
      el('p', 'mcp-error-title', t(ERROR_TITLES[code] || 'Bağlantı hatası')),
      message && el('p', 'mcp-error-msg', t(String(message))),
      hint && el('p', 'mcp-error-hint', t(String(hint))),
    );
    if (diagnostics) {
      const text = typeof diagnostics === 'string' ? diagnostics : JSON.stringify(diagnostics, null, 2);
      const copy = () =>
        void Promise.resolve(api.copy?.(text)).then(() => say(t('Ayrıntılar panoya kopyalandı.')), fail);
      box.append(btn('mcp-btn-small', t('Ayrıntıları kopyala'), copy, 'copy'));
    }
    return box;
  }
  /** What went wrong with a server; an old error is left out once it is connected again. */
  function serverError(srv: any) {
    const error = srv?.error || (srv?.status === 'connected' ? '' : srv?.lastError);
    return error && errorBlock(error, srv.errorCode || srv.lastErrorCode, srv.actionHint, srv.diagnostics);
  }

  function formatTime(at: any): string {
    const date = new Date(typeof at === 'number' ? at : Date.parse(String(at)));
    if (Number.isNaN(date.getTime())) return String(at);
    return date.toLocaleString(locale(uiLanguage()), { dateStyle: 'medium', timeStyle: 'short' });
  }

  // ---- tools ----
  function permissionSelect(key: string, name: string, current: string, onChange: (level: string) => void) {
    const select = keyed(el('select', 'mcp-select mcp-perm'), key);
    select.setAttribute('aria-label', t('Araç izni') + ': ' + name);
    for (const [level, label] of PERMISSIONS) select.add(new Option(t(label), level));
    // a project-only allow given from a chat card is still shown as it is
    if (current === 'project') select.add(new Option(t('Bu projede izin ver'), 'project'));
    select.value = current;
    select.onchange = () => onChange(select.value);
    return select;
  }

  function toolRow(tool: any, serverId: string, external: boolean) {
    const name = String(tool?.originalName || tool?.id || '');
    const key = serverId + '/' + name;
    const providers: any[] = tool?.providers || [];
    const headRow = el(
      'div',
      'mcp-tool-head',
      raw('strong', 'mcp-tool-name', name),
      tool?.sideEffectClass && effectBadge(tool.sideEffectClass),
      providers.length > 0 &&
        el('span', 'mcp-prov', ...providers.map((p) => raw('span', 'mcp-badge mcp-prov-badge', String(p)))),
    );
    const controls = el('div', 'mcp-tool-controls');
    // only an added server's tools can be switched off; for Charles's own ones “Engelle” does it
    if (external) {
      controls.append(
        switchControl(
          'on:' + key,
          tool?.enabled !== false,
          t('Etkin'),
          name,
          (on) => void change(() => api.mcpSetToolEnabled(serverId, name, on)),
        ),
      );
    }
    controls.append(
      permissionSelect('perm:' + key, name, tool?.permission || (external ? 'ask' : 'always'), (level) => {
        const projectKey = snap?.currentProjectKey || '';
        void change(() => api.mcpSetPermission({ serverId, toolName: name, level, projectKey, global: true }));
      }),
    );
    return el(
      'div',
      'mcp-tool',
      headRow,
      tool?.description && raw('p', 'mcp-tool-desc', String(tool.description)),
      controls,
    );
  }

  function toolsDetails(tools: any[], serverId: string, external: boolean) {
    const list = el('div', 'mcp-tool-list');
    const summary = keyed(el('summary', '', tf('Araçlar ({n})', { n: tools.length })), 'tools:' + serverId);
    const details = el(
      'details',
      'mcp-tools',
      summary,
      list,
      el(
        'p',
        'mcp-note',
        t(
          'İzni kaldırılan araç hemen durdurulur; araç listesi değişiklikleri bazı sağlayıcılarda bir sonraki mesajda geçerli olur.',
        ),
      ),
    );
    // a server may bring 256 tools: the rows are built when the list opens
    const fill = () => {
      if (!list.childElementCount) list.append(...tools.map((tool) => toolRow(tool, serverId, external)));
    };
    summary.onclick = fill;
    details.ontoggle = () => {
      if (details.open) {
        fill();
        openTools.add(serverId);
      } else openTools.delete(serverId);
    };
    if (openTools.has(serverId)) {
      fill();
      details.open = true;
    }
    return details;
  }

  // ---- servers tab: Charles's own services ----
  function internalCard(srv: any) {
    const id = String(srv?.id || '');
    const tools: any[] = srv?.tools || [];
    return el(
      'div',
      'mcp-card mcp-internal',
      el(
        'div',
        'mcp-card-head',
        el(
          'div',
          'mcp-card-title',
          el('strong', 'mcp-name', serverLabel(id, srv?.name)),
          srv?.description && el('p', 'mcp-desc', t(String(srv.description))),
        ),
        el('div', 'mcp-card-meta', srv?.status && statusBadge(srv.status), countBadge(srv)),
      ),
      serverError(srv),
      tools.length ? toolsDetails(tools, id, false) : el('p', 'mcp-empty', t('Araç bulunamadı.')),
    );
  }

  function renderInternal() {
    const list: any[] = snap?.internalServers || [];
    internalHost.replaceChildren(
      el(
        'section',
        'setting-section mcp-section',
        el('h4', 'mcp-section-title', t('Dahili Charles Servisleri')),
        el('p', 'hint', t('Charles’ın kendi araçlarıdır; harici sunucu eklemeden kullanılabilir.')),
        list.length
          ? el('div', 'mcp-list', ...list.map((srv) => internalCard(srv)))
          : el('p', 'mcp-empty', t('Dahili servis yok.')),
      ),
    );
  }

  // ---- servers tab: added servers ----
  function externalCard(srv: any) {
    const id = String(srv?.id || '');
    const name = String(srv?.name || id);
    const http = srv?.transport === 'http';
    const on = !!srv?.enabled;
    const tools: any[] = srv?.tools || [];
    // the address without its query and the program without its arguments: a key may stand in both
    const where = http ? String(srv?.url || '').split(/[?#]/)[0] : String(srv?.command || '');

    const remove = keyed(
      btn('danger', t('Kaldır'), () => {}, 'trash'),
      'remove:' + id,
    );
    const actions = el(
      'div',
      'mcp-actions',
      workButton('reconnect:' + id, t('Yeniden bağlan'), on, () => api.mcpReconnectServer(id)),
      workButton('refresh:' + id, t('Araçları yenile'), on, () => api.mcpRefreshTools(id)),
      keyed(
        btn('', t('Düzenle'), () => openForm(srv), 'pencil'),
        'edit:' + id,
      ),
      remove,
    );
    const question = confirmBox(
      'remove:' + id,
      t('Kayıtlı ayarlar ve anahtarlar silinir; uzak sunucudaki veriler veya bilgisayarındaki program silinmez.'),
      t('Kaldır'),
      remove,
      actions,
      async () => {
        const gone = await change(() => api.mcpDeleteServer(id));
        if (gone && opened?.id === id) closeForm();
        refocus('remove:' + id, 'add');
      },
    );

    return el(
      'div',
      'mcp-card mcp-external',
      el(
        'div',
        'mcp-card-head',
        el('div', 'mcp-card-title', raw('strong', 'mcp-name', name), where && raw('p', 'mcp-desc', where)),
        el(
          'div',
          'mcp-card-meta',
          raw('span', 'mcp-badge mcp-transport', http ? 'HTTP' : 'stdio'),
          srv?.status && statusBadge(srv.status),
          countBadge(srv),
        ),
        switchControl('server:' + id, on, t('Etkin'), name, (next) => void change(() => api.mcpToggleServer(id, next))),
      ),
      srv?.lastConnectedAt
        ? el('p', 'mcp-line', tf('Son başarılı bağlantı: {when}', { when: formatTime(srv.lastConnectedAt) }))
        : el('p', 'mcp-line mcp-muted', t('Henüz bağlanmadı.')),
      serverError(srv),
      actions,
      question,
      tools.length > 0 && toolsDetails(tools, id, true),
      !tools.length && on && el('p', 'mcp-empty', t('Araç bulunamadı. Bağlandıktan sonra “Araçları yenile” dene.')),
    );
  }

  function emptyExternal(add: HTMLElement) {
    const example = { name: 'Example stdio server', transport: 'stdio', command: 'npx', args: ['-y', '@example/mcp-server'] };
    return el(
      'div',
      'mcp-empty-state',
      el('p', 'mcp-empty', t('Henüz harici MCP sunucusu eklenmedi.')),
      add,
      el(
        'details',
        'mcp-example',
        el('summary', '', t('Örnek yapılandırma')),
        el('p', 'hint', t('Aşağıdaki yalnızca bir örnektir; test edilmemiştir ve herhangi bir hizmete bağlı değildir.')),
        raw('pre', 'mcp-code', JSON.stringify(example, null, 2)),
      ),
    );
  }

  function renderExternal() {
    const list: any[] = snap?.externalServers || [];
    const warnings: any[] = snap?.warnings || [];
    const add = keyed(
      btn(list.length ? '' : 'primary', t('Sunucu ekle'), () => openForm(), 'plus'),
      'add',
    );
    externalHost.replaceChildren(
      el(
        'section',
        'setting-section mcp-section',
        el(
          'div',
          'mcp-section-head',
          el('h4', 'mcp-section-title', t('Harici MCP Sunucuları')),
          list.length > 0 && add,
        ),
        el('p', 'hint', t('Kendi MCP sunucularını yerel program (stdio) veya Streamable HTTP ile ekleyebilirsin.')),
        ...warnings.map((w) => el('p', 'mcp-warn', t(String(w)))),
        list.length ? el('div', 'mcp-list', ...list.map((srv) => externalCard(srv))) : emptyExternal(add),
      ),
    );
  }

  // ---- servers tab: the add / edit form ----
  function openForm(server?: any, draft?: Draft) {
    const id = String(server?.id || '');
    if (opened && opened.id === id && !draft) return opened.focus();
    opened?.stop();
    const from = draft || draftOf(server);
    let transport = from.transport;

    /** Where each field's error is written. */
    const places = new Map<string, { control: HTMLElement; error: HTMLElement }>();
    function errorPlace(key: string, control: HTMLElement) {
      const error = el('span', 'mcp-field-error');
      error.id = 'mcp-field-' + key + '-error';
      error.hidden = true;
      places.set(key, { control, error });
      return error;
    }
    function field(key: string, label: string, control: HTMLElement, hint = '') {
      control.id = 'mcp-field-' + key;
      const name = el('label', 'mcp-field-label', t(label));
      name.htmlFor = control.id;
      const error = errorPlace(key, control);
      const note = el('span', 'mcp-field-hint', hint && t(hint));
      note.id = control.id + '-hint';
      control.setAttribute('aria-describedby', (hint ? note.id + ' ' : '') + error.id);
      return el('div', 'mcp-field', name, control, hint && note, error);
    }
    function textInput(value: string, placeholder = '', type = 'text') {
      const input = el('input', 'mcp-input');
      input.type = type;
      input.value = value;
      input.placeholder = placeholder;
      input.autocomplete = 'off';
      input.spellcheck = false;
      return input;
    }
    const example = (text: string) => t('Örn.') + text;

    const kinds = el('div', 'mcp-transport-row');
    kinds.setAttribute('role', 'radiogroup');
    kinds.setAttribute('aria-label', t('Bağlantı türü'));
    for (const [kind, label] of [
      ['stdio', 'Yerel (stdio)'],
      ['http', 'Uzak (Streamable HTTP)'],
    ] as [Transport, string][]) {
      const input = el('input');
      input.type = 'radio';
      input.name = 'mcp-form-transport';
      input.value = kind;
      input.checked = kind === transport;
      input.onchange = () => setTransport(kind);
      kinds.append(el('label', 'mcp-radio', input, el('span', 'mcp-radio-text', t(label))));
    }

    const nameInput = textInput(from.name, t('Örn. Dosya Sunucusu'));
    nameInput.maxLength = 60;

    // ---- stdio ----
    const commandInput = textInput(from.command, example(' npx'));
    const argsInput = el('textarea', 'mcp-input mcp-textarea');
    argsInput.rows = 3;
    argsInput.value = from.args;
    argsInput.placeholder = example('\n-y\n@example/mcp-server');
    argsInput.spellcheck = false;
    const cwdInput = textInput(from.cwd, example(' C:\\Projeler\\Benim Sunucu'));

    type EnvRow = { key: HTMLInputElement; value: HTMLInputElement; secret: HTMLInputElement; stored: string };
    const envRows: EnvRow[] = [];
    const envList = el('div', 'mcp-env');
    const envError = errorPlace('env', envList);
    function addEnvRow(item: EnvDraft) {
      const key = textInput(item.key, t('Değişken adı'));
      const value = textInput(item.value);
      const secret = el('input');
      secret.type = 'checkbox';
      secret.checked = item.secret;
      key.setAttribute('aria-label', t('Ortam değişkeni adı'));
      value.setAttribute('aria-label', t('Ortam değişkeni değeri'));
      for (const input of [key, value]) input.setAttribute('aria-describedby', envError.id);
      const row: EnvRow = { key, value, secret, stored: item.stored };
      const sync = () => {
        value.type = secret.checked ? 'password' : 'text';
        // a saved secret never comes back to this page; left blank, it stays as it is
        const saved = secret.checked && !!item.stored && key.value.trim() === item.stored;
        value.placeholder = t(saved ? 'Kayıtlı · değiştirmek için gir' : 'Değer');
      };
      secret.onchange = sync;
      key.oninput = sync;
      sync();
      const removeRow = () => {
        envRows.splice(envRows.indexOf(row), 1);
        node.remove();
        addEnv.focus();
      };
      const node = el(
        'div',
        'mcp-env-row',
        key,
        value,
        el('label', 'mcp-env-secret', secret, el('span', '', t('Gizli'))),
        iconButton('trash', t('Satırı kaldır'), removeRow, 'mcp-btn mcp-btn-small danger'),
      );
      envRows.push(row);
      envList.append(node);
      return row;
    }
    const addEnv = btn(
      'mcp-btn-small',
      t('Değişken ekle'),
      () => addEnvRow({ key: '', value: '', secret: false, stored: '' }).key.focus(),
      'plus',
    );
    for (const item of from.env) addEnvRow(item);
    const envField = el(
      'div',
      'mcp-field',
      el('span', 'mcp-field-label', t('Ortam değişkenleri')),
      envList,
      envError,
      addEnv,
    );
    envField.setAttribute('role', 'group');
    envField.setAttribute('aria-label', t('Ortam değişkenleri'));
    const stdioGroup = el(
      'div',
      'mcp-group',
      field('command', 'Yürütülebilir dosya', commandInput),
      field('args', 'Argümanlar', argsInput, 'Her satıra bir argüman yaz. Argümanlar kabukla birleştirilmez.'),
      field(
        'cwd',
        'Çalışma klasörü',
        cwdInput,
        'Boş bırakılırsa kullanıcı klasörün kullanılır. Boşluk ve Türkçe karakter içeren yollar desteklenir.',
      ),
      envField,
      el('p', 'mcp-warn', t('Yerel program, bu bilgisayarda mevcut Windows kullanıcı yetkilerinle çalışır.')),
    );

    // ---- Streamable HTTP ----
    const urlInput = textInput(from.url, 'https://example.com/mcp', 'url');
    const loopbackInput = el('input');
    loopbackInput.type = 'checkbox';
    loopbackInput.checked = from.loopback;
    const authSelect = el('select', 'mcp-select');
    for (const [value, label] of [
      ['none', 'Yok'],
      ['bearer', 'Bearer Token'],
      ['header', 'Özel Başlık'],
    ]) {
      authSelect.add(new Option(t(label), value));
    }
    authSelect.value = from.authType;
    const headerInput = textInput(from.headerName, example(' X-API-Key'));
    const tokenInput = textInput(from.token, server?.hasAuthSecret ? t('Kayıtlı · değiştirmek için gir') : '', 'password');
    const headerField = field('headerName', 'Başlık adı', headerInput);
    const tokenField = field('token', 'Erişim anahtarı / token', tokenInput);
    authSelect.onchange = () => {
      headerField.hidden = authSelect.value !== 'header';
      tokenField.hidden = authSelect.value === 'none';
    };
    authSelect.onchange(new Event('change'));
    const httpGroup = el(
      'div',
      'mcp-group',
      field('url', 'Sunucu URL’si', urlInput),
      el(
        'label',
        'mcp-check',
        loopbackInput,
        el('span', '', t('Yerel geliştirme için loopback HTTP (127.0.0.1 / localhost) izni')),
      ),
      field('authType', 'Kimlik doğrulama', authSelect),
      headerField,
      tokenField,
    );

    const timeoutInput = textInput(from.timeout, '', 'number');
    timeoutInput.classList.add('mcp-input-num');
    timeoutInput.min = '5';
    timeoutInput.max = '300';
    timeoutInput.step = '1';

    // ---- preview, test and buttons ----
    const previewArea = el('div', 'mcp-preview');
    previewArea.hidden = true;
    previewArea.tabIndex = -1;
    previewArea.setAttribute('role', 'group');
    previewArea.setAttribute('aria-label', t('Çalıştırılacak komut ve çalışma klasörü:'));
    const testArea = el('div', 'mcp-test-area');
    testArea.setAttribute('role', 'status');
    const saveButton = btn('primary', t('Kaydet'), () => {});
    saveButton.type = 'submit';
    const testButton = btn('', t('Bağlantıyı dene'), () => void startTest(), 'bolt');
    const noSecrets = snap?.safeStorageAvailable === false;
    const title = el('h4', 'mcp-form-title', t(id ? 'Sunucuyu düzenle' : 'Sunucu ekle'));
    title.id = 'mcp-form-title';
    const form = el(
      'form',
      'mcp-form',
      title,
      kinds,
      field('name', 'Ad', nameInput),
      stdioGroup,
      httpGroup,
      noSecrets &&
        el(
          'p',
          'mcp-warn',
          t('Windows güvenli şifrelemesi bu bilgisayarda kullanılamıyor; gizli değer içeren bir sunucu kaydedilemez.'),
        ),
      field('timeout', 'Zaman aşımı (sn)', timeoutInput),
      previewArea,
      testArea,
      el('div', 'mcp-form-actions', saveButton, testButton, btn('', t('Vazgeç'), closeForm)),
    );
    form.noValidate = true;
    form.setAttribute('aria-labelledby', title.id);
    form.onsubmit = (e) => {
      e.preventDefault();
      void save();
    };
    form.onkeydown = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // or the settings window closes with it
      e.stopPropagation();
      closeForm();
    };
    // a shown command or a test result belongs to what stood in the fields then
    form.oninput = () => {
      closePreview();
      if (!testId) testArea.replaceChildren();
    };

    function setTransport(kind: Transport) {
      transport = kind;
      stdioGroup.hidden = kind !== 'stdio';
      httpGroup.hidden = kind !== 'http';
    }
    setTransport(transport);

    function collect() {
      const input: any = {
        id: id || undefined,
        name: nameInput.value.trim(),
        transport,
        timeoutMs: Math.round(Number(timeoutInput.value) * 1000),
      };
      if (transport === 'stdio') {
        input.command = commandInput.value.trim();
        input.args = argsInput.value
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        input.cwd = cwdInput.value.trim();
        input.env = {};
        input.secretEnv = {};
        input.secretEnvKeys = [];
        for (const row of envRows) {
          const key = row.key.value.trim();
          if (!key) continue;
          if (!row.secret.checked) input.env[key] = row.value.value;
          else {
            input.secretEnvKeys.push(key);
            if (row.value.value) input.secretEnv[key] = row.value.value;
          }
        }
      } else {
        input.url = urlInput.value.trim();
        input.authType = authSelect.value;
        input.headerName = headerInput.value.trim();
        input.allowLoopbackHttp = loopbackInput.checked;
        if (input.authType !== 'none' && tokenInput.value) input.token = input.authSecret = tokenInput.value;
      }
      return input;
    }

    /** The quick checks; the store has the last word. The first wrong field gets the focus. */
    function validate(input: any): boolean {
      for (const { error } of places.values()) error.hidden = true;
      for (const node of form.querySelectorAll('[aria-invalid]')) node.removeAttribute('aria-invalid');
      const wrong = (key: string, text: string, control = places.get(key)!.control) => {
        const { error } = places.get(key)!;
        if (error.hidden) error.textContent = t(text);
        error.hidden = false;
        control.setAttribute('aria-invalid', 'true');
      };
      const taken = (s: any) =>
        String(s?.id) !== id && String(s?.name || '').toLowerCase() === input.name.toLowerCase();
      if (!input.name) wrong('name', 'Ad gerekli.');
      else if ((snap?.externalServers || []).some(taken)) wrong('name', 'Bu adda bir sunucu zaten var.');
      if (!(input.timeoutMs >= 5000 && input.timeoutMs <= 300000)) {
        wrong('timeout', 'Zaman aşımı 5 ile 300 saniye arasında olmalı.');
      }
      if (input.transport === 'stdio') {
        if (!input.command) wrong('command', 'Yürütülebilir dosya gerekli.');
        for (const row of envRows) {
          const key = row.key.value.trim();
          if (!key) {
            if (row.value.value) wrong('env', 'Değişkenin adını yaz.', row.key);
          } else if (row.secret.checked && !row.value.value && row.stored !== key) {
            wrong('env', 'Yeni gizli değişkenin değerini gir.', row.value);
          }
        }
      } else {
        let url: URL | null = null;
        try {
          url = new URL(input.url);
        } catch {}
        if (!url || !/^https?:$/.test(url.protocol)) wrong('url', 'Geçerli bir URL gir (https://…).');
        else if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) {
          if (!input.allowLoopbackHttp) {
            wrong('url', 'Bu adres kendi bilgisayarını gösteriyor; loopback iznini işaretle.');
          }
        } else if (url.protocol !== 'https:') wrong('url', 'Uzak sunucu HTTPS kullanmalı.');
        if (input.authType === 'header' && !input.headerName) wrong('headerName', 'Başlık adı gerekli.');
      }
      const first = form.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.focus();
      return !first;
    }

    function closePreview() {
      previewArea.hidden = true;
      previewArea.replaceChildren();
    }

    let testId = ''; // the test that runs now
    let asked = 0; // only the last preview asked for is shown
    function stop() {
      asked++;
      if (!testId) return;
      const running = testId;
      testId = ''; // its answer is not shown any more
      void Promise.resolve(api.mcpCancelTest?.(running)).catch(() => {});
    }

    async function startTest() {
      const input = collect();
      if (!validate(input)) return;
      stop();
      closePreview();
      testArea.replaceChildren();
      if (input.transport !== 'stdio') return runTest(input);
      // a local program starts only after its command was shown
      const mine = asked;
      let preview: any;
      try {
        preview = await api.mcpPreviewCommand(input);
      } catch (e) {
        preview = { ok: false, error: reasonOf(e) || 'İşlem tamamlanamadı.' };
      }
      if (mine === asked && form.isConnected) showPreview(preview, input);
    }

    /** “Başlat” runs exactly the input whose command is shown. */
    function showPreview(preview: any, input: any) {
      const error = preview?.error || (preview?.ok === false && (preview.text || 'İşlem tamamlanamadı.'));
      if (error) {
        const { errorCode, actionHint, diagnostics } = preview;
        testArea.replaceChildren(errorBlock(error, errorCode || 'invalid_config', actionHint, diagnostics));
        return;
      }
      const command =
        preview?.commandLine || preview?.displayCommand || [input.command, ...(preview?.args || input.args)].join(' ');
      const cwd = preview?.cwd || input.cwd;
      const names: string[] = preview?.envNames || [];
      const notes = [preview?.warning, ...(preview?.notes || [])].filter(Boolean);
      const go = () => {
        closePreview();
        void runTest(input);
      };
      const back = () => {
        closePreview();
        testButton.focus();
      };
      previewArea.replaceChildren(
        el('p', 'mcp-preview-title', t('Çalıştırılacak komut ve çalışma klasörü:')),
        raw('pre', 'mcp-code', String(command)),
      );
      if (cwd) previewArea.append(raw('p', 'mcp-line', tf('Çalışma klasörü: {cwd}', { cwd: String(cwd) })));
      if (names.length) {
        previewArea.append(raw('p', 'mcp-line', t('Ortam değişkenleri') + ': ' + names.join(', ')));
      }
      previewArea.append(
        ...notes.map((note) => el('p', 'mcp-warn', t(String(note)))),
        el(
          'div',
          'mcp-actions',
          btn('primary', t('Başlat ve araçları keşfet'), go),
          btn('', t('Vazgeç'), back),
        ),
      );
      previewArea.hidden = false;
      previewArea.focus();
    }

    async function runTest(input: any) {
      stop();
      const mine = 'mcp-test-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      testId = mine;
      const cancel = btn('mcp-btn-small', t('İptal et'), () => {
        stop();
        testArea.replaceChildren();
        testButton.focus();
        say(t('Test iptal edildi.'));
      });
      testArea.replaceChildren(
        el(
          'div',
          'mcp-testing',
          el('span', 'mcp-spinner'),
          el('span', '', t('Bağlanıyor ve araçlar keşfediliyor…')),
          cancel,
        ),
      );
      if (focusLost()) cancel.focus();
      let result: any;
      try {
        result = await api.mcpTestServer(input, { testId: mine });
      } catch (e) {
        result = { ok: false, text: reasonOf(e) };
      }
      if (testId !== mine) return; // cancelled, or a newer test runs
      testId = '';
      testArea.replaceChildren(testResult(result));
      if (focusLost()) testButton.focus();
    }

    function testResult(result: any) {
      if (!result?.ok) {
        return errorBlock(result?.text || result?.error, result?.errorCode, result?.actionHint, result?.diagnostics);
      }
      const facts = el('dl', 'mcp-facts');
      const fact = (label: string, value: unknown) =>
        facts.append(el('dt', '', t(label)), raw('dd', '', String(value)));
      if (result.serverInfo?.name) fact('Sunucu', result.serverInfo.name);
      if (result.protocolVersion) fact('Protokol', result.protocolVersion);
      fact('Araçlar', result.toolCount ?? (result.tools || []).length);
      return el(
        'div',
        'mcp-result mcp-result-ok',
        el('p', 'mcp-result-title', t('Bağlantı başarılı')),
        facts,
        result.droppedTools > 0 &&
          el('p', 'mcp-note', tf('{n} araç tanımı geçersiz olduğu için alınmadı.', { n: result.droppedTools })),
      );
    }

    let saving = false;
    async function save() {
      if (saving) return;
      const input = collect();
      if (!validate(input)) return;
      saving = true;
      saveButton.setAttribute('aria-disabled', 'true');
      const saved = await change(() => api.mcpSaveServer(input), 'Sunucu kaydedildi.');
      saving = false;
      saveButton.removeAttribute('aria-disabled');
      if (saved && form.isConnected) closeForm();
    }

    opened = {
      id,
      server,
      stop,
      draft: () => ({
        transport,
        name: nameInput.value,
        command: commandInput.value,
        args: argsInput.value,
        cwd: cwdInput.value,
        env: envRows.map((row) => ({
          key: row.key.value,
          value: row.value.value,
          secret: row.secret.checked,
          stored: row.stored,
        })),
        url: urlInput.value,
        loopback: loopbackInput.checked,
        authType: authSelect.value,
        headerName: headerInput.value,
        token: tokenInput.value,
        timeout: timeoutInput.value,
      }),
      focus: () => {
        form.scrollIntoView({ block: 'start' });
        nameInput.focus({ preventScroll: true });
      },
    };
    formHost.replaceChildren(form);
    if (!draft) opened.focus();
  }

  function closeForm() {
    if (!opened) return;
    const { id, stop } = opened;
    opened = null;
    stop();
    formHost.replaceChildren();
    refocus('edit:' + id, 'add');
  }

  // ---- tables ----
  /** On a narrow window a wide table scrolls inside its own box, with the arrow keys as well. */
  function table(cls: string, name: string, heads: string[], rows: HTMLElement[][]) {
    const headCells = heads.map((text) => {
      const th = el('th', '', t(text));
      th.scope = 'col';
      return th;
    });
    const wrap = el(
      'div',
      'mcp-table-wrap',
      el(
        'table',
        ('mcp-table ' + cls).trim(),
        el('thead', '', el('tr', '', ...headCells)),
        el('tbody', '', ...rows.map((cells) => el('tr', '', ...cells))),
      ),
    );
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', name);
    return wrap;
  }
  const providerList = (): any[] =>
    Array.isArray(snap?.providers) ? snap.providers : Object.values(snap?.providers || {});

  // ---- selection tab ----
  function renderSelection() {
    const mode = snap?.selectionMode || 'auto';
    const group = el('div', 'mcp-mode-group');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', t('Araç seçim modu'));
    for (const [value, label, text] of MODES) {
      const input = keyed(el('input'), 'mode:' + value);
      input.type = 'radio';
      input.name = 'mcp-selection-mode';
      input.value = value;
      input.checked = mode === value;
      input.onchange = () => void change(() => api.mcpSetSelectionMode(value));
      group.append(
        el(
          'label',
          mode === value ? 'mcp-mode-card is-active' : 'mcp-mode-card',
          input,
          el(
            'span',
            'mcp-mode-body',
            el('strong', 'mcp-mode-name', t(label)),
            el('span', 'mcp-mode-desc', t(text)),
          ),
        ),
      );
    }
    const section = el(
      'section',
      'setting-section mcp-section',
      el('h4', 'mcp-section-title', t('Araç Seçimi')),
      el('p', 'hint', t('Araçların modele nasıl sunulacağını seç. Otomatik, çoğu durumda uygundur.')),
      group,
    );
    const providers = providerList();
    if (providers.length) {
      section.append(
        el('h5', 'mcp-sub-title', t('Sağlayıcı uyumluluğu')),
        table(
          '',
          t('Sağlayıcı uyumluluğu'),
          ['Sağlayıcı', 'Aktarım', 'Doğrudan araç bütçesi', 'Not'],
          providers.map((p) => [
            el('td', '', t(String(p?.label || p?.id || ''))),
            el('td', '', t(PROVIDER_TRANSPORTS[p?.transport] || String(p?.transport || '—'))),
            el('td', 'mcp-num', number(p?.maxDirectTools)),
            el('td', 'mcp-wrap', t(String(p?.note || '—'))),
          ]),
        ),
      );
    }
    panelOf('selection').replaceChildren(section);
  }

  // ---- statistics tab ----
  const number = (value: any) => (value == null ? '—' : Number(value).toLocaleString(locale(uiLanguage())));
  const millis = (value: any) => (value == null ? '—' : number(Math.round(Number(value))) + ' ms');

  /** The name of a row: a tool with its server, a server, or a provider. */
  function statName(row: any): string {
    const server = serverLabel(row?.serverId, row?.serverName);
    if (row?.toolName) return row.toolName + (server ? ' · ' + server : '');
    if (server) return server;
    const provider = providerList().find((p) => p?.id === row?.provider);
    return t(String(provider?.label || row?.provider || row?.label || row?.key || '—'));
  }

  function breakdown(title: string, rows: any[]) {
    return el(
      'div',
      'mcp-breakdown',
      el('h5', 'mcp-sub-title', t(title)),
      rows.length
        ? table(
            'mcp-table-stats',
            t(title),
            ['Ad', 'Çağrı', 'Başarı', 'Hata', 'Reddedilen', 'İptal edilen', 'Zaman aşımı', 'p50', 'p95'],
            rows.map((row) => [
              raw('td', 'mcp-wrap', statName(row)),
              ...[row?.calls, row?.success, row?.errors, row?.denied, row?.cancelled, row?.timeouts].map((n) =>
                el('td', 'mcp-num', number(n)),
              ),
              ...[row?.p50Ms, row?.p95Ms].map((n) => el('td', 'mcp-num', millis(n))),
            ]),
          )
        : el('p', 'mcp-empty', t('Kayıt yok.')),
    );
  }

  /** Reads the numbers, after `run` when a change comes first; its answer counts when it brings them. */
  async function loadMetrics(run?: () => Promise<any>) {
    try {
      const answer = await run?.();
      metrics = typeof answer?.empty === 'boolean' ? answer : (await api.mcpMetricsRead()) || { empty: true };
    } catch (e) {
      metrics ??= { failed: true };
      fail(e);
    }
    if (tab === 'stats') render();
  }

  function renderStats() {
    const section = el('section', 'setting-section mcp-section', el('h4', 'mcp-section-title', t('İstatistikler')));
    if (metrics && !metrics.failed) {
      section.append(
        el(
          'div',
          'mcp-metrics-toggle',
          switchControl(
            'metrics',
            !!metrics.enabled,
            t('Yerel araç istatistiklerini topla'),
            '',
            (on) => void loadMetrics(() => api.mcpMetricsToggle(on)),
          ),
        ),
      );
    }
    const retention = metrics?.retention;
    const retentionNote =
      retention?.days && retention?.records
        ? ' ' +
          tf('Son {days} gün veya en fazla {records} kayıt saklanır.', {
            days: number(retention.days),
            records: number(retention.records),
          })
        : '';
    section.append(
      el(
        'p',
        'hint',
        t('Geçici sohbetler hariç tutulur. Hiçbir telemetri dışa gönderilmez; sayılar bu bilgisayarda kalır.') +
          retentionNote,
      ),
    );
    const metricWarnings: any[] = Array.isArray(metrics?.warnings) ? metrics.warnings : [];
    for (const w of metricWarnings) {
      section.append(el('p', 'mcp-warn', t(String(w))));
    }
    panelOf('stats').replaceChildren(section);
    if (!metrics || metrics.failed || metrics.empty) {
      const text = !metrics ? 'Yükleniyor…' : metrics.failed ? 'İstatistikler okunamadı.' : 'Henüz ölçüm yok.';
      section.append(el('p', 'mcp-empty', t(text)));
      return;
    }

    const sum = metrics.totals || {};
    const cards: [string, string][] = [
      ['Toplam çağrı', number(sum.calls)],
      ['Başarı', number(sum.success)],
      ['Hata', number(sum.errors)],
      ['Reddedilen', number(sum.denied)],
      ['İptal edilen', number(sum.cancelled)],
      ['Zaman aşımı', number(sum.timeouts)],
      ['Yeniden deneme', number(sum.retries)],
      ['Medyan p50', millis(sum.p50Ms)],
      ['p95', millis(sum.p95Ms)],
      ['Ort. kuyruk', millis(sum.avgQueueMs)],
      ['Ort. onay', millis(sum.avgApprovalMs)],
      ...(sum.measuredTokens > 0 ? ([['Ölçülen token', number(sum.measuredTokens)]] as [string, string][]) : []),
      ['Tahmini şema maliyeti', number(sum.estimatedSchemaTokens)],
      ['Tahmini sonuç maliyeti', number(sum.estimatedResultTokens)],
    ];
    const clear = keyed(
      btn('danger', t('İstatistikleri temizle'), () => {}, 'trash'),
      'clear',
    );
    const actions = el('div', 'mcp-actions', clear);
    section.append(
      el(
        'div',
        'mcp-stat-cards',
        ...cards.map(([label, value]) =>
          el(
            'div',
            'mcp-stat-card',
            el('span', 'mcp-stat-value', value),
            el('span', 'mcp-stat-label', t(label)),
          ),
        ),
      ),
      breakdown('Sunucu kırılımı', metrics.byServer || []),
      breakdown('Sağlayıcı kırılımı', metrics.byProvider || []),
      breakdown('Araç kırılımı', metrics.byTool || []),
      actions,
      confirmBox(
        'clear',
        t('Yerel araç istatistikleri silinsin mi?'),
        // “Temizle” is “Clear” in the tables, a word the weather uses for the sky: other languages say it in full
        uiLanguage() === 'tr' ? 'Temizle' : t('İstatistikleri temizle'),
        clear,
        actions,
        async () => {
          await loadMetrics(() => api.mcpMetricsClear());
          refocus('clear', 'metrics');
        },
      ),
    );
  }

  // ---- orchestration ----
  function render() {
    const active = document.activeElement as HTMLElement | null;
    const held = active && root.contains(active) ? active.dataset.mcpKey : '';
    if (tab === 'stats') renderStats();
    else if (!snap) {
      const waiting = el('p', 'mcp-empty', t(unread ? 'MCP ayarları okunamadı.' : 'Yükleniyor…'));
      if (tab === 'selection') panelOf('selection').replaceChildren(waiting);
      else {
        internalHost.replaceChildren(waiting);
        externalHost.replaceChildren();
      }
    } else if (tab === 'selection') renderSelection();
    else {
      renderInternal();
      renderExternal();
    }
    if (held) refocus(held);
  }

  function selectTab(id: TabId) {
    tab = id;
    for (const x of tabs) {
      const on = x.id === id;
      x.panel.hidden = !on;
      x.button.setAttribute('aria-selected', String(on));
      x.button.tabIndex = on ? 0 : -1;
    }
    render();
    if (id === 'stats') void loadMetrics();
  }

  async function load() {
    try {
      snap = (await api.mcpState()) || snap;
      unread = !snap;
    } catch (e) {
      unread = true;
      fail(e);
    }
    render();
  }

  const shown = () => page.getClientRects().length > 0;
  api.onMcpChanged?.((s: any) => {
    const complete = Array.isArray(s?.externalServers);
    if (complete) snap = s;
    if (!shown()) return; // read and drawn again when the page opens
    if (complete) render();
    else void load();
  });
  api.onMcpMetricsChanged?.((next: any) => {
    const complete = typeof next?.empty === 'boolean';
    if (complete) metrics = next;
    if (!shown() || tab !== 'stats') return;
    if (complete) render();
    else void loadMetrics();
  });

  document.addEventListener('charles-language', () => {
    renderHead();
    sayHost.replaceChildren();
    if (opened) openForm(opened.server, opened.draft());
    render();
  });
  refreshOnShow(page, () => {
    void load();
    if (tab === 'stats') void loadMetrics();
  });
  renderHead();
  selectTab('servers');
}
