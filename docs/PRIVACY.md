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
| Weather | [Open-Meteo](https://open-meteo.com/) | Only when a city is selected in Settings (city coordinates) | Clear or do not configure a city |
| App updates & optional downloads | GitHub Releases (`ardadgnyt/ProjectCharles`), Hugging Face / configured model mirrors | Only when checking/installing updates or downloading optional voice, speech, or local LLM components | Manage in **Settings → General → Updates** and **Settings → Modules → Optional components** |
| Web search & page fetch | Search / URLs requested by you or your active AI turn | Only when web access is enabled and used in chat; turns containing untrusted external content disable file and web tools automatically | Disable web access in chat/project settings |

When you choose to connect any third-party AI provider or online service, that provider's own privacy policy applies to the requests you send to it.

## Questions and security reports

For privacy or security questions about Project Charles, open an issue on [GitHub Issues](https://github.com/ardadgnyt/ProjectCharles/issues).
