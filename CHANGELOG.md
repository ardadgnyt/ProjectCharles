# ProjectCharles — Release notes

This changelog lists new features, changes and fixes since the first desktop release, with the latest version first.

**Version history**

Early builds used v1, v2 and v3. After v3.2.2, Charles switched to **v0.4 Beta** to reflect its beta status. The beta series continued through v0.x and ended with the stable v1.0 release.

## v1.3.3 Stable — December 27, 2026

- **WhatsApp attachments.** Paste a photo with **Ctrl+V** to preview it, add a caption or remove it before sending. Documents show their filenames. Videos show a preview picture in chats, the media gallery and notification cards. Play videos with sound and seek controls from a chat, the media gallery or a notification card. Right-click a photo to copy it or choose **Save image as**. Use **Save as** for videos, documents, audio and voice messages. The automatic Image label no longer appears under photos.
- **WhatsApp reliability.** Older photos in view load on their own and keep a retry button. Photos taken sideways stay upright in notification cards and when copied. A video in a notification card keeps playing when new messages arrive, and a slow photo no longer delays the conversation. Saved documents keep their file type. A separate message explains when WhatsApp no longer has an attachment. A send without a confirmation is marked as possibly sent to help prevent duplicates. Switching accounts clears the previous account's chats from Charles. Logging out also deletes the local GOWA session, message cache and downloaded media from this PC.
- **WhatsApp notifications.** Click a notification row or its right arrow to read recent messages and reply inside the card. The reply arrow opens quick replies. Use the diagonal arrows to open the selected chat in the full island panel. Switching chats while the history loads no longer marks the previous chat as read.
- **WhatsApp message actions and safe web links.** Both the compact and expanded island views now support safe clickable web links (opened in your default browser on click). Right-clicking a message provides quick emoji reactions alongside separate menus for incoming and outgoing messages: reply (including private reply and private message in group chats), copy, forward, pin (for 24 hours, 7 days, or 30 days), edit your own text messages, view message info (received timestamp only), and single- or multi-select messages with confirmation for **Delete for me** or **Delete for everyone** (on your own messages). Actions are performed through GOWA; pin display states and received timestamps are kept in session memory only.
- **WhatsApp group and community info.** Select the chat header to view a contact or group. **Media, links, and docs** appears above the group members. Charles loads photo and video previews as you scroll through synced media. Older photos and videos may be unavailable if WhatsApp no longer supplies the file. For communities, GOWA supplies the available parent and linked groups. Group permissions determine who can edit the name or description, add or remove members, manage admins and reset invitation links. Partial responses for member additions are matched by phone number.
- **WhatsApp panel fixes.** New messages refresh the open conversation and list immediately. Group activity without a message no longer moves a chat above newer messages. Both panel sizes leave room for docking arrows and let you send, change, remove, and view emoji reactions on messages. Voice notes show a waveform calculated from each recording and a quote for replies. The sticker picker can load distinct stickers from synced GOWA history in addition to local stickers.
- **WhatsApp in Island → Tools.** Uses the same single GOWA session linked via QR code in **Settings → Services → WhatsApp** — no second WhatsApp Web login and no separate embedded Web window. Switch between compact and expanded views in the tool; in the expanded view, the toolbar has four buttons in order — **Back**, **Refresh**, **Collapse**, and a separate **Open in WhatsApp app** button (collapse and open-in-app are separate controls; **Open in WhatsApp app** starts the installed Windows app, or opens `web.whatsapp.com` in your default browser if the desktop app is missing or cannot be opened). Supports text, voice messages (Ogg Opus recording and playback), photos, videos, documents, audio files, camera capture, contacts, polls, emoji, local stickers, in-chat search, and chat menu actions (archive, pin, mute, mark read/unread, block, and delete where supported by your installed GOWA gateway). Outgoing message status shows a clock while pending, a single gray tick on GOWA server acknowledgement, double gray ticks on delivery, double blue ticks when a read receipt arrives, and a blue microphone when a voice message is played. In group chats, status ticks match WhatsApp's official rule: a single gray tick means server acknowledgement, double gray ticks appear only when delivered to every participant, double blue ticks appear only when every participant has read the message, and a blue microphone appears only when every participant has played a voice message (read and played remain separate); for incoming voice or audio messages, Charles sends a played receipt to GOWA only when playback actually starts. If the participant list or delivery receipts are incomplete or uncertain, the status stays at most a single gray tick; receipt states are kept in memory for the active session only, and older history with missing receipts shows no tick. Voice and video calls, GIPHY, and Clear Chat are not supported. Favorites, custom chat lists, recent emojis, and saved stickers stay local on this PC; Charles keeps panel messages in memory while GOWA stores its session and local cache under `%APPDATA%\Charles\whatsapp`. Existing quick replies on notification cards still work. Because GOWA is an unofficial third-party gateway, using it carries a risk of WhatsApp rate-limiting or restricting an account.
- **Subagent teams.** Lead agent and subagent effort lists are now determined by the selected provider's model. The lead agent receives the effective team preference for delegating independent work; when subagent encouragement is enabled in Settings or on the active team, the lead agent is authorized to delegate automatically via `run_subagents` without waiting for a separate explicit request on each message. Provider and session rules still apply. Some sessions require an explicit delegation request. Fixed GPT session and thread preservation across turns (`toolSignature` / `needsNewThread`). Tasks without an explicit role use their title. Images attached to the conversation or selected from authorized folders can be shared with the team.
- **EVREN DeepSeek Flash.** Long tasks can recover from an empty response and continue an answer cut off at the output limit. Longer reports now reach the lead agent.
- **Quick Share network detection.** Fixed a false “Public network” warning when a virtual adapter such as Radmin VPN appeared before the active Ethernet or Wi-Fi connection in Windows. Quick Share now checks the active local network and still warns when that network is public.

## v1.3.2 Stable — December 25, 2026

- **Startup Google Drive sync check & version choice dialog.** When **Automatic Sync** is enabled, Charles now checks Google Drive immediately on every launch and compares Drive with this computer's local profile (persisted local change timestamp and SQLite chat update timestamps, protected against cross-device clock skew):
  - If Google Drive has no backup yet or this computer has newer unsynced changes, Charles starts a Drive backup automatically right away.
  - If Google Drive holds a newer or unseen backup from another device, Charles immediately opens a choice dialog (**"Daha yeni bir yedek bulundu"** / **"Newer backup found"**) comparing both versions side by side. Choosing the newer Drive version downloads and stages the backup (or merges chats/teams without duplicate copies for straight chat continuations) and restarts Charles automatically to apply it; choosing the older local version immediately uploads a fresh backup so Drive is updated with this computer's version.
  - Transient startup network errors retry automatically with backoff without skipping the newer-backup check, chunked Drive downloads without `Content-Length` report live progress from backup metadata, the startup choice dialog keeps its backdrop transparent and stays centered inside the Island window (never painting a dark translucent frame around Charles or collapsing on window blur), and all new strings are translated across all six interface languages (`TR`, `EN`, `DE`, `FR`, `ES`, `ZH`).
- **Real Windows computer name in backups.** Profile backups and Google Drive sync now use the actual Windows computer name (`os.hostname()`) instead of a generated `Bilgisayar-xxxx` code, and automatically migrate older saved sync metadata so multi-PC comparisons show each machine's real name.
- **Optional components badge contrast fix.** Fixed the unreadable `✓ Kurulu` (`Installed`), `Yarım kaldı` (`Incomplete`), and `İşlem sürüyor` (`Working`) status pills in **Settings → Modules → Optional components**, which previously painted medium accent text on light text-tint backgrounds (`~1.3:1` contrast). Switched them to dark translucent token fills with crisp borders and high-contrast light tint labels (WCAG AAA, `>9:1` contrast).
- **Release & scan documentation.** Updated the v1.3.2 packages, Winget/Scoop manifests, and local Kaspersky scan report for that build.

## v1.3.1 Stable — December 25, 2026

- **Google Drive backup & automatic sync fixes.** Fixed resumable uploads for backups larger than 5 MB failing at the first chunk because `Plugins.driveAccess().fetch` passed `redirect: 'error'`, which caused Node's `fetch` to reject Google Drive's standard `HTTP 308 Resume Incomplete` response as a network error. Switched `driveAccess().fetch` to `redirect: 'manual'` while still blocking non-308 and cross-host redirects, added Google Drive `Range`-aware chunk progression and transient chunk recovery (`bytes */total`) in `drive-backup.cjs`, prevented late progress events from clearing action errors/results in the settings card, and mirrored backup/restore outcomes right next to the action buttons. Also fixed the Drive backup and Automatic Sync toggles snapping back off, added bounded max-wait debouncing (`10 min` cap), exponential retry backoff, automatic schedule resumption after Drive sign-in or password setup, pending-revision reconciliation, live refresh from the Services tab, and full change triggers across settings, teams, folders, shortcuts, dashboard, modules, and chat imports.
- **MCP Tool Statistics fixes.** Fixed subagent (`list_subagent_providers`, `run_subagents`, `wait_subagents`) and gated web tool calls (`web_fetch`, `web_search`) calling the non-existent `metrics.record()` method with `'ok'` instead of `recordCall()` with `'success'`, and wrapped web calls in `try/finally` so aborts are recorded. Excluded unexecuted pre-flight denials/schema errors and user cancellations from `p50`/`p95` latency, separated user approval card wait (`avgApprovalMs`) from `queueMs` (with schema v2 migration), instrumented `charles_search_tools` and malformed/unknown calls in `tool-hub.cjs`, added live IPC updates (`mcp-metrics-changed`), replaced the permanently-zero measured-token card with result token estimates + denied/approval metrics + corrupt-file warnings and retention info (`14 days / 2,000 records`), and included MCP config/permission/metrics/secret files in `reset.cjs`.
- **Release & security documentation.** Streamlined the release workflow and signing guide (`docs/SIGNING.md`) around optional `.pfx` / `signtool.exe` Authenticode signing, and published local Kaspersky scan results for the v1.3.1 release packages (`docs/SCAN-v1.3.1.md` and `README.md`).

## v1.3.0 Stable — December 25, 2026

- **Subagents tab and teams.** A new **Subagents** tab lets you put together teams of models. Choose the **Charles** provider in the model picker to give a request to a team instead of a single model.
- **Provider-native subagents in the panel.** When a provider starts its own subagents, they now appear in the panel next to the ones Charles started.
- **Subagent steps in the main view.** The steps of each subagent appear in the same operation timeline as the main answer.
- **Shadow Checkpoints.** Charles can now restore earlier file states in working folders that are not Git repositories.
- **Encrypted backup and Drive sync.** Back up your Charles data into an encrypted copy and sync it through Google Drive.
- **Optional components.** A new settings card lists the optional downloads (AI extensions, their uv runtime, local models, voice engines, yt-dlp and FFmpeg, the updated Codex and Claude Code, and the WhatsApp gateway), shows how much space each one takes on your disk, and lets you download or remove those that can be managed there. Removal asks for confirmation, refuses a component while it is in use, and never follows links or junctions out of the Charles data folder. An interrupted removal is cleaned up at the next start.
- **Subagent command execution under Full Access.** Write-capable subagents running under **Full Access** (including Git worktree copies) can now run shell/code/test commands across all providers without escalating parent permissions; read-only tasks (`write: false`), second-opinion reviews, `Ask`/`Auto` sessions, and untrusted turns remain command-free.
- **AI extensions on their own.** Enabled AI extensions are now proactively used on their own without needing to be named in the prompt.
- **Low-quota warnings per chat.** The low-quota warning is now shown once in each chat, with a second warning when the remaining quota reaches 3 %.
- **Signing readiness.** The release workflow can sign `Charles.exe`, `charles-helper.exe`, and `CharlesSetup.exe` (via `SIGNED-FOOTER-V1` certificate-aware footer reading) with a PFX certificate once secrets are configured, generating SHA-256 checksums from the signed binaries. Local/CI builds without signing secrets skip signing safely. See [docs/SIGNING.md](docs/SIGNING.md).
- **Winget and Scoop manifests.** The repository now contains Winget and Scoop manifests and a script that stamps the version and the SHA-256 of the setup ZIP into them. They are not published yet. See [docs/PACKAGE-MANAGERS.md](docs/PACKAGE-MANAGERS.md).
- **README.** The flat 8 GB disk-space estimate is replaced by the sizes of the optional parts.

## v1.2.6 Stable — December 25, 2026

