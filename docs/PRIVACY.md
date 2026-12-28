# Privacy Policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. Some requests follow from running Charles or connecting an account rather than from a single click; they are listed under [Automatic requests](#automatic-requests).

## No telemetry or developer servers

Project Charles does not operate any telemetry, analytics, advertising, or crash-reporting servers. The maintainer does not collect usage statistics, prompts, chat histories, files, or account credentials.

## Local data storage

Charles keeps your chats, projects, subagent teams, and settings locally on your Windows PC under `%APPDATA%\Charles`. How a sign-in or key is protected depends on which program stores it:

- **Stored by Charles:** API keys you enter (such as EVREN, Google TTS, and Microsoft Speech), Google and Microsoft account tokens, other service credentials, and MCP server secrets are encrypted with Windows DPAPI (through Electron `safeStorage`). If Windows encryption is unavailable, Charles does not save them.
- **Stored by the AI providers' own tools:** Codex, Claude, Antigravity, Cursor, GitHub Copilot, and Abacus AI accounts are signed in through each provider's own command-line tool. That tool stores the session in its own format, and Charles does not add DPAPI encryption to it. Claude Code uses `%APPDATA%\Charles\providers\claude\.credentials.json`, and Codex uses `%USERPROFILE%\.codex\auth.json` by default. Both are plain JSON files that programs running under your Windows account can read. Antigravity uses Windows Credential Manager; the other tools choose their own storage.
- **Stored by the optional WhatsApp gateway:** GOWA keeps its linked-device session under `%APPDATA%\Charles\whatsapp`, also without DPAPI encryption from Charles.

Treat these session files like passwords: do not share them or include them in bug reports. Charles reads the Claude session, and the Cursor session when it is stored in a file, to request your model list or usage limits directly from that provider.

## Optional networked services (user-initiated)

