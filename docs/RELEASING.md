# Releasing Project Charles

This guide documents how to prepare, verify, package, and publish a Windows x64 release of Project Charles using the repository's real build scripts and manual GitHub Actions workflow.

Related references: [Code signing](SIGNING.md) · [Update format](UPDATES.md) · [Package managers](PACKAGE-MANAGERS.md) · [Developer guide (Packaging)](../DEVELOPMENT.md#9-packaging)

## Prerequisites

- **Windows 10/11 (x64)** — native Windows binaries (`Charles.exe`, `app/system/charles-helper.exe`, `CharlesSetup.exe`) are compiled with the .NET Framework C# 5 compiler built into Windows.
- **Node.js 22+** (CI uses **Node.js 24**).
- **Python 3.11+** (CI uses **Python 3.13**; locally you can also use `tools\quickshare\python\python.exe`).
- Local helper directories `tools/antigravity` and `tools/cursor` if you are shipping full release packages (they are not tracked in git; see [CI workflow limits](#manual-github-actions-workflow)).

## 1. Pre-release preparation

1. **Bump version in `package.json`.**
   - Update `"version"` (e.g. `"1.3.3"`).
   - If Electron was upgraded, update all four fields of `"charlesRuntime"` (`electron`, `url`, `sha256`, `bytes`) together so in-place updaters fetch the matching runtime (verified by `test/v100-runtime.test.cjs`).
2. **Finalize `CHANGELOG.md`.**
   - Ensure the top release section uses the final heading format (`## v<version> Stable — <Month Day, Year>`) with no `Unreleased` header. Charles reads this section to display "What's new" after first install or update.
3. **Refresh dependencies and pinned runtimes:**

   ```powershell
   npm ci
   npm run setup
   npm run setup:voice
   python -B scripts/setup-quickshare.py
   ```

   If `yt-dlp.exe` / `ffmpeg.exe` need refreshing, also run `npm run setup:download`.
4. **Build and check binary metadata:**

   ```powershell
   npm run build
   ```

   Confirm `Charles.exe` and `app/system/charles-helper.exe` report `ProductName = Charles` and `ProductVersion = <major>.<minor>.<patch>.0`:

   ```powershell
   foreach ($bin in 'Charles.exe', 'app/system/charles-helper.exe') {
     (Get-Item $bin).VersionInfo | Select-Object FileName, ProductName, ProductVersion, FileVersion
   }
   ```
5. **Audit dependencies and payload contents:**
   - Run `npm audit` **without** `--omit=dev` (Electron is in `devDependencies` but its `dist/` ships inside the installer).
   - Inspect what `scripts/package.py` will include without writing an archive:

     ```powershell
     python -B scripts/package.py --list release/v<version>
     ```

## 2. Automated tests

Run the full local test suite before packaging (`test/` is not tracked in git, so CI skips it):

```powershell
npm test
```

Key release, packaging, runtime, and update test suites included in `npm test`:

| Test file | What it checks |
| --- | --- |
| `test/v100-pack.test.cjs` | Release packer exclusions (no secrets, personal data, `.qa`, or dev-only tools) and payload layout |
| `test/v100-runtime.test.cjs` | `package.json` `charlesRuntime` matches `devDependencies.electron` and installed Electron |
| `test/v104-release.test.cjs` | Release notes parsing and launcher/host metadata consistency |
| `test/update081.test.cjs` | In-place update staging, checksum verification, and file swap safety |
| `test/v130-manifests.test.cjs` | Winget and Scoop manifest generation and `--check` validation |
| `test/quickshare-runtime.test.cjs` | Quick Share runtime migration (`quickshare-tools/` → `tools/quickshare/`) |

## 3. Local packaging (recommended for full releases)

Because `tools/antigravity` and `tools/cursor` are not in git, build final release archives locally when shipping those helpers:

1. **In-place update package** (`charles-update-<version>.zip` + `.sha256`):

   ```powershell
   npm run release:pack -- release/v<version>
   ```

   `scripts/release-pack.cjs` verifies `Charles.exe` host stamp alignment with `setup/CharlesLauncher.cs` and `app/main.cjs`, checks `dist/index.html` matches `package.json`'s version label, verifies Silero VAD and Built-in Piper TTS checksums, stages `quickshare-tools/` and `download-tools/`, and writes the ZIP and `.sha256`.

2. **Installer package** (`charles-setup-<version>.zip` + `.sha256`):

   ```powershell
   python -B scripts/setup-zip.py release/v<version>
   ```

   `scripts/setup-zip.py` runs `scripts/setup-pack.py` (which compiles `setup/CharlesSetup.cs` via `scripts/build-setup.ps1` and appends the payload + 56-byte `CHARLES1` footer), verifies the embedded payload SHA-256 and `CharlesSetup.exe.sha256`, and writes `charles-setup-<version>.zip` + `.sha256`.

3. **Stamp and validate Winget & Scoop manifests:**

   ```powershell
   node scripts/update-manifests.cjs --version <version> --setup release/v<version>/charles-setup-<version>.zip
   node scripts/update-manifests.cjs --check
   ```

   This updates `packaging/winget/*.yaml` and `packaging/scoop/charles.json` atomically from the final setup ZIP hash.

## 4. Install and in-place update verification

Before publishing a release, verify both user upgrade paths on Windows:

### Clean installation test (`CharlesSetup.exe`)
1. Verify `charles-setup-<version>.zip` against `charles-setup-<version>.zip.sha256`, extract it, and verify `CharlesSetup.exe` against `CharlesSetup.exe.sha256`:

   ```powershell
   (Get-FileHash .\release\v<version>\charles-setup-<version>.zip -Algorithm SHA256).Hash.ToLower()
   Get-Content .\release\v<version>\charles-setup-<version>.zip.sha256
   ```
2. Run `CharlesSetup.exe` into a fresh install directory (or isolated test profile).
3. Confirm Start Menu / desktop shortcuts point to `Charles.exe` with the Charles icon, the app launches cleanly without startup errors (`%APPDATA%\Charles\startup-errors.log`), the version label matches `v<version> Stable`, and `Uninstall Charles.exe` cleanly removes installed files without touching user data unexpectedly.

### In-place update test (`charles-update-<version>.zip`)
1. Start from an installation of the previous stable version (with existing settings/chats in `%APPDATA%\Charles`).
2. Verify `charles-update-<version>.zip` against `charles-update-<version>.zip.sha256`.
3. Apply the update (via **Settings → General → Updates** against a draft/staging release or local update harness) and confirm:
   - Checksum verification succeeds and staging swaps cleanly without deleting protected user/tool folders.
   - If `charlesRuntime` changed, `Charles.exe` applies `_update\runtime\pending.json` on relaunch.
   - Quick Share (`quickshare-tools/`) and download tools (`download-tools/`) migrate into `tools/` on first launch.
   - Existing `%APPDATA%\Charles` profile data, encrypted credentials, and chats remain intact, and the "What's new" dialog shows the new `CHANGELOG.md` entry.

## 5. Manual GitHub Actions workflow

[`.github/workflows/release.yml`](../.github/workflows/release.yml) runs **only on manual dispatch** (**Actions → Release → Run workflow**). Automatic `push: tags` triggers are disabled so CI never races with or overwrites locally built release packages.

- **`create_draft_release` input (default `false`):**
  - `false`: builds, optionally signs, stamps Winget/Scoop manifests, and uploads `charles-<version>-release` as a 14-day workflow artifact without creating a GitHub Release.
  - `true`: additionally runs the `publish` job to create a **draft** GitHub Release (`v<version>-stable` for stable releases, `v<version>` for prereleases) with all four release files attached.
- **Optional code signing:** When `WINDOWS_SIGN_CERT_BASE64` and `WINDOWS_SIGN_CERT_PASSWORD` secrets are configured, CI signs `Charles.exe`, `app/system/charles-helper.exe`, and `CharlesSetup.exe` (verifying `SIGNED-FOOTER-V1` behind the PE certificate table) before zipping and generating SHA-256 files. Without those secrets, CI builds unsigned packages. See [SIGNING.md](SIGNING.md).
- **CI limitations:** `tools/antigravity`, `tools/cursor`, and `test/` are not tracked in git. CI emits a warning and omits those helpers and tests; ship locally built packages whenever Antigravity and Cursor helpers must be bundled.

## 6. Publishing checklist

1. (Optional) Run a local antivirus scan on `CharlesSetup.exe` and `charles-update-<version>.zip` and document results in `docs/SCAN-v<version>.md`.
2. Create and publish the GitHub Release for tag `v<version>-stable` with all four files:
   - `charles-setup-<version>.zip`
   - `charles-setup-<version>.zip.sha256`
   - `charles-update-<version>.zip`
   - `charles-update-<version>.zip.sha256`
3. Update `README.md` release badge, download links, SHA-256 hashes, and scan report reference only **after** the new release assets are published.
4. Keep `packaging/winget/*.yaml` and `packaging/scoop/charles.json` in sync (`node scripts/update-manifests.cjs --check`).