- **External MCP servers (`Settings → MCP Servers`).** Add and manage your own local (`stdio`) and remote (`Streamable HTTP`) MCP servers using pure Node.js with zero extra runtime dependencies. Local stdio servers run directly without shell concatenation, preview the exact executable and working directory before launch, isolate environment variables, and encrypt secrets with Windows `safeStorage` (refusing plaintext fallback when unavailable). Remote HTTP servers require HTTPS (with an explicit opt-in for loopback development), reject cross-origin auth redirects, enforce response size limits, and never replay write/delete calls after a mid-flight drop.
- **Unified tool catalog, dynamic tool selection, and multi-service internal MCP.** Replaced the rigid 4-tool cliff with deterministic Auto / Direct / Search-based selection calibrated per provider budget, Turkish/English intent matching, negative-exclusion handling, and untrusted-content isolation. Split internal Charles tools into isolated loopback services (`charles_subagents`, `charles_code`, `charles_web`, `charles_memory`, `charles_external`) with per-service 256-bit Bearer tokens and `Origin`/`Host` guards so slow web calls no longer block fast code lookups.
- **Per-tool permissions, live approvals, and local metrics.** Every built-in and external tool carries a side-effect badge and a 4-level permission setting in **Settings → MCP Servers** (`Block`, `Ask every time`, `Allow for this session`, `Always allow`, plus `Allow in this project` on live chat approval cards) enforced server-side with symlink/junction boundary checks, schema/fingerprint change re-prompting, immediate revocation, and non-focus-stealing live approval cards in chat. Bounded local tool statistics (`Settings → MCP Servers → Statistics`) report calls, retries, p50/p95 latency, and schema cost while excluding temporary chats.
- **Proactive AI extensions and automatic Graphify updates.** Enabled AI extensions now instruct models to use their tools proactively without waiting to be named in the prompt, prioritize primary query/analysis tools in direct selection slots, and automatically build/refresh `graphify-out/graph.json` in the background whenever Graphify is enabled with write access.
- **Background subagents and structured events.** Added optional `background: true` batch execution on `run_subagents` and sequenced `agent.*` lifecycle events isolated per chat.
- **EVREN reliability fix.** Fixed empty EVREN responses when high-effort reasoning hit `max_tokens` or an empty SSE frame arrived, fixed UTF-8 chunk flushing and duplicate `tool_calls` accumulation, and pruned stale `reasoning_content` during history shrinking.
- **Workspace UI refinements.** Added a sidebar **AI Usage** toggle button directly above **Settings** with an upward-opening, multi-language provider list (vertical rows with flat colored dots, daily/token labels for EVREN, and click-only toggle). Removed top-bar icon hover glow so only active panes/controls highlight, and suppressed transient outside-folder notices during automatic file previews.

## v1.2.5 Stable — December 24, 2026

- Redesigned the operation timeline in both views with 16 line icons, command details, copy actions and distinct image inspections and previews.
- Added interactive HTML and SVG tabs beside Terminal.
- Added isolated Git worktrees for project writers, batch messaging and image transfer between the lead and delegated agents.
- Restored connection controls and status on both Google service cards.
- Replaced the feature tour with a linked guide and new screenshots, including three module windows.

## v1.2.4 Stable — December 24, 2026

