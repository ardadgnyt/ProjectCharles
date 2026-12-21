'use strict';
// Unified Turkish + English local command parser and executor for both voice and text.
const { normalize, parseCommand } = require('../system/desktop.cjs');
const { parseCharlesAction } = require('../ai/charles-actions.cjs');
const plugins = require('../plugins/plugin-commands.cjs');
const { parseWebCommand } = require('../system/web-commands.cjs');
const { parseWhatsApp } = require('../system/whatsapp.cjs');
const wakeProfile = require('./wake-profile.cjs');

const NUMBERS = new Map();
for (const list of [
  'sifir bir iki uc dort bes alti yedi sekiz dokuz',
  'zero one two three four five six seven eight nine',
])
  list.split(' ').forEach((word, i) => NUMBERS.set(word, i));
for (const list of [
  'on yirmi otuz kirk elli altmis yetmis seksen doksan yuz',
  'ten twenty thirty forty fifty sixty seventy eighty ninety hundred',
])
  list.split(' ').forEach((word, i) => NUMBERS.set(word, 10 * (1 + i)));
'eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
  .split(' ')
  .forEach((word, i) => NUMBERS.set(word, 11 + i));
// Turkish consonant softening (dört -> dörde -> dord).
NUMBERS.set('dord', 4);

function percent(raw) {
  const cleaned = String(raw || '')
    .replace(/[%’']/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  const words = cleaned.split(' ').filter((w) => w && !/^(?:yuzde|percent|ye|ya|e|a)$/.test(w));
  if (!words.length || words.length > 2) return undefined;
  const parseWord = (w) => {
    const numMatch = /^(\d{1,3})(?:y?[ae]|t[ae]|d[ae])?$/.exec(w);
    if (numMatch) return Number(numMatch[1]);
    if (NUMBERS.has(w)) return NUMBERS.get(w);
    const stripped = w.replace(/(?:y?[ae]|n?[ae])$/, '');
    if (NUMBERS.has(stripped)) return NUMBERS.get(stripped);
    return undefined;
  };
  const values = words.map(parseWord);
  if (values.some((v) => v === undefined)) return undefined;
  if (values.length === 2) {
    if (values[0] === 1 && values[1] === 100) return 100;
    if (values[0] >= 10 && values[0] % 10 === 0 && values[0] < 100 && values[1] > 0 && values[1] < 10)
      return values[0] + values[1];
    return undefined;
  }
  return values[0] >= 0 && values[0] <= 100 ? values[0] : undefined;
}

/** Strips ONLY a leading "Hey Charles" wake phrase while preserving original casing of the rest. */
function stripWake(raw, profile) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (!wakeProfile.match(trimmed, profile)) return trimmed;
  // Handle merged "HeyCharles", separated "Hey, Charles!", or custom 2-word wake phrase.
  const merged = /^\s*(?:hey+y?|hay|hei|okay|ok)(?:charles|charls|carles|charlz|carls|charlie|carlz|sarls|sarlz|sharles|sharls|çarls|şarls)[\s,.!?;:—–-]*/iu;
  if (merged.test(trimmed)) return trimmed.replace(merged, '').trim();
  const separated = /^\s*(?:hey+y?|hay|hei|okay|ok)[\s,.!?-]+[\p{L}]+[\s,.!?;:—–-]*/iu;
  return trimmed.replace(separated, '').trim();
}

function hasNegation(s, raw = '') {
  // Turkish imperative / explicit negations (avoid false-blocking "not defteri", "çalma listesi", "sakin müzik").
  if (
    /\b(?:acma|acmayin|kapatma|kapatmayin|calma(?! liste)|calmayin|durdurma|durdurmayin|duraklatma|duraklatmayin|gonderme|gondermeyin|yollama|yollamayin|atmayin|gecme|gecmeyin|atlama|atlamayin|kisma|kismayin|azaltma|artirma|yukseltme|baslatma|yapma|yapmayin|etme|etmeyin|silme|silmeyin|asla|istemiyorum|olmasin)\b/.test(
      s,
    )
  )
    return true;
  // Distinguish Turkish "sakın" (never/don't) from "sakin" (calm).
  if (/(?:^|\s)sakın\b/iu.test(raw)) return true;
  // English negative commands ("don't pause", "do not open", "never play", "not pause").
  if (
    /\b(?:don ?t|do not|doesn ?t|does not|didn ?t|did not|never|shouldn ?t|should not|mustn ?t|must not|can ?t|cannot|won ?t|will not)\b/.test(
      s,
    )
  )
    return true;
  if (
    /\bnot\s+(?:open|launch|start|close|pause|stop|play|resume|skip|next|previous|turn|set|mute|unmute|lower|raise|increase|decrease|send|text|message|run|delete|remove|add|create)\b/.test(
      s,
    )
  )
    return true;
  return false;
}

function isInformationalQuestion(s) {
  return /^(?:why|what|how|when|where|who|which|explain|define|neden|niye|nicin|ne |nasil|kim|nerede|acikla)\b/.test(s);
}

function extractQuotedParts(raw) {
  const parts = [];
  for (const m of String(raw || '').matchAll(/"([^"]{2,})"|“([^”]{2,})”|«([^»]{2,})»|\x60([^\x60]{2,})\x60|‘([^’]{2,})’|(?:^|[\s(,])'([^']{2,})'(?=$|[\s).,!?])/g)) {
    const inner = m.slice(1).find(Boolean);
    if (inner) parts.push(inner.trim());
  }
  return parts;
}

