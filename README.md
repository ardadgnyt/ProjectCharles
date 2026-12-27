<p align="center">
  <img src="docs/images/banner.png" width="100%" alt="Project Charles, a Windows desktop companion, with seven Slimes in different colours and accessories">
</p>

<p align="center">
  <a href="https://github.com/ardadgnyt/ProjectCharles/releases/tag/v1.3.3-stable" aria-label="v1.3.3 Stable" title="v1.3.3 Stable"><img alt="v1.3.3 Stable" src="https://img.shields.io/badge/version-v1.3.3%20stable-b9da78?style=flat-square"></a>
  <img alt="Windows 10 and 11, 64-bit" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-88c8ef?style=flat-square">
  <a href="LICENSE" aria-label="GPL v3 or later" title="GPL v3 or later"><img alt="GPL v3 or later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-f3c796?style=flat-square"></a>
</p>

<p align="center">
  <strong>Ask a question, send a file to your phone or change the music without leaving your window.</strong><br>
  Start in the dynamic island. Expand your chat into a workspace where multiple AI providers can work together.
</p>

<p align="center">
  <a href="#download"><strong>Download for Windows</strong></a> ·
  <a href="#features">Features</a> ·
  <a href="#modules">Modules</a> ·
  <a href="docs/USER-GUIDE.md">User guide</a>
</p>

![The dynamic island with voice chat, Slime, Spotify, files and tools](docs/images/island.png)

<!-- Demo GIF placeholder: add docs/images/demo.gif (under 10 MB) recorded as described in docs/DEMO-RECORDING.md, then replace this comment with:
<p align="center"><img src="docs/images/demo.gif" width="100%" alt="Charles answering from the dynamic island, then expanding into the panel"></p>
-->

<sub>Recording a short demo? Follow the [demo recording guide](docs/DEMO-RECORDING.md).</sub>

## Download

**Windows 10 or 11, 64-bit** · No administrator rights required

| Windows x64 | Package | Checksum |
| --- | --- | --- |
| **First installation** | [Setup ZIP](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.3.3-stable/charles-setup-1.3.3.zip) | [SHA-256](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.3.3-stable/charles-setup-1.3.3.zip.sha256) |
| **Existing installation** | [Update ZIP](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.3.3-stable/charles-update-1.3.3.zip) | [SHA-256](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.3.3-stable/charles-update-1.3.3.zip.sha256) |

