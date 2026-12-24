// Local-Whisper Voice Assistant UI, Settings → Voice Assistant page, audio capture,
// single-mic wake handoff, adaptive VAD, barge-in, unified PCM TTS playback
// (Built-in Piper TTS, Microsoft William Multilingual, Google TTS), and follow-up window.
import { stateLine } from '../settings/connected-state';
import { pluginGuideUI } from '../settings/plugin-guide';
import { refreshOnShow } from '../settings/refresh-on-show';
import { t } from '../settings/i18n';
import { wavBytes } from './wav';
import { AudioChunkGate, FollowUpTimer, UtteranceDetector, VOICE_VAD } from './voice-session';

export type WakeHandoff = {
  stream: MediaStream;
  ctx: AudioContext;
  source: MediaStreamAudioSourceNode;
  initialFrames: Float32Array[];
  detach: () => void;
};

const PROVIDER_LABELS: Record<string, string> = {
  claude: 'Claude',
  gpt: 'Codex',
  gemini: 'Antigravity',
};

const PHASE_LABELS: Record<string, string> = {
  listening: 'Sesli asistan · Dinliyor',
  transcribing: 'Sesli asistan · Yazıya çevriliyor',
  executing: 'Sesli asistan · İşlem yapılıyor',
  confirming: 'Sesli asistan · Onay bekleniyor',
  speaking: 'Sesli asistan · Konuşuyor',
  followup: 'Sesli asistan · Takip bekleniyor',
};

const DEFAULT_MS_REGIONS = [
  'westeurope',
  'germanywestcentral',
  'swedencentral',
  'northeurope',
  'francecentral',
  'uksouth',
  'eastus',
  'eastus2',
  'westus2',
  'australiaeast',
  'southeastasia',
];

