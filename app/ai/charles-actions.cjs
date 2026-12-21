'use strict';
const { normalize } = require('../system/desktop.cjs');

// Only a complete request for an existing Charles surface can open it. Keep app names,
// paths and arbitrary model-provided tool IDs out of the renderer bridge.
const PANELS = [
  ['calculator', 'Bilimsel hesap makinesi', /^(?:bilimsel )?hesap makin[ae](?:si(?:ni|ne)?|ni|mi|na)?$|^(?:scientific )?calculator$|^calc$/],
  ['colors', 'Renk seçici', /^(?:renk secici(?:yi|ni|mi|ye)?|renk secme araci(?:ni|na)?|renk damlalig(?:i|ini|ina)|renk paleti(?:ni)?|colou?r picker|eyedropper)$/],
  ['timer', 'Zamanlayıcı', /^(?:zamanlayici(?:yi|ni|mi|ya)?|kronometre(?:yi|ni|mi)?|geri sayim(?:i|ini)?|sayac(?:i|ini)?|pomodoro(?:yu)?|timer(?:i|ini)?|stopwatch|countdown)$/],
  ['calendar', 'Takvim', /^(?:takvim(?:i|imi|ini|e)?|calendar)$/],
  ['reminders', 'Hatırlatıcılar', /^(?:hatirlaticilar(?:i|imi|ini)?|hatirlatici(?:yi|mi|ni)?|reminders?)$/],
  ['clipboard', 'Pano', /^(?:pano(?:yu|mu|nu)?|pano gecmis(?:i|ini|imi)|clipboard(?: history)?)$/],
  ['downloads', 'İndirme yöneticisi', /^(?:indirme yoneticisi(?:ni|ne)?|indirmeler(?:i|imi)?|downloads?(?: manager)?)$/],
  ['monitor', 'Sistem izleyici', /^(?:sistem izleyici(?:yi|ni|mi)?|sistem durumu(?:nu)?|system monitor)$/],
  ['mail', 'E-postalar', /^(?:e-?posta(?:lar(?:i|imi|ini)?)?|mail(?:ler(?:i|imi|ini)?)?|emails?)$/],
  ['home-assistant', 'Akıllı ev', /^(?:akilli ev(?:i|imi|ini)?|home assistant|smart home)$/],
  ['usage', 'Kullanım özeti', /^(?:kullanim ozeti(?:ni)?|ai kullanimi(?:ni)?|usage(?: summary)?)$/],
  ['home', 'Araçlar', /^(?:araclar(?:i|ini|imi)?|arac paneli(?:ni)?|tools(?: panel)?)$/],
];

const PANEL_NOISE_RE = /\b(?:nasil|nedir|ne ise yarar|ornek|kod|komut|dedi|yaz|istemiyorum|acma|acmayin|kapatma|kapatmayin|baslatma|gosterme|iptal|sil|sadece anlat|olmadan|dont|do not|never|how|what|why|explain|example)\b/;