For a first install, verify the setup ZIP, extract it and run **CharlesSetup.exe**. The installer is currently unsigned; see [Kaspersky scan results](#kaspersky-scan-results) and [code signing details](docs/SIGNING.md). The archive includes the executable’s own checksum.

Already using v0.8.2 or later? Choose **Settings → General → Updates**. Charles handles the ZIP for you.

**Disk space** depends on what you add. Large parts are optional and downloaded only when you need them:

| Part | Size |
| --- | --- |
| Speech recognition and built-in voices | about 720 MB |
| Local model runtime (llama.cpp) | about 31 MB, with the first local model |
| Each local model | 2.7–42.5 GB, plus up to 0.8 GB for image input where a model offers it; Charles keeps 2 GB of the drive free |
| Each AI extension | up to 200 MB |

The **Optional components** card in Settings shows what each part occupies on your disk and lets you remove the ones you no longer use.

<details>
<summary>Winget and Scoop (not yet published)</summary>

These commands work only once the manifests are published. Both open the same setup wizard; see [package managers](docs/PACKAGE-MANAGERS.md).

```cmd
winget install --id HzPederPan.Charles -e
scoop install <bucket>/charles
```

</details>

[Installation in six languages](docs/INSTALL.md) · [All releases](https://github.com/ardadgnyt/ProjectCharles/releases) · [Changelog](CHANGELOG.md)

## Features

Select a feature for instructions and screenshots.

### Island and desktop

- **[Dynamic island](docs/FEATURES.md#feature-island)** — Reach chat, music, files and tools from the top of the screen.
- **[Slime](docs/FEATURES.md#feature-slime)** — Watch your companion read, code, search and react to the mouse.
- **[Read a window](docs/FEATURES.md#feature-drop)** — Drop Slime over a document, browser or email to ask about its contents.
- **[Panel home](docs/FEATURES.md#feature-home)** — Arrange 16 cards around a single message box.
- **[Global shortcuts](docs/FEATURES.md#feature-keys)** — Open Charles or start dictation from another app.
- **[Preferences](docs/FEATURES.md#feature-settings)** — Choose one of six interface languages, sounds and startup behavior.
- **[Optional components](docs/FEATURES.md#feature-settings)** — See how much disk space each optional download uses, fetch it when needed and remove it again.
- **[Encrypted backup and Drive sync](docs/FEATURES.md#feature-google)** — Keep an encrypted copy of your Charles data and sync it through Google Drive.

### AI and projects

- **[AI connections and usage](docs/FEATURES.md#feature-models)** — Switch between Codex, Claude, Antigravity, Cursor, Abacus AI, EVREN and GitHub Copilot.
- **[Local models](docs/FEATURES.md#feature-local)** — Download a model and run it on your PC with llama.cpp.
- **[Chats, branches and history](docs/FEATURES.md#feature-chats)** — Ask a side question, fork an answer or link an earlier chat with @.
- **[Projects and access](docs/FEATURES.md#feature-projects)** — Group chats, instructions and working folders for a project.
- **[Operation steps](docs/FEATURES.md#feature-steps)** — Expand commands, copy the code and see which image the model inspected. Subagent steps appear in the same view.
- **[Image inspection](docs/FEATURES.md#feature-inspection)** — See the image under its inspection step as soon as Charles receives it.
- **[Interactive previews](docs/FEATURES.md#feature-interactive)** — Try sliders, charts and small designs beside the terminal.
- **[Cross-provider subagents](docs/FEATURES.md#feature-agents)** — Give up to six tasks to different models and follow their progress.
- **[Subagent teams](docs/FEATURES.md#feature-agents)** — Build teams in the Subagents tab (with lead and subagent effort lists determined by the selected provider's model), let the lead delegate automatically via `run_subagents` without extra per-message prompts when encouragement is enabled in Settings or on the team, choose the Charles provider in the model picker and watch provider-native subagents in the panel. Provider and session rules still apply. Some sessions require an explicit delegation request.
- **[Git worktrees](docs/FEATURES.md#feature-worktrees)** — Separate concurrent edits in Git projects.
- **[Shadow Checkpoints](docs/FEATURES.md#feature-worktrees)** — Restore earlier file states in folders that are not Git repositories.
- **[Agent messages and images](docs/FEATURES.md#feature-sharing)** — Pass a screenshot or finding to the lead or another task.
- **[Second opinions](docs/FEATURES.md#feature-review)** — Request an independent read-only check.
- **[Model handover](docs/FEATURES.md#feature-handoff)** — Continue a job when the current provider runs low on quota. Each chat warns once when quota runs low and again at 3 %.
- **[AI extensions](docs/FEATURES.md#feature-extensions)** — Trace symbols, map code, build knowledge graphs, shorten logs and check builds or page layouts. Enabled extensions can also be used on their own.
- **[MCP servers](docs/FEATURES.md#feature-mcp)** — Connect external stdio or HTTP MCP servers with per-tool permissions, approval cards and local statistics.
- **[CLI-Anything](docs/FEATURES.md#feature-cli)** — Find installed desktop automation tools and prepare command suggestions.
- **[Web access and research](docs/FEATURES.md#feature-web)** — Let the selected AI search for current information.
- **[Image and video creation](docs/FEATURES.md#feature-video)** — Ask for an illustration or render up to six scenes into an MP4.

### Files and utilities

- **[Files](docs/FEATURES.md#feature-files)** — Choose conversion, nearby transfer or a temporary shelf.
- **[File shelf](docs/FEATURES.md#feature-shelf)** — Collect files and screenshots to drag into another application.
- **[Local conversion](docs/FEATURES.md#feature-convert)** — Convert documents, scans, images, audio and video.
- **[Nearby sharing](docs/FEATURES.md#feature-nearby)** — Transfer files with Quick Share or LocalSend.
- **[Download Manager](docs/FEATURES.md#feature-downloads)** — Save a file, select video quality or set a clip range.
- **[Clipboard](docs/FEATURES.md#feature-clipboard)** — Reuse copied text, images and files.
- **[Scientific calculator](docs/FEATURES.md#feature-calculator)** — Evaluate formulas and reuse earlier calculations.
- **[Color picker](docs/FEATURES.md#feature-colors)** — Sample any screen color as HEX, RGB or HSL.
- **[Focus timer and stopwatch](docs/FEATURES.md#feature-timer)** — Alternate focused work with breaks or time a task.
- **[System monitor](docs/FEATURES.md#feature-monitor)** — Track CPU, GPU and memory use.
- **[Weekly summary](docs/FEATURES.md#feature-usage)** — Review screen time, frequent apps and AI activity.

### Voice and connected services

- **[Voice assistant](docs/FEATURES.md#feature-voice)** — Use Hey Charles for media, local commands, reminders and AI questions.
- **[Dictation](docs/FEATURES.md#feature-dictation)** — Speak into the composer or type by voice in another app.
- **[Spotify and volume](docs/FEATURES.md#feature-spotify)** — Control playback, follow synced lyrics and adjust system volume.
- **[Weather](docs/FEATURES.md#feature-weather)** — See the hourly forecast and the next few days.
- **[Calendar](docs/FEATURES.md#feature-calendar)** — View the month and today’s appointments.
- **[Reminders](docs/FEATURES.md#feature-reminders)** — Add a task from the island and check it off when done.
- **[Google services](docs/FEATURES.md#feature-google)** — Read Gmail, search Drive and manage calendar connections.
- **[Email](docs/FEATURES.md#feature-mail)** — Read important email and ask about it in chat.
- **[Notifications and WhatsApp](docs/FEATURES.md#feature-alerts)** — Open **Island → Tools → WhatsApp** using the same GOWA QR session from **Settings → Services → WhatsApp** (no separate window or new QR scan). Click a notification row or its right arrow to read recent messages and reply inside the card. The reply arrow opens quick replies. Use the diagonal arrows to open the selected chat in the full island panel. In the tool, switch between compact and expanded views for voice messages, attachments, camera, contacts, polls, emoji, clickable web links, reactions and local favorites. Paste a photo with **Ctrl+V** to preview it, add a caption or remove it before sending. Documents show their filenames. Videos show a preview picture in chats, the media gallery and notification cards. Play videos with sound and seek controls from a chat, the media gallery or a notification card. Right-click a photo to copy it or choose **Save image as**. Use **Save as** for videos, documents, audio and voice messages. Right-click your own or incoming messages to see available actions, including reply, copy, forward, pin, edit and delete. Select the chat header to view a contact or group. **Media, links, and docs** appears above the group members. Charles loads photo and video previews as you scroll through synced media. Older photos and videos may be unavailable if WhatsApp no longer supplies the file. For communities, GOWA supplies the available parent and linked groups. Group permissions determine who can edit the name or description, add or remove members, manage admins and reset invitation links. GOWA executes actions while pin display states and received timestamps stay in session memory. Chats update live and use the last message time. Voice notes show a waveform computed from the recording. The sticker picker includes downloads from synced chat history. The expanded toolbar has four buttons in order — back, refresh, collapse, and a separate **Open in WhatsApp app** button (opens the desktop app, or WhatsApp Web in your browser if unavailable). Outgoing messages show a clock while pending, a single gray tick on GOWA server acknowledgement, double gray ticks on delivery, double blue ticks on read receipts, and a blue microphone when voice messages are played. In group chats, status ticks match WhatsApp's official rule: a single gray tick on server acknowledgement, double gray ticks only when delivered to every participant, double blue ticks only when every participant has read the message, and a blue microphone only when every participant has played a voice message (read and played are separate; incomplete or uncertain participant data or delivery receipts stay at most a single gray tick). Voice/video calls, GIPHY, and Clear Chat are not supported; GOWA is unofficial and carries an account restriction risk.
- **[Home Assistant](docs/FEATURES.md#feature-smart)** — Check sensors and control lights, plugs, curtains or climate.

## Modules

Choose a [module ZIP](https://github.com/ardadgnyt/ProjectCharles/releases/tag/Modules) in **Settings → Modules → Load module**. Review the requested permissions before installing. [Build a module](docs/MODULES.md).

| FRP Atlas | FRP | Study with Charles |
|:---:|:---:|:---:|
| [![Open atlas screenshot](docs/images/module-atlas.png)](docs/images/module-atlas.png) | [![Open frp screenshot](docs/images/module-frp.png)](docs/images/module-frp.png) | [![Open study screenshot](docs/images/module-study.png)](docs/images/module-study.png) |

- **[FRP Atlas](docs/FEATURES.md#feature-atlas)** — Draw a fantasy map or explore the Kingdom of Voltuk.
- **[FRP](docs/FEATURES.md#feature-frp)** — Plan campaigns and organize characters and lore.
- **[Study with Charles](docs/FEATURES.md#feature-study)** — Review course material and track exams.

<details>
<summary>Panel, operation steps and interactive previews</summary>

![Panel home](docs/images/workspace.png)

![Operation steps and interactive sensor dashboard](docs/images/artifacts.png)

</details>

<details>
<summary>WhatsApp in the island and notification cards</summary>

![Read and reply in the notification card](docs/images/whatsapp-notification.png)

![WhatsApp expanded dual-pane panel in the island](docs/images/whatsapp-island.png)

![WhatsApp compact conversation view in the island](docs/images/whatsapp-compact.png)

![Right-click menu for your own message](docs/images/whatsapp-message-menu.png)

![Copy or save a WhatsApp photo](docs/images/whatsapp-image-menu.png)

![Preview a pasted image and add a caption](docs/images/whatsapp-photo-draft.png) ![Video playback in a compact conversation](docs/images/whatsapp-video.png)

</details>

<sub>Tour screenshots use sample data and simulated agent activity. See the [illustrated guide](docs/FEATURES.md) for individual tools.</sub>

## Privacy and resources

Charles stores chats, settings and Windows-encrypted (DPAPI) account keys in `%APPDATA%\Charles`. AI tasks go to the providers you use, including those you involve as subagents, and turns carrying external content (such as emails or dropped window text) run without file tools or web search. With synced lyrics enabled, opening the player sends the track title and artist to [LRCLIB](https://lrclib.net/docs). You can disable this in **Settings → General → Island Settings**.

[Privacy policy](docs/PRIVACY.md) · [User guide](docs/USER-GUIDE.md) · [Service connections](docs/PLUGINS-SETUP.md) · [Data and reset](docs/USER-GUIDE.md#data-updates-and-reset) · [Troubleshooting](docs/USER-GUIDE.md#troubleshooting)

## Kaspersky scan results

See the [scan report and SHA-256 checksums for v1.3.3](https://github.com/ardadgnyt/ProjectCharles/blob/main/docs/SCAN-v1.3.3.md). The installer is unsigned. A local scan cannot verify publisher identity or guarantee safety.

<details>
<summary><strong>Developer resources and source setup</strong></summary>

[Developer guide](DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Update format](docs/UPDATES.md) · [Releasing](docs/RELEASING.md)

### Running from source

The repository holds the source code and the bundled media tools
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
| `npm run setup:voice` | Optional: CPU whisper.cpp, Silero VAD, and Built-in Piper TTS voices (~720 MB) |
| `npm run setup:download` | Optional: refresh pinned `yt-dlp.exe` and `ffmpeg.exe` in `tools/download/` |
| `npm test` | Automated tests |
| `npm run dev` | Build the interface and start Electron |
| `python scripts/setup-zip.py <folder>` | Setup ZIP + SHA-256 (Python 3.11+) |
| `npm run release:pack` | `charles-update-<version>.zip` + `.sha256` for in-place updates |

The Antigravity and Cursor sign-in helpers come with the release package. Abacus AI
uses its own `abacusai` command line tool
([setup page](https://abacus.ai/help/abacusai-desktop/cli-installation)), and GitHub Copilot
uses the official Copilot CLI, standalone or via VS Code
([Copilot CLI docs](https://docs.github.com/copilot/how-tos/copilot-cli)).

</details>

<details>
<summary><strong>Credits and license</strong></summary>

### Credits

- Charles’s design is inspired by **Charles** from the *Epic Minequest* series on
  [Sam Green’s YouTube channel](https://www.youtube.com/@SamGreen). Project Charles is a
  fan-inspired, independent project, not affiliated with or endorsed by Sam Green.

### License

Copyright © 2026 **HzPederPan**.

The source code is licensed under **GNU GPL v3 or later**. You may use, modify
and redistribute it under that license, including commercially. The in-place
update package (`charles-update-<version>.zip`) includes the Charles source
(`app/`, `src/`), tests and build scripts. The installer (`CharlesSetup.exe`)
carries `app/` and the built interface without `src/`, `test/` and `scripts/`.
The complete source of every published version is in this public repository,
<https://github.com/ardadgnyt/ProjectCharles>, under the release of the same
version. Third-party
components retain their notices. Artwork and names are described separately in
[LICENSE-ASSETS.md](LICENSE-ASSETS.md). See also [LICENSE](LICENSE) and
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Charles is an independent project. It is not affiliated with OpenAI, Anthropic, Google,
Microsoft, GitHub, Cursor, Abacus AI, EVREN, Spotify or WhatsApp.

</details>