export function voiceAssistantUI(
  api: any,
  notice: (s: string) => void,
  busy: () => boolean,
  openSettingsCategory?: (category: string) => void,
) {
  const page = document.querySelector('.settings-page[data-category=voice-assistant]')!;
  const section = document.createElement('section');
  section.className = 'setting-section';
  section.id = 'va-settings';
  const regionOpts = DEFAULT_MS_REGIONS.map((r) => `<option value="${r}"></option>`).join('');
  section.innerHTML =
    '<h3>Sesli Asistan</h3>' +
    '<p class="hint">Konuşmanı bu bilgisayarda Whisper ile yazıya çevirir; medya, uygulama ve Charles komutlarını yerel olarak çalıştırır, yalnızca gerektiğinde seçtiğin yapay zekâya başvurur.</p>' +
    '<div class="va-grid">' +
      '<label class="va-row"><span>Konuşma dili</span><select id="va-language" aria-label="Konuşma dili">' +
        '<option value="">Seç…</option>' +
        '<option value="tr">Türkçe</option>' +
        '<option value="en">English</option>' +
      '</select></label>' +
      '<p class="hint va-subhint">Sesli asistanın dili arayüz dilini, yazılı sohbetin varsayılan modelini veya dikte tercihlerini değiştirmez. Otomatik dil geçişi kapalıdır.</p>' +
      '<div class="va-provider-wrap">' +
        '<label class="va-row" id="va-provider-row"><span>Yapay zekâ sağlayıcısı</span><select id="va-provider" aria-label="Yapay zekâ sağlayıcısı"></select></label>' +
        '<div id="va-no-providers" class="va-empty" hidden>' +
          '<p class="hint">Yapay zekâ gerektiren işler için bir hesap bağla.</p>' +
          '<button type="button" id="va-goto-models">AI Modellerine git</button>' +
        '</div>' +
        '<p id="va-provider-note" class="hint" role="status"></p>' +
      '</div>' +
      '<label class="va-row"><span>Seslendirme</span><select id="va-engine" aria-label="Seslendirme motoru">' +
        '<option value="piper">Dahili Piper TTS (Çevrimdışı)</option>' +
        '<option value="microsoft">Microsoft William Multilingual (Bulut)</option>' +
        '<option value="google">Google TTS (Bulut)</option>' +
      '</select></label>' +
      '<div class="va-voice-line">' +
        '<label class="va-row"><span>Ses</span><select id="va-voice" aria-label="Sesli asistan sesi"></select></label>' +
        '<button type="button" id="va-preview">Sesi dene</button>' +
      '</div>' +
      '<p id="va-preview-status" class="hint" role="status" hidden></p>' +
      '<p id="va-privacy-note" class="hint"></p>' +
      '<label class="va-check"><input type="checkbox" id="va-local-private"> Özel içerikleri (e-posta, mesaj, onay) yalnızca bilgisayarda oku</label>' +
      '<div id="va-legacy-banner" class="va-legacy" hidden>' +
        '<p class="hint">Eski Gemini Live API anahtarın bu bilgisayarda şifreli olarak duruyor. İstersen Google TTS (Fenrir) için yerel olarak taşıyıp doğrulayabilir ya da silebilirsin.</p>' +
        '<div class="button-row"><button type="button" id="va-migrate-key" class="primary">Anahtarı Google TTS’ye taşı</button><button type="button" id="va-discard-legacy">Eski anahtarı sil</button></div>' +
      '</div>' +
      '<details id="va-ms-key-settings" hidden><summary>Microsoft Azure Speech anahtarı</summary>' +
        '<p class="hint">Microsoft William Multilingual hem Türkçe hem İngilizce konuşur (Azure Speech ücretsiz F0 katmanı: ayda 500.000 karakter). Anahtar yoksa veya kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır.</p>' +
        '<div class="button-row"><button type="button" id="va-ms-key-guide">Anahtarı Charles ile al</button><button type="button" id="va-ms-key-page">Azure Portal’ı aç</button></div>' +
        '<label class="va-row"><span>Azure bölgesi</span><input id="va-ms-region" type="text" list="va-ms-regions" autocomplete="off" placeholder="westeurope" aria-label="Azure bölgesi"></label>' +
        `<datalist id="va-ms-regions">${regionOpts}</datalist>` +
        '<input id="va-ms-key" type="password" autocomplete="off" placeholder="Azure Speech API anahtarı" aria-label="Microsoft Azure Speech API anahtarı">' +
        '<div class="button-row"><button type="button" id="va-ms-key-save" class="primary">Anahtarı doğrula ve kaydet</button><button type="button" id="va-ms-key-clear">Anahtarı sil</button></div>' +
      '</details>' +
      '<details id="va-key-settings" hidden><summary>Google TTS API anahtarı</summary>' +
        '<p class="hint">Google TTS için Gemini API anahtarı gerekir (varsayılan ses: Fenrir). Yalnızca okunacak yanıt metni Google’a gönderilir; kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır.</p>' +
        '<input id="va-key" type="password" autocomplete="off" placeholder="Gemini API anahtarı" aria-label="Google TTS API anahtarı">' +
        '<div class="button-row"><button type="button" id="va-key-save" class="primary">Anahtarı doğrula ve kaydet</button><button type="button" id="va-key-page">AI Studio’yu aç</button><button type="button" id="va-key-clear">Anahtarı sil</button></div>' +
      '</details>' +
      '<label class="va-row"><span>Takip süresi</span><select id="va-follow" aria-label="Takip süresi">' +
        '<option value="0">Kapalı</option>' +
        '<option value="5">5 saniye</option>' +
        '<option value="8">8 saniye</option>' +
        '<option value="15">15 saniye</option>' +
      '</select></label>' +
      '<label class="va-check"><input type="checkbox" id="va-interrupt"> Sözünü kes (konuşma algılandığında oynatmayı durdur)</label>' +
    '</div>' +
    '<p id="va-setting-status" class="hint" role="status"></p>';
  page.prepend(section);

  const $ = (id: string) => document.getElementById(id)!;
  const statusLine = stateLine($('va-setting-status'));

  // Indicator badge in chat header
  const badge = document.createElement('button');
  badge.id = 'voice-assistant-indicator';
  badge.type = 'button';
  badge.hidden = true;
  badge.setAttribute('aria-label', 'Sesli asistanı kapat');
  document.querySelector('#account')!.before(badge);
  const badgeText = document.createElement('span');
  badgeText.className = 'va-call-text';
  const meter = document.createElement('span');
  meter.className = 'va-meter';
  meter.setAttribute('aria-hidden', 'true');
  meter.title = 'Ses seviyen';
  for (let i = 0; i < 7; i++) meter.append(document.createElement('i'));
  badge.append(badgeText, meter);

  // Confirm bar shown when an action requires explicit user approval
  const confirmBar = document.createElement('div');
  confirmBar.id = 'va-confirm-bar';
  confirmBar.className = 'va-confirm-bar';
  confirmBar.hidden = true;
  confirmBar.setAttribute('role', 'region');
  confirmBar.setAttribute('aria-label', 'Sesli işlem onayı');
  const confirmLabel = document.createElement('span');
  confirmLabel.className = 'va-confirm-text';
  const confirmYes = document.createElement('button');
  confirmYes.type = 'button';
  confirmYes.className = 'primary';
  confirmYes.textContent = 'Evet, onayla';
  const confirmNo = document.createElement('button');
  confirmNo.type = 'button';
  confirmNo.textContent = 'Hayır, iptal et';
  confirmBar.append(confirmLabel, confirmYes, confirmNo);

  const mic = $('voice-call') as HTMLButtonElement;
  const cancel = $('voice-cancel') as HTMLButtonElement;
  const statusEl = $('voice-status');
  statusEl.after(confirmBar);
  // v1.2.4: why it closed leaves the line by itself, as dictation's own message does (voice.ts show)
  function lastWords(text: string) {
    statusEl.textContent = text;
    const message = statusEl.firstChild;
    window.setTimeout(() => {
      if (!active && message && statusEl.firstChild === message) statusEl.textContent = '';
    }, 5000);
  }

  const langSel = $('va-language') as HTMLSelectElement;
  const providerSel = $('va-provider') as HTMLSelectElement;
  const providerRow = $('va-provider-row');
  const noProvidersBox = $('va-no-providers');
  const providerNote = $('va-provider-note');
  const engineSel = $('va-engine') as HTMLSelectElement;
  const voiceSel = $('va-voice') as HTMLSelectElement;
  const previewBtn = $('va-preview') as HTMLButtonElement;
  const previewStatus = $('va-preview-status');
  const privacyNote = $('va-privacy-note');
  const localPrivateChk = $('va-local-private') as HTMLInputElement;
  const legacyBanner = $('va-legacy-banner');
  const migrateBtn = $('va-migrate-key') as HTMLButtonElement;
  const discardLegacyBtn = $('va-discard-legacy') as HTMLButtonElement;
  const msKeyDetails = $('va-ms-key-settings') as HTMLDetailsElement;
  const msRegionInput = $('va-ms-region') as HTMLInputElement;
  const msKeyInput = $('va-ms-key') as HTMLInputElement;
  const msKeySaveBtn = $('va-ms-key-save') as HTMLButtonElement;
  const msKeyPageBtn = $('va-ms-key-page') as HTMLButtonElement;
  const msKeyClearBtn = $('va-ms-key-clear') as HTMLButtonElement;
  const keyDetails = $('va-key-settings') as HTMLDetailsElement;
  const keyInput = $('va-key') as HTMLInputElement;
  const keySaveBtn = $('va-key-save') as HTMLButtonElement;
  const keyPageBtn = $('va-key-page') as HTMLButtonElement;
  const keyClearBtn = $('va-key-clear') as HTMLButtonElement;
  const followSel = $('va-follow') as HTMLSelectElement;
  const interruptChk = $('va-interrupt') as HTMLInputElement;

  let currentStatus: any = null;
  let statusSeq = 0;
  let pendingSaves = 0;
  let saveChain: Promise<void> = Promise.resolve();
  let previewSeq = 0;
  let activePreviewToken = '';

  const DEFAULT_PIPER_VOICES: Record<'tr' | 'en', { id: string; name: string }[]> = {
    tr: [{ id: 'tr_TR-cem-high', name: 'Cem · Türkçe (Dahili)' }],
    en: [{ id: 'en_US-john-medium', name: 'John · English (Built-in)' }],
  };

  const setIndicator = (text: string) => {
    badge.hidden = !text;
    badgeText.textContent = text ? t(text) : '';
  };

  let level = 0;
  let meterFrame = 0;
  let analyser: AnalyserNode | null = null;
  let pulseFrame = 0;
  const waveBuf = new Float32Array(512);
  let lastPulse = 0;
  let speakingUntil = 0;
  let playbackStartedAt = 0;
  let ignoreMicUntil = 0;
  let externalPlayback = false;
  let active = false;
  let speaking = false;
  let turnRunning = false;
  let executing = false;
  let checkingCancel = false;
  let answered = false;
  let confirmTimeout: number | undefined;
  let sessionId = '';
  let turnSeq = 0;
  let generation = 0;
  let stream: MediaStream | null = null;
  let inputCtx: AudioContext | null = null;
  let outputCtx: AudioContext | null = null;
  let outputDest: MediaStreamAudioDestinationNode | null = null;
  let outputEl: HTMLAudioElement | null = null;
  let processor: ScriptProcessorNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let gain: GainNode | null = null;
  let nextAudioAt = 0;
  let awaitingAudioEnd = false;
  let playbackDoneCallback: (() => void) | null = null;
  const playingSources = new Set<AudioBufferSourceNode>();
  const detector = new UtteranceDetector();
  const followTimer = new FollowUpTimer();
  const chunkGate = new AudioChunkGate();

  const bars = [...meter.children] as HTMLElement[];
  const SHAPE = [0.45, 0.7, 0.9, 1, 0.9, 0.7, 0.45];
  function drawMeter() {
    meterFrame = 0;
    const l = Math.min(1, level);
    bars.forEach((b, i) => {
      const h = Math.max(0.12, Math.min(1, l * SHAPE[i] * (0.85 + Math.random() * 0.3)));
      b.style.transform = `scaleY(${h.toFixed(3)})`;
    });
    meter.classList.toggle('speaking', l > 0.12);
  }
  function setLevel(rms: number) {
    const target = Math.min(1, Math.sqrt(rms / 0.12));
    level = target > level ? level * 0.4 + target * 0.6 : level * 0.82 + target * 0.18;
    if (!meterFrame && badge.getClientRects().length) meterFrame = requestAnimationFrame(drawMeter);
  }
  function pulse(time: number) {
    pulseFrame = 0;
    if (!active) return;
    pulseFrame = requestAnimationFrame(pulse);
    if (time - lastPulse < 80) return;
    lastPulse = time;
    let out = 0;
    if (analyser) {
      analyser.getFloatTimeDomainData(waveBuf);
      let sum = 0;
      for (const v of waveBuf) sum += v * v;
      out = Math.min(1, Math.sqrt(Math.sqrt(sum / waveBuf.length) / 0.12));
    }
    const mine = Math.min(1, level);
    const value = active ? Math.max(mine, out, speaking ? 0.35 : 0) : 0;
    if ((out > 0.08 && out >= mine) || speaking) speakingUntil = time + 160;
    document.dispatchEvent(
      new CustomEvent('charles-voice-level', { detail: { level: value, charles: time < speakingUntil } }),
    );
  }

  function updatePrivacyCopy(engine: string) {
    if (engine === 'google') {
      privacyNote.textContent = t(
        'Google TTS seçiliyken yalnızca okunacak yanıt metni Google’a gönderilir. Kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır. Mikrofon kaydı gönderilmez.',
      );
    } else if (engine === 'microsoft') {
      privacyNote.textContent = t(
        'Microsoft William Multilingual seçiliyken yalnızca okunacak yanıt metni Azure Speech hesabına gönderilir. Anahtar yoksa veya kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır.',
      );
    } else {
      privacyNote.textContent = t(
        'Yanıtlar bu bilgisayarda Dahili Piper TTS ile tamamen çevrimdışı okunur; metin buluta gönderilmez.',
      );
    }
  }

  function clearPreviewStatus() {
    previewStatus.hidden = true;
    previewStatus.textContent = '';
  }

  function showPreviewStatus(msg: string) {
    previewStatus.textContent = msg;
    previewStatus.hidden = !msg;
  }

  function paintVoices(s: any) {
    const p = s?.p || {};
    const lang: 'tr' | 'en' = p.language === 'en' ? 'en' : 'tr';
    const engine = ['piper', 'microsoft', 'google'].includes(p.engine) ? p.engine : 'piper';
    const savedVoice = p.voices?.[`${lang}-${engine}`] || '';
    voiceSel.replaceChildren();

    if (engine === 'google') {
      const list: [string, string][] = Array.isArray(s?.voices) && s.voices.length ? s.voices : [['Fenrir', 'Heyecanlı']];
      for (const [id, desc] of list) {
        voiceSel.add(new Option(`${id} · ${t(desc)}`, id));
      }
      const chosen = list.some(([id]) => id === savedVoice) ? savedVoice : s?.defaultGoogleVoice || 'Fenrir';
      voiceSel.value = chosen;
    } else if (engine === 'microsoft') {
      const id = s?.microsoftVoice || 'en-AU-WilliamMultilingualNeural';
      const label = s?.microsoftVoiceLabel || 'Microsoft William Multilingual';
      voiceSel.add(new Option(`${label} (${lang === 'en' ? 'EN' : 'TR'})`, id));
      voiceSel.value = id;
    } else {
      const hasLoaded = Array.isArray(s?.piperVoices?.[lang]);
      const list: { id: string; name: string }[] = hasLoaded ? s.piperVoices[lang] : DEFAULT_PIPER_VOICES[lang];
      if (!list.length) {
        voiceSel.add(new Option(t('Dahili Piper ses modeli bulunamadı'), ''));
      } else {
        for (const v of list) voiceSel.add(new Option(t(v.name), v.id));
        voiceSel.value = list.some((v) => v.id === savedVoice) ? savedVoice : list[0].id;
      }
    }
    updatePrivacyCopy(engine);
  }

  function paintEngineState(s: any) {
    const p = s?.p || {};
    const engine = ['piper', 'microsoft', 'google'].includes(p.engine) ? p.engine : 'piper';
    const configured = Boolean(s?.configured);
    const msConfigured = Boolean(s?.microsoftConfigured);
    const piperReady = s?.piperAvailable !== false;

    legacyBanner.hidden = !(s?.legacy && !configured);
    keyDetails.hidden = engine !== 'google';
    keyClearBtn.hidden = !configured;
    keyInput.placeholder = configured
      ? t('Kayıtlı anahtarı değiştirmek için yenisini gir')
      : t('Gemini API anahtarı');
    if (engine === 'google' && !configured) {
      keyDetails.open = true;
    }

    msKeyDetails.hidden = engine !== 'microsoft';
    msKeyClearBtn.hidden = !msConfigured;
    if (!msRegionInput.value && s?.microsoftRegion) {
      msRegionInput.value = s.microsoftRegion;
    }
    msKeyInput.placeholder = msConfigured
      ? t('Kayıtlı anahtarı değiştirmek için yenisini gir')
      : t('Azure Speech API anahtarı');
    if (engine === 'microsoft' && !msConfigured) {
      msKeyDetails.open = true;
    }

    statusLine.connected =
      !s?.error &&
      s?.available !== false &&
      (engine === 'google' ? configured : engine === 'microsoft' ? msConfigured : piperReady);
    statusLine.textContent =
      (s?.error && t(s.error)) ||
      (s?.available === false
        ? t('Yerel Whisper ses modeli bulunamadı. Ses kurulumunu tamamla.')
        : engine === 'google'
          ? configured
            ? t('Google TTS anahtarı Windows şifrelemesiyle kayıtlı.')
            : t('Google TTS için API anahtarı ekle; aksi halde otomatik olarak Dahili Piper TTS çalışır.')
          : engine === 'microsoft'
            ? msConfigured
              ? t('Microsoft William Multilingual anahtarı Windows şifrelemesiyle kayıtlı.')
              : t('Microsoft William Multilingual için Azure Speech anahtarı ekle; aksi halde otomatik olarak Dahili Piper TTS çalışır.')
            : piperReady
              ? t('Sesli asistan yerel Whisper ve Dahili Piper TTS ile hazır.')
              : t('Dahili Piper ses modeli bulunamadı. Ses kurulumunu tamamla.'));
  }

  function paintSettings(s: any) {
    if (!s || !s.p) return;
    currentStatus = s;
    const p = s.p;
    const engine = ['piper', 'microsoft', 'google'].includes(p.engine) ? p.engine : 'piper';
    langSel.value = p.language || '';
    engineSel.value = engine;
    followSel.value = String(p.follow ?? 8);
    interruptChk.checked = p.interrupt !== false;
    localPrivateChk.checked = Boolean(p.localPrivate);

    // Connected AI providers (ONLY Claude, Codex, Antigravity)
    const connected: string[] = Array.isArray(s.list) ? s.list : [];
    providerSel.replaceChildren();
    if (!connected.length) {
      providerRow.hidden = true;
      noProvidersBox.hidden = false;
      providerNote.textContent = t(
        'Yerel komutlar ve model gerektirmeyen servis işlemleri bağlı hesap olmadan da çalışır.',
      );
    } else {
      providerRow.hidden = false;
      noProvidersBox.hidden = true;
      if (!p.provider || !connected.includes(p.provider)) {
        providerSel.add(new Option(t('Yapay zekâ hesabı seç…'), ''));
      }
      for (const id of connected) {
        providerSel.add(new Option(PROVIDER_LABELS[id] || id, id));
      }
      providerSel.value = connected.includes(p.provider) ? p.provider : '';
      if (s.providerDisconnected) {
        providerNote.textContent = t(
          'Önceki seçili hesap bağlı değil; yapay zekâ istekleri için bağlı bir hesap seç.',
        );
      } else if (s.needsProviderChoice) {
        providerNote.textContent = t('İlk yapay zekâ isteğinden önce bir hesap seç.');
      } else if (p.provider) {
        providerNote.textContent = t('Yapay zekâ gerektiren sesli istekler yalnızca seçili hesaba gider.');
      } else {
        providerNote.textContent = '';
      }
    }

    paintVoices(s);
    paintEngineState(s);
  }

  function applyOptimisticPatch(patch: Record<string, any>) {
    const base = currentStatus || {
      p: {
        language: langSel.value || '',
        provider: providerSel.value || '',
        engine: ['piper', 'microsoft', 'google'].includes(engineSel.value) ? engineSel.value : 'piper',
        voices: {},
        follow: Number(followSel.value) || 8,
        interrupt: interruptChk.checked,
        localPrivate: localPrivateChk.checked,
      },
      list: [],
      available: true,
      piperAvailable: true,
    };
    const nextP = {
      ...base.p,
      ...patch,
      voices: patch.voices ? { ...(base.p?.voices || {}), ...patch.voices } : { ...(base.p?.voices || {}) },
    };
    currentStatus = { ...base, p: nextP };
    if (patch.engine !== undefined || patch.language !== undefined || patch.voices !== undefined) {
      stopPreviewPlayback();
      clearPreviewStatus();
      paintVoices(currentStatus);
      paintEngineState(currentStatus);
    }
  }

  async function refreshStatus(force = false) {
    if (!force && pendingSaves > 0) return;
    const reqSeq = statusSeq;
    try {
      const next = await api.voiceAssistantStatus();
      if (reqSeq !== statusSeq || (!force && pendingSaves > 0)) return;
      paintSettings(next);
    } catch {}
  }

  function saveUpdate(patch: Record<string, any>) {
    const seq = ++statusSeq;
    pendingSaves++;
    applyOptimisticPatch(patch);
    const run = saveChain.then(async () => {
      try {
        const next = await api.voiceAssistantStatus(patch);
        if (seq === statusSeq) paintSettings(next);
      } catch (e) {
        if (seq === statusSeq) {
          statusLine.connected = false;
          statusLine.textContent = (e as Error).message;
          notice((e as Error).message);
          await refreshStatus(true);
        }
      } finally {
        pendingSaves--;
      }
    });
    saveChain = run.catch(() => {});
    return run;
  }

  async function runKeyMutation(fn: () => Promise<any>) {
    const seq = ++statusSeq;
    pendingSaves++;
    stopPreviewPlayback();
    clearPreviewStatus();
    // Serialize key activation with engine changes. A slow validation must not override a later selection.
    const run = saveChain.then(async () => {
      try {
        const next = await fn();
        if (seq === statusSeq) paintSettings(next);
      } finally {
        pendingSaves--;
      }
    });
    saveChain = run.catch(() => {});
    return run;
  }

  langSel.onchange = () => void saveUpdate({ language: langSel.value });
  providerSel.onchange = () => void saveUpdate({ provider: providerSel.value });
  engineSel.onchange = () => void saveUpdate({ engine: engineSel.value });
  voiceSel.onchange = () => {
    const lang = langSel.value === 'en' ? 'en' : 'tr';
    const eng = ['piper', 'microsoft', 'google'].includes(engineSel.value) ? engineSel.value : 'piper';
    void saveUpdate({ voices: { [`${lang}-${eng}`]: voiceSel.value } });
  };
  followSel.onchange = () => void saveUpdate({ follow: Number(followSel.value) });
  interruptChk.onchange = () => void saveUpdate({ interrupt: interruptChk.checked });
  localPrivateChk.onchange = () => void saveUpdate({ localPrivate: localPrivateChk.checked });

  $('va-goto-models').onclick = () => {
    if (openSettingsCategory) openSettingsCategory('account');
    else document.querySelector<HTMLButtonElement>('#settings-categories button[data-category="account"]')?.click();
  };

  // v1.2.3: the steps in Azure, next to the small Slime (like Google, Microsoft and EVREN)
  const keyGuide = pluginGuideUI(api, notice, () => {
    msRegionInput.value = ''; // shows the region that was saved with the key
    return refreshStatus();
  });
  $('va-ms-key-guide').onclick = () => void keyGuide('azure-speech');
  msKeyPageBtn.onclick = () => void api.voiceAssistantMicrosoftKeyPage();
  msKeySaveBtn.onclick = async () => {
    const raw = msKeyInput.value.trim();
    const region = msRegionInput.value.trim() || 'westeurope';
    if (!raw) {
      statusLine.textContent = t('Önce Microsoft Azure Speech anahtarını gir.');
      return;
    }
    msKeySaveBtn.disabled = true;
    statusLine.textContent = t('Microsoft William Multilingual anahtarı doğrulanıyor…');
    try {
      await runKeyMutation(() => api.voiceAssistantMicrosoftKey({ action: 'save', key: raw, region, activate: true }));
      msRegionInput.value = currentStatus?.microsoftRegion || region;
      msKeyInput.value = '';
      notice(t('Microsoft William Multilingual anahtarı doğrulandı ve kaydedildi.'));
    } catch (e) {
      statusLine.connected = false;
      statusLine.textContent = (e as Error).message;
    } finally {
      msKeySaveBtn.disabled = false;
    }
  };
  msKeyClearBtn.onclick = async () => {
    msKeyClearBtn.disabled = true;
    try {
      await runKeyMutation(() => api.voiceAssistantMicrosoftKey({ action: 'clear' }));
      msKeyInput.value = '';
    } catch (e) {
      statusLine.textContent = (e as Error).message;
    } finally {
      msKeyClearBtn.disabled = false;
    }
  };

  keyPageBtn.onclick = () => void api.voiceAssistantKeyPage();
  keySaveBtn.onclick = async () => {
    const raw = keyInput.value.trim();
    if (!raw) {
      statusLine.textContent = t('Önce Google TTS API anahtarını gir.');
      return;
    }
    keySaveBtn.disabled = true;
    statusLine.textContent = t('Google TTS anahtarı doğrulanıyor…');
    try {
      await runKeyMutation(() => api.voiceAssistantKey({ action: 'save', key: raw, activate: true }));
      keyInput.value = '';
      notice(t('Google TTS anahtarı doğrulandı ve kaydedildi.'));
    } catch (e) {
      statusLine.connected = false;
      statusLine.textContent = (e as Error).message;
    } finally {
      keySaveBtn.disabled = false;
    }
  };
  keyClearBtn.onclick = async () => {
    keyClearBtn.disabled = true;
    try {
      await runKeyMutation(() => api.voiceAssistantKey({ action: 'clear' }));
      keyInput.value = '';
    } catch (e) {
      statusLine.textContent = (e as Error).message;
    } finally {
      keyClearBtn.disabled = false;
    }
  };
  migrateBtn.onclick = async () => {
    migrateBtn.disabled = true;
    statusLine.textContent = t('Eski anahtar Google TTS için doğrulanıyor…');
    try {
      await runKeyMutation(() => api.voiceAssistantKey({ action: 'migrate', activate: true }));
      notice(t('Anahtar Google TTS (Fenrir) için taşındı.'));
    } catch (e) {
      statusLine.connected = false;
      statusLine.textContent = (e as Error).message;
    } finally {
      migrateBtn.disabled = false;
    }
  };
  discardLegacyBtn.onclick = async () => {
    discardLegacyBtn.disabled = true;
    try {
      await runKeyMutation(() => api.voiceAssistantKey({ action: 'discard' }));
      notice(t('Eski Gemini Live anahtarı silindi.'));
    } catch (e) {
      statusLine.textContent = (e as Error).message;
    } finally {
      discardLegacyBtn.disabled = false;
    }
  };

  function currentOutputRms(): number {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(waveBuf);
    let sum = 0;
    for (let i = 0; i < waveBuf.length; i++) sum += waveBuf[i] * waveBuf[i];
    return Math.sqrt(sum / waveBuf.length);
  }

  async function ensureOutputAudio() {
    if (!outputCtx || outputCtx.state === 'closed') {
      outputCtx = new AudioContext({ sampleRate: 24000 });
      analyser = outputCtx.createAnalyser();
      analyser.fftSize = 512;
      // Route Web Audio through a MediaStream -> <audio> element when possible so Chromium's
      // hardware/WebRTC echo cancellation receives Charles's TTS output as its reference signal.
      let routedViaAudio = false;
      try {
        if (typeof outputCtx.createMediaStreamDestination === 'function' && typeof Audio === 'function') {
          outputDest = outputCtx.createMediaStreamDestination();
          analyser.connect(outputDest);
          outputEl = new Audio();
          outputEl.autoplay = true;
          outputEl.srcObject = outputDest.stream;
          await outputEl.play();
          routedViaAudio = true;
        }
      } catch {
        try {
          outputEl?.pause?.();
          if (outputEl) outputEl.srcObject = null;
        } catch {}
        outputEl = null;
        try {
          analyser.disconnect();
        } catch {}
        outputDest = null;
      }
      if (!routedViaAudio) {
        analyser.connect(outputCtx.destination);
      }
      nextAudioAt = outputCtx.currentTime;
    }
    if (outputEl && outputEl.paused) void outputEl.play().catch(() => {});
    return outputCtx.resume().catch(() => {});
  }

  function finishPlaybackIfDrained() {
    if (awaitingAudioEnd || playingSources.size > 0) return;
    speaking = false;
    externalPlayback = false;
    ignoreMicUntil = Math.max(ignoreMicUntil, performance.now() + VOICE_VAD.postSpeechCooldownMs);
    detector.reset(true);
    const cb = playbackDoneCallback;
    playbackDoneCallback = null;
    if (cb) cb();
  }

  /** Flushes buffered PCM nodes during a mid-stream engine fallback (e.g., cloud -> Piper) without aborting the active turn. */
  function resetAudioStream() {
    for (const src of playingSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    }
    playingSources.clear();
    if (outputCtx) nextAudioAt = outputCtx.currentTime;
    playbackStartedAt = 0;
    awaitingAudioEnd = true;
    externalPlayback = false;
  }

  function silencePlayback(cooldownMs = VOICE_VAD.postSpeechCooldownMs) {
    const wasSpeaking = speaking || playingSources.size > 0;
    chunkGate.clear();
    awaitingAudioEnd = false;
    speaking = false;
    externalPlayback = false;
    if (wasSpeaking && cooldownMs > 0) {
      ignoreMicUntil = Math.max(ignoreMicUntil, performance.now() + cooldownMs);
      detector.reset(true);
    }
    const done = playbackDoneCallback;
    playbackDoneCallback = null;
    done?.();
    for (const src of playingSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    }
    playingSources.clear();
    if (outputCtx) nextAudioAt = outputCtx.currentTime;
  }

  function waitAudioDrain() {
    return new Promise<void>((resolve) => {
      if (!awaitingAudioEnd && playingSources.size === 0) return resolve();
      playbackDoneCallback = resolve;
    });
  }

  function schedulePcmChunk(pcmInput: any, sampleRate = 24000) {
    if (!outputCtx) return;
    let bytes: Uint8Array;
    if (pcmInput instanceof Uint8Array) bytes = pcmInput;
    else if (pcmInput instanceof ArrayBuffer) bytes = new Uint8Array(pcmInput);
    else if (ArrayBuffer.isView(pcmInput)) bytes = new Uint8Array(pcmInput.buffer, pcmInput.byteOffset, pcmInput.byteLength);
    else return;
    if (!bytes.length || bytes.length < 2) return;
    const evenLen = bytes.length - (bytes.length % 2);
    const rate = Math.max(8000, Math.min(48000, Number(sampleRate) || 24000));
    const samplesCount = evenLen / 2;
    const buffer = outputCtx.createBuffer(1, samplesCount, rate);
    const view = new DataView(bytes.buffer, bytes.byteOffset, evenLen);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samplesCount; i++) {
      channel[i] = view.getInt16(i * 2, true) / 32768;
    }
    const node = outputCtx.createBufferSource();
    node.buffer = buffer;
    node.connect(analyser || outputCtx.destination);
    playingSources.add(node);
    node.onended = () => {
      playingSources.delete(node);
      try {
        node.disconnect();
      } catch {}
      finishPlaybackIfDrained();
    };
    nextAudioAt = Math.max(nextAudioAt, outputCtx.currentTime + 0.02);
    if (speaking && !playbackStartedAt) playbackStartedAt = performance.now();
    node.start(nextAudioAt);
    nextAudioAt += buffer.duration;
  }

  function stopPreviewPlayback() {
    if (!activePreviewToken) return;
    activePreviewToken = '';
    silencePlayback(0);
    previewBtn.disabled = false;
    void api.voiceAssistantInterrupt?.().catch(() => {});
  }

  function resolvePreviewVoice(engine: string, lang: 'tr' | 'en'): string {
    const selected = voiceSel.value || '';
    const saved = currentStatus?.p?.voices?.[`${lang}-${engine}`] || '';
    if (engine === 'google') {
      const names: string[] = Array.isArray(currentStatus?.names)
        ? currentStatus.names
        : Array.isArray(currentStatus?.voices)
          ? currentStatus.voices.map((row: any) => row[0])
          : [];
      if (names.length) {
        if (names.includes(selected)) return selected;
        if (names.includes(saved)) return saved;
        return currentStatus?.defaultGoogleVoice || names[0] || 'Fenrir';
      }
      if (selected && !/^(?:tr_TR|en_US|en-AU)-/i.test(selected)) return selected;
      return saved || currentStatus?.defaultGoogleVoice || 'Fenrir';
    }
    if (engine === 'microsoft') {
      return currentStatus?.microsoftVoice || 'en-AU-WilliamMultilingualNeural';
    }
    const list: { id: string }[] = Array.isArray(currentStatus?.piperVoices?.[lang])
      ? currentStatus.piperVoices[lang]
      : DEFAULT_PIPER_VOICES[lang];
    if (list.some((v) => v.id === selected)) return selected;
    if (list.some((v) => v.id === saved)) return saved;
    return list[0]?.id || '';
  }

  previewBtn.onclick = async () => {
    if (active) return;
    const engine = ['piper', 'microsoft', 'google'].includes(engineSel.value) ? engineSel.value : 'piper';
    const lang: 'tr' | 'en' = langSel.value === 'en' ? 'en' : 'tr';
    const voice = resolvePreviewVoice(engine, lang);
    const previewToken = `preview:${Date.now()}_${++previewSeq}`;
    activePreviewToken = previewToken;
    clearPreviewStatus();
    previewBtn.disabled = true;
    silencePlayback(0);
    try {
      await ensureOutputAudio();
      if (active || activePreviewToken !== previewToken) return;
      chunkGate.begin(previewToken);
      awaitingAudioEnd = true;
      const res = await api.voiceAssistantPreview({ engine, voice, language: lang, token: previewToken });
      if (activePreviewToken !== previewToken || !chunkGate.accept(previewToken)) return;
      if (res?.warning) {
        statusLine.connected = false;
        statusLine.textContent = res.warning;
        showPreviewStatus(res.warning);
        notice(res.warning);
      }
      if (res?.engine !== 'windows') {
        awaitingAudioEnd = false;
        await waitAudioDrain();
      }
    } catch (e) {
      if (activePreviewToken !== previewToken) return;
      const msg = t((e as Error).message);
      statusLine.connected = false;
      statusLine.textContent = msg;
      showPreviewStatus(msg);
      if (engine === 'google') keyDetails.open = true;
      else if (engine === 'microsoft') msKeyDetails.open = true;
      notice(msg);
    } finally {
      const isCurrent = activePreviewToken === previewToken;
      if (isCurrent) activePreviewToken = '';
      if (chunkGate.accept(previewToken)) {
        chunkGate.clear();
        awaitingAudioEnd = false;
        playbackDoneCallback = null;
      }
      if (isCurrent) previewBtn.disabled = false;
    }
  };

  async function speakLocal(text: string, language: 'tr' | 'en' = 'tr') {
    const localToken = 'local:' + Date.now();
    const wasActive = active;
    silencePlayback(0);
    await ensureOutputAudio();
    chunkGate.begin(localToken);
    awaitingAudioEnd = true;
    if (wasActive) {
      speaking = true;
      externalPlayback = false;
      playbackStartedAt = 0;
    }
    try {
      const res = await api.voiceAssistantSpeakLocal({ token: localToken, text, language });
      if (!chunkGate.accept(localToken)) return;
      if (res?.warning) notice(res.warning);
      if (res?.engine !== 'windows') {
        awaitingAudioEnd = false;
        await waitAudioDrain();
      }
    } finally {
      if (chunkGate.accept(localToken)) {
        chunkGate.clear();
        awaitingAudioEnd = false;
        speaking = false;
        externalPlayback = false;
        playbackDoneCallback = null;
      }
    }
  }

  function hideConfirm() {
    clearTimeout(confirmTimeout);
    confirmBar.hidden = true;
    confirmLabel.textContent = '';
  }

  function showConfirm(label: string, expires: number) {
    clearTimeout(confirmTimeout);
    confirmTimeout = window.setTimeout(() => void stop(), Math.max(0, expires - Date.now()));
    confirmLabel.textContent = label;
    confirmBar.hidden = false;
  }

  function armListeningTimeout(gen: number, afterInterrupt = false) {
    if (!active || generation !== gen || !confirmBar.hidden) return;
    if (answered && !afterInterrupt) return armFollowUpIfActive(gen);
    followTimer.arm(15, {
      micBlocked: false,
      onExpire: () => {
        if (active && gen === generation && !turnRunning && !speaking) void stop();
      },
    });
  }

  function armFollowUpIfActive(gen: number) {
    if (!active || gen !== generation) return;
    const follow = Number(currentStatus?.p?.follow ?? 8);
    const micOff = document.body.dataset.micOff === 'true';
    const armed = followTimer.arm(follow, {
      micBlocked: micOff,
      onExpire: () => {
        if (active && gen === generation && !turnRunning && !speaking) {
          void stop();
        }
      },
    });
    if (armed) {
      setIndicator(PHASE_LABELS.followup);
      statusEl.textContent = t('Takip süresi açık ({s} sn) · konuşmaya devam edebilirsin').replace(
        '{s}',
        String(follow),
      );
    } else {
      void stop();
    }
  }

  async function speakTurnOutput(res: any, gen: number) {
    if (!active || gen !== generation || !res?.token) return;
    speaking = true;
    playbackStartedAt = 0;
    externalPlayback = false;
    chunkGate.begin(res.token);
    awaitingAudioEnd = true;
    setIndicator(PHASE_LABELS.speaking);
    statusEl.textContent = t('Charles yanıtlıyor…');

    try {
      await ensureOutputAudio();
      if (!active || gen !== generation || !chunkGate.accept(res.token)) return;
      const sp = await api.voiceAssistantSpeak({ id: sessionId, token: res.token, forceLocal: Boolean(res.private) });
      if (!active || gen !== generation || !chunkGate.accept(res.token)) return;
      if (sp?.warning) notice(sp.warning);
      if (sp?.engine === 'windows') {
        externalPlayback = true;
        awaitingAudioEnd = false;
      } else {
        externalPlayback = false;
        awaitingAudioEnd = false;
        await waitAudioDrain();
      }
    } catch (e) {
      if (active && gen === generation && chunkGate.accept(res.token)) {
        notice((e as Error).message);
      }
    } finally {
      if (gen === generation && chunkGate.accept(res.token)) {
        ignoreMicUntil = Math.max(ignoreMicUntil, performance.now() + VOICE_VAD.postSpeechCooldownMs);
        detector.reset(true);
        chunkGate.clear();
        speaking = false;
        externalPlayback = false;
        awaitingAudioEnd = false;
        playbackDoneCallback = null;
        void api.voiceAssistantSpeechDone?.(sessionId).catch(() => {});
        if (active && !turnRunning) {
          if (res.pending) {
            setIndicator(PHASE_LABELS.confirming);
            statusEl.textContent = t('Onay bekleniyor · “Evet” veya “Hayır” de');
          } else {
            armFollowUpIfActive(gen);
          }
        }
      }
    }
  }

  async function dispatchTurn(payload: { bytes?: Uint8Array; text?: string }, gen: number) {
    if (!active || gen !== generation || !sessionId || turnRunning) return;
    followTimer.cancel();
    if (speaking) {
      silencePlayback();
      void api.voiceAssistantInterrupt().catch(() => {});
    }
    detector.reset();
    turnRunning = true;
    executing = false;
    const n = ++turnSeq;
    try {
      const res = await api.voiceAssistantTurn({ id: sessionId, n, ...payload });
      if (!active || gen !== generation) return;
      turnRunning = false;
      executing = false;
      detector.reset();

      if (res?.listen) {
        setIndicator(PHASE_LABELS.listening);
        statusEl.textContent = t('Dinliyorum…');
        armListeningTimeout(gen);
        return;
      }
      if (res?.end) {
        await stop();
        return;
      }
      if (res?.pending) {
        showConfirm(res.output || t('Bu işlemi onaylıyor musun?'), res.expires ?? Date.now() + 30000);
      } else {
        hideConfirm();
      }
      if (res?.input || res?.output) {
        document.dispatchEvent(
          new CustomEvent('charles-voice-transcript', {
            detail: {
              input: res.input || '',
              output: res.output || '',
              token: res.token || '',
              language: currentStatus?.p?.language || 'tr',
              sensitive: Boolean(res.sensitive),
              private: Boolean(res.private),
              pending: Boolean(res.pending),
              needsProviderChoice: Boolean(res.needsProviderChoice),
              noProviders: Boolean(res.noProviders),
            },
          }),
        );
      }
      if (res?.output) {
        answered = true;
        await speakTurnOutput(res, gen);
      } else {
        armFollowUpIfActive(gen);
      }
    } catch (e) {
      if (gen !== generation) return;
      executing = false;
      turnRunning = false;
      if (active && gen === generation) {
        const msg = (e as Error).message;
        statusEl.textContent = msg;
        notice(msg);
        armFollowUpIfActive(gen);
      }
    }
  }

  confirmYes.onclick = () => {
    hideConfirm();
    if (active) void dispatchTurn({ text: currentStatus?.p?.language === 'en' ? 'yes' : 'evet' }, generation);
  };
  confirmNo.onclick = () => {
    hideConfirm();
    if (active) void dispatchTurn({ text: currentStatus?.p?.language === 'en' ? 'no' : 'hayır' }, generation);
  };

  async function stop(reason = '') {
    generation++;
    const closingId = sessionId;
    executing = checkingCancel = false;
    active = false;
    turnRunning = false;
    sessionId = '';
    followTimer.cancel();
    hideConfirm();
    detector.reset(false);
    silencePlayback();
    cancelAnimationFrame(pulseFrame);
    cancelAnimationFrame(meterFrame);
    pulseFrame = meterFrame = speakingUntil = lastPulse = 0;
    document.body.dataset.voiceAssistant = '';
    setIndicator('');
    stream?.getTracks().forEach((tr) => tr.stop());
    stream = null;
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
      processor = null;
    }
    level = 0;
    for (const b of bars) b.style.transform = '';
    meter.classList.remove('speaking');
    source?.disconnect();
    gain?.disconnect();
    source = null;
    gain = null;
    try {
      outputEl?.pause?.();
      if (outputEl) outputEl.srcObject = null;
    } catch {}
    outputEl = null;
    outputDest = null;
    playbackStartedAt = ignoreMicUntil = 0;
    externalPlayback = false;
    void inputCtx?.close();
    void outputCtx?.close();
    inputCtx = outputCtx = null;
    analyser = null;
    document.dispatchEvent(new CustomEvent('charles-voice-level', { detail: { level: 0, charles: false } }));
    mic.disabled = false;
    mic.setAttribute('aria-pressed', 'false');
    mic.setAttribute('aria-label', t('Sesli asistan'));
    cancel.hidden = true;
    statusEl.textContent = '';
    if (closingId) {
      await api.voiceAssistantStop(reason, closingId).catch(() => {});
    }
  }

  async function attachMicPipeline(gen: number, handoff?: WakeHandoff) {
    let localStream: MediaStream | null = null;
    let localCtx: AudioContext | null = null;
    let localSource: MediaStreamAudioSourceNode | null = null;

    if (handoff) {
      localStream = handoff.stream;
      localCtx = handoff.ctx;
      localSource = handoff.source;
      handoff.detach();
      detector.seedWakeFrames(handoff.initialFrames);
    } else {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      if (gen !== generation) {
        localStream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      stream = localStream;
      inputCtx = localCtx = new AudioContext({ sampleRate: VOICE_VAD.sampleRate });
      await localCtx.resume();
      if (gen !== generation) {
        localStream.getTracks().forEach((tr) => tr.stop());
        void localCtx.close();
        return;
      }
      if (localCtx.sampleRate !== VOICE_VAD.sampleRate) {
        localStream.getTracks().forEach((tr) => tr.stop());
        void localCtx.close();
        throw Error(t('16 kHz mikrofon kaydı başlatılamadı.'));
      }
      localSource = localCtx.createMediaStreamSource(localStream);
      detector.reset(false);
    }

    stream = localStream;
    inputCtx = localCtx;
    source = localSource;
    processor = localCtx.createScriptProcessor(VOICE_VAD.frameSize, 1, 1);
    gain = localCtx.createGain();
    gain.gain.value = 0;

    processor.onaudioprocess = (ev) => {
      if (!active || gen !== generation) return;
      const samples = ev.inputBuffer.getChannelData(0);

      if (speaking) {
        const allowInterrupt = currentStatus?.p?.interrupt !== false;
        if (!allowInterrupt || externalPlayback || !playbackStartedAt || performance.now() - playbackStartedAt < VOICE_VAD.bargeInOnsetMs) {
          setLevel(0);
          return;
        }
        const probe = detector.pushPlaybackFrame(samples, { outputRms: currentOutputRms(), externalPlayback });
        setLevel(probe.rms);
        if (probe.interrupt) {
          silencePlayback(VOICE_VAD.postBargeInCooldownMs);
          followTimer.cancel();
          void api.voiceAssistantInterrupt().catch(() => {});
          void api.voiceAssistantSpeechDone?.(sessionId).catch(() => {});
          setIndicator(PHASE_LABELS.listening);
          statusEl.textContent = t('Sözün kesildi · Dinliyorum…');
          armListeningTimeout(gen, true);
        }
        return;
      }

      if (performance.now() < ignoreMicUntil) {
        if (detector.speaking || detector.preRing.length) detector.reset(true);
        setLevel(0);
        return;
      }

      if (turnRunning) {
        if (executing && !checkingCancel) {
          const probe = detector.pushListenFrame(samples);
          setLevel(probe.rms);
          if (probe.frames) {
            const bytes = wavBytes(probe.frames, probe.frames.reduce((n, f) => n + f.length, 0));
            checkingCancel = true;
            void api.voiceAssistantTurn({ id: sessionId, n: ++turnSeq, bytes, cancelOnly: true })
              .catch(() => {}).finally(() => { if (gen === generation) checkingCancel = false; });
          }
          return;
        }
        let sum = 0;
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
        setLevel(Math.sqrt(sum / samples.length));
        return;
      }

      const recording = detector.speaking;
      const res = detector.pushListenFrame(samples);
      if (recording && !detector.speaking && !res.frames) armListeningTimeout(gen);
      setLevel(res.rms);
      if (res.started) {
        followTimer.cancel();
        setIndicator(PHASE_LABELS.listening);
        statusEl.textContent = t('Dinliyorum…');
      }
      if (res.frames && res.frames.length) {
        const total = res.frames.reduce((acc, f) => acc + f.length, 0);
        const wav = wavBytes(res.frames, total);
        void dispatchTurn({ bytes: wav }, gen);
      }
    };

    source.connect(processor);
    processor.connect(gain);
    gain.connect(inputCtx.destination);
  }

  async function start(handoff?: WakeHandoff) {
    if (document.body.dataset.micOff === 'true') {
      handoff?.stream.getTracks().forEach((tr) => tr.stop());
      void handoff?.ctx.close();
      notice(t('Mikrofon kapalı. Üstteki mikrofon simgesinden açabilirsin.'));
      return;
    }
    if (busy()) {
      handoff?.stream.getTracks().forEach((tr) => tr.stop());
      void handoff?.ctx.close();
      notice(t('Önce etkin yanıtın tamamlanmasını bekle.'));
      return;
    }

    if (active) {
      handoff?.stream.getTracks().forEach((tr) => tr.stop());
      void handoff?.ctx.close();
      return;
    }
    const gen = ++generation;
    active = true;
    answered = false;
    silencePlayback();
    if (handoff) {
      stream = handoff.stream;
      inputCtx = handoff.ctx;
    }
    document.dispatchEvent(new Event('charles-assistant-opening'));
    turnSeq = 0;
    document.body.dataset.voiceAssistant = 'active';
    if (!pulseFrame) pulseFrame = requestAnimationFrame(pulse);
    setIndicator(PHASE_LABELS.listening);
    mic.setAttribute('aria-pressed', 'true');
    mic.setAttribute('aria-label', t('Sesli asistanı kapat'));
    cancel.hidden = false;
    statusEl.textContent = t('Dinliyorum · bitirmek için mikrofona bas');

    try {
      await ensureOutputAudio();
      if (gen !== generation) return;
      const started = await api.voiceAssistantStart();
      if (gen !== generation) {
        await api.voiceAssistantStop('', started.id).catch(() => {});
        handoff?.stream.getTracks().forEach((tr) => tr.stop());
        void handoff?.ctx.close();
        return;
      }
      sessionId = started.id;
      if (started.p) currentStatus = { ...currentStatus, p: started.p };
      await attachMicPipeline(gen, handoff);
      if (!handoff) armListeningTimeout(gen);
    } catch (e) {
      handoff?.stream.getTracks().forEach((tr) => tr.stop());
      void handoff?.ctx.close();
      if (gen === generation) {
        const msg = (e as Error).message;
        await stop();
        if (/konuşma dilini/i.test(msg)) openSettingsCategory?.('voice-assistant');
        lastWords(msg);
        notice(msg);
      }
    }
  }

  badge.onclick = () => void stop();
  mic.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (active) void stop();
      else void start();
    },
    true,
  );
  cancel.addEventListener(
    'click',
    (e) => {
      if (!active) return;
      e.stopImmediatePropagation();
      void stop();
    },
    true,
  );

  api.onVoiceAssistant?.((event: any) => {
    if (!event) return;
    if (event.type === 'audio-reset' && chunkGate.accept(event.token)) {
      resetAudioStream();
      return;
    }
    if (event.type === 'audio') {
      if (!chunkGate.accept(event.token)) return;
      schedulePcmChunk(event.pcm, event.sampleRate);
      return;
    }
    if (event.type === 'audio-end') {
      if (!chunkGate.accept(event.token)) return;
      awaitingAudioEnd = false;
      finishPlaybackIfDrained();
      return;
    }
    if (event.type === 'phase' && active && event.id === sessionId) {
      executing = event.phase === 'executing';
      setIndicator(PHASE_LABELS[event.phase] || PHASE_LABELS.listening);
      return;
    }
    if (event.type === 'closed' && active && (!event.id || event.id === sessionId)) {
      const reason = event.reason;
      void stop().then(() => {
        if (reason && reason !== 'replaced' && reason !== 'cancelled') {
          lastWords(reason);
          notice(reason);
        }
      });
    }
  });

  document.addEventListener('mic-privacy-off', () => {
    if (active) void stop('Mikrofon kapatıldı.');
  });
  document.addEventListener('charles-account', () => void refreshStatus());
  document.addEventListener('charles-providers-changed', () => void refreshStatus());
  window.addEventListener('focus', () => void refreshStatus());
  refreshOnShow(section, () => void refreshStatus());

  document.addEventListener(
    'keydown',
    (e) => {
      if (active && e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        void stop();
      }
    },
    true,
  );
  api.onExpanded?.((v: boolean) => {
    if (!v && active) void stop();
  });
  api.onPowerPaused?.((v: boolean) => {
    if (v && active) void stop();
  });
  window.addEventListener('beforeunload', () => {
    stream?.getTracks().forEach((tr) => tr.stop());
    void api.voiceAssistantStop?.();
  });

  void refreshStatus();

  return {
    stop,
    active: () => active,
    handoffFromWake: (handoff: WakeHandoff) => start(handoff),
    speakLocal,
    refreshStatus,
  };
}