- **Local models.** Search 18 opt-in builds by name, including Gemma, DeepSeek, Mistral and Forgotten Abomination. Each entry shows the size, estimated memory requirements and hardware fit. Downloads resume and each file has a pinned SHA-256.
- **Images, AI Extensions and subagents.** The settings list identifies features that need a separate Qwen3.5 4B download. Text chat remains available without it. [Model table](docs/USER-GUIDE.md#models-on-this-computer)
- **Chat.** The step counter keeps its position and spinner while results arrive. Status dots have no glow. The input shortcut hint is gone. Continuing with the same model dismisses the quota warning in the saved conversation too.
- **Taskbar icon.** Start Menu root shortcuts left behind for deleted `charles-host-*.exe` copies (with an empty icon) are removed automatically, and live host shortcuts are repaired to point to `Charles.exe` with its icon so Windows no longer shows a blank taskbar icon.
- **Voice preview.** Changing the speech engine updates the preview voice. The settings protect the latest selection from older responses.
- **Internet access for the AIs.** **Settings → Access** has a new switch, off by default. When it is on, the chosen AI can search the web and read pages for any message you write. EVREN and local models search Wikipedia and read pages whose address is known; they have no general web search. GitHub Copilot only opens pages. Messages with outside content never get it, and the network permission of commands does not change. It works in normal chats too. Antigravity could only search there, because its command-line version gives the model no page reader; it now opens pages with the one of Charles, which reads public addresses only.
- The remaining texts of v1.2.3 are now in German, French, Spanish and Chinese.
- **Subagents really work at the same time.** Every task of a call starts at once, on the same connection and in the same folder too. Antigravity agents no longer take turns: each has its own profile. Only a task that needs the result of another one waits, and Charles no longer guesses that from words in the task. Agents that edit files together are told about each other's tasks. An extra instruction during an Antigravity, Cursor or Copilot answer no longer cancels its subagents.
- **The main AI is told when its subagents are done.** It no longer looks at them every few minutes. It hears from them when all are finished, and at once when one fails or you stop one; the others go on, and it does not restart what you stopped. Cursor ends every tool call after a minute, so its answer pauses there and Charles continues the same conversation when there is news.
- **Less usage for the same work.**
  - Waiting for subagents costs nothing: the 50-second rounds, each of which read the whole conversation again, are gone. An instruction you send meanwhile still arrives at once, and each result is handed over once.
  - Long conversations are summarised earlier: Codex at 150,000 tokens instead of about 245,000, Claude Code at 200,000 instead of about 400,000.
  - GPT keeps its conversation when the hourly model check runs, when the PC wakes up and when a project file changes. Your saved memory goes to it once instead of with every message.
  - The chat history sent to the other AIs is at most 80,000 characters instead of 160,000. The beginning and the newest messages stay whole.
  - Filing chats and sorting mail use a light model on Codex, Claude and Antigravity. On Claude and Antigravity these jobs asked for a model name that no longer exists and failed.
- **Antigravity’s model list** shows only what your account really has. “Pro” and “Flash” were two rows written into Charles; they stayed after Google had removed both models. A chat that still uses one goes on with Auto. When Google refuses a model, Charles says so and reads the list again.
- **Steps of an answer.** One failed step no longer marks the whole list as an error. The header is green when every step worked, red when none did, and yellow with the number of each in between. Coloured dots replace the tick and the exclamation mark.
- The installer comes with Codex 0.180.0, Claude Code 2.1.357, Antigravity 1.6.3 and Cursor 2026.12.23.
- **Hand over the work.** The low-usage notice has a third button. The AI of the chat writes a prompt with what you asked for, what is done and what is left, and Charles puts it in the message box. Pick another model and send it. If that AI can no longer answer, Charles prepares the text from the chat history.
- **Push to talk outside Charles.** Ctrl+Alt+D in another program now writes into the field you are typing in instead of opening the panel. The **Copy** and **Close** buttons on the card with unwritten text can be clicked while the panel is open. Browsers that name their text box a moment late are no longer mistaken for a changed field.
- The message “Voice action stopped.” disappears after five seconds, and so does the reason the voice assistant closed.
- WhatsApp now suppresses startup backlog before it reaches the notification queue. A short connection break keeps the cards on screen, a new message is no longer lost while the gateway writes its database, and opening a card keeps messages the gateway has not stored yet.
- An answer written as bold questions with short lists stays readable text; only a real choice becomes a question card.
- Stopping a CLI-Anything command, or its time limit, ends every program it started.
- Resetting all data also moves the pictures and videos of the chats into the backup folder.
- Voice Assistant has a dedicated microphone icon. Multiple-choice prompts use Charles question cards.
- Added the optional CLI-Anything integration for main agents and delegated tasks. Children can discover harnesses and design new ones. Command execution stays with the full-access main agent.
- Added local illustrated MP4 creation with FFmpeg and Turkish or English Piper narration. Gemini Omni generation is a separate, confirmed API request.
- Updated the module guide with FRP Atlas and clarified subagent permissions.

## v1.2.3 Stable — December 21, 2026

- **Local-first Voice Assistant (`Settings → Voice Assistant`):** Replaces Gemini Live with local CPU Whisper speech recognition and unified Turkish/English command routing. Media controls, volume changes, app launches, and Charles tools run offline on your computer without sending microphone audio to the cloud.
- **Independent language, AI provider, and speech engines:** Open **Settings → Voice Assistant** right below **AI Models** to choose the spoken language (Turkish or English), pick a connected AI account (**Claude**, **Codex**, or **Antigravity**) for requests that need AI, and choose between **Built-in Piper TTS** (bundled offline CPU neural voices for Turkish and English), **Microsoft William Multilingual** (official Azure AI Speech `en-AU-WilliamMultilingualNeural` for both Turkish and English), or **Google TTS** (**Fenrir** default). If Microsoft or Google quota runs out, a key is missing, or you’re offline, Charles automatically switches to **Built-in Piper TTS**. **Get the key with Charles** walks you through creating the free Azure Speech key step by step, checks it and turns the voice on. Existing encrypted Gemini Live keys stay encrypted with one-click migration to Google TTS or removal.
- **Natural voice flow, access-aware approvals, and browser commands:** Single-stream microphone handoff keeps the words right after “Hey Charles” intact, supports follow-up windows (off, 5, 8, or 15 seconds) and unified WebRTC AEC speech interruption across all three speech engines, respects your Access mode (no confirmation prompts under **Full Access**; app/web/message/smart-home confirmations under **Ask**), opens the browser/internet and popular sites directly, grants voice AI turns your real access permissions, and includes a **Read this reply on this PC** button using Built-in Piper TTS.
- **Smooth extra instructions across providers:** Sending an extra instruction while **Claude**, **Antigravity**, **EVREN**, **Cursor**, **GitHub Copilot**, or **Abacus AI** is working no longer prints a stopped-response error. Claude accepts mid-turn instructions directly. Antigravity now continues in the same conversation where it was stopped instead of starting the task over, and the remaining providers receive the notes and steps completed so far along with the follow-up instruction.
- **Panel messages.** Pasted pictures finish loading before an extra instruction goes out. The panel keeps the instruction and thumbnail visible during delivery.
- **Activity steps.** Antigravity, Claude and EVREN keep progress notes apart from the final answer, and second-opinion review notices stay in chronological order inside the active turn’s steps list. Charles also removes matching duplicates when displaying older Antigravity and Claude chats.
- **Claude subagent effort.** Choose a default under **Settings → AI Models → Claude** or specify the effort per task, including Max on supported models.
- **Faster, breath- and echo-resistant Voice Assistant:** CPU Whisper pairs Silero VAD with active-frame breath/hiss filtering, WebRTC AEC output routing with onset/post-speech cooldown and echo suppression, real fast provider model selection (strictly isolated to the chosen account), responsive Island Voice Assistant settings, and broader Turkish/English routing for Charles built-in tools (such as the scientific calculator and color picker) and desktop apps.
- **Direct file access and long-running subagents:** Under Automatic (project) or Full Access, subagents across all seven providers can read, create, and edit authorized files without shell access (and read-only reviews keep full read reach under Full Access). Long MCP subagent runs now continue seamlessly past 3-minute client timeouts via `wait_subagents`, activity-based timeouts, and automatic effort normalization across providers.
- **Live usage notices:** A low-usage notice now follows the remaining allowance in the chat, in reopened chats and in the notification bubble, and shows **Renewed** once its window resets. Small shifts in the reset time no longer raise a second notice for the same window.

## v1.2.2 Stable — December 20, 2026

- Hey Charles, dictation and file transcription use the CPU-only Whisper build from v1.1.9. Each job releases its model when it finishes. Wake checks run with one thread at lower priority.
- Settings → Performance retains Low memory mode. Charles now uses the slower pointer polling and voice meter updates by default, so the separate Low usage switch has been removed.

## v1.2.1 Stable — December 20, 2026

- GPT receives PDF text in chat even without file tools. Charles processes every page, using local OCR or page images for scans and mixed documents.
- Text chat and Gemini Live can open Charles tools, including the scientific calculator and color picker, and create reminders. Calendar requests use the connected Google calendar or a local Charles reminder when disconnected.
- Live waits for the user's words when a tool call arrives early. Voice visualizations and pointer handling do less work during calls.
- Hey Charles detects softer speech and reuses its GPU model between checks while listening. Low memory mode shortens model retention. The separate Low usage mode limits background work and uses CPU-only Whisper for wake checks, dictation and file transcription.
- WhatsApp notifications can close automatically after 15 seconds. The option is off by default and protects replies being composed.

## v1.2.0 Stable — December 19, 2026

- **Local dictation** starts loading Whisper Small when you turn on the microphone. On GPUs that support Vulkan, Charles keeps the model ready for 45 seconds after each use. If the GPU is unavailable, dictation falls back to the CPU.
- **Claude and Gemini (Antigravity)** now show their own progress messages alongside tool steps.

## v1.1.9 Stable — December 19, 2026

- The island strip can stay visible, hide completely or appear on the desktop. The invisible strip accepts hover at the top edge and lets clicks through. General now has separate Island Settings and Sounds sections, with three timing presets. Each delay stays aligned with its switch.
- Expand Spotify for playback, Windows master volume (even with Spotify closed), synced lyrics from LRCLIB and recent tracks. Lyrics lookup can be disabled in Island Settings.
- Services has a globe icon. Antigravity can use its built-in image-generator when a direct image tool is unavailable.
- The README now highlights the island, file tools, downloads, workspace, cross-provider subagents, AI Extensions and notifications.

## v1.1.8 Stable — December 19, 2026

- Charles processes Claude and Antigravity output one step at a time. Large intermediate logs no longer count toward a single response limit. Codex can skip oversized progress notifications, and EVREN can shorten older tool results.
- The **"Creating image"** card no longer appears when the AI only writes code or text that names Charles's drawing tag, and that text is no longer cut. A real drawing completes its card as soon as it is ready instead of waiting for the end of the turn.
- Stopping an answer or an extension command also ends the programs it started. Long command logs keep their final lines, where errors and test totals appear.
- Extension choices carry over to branches and edited messages. Links and extensions picked in an empty chat survive a switch to project mode. Chat search treats dotted and dotless i alike, so "api" finds "API".
- The UI inspector reports page errors again and gives up on pages that never load. The calculator handles exact quarter turns in degrees without rounding nearby angles to zero. Project notes get unique ids.
- Drawing examples in Markdown code stay visible as text. EVREN keeps the final error lines of long commands, and AST search reports incomplete results.
- Moved symbol searches, repository maps and graph queries off the desktop UI thread. Streaming redraws now slow down during native Windows moves, including long answers.
- Fixed Windows npm checks, per-chat extension selection after a folder change, and project context updates when two summaries have the same length. Temporary chats no longer read or write the project ledger.
- Pinned and verified the TypeScript parser and Graphify wheel. Building a graph leaves existing editor integrations alone. Verification and graph builds require command access.

- Added **Settings → AI Extensions** directly below **AI Models**, and renamed the external integrations page from **Plugins** to **Services**.
- Included 13 built-in AI extensions across **Token & quota saving** (RepoMap, Graphify knowledge graph, Command & Log Compactor, Concise Reply), **Code quality** (Context7 live docs, Symbolic Code Navigation / LSP, ast-grep structural search, Plan & Grill-Me / TDD coding disciplines, Auto Code Verification, Project Decision & Task Ledger), and **UI / UX design** (Visual UI Inspector via Charles’s hidden sandboxed Electron window, Design System / `DESIGN.md`, shadcn/ui component catalog).
- All AI extensions start turned off with zero token overhead. Optional external tools (`Graphify`, `ast-grep`, deep LSP runtime) download on demand into `%APPDATA%\Charles\ai-tools` with HTTPS allowlisting, SHA-256 verification, live progress, and one-click removal.
- Unified extension tools across connected providers (Codex, Claude Code, Antigravity, Cursor, GitHub Copilot, EVREN, and Abacus AI) with an automatic **Lazy Tool Router** when more than 4 tools are active to prevent MCP schema bloat.
- Added a panel-mode **AI Extensions picker** right beside `@` in the message composer so you can toggle ready extensions on or off per chat.
- Fixed a Windows panel drag problem that returned as long replies scrolled. Offscreen messages no longer cancel the title bar drag area used by Windows Snap. Charles also reduces redraws during a move and saves the final window position after release.
- Stability fixes for v1.1.7 features: prevented repeated chat branching from stacking suffixes endlessly, distinguished busy side questions from chat-switch errors, guarded unflushed history forks in `HistoryDB.user`, positioned the `@` menu after rendering, guarded empty quota actions, and removed a leftover unused translation row.

## v1.1.7 Stable — December 19, 2026

- Branch from a completed answer or ask a temporary follow-up in the side panel. Opening a side question from the island brings the conversation into the workspace.
- Link chats and entire projects from the @ picker. Folders expand for selection. Linked context stays available in the island without taking up space.
- Temporary chats stay out of local history and automatic filing until moved into a folder or project. You can export or delete them during the session.
- Optional automatic second opinions use connected models and announce the review in chat. Agent cards and their animated Slimes stay in the workspace.
- Open a standalone scientific calculator from Tools, with angle modes, variables, statistics and a formula preview.
- Optional File Explorer commands open selected items in Charles, Convert, Send or File shelf. The classic menu is available when Windows declines modern registration.
- Low quota alerts show remaining usage and reset times in one compact card. Keep the current model without posting another message, or expand the list to switch providers.
- Branching selects the new chat, reveals its folder and focuses the composer. Open Side question from the chat header. Background file changes collect tabs without opening the panel.
- Read-only subagents can inspect folders named in their task under Full access. Gemini resolves relative paths from the assigned folder.
- Installed copies register File Explorer commands on first launch unless you previously disabled them.
- Improved title-bar dragging during streaming, question button contrast, composer alignment, review notice spacing and the Performance settings layout.

## v1.1.6 Stable — December 18, 2026

- Both the installer and the update migrate each Windows profile's chat history to SQLite on first launch. The original JSON stays on disk as a backup.
- Opening the chat list loads room details only. New messages and completed steps are saved incrementally.
- Attachment thumbnails are stored once in the local image folder and loaded near the viewport. Exported chats still include their previews.
- Editing a message shares earlier events between versions. Deleting one version preserves the other.
- Recent chats lists only unfiled conversations. Opening a folder loads its chats on demand. Search also finds chats inside collapsed folders.
- Long chats load in pages. Scrolling back retrieves older messages with their original edit positions.

## v1.1.5 Stable — December 18, 2026

- Panel windows use native Windows dragging so Snap layouts appear when dragging to the top edge.
- The narrower subagent panel shares the chat background. Compact cards vertically centre the agent name, full provider and model, and assignment beside the Slime. Status labels replace the expand arrow beside the text; response snippets remain in the task conversation.
- The panel header shows only its title and controls, without an aggregate status count. Cancelled tasks use orange status text; running tasks use grey.
- Subagents are shown only in the panel. In island mode they continue running in the background; switch to the panel to view their progress and results.
- Interactive, accessory-free Slimes use each provider's colour and remain beside completed, failed and cancelled tasks with green, red and orange status animations. Three quick clicks trigger a whole-body dizzy spin, then restore the current task animation. Hover boxes and tooltips have been removed.
- Open a task to follow its request, public activity and response in a compact chat view. Tool images appear in activity steps and open at full size when clicked.
- Subagent timeouts are reported separately from user cancellations.
- Tools → Clipboard shows text, images and file groups copied during the current Charles session in a grid, with copy, pin and remove controls.
- Tools → Download Manager is built in, with refreshed controls and notification buttons. Link detection is on by default; download MP4 or MP3 from the notification, or choose a time range in the island to download a clip.

## v1.1.4 Stable - December 18, 2026

- Windows taskbar and shortcut icons now use the embedded Charles launcher icon to prevent blank document icons.

## v1.1.3 Stable — December 18, 2026

- Opening the sidebar resizes the dashboard and chat in narrow windows. Chat tools wrap when space is limited.
- Preview inline Markdown while typing. Sent messages support Discord-style underline and distinct heading sizes.
- Enter still queues follow-ups. Ctrl+Enter retains its immediate intent during startup or a pending Codex instruction.
- Follow-ups use a dashed bubble without an extra label. Pictures sit above the text.
- Updated the screenshots and documented chat transfer, subagents and keyboard controls.

## v1.1.2 Stable — December 17, 2026

**Subagents**
- Replaced pre-turn message scanning with real agent-controlled subagent tools (`list_subagent_providers` and `run_subagents`). The main AI decides on its own — or when you instruct it — whether to delegate, which connected providers and concrete models to call, and whether tasks run in parallel or in stages (`dependsOn`) before reviewing the findings and writing the final reply.
- Supported as main agent for calling subagents: **OpenAI Codex (GPT)**, **EVREN**, **Claude Code**, **Antigravity**, **Cursor** (Chat mode), and **GitHub Copilot**. **Abacus AI does not support calling subagents as the main agent** (if signed in, it can still run as a delegated subagent).
- Fixed a startup wiring bug that caused non-Codex subagents (EVREN, Antigravity, Claude, Cursor, GitHub Copilot, Abacus AI) to fail immediately with "Sağlayıcı yöneticisi hazır değil."
- Subagents now receive read-only access to folders named in the chat, along with recent chat context and attachments, so they can inspect project files directly.
- EVREN's file reader now extracts text natively from Word (`.docx`), PowerPoint (`.pptx` / `.ppt`), and PDF (`.pdf`) documents inside open folders.
- Dependent subagent tasks (`dependsOn`) wait until upstream subagents finish and automatically receive their findings before starting, while independent tasks run in parallel.
- Subagent summaries returned to the main model include each task's provider and concrete model, and untrusted turns or nested subagents cannot spawn further subagents.

**App window**
- Moved the subagents view from above the message box to a clean, minimal right-side column (alongside Files and Change review), with a toolbar toggle button, resize handle, auto-open when subagents start running, clean human model names, and a structured task list without pill clutter.
- Aligned step summaries (`İşlem adımları` and single-step lines) flush-left with assistant replies in the app window, and included the target folder path on Claude file-search steps.
- Balanced button spacing, icon sizing, and vertical alignment across the app window's composer bar (effort picker, microphone, live voice, stop, and send buttons).
- Fixed primary action buttons on in-chat suggestion cards (such as low-quota model switch prompts) appearing white-on-white inside the app window.

## v1.1.1 Stable - December 17, 2026

**App window**
- The sidebar search field fills the space beside Import. Results match chat titles and messages without repeating grouped chats.
- Conversations and the message box expand together. The controls stay at the edges.
- Your messages show the date and time above the bubble and Copy and Edit below it. Copy keeps the original formatting.
- Provider and model names wrap without clipping. Slime is larger, with Charles and the current version underneath.
- Returning to the island no longer reveals the skip button unless you use keyboard navigation.

**WhatsApp**
- Muted and archived chats stay quiet across linked phone and device IDs, including late photo updates.
- Notification cards show available profile pictures and fall back to initials.

**Documentation**
- Refreshed the screenshots and added an example conversation in the app window.

## v1.1.0 Stable — December 17, 2026
**Look**
- Charles is now black, grey and white everywhere: the app window, the island, Settings and the notification cards. The cream and blue colour choices are gone from Settings → Appearance.

**App window**
- The dark sidebar keeps chats and projects together, with Slime above the list.
- Each reply shows the provider, model and time. The chat title appears once. Steps stay with the reply.
- Review file changes alongside the chat. Expand a file to see the diff or undo a change.
- The app window no longer stays above other windows. Its smaller minimum size fits more Windows Snap layouts.

**Messages**
- Press Enter during a reply to queue a follow-up. You can edit, remove or send each message immediately with its attachments.
- Ctrl+Enter sends the current draft immediately. Codex continues the same turn. Other providers stop the current reply first.
- Copy part of an equation to reuse just that expression. Pasted equations appear as math in the message box.
- A file's name no longer stays behind as a stray bubble in the middle of the window after the message with that file was sent.

**Moving chats between computers**
- Export a chat from its menu (in the chat history on the island, or with ⋯ in the app window). Charles asks where to save it as a `.charles-chat` file.
- Import it on any computer with the import button beside the chat search. It opens as a new chat, with its pictures.

**Projects and subagents**
- Start a project with a folder named in chat or let Charles create one in `Documents\Charles\Projeler`. Each chat remembers its folder. Only a path written as a folder becomes the project, never the folder of a file you mentioned.
- Ask specific providers to work together or let Charles choose a connected provider for each task. Follow their progress above the message box.

## v1.0.10 Stable — December 15, 2026
- **AI tools and new models update reliably:** on some laptops new versions of the Codex and Claude tools, and newly released models, did not show up even after restarting Charles several times. A failed download used to block further tries for an hour, a large file being scanned by Windows Defender could not be put in place, and closing Charles in the middle of a download threw the download away. Charles now tries again at every start and shortly after a failure, continues an interrupted download where it stopped, waits for Windows Defender, and works better behind proxies, VPNs and slow Wi-Fi. Claude Code is updated to 2.1.347.
- **Model picker in the app window:** no stray frame around the model button any more, and the model list always opens above the side columns instead of behind them.

## v1.0.9 Stable — December 14, 2026
- **New models show up by themselves:** newly released models (for example new OpenAI models) did not appear in Charles, because the bundled tools were too old and updates did not bring newer ones. Now:
  - The installer comes with Codex 0.177.4 and Claude Code 2.1.346.
  - At every start, and every six hours, Charles checks for newer versions of the Codex and Claude tools, checks that the download is genuine and uses it, without opening a console window. This also reaches people who update through Charles itself.
  - At every start, and every hour, Charles refreshes the model lists of every AI you are signed in to. The model picker and Settings → Default model update while open, without interrupting a chat or changing your selected model.

## v1.0.8 Stable — November 30, 2026
- **No limit on the number of chats:** at 200 chats Charles refused to open a new one. The limit is gone.
- **"Ek talimat yaz…":** the hint in the message box while an answer runs was cut off. It is now short in every language.
- **Cursor with Full access or named folders:** Cursor was refused every read, write and command, even with Full access, because its chat folder in Charles carried settings that deny everything. A Cursor chat that may reach files now runs in a folder of its own for that message.
- **GitHub Copilot with Full access:** Copilot refused simple things such as listing a folder. With Full access it may now use all its tools on every path. Web pages stay closed.
- **EVREN with files and commands:** EVREN has no tools of its own, so Charles now gives it some: list a folder, read, find and write files and, with Full access, run a PowerShell command. The same rules as for every other AI apply, Charles checks every step, and each step shows in the chat (at most 25 per answer).
- **EVREN "model is full":** when an EVREN model is busy, Charles now says so and suggests another EVREN model instead of saying the service cannot be reached.

## v1.0.7 Stable — November 30, 2026
- **Files and folders with every AI, as with Codex:** Claude used to say it had no file tools in a chat, Antigravity refused a message naming two folders, and only Codex could write files with Full access. Now Claude, Antigravity, Cursor, GitHub Copilot and Abacus AI follow the same rule as Codex:
  - **Folders and files you name:** as many as you like. In a chat every AI can read them. In project mode they count like the project folder. A folder stays open for the rest of that chat.
  - **Full access:** every AI may read and change files anywhere and run commands.
  - **A chat without a path** stays without tools, and the AI tells you to write the folder's path.
  - **Never opened:** drive roots, Windows, Program Files and Charles' own folders. A message that carries a mail or other outside content gets no file access.
  - Antigravity no longer asks "Bu klasör proje olarak kullanılsın mı?".
  - Codex may now read the files and folders you name in a chat too.
- **Also fixed:** in project mode with "Approve for me", Claude could change files outside the project. It now works only in the project and the folders you named.

## v1.0.6 Stable — November 27, 2026
- **Notification cards that could not be closed:** sometimes no card took a click (× did nothing, mail and WhatsApp cards opened nothing) until Charles was restarted. It happened after the card window had been hidden and shown again, for example around a full-screen program, a focus session, a screen capture or a WhatsApp reply. The cause was found and fixed. Cards that come back after full screen or a focus session may appear up to a second later than before.
- **The island coming and going over a full-screen program:** the island came back over a full-screen program every five seconds and hid again, with the cards. It now stays hidden until you leave the program.
- **Cards follow the island at once:** when the island moved, the cards followed a moment later. They now move together.

## v1.0.5 Stable — November 26, 2026
- **Charles not starting ("Charles başlatılamadı"):** on one PC, for a while after Windows started, Charles' own copy of Electron could not start its window. Charles now starts again by itself from an unchanged copy instead of showing the error. For that run Task Manager says "Electron" instead of "Charles"; the next start is back to normal.
- **Notification cards that could not be closed:** Charles now notices when the card window stops taking clicks and makes it again, at most three times in two minutes.
- **The island behind a full-screen Edge:** the island now comes back on top as soon as nothing is full screen in front.
- **The taskbar over a full-screen video:** while a full-screen program is on the island's screen, the island is now hidden instead of only moved under it, and comes back afterwards without taking the focus.
- **Message box:** the extra ring around the message box when using the keyboard is gone.

## v1.0.4 Stable — November 25, 2026
- **The island chat folding right after opening it:** Charles' own notification card took the focus from the island in some cases. Fixed.
- **Notification cards:** a click runs the card's action once, even with fast repeated clicks. A card that cannot be opened now says so. Cards that close by themselves keep their own timer.
- **Subagents from an earlier chat in a new chat:** a new chat could get the number of an older one and show its subagents. Chat numbers are no longer reused, and a turn with subagents finishes in the chat it started in.
- **Full-screen programs and the taskbar:** Charles touches the taskbar much less while a full-screen program is in front, and a WhatsApp reply being typed no longer pulls the focus from a video that goes full screen.

## v1.0.3 Stable — November 21, 2026
- **Blue palette:** disabled buttons are readable again.
- **Settings drop-downs:** Language, Access, Island size and Colour palette use Charles' own picker instead of the Windows one, with full keyboard use.
- **Adding modules on the island:** buttons no longer get cut off in the narrow Settings, and the island no longer closes while the file dialog is open.
- **Google connections:** the cards show clearly whether Google is set up, connected or needs a new sign-in, with Check connection and Re-authorise buttons.
- **Subagents:** the tracker moved to the top of the island chat as a small bar that opens a list. Subagents start only when you ask for them.
- **Message box:** sent files leave the box at once and come back only if sending fails.
- **Notifications:** cards no longer get stuck, and the island chat no longer closes right after opening it while a card is visible.
- **New chat after a restart:** no subagents of an earlier chat show up in it.
- **AI usage panel:** the hover bubble with the update time is gone.

## v1.0.2 Stable — November 21, 2026
- **Full-screen games and videos:** notification cards never take the focus from a game and wait while a full-screen program is in front. The taskbar no longer stays over a full-screen video.
- **GitHub Copilot usage:** shows real figures when your plan shares them, and says so when it does not.
- **Antigravity usage:** read automatically at start, after a switch and after answers.
- **Audio files in the chat:** mp3, wav, m4a, aac, ogg, flac and webm (up to 100 MB). They are transcribed on your computer, and nothing is sent to an outside transcription service.
- **Subagents:** ask Charles to split work into subagents; up to six tasks run (three at a time), each with live status, and the main answer brings their findings together.
- **Switches:** easier to tell on from off.
- **Blue colour palette:** Settings → Appearance → Colour palette.
- **Modules:** can ask for access to a folder you choose.

## v1.0.1 Stable — November 17, 2026
- **Message box:** the "Next message: …" line above the box is gone; the model button already shows the model.
- **A picture being made:** the animated card is back, and it stops moving as soon as the picture is ready, failed or was stopped.
- **Steps of an answer:** the header says how the whole answer ended ("Done", "Partly done", "Not finished", "Stopped") instead of showing the worst step.
- **Taskbar over a full-screen video:** Charles now puts its windows right under the full-screen window, so the taskbar goes away at once.

## v1.0.0 Stable — November 15, 2026
- **First stable version.** The label under Charles now reads v1.0.0 Stable. Your chats, settings and connected accounts stay as they are.

**Look and wording**
- **One design:** one accent colour, one set of corner sizes and one set of text sizes across the island, the app window, Settings and the notification cards. Small texts on the island are larger than before.
- **Voice chat bars:** drawn again from scratch: even, symmetric and never cut off.
- **Version line:** the green dot next to the version is gone. It still appears, in its warning colour, when the chosen AI's allowance runs out.
- **Notifications:** every card looks the same: a line icon, a title, the text and a button that says what a click does ("Let Charles explain", "See what's new", "Show in folder"). No emoji, and every card is translated into all six languages.
- **Settings, plainer:** fewer emoji and arrows, shorter descriptions. A connected account shows one status line, each card has one main button, and every check button is called Check connection.
- **Removed from Settings:** the "Try expressions" panel and the "coming soon" GitHub card.
- **WhatsApp card in Settings:** its state is shown in one place: off, waiting, the QR code, an error, or connected.
- **Default model:** Charles' own list, grouped by AI, with search and full keyboard use. A saved model that is no longer offered is marked as unavailable.
- **Chat:** a quieter empty chat, your own message as wide as its text with the edit pencil on hover, and a one-row chat history header.
- **Island:** calmer weather panel, tools as simple tiles, a cleaner timer and system monitor.
- **App window:** the message box is at the top of the home page with the cards below it, the home page has "Reset layout", and several layout bugs are fixed (scroll bar on the cards, dialogs under the window buttons, a shrinking message box, overlapping cards).
- **Welcome tour:** shorter, in Charles' own voice, offering every AI connection.
- **Tooltips:** icon buttons and cut-off names show a small tooltip on hover or keyboard focus.
- **Keyboard:** the first Tab offers "Skip to the message box", focus rings show when you use the keyboard, and Esc in Settings returns the focus where it was.
- **Languages:** sentences with a name or a number inside are translated too, and labels follow a language change at once.
- **Weekly summary and Usage summary:** one design for both, with clear charts. A value that was not measured shows "—", never 0.

**Behaviour**
- **Full-screen games and films:** cards no longer come up over a full-screen program, and Charles does not take the focus or flash his taskbar button while one is in front. What waited is shown when you leave it.
- **"Hey Charles":** steady background sound no longer makes Charles listen every few seconds, and near spellings such as "Hey Chars" wake him.
- **Archives:** files with Chinese, Japanese, Russian, Greek or emoji names can be packed and opened as ZIP, TAR and TAR.GZ.
- **Sleeping Charles:** the "z" letters leave at once when he wakes up.
- **Reminders and accounts:** no emoji in reminder titles, sign-in errors stay visible until you act, and modules fall back to a working model.

**Speed and memory**
- **Less work while idle:** a sleeping Charles is drawn 8 times a second instead of about 53, and he is not drawn at all while hidden. The notification window closes when it is not needed.
- **Smaller page:** only the chosen language is loaded, and formulas load with the first formula: about 6 to 8 MB less memory.
- **Low memory mode (optional):** Settings → Performance. About 200 MB less memory, a little more processor use during animation. Takes effect after a restart.

**Safety**
- A message that carries outside content (a mail, or what Charles read when you dropped him on a window) turns web search off for that message.
- "Remember this" saves one line of at most 300 characters.
- A converted file never replaces an existing one.
- Unsafe archives (links, device files, unreadable entries) are refused.
- A program or script written by an AI is shown in its folder instead of being started.
- The installer and the update bring Electron 44.11.3 with its security fix.

## v0.9.27 Release Candidate — November 12, 2026
- **EVREN connects with the key alone:** paste the key and connect. Wrong keys, connection problems and EVREN's own errors each have a clear message.
- **Shortcuts:** "Saved" goes away by itself, errors stay until you act, and long key combinations are shown in full.
- **Accessories keep their place:** the bow tie, scarf and the like are behind what Slime holds, and the moustache is no longer cut off.
- **The chat stays where you were:** moving the island, switching windows and loading older messages keep your place.
- **Small island a little larger:** 3/4 of Large instead of 2/3.
- **New AI connection: GitHub Copilot,** through GitHub's own command line tool, which you install yourself. The model list is your plan's own and follows changes. In a chat it runs without tools; in Project mode it can read and edit, never run commands.
  - Earlier builds of this version also had Kimi and OpenCode connections; they were taken out again before the release, and what they left behind is cleaned up.
- **Converter and Turkish letters:** PDFs with ş, ı or ğ in their names convert again.
- **Steps of an answer:** a compact list that opens only when there is something to show.

## v0.9.26 Release Candidate — November 8, 2026
- **Every shortcut can be changed:** Settings → Shortcuts records a key as soon as you press it and says whether it was saved or why not. Keys are read by their place on the keyboard, so a Turkish layout no longer changes your choice.
- **EVREN lists chat models only,** plus Auto.
- **No "Auto" among the AIs** in languages other than Turkish.
- **Creating images** is translated in every language.
- **One quota notice for Claude** when the hourly and weekly quota run low together.
- **No console window with Antigravity** while making a picture.
- **"Seasonal" outfit removed** from Slime Studio.
- **Download with Charles card** appears in the top-right corner when the island is hidden.
- **Big picture view:** Add to chat, Copy image and Save a copy.
- **The converter does much more:** documents, spreadsheets, presentations, pictures, sound, video, subtitles and archives:
  - **PDF** to Word, Excel, PowerPoint, text, HTML and pictures; scanned PDFs become searchable.
  - **Word, Excel and PowerPoint** files into each other's common formats, PDF, text and pictures.
  - **CSV, TSV and JSON**, **Markdown, HTML and EPUB**.
  - **Pictures** in all common formats, HEIC, SVG and ICO, and turning a picture into an SVG drawing.
  - **GIF, sound, video and subtitles**, and **speech to text** on your computer.
  - **Archives:** ZIP, 7z and TAR made and opened, RAR opened, always safely.
  - Office is used when it is installed (read-only, macros off); otherwise Charles' own tools.

## v0.9.25 Release Candidate — November 8, 2026
- **Stop ends the running command too,** not only the answer.
- **Mail sorting stays on your computer:** new mail is no longer sent to an AI to decide what matters, unless you turn that on.
- **"Approve for me" asks before leaving the project folder** or going onto the network.
- **WhatsApp asks you to check the person** when the name is not saved in Charles.
- **Cursor behind antivirus HTTPS checks** connects now.
- **Claude stays signed in** after long breaks.
- **Big GIFs** no longer crash the island.
- **A message with only files** is sent again.
- **A failed answer stays in the chat** with its reason.
- **Review changes** also lists files changed by commands.
- **Number keys** pick an answer on question cards.
- **"Remember this" at the end** of a sentence works too.
- **Full-screen games and films:** mail bubbles wait until you leave full screen.
- **Pictures with every AI:** Antigravity, Claude, Cursor, EVREN and Abacus AI look at the pictures you add. Antigravity and Claude make pictures too, with the same card as GPT.
- **The + menu follows the AI:** what the chosen AI cannot do is greyed out. Antigravity and Claude can search the web and do deep research.
- **Cursor on the Free plan** lists only the models the plan allows.
- Smaller fixes: Charles' look while reading, grey tones in the colour picker, the taskbar icon, a focus ring on Charles.

## v0.9.24 Release Candidate — November 7, 2026
- **Island size** changes the whole island now, not only the closed one.
- **Charles in Task Manager** shows as Charles with his own icon.
- **CharlesSetup.exe:** the setup is one program. It asks for the language, shows the licenses, lets you choose the folder, keeps your old files if it fails, and Charles can be removed from Windows Settings.
- **Lighter when idle:** fewer frames while Charles only breathes.
- **Files with an extra instruction** can be added while Charles works.
- **No size limit on attachments,** and up to 1000 files per message.
- **Very long texts:** what fits is sent, and Charles tells you which files did not fully fit.
- **Large pictures** fit the window, and Claude and Antigravity take many pictures per message.
- Smaller fixes: the Chat | Project switch, the time beside messages, the welcome card.

## v0.9.23 Beta — November 7, 2026
- **Links in the chat** are light grey and underlined, and long addresses wrap.
- **One message style** in the app window and on the island; your messages stand on the right.
- **Attachments** stand alone above the text, also in the app window.
- **A message with only files** no longer shows an empty bubble.

## v0.9.22 Beta — November 7, 2026
- **Push to talk on Right + Up:** hold both arrows to record, let go to finish; two quick presses start hands-free recording, Esc cancels. Each arrow still works alone.
- **Choosing the push-to-talk key** shows its answer in the card and works without a restart.
- **Attachments** are cards inside the message box, with the full name on hover.
- **A refused message** stays in the box instead of leaving a copy in the chat.
- **One black theme** for Settings and the large panels in the app window.
- **Long chats open quickly:** older messages load a page at a time as you scroll up.

## v0.9.21 Beta — November 6, 2026
- **Settings in the app window** opens every time.
- **File shelf:** dropping a file with a name that already exists no longer freezes Charles while Windows asks what to do.
- **Quick Share in the app window:** an incoming file shows as a card in the window's corner with Accept and Decline. This also covers AirDrop and LocalSend.

## v0.9.20 Beta — November 6, 2026
- **Island size:** Settings → Appearance → Large or Small.
- **Mail dates and Outlook:** adding a date from a mail no longer opens Outlook. With Google Calendar connected the event is added directly; otherwise "Remind" and a separate "Open calendar file".
- **File shelf:** a dragged file looks like a desktop icon with its name under it.
- **Less running in the background:** one small helper instead of five PowerShell processes: fewer processes and about 130 MB less memory.

## v0.9.19 Beta — November 6, 2026
- **Charles goes back by himself** after reading a page or document.
- **The reading frame** shows reliably, and the desktop is no longer taken for a page.
- **Dropped content is for one message:** Summarize, Key points and What I need to do send it once.
- **Editing a message** opens it in its own bubble with Save and Cancel; your draft stays.
- **Push to talk:** the status bubble sits under the island.
- **Performance:** fewer frames when the panel is not in focus, and windows that are not needed close.

## v0.9.18 Beta — November 5, 2026
Release notes are written in English from this version on.

- **System monitor:** live CPU, GPU and RAM charts in Tools, with Current, Average and Peak. Nothing is written to disk or sent anywhere.
- **Push to talk:** hold a key in any app and speak; your words are typed at the cursor. Speech stays on your computer, and nothing is typed into password fields. Off by default (Settings → Shortcuts).
- **Drop Charles on content:** hold him over a page, document or mail, let go, and choose Summarize, Key points or What I need to do. Nothing goes to an AI until you choose.
- **Charles leaves the panel:** drag him out; double-click to send him back.
- **Right-click menu:** Copy, Paste and Ask Charles.
- **Notifications** show in the app window's corner too.
- **Update summary:** the "Charles updated" card opens the notes of the new version.

## v0.9.17 Beta — 5 Kasım 2026
- **Quick Share ile gönderme:** telefonun adresi değiştiğinde gönderim hata veriyordu. Charles artık cihazı yeniden arayıp bir kez daha dener; olmazsa ne yapman gerektiğini söyler.
- **Quick Share ile alma:** telefon bilgisayarı göstermezse paylaşım ekranını kapatıp yeniden açmak gerekebilir.
- **Önizleme pencereleri** ağda ikinci bir cihaz gibi görünmez.

## v0.9.16 Beta — 5 Kasım 2026
- **PowerPoint sohbette:** `.pptx` ve `.ppt` dosyaları eklenebilir. Charles slaytları, tabloları, grafik değerlerini ve notları okur; görsel içeren slaytların resmi de yapay zekâya gider.
- **PowerPoint dönüştürücüde:** PDF, Word, slayt resimleri, TXT, Markdown ve ZIP.
- **Dosya Rafı:** Ctrl+V çalışıyor, satırlarda gerçek önizleme var.
- **Pano:** resim kopyalama, formülleri Word’e kopyalama ve WhatsApp sonrası pano yeniden çalışıyor.
- **Yanıt yazılırken kaydırma:** seçim ve konum korunur; en alttaysan yeni metni izler.
- **Limit animasyonu** yalnızca o anki yapay zekânın gerçek kotasına bakar.
- **“Tamamlandı” ve hata durumu** birkaç saniyede kendiliğinden kalkar.
- **Quick Share ve LocalSend:** biri açılamasa da diğeri çalışır; hatanın gerçek nedeni yazılır.
- Küçük düzeltmeler: panel, görev çubuğu yanıp sönmesi, görsel görüntüleyici, hava durumu kartı.

## v0.9.15 Beta — 4 Kasım 2026
- **Dosya Rafı:** Dosyalar’a eklendi. Bıraktığın dosyaların kopyası saklanır, yeniden başlatınca kalır ve dışarı gerçek dosya olarak sürüklenebilir.
- **Antigravity:** arka planda kısa süre açılan terminal penceresi artık görünmüyor.
- **Gönderilen resimler** büyük açılınca orijinal hâliyle açılır.

## v0.9.14 Beta — 3 Kasım 2026
- **Araçlar:** adacığa yeni kart. İçinde Renk seçici, Zamanlayıcı ve modül kısayolları var.
  - **Renk seçici:** ton ve parlaklık seçimi, HEX · RGB · HSL, son renkler ve ekrandan renk alma.
  - **Zamanlayıcı:** Odak, Geri sayım ve Kronometre; odak bitince mola sorulur.
- **Araçlar’a eklenenler:** Hatırlatıcılar, Takvim, E-postalar, Akıllı ev ve Kullanım özeti.
- **Tasarım:** büyük harfli etiketler normal yazıma döndü, başlıklar inceldi, renkler sadeleşti.
- **Ana sayfa:** büyük Sesli sohbet kartı, altında “Charles’a bir şey sor” kutusu, ortada Charles, sağda Spotify.
- **Sesli sohbet sırasında** adacık kendiliğinden açık kalır.
- **Ekran görüntüsü ve renk seçici** çok daha hızlı açılır; HDR ekranlarda renkler doğru.
- Birçok küçük görünüm düzeltmesi.

## v0.9.13 Beta — 2 Kasım 2026
- **Adacığın ana sayfası yenilendi:** üstte Charles ve “Charles’a bir şey sor…” kutusu, Spotify kartı, Dosyalar, AI kullanımı ve Hava durumu kartları.
  - **Dosyalar:** Dönüştür ve Gönder (Quick Share). Kartın üstüne bir dosya sürükleyince ikisi de açılır.
  - **AI kullanımı:** bağlı bütün yapay zekâlar halkalarla ve sıfırlanma süreleriyle.
  - **Hava durumu:** anlık durum, saatlik ve 5 günlük tahmin.
- **Yeni yazılar** bütün dillere çevrildi.
- **Sohbet | Proje** seçicisi.
- **Mesaj kutusu** yazarken artık kaymıyor.
- **WhatsApp:** Charles kapalıyken gelen mesajlar sessizce gösterilir; sessize alınmış ve arşivlenmiş sohbetler bildirim göstermez.

## v0.9.12 Beta — 30 Ekim 2026
- **Modüller dosya kaydedip açabilir:** Windows’un kendi Kaydet ve Aç pencereleriyle. Ne kaydedileceğini ve hangi dosyanın açılacağını her seferinde sen seçersin; modül başka dosyana erişemez. Ayrıntılar `docs/MODULES.md`’de.

## v0.9.11 Beta — 30 Ekim 2026
- **Uzun sohbette yanıt gelmemesi:** uzun bir sohbette, özellikle formüller varsa, mesajlar yanıtsız kalıyordu. Sınır yükseltildi; yine aşılırsa Charles yeni sohbet açmanı söyler.
- **Uyku:** Charles uykuya dalıp iki saniye sonra kendi kendine uyanmıyor.

## v0.9.10 Beta — 29 Ekim 2026
- **El sallama ve uyku** üst üste çizilmiyor.
- **Okurken çift yanak** sorunu giderildi.
- **Akıcılık:** uygulama penceresinde ve uzun yanıtlarda takılma azaldı.
- **Süreler seçili dilde** yazılır (5h 58m, 5 Std. 58 Min. …).
- **Yanıttaki dosya kaynakları** küçük bir dosya etiketi olarak görünür.
- **Formüllü tablolar** bozulmuyor.
- **Adacığa dönünce** sohbet kaldığın yerden görünür.

## v0.9.9 Beta — 29 Ekim 2026
- **Mail yoluyla komut verilemez (güvenlik):** talimat gibi yazılmış bir mail Charles’a iş yaptıramaz. Mail metni yapay zekâya veri olarak gider, mail okuyan mesaj araçsız çalışır, yerel komutlar yalnızca senin yazdığına bakar. Eklediğin dosyalar da veri olarak gider. Sohbet penceresi dış adreslerden resim yüklemez.
- **Sürüm etiketi** artık her zaman doğru sürümü gösterir.
- **Varsayılan model alanı** kartına sığar.
- **Dar uygulama penceresi:** uzun sohbet adları kısaltılır.
- **Boş sohbet ekranı:** uygulama penceresinde bazen görünmeyen sohbet ve mesaj kutusu düzeltildi.
- **Yanıt yazılırken yukarı kaydırma** artık mümkün; en alttaysan yeni metni izler.
- **Uzun sohbetin başı:** ilk mesajlara kadar çıkılabilir.
- **Charles’ın gözleri** okuma gözlüğü gelip giderken kaybolmuyor.
- **İndirme araçları** yeniden pakette.
- **Google kurulumu** Google Cloud’un yeni ekranlarına göre yenilendi; süresi dolan oturumda ne yapılacağı yazar.

## v0.9.8 Beta — 29 Ekim 2026
- **Üçüncü el yok:** Charles elinde bir eşya tutarken bir işe geçince eşyayı bırakıyor, iş bitince geri alıyor.
- **Animasyonlar üst üste binmiyor:** iş eşyaları (bilgisayar, büyüteç, okuma kâğıdı…) sırayla ve yumuşakça değişiyor.
- **Uygulama penceresi taşınıyor:** başlık çubuğundan sürüklenmeyen pencere artık her zaman taşınıyor; ekranın üst kenarına bırakılınca ekranı kaplıyor.
- **Dar pencerede sohbet kesilmiyor:** geniş tablolar ve formüller kendi içinde kayıyor, sol sütun dar pencerede gizleniyor.
- **Model menüsü** seçtiğin sağlayıcının hizasında açılıyor.
- **Claude modelleri sürümleriyle** listeleniyor (Opus 5.5, Sonnet 5, Haiku 4.5 …).
- **EVREN kartı** diğer hesaplarla aynı düzende ve Charles ile kur adımlarıyla.

## v0.9.7 Beta — 29 Ekim 2026
- **Quick Share “Ağ izni ver” çalışıyor:** yolunda boşluk olan klasörlerde izin yazılamıyordu; düzeltildi. Olmazsa nedeni panelde yazıyor.
- **Ağ izni denetimi daha doğru:** Wi-Fi “Ortak ağ” olarak ayarlıysa panel bunu söylüyor.
- **Menü okları** menünün açıldığı yöne bakıyor.

## v0.9.6 Beta — 28 Ekim 2026
- **Boş sohbetler birikmiyor.**
- **Efor düzeyi:** model seçicinin yanında efor seçici var. Her model yalnızca sunduğu düzeyleri gösterir; seçilen düzey artık gerçekten yapay zekâya gidiyor ve model başına hatırlanıyor.
- **EVREN:** yeni hesap. API anahtarı Windows’un güvenli şifrelemesiyle saklanır; tüm sohbet modelleri listelenir, günlük token kotası gösterilir.
- **“Gemini” adı Antigravity** oldu.
- **Quick Share telefonda görünür kalıyor:** paylaşım panelini açmaya gerek yok; sanal ağ bağdaştırıcıları atlanıyor, uykudan dönünce duyuru yenileniyor.
- **Model menüsü iki adımlı:** önce sağlayıcılar, sonra modelleri.
- **Ada hep üstte;** yalnızca tam ekran bir uygulama varken geri çekiliyor.
- **Bütün modeller:** Claude, Antigravity ve Cursor’ın sunduğu tüm modeller listeleniyor.
- **Eski sohbetler hızlı açılıyor:** önce son 20 mesaj, eskileri yukarı kaydırınca.
- **Müzik çalarken** Charles esnemiyor ve uyumuyor; el sallarken elindekini bırakıyor.
- **Güvenlik:** AirDrop ve LocalSend yalnızca yerel ağdan ve yalnızca kabul ettiğin dosyaları alıyor; bozuk paketlere karşı sınırlar eklendi.
- Küçük düzeltmeler: + tuşu, ilk açılıştaki şehir sorusu.

## v0.9.5 Beta — 26 Ekim 2026
- Windows Quick Share için yenilenen paylaşım motoru: cihaz bulma, sürekli alım ve açık kabul isteği.
- Telefonların adları hatırlanıyor.
- WhatsApp fotoğrafları yeni köprü sürümüyle çalışıyor; kapatılan kartlar geri açılmıyor.

## v0.9.4 Beta — 25 Ekim 2026
- Gemini model listesi bağlı hesaptan okunuyor.
- Dosya alımı Açık/Kapalı; otomatik kabul kaldırıldı, gelen dosyalar onayını bekliyor.
- Slime uyusa ya da panel kapansa da alım sürüyor.
- Quick Share telefonda tek cihaz olarak görünüyor, çoğalmıyor.
- Arşiv ve dönüştürücü bozuk ya da tehlikeli dosyaları reddediyor; CSV ve altyazı hataları sessizce geçilmiyor.

## v0.9.3 Beta — 25 Ekim 2026
- LocalSend daha güvenilir bağlanıyor; LocalSend ve AirDrop cihazları ayrı etiketleniyor.
- Quick Share Samsung dışı Android cihazlarla da çalışıyor.
- Siyah paylaşım paneli.

## v0.9.2 Beta — 25 Ekim 2026
- Paylaşım paneli sadeleşti; kabul isteği yeniden açınca kaybolmuyor.
- Dosya alımı uygulamayla başlıyor, uyku ve ağ değişiminden sonra yenileniyor.
- Kaynak kod GPL-3.0-or-later lisansıyla; üçüncü taraf lisansları eklendi.
- **WhatsApp bildirim balonu:** tıklamalar, yanıt yazma ve × artık her zaman çalışıyor.
- **Küçük adada Gönder kartı.**
- **Yerel ağda dosya gönderme ve alma:** Quick Share / Nearby Share ile Android ve Windows cihazlarla, şifreli ve PIN onaylı. iPhone, iPad ve Mac için LocalSend uygulaması gerekiyor (Windows, Apple’ın AirDrop bağlantısını desteklemiyor).

## v0.9.1 Beta — 24 Ekim 2026
- **Selamlama:** Charles iş yaparken selam verince dört eli olmuyor.
- **Panel:** Charles kartında Slime yine görünüyor.
- **Kota uyarısı:** kullanım hakkı varken gelen yanlış “%0 kaldı” uyarısı düzeltildi.
- **Fotoğraflar büyüyor:** sohbetteki fotoğrafa tıklayınca büyük açılıyor.
- **Güvenlik:** güncelleme ve arşivlerde her dosya doğrulanıyor, Windows’a özel ad ve bağlantılar reddediliyor, güncelleme yalnızca GitHub’ın yayın sunucularından iniyor.

## v0.9.0 Beta — 24 Ekim 2026
- **Spotify yine v0.8.11’deki gibi:** sonraki sürümlerde eklenen yollar kaldırıldı; takılan medya bağlantısı kendini yeniliyor.
- **Görev çubuğu:** ada, masaüstündeki Slime ve bildirimler görev çubuğunda görünmüyor; yalnızca uygulama penceresi açıkken Charles orada.
- **Not:** Windows’un medya bağlantısı bir kez takılırsa bilgisayarı bir kez yeniden başlatmak gerekebilir.

## v0.8.15 Beta — 24 Ekim 2026
- **Spotify çubuğu ilerliyor,** şarkı adı geç gelse de.
- **Spotify tepsideyken de** bulunuyor.
- **Adacık tıklamaları** daha tutarlı.
- **Hava durumu** kartları sığıyor.

## v0.8.14 Beta — 24 Ekim 2026
- **Spotify yeniden algılanıyor:** takılan medya bağlantısı kendini yeniliyor.
- **Müzik kartı Spotify’ı açıyor;** “Çalmaya başla” Spotify kapalıyken önce onu açıyor.
- **Hava durumu tahmini:** 5 günlük tahmin penceresi, şehir kalemle değişiyor.
- **Modül bildirimleri** × ile kapanıyor ve üst üste birikmiyor.
- Adacıkta boş yere tıklama davranışı düzenlendi.

## v0.8.13 Beta — 24 Ekim 2026
- **Bildirimler kapanıyor:** kapatılan e-posta, takvim ve WhatsApp bildirimleri geri gelmiyor.
- **Müzik çalmıyorken** ada ince bir şeride dönüşüyor.
- **Sohbette daha büyük Charles.**

## v0.8.12 Beta — 23 Ekim 2026
- **Tek parça ada:** düz siyah, neredeyse opak zemin.
- **Sohbet başlığı** sadeleşti.
- **Şarkıda ileri/geri sarma** hemen görünüyor.
- **Slime’ı sürükleme** takılmıyor.
- Küçük görünüm düzeltmeleri.

## v0.8.11 Beta — 23 Ekim 2026
- **WhatsApp fotoğrafları** bildirimde ve sohbette görünüyor; yalnızca bellekte tutuluyor.
- **Güncelleme notları** biçimli gösteriliyor.
- **Ada normal boyutta:** kart rafı küçüldü.
- **Bildirimlerin ×’i** her basışta çalışıyor.
- **Müzik kartında** Spotify’ın kendi simgesi.
- **Dönüştürücü:** metinden PDF artık boş çıkmıyor; PDF → Word eklendi.

## v0.8.10 Beta — 23 Ekim 2026
- **Adacığın yeni tasarımı:** üç hâl. **Kapalı:** ekranın üstünde küçük bir notch; müzik çalarken kontroller. **Açık:** AI kullanımı, hava durumu, Dönüştürücü, Charles ve müzik kartı. **Sohbet:** ada aşağı uzayıp sohbet paneline dönüşüyor.
- **Dönüştürücü:** dosyayı karta bırak, biçimi seç, Dönüştür’e bas. Görsel, ses, video, belge, veri, altyazı ve arşiv biçimleri. Dosyalar hiçbir yere yüklenmiyor, orijinal değişmiyor.

## v0.8.9 Beta — 23 Ekim 2026
- **Adacık ↔ büyük panel geçişi** takılmıyor: sohbet geçmişi çok küçüldü, görseller ayrı dosyalarda tutuluyor.
- **WhatsApp grupları** grup olarak görünüyor; istersen hiç gelmiyor.
- **WhatsApp kartı:** gönder tuşu ortada, × her tıklamada çalışıyor.
- **Bildirimler** adacık büyürken üst üste binmiyor.

## v0.8.8 Beta — 23 Ekim 2026
- **Uzun sohbetlerde geçmiş kaybolmuyor:** sığdığı sürece sohbetin tamamı yapay zekâya gidiyor.
- **Projeler:** projedeki sohbetler birbirini bilir; Charles projenin talimatlarını ve diğer sohbetlerin özetini de görür.
- **Boş sohbetler** listede görünmüyor.
- **Modüller için Slime:** modüller Charles’ın Slime’ını kendi pencerelerinde kullanabiliyor.
- **WhatsApp mesajları Charles’ta (deneysel):** QR kodla bağlan; mesajlar bildirimde görünür, buradan yanıt verebilirsin. Mesajlar diske yazılmaz. Resmî bir WhatsApp bağlantısı değil.
- **Adacık ↔ büyük panel geçişi** her zaman tamamlanıyor.

## v0.8.7 Beta — 22 Ekim 2026
- **Modüller kartı** büyük panelde; yüklü modüller tek tıkla açılıyor.
- **Modüller görsel gönderebiliyor** (PNG, JPG, WebP).
- **Claude ve Gemini görsel alıyor,** ana sohbette de.

## v0.8.6 Beta — 22 Ekim 2026
- **Modüller herkese açık:** İndirme izni diğer izinler gibi; başka geliştiricilerin modülleri de kullanıcı onaylarsa kullanabiliyor.

## v0.8.5 Beta — 22 Ekim 2026
- **Formüller kopyalanabiliyor:** LaTeX olarak ve Word’ün denklem olarak yapıştırdığı biçimde.
- **E-postalar yeni sohbette açılıyor;** çalışan iş arka planda sürüyor.
- **Ek talimatlar sohbetin içinde,** gönderildiği yerde duruyor.
- **İndirme araçları Charles ile geliyor** (yt-dlp, FFmpeg).
- **Güvenlik:** indirme ve pano yalnızca İndirme iznini onayladığın modüllere açık; mesajda yazılan bir klasör sormadan proje yapılmıyor; Gemini kotası yalnızca resmi araçtan okunuyor.
- **Disk:** eski `charles-host` kopyaları siliniyor.
- Eksik çeviriler tamamlandı.

## v0.8.4 Beta — 21 Ekim 2026
- Büyük panel ve modül pencereleri aynı Windows simgesini kullanıyor.
- Gemini kotası daha doğru okunuyor.

## v0.8.3 Beta — 21 Ekim 2026
- Charles, görev çubuğunda ve kısayollarda Slime simgesiyle görünüyor; eski kısayollar kendiliğinden düzeliyor.

## v0.8.2 Beta — 20 Ekim 2026
- Masaüstü kısayolu ve görev çubuğu Slime simgesini kullanıyor.
- İşlem adımları durum işaretleri, kısa özetler ve açılabilir komut/çıktı alanlarıyla yeniden düzenlendi.
- Yeni sohbete geçince önceki işin kartı ve adımları temizleniyor.
- Yanıt akarken Markdown, tablolar ve formüller çiziliyor; kendi mesajlarında da Markdown var.
- Bir mesaja en fazla 50 dosya eklenebiliyor.
- Gemini’ye mesajda verilen klasör çalışma klasörü oluyor.
- Taranmış ya da okunamayan PDF’ler açık bir hata veriyor.
- Güncelleyici daha güvenli: bir sorun olursa eski dosyalar geri konuyor.

**Eski sürümden geçiş:** eski güncelleyici dosyaları `_update` içinde bırakırsa bu sürümün kurulum paketini bir kez kullan. Sohbetler ve ayarlar korunur.

## v0.8.1 Beta — 20 Ekim 2026
- **Charles Download:** ayrı bir modülle MP4 video, MP3 ses ve dosya indirme; kalite seçimi, zaman aralığıyla kesme ve indirme kuyruğu.
- **Kopyalanan bağlantılar:** desteklenen bir bağlantı kopyalanınca adacığın altında seçenekler çıkıyor; indirme yalnızca düğmeye basınca başlıyor.
- **İlerleme, duraklatma ve devam,** geçmiş ve klasörde gösterme.
- İndirme altyapısı yalnızca İndirme modülüne açık.

## v0.8.0 Beta — 18 Ekim 2026
- **Modüller:** Charles’a kendi penceresinde açılan küçük uygulamalar eklenebiliyor (Ayarlar → Modüller → Modül yükle). Kurmadan önce adı, yazarı ve istediği izinler gösteriliyor; güncellemede verisi korunuyor.
- **Modül güvenliği:** modüller yalnızca Charles’ın verdiği izinlerle çalışıyor; dosyalarına, internete ve bilgisayarına doğrudan erişemiyor. Tehlikeli paketler reddediliyor.
- **Modül API’si:** yapay zekâ ile sohbet, görsel üretme, kendi veri klasörü, sesli okuma, Slime tepkileri ve bildirimler. Ayrıntılar `docs/MODULES.md`’de.
- **Geliştirici modu:** klasörden modül yükleme, değişiklikte kendiliğinden yenileme; örnek modül ve paketleme komutu.
- **Abacus AI:** Abacus AI hesabı olanlar kendi komut satırı aracıyla bağlanabiliyor; hesaptaki tüm modeller listeleniyor. Sohbette yalnızca okuyabiliyor.
- **Kalan kullanım kartı** hangi yapay zekâların gösterileceğini seçmeye izin veriyor.
- **Uygulama içinden güncelleme:** Ayarlar → Genel → Güncellemeler. Charles yeni sürümü GitHub’dan alıyor, doğruluyor ve kuruyor; bir şey ters giderse eski hâli geri koyuyor. Verilerine dokunulmuyor.
- **Kurulumda dil seçimi:** Türkçe, İngilizce, Almanca, Fransızca, İspanyolca ve Çince.

## v0.7.9 Beta — 17 Ekim 2026
- **Büyük panelde sohbet yine en üstten başlıyor;** sohbetin üstündeki şerit onu aşağı itmiyor.

## v0.7.8 Beta — 17 Ekim 2026
- **Dosya bırakma:** büyük panelde bırakılan dosya yine ekleniyor, krem çerçeve takılı kalmıyor.
- **Akıllı ev düzenleyicisi:** cihazlar sürükle-bırakla rahatça yerleştiriliyor.
- **Sohbetin üstü daha sade.**
- **Kurulum:** bir tırnak işareti yüzünden hata veren kurulum düzeltildi.

## v0.7.7 Beta — 17 Ekim 2026
- **“Şu an ne yapıyorum?”:** uygulama penceresinde Charles’ın yürüttüğü iş, adımı ve senden beklediği şey; Durdur, Devam et ve Yön değiştir.
- **İş kuyruğu:** sıraya konabilen, birbirine bağlanabilen görev kartları.
- **Değişiklikleri incele:** Charles’ın değiştirdiği dosyaların önceki ve sonraki hâli; mümkünse Geri al.
- **Özelleştirilebilir ana sayfa:** kartlar taşınıyor, kaldırılıyor, eklenebiliyor (Hızlı komutlar, Notlar, Sistem kullanımı, Sistem bilgileri).
- **Dosya sürükleyince** mesaj kutusundaki + Charles’a dönüşüp dosyayı yutuyor.
- **Home Assistant** bağlantısı kopunca kendiliğinden yeniden bağlanıyor.
- **Büyük panel** başlık çubuğundan yine sürükleniyor.

## v0.7.6 Beta — 17 Ekim 2026
- **Görev çubuğunda** boş simge yerine Charles’ın simgesi.
- **Dar pencerede** kartlar taşmıyor, tek sütuna iniyor.

## v0.7.5 Beta — 17 Ekim 2026
- **Siyah-krem tema:** gri-mavi yüzeyler sıcak siyaha, yazı ve vurgular kreme döndü.
- **Adacıkta Spotify tuşları** sade, ince ikonlar.

## v0.7.4 Beta — 16 Ekim 2026
- **Uygulama penceresi gerçek bir Windows penceresi:** Windows’un yaslama özellikleri, kenarlardan boyutlandırma ve kendi düğmeleri çalışıyor.
- **× ve Alt+F4** Charles’ı kapatmıyor, adacığa döndürüyor. Çıkmak için Shift + × ya da sistem tepsisi.
- **Claude 5 saatlik kullanımı** başlamamışsa doğru gösteriliyor.
- **WhatsApp** Store sürümünde de mesajı gönderiyor.
- **Hatırlatıcılar:** kart, ertele düğmesi ve tekrarlanan ses.
- **Akıllı ev sensörleri:** “Evin içi kaç derece?” gibi sorular doğrudan Home Assistant’tan cevaplanıyor.
- **Yan panel:** kod seçimi, Düzeltme öner, Terminalde aç, Notepad++ ile aç, dosyada arama.
- **Haftalık özet** süreleri saat ve dakika olarak.
- Yan panel artık kendiliğinden açılmıyor; yalnızca projede bir dosya yazılınca açılıyor.

## v0.7.3 Beta — 16 Ekim 2026
- **Cursor modelleri:** Composer ve Grok da listede.
- **Yan panel** dosyanın tamamını gösteriyor.
- **Claude kalan kullanımı** eski değerleri doğruymuş gibi göstermiyor.
- **× düğmesi** büyük panelde de adacığa döndürüyor.

## v0.7.2 Beta — 16 Ekim 2026
v0.7.1 SpecialBeta’da denenen **uygulama penceresi** bu sürümle herkese açıldı.

### Yeni diller
- **Almanca, Fransızca, İspanyolca ve Çince** eklendi. Yanıt dili, sesli görüşme ve tarihler de seçilen dile uyuyor.

### Kod ve kopyalanabilir metin kutuları
- Kopyalanacak metinler kendi kutusunda ve Kopyala düğmesiyle geliyor; kodda dil etiketi ve renklendirme var.

### Yan panel
- Sohbetin sağında dosya, kod ve terminal paneli: satır numaraları, arama, kopyalama ve “Aç” menüsü (VS Code, GitHub Desktop, varsayılan uygulama, terminal, klasör).
- Seçili satırları sohbete ekleme ve düzenleme isteme.

### Takvim
- Ay ızgarası, renkli noktalar ve günün etkinlikleri. Düzenle ile büyük takvim penceresi; Google Takvim etkinlikleri doğrudan güncelleniyor. Resmî tatiller seçilen dilin ülkesine göre.

### Akıllı ev
- Yenilenen kart ve sürükle-bırak düzenleyici.

### WhatsApp
- “WhatsApp’tan Ahmet’e yarın geliyorum mesajını at”: Charles WhatsApp’ta sohbeti mesajla açıyor; kayıtlı kişilere otomatik gönderebiliyor. Numaralar yalnızca bu bilgisayarda.

### Düzeltmeler
- Bir hesabın hatası model listesini boşaltmıyor.
- Uygulama penceresinin ×’i her zaman adacığa dönüyor.
- Hava durumu şehri yeniden sorulmuyor.

## v0.7.1 SpecialBeta — 16 Ekim 2026 (deneme sürümü)
Büyük güncellemenin ilk adımı, önce yalnızca bu bilgisayarda denendi.

### Uygulama penceresi (Çalışma alanı)
- Adacıktaki yeni düğme Charles’ı normal bir Windows uygulamasına dönüştürüyor; **Adacığa dön** geri getiriyor.
- **Sol sütun:** Charles ve sohbetler (arama, klasörler, son sohbetler, sürükle-bırak).
- **Genel bakış:** Spotify, Hatırlatıcılar, Takvim, Önemli e-postalar, mesaj kutusu, Akıllı ev ve Kalan kullanım.
- **Sohbet görünümü** geniş ekranda; **Ayarlar** soldan menülü.
- Adacık ile pencere arasında geçince hiçbir şey kaybolmuyor.

### İkinci tur düzenlemeler
- Slime stüdyosunda aksesuarların küçük resimleri.
- Mesaj çubuğu düzenlendi.
- Akıllı ev düzenleme modu; E-postalarda “Tümünü gör”; kalan kullanım halkaları.
- **Google Takvim eklentisi.**

### Sohbet geçmişi
- Klasörlerin yanında klasör simgesi.

### Ek talimat
- GPT çalışmaya başlarken gönderilen ek talimat kaybolmuyor.
- Mesaj gönderilirken yazılan ikinci mesaj sıraya alınıyor.
- Sıradaki mesajda **Şimdi** düğmesi: çalışan yanıtı durdurup mesajı hemen gönderiyor.

### Diğer
- Kendi yazdığın içerik (sohbet adları, e-posta konuları) İngilizce arayüzde çevrilmeye çalışılmıyor.

## v0.7.1 Beta — 16 Ekim 2026

### Ayarlar: AI Modelleri ve yeni Hesap sekmesi
- “Hesap” sekmesinin adı **AI Modelleri** oldu.
- Yeni **Hesap** sekmesi: bağlı hesaplar, veri klasörünü açma ve iki sıfırlama düğmesi (yalnızca bağlantılar ya da tüm veriler). İkisi de önce soruyor ve eski dosyaları silmeden yedekliyor.

### Yapay zekâ hesapları
- Bütün kartlarda aynı düğmeler: **Charles ile kur** · giriş · **Bağlantıyı kontrol et**.

### Gemini Live
- Diğer hesaplar gibi bağlı durumu ve sade bir panel.

### Eklentiler
- Bağlı hesaplarda bağlı durumu gösteriliyor.

### Hava durumu konumu
- Canlı aramalı yeni şehir seçici.

### Slime’ın aksesuarları
- Yeni: renkli kulaklık, korsan göz bandı, siyah papyon, tasma ve batmış ok. Birçok aksesuar yeniden çizildi.

### Düzeltmeler
- Ayarlar açıkken görünen gri gölge kaldırıldı; yeni aksesuarlar kaydedilebiliyor.

## v0.7.0 Beta — 16 Ekim 2026

### Mail arama
- Bağlı mail hesaplarında kelimeye, gönderene ve tarihe göre arama, yazarak ya da sesle: “Maillerimde fatura ara”, “Dün gelen mailleri göster”, “Geçen hafta Ahmet’ten gelen mailler”. Sonuna “özetle” eklersen bulunan mailler özetleniyor.

### İş sürerken ek talimat
- Yapay zekâ çalışırken yazmaya devam edebilirsin. GPT talimatı çalışan işin içinde alıyor; Claude, Gemini ve Cursor’da mesaj sırada bekleyip yanıt bitince gidiyor.

### Yapay zekânın soruları
- Soru kartı yenilendi: sorular tek tek, numaralı seçeneklerle. Yapay zekâlar artık gereksiz yere soru sormuyor.

### Cursor
- **Cursor yanıt vermiyordu;** artık yalnızca Charles’ın çalışma klasörüne ya da seçtiğin proje klasörüne güveniyor ve yanıt veriyor.
- **Kalan kullanım:** adacıkta Cursor kotası da görünüyor. Cursor’un rengi turkuaz.

### Ayarlar
- **Hesap:** Claude, Gemini ve Cursor da bağlıyken “bağlı” görünüyor; GPT kartına Bağlantıyı kontrol et eklendi.
- **Genel ve kartlar** daha düzenli; dar ekranda düğmeler alt satıra geçiyor.
- **Saydamlık** ayarı kaldırıldı.
- **Hafıza:** “Kullandığım AI ile beni tanı”: ChatGPT, Claude ya da Gemini’den kendin hakkındaki bilgileri Charles’a aktarabiliyorsun.
- **Eklentiler:** kullanılmayan Vercel, Stripe, Resend, Notion, Cal.com ve n8n kaldırıldı.

### Tanışma
- Yapay zekâ adımında ChatGPT, Claude, Gemini ve Cursor seçenekleri var.

## v0.6.5 Beta — 15 Ekim 2026

### Yapay zekânın soruları
- Yapay zekâ devam etmek için bir karar gerektiğinde soruyu düğmeli bir kartla soruyor; seçeneğe tıkla ya da kendi yanıtını yaz.

### Tarayıcı komutları
- Yazarak ya da sesle: “İnternetten … arat”, “YouTube’dan … videosunu aç”, “github.com sitesini aç”. Bunlar yapay zekâya gitmiyor, varsayılan tarayıcın açılıyor.

### Gemini Live
- Konuşmanın başı ve sonu daha hızlı algılanıyor; yanında ses seviyesi göstergesi var.
- **Charles ile kur:** ücretsiz API anahtarı adım adım.

### Gemini hesabı
- **Charles ile kur:** Antigravity girişini adım adım anlatıyor.

### Mikrofon gizliliği
- Panelde mikrofon düğmesi: kapatınca Hey Charles, dikte ve sesli görüşme mikrofonu hiç açamıyor.

## v0.6.4 Beta — 15 Ekim 2026

### GitHub’a hazır
- Dosya adları İngilizce oldu (`Start-Charles.cmd`, `Install.cmd`, `Reset-Charles.cmd`, `CHANGELOG.md`, `DEVELOPMENT.md` …). Eski masaüstü kısayolu eski klasörü açar; yeni klasörde **Create-Desktop-Shortcut.vbs**’i bir kez çalıştır.
- Kişisel veriler (anahtarlar, hesaplar, sohbetler, hafıza) yalnızca `%APPDATA%\Charles` içinde; uygulama klasörüne kişisel bilgi yazılmıyor.
- Belgeler (README, kullanıcı rehberi, mimari, eklenti kurulumu) baştan ve İngilizce yazıldı.

### Düzeltmeler
- Güneş gözlüğü ifade sırasında yine alna kayıyor.
- Kısayol çakışması uyarısı İngilizcede de çevriliyor.

### README, lisans ve setup klasörü
- Charles’ın tasarımının, [Sam Green’in YouTube kanalındaki](https://www.youtube.com/@SamGreen) *Epic Minequest* serisindeki Charles’tan esinlendiği belirtildi.
- **LICENSE** ve **LICENSE-ASSETS.md** İngilizce (haklar aynı: kişisel kullanım serbest; dağıtım, değiştirilmiş sürüm ve ticari kullanım için HzPederPan’ın yazılı izni gerekir).
- Kurulum dosyaları **`setup/`** klasöründe.

## v0.6.3 Beta — 14 Ekim 2026

### Özel günlerde Türk bayrağı
- 19 Mayıs, 30 Ağustos, 29 Ekim ve 10 Kasım’da, Charles Türkçeyken Slime’ın elinde dalgalanan bir Türk bayrağı oluyor.

### Mimik düzeltmeleri
- Fikir ampulü şapkanın arkasında kalmıyor; ter damlaları iki yanda süzülüyor.

### İngilizce dil düzeltmeleri
- Türkçe kalan paneller, özellikle Ayarlar, İngilizceye çevrildi; sayı ya da ad içeren metinler de çevriliyor.

## v0.6.2 Beta — 14 Ekim 2026

### Masaüstündeki Slime: jöle fiziği
- Fırlatınca uçuyor ve ekranın kenarlarından sekiyor; yavaşça bırakınca zıplıyor, dürtünce titriyor.

### Yeni aksesuarlar
- **Büyük güneş gözlüğü** (ifade yapınca alnına kayıyor) ve **muz**.

### Düzeltmeler
- Masaüstünde fırlatınca bazen çıkan hata giderildi.

### Fare takibi ve yüz ifadeleri
- Slime fazla aşağı bakmıyor; ağız, bıyık ve yanaklar gözlerle birlikte kayıyor.

### İlk açılış tanışması
- Charles ilk kurulduğunda kendini tanıtıyor: yapay zekâ bağlama, renk, “Hey Charles” ve kısa ipuçları. Her adım geçilebiliyor; Ayarlar’dan yeniden başlatılabiliyor.

## v0.6.1 Beta — 14 Ekim 2026

### Slime stüdyosu: kategoriler
- Aksesuarlar Şapka, Göz, Yüz ve Diğer olarak ayrıldı; farklı kategorilerden aksesuarlar birlikte takılabiliyor.
- **Hepsini çıkar** düğmesi.

### Yeni aksesuar: Tek gözlük
- Altın çerçeveli, zincirli tek gözlük.

## v0.6.0 Beta — 14 Ekim 2026
Charles’ın yeni karakteri **Slime** artık ana sürümde. Kod ve tasarım hakları HzPederPan’a aittir.

### Slime
- Charles baştan çizildi: parlak, renkli bir jöle küp. 7 renk, bıyıklı ya da bıyıksız, ifadeye göre değişen bir ağız.
- Bütün mimikler ve iş animasyonları Slime’a uyarlandı.

### Slime stüdyosu (Ayarlar → Görünüm)
- Renkler, bıyık ve aksesuarlar önce önizlemede deneniyor, **Kaydet** ile uygulanıyor. Yeni aksesuar: fötr şapka.

### Ad, simge, sesler ve lisans
- Karakterin adı her yerde **Slime**.
- Uygulama simgesi seçtiğin renkte.
- 28 arayüz sesi yeniden üretildi; ses düğmesi artık bir hoparlör simgesi.
- **Lisans:** Charles’ın kodu ve tasarımı, Slime karakteri, simge ve sesler HzPederPan’a ait (**LICENSE**, **LICENSE-ASSETS.md**). Üçüncü taraf bileşenler **THIRD-PARTY-NOTICES.md**’de. Karakter motorunun bazı animasyon kodları MIT lisanslı bir kaynaktan türüyor; MIT metni **LICENSE**’ta ve `licenses/engine-MIT-LICENSE.txt` dosyasında.

## v0.5.5 Beta — 14 Ekim 2026

### Hafif akrilik tema
- Panel buzlu cam görünümünde; kutular ve balonlar yarı saydam.

### Görsel oluşturma
- Yeni “Görsel oluşturuluyor” kartı (yüzde bir tahmindir).
- Hazır görselde **İndir**, **Kopyala** ve **Büyüt** düğmeleri.

## v0.5.4 Beta — 14 Ekim 2026

### Hata düzeltmeleri
- **Okunan mailler sohbet geçmişinde görünüyordu:** artık geçmişte yalnızca senin yazdığın kalıyor; eski sohbetler de temizleniyor.
- **Takvim sorusuna verilen cevap anlaşılmıyordu:** “evet”, “hayır”, “sadece hatırlat” gibi cevaplar doğrudan soruya cevap sayılıyor ve düğmeler kaybolmuyor.

## v0.5.3 Beta — 14 Ekim 2026

### Takvim: e-postadaki tarihler
- Önemli bir e-postadaki son tarihi yakalayıp “Takvime ekleyip hatırlatayım mı?” diye soruyor. Hatırlatmalar adacığın altında baloncukla geliyor.

### Sistem nöbetçisi
- İşlemci, bellek ya da disk dolunca Slime terliyor ve en çok kaynak kullanan uygulamayı söylüyor.

### Kota bekçisi
- Seçili yapay zekânın hakkı azalınca Charles bağlı başka bir yapay zekâya geçmeyi öneriyor.

### Claude, Gemini ve Cursor’a araçlar
- **Proje** modunda bu üçü proje klasöründe dosya okuyup arayabiliyor ve erişim ayarına göre düzenleyebiliyor. Komut çalıştırma kapalı.

### Kurulum
- **KURULUM.cmd** Charles’ı başka bir bilgisayara kuruyor; yönetici izni gerekmiyor.

## v0.5.2 Beta — 14 Ekim 2026
v0.5.1 olarak hazırlanan değişiklikler bu sürümde toplandı.

### Slime ve tepkiler
- Mimikleri dene listesine iş animasyonları eklendi; Charles mesajlarına ve kendi yanıtlarının tonuna daha çok tepki veriyor.

### Varsayılan model ve görünüm
- **Ayarlar → Hesap → Varsayılan model:** açılışta ve her yeni sohbette seçili gelecek model.
- Saydamlık %30–100 arasında ayarlanabiliyor.

### Gemini Live sesli görüşme
- Bir iş yaptıktan sonra sessiz kalmıyor; konuşmalar geçmişe doğru kaydediliyor.

### Ayarlar
- “Ana yapay zekâ sistemi” seçimi kaldırıldı; sohbette seçilen model belirleyici.
- Aksesuar ve mimik panelleri önizlemeli; ayarlar değiştiği anda uygulanıyor.

### Görünüm
- Spotify çalarken küçük adacık taşmıyor.

### Hız
- Hesap kontrolleri Charles’ın penceresini artık dondurmuyor.

## v0.5.0 Beta — 13 Ekim 2026
Bu sürüm, v0.4.4 Beta’dan sonraki geliştirmeleri ve **v0.4.4 SpecialBeta** adıyla denenen ara sürümü birlikte içeriyor.

### Küçük panel ve kullanım hakkı
- Küçük panelin solunda kullanım hakkı halkaları: 5 saatlik ve haftalık kalan yüzde ve yenilenmeye kalan süre. Codex beyaz, Gemini mavi, Claude turuncu.
- Kota paneli sohbette seçtiğin sağlayıcıyı izliyor ve başka bir sağlayıcıya kendiliğinden geçmiyor.

### Claude kotası
- Claude hesabının 5 saatlik ve haftalık kalan kullanımı küçük panelde. Geçici bir bağlantı hatası kotayı bitmiş gibi göstermiyor.

### Hesap ve model seçimi
- Bağlı bir hesap tek bir başarısız kontrol yüzünden listeden düşmüyor; hesap kontrolleri arka planda ve sırayla yapılıyor.

### Önemli e-postalar ve takvim bildirimleri
- Yeni ve önemli e-postalar adacığın altında küçük baloncuklarla geliyor: kimden, ne hakkında ve neden önemli. Tıklayınca Charles anlatıyor.
- Ayarlarda kendi önem kelimelerini ekleyebiliyorsun. Takvim uyarıları da aynı baloncuklarla geliyor.

### Sohbetten e-posta sorma
- “Gelen önemli bir mail var mı?”, “Son maillerim neler?” gibi sorular doğrudan bağlı hesaplarına gidiyor.

### Bağlantı hataları
- Posta servislerine giden istekler sıraya alınıyor; kısa süreli sunucu hatalarında yeniden deneniyor.
- HTTPS denetimi yapan güvenlik yazılımlarının olduğu bilgisayarlarda bağlantı hatası azaldı.

### Slime ve panel
- Masaüstündeki Slime biraz daha büyük ve diğer pencerelerin üstünde kalıyor.
- Sabitlenmiş büyük panel de üstte kalıyor; kenara yaslı panel doğru yerde büyüyor.

### Hava durumu
- Küçük panelin sağ üstünde kısa bir satır (“16° · Ankara”); tıklayınca şehir seçimi açılıyor.

### Ayarlar ve genel görünüm
- Ayarlar solda kategori listesi, sağda içerikle yeniden düzenlendi; düğmeler, kartlar ve odak göstergeleri ortak bir tasarımda.

### Hız
- Sohbet geçmişi daha seyrek ve daha hafif kaydediliyor; uzun sohbetlerde bekleme azaldı.

### Gemini Live
- Sesli görüşme daha hızlı başlıyor; bağlanırken iptal edilebiliyor.

### Diğer
- Sorunları incelemeye yardımcı kısa günlükler: `%APPDATA%\Charles\logs`.

## v0.4.4 Beta — 13 Ekim 2026
- Panel düğmesi fare tuşuna basıldığı anda açılıyor.
- Kenara alınmış panelde tıklanabilir alan doğru yerde.
- Slime’ı sürüklemek hemen başlıyor.
- Kısayol çakışmasında anlaşılır adlar gösteriliyor.

## v0.4.3 Beta — 13 Ekim 2026
- Ayarlar ortak bir kart düzenine geçti.
- Panel geçişi daha akıcı; uzun sohbetlerde çizim yükü azaldı.
- Hava durumu ve kullanım hakkı alanı sadeleşti; Gemini’nin kalan kullanımı da okunuyor.
- Kurulum paketi yaklaşık 210 MB küçüldü.

## v0.4.2 Beta — 13 Ekim 2026
- Ayarlardaki solgun yazılar ve vurgular daha belirgin.
- Proje klasörü seçimi sadeleşti.

## v0.4.1 Beta — 13 Ekim 2026
- Panel animasyonu daha hızlı başlıyor ve geçiş sırasında tıklamalar engellenmiyor.

## v0.4 Beta — 13 Ekim 2026

### Sohbet geçmişi
- Sohbetler için klasör ve alt klasör; sürükle-bırakla düzenleme. Bir klasör silinince içindeki sohbetler silinmiyor.
- Sohbetler içeriğine göre kendiliğinden klasörlenebiliyor; elle taşıdığın sohbetlere dokunulmuyor.

### Masaüstü ve görünüm
- Büyük panelde sabitleme düğmesi: açıkken panel kendiliğinden küçülmüyor.
- Başlık sadeleşti, altında küçük sürüm etiketi.

### Haftalık kullanım
- “Bu hafta” ve “Geçen hafta”; bilgisayarda geçirilen süreye uygulama ve oyun süreleri eklendi. Kayıtlar yalnızca bu bilgisayarda.

## v3.2.2 — 12 Ekim 2026
- Okul e-postası için POP3 desteği; sunucudan mesaj silinmiyor.
- “Okul mailimi kontrol eder misin?” gibi sorular doğru hesaba gidiyor.
- Sesli komutlar daha güvenilir tanınıyor.
- Gmail ve Outlook kurulum rehberleri kısa adımlara ayrıldı.

## v3.2.1 — 12 Ekim 2026
- Home Assistant cihazları görünen adlarıyla kontrol ediliyor.
- Gmail, Outlook ve okul e-postası sohbetten okunup özetleniyor.
- Yeni posta ve takvim bildirimleri.
- Gmail ve Outlook için “Charles ile kur” rehberi.
- Kısayollar tuşa basarak kaydediliyor.
- Haftalık rapora bilgisayar kullanım süreleri eklendi.

## v3.2 — 12 Ekim 2026
- “Hey Charles” uyandırması kendi sesine göre eğitilebiliyor.
- Dikte ve sesli görüşme ayrı düğmeler.
- Cursor hesabıyla giriş.
- Özelleştirilebilir kısayollar.
- Türkçe ve İngilizce arayüz.
- Pazartesi sabahı haftalık özet.
- Gmail, Google Takvim, Google Drive, Outlook, okul e-postası ve Home Assistant eklentileri tek yerde.

## v3.1.3 — 11 Ekim 2026
- Gemini Live’dan istenen bilgisayar ve dosya işleri GPT/Codex’e aktarılabiliyor.
- Sesli görüşmenin durumunu gösteren alan.
- Masaüstündeki Slime’ın arkasındaki siyah kutu giderildi.

## v3.1.2 — 11 Ekim 2026
- Spotify çalmıyorken kontroller gizleniyor.
- Gemini Live için 30 ses seçeneği.
- Bağlı Gemini hesabının modelleri listede görünüyor.

## v3.1.1 — 11 Ekim 2026
- Model seçici yalnızca doğrulanan hesapların modellerini gösteriyor.
- GPT, Gemini ve Claude hesap kartları aynı düzende.
- Gemini anahtarı hataları daha anlaşılır.

## v3.1 — 11 Ekim 2026
- Gemini hesap bağlantısı resmi Antigravity aracına taşındı.
- Gemini ve Claude girişleri düzenlendi.
- Gemini Live düzeltmeleri.

## v3.0 — 11 Ekim 2026
- GPT’nin yanına Gemini ve Claude hesapları.
- Gemini Live ile sesli görüşme.
- “Hey Charles” uyandırmasının ilk sürümü.
- Spotify’da ilerleme çubuğu, sarma, karıştırma ve tekrar.
- Slime’ı panelden ayırıp masaüstüne bırakma.

## v2.2.4 — 6 Ekim 2026
- Normal sohbet cümleleri odak sayacını ya da hatırlatıcıyı yanlışlıkla başlatmıyor.

## v2.2.3 — 5 Ekim 2026
- Uzun bir metindeki harfler kaynak kullanımı sorusu sanılmıyor.
- Büyük panelde gereksiz hareket efekti kaldırıldı.

## v2.2.2 — 5 Ekim 2026
- Uzun mesajlarda yazı alanı ve panel geçişleri düzeltildi.

## v2.2.1 — 5 Ekim 2026
- Panel geçiş animasyonları.
- Küçük panelde Codex’in kalan kullanımı; kota bitince ve yenilenince Charles’ın tepkileri.

## v2.2 — 5 Ekim 2026
- Küçük panelde Slime ortada, hava durumu solda, Spotify sağda.
- Mesaj eklerinin küçük resimleri ve düzenlenen mesajlar arasında geçiş.
- Yazdıkça büyüyen mesaj kutusu; + menüsünde dosya, görsel oluşturma, web arama ve derin araştırma.
- Paneli ekranın soluna, ortasına ya da sağına yerleştirme.
- CPU, RAM ve GPU kullanımını sohbetten sorma.

## v2.1.2 — 4 Ekim 2026
- “ChatGPT’den beni tanı”: kendinle ilgili bilgileri Charles’ın yerel hafızasına aktarma.
- Düğmelerdeki Windows tarzı ipucu kutuları kaldırıldı.

## v2.1 ve v2.1.1 — 4 Ekim 2026
- Kısa durum bildirimleri kendiliğinden kayboluyor.
- “Hava nasıl?” soruları seçili şehre göre cevaplanıyor.

## v2.0 — 4 Ekim 2026
- Siyah ağırlıklı panel ve ekran kenarına yerleştirme.
- Panelin yüksekliği sürükleyerek ayarlanıyor.
- Hava durumu, kalıcı hafıza ve tercih ettiğin hitap biçimi.
- Seçili metni Charles’a sürükleyip bırakma.

## v1.1.1 — 2 Ekim 2026
- Dosya bırakma ve ekrandan alan seçme; seçilen alan mesaja ek olarak ekleniyor.
- GIF desteği; Windows başlangıcında açılma.

## v1.1 — 2 Ekim 2026
- Mesaj düzenleme.
- Seçtiğin klasörlerde dosya arama, PDF ve DOCX okuma.
- Kendi kısa komutların.

## v1 Beta — 30 Eylül–1 Ekim 2026
- İlk Windows masaüstü asistanı.
- ChatGPT hesabıyla Codex sohbeti ve proje çalışması, araç onayları, birden fazla oturum ve sistem tepsisi.
- Fare takibi, dokunma tepkileri ve ekranın üst kenarına gizlenme.
- Ses tanıma, sesli okuma, hatırlatıcılar ve odak sayacı.
