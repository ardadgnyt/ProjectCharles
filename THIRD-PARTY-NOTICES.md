# Third-party materials

Charles' own code, the Slime character, the app icon and the interface sounds belong to
HzPederPan (see `LICENSE` and `LICENSE-ASSETS.md`). The components below keep their own licenses.

## Inspiration

Charles’s design is inspired by Charles from the *Epic Minequest* video series on Sam Green’s
YouTube channel (https://www.youtube.com/@SamGreen). No artwork, audio or video from that series
is included in Project Charles, and the project is not affiliated with Sam Green.

## MultiDrop / Quick Share

Since v0.9.5, Windows Quick Share runs the MultiDrop Python backend directly
from tools/quickshare/vendor, reference commit
60119f5d32ae2c68ca755c04776e0d62b6a43489 (GPL-3.0-or-later).
Its source, LICENSE and THIRD_PARTY_NOTICES.md are shipped there. Charles's
adapter, source hashes, dependency lock and explicit upstream modifications
are documented in tools/quickshare/README.md and charles.patch.
The private Python runtime and cryptography/cffi/protobuf/zeroconf/ifaddr/
pycparser libraries retain their original license files in that folder.

The small mDNS packet helpers in app/files/mdns-wire.cjs come from Charles's
earlier JavaScript adaptation of https://github.com/digitaldanis/multidrop
(reference revision 60119f5, GPL-3.0-or-later); the JavaScript Quick Share
engine itself was removed in v0.9.6 in favour of the vendored backend above.
Project Charles source code is distributed under GPL-3.0-or-later; see LICENSE.
The upstream notice is preserved in licenses/multidrop-NOTICES.md. Components
mentioned there that are not shipped with Charles are not Charles dependencies.

Versions of dependencies and their registry integrity hashes are pinned in `package-lock.json`. Their own license files remain in the installed packages.

Markdown formatting uses markdown-it 15.0.2. License notices for its bundled dependencies are retained in `licenses/`. Raw HTML and remote images are disabled; only HTTP(S) links are actionable.


## Local speech
- whisper.cpp v1.9.2, MIT: https://github.com/ggml-org/whisper.cpp/tree/v1.9.2. License: licenses/WHISPER-CPP-LICENSE.
- OpenAI Whisper multilingual base weights, MIT: https://huggingface.co/ggerganov/whisper.cpp. License: licenses/WHISPER-MODEL-LICENSE.
- Model SHA-256: 60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe.
- Runtime archive SHA-256: 49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a.
- Windows Turkish speech uses the installed Windows SAPI / OneCore voice; no voice package is redistributed.

- Active speech model: Whisper multilingual small. SHA-256: 1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b. Same MIT Whisper model license.

## v1.1
Reading accessories are vector code inspired by the user-provided Charles-okuyor.gif.
Local document extraction: pdf-parse 1.1.1 (MIT, including its bundled PDF.js notices) and fflate 0.8.3 (MIT). Original package licenses remain in node_modules.

## v3.0
Bundled official clients: @google/gemini-cli 0.63.0, @google/genai 2.28.0 and @anthropic-ai/claude-code 2.1.357. Their license notices remain in node_modules. Authentication uses the official clients, not a shared account or redistributed credentials.

Wake model: Whisper multilingual tiny, same MIT model license. SHA-256: be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21.

## v3.1
Node.js 24.21.0 Windows x64 runtime is bundled for the interactive Gemini CLI. Its complete license is retained in tools/node/LICENSE.

## v3.1 R2
Official Google Antigravity CLI (now 1.6.3) replaces the Gemini CLI consumer account connection. Origin and checksum: tools/antigravity/NOTICE.txt. Google service terms apply to account use.

## v3.2 additions

- Cursor Agent CLI, Windows x64 package 2026.12.23-045d656, downloaded from https://downloads.cursor.com/lab/2026.12.23-045d656/windows/x64/agent-cli-package.zip . Bundled upstream notices are preserved in tools/cursor. Cursor is an independent service and requires its own account/terms.
- ImapFlow and mailparser (npm): upstream licenses and dependencies are preserved under node_modules. Used for user-configured TLS IMAP access.


## Download tools (0.8.1)

- **yt-dlp**: Unlicense; official Windows builds include components with their own licenses.
  Source and notices: https://github.com/yt-dlp/yt-dlp and
  https://github.com/yt-dlp/yt-dlp/blob/master/THIRD_PARTY_LICENSES.txt .
- **FFmpeg**: the bundled 6.0 essentials Windows build is GPL v3, obtained through
  ffmpeg-static 5.2.0. Build/source distribution: https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.0
  and https://www.gyan.dev/ffmpeg/builds/ . FFmpeg source: https://git.ffmpeg.org/ffmpeg.git (n6.0).
  License: https://www.gnu.org/licenses/gpl-3.0.html . FFmpeg runs as a separate executable;
  the Download module and, since 0.8.10, the island's converter start it.
- Executable versions and hashes are recorded in tools/download/versions.json.
  Download tool license texts and source references accompany the installer in licenses/download/.

## KaTeX
KaTeX 0.19.0 (MIT), used to render equations locally as MathML. See licenses/katex/LICENSE.

## WhatsApp gateway (0.8.8)
"Mesajlar Charles'ta" (Ayarlar → Eklentiler → WhatsApp) uses GOWA, go-whatsapp-web-multidevice
by Aldino Kemal (MIT License): https://github.com/aldinokemal/go-whatsapp-web-multidevice .
It is not shipped with Charles: when the user turns the feature on, Charles downloads the
Windows build from GOWA's GitHub release, checks it against the SHA-256 GOWA publishes, keeps it
in %APPDATA%\Charles\whatsapp\gateway and runs it as a separate program on 127.0.0.1 only.
WhatsApp is a trademark of WhatsApp LLC; Charles is not affiliated with or endorsed by it.

## Models on this computer (v1.2.4)
Not shipped with Charles. When the user presses Download in Settings → AI Models, Charles fetches these
files from the addresses fixed in `app/ai/local-models.cjs` and checks their size and SHA-256:

- **llama.cpp** b13665, Windows x64 Vulkan build (MIT License, Copyright (c) 2023-2026 The ggml authors):
  https://github.com/ggml-org/llama.cpp . `llama-server.exe` runs as a separate program on 127.0.0.1 only.
- **Qwen3.5 4B / 9B, Qwen3.6 35B A3B and Qwen3.8 27B**, abliterated by huihui-ai, GGUF conversions by
  mradermacher (Apache License 2.0): https://huggingface.co/mradermacher . Base models: Qwen team, Alibaba Cloud.
  These modified models are not made, supported or endorsed by the Qwen team or by Charles.

The Apache License 2.0 text is in `licenses/APACHE-2.0.txt`.

## Voice Assistant (v1.2.3)

- **Architectural reference — OpenUltron / OpenJarvis**: The local-first voice assistant behavior
  (pre-wake audio buffering, adaptive silence detection, barge-in, follow-up window, and local
  fast-path command routing) was informed as a technical reference by OpenUltron
  (https://github.com/codeWithNitish01/OpenUltron, commit `f59dc67387591a31fbcd08498d7bd13e64cebc96`,
  Apache License 2.0) and its upstream OpenJarvis project. Charles's implementation
  (`app/voice/assistant.cjs`, `app/voice/commands.cjs`, `app/voice/services.cjs`,
  `app/voice/speech.cjs`, `src/voice/voice-session.ts`, `src/voice/voice-assistant.ts`) is an
  independent JavaScript/TypeScript implementation under Charles's existing `GPL-3.0-or-later`
  license. No source code, graphics, voice-identity models, or Python services from OpenUltron or
  OpenJarvis are copied or redistributed in Project Charles, and Project Charles is not affiliated
  with or endorsed by OpenUltron or OpenJarvis. The complete Apache License 2.0 text is retained
  at `licenses/APACHE-2.0.txt`.
- **Speech output**:
  - **Google TTS**: Uses the official `@google/genai` 2.28.0 SDK (Apache License 2.0; original
    package license retained in `node_modules/@google/genai` and full text in `licenses/APACHE-2.0.txt`)
    with `gemini-3.8-flash-lite-tts` (`v1beta`) only when the user configures their own API key.
    Google API terms and quotas apply.
  - **Built-in Piper TTS (offline default & automatic fallback)**:
    - **Piper** (`2023.11.14-2`, `piper.exe`, `piper_phonemize.dll`, MIT License; archive SHA-256 `f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea`): https://github.com/rhasspy/piper
    - **ONNX Runtime** (`onnxruntime.dll`, `onnxruntime_providers_shared.dll`, MIT License): https://github.com/microsoft/onnxruntime
    - **eSpeak NG** (`espeak-ng.dll`, `espeak-ng-data/`, GNU GPL v3.0 or later): https://github.com/espeak-ng/espeak-ng
    - **Turkish voice model (`tr_TR-cem-high.onnx`, Cem)**: MIT License, https://huggingface.co/dcx514ai/piper_tts_turkish_high (commit `95fff7948c913efe905b42081dd913aa250d6bec`, SHA-256 `c4090e21a40edddb604eb7bc1083231970a90f24cbee5b0c75c819934c5fd7f4`).
    - **English voice model (`en_US-john-medium.onnx`, John)**: Public Domain (LibriVox dataset) / MIT (`rhasspy/piper-voices` tag `v1.0.0`, SHA-256 `789c6c875726e627ddee93d51d8727859abe9c091c3d141591f4b83c2072e988`).
    - Complete license notices are retained in `licenses/PIPER-LICENSE.txt`.
  - **Microsoft William Multilingual**: Uses the official Azure AI Speech REST API (`en-AU-WilliamMultilingualNeural` for both Turkish and English) only when the user configures their own Azure Speech key and region. Microsoft Azure terms and quotas apply; no unofficial Edge WebSocket scraper or proprietary Microsoft voice pack is redistributed. If unconfigured or quota is exhausted, Charles falls back automatically to Built-in Piper TTS.
  - **Windows SAPI / OneCore**: Retained only for General → Read aloud and emergency local fallback; no Windows voice packs are redistributed.
- **Silero VAD v6.2** detects speech locally before transcription. Copyright (c) 2020-present
  Silero Team. [Upstream](https://github.com/snakers4/silero-vad/tree/v6.2) and
  [GGML model](https://huggingface.co/ggml-org/whisper-vad/blob/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v6.2.0.bin).
  The MIT license is included in `licenses/SILERO-VAD.txt`.
