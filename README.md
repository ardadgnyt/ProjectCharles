<p align="center">
  <img src="docs/images/banner.png" alt="Project Charles — seven Slimes in different colours and accessories" width="100%">
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-v1.1.9%20stable-e8e8e8?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011%20x64-2b2f3a?style=flat-square">
  <a href="LICENSE"><img alt="License: GPL v3 or later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue?style=flat-square"></a>
  <img alt="Electron" src="https://img.shields.io/badge/Electron-44-47848f?style=flat-square">
  <img alt="Interface languages: English, Turkish, German, French, Spanish, Chinese" src="https://img.shields.io/badge/UI-English%20%7C%20Turkish%20%7C%20German%20%7C%20French%20%7C%20Spanish%20%7C%20Chinese-2b2f3a?style=flat-square">
</p>

<h1 align="center">Project Charles</h1>
<p align="center">One Windows island for files, music, notifications and AI conversations.</p>
<p align="center">
  <a href="https://github.com/ardadgnyt/ProjectCharles/releases/latest"><strong>Download for Windows</strong></a> ·
  <a href="docs/INSTALL.md">Installation · Türkçe kurulum</a> ·
  <a href="docs/USER-GUIDE.md">User guide</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

## The island

Move your pointer to the top edge to open Charles. Drop a file, dictate a message or click the Spotify card to see playback controls and synced lyrics. When you leave, the island folds away. Keep the thin strip visible, show it only on the desktop or hide it completely.

<p align="center"><img src="docs/images/island.png" width="760" alt="Charles island with voice chat, Slime, music and quick tools"></p>

## Share, convert and collect files

| [Share](docs/SHARING.md) | Convert | File shelf |
| --- | --- | --- |
| ![Nearby sharing](docs/images/sharing.png) | ![File conversion](docs/images/converter.png) | ![File shelf](docs/images/file-shelf.png) |
| Send files to nearby devices with Quick Share or LocalSend and review incoming transfers. | Drop a document, image, video or audio file, choose a format and save the result. | Collect files from different folders, then drag them into another app together. |

**Download Manager** lives under **Tools**. Paste a supported link, choose MP3 or MP4, and select a time range when you only need a clip. The island tells you when the file is ready.

## From a quick question to a project

Continue the conversation in the larger panel. Keep files beside the chat, inspect changes and follow what each agent is doing. Slime shows when Charles is working or waiting for you.

![Workspace with a conversation and project tools](docs/images/workspace-chat.png)

- **Cross-provider subagents** can review different files in parallel or pass their findings to the next agent. Connect your own accounts for Codex, Claude, Antigravity, Cursor, GitHub Copilot, EVREN or Abacus AI. Model availability and limits depend on each provider.
- **AI Extensions** give a chat access to symbol search, project maps, library documentation, visual UI checks and automated verification. Choose defaults in Settings and adjust them for each conversation.
- **Mail and WhatsApp notifications** appear below the island. Review important mail, preview a message or open the conversation. Configure accounts in [Settings → Services](docs/PLUGINS-SETUP.md).

## Install and update

Windows 10 or 11 x64 · About 3 GB free · No administrator account required.

1. Download **CharlesSetup.exe** from [Releases](https://github.com/ardadgnyt/ProjectCharles/releases/latest). The installer is unsigned. Compare its SHA-256 with the published checksum before opening it.
2. Choose your installation folder. Open **Settings → AI Models** to sign in to a provider. Local tools such as the file shelf work without an AI account.
3. For updates from v0.8.2 onward, use **Settings → General → Updates**. Older installations can run the latest setup.

## Your data and privacy

Charles stores chats and preferences locally in `%APPDATA%\Charles`. AI requests go to the provider you choose. Expanding the player sends the track and artist to [LRCLIB](https://lrclib.net/docs) for timed lyrics when enabled. You can turn this off in **General → Island Settings**.

<details>
<summary>Optional modules and developer resources</summary>

## Modules

Install [Study with Charles or FRP](https://github.com/ardadgnyt/ProjectCharles/releases#release-Modules) in **Settings → Modules**. See the [module guide](docs/MODULES.md) to build your own.

![Optional modules](docs/images/modules.png)

[Developer guide](DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Updates](docs/UPDATES.md)

## Running from source

The repository holds the source code and the download tools for Charles Download
(`tools/download/`: yt-dlp and FFmpeg, see `licenses/download/`). `node_modules/`, `dist/`, the
speech models and the other helper tools are created or downloaded on your machine. You need
[Node.js](https://nodejs.org) 22 or newer.

```cmd
git clone https://github.com/ardadgnyt/ProjectCharles.git
cd ProjectCharles
npm ci
npm run setup
npm run build
npm start
```

| Command | Purpose |
| --- | --- |
| `npm run setup:voice` | Optional: whisper.cpp and the speech model (~500 MB) |
| `npm test` | Automated tests |
| `npm run dev` | Build the interface and start Electron |
| `python scripts/setup-pack.py <folder>` | `CharlesSetup.exe` + `.sha256` |
| `npm run release:pack` | `charles-update-<version>.zip` + `.sha256` for in-place updates |

The Antigravity and Cursor sign-in helpers come with the release package. Abacus AI
uses its own `abacusai` command line tool
([setup page](https://abacus.ai/help/abacusai-desktop/cli-installation)).

</details>

## Credits

- Charles’s design is inspired by **Charles** from the *Epic Minequest* series on
  [Sam Green’s YouTube channel](https://www.youtube.com/@SamGreen). Project Charles is a
  fan-inspired, independent project, not affiliated with or endorsed by Sam Green.

## License

Copyright © 2026 **HzPederPan**.

The source code is licensed under **GNU GPL v3 or later**. You may use, modify
and redistribute it under that license, including commercially. The in-place
update package (`charles-update-<version>.zip`) includes the Charles source
(`app/`, `src/`), tests and build scripts; the installer (`CharlesSetup.exe`)
carries `app/` and the built interface without `src/`, `test/` and `scripts/`.
The complete source of every published version is in this public repository,
<https://github.com/ardadgnyt/ProjectCharles>, under the release of the same
version. Third-party
components retain their notices. Artwork and names are described separately in
[LICENSE-ASSETS.md](LICENSE-ASSETS.md). See also [LICENSE](LICENSE) and
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Charles is an independent project. It is not affiliated with OpenAI, Anthropic, Google,
Cursor, Abacus AI or WhatsApp.
