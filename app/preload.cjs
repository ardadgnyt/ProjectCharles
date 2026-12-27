const { contextBridge, ipcRenderer, webUtils } = require('electron');
const invoke = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
// v0.7.8: several listeners (the message box and the app window's Slime); v0.7.7 had one
// slot, so the second listener replaced the first and dropped files were never attached.
const dropCallbacks = new Set();
const dropCallback = (v) => {
  for (const cb of dropCallbacks)
    try {
      cb(v);
    } catch {}
};
const convertCallbacks = new Set();
const convertCallback = (v) => {
  for (const cb of convertCallbacks)
    try {
      cb(v);
    } catch {}
};
const shareDropCallbacks = new Set();
const shareDropCallback = (v) => {
  for (const cb of shareDropCallbacks)
    try {
      cb(v);
    } catch {}
};
const rackDropCallbacks = new Set();
const rackDropCallback = (v) => {
  for (const cb of rackDropCallbacks)
    try {
      cb(v);
    } catch {}
};
let lastDropSignal = 0;
function dropActive(active) {
  if (active && Date.now() - lastDropSignal < 350) return;
  lastDropSignal = Date.now();
  void invoke('drop-active', active).catch(() => {});
}
let internalDrag = false;
window.addEventListener(
  'dragstart',
  () => {
    internalDrag = true;
  },
  true,
);
window.addEventListener(
  'dragend',
  () => {
    internalDrag = false;
    dropActive(false);
  },
  true,
);
window.addEventListener(
  'dragover',
  (event) => {
    const types = Array.from(event.dataTransfer?.types || []);
    if (!internalDrag && (types.includes('Files') || types.includes('text/plain'))) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      dropActive(true);
    }
  },
  true,
);
window.addEventListener(
  'drop',
  (event) => {
    if (internalDrag) return;
    const files = Array.from(event.dataTransfer?.files || []);
    const text = event.dataTransfer?.getData('text/plain');
    if (!files.length && !text) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    dropActive(false);
    // v0.9.13: the Dosyalar card only opens its Dönüştür / Gönder tiles; a drop on the card
    // itself does nothing (the file is dropped again on one of the tiles)
    if (event.target && event.target.closest && event.target.closest('[data-drop="files"]')) return;
    // v0.8.10: files dropped on the converter card go to the converter, not to the chat
    const target = event.target && event.target.closest ? event.target.closest('[data-drop="convert"]') : null;
    if (target && files.length) {
      let paths;
      try {
        paths = files.map((f) => webUtils.getPathForFile(f));
      } catch (error) {
        convertCallback({ error: error.message });
        return;
      }
      invoke('convert-drop', paths).then(
        (batch) => convertCallback({ batch }),
        (error) => convertCallback({ error: error.message }),
      );
      return;
    }
    // v0.9.2: files dropped on the Gönder (Quick Share / AirDrop) card go to the share service
    const shareTarget = event.target && event.target.closest ? event.target.closest('[data-drop="share"]') : null;
    if (shareTarget && files.length) {
      let paths;
      try {
        paths = files.map((f) => webUtils.getPathForFile(f));
      } catch (error) {
        shareDropCallback({ error: error.message });
        return;
      }
      invoke('share-drop', paths).then(
        (state) => shareDropCallback({ state }),
        (error) => shareDropCallback({ error: error.message }),
      );
      return;
    }
    // v0.9.15: files dropped on Dosya Rafı are copied onto the shelf
    const rackTarget = event.target && event.target.closest ? event.target.closest('[data-drop="rack"]') : null;
    if (rackTarget) {
      if (!files.length) return;
      let paths;
      try {
        paths = files.map((f) => webUtils.getPathForFile(f));
      } catch (error) {
        rackDropCallback({ error: error.message });
        return;
      }
      invoke('rack-add', paths).then(
        (result) => rackDropCallback({ result }),
        (error) => rackDropCallback({ error: error.message }),
      );
      return;
    }
    let task;
    try {
      task = files.length
        ? invoke(
            'drop-files',
            files.map((f) => webUtils.getPathForFile(f)),
          )
        : invoke('drop-text', text);
    } catch (error) {
      dropCallback({ error: error.message });
      return;
    }
    task.then(
      (items) => dropCallback({ items }),
      (error) => dropCallback({ error: error.message }),
    );
  },
  true,
);
contextBridge.exposeInMainWorld('charles', {
  // v0.8.10: notch → card shelf → chat, and the converter
  islandView: (view) => invoke('island-view', view),
  islandViewRead: () => invoke('island-view-read'),
  onView: (cb) => ipcRenderer.on('ui-view', (_e, view) => cb(view)),
  shelfHold: (value) => invoke('shelf-hold', value),
  shelfHeight: (value, panel) => invoke('shelf-height', value, panel),
  // v0.9.14: Araçlar (colour picker, timer)
  colorPick: () => invoke('color-pick'),
  notchTool: (value) => invoke('notch-tool', value),
  focusQuiet: (value) => invoke('focus-quiet', value),
  notchMusic: (value) => invoke('notch-music', value),
  spotifyLyrics: () => invoke('spotify-lyrics'),
  spotifySearch: (query) => invoke('spotify-search', query),
  spotifyOpen: () => invoke('spotify-open'),
  spotifyIcon: () => invoke('spotify-icon'),
  onConvertDrop: (cb) => {
    if (typeof cb === 'function') convertCallbacks.add(cb);
  },
  onConvertProgress: (cb) => ipcRenderer.on('convert-progress', (_e, p) => cb(p)),
  convertChoose: () => invoke('convert-choose'),
  convertRun: (id, target, options) => invoke('convert-run', id, target, options),
  convertCancel: (id) => invoke('convert-cancel', id),
  convertReveal: (id) => invoke('convert-reveal', id),
  convertOpen: (id) => invoke('convert-open', id),
  convertFinish: (id, edited) => invoke('convert-finish', id, edited),
  convertFolder: () => invoke('convert-folder'),
  // v0.9.2: Gönder (Quick Share / AirDrop Send & Receive)
  onShareDrop: (cb) => {
    if (typeof cb === 'function') shareDropCallbacks.add(cb);
  },
  onShareState: (cb) => ipcRenderer.on('share-state', (_e, st) => cb(st)),
  onShareOffer: (cb) => ipcRenderer.on('share-offer', (_e, offer) => cb(offer)),
  shareState: () => invoke('share-state'),
  shareDiscover: () => invoke('share-discover'),
  shareChoose: () => invoke('share-choose'),
  shareRemoveFile: (filePath) => invoke('share-remove-file', filePath),
  shareReceiveMode: (mode) => invoke('share-receive-mode', mode),
  shareSend: (target) => invoke('share-send', target),
  shareCancel: () => invoke('share-cancel'),
  shareFirewall: (action) => invoke('share-firewall', action === 'allow' ? 'allow' : action === 'refresh' ? 'refresh' : 'check'),
  shareRespond: (id, accept) => invoke('share-respond', id, accept),
  shareReveal: (filePath) => invoke('share-reveal', filePath),
  wakeEnable: (value) => invoke('wake-enable', value),
  micPrivacy: (value) => invoke('mic-privacy', value),
  wakeArm: () => invoke('wake-arm'),
  wakeCheck: (bytes) => invoke('wake-check', bytes),
  wakeStop: () => invoke('wake-stop'),
  onPowerPaused: (cb) => ipcRenderer.on('ui-power-paused', (_e, value) => cb(value)),
  // v1.0.0 (perffix): a full-screen program in front covers Charles (main.cjs fullscreenOther)
  onFullscreenOther: (cb) => ipcRenderer.on('ui-fullscreen-other', (_e, value) => cb(value)),
  primaryRead: () => invoke('provider-primary-read'),
  onPrimary: (cb) => ipcRenderer.on('provider-primary-changed', (_e, value) => cb(value)),
  providersStatus: () => invoke('providers-status'),
  providersLogin: (id) => invoke('providers-login', id),
  providersAbacusTest: () => invoke('providers-abacus-test'),
  providersEvrenTest: () => invoke('providers-evren-test'),
  evrenKeyClear: () => invoke('evren-key-clear'),
  evrenTerms: () => invoke('evren-terms'),
  evrenTermsAccept: (version) => invoke('evren-terms-accept', version),
  evrenConnect: (key) => invoke('evren-connect', key),
  // v1.2.4: the uncensored Qwen models on this computer
  localModels: () => invoke('local-models'),
  localModelDownload: (id) => invoke('local-model-download', id),
  localModelCancel: (id) => invoke('local-model-cancel', id),
  localModelRemove: (id) => invoke('local-model-remove', id),
  onLocalModels: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('local-models-changed', listener);
    return () => ipcRenderer.removeListener('local-models-changed', listener);
  },
  providersKitTest: (id) => invoke('providers-kit-test', id),
  // v0.9.27: the models a GitHub Copilot plan has were read again and are not what they were
  onProviderModels: (cb) => ipcRenderer.on('provider-models-changed', (_e, value) => cb(value)),
  updateState: () => invoke('update-state'),
  updateCheck: () => invoke('update-check'),
  updateAuto: (value) => invoke('update-auto', value),
  updateInstall: () => invoke('update-install'),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, p) => cb(p)),
  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', (_e, info) => cb(info)),
  // v1.0.0: the second part of an update, a newer Electron (app/core/runtime-update.cjs)
  runtimeState: () => invoke('runtime-state'),
  runtimeFetch: () => invoke('runtime-fetch'),
  runtimeRestart: () => invoke('runtime-restart'),
  onRuntimeState: (cb) => ipcRenderer.on('runtime-state', (_e, s) => cb(s)),
  voiceAssistantStatus: (update) => invoke('voice-assistant-status', update),
  voiceAssistantKey: (args) => invoke('voice-assistant-key', args),
  voiceAssistantKeyPage: () => invoke('voice-assistant-key-page'),
  voiceAssistantMicrosoftKey: (args) => invoke('voice-assistant-microsoft-key', args),
  voiceAssistantMicrosoftKeyPage: () => invoke('voice-assistant-microsoft-key-page'),
  voiceAssistantPreview: (opts) => invoke('voice-assistant-preview', opts),
  voiceAssistantStart: () => invoke('voice-assistant-start'),
  voiceAssistantTurn: (args) => invoke('voice-assistant-turn', args),
  voiceAssistantSpeak: (args) => invoke('voice-assistant-speak', args),
  voiceAssistantSpeakLocal: (args) => invoke('voice-assistant-speak-local', args),
  voiceAssistantInterrupt: () => invoke('voice-assistant-interrupt'),
  voiceAssistantSpeechDone: (id) => invoke('voice-assistant-speech-done', id),
  voiceAssistantStop: (reason, id) => invoke('voice-assistant-stop', reason, id),
  onVoiceAssistant: (cb) => ipcRenderer.on('voice-assistant-event', (_e, event) => cb(event)),
  petDetach: (value) => invoke('pet-detach', value),
  petDrag: (active, origin) => invoke('pet-drag', active, origin),
  petDragMove: () => invoke('pet-drag-move'),
  // v0.9.18: Charles out of the panel, and what he read when dropped
  petHome: () => invoke('pet-home'),
  onPetOut: (cb) => ipcRenderer.on('ui-pet-out', (_e, v) => cb(v)),
  contentRead: (pick) => invoke('content-read', pick),
  contentForget: () => invoke('content-forget'),
  onContentContext: (cb) => ipcRenderer.on('content-context', (_e, v) => cb(v)),
  onContentReading: (cb) => ipcRenderer.on('content-reading', (_e, v) => cb(v)),
  pointerEnter: () => invoke('panel-pointer-enter'),
  onDesktopPet: (cb) => ipcRenderer.on('ui-desktop-pet', (_e, value) => cb(value)),
  onPetPhysics: (cb) => ipcRenderer.on('pet-physics', (_e, value) => cb(value)),
  panelResize: (height, save) => invoke('panel-resize', height, save),
  companionRead: () => invoke('companion-read'),
  companionSave: (value) => invoke('companion-save', value),
  weatherCities: (query) => invoke('weather-cities', query),
  weatherForecast: () => invoke('weather-forecast'),
  memoryImport: () => invoke('memory-import'),
  onCompanion: (cb) => ipcRenderer.on('companion-changed', (_e, value) => cb(value)),
  onFileDrop: (cb) => {
    if (typeof cb === 'function') dropCallbacks.add(cb);
  },
  capture: () => invoke('capture'),
  onCapture: (cb) => ipcRenderer.on('capture-attachment', (_e, item) => cb(item)),
  editMessage: (index) => invoke('message-edit', index),
  messageEditInfo: (index) => invoke('message-edit-info', index),
  editUndo: (fork, from) => invoke('message-edit-undo', fork, from),
  libraryOpen: (id, reveal = false) => invoke('library-open', { id, reveal }),
  defaultModel: (value) => invoke('default-model', value),
  startupModel: (value) => invoke('startup-model', value),
  // v0.9.18: Bas-konuş
  dictationRead: () => invoke('dictation-read'),
  dictationSave: (v) => invoke('dictation-save', v),
  dictationPause: (on) => invoke('dictation-pause', on),
  dictateAudio: (ticket, bytes) => invoke('dictate-audio', ticket, bytes),
  dictateFailed: (ticket, message) => invoke('dictate-failed', ticket, message),
  onDictateRecord: (cb) => ipcRenderer.on('dictate-record', (_e, v) => cb(v)),
  onDictateStop: (cb) => ipcRenderer.on('dictate-stop', (_e, v) => cb(v)),
  onDictateCancel: (cb) => ipcRenderer.on('dictate-cancel', (_e, v) => cb(v)),
  voiceArm: () => invoke('voice-arm'),
  voiceTranscribe: (data) => invoke('voice-transcribe', data),
  voiceSpeak: (text) => invoke('voice-speak', text),
  voiceStop: () => invoke('voice-stop'),
  usageRead: (force = false, provider = null) => invoke('usage-read', force, provider),
  onLayout: (callback) => ipcRenderer.on('ui-layout', (_e, v) => callback(v)),
  onLayoutDone: (callback) => ipcRenderer.on('ui-layout-done', (_e, v) => callback(v)),
  layoutDone: (id) => invoke('layout-done', id),
  performanceRead: () => invoke('performance-read'),
  performanceSet: (v) => invoke('performance-set', v),
  performanceClear: () => invoke('performance-clear'),
  personalRead: () => invoke('personal-read'),
  profileGuide: () => invoke('profile-guide'),
  profilePreview: (raw) => invoke('profile-preview', raw),
  profileSave: (items) => invoke('profile-save', items),
  personalEdit: (action, args) => invoke('personal-edit', { action, args }),
  historyManage: (args) => invoke('history-manage', args),
  foldersRead: scope => invoke('folders-read',scope),
  sessionNeighbor: direction => invoke('session-neighbor',direction),
  foldersEdit: (args) => invoke('folders-edit', args),
  foldersClassify: () => invoke('folders-classify'),
  onFoldersChanged: (fn) => ipcRenderer.on('folders-changed', () => fn()),
  panelPin: (value) => invoke('panel-pin', value),
  // v1.0.0 (perf2 P10): Settings → Performance → Düşük bellek modu
  lowMemoryActive: () => invoke('low-memory-active'),
  appRestart: () => invoke('app-restart'),
  historyItems: (action, id) => invoke('history-items', action, id),
  onHistoryChanged: (cb) => ipcRenderer.on('history-changed', () => cb()),
  downloads: (action, args) => invoke('downloads', action, args),
  onDownloadsChanged: (cb) => ipcRenderer.on('downloads-changed', () => cb()),
  onOpenTool: (cb) => ipcRenderer.on('charles-open-tool', (_e, tool) => cb(tool)),
  onCalendarChanged: (cb) => ipcRenderer.on('charles-calendar-changed', () => cb()),
  onDownloadOffer: (cb) => ipcRenderer.on('download-offer', (_e, msg) => cb(msg)),
  copy: (text, html) => invoke('clipboard-copy', text, html),
  editPaste: () => invoke('edit-paste'),
  onReleaseNotes: (cb) => ipcRenderer.on('release-notes', (_e, v) => cb(v)),
  releaseNotesAttach: (version) => invoke('release-notes-attach', version),
  videoPoster: id => invoke('video-poster',id),
  videoRead: id => invoke('video-read',id),
  videoSave: id => invoke('video-save',id),
  imageSave: (dataUrl, name) => invoke('image-save', dataUrl, name),
  imageAttach: (dataUrl, name) => invoke('image-attach', dataUrl, name),
  appIcon: (dataUrl) => invoke('app-icon', dataUrl),
  imageCopy: (dataUrl) => invoke('image-copy', dataUrl),
  media: (action) => invoke('media-control', action),
  onPersonal: (cb) => ipcRenderer.on('personal-changed', (_e, d) => cb(d)),
  onAlert: (cb) => ipcRenderer.on('personal-alert', (_e, d) => cb(d)),
  onPluginConfirm: (cb) => ipcRenderer.on('plugin-confirm', (_e, v) => cb(v)),
  pluginsStatus: () => invoke('plugins-status'),
  pluginsConfigure: (id, v) => invoke('plugins-configure', id, v),
  // v0.9.10: the original name of an attached file Charles keeps as <id>.pdf (for citation chips)
  attachmentName: (id) => invoke('attachment-name', id),
  // v0.9.15: the big view of a message sent just now; Dosya Rafı
  attachmentImage: (id) => invoke('attachment-image', id),
  artifactPreview: html => invoke('artifact-preview', html),
  rackList: () => invoke('rack-list'),
  rackRemove: (id) => invoke('rack-remove', id),
  rackPaste: () => invoke('rack-paste'),
  rackThumb: (id) => invoke('rack-thumb', id),
  rackDrag: (id, card, scale) => invoke('rack-drag', id, card, scale),
  onRackDrop: (cb) => {
    if (typeof cb === 'function') rackDropCallbacks.add(cb);
  },
  pluginsLogin: (id) => invoke('plugins-login', id),
  pluginsVerify: (id) => invoke('plugins-verify', id),
  pluginsDisconnect: (id) => invoke('plugins-disconnect', id),
  pluginsSettings: (v) => invoke('plugins-settings', v),
  pluginsList: (kind, q) => invoke('plugins-list', kind, q),
  pluginsHome: (entity, action) => invoke('plugins-home', entity, action),
  onPluginAlert: (cb) => ipcRenderer.on('plugin-alert', (_e, v) => cb(v)),
  onMailExplain: (cb) => ipcRenderer.on('mail-explain', (_e, v) => cb(v)),
  onProposal: (cb) => ipcRenderer.on('charles-proposal', (_e, v) => cb(v)),
  proposalAnswer: (id, action, said = '') => invoke('proposal-answer', id, action, said),
  chatLocal: (prompt, message, quota) => invoke('chat-local', prompt, message, quota),
  quotaClosed: (provider, roomId) => invoke('quota-closed', provider, roomId),
  chatHandoff: (roomId, model) => invoke('chat-handoff', roomId, model),
  charlesBubble: (v) => invoke('charles-bubble', v),
  onSweat: (cb) => ipcRenderer.on('charles-sweat', (_e, v) => cb(v)),
  wakeTrainingArm: () => invoke('wake-training-arm'),
  wakeTrainingSample: (v, training) => invoke('wake-training-sample', v, training),
  wakeTrainingSave: (v) => invoke('wake-training-save', v),
  pluginsSetupStart: (id) => invoke('plugins-setup-start', id),
  pluginsSetupPage: (id, step) => invoke('plugins-setup-page', id, step),
  pluginsSetupEnd: () => invoke('plugins-setup-end'),
  pluginsImportGoogle: () => invoke('plugins-import-google'),
  shortcutsRecord: (active) => invoke('shortcuts-record', active),
  shortcutsRead: () => invoke('shortcuts-read'),
  shortcutsSave: (v) => invoke('shortcuts-save', v),
  shortcutsApply: (id, key) => invoke('shortcuts-apply', id, key),
  onShortcut: (cb) => ipcRenderer.on('shortcut-action', (_e, v) => cb(v)),
  weeklyRead: (period) => invoke('weekly-read', period),
  weeklyEnable: (v) => invoke('weekly-enable', v),
  onWeekly: (cb) => ipcRenderer.on('weekly-summary', (_e, v) => cb(v)),
  boot: () => invoke('boot'),
  connect: () => invoke('connect'),
  login: () => invoke('login'),
  models: () => invoke('models'),
  chooseFolder: () => invoke('choose-folder'),
  send: (args) => invoke('send', args),
  steer: (text, attachments, roomId) => invoke('steer', text, attachments, roomId),
  // v0.7.1 SpecialBeta: workspace window
  workspace: (on) => invoke('workspace', on),
  workspaceWindow: (action, value) => invoke('workspace-window', action, value),
  workspaceState: () => invoke('workspace-state'),
  onWorkspace: (cb) => ipcRenderer.on('ui-workspace', (_e, v) => cb(v)),
  workspaceMail: () => invoke('workspace-mail'),
  filePreview: (file) => invoke('file-preview', file),
  fileOpen: (file, how) => invoke('file-open', file, how),
  fileSaveText: (name, text) => invoke('file-save-text', name, text),
  fileWriteCode: (name, text) => invoke('file-write-code', name, text),
  workspaceMailOpen: (id, recent) => invoke('workspace-mail-open', id, recent),
  workspaceMailRecent: () => invoke('workspace-mail-recent'),
  workspaceCalendar: (force, range) => invoke('workspace-calendar', force, range),
  workspaceCalendarAdd: (ev) => invoke('workspace-calendar-add', ev),
  workspaceCalendarUpdate: (id, ev) => invoke('workspace-calendar-update', id, ev),
  workspaceCalendarDelete: (id) => invoke('workspace-calendar-delete', id),
  whatsappDesktop: () => invoke('whatsapp-desktop'),
  whatsappPanel: (action, args) => invoke('whatsapp-panel', action, args),
  whatsappDevice: (kind) => invoke('whatsapp-device', kind),
  whatsappRead: () => invoke('whatsapp-read'),
  whatsappSave: (v) => invoke('whatsapp-save', v),
  // v0.8.8: WhatsApp messages in Charles
  whatsappLiveState: () => invoke('whatsapp-live-state'),
  whatsappLiveEnable: (on) => invoke('whatsapp-live-enable', on),
  whatsappLiveRestart: () => invoke('whatsapp-live-restart'),
  whatsappLiveConfigure: (v) => invoke('whatsapp-live-configure', v),
  whatsappLiveLogout: () => invoke('whatsapp-live-logout'),
  onWhatsappLive: (cb) => ipcRenderer.on('whatsapp-live', (_e, v) => cb(v)),
  onWhatsappMessage: (cb) => ipcRenderer.on('whatsapp-message', (_e, v) => cb(v)),
  // v1.3.3: a sent message was delivered or read. One listener only: a new one replaces the last
  onWhatsappChatChange: (cb) => {
    const fn = () => cb();
    ipcRenderer.on('whatsapp-chat-change', fn);
    return () => ipcRenderer.removeListener('whatsapp-chat-change', fn);
  },
  onWhatsappReceipt: (cb) => {
    const fn = () => cb();
    ipcRenderer.removeAllListeners('whatsapp-receipt');
    ipcRenderer.on('whatsapp-receipt', fn);
    return () => ipcRenderer.removeListener('whatsapp-receipt', fn);
  },
  workspaceHomeLayout: (ids) => invoke('workspace-home-layout', ids),
  workspaceHome: (force) => invoke('workspace-home', force),
  workspaceHomeAction: (entity, action) => invoke('workspace-home-action', entity, action),
  // v0.7.7
  reviewList: () => invoke('review-list'),
  reviewGet: (id) => invoke('review-get', id),
  reviewUndo: (id) => invoke('review-undo', id),
  // v0.9.18: Araçlar → Sistem izleyici
  metricsWatch: (on) => invoke('metrics-watch', on),
  metricsSelect: (value) => invoke('metrics-select', value),
  metricsPause: (on) => invoke('metrics-pause', on),
  metricsReset: () => invoke('metrics-reset'),
  metricsBackground: (on) => invoke('metrics-background', on),
  onMetrics: (cb) => ipcRenderer.on('metrics', (_e, v) => cb(v)),
  onMediaChanged: (cb) => ipcRenderer.on('media-changed', () => cb()),
  systemUsage: () => invoke('system-usage'),
  systemInfo: () => invoke('system-info'),
  workspaceDash: (patch) => invoke('workspace-dash', patch),
  // v0.8.0: modules
  modulesList: (manage = false) => invoke('modules-list', manage),
  modulesPick: (kind) => invoke('modules-pick', kind),
  modulesInstall: (token) => invoke('modules-install', token),
  modulesCancel: (token) => invoke('modules-cancel', token),
  modulesOpen: (id) => invoke('modules-open', id),
  modulesEnable: (id, value) => invoke('modules-enable', id, value),
  modulesRemove: (id, deleteData) => invoke('modules-remove', id, deleteData),
  modulesFolderRevoke: (moduleId, grantId) => invoke('modules-folder-revoke', moduleId, grantId),
  modulesDev: (value) => invoke('modules-dev', value),
  // v0.8.8: Slime for modules
  modulesLook: () => invoke('modules-look'),
  historyPage: (id,before) => invoke('history-page', id,before),
  historySearch: (q) => invoke('history-search', q),
  historyImage: (name, thumbnail = false) => invoke('history-image', name, thumbnail),
  // v1.1.0: a chat out to a .charles-chat file and back in (app/ai/chat-transfer.cjs)
  chatExport: (id) => invoke('chat-export', id),
  chatImport: () => invoke('chat-import'),
  onModuleReact: (cb) => ipcRenderer.on('module-react', (_e, v) => cb(v)),
  onModuleWear: (cb) => ipcRenderer.on('module-wear', (_e, v) => cb(v)),
  onModulesChanged: (cb) => {
    const fn = () => cb();
    ipcRenderer.on('modules-changed', fn);
    return () => ipcRenderer.removeListener('modules-changed', fn);
  },
  onModuleEmote: (cb) => {
    const fn = (_e, name) => cb(name);
    ipcRenderer.on('module-emote', fn);
    return () => ipcRenderer.removeListener('module-emote', fn);
  },
  resetAll: (scope) => invoke('reset-all', scope),
  openDataFolder: () => invoke('open-data-folder'),
  interrupt: (opts) => invoke('interrupt', opts),
  openLink: (url) => invoke('open-link', url),
  newChat: (options) => invoke('new-chat', options),
  reply: (args) => invoke('reply', args),
  expand: (value) => invoke('expand', value),
  quit: () => invoke('quit'),
  autoStart: (value) => invoke('auto-start', value),
  settings: (value) => invoke('settings', value),
  explorerMenu:value=>invoke('explorer-menu',value),
  onExplorer:cb=>ipcRenderer.on('explorer-files',(_,item)=>cb(item)),
  explorerFiles:async(action,paths)=>{
    if(action==='ask')dropCallback({items:await invoke('drop-files',paths)});
    if(action==='convert')convertCallback({batch:await invoke('convert-drop',paths)});
    if(action==='share')shareDropCallback({state:await invoke('share-drop',paths)});
    if(action==='rack')rackDropCallback({result:await invoke('rack-add',paths)});
  },
  calculator:()=>invoke('calculator'),
  temporary: () => invoke('session-temporary'),
  branch: args => invoke('session-branch',args),
  linkChat: args => invoke('session-link',args),
  sideQuestion: args => invoke('side-question',args),
  sessionNew: () => invoke('session-new'),
  sessionSelect: (id) => invoke('session-select', id),
  sessionClose: () => invoke('session-close'),
  openProject: () => invoke('open-project'),
  pasteImage: (bytes, name) => invoke('paste-image', bytes, name),
  chooseFiles: () => invoke('choose-files'),
  audioPreview: (id) => invoke('audio-preview', id),
  // v1.0.2: In-Charles Subagents
  subagentsList: (parentId) => invoke('subagents-list', parentId),
  subagentsRun: (opts) => invoke('subagents-run', opts),
  subagentsCancel: (id) => invoke('subagents-cancel', id),
  subagentsClear: (parentId) => invoke('subagents-clear', parentId),
  // v1.3.0: Ayarlar → Alt Ajanlar (default pool, encouragement, teams)
  subagentTeamsRead: () => invoke('subagent-teams-read'),
  subagentTeamsGlobalSave: (patch) => invoke('subagent-teams-global-save', patch),
  subagentTeamSave: (team) => invoke('subagent-team-save', team),
  subagentTeamDuplicate: (id) => invoke('subagent-team-duplicate', id),
  subagentTeamDelete: (id) => invoke('subagent-team-delete', id),
  subagentTeamPickFolder: () => invoke('subagent-team-pick-folder'),
  subagentTeamPickFiles: () => invoke('subagent-team-pick-files'),
  // v1.3.0: Shadow Checkpoints ("Geri Al" on a step, Ayarlar → Erişim)
  checkpointsList: (chatId) => invoke('checkpoints-list', chatId),
  checkpointPreview: (id) => invoke('checkpoint-preview', id),
  checkpointRestore: (id, opts) => invoke('checkpoint-restore', id, opts),
  checkpointsUsage: () => invoke('checkpoints-usage'),
  checkpointsSettings: (value) => invoke('checkpoints-settings', value),
  checkpointsClear: () => invoke('checkpoints-clear'),
  onCheckpoint: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('checkpoint', fn);
    return () => ipcRenderer.removeListener('checkpoint', fn);
  },
  // v1.3.0: Ayarlar → Hesap → encrypted profile backup
  profileSyncStatus: () => invoke('profile-sync-status'),
  profileSyncConfigure: (value) => invoke('profile-sync-configure', value),
  profileSyncPassword: (value) => invoke('profile-sync-password', value),
  profileSyncRecoveryKey: () => invoke('profile-sync-recovery-key'),
  profileSyncConnect: () => invoke('profile-sync-connect'),
  profileSyncBackup: (value) => invoke('profile-sync-backup', value),
  profileSyncCheck: () => invoke('profile-sync-check'),
  profileSyncRestore: (value) => invoke('profile-sync-restore', value),
  profileSyncExport: (value) => invoke('profile-sync-export', value),
  profileSyncImport: (value) => invoke('profile-sync-import', value),
  profileSyncMissingPaths: () => invoke('profile-sync-missing-paths'),
  profileSyncDismissPrompt: () => invoke('profile-sync-dismiss-prompt'),
  onProfileSync: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('profile-sync-status', fn);
    return () => ipcRenderer.removeListener('profile-sync-status', fn);
  },
  // v1.3.0: Ayarlar → Modüller → optional components
  componentsList: () => invoke('components-list'),
  componentsInstall: (id) => invoke('components-install', id),
  componentsRemove: (id, opts) => invoke('components-remove', id, opts),
  onComponentProgress: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('component-progress', fn);
    return () => ipcRenderer.removeListener('component-progress', fn);
  },
  onSubagentPreview: (cb) => ipcRenderer.on('subagent-preview', (_e, v) => cb(v)),
  onSubagents: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('subagents-updated', fn);
    return () => ipcRenderer.removeListener('subagents-updated', fn);
  },
  onExtras: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('extras-changed', fn);
    return () => ipcRenderer.removeListener('extras-changed', fn);
  },
  onStripInvisible: (callback) => ipcRenderer.on('strip-invisible', (_e, value) => callback(value)),
  onHidden: (callback) => {
    ipcRenderer.on('ui-hidden', (_e, v) => callback(v));
  },
  onPeek: (callback) => {
    ipcRenderer.on('character-peek', () => callback());
  },
  onSettings: (callback) => {
    ipcRenderer.on('show-settings', () => callback());
  },
  onCursor: (callback) => {
    const listener = (_e, value) => callback(value);
    ipcRenderer.on('cursor-position', listener);
    return () => ipcRenderer.removeListener('cursor-position', listener);
  },
  onEvent: (callback) => {
    const listener = (_e, value) => callback(value);
    ipcRenderer.on('agent-event', listener);
    return () => ipcRenderer.removeListener('agent-event', listener);
  },
  // v1.1.8: Built-in AI Extensions & panel drag state
  aiExtList: (roomId = null) => invoke('ai-ext-list', roomId),
  aiExtToggle: (id, enabled) => invoke('ai-ext-toggle', { id, enabled }),
  aiExtConfig: (id, config) => invoke('ai-ext-config', { id, config }),
  aiExtPreset: (presetId) => invoke('ai-ext-preset', presetId),
  aiExtInstall: (id) => invoke('ai-ext-install', id),
  aiExtUninstall: (id) => invoke('ai-ext-uninstall', id),
  aiExtRoomToggle: (roomId, id, enabled) => invoke('ai-ext-room-toggle', { roomId, id, enabled }),
  onAiExtProgress: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('ai-ext-progress', fn);
    return () => ipcRenderer.removeListener('ai-ext-progress', fn);
  },
  onAiExtChanged: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('ai-ext-changed', fn);
    return () => ipcRenderer.removeListener('ai-ext-changed', fn);
  },
  // v1.2.6: MCP Servers, dynamic tool selection, per-tool permissions, live approvals & local metrics
  mcpState: () => invoke('mcp-state'),
  mcpSetSelectionMode: (mode) => invoke('mcp-set-selection-mode', mode),
  mcpSaveServer: (input) => invoke('mcp-save-server', input),
  mcpDeleteServer: (id) => invoke('mcp-delete-server', id),
  mcpToggleServer: (id, enabled) => invoke('mcp-toggle-server', { id, enabled }),
  mcpPreviewCommand: (input) => invoke('mcp-preview-command', input),
  mcpTestServer: (input, opts) => invoke('mcp-test-server', { input, ...(opts || {}) }),
  mcpCancelTest: (testId) => invoke('mcp-cancel-test', testId),
  mcpReconnectServer: (id) => invoke('mcp-reconnect-server', id),
  mcpRefreshTools: (id) => invoke('mcp-refresh-tools', id),
  mcpSetToolEnabled: (serverId, toolName, enabled) => invoke('mcp-set-tool-enabled', { serverId, toolName, enabled }),
  mcpSetPermission: (args) => invoke('mcp-set-permission', args),
  mcpMetricsRead: () => invoke('mcp-metrics-read'),
  mcpMetricsToggle: (enabled) => invoke('mcp-metrics-toggle', enabled),
  mcpMetricsClear: () => invoke('mcp-metrics-clear'),
  mcpApprovalReply: (callId, decision) => invoke('mcp-approval-reply', { callId, decision }),
  mcpPendingApprovals: () => invoke('mcp-pending-approvals'),
  subagentsEvents: (opts) => invoke('subagents-events', opts),
  onMcpChanged: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('mcp-changed', fn);
    return () => ipcRenderer.removeListener('mcp-changed', fn);
  },
  onMcpMetricsChanged: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('mcp-metrics-changed', fn);
    return () => ipcRenderer.removeListener('mcp-metrics-changed', fn);
  },
  onMcpApproval: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('mcp-approval', fn);
    return () => ipcRenderer.removeListener('mcp-approval', fn);
  },
  onMcpApprovalResolved: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('mcp-approval-resolved', fn);
    return () => ipcRenderer.removeListener('mcp-approval-resolved', fn);
  },
  onSubagentEvent: (callback) => {
    const fn = (_e, value) => callback(value);
    ipcRenderer.on('subagents-event', fn);
    return () => ipcRenderer.removeListener('subagents-event', fn);
  },
  onDrag: (callback) => {
    const fn = (_e, value) => callback(Boolean(value));
    ipcRenderer.on('ui-drag', fn);
    return () => ipcRenderer.removeListener('ui-drag', fn);
  },
  onExpanded: (callback) => {
    const listener = (_e, value) => callback(value);
    ipcRenderer.on('ui-expanded', listener);
    return () => ipcRenderer.removeListener('ui-expanded', listener);
  },
});