function panel(text, raw = '') {
  if (PANEL_NOISE_RE.test(text)) return null;
  const s = text
    .replace(/^(?:(?:(?:hey[, ]+)?charles(?:in|taki|daki)?|lutfen|rica etsem|mumkunse|bana|simdi|hemen|bi|bir|su|kendi|senin|dahili|icindeki|icerisindeki|please|kindly|could you|would you|can you|will you)[, ]+)+/, '')
    .replace(/(?:[, ]+(?:lutfen|please|charles|hemen|simdi|bakalim))+$/, '')
    .trim();
  const trSuffixM = /^(.+?) (ac|acin|acar misin(?:iz)?|acabilir misin(?:iz)?|acarmisin(?:iz)?|acabilirmisin(?:iz)?|acsana|aciver|baslat|baslatin|baslatir misin(?:iz)?|baslatabilir misin(?:iz)?|goster|gosterin|gosterir misin(?:iz)?|gosterebilir misin(?:iz)?|getir|getirin|getirir misin(?:iz)?|calistir|calistirin|calistirir misin(?:iz)?)$/.exec(s);
  const trPrefixM = /^(ac|acin|baslat|baslatin|goster|gosterin|getir|calistir) (.+)$/.exec(s);
  const enMatchM = /^(open up|open|launch|show|start|bring up|pull up) (?:the )?(?:my |your |your own |charles ?s? )?(?:built[- ]?in |internal )?(.+?)(?: tool| panel| window| app)?$/.exec(s);
  const verb = trSuffixM?.[2] || trPrefixM?.[1] || enMatchM?.[1] || '';
  const rawName = trSuffixM?.[1] || trPrefixM?.[2] || enMatchM?.[2];
  if (!rawName) return null;
  const name = rawName
    .replace(/^(?:(?:charles(?:in|taki|daki)?|kendi|senin|dahili|icindeki|icerisindeki|bir|bi|su|the|your|own|built[- ]?in|internal) )+/, '')
    .trim();
  const trimmedName = name.replace(/(?: aracini| araci| panelini| paneli| uygulamasini| penceresini)$/, '').trim();
  const found = name && (PANELS.find(([, , re]) => re.test(name)) || PANELS.find(([, , re]) => re.test(trimmedName)));
  if (!found) return null;
  // Yield to connected calendar/mail service commands (e.g. "Takvimimi göster", "Show my calendar") when the plugin parser recognizes them.
  if (['calendar', 'mail'].includes(found[0]) && /^(?:goster|getir|show)/.test(verb)) {
    const pluginMatch = require('../plugins/plugin-commands.cjs').parse(raw || text);
    if (pluginMatch) return null;
  }
  return { tool: found[0], label: found[1] };
}

const ONES = ['sifir', 'bir', 'iki', 'uc', 'dort', 'bes', 'alti', 'yedi', 'sekiz', 'dokuz'];
const TENS = ['on', 'yirmi', 'otuz', 'kirk', 'elli'];
const NUMBER = '(?:\\d{1,3}|(?:' + TENS.join('|') + ')(?: (?:' + ONES.slice(1).join('|') + '))?|' + ONES.join('|') + ')';
function number(text) {
  if (/^\d+(?:[.,]\d+)?$/.test(text)) return Number(text.replace(',', '.'));
  if (text.endsWith(' bucuk')) return number(text.slice(0, -6)) + 0.5;
  const [a, b] = text.split(' ');
  return ONES.includes(a) ? ONES.indexOf(a) : 10 * (1 + TENS.indexOf(a)) + (b ? ONES.indexOf(b) : 0);
}

const ASK_TIME = 'Hangi gün ve saatte hatırlatayım? Örneğin “Yarın saat 14.30’da toplantıyı hatırlat” diyebilirsin.';
const UNITS = { saniye: 1000, sn: 1000, dakika: 60000, dk: 60000, saat: 3600000, gun: 86400000 };
const DURATION = new RegExp('\\b(\\d+[.,]\\d+|' + NUMBER + '(?: bucuk)?|yarim)\\s*(saniye|sn|dakika|dk|saat|gun)\\b', 'g');
const CLOCK = new RegExp('\\b(saat )?(' + NUMBER + ')(?:[:.](\\d{2})| (bucuk))?(?: ?(da|de|ta|te|a|e|ya|ye))?\\b', 'g');
const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
const MONTH_DATE = new RegExp('\\b(\\d{1,2}) (' + MONTHS.join('|') + ')(?: (20\\d{2}))?(?:da|de|ta|te)?\\b');
const NUMERIC_DATE = /\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})(?:da|de|ta|te)?\b/;
const DAYS = ['pazar', 'pazartesi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi'];