Apart from the [automatic requests](#automatic-requests) below, network requests are made only when you explicitly connect a service, enable an optional feature, or start an action:

| Feature / Service | External endpoint | When data is sent | How to control or disable |
| --- | --- | --- | --- |
| AI providers (Codex, Claude, Antigravity, Cursor, Abacus AI, EVREN, GitHub Copilot) | The provider(s) you sign in to | When you send a prompt, assign a subagent to that provider, or turn on a feature that uses it (for example **Let the AI decide what is important** for new email, off by default). While an account is connected, Charles also reads its model list and usage limits and can sort chats into folders without a prompt; see [Automatic requests](#automatic-requests) | Disconnect or use local `llama.cpp` models only |
| Google services (Gmail, Calendar, Drive, encrypted profile backup) | Google APIs (`googleapis.com`) | Only after you connect Google OAuth; Drive backups are encrypted client-side (`scrypt` + `AES-256-GCM`) with your own passphrase before upload | Disconnect Google or turn off Drive backup in **Settings → Account / Services** |
| Microsoft services (Outlook mail, Calendar) | Microsoft sign-in and Microsoft Graph (`login.microsoftonline.com`, `graph.microsoft.com`) | Only after you connect a Microsoft account | Disconnect Microsoft in **Settings → Services** |
| Cloud voices (Google TTS, Microsoft Speech) and Gemini Omni video | Google Gemini API, Azure Speech (`<region>.tts.speech.microsoft.com`) | Only after you add your own API key: a sample sentence when the key is checked, the text to be spoken when you use that voice, and your video description when you choose Gemini Omni | Use the offline **Built-in Piper TTS** or remove the key in **Settings → Voice Assistant** |
| Email (IMAP / POP3), Spotify, Home Assistant, external MCP servers | The servers you configure | Only after you connect or add them | Remove or disable in **Settings → Services / MCP** |
| Synced lyrics | [LRCLIB](https://lrclib.net/docs) | Only when synced lyrics are enabled and the media player is opened (track title and artist) | Disable in **Settings → General → Island Settings** |
| WhatsApp (GOWA gateway) | WhatsApp servers (via the optional local GOWA gateway on `127.0.0.1`); GitHub Releases (to download GOWA) | Only after you download GOWA and scan its QR code in **Settings → Services → WhatsApp**. One shared session powers notification cards and **Island → Tools → WhatsApp** with no new QR scan needed for group or community info (the **Open in WhatsApp app** button in the expanded view only opens the installed WhatsApp app through the fixed `whatsapp://` address, or `web.whatsapp.com` in your browser if that is not possible; no chat, contact or message content is passed). Safe web links inside messages open in your default browser only when you click them. Charles keeps panel messages, media, pin display states, received timestamps, and your reaction records in memory for the active session only, saves quick-send contacts in `%APPDATA%\Charles\whatsapp.json`, and keeps local favorites, custom lists, recent emojis, and local stickers in local app storage on this PC. GOWA itself stores its linked-device session and local SQLite chat/message cache (`chatstorage.db`) under `%APPDATA%\Charles\whatsapp`. Charles reads the linked account’s local `chatstorage.db` cache in read-only mode for cached message times, reply references, the sticker index, and media, link, and document metadata, and fetches group icons, member lists, and available community or linked subgroup info as provided by GOWA. GOWA can cache visible photos and videos, voice notes, requested sticker pages and attachments opened for copying or saving. Copying a photo puts its pixels on the system clipboard. Saving writes the file to the location you choose. Waveforms and video previews are made locally. User-initiated message actions (reactions, replies, forwards, pins, edits to your own text, and confirmed deletes) are sent to WhatsApp through GOWA. Group admin actions, member changes and invitation requests go to WhatsApp through GOWA when you choose them. Opening a chat in the card or panel marks it read via GOWA, and for incoming voice or audio messages a played receipt is sent to GOWA only when playback actually starts. No voice/video calls and no GIPHY requests are made. | Log out in **Settings → Services → WhatsApp** (this also deletes the GOWA session, message cache and downloaded media from this PC) or disable it there, remove the gateway in **Settings → Modules → Optional components**, or unlink the device on your phone |
| Weather | [Open-Meteo](https://open-meteo.com/) | Only when a city is selected in Settings (city coordinates) | Clear or do not configure a city |
| App updates & optional downloads | GitHub Releases (`ardadgnyt/ProjectCharles`), Hugging Face / configured model mirrors | When you check for or install an update, or download optional voice, speech, or local LLM components. Update checks also run automatically; see [Automatic requests](#automatic-requests) | Manage in **Settings → General → Updates** and **Settings → Modules → Optional components** |
| Web search & page fetch | Search / URLs requested by you or your active AI turn | Only when web access is enabled and used in chat; turns containing untrusted external content disable file and web tools automatically | Disable web access in chat/project settings |

When you choose to connect any third-party AI provider or online service, that provider's own privacy policy applies to the requests you send to it.

## Automatic requests

Charles sends these requests by itself while it is running. None of them go to a server operated by the maintainer. Only chat sorting includes chat text.

| Request | Sent to | When | What is sent | How to turn it off |
| --- | --- | --- | --- | --- |
| Charles update check | GitHub (`ardadgnyt/ProjectCharles`) | Once, about 20 seconds after Charles starts | A request for the latest release; no account data | Turn off **Check automatically at startup** in **Settings → General → Updates** |
| Newer Electron runtime | GitHub (`electron/electron`) | Only when the installed Charles version needs a newer runtime; retried at most every 6 hours | A file download; no account data | No separate switch |
| AI command-line tool updates | npm registry (`registry.npmjs.org`) for Codex and Claude Code; Antigravity's own updater | At startup, after the PC wakes, and every 6 hours; Antigravity normally at most once a day. This does not depend on being signed in | Version checks and file downloads | No separate switch |
| Model lists | Each AI provider you are signed in to | At startup, after the PC wakes, and at least hourly | Your session or API key for that provider; no chat text | Disconnect the provider |
| Usage limits | The provider of the selected model, or all connected providers when you open a usage overview | Every 1 to 10 minutes and after replies; not for Abacus AI or local models | Your session or API key for that provider; no chat text | Disconnect the provider |
| Claude session renewal | Anthropic, through Claude Code | When the Claude session has expired, or when usage limits are read and no 5-hour window is active | A fixed one-word request (`Reply with: ok`) that uses a small amount of your Claude quota; no chat text | Disconnect Claude |
| Automatic chat sorting (on by default) | The AI provider used in that chat; chats with a local model stay on this PC | In the background, for chats that have not been sorted yet. Temporary chats, project chats, and chats you filed yourself are skipped | An excerpt of the chat (up to about 8,000 characters) and your folder names | Turn off **Automatic with AI** in **History → Edit** |

Services you connect or enable yourself, such as email, calendar, WhatsApp, or weather, also refresh in the background while they are on.

## Unofficial WhatsApp gateway notice

The optional WhatsApp integration uses GOWA (`go-whatsapp-web-multidevice`), an unofficial third-party WhatsApp Web multi-device gateway, because WhatsApp provides no official API for personal accounts. Using an unofficial client carries a risk that WhatsApp may rate-limit, restrict, or ban your account. Charles only sends messages on explicit user action with a local rate limit, and the feature remains completely opt-in.

## Questions and security reports

For privacy or security questions about Project Charles, open an issue on [GitHub Issues](https://github.com/ardadgnyt/ProjectCharles/issues).
