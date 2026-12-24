<p align="center">
  <img src="docs/images/banner.png" width="100%" alt="Project Charles, a Windows desktop companion, with seven Slimes in different colours and accessories">
</p>

<p align="center">
  <a href="https://github.com/ardadgnyt/ProjectCharles/releases/tag/v1.2.4-stable" aria-label="v1.2.4 Stable" title="v1.2.4 Stable"><img alt="v1.2.4 Stable" src="https://img.shields.io/badge/version-v1.2.4%20stable-b9da78?style=flat-square"></a>
  <img alt="Windows 10 and 11, 64-bit" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-88c8ef?style=flat-square">
  <a href="LICENSE" aria-label="GPL v3 or later" title="GPL v3 or later"><img alt="GPL v3 or later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-f3c796?style=flat-square"></a>
</p>

<p align="center">
  <strong>Ask a question, send a file to your phone or change the music without leaving your window.</strong><br>
  Start in the dynamic island. Expand your chat into a workspace where multiple AI providers can work together.
</p>

<p align="center">
  <a href="#download"><strong>Download for Windows</strong></a> ·
  <a href="#ai-workspace">AI workspace</a> ·
  <a href="#file-tools">File tools</a> ·
  <a href="#desktop-controls">Desktop controls</a> ·
  <a href="#more-tools">More tools</a> ·
  <a href="#modules">Modules</a> ·
  <a href="docs/USER-GUIDE.md">User guide</a>
</p>

![The dynamic island with voice chat, Slime, Spotify, files and tools](docs/images/island.png)

## Download

**Windows 10 or 11, 64-bit** · Allow 8 GB free for setup · No administrator rights required

