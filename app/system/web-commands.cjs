// v0.6.5: "search the web for …", "open … on YouTube" — typed or spoken.
// Opens the user's default browser (shell.openExternal). Nothing is sent to an AI.
//
// parseWebCommand(text) → { kind: 'search' | 'youtube' | 'youtube-search' | 'site', query, url }
// openWeb(command, { openExternal, fetch }) → message for the chat

function lower(s) {
  return String(s || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// Polite padding around the actual request.
function tidy(s) {
  return s
    .replace(/^(?:hey\s+)?charles[,\s]+/, '')
    .replace(/^(?:lütfen|lutfen|please)\s+/, '')
    .replace(/\s+(?:lütfen|lutfen|please)$/, '')
    .replace(/[.!?]+$/, '')
    .trim();
}

// Removes a Turkish accusative/dative ending glued to the query with an apostrophe
// ("kediler'i", "Tarkan'ın şarkısı" stays as written otherwise).
function bare(q) {
  return q
    .replace(/'(?:yi|yı|yu|yü|i|ı|u|ü|nı|ni|nu|nü)$/u, '')
    .replace(/^["“”']+|["“”']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const VERB_SEARCH =
  '(?:ara|arat|aratır mısın|aratir misin|arar mısın|arar misin|araştır|arastir|bul|bulur musun|bak|bakar mısın|bakar misin)';
const VERB_OPEN =
  '(?:aç|ac|açar mısın|acar misin|açsana|oynat|oynatır mısın|oynatir misin|başlat|baslat|çal|cal|çalar mısın|izlet|göster|goster)';
const YT = "(?:youtube|you tube|yutup|youtup)(?:'?(?:dan|tan|da|ta|de|te|u|yu))?";
const WEB =
  "(?:internet'?(?:te|ten|ten bana)|google(?:'?(?:da|dan|la|layarak))?|web'?(?:de|den)|tarayıcı'?(?:da|dan)|tarayici'?(?:da|dan))";
// v1.2.3: a question or a task that only starts with a site's name ("YouTube kanalım için isim öner",
// "Google neden bu kadar büyük") is for the AI, not a search.
const TASK_WORDS =
  /(?:^|\s)(?:neden|niye|niçin|nasıl|nedir|ne|kim|kimin|kaç|hangi|m[ıiuü]|için|hakkında|öner\S*|yaz|yazar|yazsana|anlat\S*|açıkla\S*|özetle\S*|söyle\S*|düzelt\S*|hazırla\S*|karşılaştır\S*)(?=$|\s)/;
const TASK_WORDS_EN = /(?:^|\s)(?:why|how|what|who|when|which|is|are|was|does|did|can|should|about|for my|explain|write|summarize|suggest|compare)(?=$|\s)/;

const VERB_SITE_OPEN =
  '(?:aç|ac|açar mısın|acar misin|açabilir misin|acabilir misin|açsana|acsana|açıver|aciver|açın|acin|gir|girer misin|git|gider misin|başlat|baslat)';

const KNOWN_SITES = [
  { re: /^(?:internet(?:i|e)?|web(?:i|e)?|tarayıcı(?:yı|yi|ya|ye)?|tarayici(?:yi|ya)?|internet tarayıcısı(?:nı|ni)?|internet tarayicisi(?:ni)?|web tarayıcısı(?:nı|ni)?|web tarayicisi(?:ni)?|(?:bir |yeni )?(?:internet|web|tarayıcı|tarayici)(?: (?:sayfası|sayfasi|penceresi|sekmesi))?(?:nı|ni)?|(?:bir |yeni )(?:tarayıcı|tarayici|sekme)(?:yı|yi)?|the internet|internet|the browser|a browser|browser|web browser|the web browser|a new tab|new tab)$/i, query: 'Google', url: 'https://www.google.com/' },
  { re: /^(?:google(?:'?(?:ı|i|a|e|u|ü|yi|yı))?|gugıl(?:'?(?:ı|i|a|e))?|gugil(?:'?(?:i|a|e))?)$/i, query: 'Google', url: 'https://www.google.com/' },
  { re: /^(?:youtube|you tube|yutup|youtup)(?:'?(?:u|yu|a|ya|ı|i|e))?$/i, query: 'YouTube', url: 'https://www.youtube.com/' },
  { re: /^(?:github)(?:'?(?:ı|i|a|e|u|ü))?$/i, query: 'GitHub', url: 'https://github.com/' },
  { re: /^(?:wikipedia|vikipedi)(?:'?(?:yı|yi|ya|ye|i|ı|a|e))?$/i, query: 'Wikipedia', url: 'https://www.wikipedia.org/' },
  { re: /^(?:reddit)(?:'?(?:i|e|ı|a))?$/i, query: 'Reddit', url: 'https://www.reddit.com/' },
  { re: /^(?:twitch)(?:'?(?:i|e|ı|a))?$/i, query: 'Twitch', url: 'https://www.twitch.tv/' },
  { re: /^(?:netflix)(?:'?(?:i|e|ı|a))?$/i, query: 'Netflix', url: 'https://www.netflix.com/' },
  { re: /^(?:instagram)(?:'?(?:ı|i|a|e))?$/i, query: 'Instagram', url: 'https://www.instagram.com/' },
  { re: /^(?:twitter)(?:'?(?:ı|i|a|e))?$/i, query: 'X', url: 'https://x.com/' },
];

function matchKnownSite(target) {
  const clean = String(target || '')
    .trim()
    .replace(/\s+(?:sitesini|sayfasını|sayfasini|adresini|uygulamasını|uygulamasini)$/i, '')
    .trim();
  if (!clean) return null;
  // tr-TR lower case turns "Instagram" into "ınstagram"
  const dotted = clean.replace(/ı/g, 'i');
  for (const s of KNOWN_SITES) {
    if (s.re.test(clean) || s.re.test(dotted)) return { kind: 'site', query: s.query, url: s.url };
  }
  return null;
}

function parseWebCommand(text) {
  const t = tidy(lower(text));
  if (!t || t.length > 300) return null;
  let m;

  // ── YouTube ───────────────────────────────────────────────────────────────
  // "youtube'dan X videosunu aç", "youtube'da X aç", "youtube'dan X'i oynat"
  m = t.match(
    new RegExp(
      `^(?:bana\\s+)?${YT}\\s+(.+?)\\s+(?:(?:videosunu|videoyu|videosu|klibini|klibi|şarkısını|sarkisini|şarkıyı|sarkiyi)\\s+)?${VERB_OPEN}$`,
    ),
  );
  if (m) return yt('youtube', m[1]);
  // "X videosunu youtube'dan aç"
  m = t.match(
    new RegExp(
      `^(.+?)\\s+(?:(?:videosunu|videoyu|klibini|şarkısını|sarkisini)\\s+)?${YT}\\s+${VERB_OPEN}$`,
    ),
  );
  if (m) return yt('youtube', m[1]);
  // "youtube'da X ara"
  m = t.match(new RegExp(`^(?:bana\\s+)?${YT}\\s+(.+?)\\s+${VERB_SEARCH}$`));
  if (m) return yt('youtube-search', m[1]);
  // English
  m = t.match(/^(?:play|open|watch|put on)\s+(.+?)\s+on youtube$/);
  if (m) return yt('youtube', m[1]);
  m = t.match(/^(?:search|look up|find)\s+(?:on\s+)?youtube\s+for\s+(.+)$/);
  if (m) return yt('youtube-search', m[1]);
  m = t.match(/^youtube\s+(?:search\s+)?(.+)$/);
  if (m && !TASK_WORDS.test(m[1]) && !TASK_WORDS_EN.test(m[1]) && !new RegExp(`^(?:${VERB_SITE_OPEN}|open|launch|start)$`, 'i').test(m[1])) return yt('youtube-search', m[1]);

  // ── Web search ────────────────────────────────────────────────────────────
  // "internetten X ara", "bana internetten X arat", "google'da X ara"
  m = t.match(new RegExp(`^(?:bana\\s+)?${WEB}\\s+(?:bana\\s+)?(.+?)\\s+(?:diye\\s+)?${VERB_SEARCH}$`));
  if (m) return search(m[1]);
  // "X'i internette ara", "X internetten arat"
  m = t.match(new RegExp(`^(?:bana\\s+)?(.+?)\\s+${WEB}\\s+${VERB_SEARCH}$`));
  if (m) return search(m[1]);
  // "google X", "search the web for X", "look up X online"
  // ("search the codebase for TODO" names no web: that is the AI's)
  m =
    t.match(/^(?:search|look up)\s+(?:on\s+)?(?:the web|the internet|online|google)\s+(?:for\s+)?(.+)$/) ||
    t.match(/^(?:search(?:\s+for)?|look up)\s+(.+?)\s+(?:online|on (?:the web|the internet|google))$/) ||
    t.match(/^google\s+(?:for\s+)?(.+)$/);
  if (m && !(/^google\s/.test(t) && (TASK_WORDS.test(m[1]) || /^(?:is|are|was|does|did|can)\s/.test(m[1]))) && m[1].length > 1 && !(/^google\s+/i.test(t) && (new RegExp(`^(?:${VERB_SITE_OPEN}|open|launch|start)$`, 'i').test(m[1]) || /^chrome\b/i.test(m[1])))) return search(m[1]);

  // ── Direct browser / internet / popular site launch ──────────────────────
  m = t.match(new RegExp(`^(?:bana\\s+)?(.+?)\\s+${VERB_SITE_OPEN}(?:\\s+(?:bana|bize|hemen|şimdi))?$`));
  if (m) {
    const site = matchKnownSite(m[1]);
    if (site) return site;
  }
  m = t.match(/^(?:open|launch|start|go to)\s+(.+)$/);
  if (m) {
    const site = matchKnownSite(m[1]);
    if (site) return site;
  }

  // ── A web address ─────────────────────────────────────────────────────────
  m = t.match(
    /^(?:(?:open|go to)\s+)?((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)(?:\s+(?:sitesini|sayfasını|sayfasini|adresini))?(?:\s+(?:aç|ac|açar mısın|acar misin|git|gir))?$/,
  );
  if (m && (/^(?:open|go to)\s/.test(t) || /\s(?:aç|ac|git|gir|açar mısın|acar misin)$/.test(t))) {
    // the address as written: a path is case-sensitive (youtu.be/dQw4…)
    const at = String(text).toLocaleLowerCase('tr-TR').indexOf(m[1]);
    const typed = at < 0 ? m[1] : String(text).slice(at, at + m[1].length);
    const url = /^https?:\/\//i.test(typed) ? typed : 'https://' + typed;
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' || u.protocol === 'http:') return { kind: 'site', query: u.host, url: u.href };
    } catch {}
  }
  return null;
}

function yt(kind, q) {
  const query = bare(q);
  if (!query) return null;
  return {
    kind,
    query,
    url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query),
  };
}
function search(q) {
  const query = bare(q);
  if (!query) return null;
  return { kind: 'search', query, url: 'https://www.google.com/search?q=' + encodeURIComponent(query) };
}

/** The first video id on a YouTube results page, or null. */
function firstVideoId(html) {
  const m = /"videoRenderer":\{"videoId":"([\w-]{11})"/.exec(html) || /"videoId":"([\w-]{11})"/.exec(html);
  return m ? m[1] : null;
}

async function openWeb(cmd, { openExternal, fetch, en = false }) {
  let url = cmd.url;
  if (cmd.kind === 'youtube' && fetch) {
    // Open the first matching video directly; fall back to the results page.
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 5000);
      const res = await fetch(cmd.url, {
        signal: ctl.signal,
        headers: { 'Accept-Language': en ? 'en-US,en' : 'tr-TR,tr,en' },
      });
      clearTimeout(timer);
      const id = res.ok ? firstVideoId(await res.text()) : null;
      if (id) url = 'https://www.youtube.com/watch?v=' + id;
    } catch {}
  }
  await openExternal(url);
  const q = '“' + cmd.query + '”';
  if (en)
    return cmd.kind === 'search'
      ? `🔎 Searching the web for ${q} in your browser.`
      : cmd.kind === 'site'
        ? `🌐 Opened ${cmd.query} in your browser.`
        : url.includes('watch?v=')
          ? `▶️ Playing ${q} on YouTube in your browser.`
          : `▶️ Showing YouTube results for ${q} in your browser.`;
  return cmd.kind === 'search'
    ? `🔎 ${q} için Google araması tarayıcında açıldı.`
    : cmd.kind === 'site'
      ? `🌐 ${cmd.query} tarayıcında açıldı.`
      : url.includes('watch?v=')
        ? `▶️ ${q} YouTube’da tarayıcında açıldı.`
        : `▶️ YouTube’da ${q} sonuçları tarayıcında açıldı.`;
}

module.exports = { parseWebCommand, openWeb, firstVideoId };