function hasQuotedCommand(raw) {
  // Paired quotes (double, curly, backticks, guillemets, or standalone single-quoted phrase).
  // Turkish suffixes like Spotify'ı, WhatsApp'tan, Ahmet'e have a single apostrophe inside a word, not paired quotes.
  return extractQuotedParts(raw).length > 0;
}

const APP_ALIASES = {
  spotify: 'spotify',
  spotifyi: 'spotify',
  spotifyyi: 'spotify',
  spotifya: 'spotify',
  spotifyya: 'spotify',
  spotifye: 'spotify',
  spotifay: 'spotify',
  spotifayi: 'spotify',
  spotifaya: 'spotify',
  sputfaj: 'spotify',
  notepad: 'not defteri',
  'not defteri': 'not defteri',
  'not defterini': 'not defteri',
  'not defterine': 'not defteri',
  chrome: 'google chrome',
  'google chrome': 'google chrome',
  chromeu: 'google chrome',
  chromea: 'google chrome',
  chromu: 'google chrome',
  krom: 'google chrome',
  kromu: 'google chrome',
  kroma: 'google chrome',
  discord: 'discord',
  discordu: 'discord',
  discorda: 'discord',
  diskord: 'discord',
  diskordu: 'discord',
  diskorda: 'discord',
  whatsapp: 'whatsapp',
  whatsappi: 'whatsapp',
  whatsappa: 'whatsapp',
  vatsap: 'whatsapp',
  vatsapi: 'whatsapp',
  vatsapa: 'whatsapp',
  watsap: 'whatsapp',
  steam: 'steam',
  steami: 'steam',
  steama: 'steam',
  steame: 'steam',
  stim: 'steam',
  stimi: 'steam',
  vscode: 'visual studio code',
  'vs code': 'visual studio code',
  edge: 'microsoft edge',
  'microsoft edge': 'microsoft edge',
  edgei: 'microsoft edge',
  firefox: 'firefox',
  firefoxu: 'firefox',
  opera: 'opera',
  operayi: 'opera',
  brave: 'brave',
  telegram: 'telegram',
  telegrami: 'telegram',
  telegrama: 'telegram',
  obs: 'obs studio',
  'obs studio': 'obs studio',
  paint: 'paint',
  painti: 'paint',
  word: 'word',
  wordu: 'word',
  excel: 'excel',
  exceli: 'excel',
  powerpoint: 'powerpoint',
  powerpointi: 'powerpoint',
  'dosya gezgini': 'dosya gezgini',
  'dosya gezginini': 'dosya gezgini',
  'file explorer': 'dosya gezgini',
  'gorev yoneticisi': 'görev yöneticisi',
  'gorev yoneticisini': 'görev yöneticisi',
  'task manager': 'görev yöneticisi',
  terminal: 'terminal',
  terminali: 'terminal',
  powershell: 'powershell',
};