| Windows x64 | Package | Checksum |
| --- | --- | --- |
| **First installation** | [Setup ZIP](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.2.4-stable/charles-setup-1.2.4.zip) | [SHA-256](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.2.4-stable/charles-setup-1.2.4.zip.sha256) |
| **Existing installation** | [Update ZIP](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.2.4-stable/charles-update-1.2.4.zip) | [SHA-256](https://github.com/ardadgnyt/ProjectCharles/releases/download/v1.2.4-stable/charles-update-1.2.4.zip.sha256) |

For a first install, verify the setup ZIP, extract it and run **CharlesSetup.exe**. The installer is unsigned. The archive includes the executable’s own checksum.

Already using v0.8.2 or later? Choose **Settings → General → Updates**. Charles handles the ZIP for you.

[Installation in six languages](docs/INSTALL.md) · [All releases](https://github.com/ardadgnyt/ProjectCharles/releases) · [Changelog](CHANGELOG.md)

## Dynamic island

Move the pointer to the top edge to bring Charles into view. Drop a document on **Files**, speak into **Voice chat**, or type a quick question. Slime changes expression as your assistant works, waits for input or finishes.

When you move away, the island folds into a thin strip. Keep the strip visible, show it only on the desktop or hide it completely. [Explore the island](docs/USER-GUIDE.md#the-island)

## AI workspace

### Your day on one page

Open the full panel and the home page puts your music, calendar, reminders, email, smart home and AI usage around one message box. Choose from 16 cards and drag them into the order you want. [Explore the panel](docs/USER-GUIDE.md#the-app-window)

![Panel home page with Spotify, reminders, calendar, weather, email, smart home, AI usage, notes and modules](docs/images/workspace.png)

### From a quick chat to a project

Use the panel to keep related chats, files and project instructions together. Ask a side question about one answer, branch the conversation to try another approach or link an earlier chat with **@**.

![Weather lab project with a sensor dashboard conversation and three active subagent cards](docs/images/project-agents.png)

### Cross-provider subagents

Assign a firmware review to Claude, a layout check to Antigravity and test cases to GitHub Copilot. Up to six tasks per run all start at the same time, on any connection, or pass results from one stage to the next in the right-side subagents panel. Codex, Claude, Antigravity, Cursor (Chat mode), EVREN and GitHub Copilot can delegate tasks. Abacus AI can join as a delegated subagent. [How delegation works](docs/USER-GUIDE.md#chatting)

| Access | What a subagent can do |
| --- | --- |
| **Ask for approval** *(or **Approve for me** in Chat mode)* | Read-only within open project or named folders (no file tools in a plain chat without folders) |
| **Approve for me** *(Project mode)* | Read, create and edit files inside the project and authorized named folders (agents that write at the same time are told about each other's tasks) |
| **Full access** | Read, create and edit files directly anywhere your Windows account can reach, **without shell commands** |
| **Second-opinion reviews** *(and read-only tasks)* | Read and report within available permissions |

Subagents never receive shell or terminal command execution, cannot escalate permissions, cannot spawn nested subagents (depth 1) and do not run on turns carrying untrusted external content. Command execution stays with the lead agent when permitted.

### Create a video in chat

Choose **+ → Create video** with any of the seven connections. Describe the scenes and ask for a landscape or portrait clip. The selected model plans and illustrates up to six scenes. Charles renders the MP4 locally with FFmpeg and can narrate it with the built-in Turkish or English Piper voice. Play it in chat or save a copy (clips in temporary chats are discarded on exit).

For generative video, select **Gemini Omni · API** with Gemini in a regular, text-only chat. This separate option asks for confirmation before using the Google API key saved in **Settings → Voice Assistant**. [Google API model access](https://aistudio.google.com/docs/omni) and billing are separate from Antigravity sign-in.

### Run local models on your PC

Search 18 community builds in **Settings → AI Models → Uncensored local models**. Check the memory estimate for your PC, then choose **Download**. Models run locally through llama.cpp. Some require a separate Qwen3.5 4B download for images, AI Extensions or subagents. [Models and requirements](docs/USER-GUIDE.md#models-on-this-computer)

### Hand work to another AI

When an allowance runs low, press **Hand over the work** on the notice. The current AI writes down your requests, the finished steps and what is left. The text lands in the message box, ready for another model.

### Control desktop tools with CLI-Anything

Enable **Settings → AI Extensions → CLI-Anything**. Charles discovers installed Windows [CLI-Anything](https://github.com/HKUDS/CLI-Anything) executables on `PATH` (`cli-anything-*.exe` and `cli-hub.exe`) without installing packages automatically. Agents can prepare a new harness from application source, including a JSON interface, usage guide and tests. Only the full-access lead agent can execute commands. Subagents can inspect the catalog, prepare files when permitted and return command suggestions. Connections without a tool bridge use the catalog in their instructions and available native tools.


<table>
<tr>
<td width="50%" valign="top">
<h4>Seven AI providers</h4>
<a href="docs/images/ai-usage.png" aria-label="Illustrative usage rings for all seven providers, including simulated Abacus AI and GitHub Copilot values" title="Illustrative usage rings for all seven providers, including simulated Abacus AI and GitHub Copilot values"><img src="docs/images/ai-usage.png" width="100%" alt="Illustrative usage rings for all seven providers, including simulated Abacus AI and GitHub Copilot values"></a>
<p>Connect your own accounts for Codex, Claude, Antigravity, Cursor, Abacus AI, EVREN and GitHub Copilot. Switch models in the message box and check available usage limits in the island.</p>
<em>Sample percentages only. Abacus AI does not report usage limits; GitHub Copilot shows live quota only when exposed by the account’s data source.</em>
</td>
<td width="50%" valign="top">
<h4>AI Extensions</h4>
<a href="docs/images/ai-extensions.png" aria-label="AI Extensions settings showing presets, the project code map and command log options" title="AI Extensions settings showing presets, the project code map and command log options"><img src="docs/images/ai-extensions.png" width="100%" alt="AI Extensions settings showing presets, the project code map and command log options"></a>
<p>Give a chat the tools it needs — built-in extensions start turned off with zero token overhead. Trace symbols and references, compact long logs, verify code (with command access) or inspect a page at desktop and mobile widths.</p>
<p>Choose defaults in <strong>Settings → AI Extensions</strong> or toggle ready extensions for a single conversation. <a href="docs/USER-GUIDE.md#new-in-118">Explore the extensions</a></p>
</td>
</tr>
</table>

## File tools

Collect a report, convert it to a PDF and send it to your phone from the same island. The file shelf and converter work without an AI account.

![Files open in the island with buttons to convert a file, send it or keep it on the shelf](docs/images/files.png)

<table>
<tr>
<td width="50%" valign="top">
<h4>Nearby sharing</h4>
<a href="docs/images/nearby-sharing.png" aria-label="A weather station image ready to send to a nearby phone or laptop" title="A weather station image ready to send to a nearby phone or laptop"><img src="docs/images/nearby-sharing.png" width="100%" alt="A weather station image ready to send to a nearby phone or laptop"></a>
<p>Send files to Android with Quick Share or to Apple devices with LocalSend. Review incoming files before accepting them. <a href="docs/SHARING.md">Sharing guide</a></p>
</td>
<td width="50%" valign="top">
<h4>File shelf</h4>
<a href="docs/images/file-shelf.png" aria-label="A slide deck, a PDF and meeting notes collected on the shelf" title="A slide deck, a PDF and meeting notes collected on the shelf"><img src="docs/images/file-shelf.png" width="100%" alt="A slide deck, a PDF and meeting notes collected on the shelf"></a>
<p>Gather files from several folders, paste a screenshot and drag the whole set into an email or another app when you’re ready.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<h4>File converter</h4>
<a href="docs/images/converter.png" aria-label="Output choices for a PDF, including editable documents, images and searchable text" title="Output choices for a PDF, including editable documents, images and searchable text"><img src="docs/images/converter.png" width="100%" alt="Output choices for a PDF, including editable documents, images and searchable text"></a>
<p>Convert documents, images, audio and video locally. Turn a scan into searchable text or export slides as images while keeping the originals. <a href="docs/USER-GUIDE.md#converting-files">Supported formats</a></p>
</td>
<td width="50%" valign="top">
<h4>Download Manager</h4>
<a href="docs/images/download-manager.png" aria-label="Download Manager with MP4, MP3, quality, clip times and an active download" title="Download Manager with MP4, MP3, quality, clip times and an active download"><img src="docs/images/download-manager.png" width="100%" alt="Download Manager with MP4, MP3, quality, clip times and an active download"></a>
<p>Save a file from a link, extract MP3 audio or choose a video quality. Need just the first 30 seconds? Set the clip range before downloading. <a href="docs/USER-GUIDE.md#download-with-charles">Download guide</a></p>
</td>
</tr>
</table>

## Desktop controls

### Spotify

Open the Spotify card to follow synced lyrics, scrub through a track, skip songs or revisit recent tracks. The vertical slider controls **Windows master volume**, even when Spotify is closed.

![Expanded Spotify card with album artwork, playback controls, timed lyrics and the Windows volume slider](docs/images/spotify.png)

### Voice assistant

![The island listening during a voice conversation, with a live audio meter](docs/images/voice-chat.png)

Say **“Hey Charles”** to run offline Turkish and English commands (Spotify, media, volume, browser/sites, desktop apps, built-in Charles tools and reminders) or ask your chosen AI (**Claude**, **Codex** or **Antigravity**). You can also dictate locally in the message box or enable push-to-talk dictation in **Settings → Shortcuts** to type into any app. Local CPU Whisper with Silero VAD keeps microphone audio on your PC, and confirmations follow your Access mode (hands-free under **Full access**). Choose **Built-in Piper TTS** (bundled offline Turkish and English neural voices), **Microsoft William Multilingual** (official Azure AI Speech for both Turkish and English; **Get the key with Charles** guides you through the free key), or **Google TTS** (**Fenrir** default) in **Settings → Voice Assistant** — if cloud quota runs out or you’re offline, Charles automatically falls back to **Built-in Piper TTS**, and private content can be read locally only. [Voice setup](docs/USER-GUIDE.md#voice)

<table>
<tr>
<td width="50%" valign="top">
<h4>Email and WhatsApp</h4>
<a href="docs/images/notifications.png" aria-label="A WhatsApp message and a Gmail schedule change below the island" title="A WhatsApp message and a Gmail schedule change below the island"><img src="docs/images/notifications.png" width="100%" alt="A WhatsApp message and a Gmail schedule change below the island"></a>
<p>Preview messages as you work. Reply to a WhatsApp message from its card or ask Charles to explain an important email. <a href="docs/PLUGINS-SETUP.md#notifications">Choose notifications</a></p>
</td>
<td width="50%" valign="top">
<h4>Smart home</h4>
<a href="docs/images/tool-home-assistant.png" aria-label="Home Assistant controls for lights, plugs, curtains, climate and a temperature sensor" title="Home Assistant controls for lights, plugs, curtains, climate and a temperature sensor"><img src="docs/images/tool-home-assistant.png" width="100%" alt="Home Assistant controls for lights, plugs, curtains, climate and a temperature sensor"></a>
<p>Connect Home Assistant to switch on a desk lamp, close the curtains or check the room temperature from the island. <a href="docs/PLUGINS-SETUP.md#home-assistant">Connect your home</a></p>
</td>
</tr>
</table>

## More tools

Open **Tools** in the island for the small jobs that usually need a separate app. Your modules are there too.

![Tools menu with clipboard, downloads, calculator, color picker, timer, reminders, calendar, emails, usage summary, smart home, system monitor and modules](docs/images/tools.png)

<table>
<tr>
<td width="50%" valign="top">
<h4>Clipboard</h4>
<a href="docs/images/tool-clipboard.png" aria-label="Clipboard history with an image, text and copied files" title="Clipboard history with an image, text and copied files"><img src="docs/images/tool-clipboard.png" width="100%" alt="Clipboard history with an image, text and copied files"></a>
<p>Find the text, image or files you copied earlier. Pin what you want to keep at hand. The list is cleared when you quit Charles. <a href="docs/USER-GUIDE.md#clipboard">Clipboard guide</a></p>
</td>
<td width="50%" valign="top">
<h4>Scientific calculator</h4>
<a href="docs/images/calculator.png" aria-label="Scientific calculator with variables, roots and earlier results" title="Scientific calculator with variables, roots and earlier results"><img src="docs/images/calculator.png" width="100%" alt="Scientific calculator with variables, roots and earlier results"></a>
<p>Type a formula, store a variable and click an earlier calculation to edit it. The calculator opens in its own window. <a href="docs/USER-GUIDE.md#new-in-117">Example formulas</a></p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<h4>Color picker</h4>
<a href="docs/images/tool-colors.png" aria-label="Color picker with shades, recent colors and HEX, RGB and HSL values" title="Color picker with shades, recent colors and HEX, RGB and HSL values"><img src="docs/images/tool-colors.png" width="100%" alt="Color picker with shades, recent colors and HEX, RGB and HSL values"></a>
<p>Pick a color from anywhere on your screen and copy it as HEX, RGB or HSL.</p>
</td>
<td width="50%" valign="top">
<h4>Timer</h4>
<a href="docs/images/tool-timer.png" aria-label="Focus timer set to 50 minutes with a 10 minute break" title="Focus timer set to 50 minutes with a 10 minute break"><img src="docs/images/tool-timer.png" width="100%" alt="Focus timer set to 50 minutes with a 10 minute break"></a>
<p>Plan focus sessions with breaks and mute notifications while you work. Countdown and stopwatch are one tab away.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<h4>Calendar</h4>
<a href="docs/images/tool-calendar.png" aria-label="Month calendar with a meeting and a reminder for today" title="Month calendar with a meeting and a reminder for today"><img src="docs/images/tool-calendar.png" width="100%" alt="Month calendar with a meeting and a reminder for today"></a>
<p>See the month and today’s events next to your reminders.</p>
</td>
<td width="50%" valign="top">
<h4>Reminders</h4>
<a href="docs/images/tool-reminders.png" aria-label="Four upcoming reminders with their dates and times" title="Four upcoming reminders with their dates and times"><img src="docs/images/tool-reminders.png" width="100%" alt="Four upcoming reminders with their dates and times"></a>
<p>Add a reminder from the island and tick it off when it’s done.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<h4>Emails</h4>
<a href="docs/images/tool-mail.png" aria-label="Two important emails with a short reason for each" title="Two important emails with a short reason for each"><img src="docs/images/tool-mail.png" width="100%" alt="Two important emails with a short reason for each"></a>
<p>Read why an email matters before you open it. Select one and Charles explains it in a chat.</p>
</td>
<td width="50%" valign="top">
<h4>Weather</h4>
<a href="docs/images/weather.png" aria-label="Current weather, hourly forecast and six-day forecast" title="Current weather, hourly forecast and six-day forecast"><img src="docs/images/weather.png" width="100%" alt="Current weather, hourly forecast and six-day forecast"></a>
<p>Check the next few hours and the days ahead for your city.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<h4>System monitor</h4>
<a href="docs/images/system-monitor.png" aria-label="CPU, GPU and memory charts with current, average and peak values" title="CPU, GPU and memory charts with current, average and peak values"><img src="docs/images/system-monitor.png" width="100%" alt="CPU, GPU and memory charts with current, average and peak values"></a>
<p>Follow CPU, GPU and memory use for the last minute, five minutes or hour. <a href="docs/USER-GUIDE.md#system-monitor">Monitor guide</a></p>
</td>
<td width="50%" valign="top">
<h4>Usage summary</h4>
<a href="docs/images/tool-usage.png" aria-label="Weekly summary of computer time and AI requests" title="Weekly summary of computer time and AI requests"><img src="docs/images/tool-usage.png" width="100%" alt="Weekly summary of computer time and AI requests"></a>
<p>Look back on your week with time at the computer, AI requests and your most used apps.</p>
</td>
</tr>
</table>

<sub>Tour screenshots use sample accounts, conversations, media and device data. Agent activity is simulated. The Download Manager, Clipboard and Weather previews include English labels or units that still appear in Turkish format.</sub>

## Privacy and resources

Charles stores chats, settings and Windows-encrypted (DPAPI) account keys in `%APPDATA%\Charles`. AI tasks go to the providers you use, including those you involve as subagents, and turns carrying external content (such as emails or dropped window text) run without file tools or web search. With synced lyrics enabled, opening the player sends the track title and artist to [LRCLIB](https://lrclib.net/docs). You can disable this in **Settings → General → Island Settings**.

[User guide](docs/USER-GUIDE.md) · [Service connections](docs/PLUGINS-SETUP.md) · [Data and reset](docs/USER-GUIDE.md#data-updates-and-reset) · [Troubleshooting](docs/USER-GUIDE.md#troubleshooting)

## Modules

Download a ZIP from the [module releases](https://github.com/ardadgnyt/ProjectCharles/releases/tag/Modules), then open **Settings → Modules → Load module** and select it. Modules run in sandboxed windows without direct Node.js, network or ungranted filesystem access, and show their requested permissions before installation.

| Module | What you can do |
| --- | --- |
| **FRP Atlas** | Draw an offline fantasy map, generate a world or edit the sample Kingdom of Voltuk. |
| **FRP** | Build worlds, organize lore and run campaigns with Charles. |
| **Study with Charles** | Review course material and keep track of exams and reminders. |

![Study with Charles and FRP module windows](docs/images/modules.png)

[Build your own module](docs/MODULES.md) · [Module releases](https://github.com/ardadgnyt/ProjectCharles/releases/tag/Modules)

<details>
<summary><strong>Developer resources and source setup</strong></summary>

[Developer guide](DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Update format](docs/UPDATES.md)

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