// Match only explicit creation verbs. Remove time spans by index to preserve the original
// casing and Turkish letters in the title. Never invent a time for an incomplete request.
function reminder(raw, text, now) {
  const calendar = /\b(?:(?:google|charles) )?takvim(?:e|ime|ine|de|imde|inde)\b/;
  const toCalendar = calendar.test(text);
  const verb = /\b(?:ekle(?:r misin|yebilir misin)?|kur(?:ar misin|abilir misin)?|olustur(?:ur musun|abilir misin)?|kaydet|koy)$/;
  const remind = /\bhatirlat(?:ir misin|abilir misin)?$/;
  if (!remind.test(text) && !((toCalendar || /\bhatirlatici\b/.test(text)) && verb.test(text))) return null;
  if (/\b(?:nasil|ornek|kod|komut|dedi|yaz|istemiyorum|iptal|sil|sadece anlat|diyorsam|demek|deme|demis|demisti|olmadan)\b/.test(text)) return null;
  if (/\b(?:haftaya|gelecek|onumuzdeki|her|tekrarla)\b/.test(text)) return { message: ASK_TIME };
  let remaining = text;
  function strip(pattern) {
    remaining = remaining.replace(pattern, (m) => ' '.repeat(m.length));
  }
  strip(calendar);
  strip(remind);
  strip(verb);
  strip(/\b(?:bir )?(?:hatirlatici|etkinlik)(?:si|yi|sini)?\b/g);
  strip(/\b(?:hey charles|charles|bana|lutfen|adli|adinda|isimli|baslikli|olarak)\b/g);
  const fixed = MONTH_DATE.exec(remaining) || NUMERIC_DATE.exec(remaining);
  if (fixed) {
    strip(MONTH_DATE.test(remaining) ? MONTH_DATE : NUMERIC_DATE);
    if (MONTH_DATE.test(remaining) || NUMERIC_DATE.test(remaining)) return { message: ASK_TIME };
  }
  if (/\d[./-]\d+[./-]\d/.test(remaining)) return { message: ASK_TIME };
  const day = /\b(bugun|yarin|obur gun|pazartesi|sali|carsamba|persembe|cuma|cumartesi|pazar)(?:ki| gunu)?\b/;
  const date = day.exec(remaining)?.[1];
  if (fixed && date) return { message: ASK_TIME };
  strip(day);
  const period = /\b(sabah|aksam|ogle(?:den sonra)?|gece)\b/;
  const part = period.exec(remaining)?.[1];
  strip(period);
  const durations = [...remaining.matchAll(DURATION)];
  let due;
  if (durations.length) {
    if (fixed || date || part || /\d:\d/.test(remaining)) return { message: ASK_TIME };
    const delay = durations.reduce((n, m) => n + (m[1] === 'yarim' ? 0.5 : number(m[1])) * UNITS[m[2]], 0);
    due = now + delay;
    strip(DURATION);
    strip(/\b(?:sonra|sonrasina|sonrasinda)\b/g);
  } else {
    const clocks = [...remaining.matchAll(CLOCK)].filter((m) => m[1] || m[3] || m[4] || m[5] || ((fixed || date) && /^\d+$/.test(m[2])));
    if (clocks.length !== 1 || day.test(remaining)) return { message: ASK_TIME };
    const m = clocks[0];
    let hour = number(m[2]);
    const minute = m[4] ? 30 : Number(m[3] || 0);
    if (part && /aksam|ogle/.test(part) && hour < 12) hour += 12;
    if (part === 'gece' && hour === 12) hour = 0;
    if (hour > 23 || minute > 59) return { message: ASK_TIME };
    const d = new Date(now);
    const weekday = DAYS.indexOf(date);
    const offset = weekday >= 0 ? (weekday - d.getDay() + 7) % 7 : date === 'yarin' ? 1 : date === 'obur gun' ? 2 : 0;
    if (fixed) {
      const month = Number(fixed[2]) ? Number(fixed[2]) - 1 : MONTHS.indexOf(fixed[2]);
      d.setFullYear(Number(fixed[3]) || d.getFullYear(), month, Number(fixed[1]));
      if (d.getMonth() !== month || d.getDate() !== Number(fixed[1])) return { message: ASK_TIME };
    } else d.setDate(d.getDate() + offset);
    d.setHours(hour, minute, 0, 0);
    if (fixed && !fixed[3] && +d <= now) d.setFullYear(d.getFullYear() + 1);
    if (!fixed && +d <= now && (!date || weekday >= 0)) d.setDate(d.getDate() + (weekday >= 0 ? 7 : 1));
    due = +d;
    remaining = remaining.slice(0, m.index) + ' '.repeat(m[0].length) + remaining.slice(m.index + m[0].length);
  }
  if (due <= now || due - now > 366 * 86400000) return { message: 'Önümüzdeki 366 gün içinde bir zaman seç.' };
  strip(/^\s*icin\b|\bicin\s*$/g);
  const title = [...remaining.matchAll(/\S+/g)].map((m) => raw.slice(m.index, m.index + m[0].length))
    .join(' ').replace(/^[\s,:“"]+|[\s,:”"]+$/g, '').trim();
  if (!title && durations.length && !toCalendar) return { title: 'Hatırlatma zamanı geldi.', due, calendar: false };
  if (!title || title.length > 200) return { message: 'Hatırlatıcıya hangi başlığı vereyim?' };
  return { title, due, calendar: toCalendar };
}