/** Removes Turkish apostrophized case suffixes (Spotify'a, Discord'u, Chrome'a, Steam'e) cleanly. */
function cleanAppTarget(target) {
  return String(target || '')
    .trim()
    .replace(/[’'ʼ´](?:y?[aeıiuü]|n?[ıiuü]n|[dt][ae]n?)?$/iu, '')
    .replace(/[’'ʼ´](?:y?[aeıiuü]|n?[ıiuü]n|[dt][ae]n?)(?=$|s)/giu, '')
    .replace(/[’'ʼ´]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SPOTIFY_STEMS = [
  'ispotifay',
  'ispotify',
  'spotifay',
  'spotifaj',
  'spotifac',
  'spotifiy',
  'spotifai',
  'spatifay',
  'spatifaj',
  'sputifay',
  'sputifaj',
  'sputifac',
  'sputifai',
  'spotify',
  'spotifi',
  'sputify',
  'sputifi',
  'spatify',
  'spotfay',
  'spotfaj',
  'spotfac',
  'spotfiy',
  'spotfai',
  'sputfay',
  'sputfaj',
  'sputfac',
  'sputfiy',
  'sputfai',
  'spotif',
  'sputif',
  'spotfy',
  'sputfy',
  'spoti',
];
const SPOTIFY_TARGET_RE = new RegExp(
  `^(?:${SPOTIFY_STEMS.join('|')})(?: ?(?:y?[aeiu]|(?:n|y)?[iu]n|[dt][ae]n?))?$`,
);
const SPOTIFY_RAW_SHAPE_RE = /^\p{L}[\p{L}\p{M}]*(?:(?:\s*[’'ʼ´]\s*|\s+)\p{L}[\p{L}\p{M}]*)?$/u;

function isSpotifyTarget(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || !SPOTIFY_RAW_SHAPE_RE.test(trimmed)) return false;
  const cleaned = trimmed.replace(/\s*[’'ʼ´]\s*/g, '');
  const norm = normalize(cleaned).replace(/\s+/g, ' ').trim();
  return SPOTIFY_TARGET_RE.test(norm);
}

function stripPolite(text) {
  return String(text || '')
    .trim()
    .replace(/^(?:(?:please|kindly|lütfen|lutfen|rica etsem|could you|would you|can you|will you|bana|şimdi|simdi)[,\s]+)+/iu, '')
    .replace(/[,\s]+(?:please|lütfen|lutfen)$/iu, '')
    .replace(/\s+(?:mısın|misin|musun|müsün|mısınız|misiniz|musunuz|müsünüz|eder misin|eder misiniz|edebilir misin|yapabilir misin|açar mısın|acar misin|kapatır mısın|kapatir misin)$/iu, '')
    .trim();
}

function parseSingle(text) {
  const untouched = String(text || '').trim();
  const original = untouched.replace(/[.!?…]+$/, '').trim();
  const raw = original
    .replace(/^(?:(?:please|kindly|lütfen|lutfen|rica etsem|could you|would you|can you|will you|bana|şimdi|simdi)[,\s]+)+/iu, '')
    .replace(/[,\s]+(?:please|lütfen|lutfen)$/iu, '')
    .trim();
  const s = normalize(raw).replace(/\s+/g, ' ');
  const media = (action, extra = {}) => ({ kind: 'media', action, ...extra });

  // 1. Confirmation & Cancel (highest priority)
  if (/^(?:evet|onayliyorum|onayla|tamam|yes|yeah|confirm|approve|do it)$/.test(s)) return { kind: 'yes' };
  if (/^(?:hayir|hayir istemiyorum|reddet|no|nope|deny|decline)$/.test(s)) return { kind: 'no' };
  if (/^(?:vazgec|iptal(?: et)?|dur|dinlemeyi durdur|kapat|cancel|abort|stop listening|never ?mind)$/.test(s))
    return { kind: 'cancel' };

  // 2. Media & Volume controls (TR + EN, including polite forms)
  if (/^(?:muzigi|muzik|sarkiyi|sarki) ac$/.test(s)) return media('play');
  if (/^(?:muzigi|sarkiyi) kapat$/.test(s)) return media('pause');
  if (/^sonraki (?:sarkiyi|parcayi) ac$/.test(s)) return media('next');
  if (/^(?:bilgisayari|sistemi|windowsu) (?:tekrar|yeniden) baslat$/.test(s)) return { kind: 'ask' };
  if (
    /^(?:(?:muzigi|sarkiyi|spotifyi|spotifyyi|oynatmayi) )?(?:durdur|duraklat)(?:ur musun(?:uz)?|ir misin(?:iz)?|abilir misin(?:iz)?)?$|^(?:pause|stop)(?: (?:the )?(?:music|song|track|spotify|playback))?$/.test(
      s,
    )
  )
    return media('pause');
  if (
    /^(?:play|resume|unpause)(?: (?:the )?(?:music|song|track|spotify|playback))?$|^(?:(?:muzigi|muzik|sarki|sarkiyi|spotifyi) )?(?:cal|oynat|devam ettir|baslat)(?:ar misin(?:iz)?|ir misin(?:iz)?|abilir misin(?:iz)?)?$/.test(
      s,
    )
  )
    return media('play');
  if (
    /^(?:sonraki (?:sarki|parca)(?:ya)?(?: gec(?:er misin(?:iz)?)?)?|sarkiyi atla(?:r misin(?:iz)?)?|parca atla|(?:go to (?:the )?)?next(?: song| track)?|skip(?: (?:this |the )?(?:song|track))?)$/.test(
      s,
    )
  )
    return media('next');
  if (
    /^(?:onceki (?:sarki|parca)(?:ya)?(?: gec| don)(?:er misin(?:iz)?)?|onceki (?:sarki|parca)|(?:go to (?:the )?)?previous(?: song| track)?|go back(?: a (?:song|track))?)$/.test(
      s,
    )
  )
    return media('previous');
  if (
    /^(?:sesi (?:azalt|kis|dusur)(?:ir misin(?:iz)?|ar misin(?:iz)?|ur musun(?:uz)?)?|turn (?:the )?volume down|(?:turn down|lower|decrease|reduce) (?:the )?volume|volume down)$/.test(
      s,
    )
  )
    return media('down');
  if (
    /^(?:sesi (?:artir|arttir|ac|yukselt)(?:ir misin(?:iz)?|ar misin(?:iz)?|ur musun(?:uz)?)?|turn (?:the )?volume up|(?:turn up|raise|increase) (?:the )?volume|volume up)$/.test(
      s,
    )
  )
    return media('up');
  if (/^(?:sesi kapat|sessize al|mute(?: (?:the )?(?:volume|audio|sound))?)$/.test(s))
    return media('volume', { value: 0 });

  const volTr = /^(?:sesi|ses seviyesini) (?:yuzde |%)?(.+?) (getir|yap|ayarla|cikar|indir|dusur|azalt|arttir|artir)(?:ir|ar|ur|r|ebilir|abilir)?(?: m[iu]s[iu]n(?:iz|uz)?)?$/.exec(s);
  const volEn = /^(?:set|change|adjust|turn) (?:the )?volume (?:to )?(.+?)(?: percent|%)?$/.exec(s);
  const vol = volTr || volEn;
  if (vol) {
    const value = percent(vol[1]);
    if (volTr && value !== undefined && !/[ae]$/.test(vol[1])) {
      if (/^(?:indir|dusur|azalt)$/.test(vol[2])) return media('down', { amount: value });
      if (/^(?:arttir|artir)$/.test(vol[2])) return media('up', { amount: value });
    }
    return value === undefined ? { kind: 'ask' } : media('volume', { value });
  }

  // 3. Built-in Charles tools, reminders & calendar (TR + EN via charles-actions.cjs)
  const charlesAction = parseCharlesAction(untouched) || parseCharlesAction(raw);
  if (charlesAction) return { kind: 'tool', action: charlesAction };

  // 4. WhatsApp messaging (preserve original punctuation & casing; requires explicit confirmation in voice assistant)
  const wa = parseWhatsApp(untouched);
  if (wa) return { kind: 'message', wa };

  // 5. Connected services / plugins (mail, calendar, Home Assistant)
  const plugin = plugins.parse(raw);
  if (plugin) return { kind: 'service', text: raw, plugin };

  // 6. Web commands (YouTube, Google search, open URL)
  const web = parseWebCommand(raw);
  if (web) return { kind: 'web', web };

  // 7. Ambiguous bare targets -> ask for clarification
  if (/^(?:open|launch|start|ac|baslat|sesi|volume|onu ac|bunu ac|open it|open that|start it)$/.test(s))
    return { kind: 'ask' };

  const song = /^spotify(?:['’]?da|['’]?dan)?\s+(.+?)\s+(?:çal|cal|oynat|aç|ac)$/iu.exec(raw);
  if (song && parseCommand(raw)?.type === 'search') {
    return { kind: 'desktop', cmd: { type: 'search', query: song[1] } };
  }
  // 8. Desktop app launch (TR + EN)
  const openEn = /^(?:open|launch|start) (?:the )?(.+?)(?: app)?$/iu.exec(raw);
  const openTr = /^(.+?)(?: uygulamasını| uygulamasini| programını| programini)? (?:aç|ac|açsana|acsana|açıver|aciver|açar mısın(?:ız)?|acar misin(?:iz)?|açabilir misin(?:iz)?|acabilir misin(?:iz)?|başlat|baslat|çalıştır|calistir)$/iu.exec(raw);
  const openCommaTr = /^(.+?)(?: uygulamasını| uygulamasini| programını| programini)?,\s*(?:aç|ac|açsana|acsana|açıver|aciver|açar mısın(?:ız)?|acar misin(?:iz)?|açabilir misin(?:iz)?|acabilir misin(?:iz)?|başlat|baslat|çalıştır|calistir)$/iu.exec(raw);
  const openPrefixTr = /^(?:aç|ac|başlat|baslat)[\s,]+(.+?)(?: uygulamasını| uygulamasini| programını| programini)?$/iu.exec(raw);
  const resolveOpenTarget = (candidate, strictAliasOnly = false) => {
    const target = String(candidate || '').trim();
    if (!target) return null;
    if (isSpotifyTarget(target)) {
      return { kind: 'open', name: /^spotify$/i.test(target) ? target : 'Spotify' };
    }
    const rawName = cleanAppTarget(target);
    const normKey = normalize(rawName);
    if (strictAliasOnly) {
      if (APP_ALIASES[normKey]) return { kind: 'open', name: rawName };
      return null;
    }
    if (
      rawName &&
      !/^(?:it|that|this|onu|bunu|şunu|sunu|bir şey|something)$/iu.test(rawName) &&
      /^[\p{L}\p{N} .+_-]{1,64}$/u.test(rawName)
    ) {
      return { kind: 'open', name: rawName };
    }
    return { kind: 'ask' };
  };
  if (openCommaTr) {
    const hit = resolveOpenTarget(openCommaTr[1], true);
    if (hit) return hit;
  }
  const open = openEn || openTr;
  if (open) {
    return resolveOpenTarget(open[1], false) || { kind: 'ask' };
  }
  if (openPrefixTr) {
    const hit = resolveOpenTarget(openPrefixTr[1], true);
    if (hit) return hit;
  }

  // 9. Existing desktop parser fallback (e.g. Spotify search)
  const cmd = parseCommand(raw);
  if (cmd) return { kind: 'desktop', cmd };

  // 10. Bare Spotify / phonetic target without an explicit open verb -> ask before launching
  if (isSpotifyTarget(raw)) return { kind: 'spotifyAsk' };

  return { kind: 'other', text: original };
}

function parseVoice(input) {
  const untouched = String(input || '').trim();
  const raw = untouched.replace(/[.!?…]+$/, '').trim();
  if (!raw) return [{ kind: 'ask' }];
  if (/[\r\n]/.test(raw)) return [{ kind: 'blocked', reason: 'multiline' }];
  const s = normalize(raw).replace(/\s+/g, ' ');
  // Explicit cancel/no phrases containing "never" or "istemiyorum" must match before negation blocking.
  if (/^(?:hayir istemiyorum)$/.test(s)) return [{ kind: 'no' }];
  if (/^(?:never ?mind)$/.test(s)) return [{ kind: 'cancel' }];

  const LOCAL_ACTION_KINDS = new Set(['media', 'open', 'tool', 'desktop', 'web', 'message', 'service']);
  // Test the verb outside a message or song title, keeping the original payload intact.
  if (hasNegation(s, raw)) {
    if (!hasQuotedCommand(raw) && /^whatsapp\b/.test(normalize(raw.split(/[’' ]/)[0]))) {
      const wa = parseWhatsApp(untouched);
      if (wa?.message && !hasNegation(normalize(raw.replace(wa.message, '')), raw.replace(wa.message, '')))
        return [{ kind: 'message', wa }];
    }
    // An explicit song search can contain a negative word in the title.
    // Only the search action can pass this exception, never another command.
    if (/^spotify(?:da|dan) .+ (?:cal|oynat|ac)$/.test(s) &&
        !hasQuotedCommand(raw) && !/\b(?:never|don ?t|do not) (?:play|start|pause|open|stop)\b/.test(s) &&
        !hasNegation(s.replace(/\bnever\b/g, ''), raw)) {
      const song = parseSingle(untouched);
      if (song.kind === 'desktop' && song.cmd.type === 'search') return [song];
    }
    if (isInformationalQuestion(s)) return [{ kind: 'other', text: untouched }];
    return [{ kind: 'blocked', negative: true, reason: 'negative' }];
  }
  const quoted = extractQuotedParts(raw);
  if (quoted.length) {
    // If a quoted phrase contains an executable local command (e.g. "Ayşe'ye 'müziği durdur' yaz" or "'open Spotify'"),
    // never execute it locally or indirectly. Allow normal informational questions with quotes to reach the AI.
    const quotedIsCommand = quoted.some((q) => LOCAL_ACTION_KINDS.has(parseSingle(q).kind));
    if (quotedIsCommand || !isInformationalQuestion(s)) {
      return [{ kind: 'blocked', reason: 'quoted' }];
    }
    return [{ kind: 'other', text: untouched }];
  }
  if (raw.length > 500) return [{ kind: 'other', text: untouched }];

  // Keep WhatsApp messages and reminder/calendar creation intact (their text may contain "ve"/"and").
  if (/\b(?:whatsapp|mesaj|hatirlat|remind|takvim|calendar|yaz|text|send)/.test(s)) {
    return [parseSingle(untouched)];
  }

  // Compound commands: "Open Spotify and turn the volume down", "Sesi yüzde otuza getir ve sonraki şarkıya geç"
  const parts = raw
    .split(/\s+(?:ve sonra|ardından|ardindan|sonra|ve|and then|and|then)\s+/iu)
    .map((x) => x.replace(/^[,;\s]+|[,;\s]+$/g, '').trim())
    .filter(Boolean);

  if (parts.length <= 1) return [parseSingle(untouched)];

  const actions = parts.map((part) => parseSingle(part));
  const LOCAL_KINDS = new Set(['media', 'open', 'tool', 'desktop', 'web']);
  if (parts.length <= 6 && actions.every((a) => LOCAL_KINDS.has(a.kind))) {
    return actions;
  }
  return [{ kind: 'other', text: untouched }];
}

/**
 * Matches an explicit local command for unified text + voice routing without intercepting
 * normal conversational questions or complex prompts meant for the AI.
 */
function parseUnifiedLocal(input) {
  const steps = parseVoice(input);
  if (!steps.length) return null;
  if (steps.length === 1 && ['other', 'ask', 'spotifyAsk', 'yes', 'no', 'cancel', 'blocked'].includes(steps[0].kind)) {
    return null;
  }
  if (steps.every((a) => ['media', 'open', 'tool', 'desktop', 'web'].includes(a.kind))) {
    return steps;
  }
  return null;
}

async function control(desktop, a, en = false) {
  if (a.kind === 'desktop') return desktop.execute(a.cmd);
  if (a.kind === 'open') {
    const normName = normalize(a.name);
    const resolved = isSpotifyTarget(a.name) ? 'spotify' : (APP_ALIASES[normName] || a.name);
    const opened = normName === 'spotify' || resolved === 'spotify' ? await desktop.openSpotify() : await desktop.open(resolved);
    return en ? `Opened ${opened}.` : `${opened} için açma isteği gönderdim.`;
  }
  const unavailable = en ? 'Media controls unavailable.' : 'Medya denetimi kullanılamıyor.';
  if (['up', 'down', 'volume'].includes(a.action)) {
    let level = a.value;
    if (level === undefined) {
      const old = await desktop.media({ action: 'volume' });
      if (!old?.ok || !Number.isFinite(old.level)) throw Error(unavailable);
      level = Math.max(0, Math.min(100, old.level + (a.action === 'up' ? 1 : -1) * (a.amount ?? 10)));
    }
    const r = await desktop.media({ action: 'volume', level });
    if (!r?.ok || !Number.isFinite(r.level)) throw Error(unavailable);
    return en ? `Volume set to ${r.level}%.` : `Ses seviyesi %${r.level} olarak ayarlandı.`;
  }
  const r = await desktop.media(a.action);
  if (!r?.ok || r.accepted === false) throw Error(unavailable);
  if (a.action === 'pause') {
    if (r.state === 'Paused') return en ? 'Music paused.' : 'Müziği durdurdum.';
    return en ? 'Sent pause request.' : 'Müziği duraklatma isteği gönderildi.';
  }
  if (a.action === 'play') {
    if (r.state === 'Playing') return en ? 'Playing music.' : 'Müzik çalıyor.';
    return en ? 'Sent play request.' : 'Oynatma isteği gönderildi.';
  }
  if (a.action === 'next') return en ? 'Skipped to the next track.' : 'Sonraki şarkıya geçildi.';
  if (a.action === 'previous') return en ? 'Went to the previous track.' : 'Önceki şarkıya geçildi.';
  return en ? 'Media request accepted.' : 'Medya isteği kabul edildi.';
}

module.exports = {
  parseVoice,
  parseSingle,
  parseUnifiedLocal,
  stripWake,
  percent,
  hasNegation,
  hasQuotedCommand,
  stripPolite,
  isSpotifyTarget,
  control,
};
