# Charles — User Guide

This guide covers Charles **v1.3.3 Stable** on Windows 10/11. For installation, see the
[README](../README.md#download). For the full history of changes, see
[CHANGELOG.md](../CHANGELOG.md) (in English from v0.9.18; older entries are in Turkish).

## WhatsApp in 1.3.3

Link your account in **Settings → Services → WhatsApp**. Click a notification row or its right arrow to read recent messages and reply inside the card. The reply arrow opens quick replies. Use the diagonal arrows to open the selected chat in the full island panel. You can also open **Island → Tools → WhatsApp** and use **Collapse** to switch to a compact panel.

Select the chat header to view a contact or group. **Media, links, and docs** appears above the group members. Charles reads the synced history without automatically downloading files. For communities, GOWA supplies the available parent and linked groups. Group permissions determine who can edit the name or description, add or remove members, manage admins and reset invitation links. Right-click a message for actions such as reply, forward, pin or delete.

## New in 1.3.0

- **Settings → Subagents & Teams (`Charles` provider)**: configure a default subagent pool, enable proactive delegation encouragement, and create custom multi-model teams with lead agents, subagent roles, team memory, fixed folders, and reference files — selectable under the **Charles** group in the model picker. A team can inherit the global delegation preference or switch it on or off. The provider decides when an agent may start. Some Codex sessions require an explicit request in your message or applicable project instructions. In Chat mode, a team’s fixed folder can differ from the session’s working directory.
- **Provider-native subagents & unified step timeline**: built-in subagents launched by providers appear in the Subagents panel alongside `charles_subagents`, and subagent detail views use the same operation timeline as the main chat.
- **Subagent command execution under Full Access**: write-capable subagents running under **Full Access** (including Git worktree copies) can execute code/test/build commands across providers while read-only reviews and `Ask`/`Auto` modes stay command-free.
- **Shadow Checkpoints**: automatically snapshots files modified outside Git repositories so any step can be previewed and restored from the operation timeline, with auto-prune and manual clear under **Settings → Access**.
- **Encrypted profile backup & Google Drive sync**: client-side `scrypt` + `AES-256-GCM` encrypted backup/restore via Google Drive or local files under **Settings → Account**, with conflict detection and missing-path warnings across PCs.
- **Optional components, per-chat quota alerts & packaging**: view/manage optional downloads under **Settings → General**, get per-chat low-quota alerts with a 3 % follow-up, and use CI signing (`SIGNED-FOOTER-V1`) + Winget/Scoop manifest automation.

## New in 1.2.6

- **Settings → MCP Servers**: connect local `stdio` executables or remote `Streamable HTTP` MCP servers once in Charles and use approved tools across supported AI connections.
- **Dynamic tool selection**: replaces the fixed 4-tool cutoff with budget-aware **Auto**, **Direct**, and **Search-based** modes, keeping subagent tools protected while exposing the most relevant tools directly and leaving remaining permitted tools discoverable on demand.
- **Per-tool permissions and approval cards**: choose **Block**, **Ask every time**, **Allow for this session**, or **Always allow** in **Settings → MCP Servers** (and **Allow in this project** on live chat approval cards), with approval cards showing the requesting agent, provider, source server, side-effect class, and redacted arguments.
- **Independent internal MCP services & local statistics**: splits subagents, code analysis, web/docs, project memory, and external MCP into separate lifecycle services, and adds local-only per-server, per-provider, and per-tool call statistics under **Settings → MCP Servers → Statistics**.
- **EVREN reliability**: recovers from transient empty SSE responses and reasoning token-limit exhaustion, and avoids duplicate streamed tool-call arguments.

## New in 1.2.5

- In the island or panel, expand [Steps](FEATURES.md#feature-steps) to copy a command or view its output. [Picture viewed](FEATURES.md#feature-inspection) shows what the model opened. A preview is an image a tool returned.
- Ask for a [self-contained interactive document](FEATURES.md#feature-interactive) to open a preview next to Terminal.
- Use [worktrees](FEATURES.md#feature-worktrees) and [agent messages and images](FEATURES.md#feature-sharing) for coordinated project work.
- Both [Google connections](FEATURES.md#feature-google) show their own status and actions.
- Browse the [illustrated feature guide](FEATURES.md) and [module gallery](../README.md#modules).

## New in 1.2.4

- **Settings → AI Models → Uncensored local models**: press **Download** next to a model to run it on this computer. See [Models on this computer](#models-on-this-computer).
- **Settings → Access → Internet access for the AIs**: lets the chosen AI search the web and read pages for any message you write. See [Internet access](#internet-access).
- **Hand over the work** on the low-usage notice puts a ready prompt in the message box: your requests, what is done and what is left. Pick another model and send it.
- Select **+ → Video oluştur**. Describe the subject, length and language. Specify vertical framing or a silent clip if needed. The selected AI connection creates the storyboard. Charles renders up to six illustrated scenes on this computer with FFmpeg and local Piper voices (Turkish or English). Play the result in the chat or save a copy as MP4. Temporary chat clips are discarded on normal exit.
- With Gemini selected, **Gemini Omni · API** sends a text-only brief to Google after confirmation. It uses the Google API key saved in Voice Assistant. Model availability and billing depend on your Google API project. Antigravity sign-in alone does not supply an API key.
- Enable **Settings → AI Eklentileri → CLI-Anything** to discover Windows cli-anything-* executables on PATH and build a new harness from source. Ask for the app by name. Full access is required to run a harness. Child agents can inspect the catalog, prepare files when permitted and return command suggestions. No packages are installed automatically.

## New in 1.2.3

- **Local-first Voice Assistant (`Settings → Voice Assistant`):** Replaces Gemini Live. Local CPU Whisper transcribes your voice on your PC, runs Turkish and English desktop/media/Charles commands offline, and sends AI requests only to the connected account you select (**Claude**, **Codex**, or **Antigravity**).
- **Speech engines & privacy:** Choose **Built-in Piper TTS** (bundled offline neural voices for Turkish and English), **Microsoft William Multilingual** (official Azure AI Speech for both Turkish and English), or **Google TTS** (default voice **Fenrir**). If cloud quota runs out or you’re offline, Charles automatically falls back to **Built-in Piper TTS**. Approvals follow your Access mode (hands-free under **Full Access**), and **Read this reply on this PC** reads private replies locally with Piper. Existing encrypted Gemini Live keys are never auto-enabled; migrate or delete them in **Settings → Voice Assistant**.
- **Live usage notices:** The low-usage notice keeps showing your current remaining allowance and changes to **Renewed** when the window resets.
- **Extra instructions & writable subagents:** Extra instructions work cleanly across Claude, Antigravity, EVREN, Cursor, Copilot, and Abacus without false stopped-response notices. Subagents can now read and edit authorized files directly (without shell access) under Automatic (project) or Full Access, while second-opinion reviews stay read-only.

## New in 1.2.2

- Local Whisper runs on the CPU for Hey Charles, dictation, attachments and file conversion. Models are released after each job. No GPU setup is required.
- **Settings → Performance** keeps Low memory mode. Restart Charles to apply its graphics setting. The separate Low usage switch is gone. Reduced pointer polling and voice meter updates are now standard.

## New in 1.2.1

- **Settings → Plugins → WhatsApp** now offers automatic dismissal after 15 seconds. It is off by default. Replies stay visible while you type.
- **Chat and Gemini Live** can open Charles tools. Try “Hesap makinesini aç”, “Renk seçiciyi aç” or “Takvime yarın saat 14.30’da toplantı ekle”. A calendar request creates one Google Calendar event when connected, or a local reminder otherwise. “Beş dakika sonra su içmeyi hatırlat” creates a local reminder.
- **PDF attachments** include the extracted text. Charles checks every page. It processes scanned pages in batches using local Windows text recognition and attaches page images when needed. Provider context and image limits still apply.

## New in 1.2.0

- **Claude and Antigravity live steps** show intermediate messages alongside tool activity. If a tool runs silently, Charles adds a brief description of the activity.

## New in 1.1.9

Under **General → Island Settings**, turn off **Show the hidden island** to let clicks through. Rest the pointer on the top edge where the strip used to be. The additional desktop option checks just the island display. The **Fast**, **Medium** and **Slow** presets set idle and pointer-away timers to 2/2, 30/5 and 60/15 seconds respectively. Sound settings stay in **Sounds**.

Click the Spotify card or the playing track in the notch. The expanded view follows the Windows media session and controls Spotify's local mixer volume on the default audio device. Click empty space, use the back arrow or press Escape to return. When enabled, LRCLIB receives the song and artist on expansion. Only timed matches are displayed. The last three tracks seen by Charles are stored locally and open a Spotify search when clicked.

## New in 1.1.8

- **AI Extensions (`Settings → AI Extensions`):** 13 built-in tools for token saving (RepoMap, Graphify knowledge graph, Command & Log Compactor, Concise Reply), code quality (Context7 live docs, Symbolic Code Navigation, ast-grep, Plan/Grill-Me & TDD disciplines, Auto Code Verification, Project Decision & Task Ledger), and UI/UX design (Visual UI Inspector, Design System / `DESIGN.md`, shadcn/ui component catalog). All start off with zero overhead; optional external tools download on demand with SHA-256 verification.
- **Per-chat extensions picker:** In panel mode, click the puzzle icon beside `@` in the message box to enable or disable ready extensions for that specific chat.
- **Permissions:** Project tools normally activate when a folder is open. Running project checks requires command access; building or refreshing a Graphify graph runs automatically when write access is available, and querying an existing graph works with read access. Temporary chats skip the project ledger.
- **Services:** The external integrations page (`Gmail`, `Outlook`, `Home Assistant`, `WhatsApp`) is now named **Services** to stay distinct from **AI Extensions**.
- **Smooth panel dragging & Windows 11 Snap Layouts:** Dragging the app window during long streamed replies stays smooth and opens the Windows 11 top-edge Snap Layouts bar reliably.

## New in 1.1.7

- Open a completed answer’s **Branch chat** button to start a separate conversation at that answer. Later turns stay in the original chat.
- **Side question** opens the workspace from the island. The side conversation uses the selected answer and a bounded excerpt of earlier messages. Close its tab or panel to discard it.
- In the workspace, click **@**, then **Link project** or choose individual chats. Folders expand for browsing. The chips beside the model show the links. Click a chip to remove it. Context is limited to excerpts, refreshed when you send a message. The island hides the controls and retains the links.
- **Temporary chat** appears below New chat. Find temporary chats below Recent chats for the rest of the session. Closing the window to the tray leaves Charles running. Move a chat to a project or folder to save it. Export creates a separate file. Temporary conversations stay out of local history, memory updates, search and classification. Files you create or attach and provider records can persist separately.
- In the access settings, **Automatic second opinion** allows the main model to request a read-only review when useful. It requires a main model with subagent tools and can use additional provider quota. When a review starts, check the announcement and the agent card in the workspace.
- Open **Tools → Scientific Calculator**. Enter a formula and press Enter. Use commas between arguments and a period for decimals. Try `x=12`, `sqrt(x^2+5^2)`, `root(3,125)`, `nCr(10,3)` and `sin(30)` in degree mode. Click any previous calculation to edit it. Variables live only in this window.
- Turn on **Windows context menu** in the access settings. Select files in Explorer and choose **With Charles**. Ask stages attachments for a prompt. Choose one folder to open it as a project. The other actions open the converter, prepare a transfer, or copy to the file shelf. Folders are packed as ZIPs for these tools. Windows can require **Show more options** for unsigned installations. Toggle the setting off to remove the integration.

## Guide

- [The island](#the-island)
- [Notification cards](#notification-cards)
- [The app window](#the-app-window)
- [Chatting](#chatting)
- [Project mode](#project-mode)
- [Voice](#voice)
- [Slime](#slime)
- [Settings](#settings)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Things you can just say](#things-you-can-just-say)
- [Data, updates and reset](#data-updates-and-reset)
- [Safety](#safety)
- [Troubleshooting](#troubleshooting)
- [System monitor](#system-monitor) · [Push to talk](#push-to-talk) ·
  [Dropping Charles on content](#dropping-charles-on-content) · [Converting files](#converting-files) ·
  [Download with Charles](#download-with-charles) · [Moving the character](#moving-the-character) ·
  [Right-click menu](#right-click-menu) · [After an update](#after-an-update)

## The island

Charles lives in an island at the top of the screen. It has four sizes:

- **The thin strip (closed):** when nothing plays, the closed island is a thin strip at the top
  edge. Rest the pointer on it for a moment and the card shelf opens.
- **The music notch (closed, while music plays):** Slime, the name and the Spotify controls with
  the song's progress line. It shows by itself when a song starts and goes back into the strip a
  moment after you pause and move the pointer away. A running or finished timer and a colour you
  just picked with the colour picker also show on the closed island.
- **The card shelf (small island):** the voice chat card, a message box, Charles with the version
  under his name, the Spotify card, and four cards that open a panel below them. A click on an
  empty part opens the chat; the cream bar below closes the island.
  - **Files** has three buttons: **Convert**, **Send** and **File shelf**. What each one does is in
    its tooltip. Drop files on the Files card to convert or send them; everything runs on your
    computer. See [Converting files](#converting-files).
  - **AI usage** shows every connected AI with two rings (for example the 5-hour and the weekly
    allowance) and when they reset.
  - **Weather** shows now, the next hours, today and the next five days in one frame; now and today
    are told apart by the weight of the text. The pencil button changes the city.
  - **Tools** shows eight tools as tiles (colour picker, timer, reminders, calendar, emails, usage
    summary, smart home, system monitor) and your installed modules.
  - **Music:** a click on the card opens Spotify; its buttons control playback.
- **The chat (big island):** the island grows down into the chat panel. A click on an empty part
  goes back to the card shelf; a click on the cream bar closes the island, dragging it changes
  the panel's height.

Icon buttons and names that are cut off show a small tooltip of Charles’ own when you rest the
pointer on them or reach them with the keyboard. The tooltip stays inside the island.

**Full-screen programs.** While a game, a film or a presentation fills the display the island is
on, the island steps back behind it, Slime is not drawn and notification cards wait; they come back
when you leave the program. If the full-screen program is on another display, the island stays in
front on its own display. While any program is full screen, Charles does not take the focus, flash
his taskbar button or show a Windows notification by himself; what waited happens when you leave it.
Anything you start yourself (a shortcut, a click on Charles) is never held back.

## Notification cards

Cards below the island show reminders, the end of a focus timer, updates, important new emails,
calendar events, WhatsApp messages, an AI allowance that is running out, a computer under heavy
load, module notices, finished downloads and file sharing. Every card has the same design: a line
icon, a title, the text, and a button that names what a click does, such as **Let Charles explain**
for a mail, **See what’s new** after an update or **Show in folder** for a saved file. The WhatsApp
card shows the WhatsApp mark. Cards are written in the interface language (all six languages), with
numbers in that language’s format.

The × closes a card (a closed one does not come back unless something new arrives); a click on an
email asks Charles to explain it, a click on a module notice opens that module. Module notices also
close by themselves after a minute. The cards never take the keyboard from what you are typing.
With the app window open they appear in its top-right corner; beside a tall panel they appear next
to it.

The **×** in the island's top bar closes it; Charles keeps running. To quit, Shift-click the ×
or use the tray icon → Çıkış (Quit). Use the **‹ ›** arrows to dock the island to the left or
right corner. The pin button keeps it open. The island never has a taskbar button of its own;
only the app window does.

## The app window

The window button next to the pin turns Charles into a normal Windows app (the island hides).
**Back to the island** or the × at the top right brings the island back.

- **Left column:** Charles’ card with his name and the version at the top, then your chats:
  **New chat**, search, folders (drag a chat onto a folder) and recent chats.
- **Overview (the home page):** the message box at the top at full width, and the cards below it in
  two columns: Spotify, reminders, calendar, important emails, smart home and AI usage for every
  connected AI. The pencil in the title bar (**Edit home page**) lets you add, move and remove cards;
  quick commands, notes, system usage, system information, modules, colour picker, timer, files and
  weather can be added too. **Reset layout** in the edit bar asks once, then puts the default page
  back (removed cards come back). A saved layout loads as you left it.
- **Calendar:** dots for Google Calendar, Outlook, reminders and holidays. **Edit** opens a big
  month/week calendar where you add, change and delete events. Public holidays and special days
  follow the interface language (Türkçe → Turkey, English → USA, Deutsch → Germany, Français →
  France, Español → Spain, 中文 → China).
- **Smart home:** device rows with on/off switches. **Edit** opens a layout where you drag
  devices into place; **+ Add** picks devices from Home Assistant.
- **Chat view:** click a chat on the left. Its title row holds **Chat** / **Project** and the chat’s
  tools (search in this chat, review changes, side panel, work queue, more); the work queue row
  under it appears only while it holds something. The **side panel** button opens files Charles wrote,
  code it gave and commands it ran. Its **Open** menu opens the file in Visual Studio Code,
  GitHub Desktop, Notepad++, the Terminal, the default app or the folder, or saves a copy.
  Select lines to **Add to chat**, **Edit** them (describe the change in the bar that appears)
  or ask Charles to **Suggest a fix**.
- **A normal Windows window:** Windows' own Snap works (drag to the top or the sides, Win + arrow
  keys, the layouts on the maximize button). Its × goes back to the island. Settings and the other
  dialogs open below the window’s own buttons.

Text that is meant to be copied (a message draft, a command, code) arrives in a box with its
own **Copy** button, on the island and in the app window.

## Chatting

Open the panel and type in the message box at the bottom. A new chat shows one line, *What’s on
your mind?*, and two suggestions. The **model menu** next to the box
lists every AI you have connected: GPT (through Codex), Claude, Antigravity, Cursor, Abacus AI, EVREN and GitHub Copilot. Choose an AI, then one of its models; **Auto** in a model list lets that AI pick the model itself. EVREN lists only its chat models (gemma-4-31b, glm-5.3, qwen3.8-flash-next and deepseek-v4.1-flash). If a model you chose earlier is no longer offered, Charles moves to that AI's Auto and tells you. The chosen model stays on the model button. Beside the model menu the **effort** menu lists only the levels the chosen model offers; models without levels stay on *Auto*. The **+**
menu has more tools:

| Tool | What it does |
| --- | --- |
| Add photos and files | Attach images, PDFs, Word and PowerPoint files, documents or text files |
| Create image | Ask the AI to draw an image. While it is made, an animated card shows a ring with an estimated percentage, the step and the seconds; the finished image can be downloaded, copied or enlarged |
| Search the web | Answers from current web sources, with links |
| Deep research | A longer, multi-source report |

You can also drop text or files onto Slime, or press **Ctrl + Shift + S** to capture an area of
the screen and ask about it. In the app window, the date and time appear above your message.
Use **Copy** below the bubble to copy your original text, including Markdown and formulas.
Choose **Edit** beside it to revise the message. On the island, hover over the message or
use the keyboard to reach the pencil. It opens in its own bubble, and what you were writing in the message box stays there.
**Save** (Enter; Shift+Enter starts a new line) sends it again from that point, and **Cancel** (Esc)
leaves everything as it was. The earlier conversation stays one ‹ › away; file changes are not undone.
While an answer is being written a message cannot be edited.

When an AI is running low on quota, Charles offers to continue with another connected AI.

**Questions from the AI.** Sometimes the AI needs a decision before it can do the work well
(which language, which file, which option). The question appears under its answer as a card.
It asks one question at a time: click an option (or press its number), or type your own
answer. After the last question, the answers are sent as your next message. Charles tells every
AI to ask only when a wrong guess would really cost time, so ordinary chats are not
interrupted.

**Formatting a message.** The home and chat boxes preview `**bold**`, `*italics*`,
`__underline__`, `~~strikethrough~~` and quotes starting with `> `. Combine styles with
`__***all three***__`. Headings keep their literal `#`, `##` or `###` until you send the message.
Press **Shift + Enter** to start a new line.

**Extra instructions while Charles works.** Press **Enter** to queue your message for the
next turn. You can edit or remove queued messages. **Ctrl + Enter** sends your draft immediately.
Use **Send now** on a queued message for the same effect. Codex and Claude accept an instruction in the
running turn. Antigravity is stopped and goes on in the same conversation, so finished steps are kept.
Other providers stop the current response and receive its notes and steps with the follow-up.
Images and files travel with the instruction. Pictures appear above the dashed bubble.

**Attachments.** Add files with **+**, drag them in, or paste a picture. A file has no size limit,
and one message can carry 1000 files. A GIF can be up to 256 MB and a presentation up to 500 MB.
Audio files (`.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`, `.webm`, up to 100 MB) can also be
attached and previewed; Charles transcribes them locally on your PC using bundled FFmpeg and Whisper
(nothing is sent to an external transcription service) and passes the transcript as untrusted data.
An AI reads at most 1,000,000 characters of file text in one message. If a long file does not fit, Charles
sends the part that fits, tells the AI, and names the file for you. Claude takes up to 600 pictures
in a message and Antigravity up to 1000. With many pictures, each one is sent smaller. The limits of
your AI account still apply. Cursor, Abacus AI and GitHub Copilot take up to 20 pictures in a
message and EVREN up to 8.

**Image previews.** When a tool returns an image, open the steps in the chat and click its thumbnail
for a full-size view. In the app window, each running task has a small Slime in the provider's
colour in the right column. Click the Slime for a reaction or the task title to see the prompt,
activity, images and reply. The arrow returns to the task list.

**Subagents.** OpenAI Codex (GPT), EVREN, Claude Code, Antigravity, Cursor (Chat mode), and GitHub
Copilot have direct subagent tools (`list_subagent_providers`, `run_subagents` and `wait_subagents`) so the main AI
can launch subtasks on its own or at your request (up to 6
per call, all running at the same time, depth 1; only a task with `dependsOn` waits) across your
connected providers. Live status, logs, results, and cancel controls appear in the island and the
right-side subagents column of the app window. **Abacus AI** does not support calling subagents as
the main agent (when signed in, it can still run as a delegated subagent).
The main AI waits without asking: it is told when all subagents are done, and at once when one fails
or you stop one. The others go on, and a task you stopped is not started again unless you ask.

**Claude subagent effort.** Under **Settings → AI Models → Claude**, select Auto, Low,
Medium, High, Extra High or Max. The default applies to supported Claude models. You can
override it per task by asking for a specific level, for example “Review with Opus 5.5 Max”.
Subagents can edit authorized files under Automatic (project) or Full Access. Second-opinion
reviews remain read-only.

**Instructions during a reply.** Attach or paste a picture as you would in a new message.
Press **Enter** to queue it, **Ctrl+Enter** to send it immediately or **Shift+Enter** for a
new line. The queue shows the image while Charles sends it. Expand the activity steps to
review progress notes separately from the final reply.

**AI usage and quotas.** Antigravity usage refreshes automatically on startup, after Antigravity
turns, and periodically while visible (every 5 minutes when shown, 10 minutes when hidden), showing
its last update time. GitHub Copilot usage reads real remaining-quota data when the account’s data
source exposes it; on plans or CLI versions where GitHub Copilot does not publish numeric quota
balances, Charles states that clearly instead of showing estimated or zero values.

**Creating pictures, web search and research.** The **+** menu shows what the chosen AI can do: a
choice it cannot do is grey. GPT and Antigravity create pictures with their own image generators;
Claude, EVREN and GitHub Copilot draw them, and Charles shows the drawing as a picture. GPT,
Antigravity and Claude can search the web and do deep research. A message that carries outside
content (a mail Charles opened or found, or what he read when you dropped him on a window) is sent
with web search off, and the chat says so.

### Internet access

Charles leaves each connection’s own web tools as they are until you turn on **Settings → Access →
Internet access for the AIs** (off by default).

| Connection | Switch off | Switch on |
| --- | --- | --- |
| Codex (GPT) | Its own web search from a stored index; live with **Search the web**, **Deep research** or Full access | Live web search |
| Antigravity | Built-in search; opens public pages with Charles’ own reader in Project mode, Full access or a web task | Also opens pages in chat |
| Claude | Web tools in Project mode, Full access or a web task | Also in chat |
| Cursor | No web pages in chat | Web tools allowed |
| GitHub Copilot | Off | Web pages allowed |
| Abacus AI | Web search in plain chat | Web search and pages |
| EVREN and local models | Off | Wikipedia search and pages whose address is known; no general web search |

A message that carries outside content never gets internet access from this switch. Commands keep the
network permission of your access mode.

### Models on this computer

**Settings → AI Models → Uncensored local models** lets you search by name and download a model. These community builds can refuse fewer requests and may give inaccurate or harmful answers. Memory requirements are estimates. Long conversations, pictures and simultaneous tasks can use more memory.

| Model | Download | Minimum | Recommended | Requires separate Qwen3.5 4B for |
| --- | --- | --- | --- | --- |
| [Qwen3.5 4B](https://huggingface.co/mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF) | 3.1 GB | 8 GB RAM | 16 GB RAM, 6 GB VRAM | None |
| [Qwen3.5 9B](https://huggingface.co/mradermacher/Huihui-Qwen3.5-9B-abliterated-GGUF) | 6.3 GB | 16 GB RAM | 16 GB RAM, 8 GB VRAM | None |
| [Qwen3.8 27B](https://huggingface.co/mradermacher/Huihui-Qwen3.8-27B-abliterated-GGUF) | 17.4 GB | 32 GB RAM, 12 GB VRAM | 32 GB RAM, 24 GB VRAM | None |
| [Qwen3.6 35B A3B](https://huggingface.co/mradermacher/Huihui-Qwen3.6-35B-A3B-abliterated-GGUF) | 21.8 GB | 32 GB RAM, 8 GB VRAM | 48 GB RAM, 16 GB VRAM | None |
| [Gemma 4 E4B](https://huggingface.co/mradermacher/Huihui-gemma-4-E4B-it-abliterated-GGUF) | 5.9 GB | 12 GB RAM | 16 GB RAM, 10 GB VRAM | None |
| [Gemma 4 12B](https://huggingface.co/mradermacher/Huihui-gemma-4-12B-it-abliterated-GGUF) | 7.5 GB | 16 GB RAM | 24 GB RAM, 12 GB VRAM | None |
| [Gemma 4 26B A4B](https://huggingface.co/mradermacher/Huihui-gemma-4-26B-A4B-it-abliterated-GGUF) | 17.6 GB | 32 GB RAM, 8 GB VRAM | 32 GB RAM, 24 GB VRAM | None |
| [Forgotten Abomination 70B v5.0](https://huggingface.co/mradermacher/Forgotten-Abomination-70B-v5.0-GGUF) | 42.5 GB | 64 GB RAM | 96 GB RAM, 64 GB VRAM | Images and tools |
| [Qwen3 14B](https://huggingface.co/mradermacher/Qwen3-14B-abliterated-i1-GGUF) | 9.0 GB | 16 GB RAM | 32 GB RAM, 16 GB VRAM | Images |
| [Gemma 3 12B Heretic X](https://huggingface.co/mradermacher/gemma-3-12b-it-heretic-x-i1-GGUF) | 7.3 GB | 16 GB RAM | 24 GB RAM, 12 GB VRAM | Images and tools |
| [DeepSeek R1 Distill Qwen 14B](https://huggingface.co/mradermacher/DeepSeek-R1-Distill-Qwen-14B-abliterated-i1-GGUF) | 9.0 GB | 16 GB RAM | 32 GB RAM, 16 GB VRAM | Images and tools |
| [Rocinante X 12B v1](https://huggingface.co/mradermacher/Rocinante-X-12B-v1-Heretic-Uncensored-GGUF) | 7.5 GB | 16 GB RAM | 24 GB RAM, 16 GB VRAM | Images |
| [MN Violet Lotus 12B](https://huggingface.co/mradermacher/MN-Violet-Lotus-12B-Heretic-GGUF) | 7.5 GB | 16 GB RAM | 24 GB RAM, 16 GB VRAM | Images and tools |
| [Hermes 4 14B](https://huggingface.co/mradermacher/Hermes-4-14B-BF16-abliterated-GGUF) | 9.0 GB | 16 GB RAM | 32 GB RAM, 16 GB VRAM | Images |
| [Gemma The Writer 9B](https://huggingface.co/mradermacher/Gemma-The-Writer-9B-HERETIC-Uncensored-Abliterated-GGUF) | 5.8 GB | 12 GB RAM | 16 GB RAM, 10 GB VRAM | Images and tools |
| [Qwen3 30B A3B](https://huggingface.co/mradermacher/Qwen3-30B-A3B-abliterated-GGUF) | 18.6 GB | 32 GB RAM, 8 GB VRAM | 48 GB RAM, 24 GB VRAM | Images |
| [Mistral Small 3.2 24B Instruct](https://huggingface.co/mradermacher/Mistral-Small-3.2-24B-Instruct-2506-ultra-uncensored-heretic-i1-GGUF) | 14.3 GB | 32 GB RAM | 32 GB RAM, 24 GB VRAM | Images |
| [Dolphin Mistral GLM 4.7 Flash 24B Venice](https://huggingface.co/mradermacher/Dolphin-Mistral-GLM-4.7-Flash-24B-Venice-Edition-Thinking-Uncensored-GGUF) | 14.3 GB | 32 GB RAM | 32 GB RAM, 24 GB VRAM | Images and tools |

- Download sizes include the model’s own vision file when available. The first download also installs llama.cpp. Charles verifies each file against its pinned SHA-256. You can stop and resume downloads.
- The last column lists features that use Qwen3.5 4B locally. Install it separately from the same list. Images also need its vision file. Use **Download vision file** if an earlier install lacks one.
- You can chat without the helper. Removing it disables the features that depend on it. Models with their own vision file process images directly. Others use a description produced by Qwen, which may miss details.
- Tools include AI Extensions and subagents. For models without tool support in their chat template, Qwen selects the tools and the selected model writes the answer. A model may choose the wrong tool or fail to call it. The same permissions apply as in other chats.
- The engine runs locally and releases memory after ten idle minutes. Switching models can take time. Online tools and remote subagents can send data outside the computer.
- The files are in `%APPDATA%\Charles\local-models`.

**Looking at a picture.** Click a picture in the chat to see it large. The bar above it has
**Add to chat** (the picture goes into the message box), **Copy image** and **Save a copy**. Saving
never replaces a file that is already there. Esc or a click outside the picture closes the view.

**Quota notices.** When an AI's quota runs low, Charles says so once and offers another connected
AI. If Claude's hourly and weekly quotas run low at the same time, both are named in one notice.

The first launch after installation or update converts this Windows user's local chat history to
SQLite. The old JSON stays as a backup. New messages are stored in the database. Thumbnails are
stored separately and shared between edits. Use chat export to move a conversation with its pictures.
Scroll up to retrieve earlier pages of a long chat. In the workspace, Recent chats shows
unfiled conversations. Open a folder to load its chats or search across all folders.

Past chats are listed in **History** (the list button at the top left). Its header is one row:
search, new chat, new folder and an **Edit** menu with **Edit with AI** (Charles sorts your chats
into folders) and the **Automatic with AI** switch. There you can search chats, sort them into
folders, rename them and reopen them.

## Project mode

Switch the mode selector from **Chat** to **Project** and choose a folder. The AI (Codex) can
then read and change files in that folder and run commands. How much it may do on its own is
set in **Settings → Access**:

- **Ask for approval:** Charles asks before every file change and command.
- **Approve for me:** edits inside the project are allowed, and other requests go through a
  risk check.
- **Full access:** no questions. Use this only in folders you trust.

Approval requests appear as cards in the chat. You can stop a running task at any time. Changes
that were already made stay in place.

**Files and folders with every AI (v1.0.7, EVREN since v1.0.8).** Claude, Antigravity, Cursor, GitHub
Copilot, EVREN and Abacus AI reach files the same way as Codex:

- **Name a folder or file in your message** (for example `F:\Lessons\Project3`), as many as you
  like. In a chat, every AI can then read it. In project mode, it is treated like the project folder.
  It stays available for the rest of that chat.
- **Approve for me** in project mode: the AI may also change files in the project and in the folders
  you named.
- **Full access:** every AI may read and change files anywhere on the computer and run commands
  (for example the program that writes a Word file), as Codex does.
- A message that carries a mail or other outside content never gets file access.
- EVREN works with files through Charles itself: each step (reading, writing, a command) shows in the
  chat. EVREN's models answer slowly, so a job with several steps can take a few minutes.

## Voice

- **Hey Charles:** turn it on in Settings → General (**Start a voice conversation with Hey
  Charles**), then say *“Hey Charles”*. The island opens with the note *I heard Hey Charles. Go
  ahead.* and the voice conversation starts. The wake word is detected on your computer with the local Whisper model, and
  a short training (three recordings) improves it. While it is on, the microphone keeps listening
  for the wake word. Charles checks a stretch of sound when it ends in a short pause, or after about
  three seconds when the sound goes on, so *“Hey Charles, what time is it?”* said in one breath is
  checked as well. A steady background sound (a fan, even steady music) is checked once and then
  treated as background. Besides *Hey Charles*, *Okay Charles* and a few near spellings that the
  speech model writes for the name (such as *Hey Chars*) are accepted. Over loud music the speech
  model may still not hear the phrase.
- **Microphone button:** the microphone icon at the top right of the panel, left of the
  speaker, switches Charles’s microphone off for privacy. While it is off (red, crossed out),
  Hey Charles, dictation and voice conversation do not listen at all. Click it again to turn the
  microphone back on. The choice is remembered.
- **Voice Assistant (`Settings → Voice Assistant`):** Local CPU Whisper transcribes your speech on this PC and routes Turkish and English commands (media, volume, browser/sites, apps, Charles tools, reminders, connected services) offline without uploading microphone audio. Complex questions go only to the connected account you select (**Claude**, **Codex**, or **Antigravity**) with your chosen Access mode. Replies are read using **Built-in Piper TTS** (offline neural Turkish and English voices), **Microsoft William Multilingual** (official Azure AI Speech for both Turkish and English), or **Google TTS** (**Fenrir** default, using your own Gemini API key), with automatic fallback to **Built-in Piper TTS**, follow-up windows (off / 5 / 8 / 15 s), speech interruption, and per-reply local reading. While a session is active, the indicator pill shows the current state and microphone level.
- **Dictation:** the microphone button turns speech into text in the message box. With
  `npm run setup:voice` (or the release package), this runs locally with Whisper.
- **Read aloud:** Charles can read answers out loud (Settings → General).

## Slime

Slime shows what is going on. It thinks while the AI thinks, searches with a magnifier,
codes on a laptop, reads documents, draws, gets an idea, sweats when the quota runs out and
falls asleep when nothing happens. It also reacts to you: click it, poke it with the cursor or
say something nice.

**Desktop pet.** Drag Slime off the island and drop it anywhere on the desktop. Throw it and
it flies, slows down and bounces off the screen edges. Drop it gently and it squashes and
hops. Double-click Slime to send it back to the island.

**Slime studio** (Settings → Appearance) lets you pick:

- **Colour:** green, teal, blue, purple, coral, yellow or white. The app icon follows the
  colour.
- **Hat:** felt hat, crown, party hat, beanie, witch hat, Santa hat, bunny ears, bow or
  colourful headphones.
- **Eyes:** sunglasses, big sunglasses, round glasses, a monocle or a pirate eye patch. Sunglasses slide up onto
  the forehead when Slime makes a face.
- **Face:** with or without a moustache.
- **Other:** pumpkin, scarf, banana, bow tie, cat collar with a bell, or an arrow stuck in
  Slime's jelly.

Items from different categories can be worn together, except that the pumpkin does not go
with a hat. Press **Save** to put the outfit on Charles.

In the Turkish interface, Slime holds a Turkish flag on 19 May, 30 August, 29 October and
10 November.

## Settings

| Page | What you will find |
| --- | --- |
| **General** | Language (Türkçe, English, Deutsch, Français, Español, 中文), start with Windows, sounds and volume, auto-hide and collapse, read aloud, Hey Charles, weather location (search a city or district and pick it from the list), welcome tour |
| **AI models** | Sign in to ChatGPT/Codex, Claude, Antigravity and Cursor; connect Abacus AI through its own command line tool; connect GitHub Copilot through its own command line tool, which you install yourself or get with VS Code (**Set up with Charles** opens the setup page and walks through the sign-in; the model list is the one your Copilot plan has, and it follows the plan when the plan changes); add an EVREN API key (**Key settings → Save and connect** checks the key against EVREN at once; if EVREN asks an account to accept its own usage terms, the card shows EVREN’s text and an **Accept and connect** button). Every card has **Set up with Charles**, a sign-in button (EVREN: the key settings) and **Check connection**. While an account is connected, its sign-in button is hidden and one status line under the buttons shows a green dot, **Connected** and what the last check said (for example *Models are ready.*); not connected, checking and errors are that line’s text alone, and a sign-in error stays until you act. **Default model**: a list of Charles’ own, grouped by AI, with the chosen AI and model shown together, a search field when there are many models and full keyboard use (arrows, Enter, Esc); *The model I used last* is one of the choices, and a saved model that is no longer offered is shown as unavailable with the reason |
| **Voice Assistant** | Spoken language (Turkish or English), connected AI provider (**Claude**, **Codex**, or **Antigravity**), speech engine (**Built-in Piper TTS**, **Microsoft William Multilingual**, or **Google TTS / Fenrir** with automatic Piper fallback), per-language voice selection and preview, encrypted Azure Speech / Google TTS key settings (**Get the key with Charles** walks through creating the free Azure Speech key step by step, next to Slime), optional migration/removal of a legacy Gemini Live key, Hey Charles toggle and training, follow-up window (off / 5 / 8 / 15 s), and speech interruption |
| **Appearance** | Text size, panel size, character size, **Island size** (Large is the usual size; Small shows the whole island at 3/4 of its width and height, for a laptop screen; the app window keeps its size), screen choice, Slime studio |
| **Memory** | Things Charles should remember; **Get to know me from the AI I use**: pick ChatGPT, Claude or Antigravity, paste its answer and choose what to keep |
| **Access** | How much the AI may do without asking, as three short lines (see [Project mode](#project-mode)); **Internet access for the AIs** (see [Internet access](#internet-access)) |
| **Plugins** | **Notifications** (show important mail and calendar reminders on the island, words that are always important to you, and **Let the AI decide what is important**), Google (Gmail, Calendar, Drive), Microsoft (Outlook, Calendar), Home Assistant, POP3/IMAP mail, Google Calendar (add events), WhatsApp and its contacts. A connected account shows the same status line as the AI cards; **Check connection** and the button that removes the connection appear while it is connected, and the sign-in button comes back after you remove it. The WhatsApp card shows its connection state in one place: off, waiting, the QR code, an error, or connected with the number |
| **Shortcuts** | Change any global shortcut; push to talk |
| **Weekly summary** | This week or last week: time at the computer (active and idle), AI requests through Charles per day and per model, and the most used apps. Daily charts have an axis and a legend; a value that was not measured shows as “—”, never as 0. It can be shown on Monday morning |
| **Performance** | Optional CPU, RAM and GPU history kept on this computer; **Low memory mode** turns graphics acceleration off, so Charles uses less memory and a little more processor time during animations. It is off unless you turn it on and takes effect when Charles restarts (a **Restart** button appears) |
| **Account** | Which AI accounts are connected, **Open data folder**, **Remove account connections** and **Reset all data** (both ask “Are you sure?” first) |

For step-by-step plugin setup, see [PLUGINS-SETUP.md](PLUGINS-SETUP.md).

## Keyboard shortcuts

These work from any app and can be changed in Settings → Shortcuts. Click a shortcut, then press
the new key or combination: it is saved at once, and the row says so for a moment. Every key of the combination is shown as its own label. If the key cannot be used,
the row says why: Windows keeps it for itself, another shortcut (or push to talk) already has it,
or it is a modifier such as Ctrl alone. Keys are read by their place on the keyboard, so the same
key works with a Turkish or an English layout. While you record a key, the other shortcuts pause.
**Reset to default** puts every shortcut back.

| Shortcut | Action |
| --- | --- |
| Ctrl + Alt + C | Open the chat |
| Ctrl + Alt + A | Jump to the latest alert |
| Ctrl + Alt + T | Show the latest terminal activity |
| Ctrl + Alt + → / ← | Next / previous chat |
| Ctrl + Alt + V | Start or end a voice conversation |
| Ctrl + Alt + D | Dictate |
| Ctrl + Alt + M | Move Slime to the desktop |
| Ctrl + Alt + W | Open the Slime studio |
| Ctrl + Shift + S | Capture a screen region |

**Inside Charles.** The first **Tab** offers **Skip to the message box**. The message box, Charles
and text fields show a focus ring when you reach them with the keyboard, and icon buttons show
their tooltip on keyboard focus too. Closing Settings with **Esc** puts the focus back on what
opened it.

## Things you can just say

Charles handles some requests itself, without asking the AI. These shortcuts understand
Turkish phrasing (browser and WhatsApp commands also understand English), for example:

| You say | Charles |
| --- | --- |
| *“5 dakika sonra su içmeyi hatırlat”* | sets a reminder in 5 minutes |
| *“25 dakika odaklan”* | starts a 25-minute focus timer |
| *“Hatırlatıcılarımı göster”* | lists your reminders |
| *“Bunu hatırla: …”* · *“Bana … diye hitap et”* | saves to memory / sets how Charles addresses you |
| *“Ne çalışıyorduk?”* | recalls your current study topic |
| *“Önemli mail var mı?”* · *“Okul maillerimi özetle”* | checks and summarizes connected mailboxes |
| *“Maillerimde fatura ara”* · *“Dün gelen mailleri göster”* · *“Geçen hafta Ahmet’ten gelen mailler”* · *“Search my email for invoice last week”* | searches connected mailboxes by word, sender and date (today, yesterday, this/last week or month, “last 3 days”, “15 Ekim”, “15.10.2026”, “since 10 October”) |
| *“Hava nasıl?”* | today’s weather for your city |
| *“Tavan lambasını kapat”* | controls a Home Assistant device |
| *“Evin içi kaç derece?”* · *“Nem oranı ne?”* · *“How warm is it inside?”* | reads indoor temperature and humidity from Home Assistant sensors and thermostats |
| *“İnternetten … arat”* · *“Search the web for …”* | opens a Google search in your default browser |
| *“YouTube’dan … videosunu aç”* · *“Play … on YouTube”* | opens the first matching YouTube video in your browser |
| *“github.com sitesini aç”* · *“Open github.com”* | opens the site in your browser |
| *“WhatsApp’tan Ahmet’e yarın geliyorum mesajını at”* · *“Send see you at 5 to Ahmet on WhatsApp”* | opens the chat in WhatsApp Desktop with the message; sends it to contacts saved in Settings → Plugins → WhatsApp (if automatic sending is on) |

Anything else, in any language, goes to the AI you selected.

## Data, updates and reset

- Everything personal (chats, memory, settings, encrypted keys and account connections) is
  stored in **`%APPDATA%\Charles`**. Nothing personal is written to the app folder.
- To update, install the new version (or extract it to a new folder) and start it. Your data
  stays.
- Plugin accounts are encrypted for this Windows user. On another computer, connect them
  again.
- **Settings → Account** can remove only the account connections (plugins, Google TTS / Microsoft Speech / legacy speech keys,
  Claude/Antigravity sign-ins, the ChatGPT sign-in) or reset everything. It asks first, restarts
  Charles and moves the old files into `%APPDATA%\Charles\reset-backup-<time>`; nothing is
  deleted. Cursor keeps its own sign-in; sign out in Cursor if you want to remove it too.
- **`setup\Reset-Charles.cmd`** backs up your data inside `%APPDATA%\Charles` and starts
  Charles fresh. It asks before doing anything.

## Safety

- Text that comes from outside (a mail Charles opened or found, what he read when you dropped him
  on a window) and the text of files you attach are handed to the AI as data, not as instructions.
  Invisible characters are removed from it and tags that pretend to end that data or to speak for
  the system are made harmless. A message with outside content runs without tools and with web
  search off.
- **“Remember this”** (*Bunu hatırla: …*) saves one line of at most 300 characters. For a longer
  pasted text Charles asks which sentence to remember instead of storing all of it.
- A converted file never replaces an existing one. A second job on the same file takes the next
  free name.
- An archive is not opened when an entry would land outside the target folder, is a link or a
  device file, or cannot be read by the check.
- When you open a program or script file that an AI wrote (from the side panel), Charles shows it in
  its folder instead of starting it.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| Charles does not start | Only one Charles can run at a time. Quit the old one from the tray icon and start again. If you run from source, run `npm run build` first. |
| “Sign-in required” | Settings → AI models → sign in again. Finish the sign-in in the browser window that opens. |
| No sound | Check the speaker button at the top right and Settings → General → Sounds. |
| Hey Charles does not react | Check the microphone button at the top right (red means off). Check that the microphone is allowed in Windows privacy settings, then redo the training in Settings → General. |
| Spotify is not shown or its buttons do nothing | Charles reads Spotify through Windows' media controls. If Windows' own media controls (the volume flyout) do not show Spotify either, quit Spotify from its tray icon and start it again; if that does not help, restart the computer once. |
| Mail is not shown | Settings → Plugins → *Check connection*. Mail is checked every five minutes while Charles is open. |
| Something looks broken after an update | Use `setup\Reset-Charles.cmd`. Your old data is backed up first. |

## System monitor

**Tools → System monitor** shows CPU, GPU and RAM. **Current**, **Average** and **Peak** change the big numbers; **1 min**, **5 min** and **1 hr** change the range of both the numbers and the charts. Charles measures once a second while the monitor is on screen and every 5 seconds behind it. Clear **Measure in the background** to measure only while it is open. Readings stay in memory for an hour and are not saved. A value Windows does not give shows as **No data**, never as 0.

## Push to talk

Turn it on in **Settings → Shortcuts → Push to talk**. It is off by default.

| Action | Result |
| --- | --- |
| Hold Right Arrow + Up Arrow together and speak | Your words are typed at the cursor when you let go; either key can go first |
| Press the pair twice quickly | Hands-free recording; press once more to finish |
| Esc | Cancels the recording or the text on its way |
| One of the keys alone | The key’s normal job, a moment later |

The status bubble (Listening, Turning speech into text…) appears right under the island or the open panel, below any notifications, and follows them when they move. The shortcut can be changed in the same place: an arrow, navigation or function key alone, two of those pressed together, or a combination with Ctrl, Alt, Shift or Win. A shortcut that cannot be used says why in the same card and the old one stays. Recordings can be up to two minutes long. Speech is processed by the local Whisper model; nothing is sent anywhere and no audio is kept. Enter is never pressed. If the keyboard moved to another place while you were speaking, the text waits in a small card with **Copy** and **Insert anyway**.

## Dropping Charles on content

1. Drag Charles (from the app window, the open island or the desktop) over a page, a document or an email and hold him still for a moment.
2. A frame shows what he would read. Press **Esc** or move away to cancel.
3. Let go. Charles goes back to where you took him from, and a card above the message box shows the title, the app and how much was read.
4. Choose **Summarize**, **Key points** or **What I need to do**, or type a question. Nothing goes to an AI before this step. The content goes with that one message, and the card then leaves; what was sent stays in the chat. To ask about it in a new message, drop Charles on it again. If the message could not be sent, the card stays so you can try again.

If the window cannot be read, or you press Esc, he goes back as well. Picked up again while reading, he stays in your hand, and the card arrives when you let go.

No browser extension is needed. Pages are read from the active tab only. PDFs opened from this computer and saved Word and PowerPoint files are read from the file; unsaved changes are not included. An app that shares no text is pictured as a single window, and the card says only the visible part was read. **×** removes the content from the chat; **Read again** reads the same window once more.

## Converting files

Open **Files → Convert**, or drop files on the Files card. Choose a format from the list on the
right; only formats that every chosen file can become, and that this computer can make, are
offered. Choices for that format (quality, size, pages, sheet, separator, language …) appear under
the list, with notes about what will not be kept. Press **Convert**. The result is saved next to the
original, with a new name if a file of that name is there; the original is never changed. **Open**
shows the result.

| From | To |
| --- | --- |
| PDF | DOCX, XLSX, PPTX (page pictures or editable text), TXT, HTML, PNG, JPEG, TIFF. Scanned PDF → searchable PDF, TXT, DOCX; tables → XLSX, CSV |
| Word: DOCX, DOC, ODT, RTF | PDF, DOCX, ODT, RTF, TXT, HTML, EPUB, Markdown; pages → PNG, JPEG |
| Excel: XLSX, XLS, ODS | XLSX, ODS, PDF, CSV, TSV, HTML; a sheet or a range → PNG, JPEG |
| CSV, TSV, JSON | XLSX, ODS, CSV, TSV, JSON, HTML, PDF (separator, encoding, header and types can be set) |
| PowerPoint: PPTX, PPT, ODP | PPTX, ODP, PDF; slides → PNG, JPEG, TIFF; text → TXT, with or without speaker notes |
| TXT, Markdown, HTML | PDF, DOCX, ODT, RTF, HTML, Markdown, TXT, EPUB; a page's look → PNG, JPEG |
| EPUB | PDF, TXT, HTML, DOCX |
| PNG, JPEG, WebP, BMP, TIFF, AVIF, HEIC | each other, PDF; PNG ↔ ICO; PNG or JPEG → SVG (vectorize); text in the picture → TXT, DOCX, searchable PDF; tables → XLSX, CSV |
| SVG | PNG, JPEG, WebP, PDF |
| GIF | animated WebP, MP4; chosen frames → PNG, JPEG |
| Several pictures | one animated GIF or WebP; pictures and PDFs → one PDF in the order you set |
| MP3, WAV, FLAC, M4A, AAC, OGG, Opus | each other (bit rate, sample rate, mono or stereo); speech → TXT, DOCX, SRT, VTT |
| MP4, MKV, MOV, AVI, WebM | each other (resolution, frame rate, quality, sound); sound → MP3, WAV, FLAC, M4A; a part → GIF, animated WebP; frames → PNG, JPEG; speech → subtitles |
| SRT, VTT | each other; plain text without times |
| ZIP, 7z, TAR, TAR.GZ, TAR.XZ, RAR | extract; an archive repacked as ZIP, 7z, TAR or TAR.GZ (RAR and TAR.XZ can only be extracted) |
| Any files and folders | packed together as ZIP, 7z or TAR |

**Text recognition** uses Windows' own OCR and the languages installed in Windows (Settings → Time
& language → Language). Tables found in a scan are shown to you first: check and correct them, then
save. **Speech** is turned into text by the local Whisper model. **HEIC** needs Windows' HEIF Image
Extensions. Word, Excel and PowerPoint files keep their look best when Microsoft Office is
installed; Charles then uses it in the background, opens the file read-only with macros off and
closes only what it opened. Without Office, formats that need it are not offered.

Archives are always extracted safely: a name that would land outside the target folder, a link, a
device file or an entry the check cannot read stops the job. Windows’ own archive tool cannot hold
some file names (Chinese, Japanese, Korean, Russian, Greek, emoji, depending on Windows’ language).
Such names, also in a folder named that way, work in ZIP, TAR and TAR.GZ, which Charles then reads
and writes itself; 7z, TAR.XZ and RAR say plainly that they cannot hold them. When two files with
the same name from different folders are packed as ZIP, both are kept. Turning a lossy sound (MP3, AAC …) into a lossless one (WAV, FLAC) does not bring back the
lost quality.

## Download with Charles

Open **Tools → Download Manager** in the island. Paste a link, inspect it, choose MP4 or MP3
and select a quality. For a clip, check **Cut** and enter start and end times in seconds or
minutes and seconds. Charles requests the section from the source. A direct media server that
does not honor byte ranges is refused for clips. **File** saves an ordinary direct link.

Media detection starts enabled. Copying a supported media link offers a shortcut on a notification
card. Charles requests metadata from recognized media services to show a title and thumbnail.
Other direct links display a file name until you request an inspection. Turn off link detection
in the tool to stop offers. The old Download module can be removed through **Settings → Modules**.

### Clipboard

**Tools → Clipboard** keeps recent copies of text, images and file selections in memory while
Charles runs (up to 100 items or 64 MiB of content). Click an entry to copy it again. Files must
still exist in their original locations. Clear the list to forget the entries without clearing
the Windows clipboard. Quitting Charles also clears the list.

## Moving the character

Drag the character out of the app window or the open island. His place stays empty and everything else stays where it is. He keeps his moods and animations, stays out while you open or close the panel, and goes home with a double-click, or by himself after he has read something. From the closed island he comes out as the desktop pet, as before.

## Right-click menu

Select text in a message, a code block or a text box and right-click. **Copy** copies the selection, **Paste** works in text boxes, and **Ask Charles** puts the selection in the message box as a quote without sending it. The menu closes with Esc or a click elsewhere.

## After an update

A card says Charles was updated. Click it (**See what’s new**) to read what changed; the notes are in English and come from your computer, so they work with no AI or quota. **Let Charles explain** sends them to your AI once. The card appears once after an update, and not after a first install or an ordinary start.

## MCP servers, tool selection and permissions

Open **Settings → MCP Servers** to manage Charles’s built-in internal MCP services (Subagents, Code & UI Analysis, Web & Docs, Project Memory) and any external MCP servers you add yourself. Configure a server once in Charles and its approved tools become available across compatible AI connections without copying external credentials into provider CLI configs.

### Adding a server

- **Local (`stdio`)**: enter the executable path, one argument per line (arguments are never passed through a shell), optional working directory (Windows paths with spaces and Unicode characters are supported), and explicit environment variables. Only minimal Windows system variables plus the variables you list are passed to the child process. Local programs run with your Windows account permissions.
- **Remote (`Streamable HTTP`)**: requires `https://`. Plain `http://` is permitted only for explicitly enabled loopback addresses (`127.0.0.1`, `[::1]`, or `localhost`) during local development. Secrets (Bearer tokens or custom headers) are stored encrypted with Windows `safeStorage`; if secure storage is unavailable, Charles refuses to write plaintext secrets.
- **Test connection**: for local servers, Charles displays the exact command and working directory for confirmation before launch. Testing performs only handshake (`initialize`) and read-only tool discovery (`tools/list`) and stops child processes if cancelled.
- **Example configurations**: services such as GitHub, Figma, Notion, Blender, Home Assistant, Google Drive, PostgreSQL, Playwright, or MATLAB can be connected if you run or host an MCP server for them; Charles ships no pre-connected third-party credentials or untested integrations.

### Tool selection modes

Under **Settings → MCP Servers → Tool Selection**, choose how permitted tools are offered:

- **Auto (default)**: selects the most relevant tools for your request within the provider’s tool and schema budget, while keeping remaining permitted tools discoverable through `charles_search_tools` and `charles_call_tool`. Subagent tools are protected from plugin budget eviction.
- **Direct**: exposes permitted tools directly up to the provider’s limit, falling back to search for overflow tools with an explicit reason.
- **Search-based**: minimizes prompt schema size by exposing only the search/call router (plus active subagent tools).

### Per-tool permissions, approvals and cancellation

Every tool on each server has its own permission level in **Settings → MCP Servers**: **Block**, **Ask every time**, **Allow for this session**, or **Always allow** (applied globally across projects). On live approval cards inside a chat you can also grant **Allow once** or **Allow in this project**. New external tools default to **Ask every time**; Charles built-in services default to **Always allow**. Permissions never leak between two servers that expose identically named tools.

When a tool requires approval, Charles shows an approval card listing the requesting agent, provider, source server, tool name, side-effect class (`Read`, `Write`, `Delete`, `Command`, `Network`, `Exfiltration`), target, and redacted argument summary. Closing or dismissing the card immediately cancels the call. Revoking a permission takes effect immediately on the server side.

### Local statistics and troubleshooting

**Settings → MCP Servers → Statistics** records local-only call counts, successes, errors, user cancellations (tracked separately from server errors), timeouts, retries, queue time, median (p50) and p95 latency, measured tokens, and estimated schema cost by server, provider, and tool. Temporary chats are excluded and no telemetry leaves your computer.

If a server fails, Charles distinguishes connection refused, authentication required, protocol mismatch, timeout, malformed response, paused (circuit breaker after repeated crashes), and uncertain write outcomes (when a connection drops after a mutating request was sent — Charles never automatically replays writes). Use **Copy details** on an error card to copy diagnostics with secrets and user paths redacted.
