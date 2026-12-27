# Privacy Policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

## No telemetry or developer servers

Project Charles does not operate any telemetry, analytics, advertising, or crash-reporting servers. The maintainer does not collect usage statistics, prompts, chat histories, files, or account credentials.

## Local data storage

Charles keeps your chats, projects, subagent teams, settings, and encrypted credentials locally on your Windows PC under `%APPDATA%\Charles`. Account tokens and secrets stored on your computer are protected with Windows DPAPI (`CryptProtectData`).

## Optional networked services (user-initiated)

Network requests are made only when you explicitly connect a service, enable an optional feature, or start an action:

| Feature / Service | External endpoint | When data is sent | How to control or disable |
| --- | --- | --- | --- |
| AI providers (Codex, Claude, Antigravity, Cursor, Abacus AI, EVREN, GitHub Copilot) | The provider(s) you sign in to | Only when you send a prompt or assign a subagent to that provider | Disconnect or use local `llama.cpp` models only |
| Google services (Gmail, Calendar, Drive, encrypted profile backup) | Google APIs (`googleapis.com`) | Only after you connect Google OAuth; Drive backups are encrypted client-side (`scrypt` + `AES-256-GCM`) with your own passphrase before upload | Disconnect Google or turn off Drive backup in **Settings → Account / Services** |
| Email (IMAP / POP3), Spotify, Home Assistant, external MCP servers | The servers you configure | Only after you connect or add them | Remove or disable in **Settings → Services / MCP** |
| Synced lyrics | [LRCLIB](https://lrclib.net/docs) | Only when synced lyrics are enabled and the media player is opened (track title and artist) | Disable in **Settings → General → Island Settings** |
| WhatsApp (GOWA gateway) | WhatsApp servers (via the optional local GOWA gateway on `127.0.0.1`); GitHub Releases (to download GOWA) | Only after you download GOWA and scan its QR code in **Settings → Services → WhatsApp**. One shared session powers notification cards and **Island → Tools → WhatsApp** with no new QR scan needed for group or community info (the **Open in WhatsApp app** button in the expanded view only opens the installed WhatsApp app through the fixed `whatsapp://` address, or `web.whatsapp.com` in your browser if that is not possible; no chat, contact or message content is passed). Safe web links inside messages open in your default browser only when you click them. Charles keeps panel messages, media, pin display states, received timestamps, and your reaction records in memory for the active session only, saves quick-send contacts in `%APPDATA%\Charles\whatsapp.json`, and keeps local favorites, custom lists, recent emojis, and local stickers in local app storage on this PC. GOWA itself stores its linked-device session and local SQLite chat/message cache (`chatstorage.db`) under `%APPDATA%\Charles\whatsapp`. Charles reads the linked account’s local `chatstorage.db` cache in read-only mode for cached message times, reply references, the sticker index, and media, link, and document metadata, and fetches group icons, member lists, and available community or linked subgroup info as provided by GOWA. GOWA can cache visible photos and videos, voice notes, requested sticker pages and attachments opened for copying or saving. Copying a photo puts its pixels on the system clipboard. Saving writes the file to the location you choose. Waveforms and video previews are made locally. User-initiated message actions (reactions, replies, forwards, pins, edits to your own text, and confirmed deletes) are sent to WhatsApp through GOWA. Group admin actions, member changes and invitation requests go to WhatsApp through GOWA when you choose them. Opening a chat in the card or panel marks it read via GOWA, and for incoming voice or audio messages a played receipt is sent to GOWA only when playback actually starts. No voice/video calls and no GIPHY requests are made. | Log out in **Settings → Services → WhatsApp** (this also deletes the GOWA session, message cache and downloaded media from this PC) or disable it there, remove the gateway in **Settings → Modules → Optional components**, or unlink the device on your phone |
| Weather | [Open-Meteo](https://open-meteo.com/) | Only when a city is selected in Settings (city coordinates) | Clear or do not configure a city |
| App updates & optional downloads | GitHub Releases (`ardadgnyt/ProjectCharles`), Hugging Face / configured model mirrors | Only when checking/installing updates or downloading optional voice, speech, or local LLM components | Manage in **Settings → General → Updates** and **Settings → Modules → Optional components** |
| Web search & page fetch | Search / URLs requested by you or your active AI turn | Only when web access is enabled and used in chat; turns containing untrusted external content disable file and web tools automatically | Disable web access in chat/project settings |

When you choose to connect any third-party AI provider or online service, that provider's own privacy policy applies to the requests you send to it.

## Unofficial WhatsApp gateway notice

The optional WhatsApp integration uses GOWA (`go-whatsapp-web-multidevice`), an unofficial third-party WhatsApp Web multi-device gateway, because WhatsApp provides no official API for personal accounts. Using an unofficial client carries a risk that WhatsApp may rate-limit, restrict, or ban your account. Charles only sends messages on explicit user action with a local rate limit, and the feature remains completely opt-in.

## Questions and security reports

For privacy or security questions about Project Charles, open an issue on [GitHub Issues](https://github.com/ardadgnyt/ProjectCharles/issues).
