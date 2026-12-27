# Charles feature guide · v1.3.3 Stable

[Features](../README.md#features) · [Full user guide](USER-GUIDE.md) · [Service setup](PLUGINS-SETUP.md)

Screenshots use sample accounts, conversations, media and device data. Agent activity and usage figures are illustrative. Some labels in the English interface still appear in Turkish.

## Island and desktop

<a id="feature-island"></a>

### Dynamic island

Move the pointer to the top edge and choose a section. Adjust the strip and auto-hide behavior under **Settings → General**. Moving away folds the island without closing your conversation.

![Dynamic island](images/island.png)

<a id="feature-slime"></a>

### Slime

Drag Slime out of the island or panel to keep him on the desktop. Double-click to bring him back. [Customize Slime](USER-GUIDE.md#slime).

<a id="feature-drop"></a>

### Read a window

Hold Slime over the text until a frame appears. Press **Esc** to cancel or release to attach the selection. Check the preview before asking your question. External text is treated as data.

<a id="feature-home"></a>

### Panel home

Open the app window and drag cards into your preferred order. Try notes, reminders and calendar near the top, then add music, usage or device cards as needed.

![Panel home](images/workspace.png)

<a id="feature-keys"></a>

### Global shortcuts

Go to **Settings → Shortcuts**, select a binding and press a combination. If Windows already uses that combination, choose another one. [Keyboard reference](USER-GUIDE.md#keyboard-shortcuts).

<a id="feature-settings"></a>

### Preferences

Use **Settings → General** to choose Turkish, English, German, French, Spanish or Chinese. Adjust sound levels and how the island folds away. [Settings reference](USER-GUIDE.md#settings).

## AI and projects

<a id="feature-models"></a>

### AI connections and usage

Connect an account under **Settings → AI Models**. Choose the provider and model in the composer, then open **AI usage** on the island or from the sidebar button above **Settings**. The illustration uses sample quotas. Abacus AI does not report quotas and Copilot availability depends on the account.

![AI connections and usage](images/ai-usage.png)

<a id="feature-local"></a>

### Local models

In **Settings → AI Models**, compare the memory estimate with your hardware before downloading. Some models need an additional vision or tools model. [Local model requirements](USER-GUIDE.md#models-on-this-computer).

<a id="feature-chats"></a>

### Chats, branches and history

Use the actions under an answer to branch from that point or ask a side question. Start a temporary chat for a conversation you do not want to keep. Review attachments before sending them to another provider.

<a id="feature-projects"></a>

### Projects and access

Switch to **Project** and select the working folder. Use approval mode to review changes or automatic project access for edits in authorized folders. Full access is broader. [Project guide](USER-GUIDE.md#project-mode).

<a id="feature-steps"></a>

### Operation steps

Open **Steps**, then select **Command** to see the working directory, command and available output. Copy takes only the command. Green marks success, red marks errors and yellow flags mixed results or retries. In the island, scroll the conversation for long lists.

![Operation steps](images/steps.png)

<a id="feature-inspection"></a>

### Image inspection

Expand **Picture viewed** to inspect the same file, then select its thumbnail for the full image. **Image preview** holds pictures returned by tools. A provider must report an image event with accessible bytes or a permitted local path. A text-only statement cannot supply a thumbnail.

![Image inspection](images/island-steps.png)

<a id="feature-interactive"></a>

### Interactive previews

Ask Codex, Claude or Gemini for a self-contained HTML dashboard with a slider. In the panel a completed document opens in its own tab. Switch to **Source** to copy or inspect it. Inline scripts can respond to input. Network requests, external libraries and access to Charles are blocked. Bundle assets inline.

![Interactive previews](images/artifacts.png)

<a id="feature-agents"></a>

### Cross-provider subagents

Build reusable teams in **Settings → Subagents** — where both lead agent and subagent effort lists are determined by the selected provider's model — or ask for a layout review and test plan in parallel, then a summary that depends on both. The lead agent receives the effective team preference for delegating independent work — when subagent encouragement is enabled in Settings or for the team, it can delegate independent subtasks automatically via `run_subagents` without waiting for a new explicit request on each message — and tasks without an explicit role use their title. Agents can edit within the selected access mode (and write-capable subagents under **Full Access** can run shell/code/test commands). Reviews stay read-only. Subagents cannot delegate again, and a turn with untrusted external content disables delegation. On EVREN DeepSeek Flash, long tasks recover from empty responses and continue output cut off at the token limit so longer reports reach the lead. Provider and session rules still apply. Some sessions require an explicit delegation request.

![Cross-provider subagents](images/project-agents.png)

<a id="feature-worktrees"></a>

### Git worktrees

Open a Git project with at least one commit. Each writer starts in a detached worktree with the current tracked and non-ignored files, including uncommitted edits. Charles checks every changed file before copying results back. If a file also changed in the project, the task reports a conflict and the retained worktree path. Compare the copies before resolving it. Nothing is staged or committed. Read-only tasks use the project directly. In folders without Git, assign separate files or run dependent tasks in sequence.

<a id="feature-sharing"></a>

### Agent messages and images

Attach reference images or select them from authorized folders and tell the lead which task should receive each one. Ask a reviewer to share a specific screenshot with another task or the lead in the same run. Use a dependency if the recipient needs the result before it starts. The receiving model must support images and the connection must support the tool bridge.

<a id="feature-review"></a>

### Second opinions

Enable the second opinion option or ask for a separate reviewer. Identify the files or claim to check and ask the lead to verify reported problems before editing.

<a id="feature-handoff"></a>

### Model handover

Select **Hand over the work** on the quota notice. Check the draft summary of your instructions, completed steps and remaining work, choose the next model and send.

<a id="feature-extensions"></a>

### AI extensions

Choose defaults under **Settings → AI Extensions** or enable available tools in one chat. Enabled extensions are used proactively by models, and Graphify refreshes its knowledge graph automatically when write access is available. Verification needs command access. For a UI check, provide a local page and request both desktop and mobile sizes. [Extension guide](USER-GUIDE.md#new-in-118).

<a id="feature-mcp"></a>

### MCP servers

Add local `stdio` executables or remote `Streamable HTTP` MCP servers under **Settings → MCP Servers**. Set per-tool permissions (`Block`, `Ask every time`, `Allow for this session`, `Always allow`), review live chat approval cards with project-scoped approval, and inspect local call statistics. [MCP guide](USER-GUIDE.md#new-in-126).

<a id="feature-cli"></a>

### CLI-Anything

Enable **CLI-Anything** in AI Extensions. Charles checks PATH for available executables. Ask for a command plan or harness tests. Only the full-access lead can execute commands.

<a id="feature-web"></a>

### Web access and research

Turn on **Internet access for the AIs** in **Settings → Access** and request sources. Check the returned links. Requests containing untrusted external content have restricted tools. [Internet access](USER-GUIDE.md#internet-access).

<a id="feature-video"></a>

### Image and video creation

Use an image-capable connection for pictures. For video, select **+ → Create video**, choose orientation and describe the scenes. Charles uses FFmpeg locally. Save clips from temporary chats before closing them. Gemini Omni API is a separate option with Google API billing.

## Files and utilities

<a id="feature-files"></a>

### Files

Open **Files** on the island. Drag an item directly to its destination or open the appropriate tab and choose the file there.

![Files](images/files.png)

<a id="feature-shelf"></a>

### File shelf

Open the shelf, add files from different folders and paste an image. Drag the selection into a mail draft or document when ready.

![File shelf](images/file-shelf.png)

<a id="feature-convert"></a>

### Local conversion

Drop a file on **Convert**, choose one of the formats offered for the input and select where to save the result. The original stays intact. [Formats and OCR](USER-GUIDE.md#converting-files).

![Local conversion](images/converter.png)

<a id="feature-nearby"></a>

### Nearby sharing

Choose the target device in the sharing tab. Keep the receiver available and check incoming offers before accepting. [Device setup](SHARING.md).

![Nearby sharing](images/nearby-sharing.png)

<a id="feature-downloads"></a>

### Download Manager

Open **Tools → Download Manager**, provide a supported link and review the format, quality and destination. Set start and end times for a partial download. [Download guide](USER-GUIDE.md#download-with-charles).

![Download Manager](images/download-manager.png)

<a id="feature-clipboard"></a>

### Clipboard

Open **Tools → Clipboard** and select a previous item. Pin entries you use often during this session. The list is cleared when Charles exits.

![Clipboard](images/tool-clipboard.png)

<a id="feature-calculator"></a>

### Scientific calculator

Choose **Scientific Calculator** in Tools. Store a value as a variable or click a past calculation to edit it in the calculator window. [Formula examples](USER-GUIDE.md#new-in-117).

<a id="feature-colors"></a>

### Color picker

Choose **Tools → Color picker**, select the point on screen and click the required format to copy the value.

![Color picker](images/tool-colors.png)

<a id="feature-timer"></a>

### Focus timer and stopwatch

Open **Timer**, choose a focus schedule and decide whether to silence notifications. Use the countdown for a single deadline or stopwatch for elapsed time.

![Focus timer and stopwatch](images/tool-timer.png)

<a id="feature-monitor"></a>

### System monitor

Choose **Tools → System monitor**. Switch the graph between the last minute, five minutes and hour to compare peaks with sustained use.

![System monitor](images/system-monitor.png)

<a id="feature-usage"></a>

### Weekly summary

Open **Tools → Usage summary**. Compare daily activity and your most used applications. Provider quota information is on the separate AI usage card.

![Weekly summary](images/tool-usage.png)

## Voice and connected services

<a id="feature-voice"></a>

### Voice assistant

Choose **Settings → Voice Assistant** and select a voice. The built-in Turkish and English Piper voices run locally. Cloud options require separate setup. Use the island microphone to start a conversation. [Voice options](USER-GUIDE.md#voice).

![Voice assistant](images/voice-chat.png)

<a id="feature-dictation"></a>

### Dictation

Set push-to-talk under **Settings → Shortcuts**. Focus the destination field, hold the key to speak and release it to finish. Local recognition uses Whisper and Silero VAD. [Push to talk](USER-GUIDE.md#push-to-talk).

<a id="feature-spotify"></a>

### Spotify and volume

Expand the player to seek, skip or revisit recent tracks. The vertical slider changes Windows master volume. Turn off lyric lookup under **Settings → General → Island Settings** if desired.

![Spotify and volume](images/spotify.png)

<a id="feature-weather"></a>

### Weather

Select your city or district under **Settings → General**. Open Weather on the island for the detailed forecast.

![Weather](images/weather.png)

<a id="feature-calendar"></a>

### Calendar

Open **Tools → Calendar** to check events. Connect Google Calendar separately if you want to write events from the panel. [Calendar permissions](PLUGINS-SETUP.md#google-calendar-add-events).

![Calendar](images/tool-calendar.png)

<a id="feature-reminders"></a>

### Reminders

Open **Tools → Reminders**, add a description and time, then review the reminder on the island or home card. Voice commands can create reminders too.

![Reminders](images/tool-reminders.png)

<a id="feature-google"></a>

### Google services

Use **Set up with Charles** on the Google card for the initial registration. The combined Google connection and Google Calendar have separate connection checks and disconnect buttons. Use Calendar for writing events. [Google setup](PLUGINS-SETUP.md#google-gmail-calendar-drive).

![Google services](images/services.png)

<a id="feature-mail"></a>

### Email

Connect Gmail, [Microsoft Outlook and Calendar](PLUGINS-SETUP.md#microsoft-outlook-and-calendar) or [POP3 / IMAP](PLUGINS-SETUP.md#pop3--imap-mail). Select a message under **Tools → Emails** to start a conversation about it.

![Email](images/tool-mail.png)

<a id="feature-alerts"></a>

### Notifications and WhatsApp

Link WhatsApp once via QR code in **Settings → Services → WhatsApp** ([gateway setup](PLUGINS-SETUP.md#whatsapp)). **Island → Tools → WhatsApp** reuses that same local GOWA session — there is no second WhatsApp Web login and no standalone embedded WhatsApp Web window.

Click a notification row or its right arrow to read recent messages and reply inside the card. The reply arrow opens quick replies. Use the diagonal arrows to open the selected chat in the full island panel. The Collapse button switches the tool to its compact view. In the expanded view, the toolbar has four buttons in order — **Back**, **Refresh**, **Collapse**, and a separate **Open in WhatsApp app** button (collapse and open-in-app are separate controls). **Open in WhatsApp app** starts the installed WhatsApp desktop app on Windows; if it is not installed or cannot be opened, `https://web.whatsapp.com/` opens in your default browser instead. It only runs when you click it and does not pass on the open chat or any message text. Text and quick replies on notification cards continue to work through the same gateway.

Use the composer for text, voice messages (Ogg Opus recording and playback), photos, videos, documents, audio files, camera photos, contacts, polls, emoji, and stickers. Safe web links in messages are clickable in both compact and expanded views and open in your default browser on click. The list updates on incoming messages, including muted chats, and keeps pinned conversations above chats ordered by their last actual message. Both views keep the island docking arrows accessible. Visible voice notes load on demand. Their waveform is calculated from the audio locally, and replies show a quoted message when available.

Paste a photo with **Ctrl+V** to preview it, add a caption or remove it before sending. Documents show their filenames. Videos show a preview picture in chats, the media gallery and notification cards. Play videos with sound and seek controls from a chat, the media gallery or a notification card. Right-click a photo to copy it or choose **Save image as**. Use **Save as** for videos, documents, audio and voice messages. Saving opens the Windows file picker. The download limit is 24 MiB for photos and 100 MiB for other attachments. To draw a preview, Charles downloads a video when it comes into view, one at a time, so chats with many videos use more data. Playing it afterwards uses the same download. A video that WhatsApp no longer supplies shows an empty frame. The gateway may cache a file even if you cancel the picker.

Right-click a message or click the smile next to it to send or change a reaction (use **+** for more emoji, or click the badge below a message to view reactors and remove your own). Right-clicking also opens separate context menus for incoming and outgoing messages with reply (including private reply and private message in group chats), copy, forward, pin (for 24 hours, 7 days, or 30 days), edit (for your own text messages), message info (showing the received timestamp only), and single- or multi-select with confirmation for **Delete for me** or **Delete for everyone** (on your own messages). These actions work in both panel sizes and are executed via GOWA; pin display states and received timestamps are kept in memory for the active session only.

Select the chat header to view a contact or group. **Media, links, and docs** appears above the group members. Charles loads photo and video previews as you scroll through synced media. Older photos and videos may be unavailable if WhatsApp no longer supplies the file. For communities, GOWA supplies the available parent and linked groups. Group permissions determine who can edit the name or description, add or remove members, manage admins and reset invitation links.

Open **Emoji → Stickers** to browse locally saved stickers and distinct stickers from the linked account’s synced conversations. Scroll or choose **Load more** for the next page. GOWA does not expose the phone’s complete installed packs or favorites, and some old media can be unavailable. Right-click a chat for archive, pin, mute, mark read/unread, block (1:1), or delete actions (mute, unread, block, and delete require a newer GOWA version). Voice and video calls are not supported (incoming calls appear only as a notice). GIPHY and Clear Chat are not included.

Outgoing message status shows a clock while pending, a single gray tick after GOWA server acknowledgement, double gray ticks when delivered, double blue ticks when a read receipt arrives, and a blue microphone when a voice message is played. In group chats, status ticks follow WhatsApp's official rule: a single gray tick means server acknowledgement, double gray ticks appear only when delivered to every participant, double blue ticks appear only when every participant is confirmed to have read the message, and a blue microphone appears only when every participant has played a voice message (read and played remain separate, with no separate open-confirmation condition for photos, videos, or documents). For incoming voice or audio messages, Charles sends a played receipt to GOWA only when playback actually starts. When the participant list is uncertain or delivery receipts are incomplete, the status stays at most a single gray tick (never double gray or blue); receipt states are kept in memory for the active session only, and older history with missing receipts shows no tick.

Favorites, custom chat lists, recent emojis, and saved stickers are stored locally on your PC and are not synced to WhatsApp. Charles keeps panel messages and media in memory only, while the local GOWA gateway stores its linked-device session and SQLite chat cache under `%APPDATA%\Charles\whatsapp`. Logging out in **Settings → Services → WhatsApp** deletes that session, the chat cache and the downloaded media from this PC.

> **Note:** GOWA (`go-whatsapp-web-multidevice`) is an unofficial third-party WhatsApp Web multi-device gateway. WhatsApp does not offer an official personal-account API and may rate-limit, restrict, or ban accounts that use unofficial clients or automation. Charles only sends messages when you click Send and enforces a local rate limit, but use of the gateway is optional and at your own discretion.

![WhatsApp expanded dual-pane panel in the island](images/whatsapp-island.png)

![WhatsApp compact conversation view in the island](images/whatsapp-compact.png)

<a id="feature-smart"></a>

### Home Assistant

Connect your server under Services, then open **Tools → Smart home** and choose a device. Check its reported state after sending a command. [Server setup](PLUGINS-SETUP.md#home-assistant).

![Home Assistant](images/tool-home-assistant.png)

## Modules

<a id="feature-atlas"></a>

### FRP Atlas

Select **FRP Atlas** under Modules. Open the sample world to explore the map tools or generate a world and customize its regions.

![FRP Atlas](images/module-atlas.png)

<a id="feature-frp"></a>

### FRP

Open **FRP**, select a world and organize the campaign notes around its places and characters. Use Charles to work on the next session.

![FRP](images/module-frp.png)

<a id="feature-study"></a>

### Study with Charles

Open the study module, choose your course and organize the relevant material. Add an upcoming exam or reminder to plan review sessions.

![Study with Charles](images/module-study.png)