function englishReminder(raw, text, now) {
  if (/\b(?:how|example|code|command|said|cancel|delete|dont|do not|never)\b/.test(text)) return null;
  const rel = /^(?:please )?remind me in (\d{1,3}) (seconds?|secs?|minutes?|mins?|hours?|hrs?|days?) (?:to |about )?(.+)$/.exec(text);
  if (rel) {
    const u = rel[2].startsWith('s') ? 1000 : rel[2].startsWith('m') ? 60000 : rel[2].startsWith('h') ? 3600000 : 86400000;
    const due = now + Number(rel[1]) * u;
    if (due <= now || due - now > 366 * 86400000) return { message: 'Choose a time within the next 366 days.' };
    const title = raw.slice(raw.length - rel[3].length).trim();
    return { title: title || 'Reminder', due, calendar: false };
  }
  const cal = /^(?:please )?(?:add|create|set) (?:a )?(?:calendar )?(?:event|reminder) (?:for |titled |called )?(.+?) (?:to (?:my )?(?:google |charles )?calendar )?(today|tomorrow) at (\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(text);
  if (cal) {
    let h = Number(cal[3]);
    const min = Number(cal[4] || 0);
    if (cal[5] === 'pm' && h < 12) h += 12;
    if (cal[5] === 'am' && h === 12) h = 0;
    if (h > 23 || min > 59) return { message: 'Which day and time should I set it for?' };
    const d = new Date(now);
    if (cal[2] === 'tomorrow') d.setDate(d.getDate() + 1);
    d.setHours(h, min, 0, 0);
    if (+d <= now) return { message: 'Choose a future time.' };
    return { title: cal[1].trim(), due: +d, calendar: /\bcalendar\b/.test(text) };
  }
  return null;
}

function parseCharlesAction(prompt, now = Date.now()) {
  if (typeof prompt !== 'string' || prompt.length > 400 || /[\r\n\x60;<>]/.test(prompt)) return null;
  const raw = prompt.normalize('NFC').trim().replace(/[.!?]+$/, '').replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
  const text = normalize(raw);
  return panel(text, raw) || reminder(raw, text, now) || englishReminder(raw, text, now);
}

async function performCharlesAction(action, { open, personal, writer, changed, en = false }) {
  if (action.message) return action.message;
  if (action.tool) {
    await open(action.tool);
    return en ? `Opened ${action.label}.` : action.label + ' açıldı.';
  }
  const { title, due, calendar } = action;
  const when = new Date(due).toLocaleString(en ? 'en-US' : 'tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  if (calendar && writer) {
    await writer.add({ title, start: new Date(due).toISOString(), minutes: 30, reminder: 0 });
    changed('calendar');
    return en
      ? `Added “${title}” for ${when} to Google Calendar.`
      : '“' + title + '” ' + when + ' için Google Takvim’e eklendi. Charles takviminde de görünecek.';
  }
  personal.edit('reminder-add', { title, due, kind: 'reminder' });
  changed('personal');
  return en
    ? `Added reminder “${title}” for ${when}.` + (calendar ? ' Saved locally because Google Calendar is not connected.' : '')
    : '“' + title + '” için ' + when + ' hatırlatıcısını Charles’a ekledim.' +
      (calendar ? ' Google Takvim bağlı olmadığı için yalnızca bu cihazda kayıtlı.' : '');
}
module.exports = { parseCharlesAction, performCharlesAction };
