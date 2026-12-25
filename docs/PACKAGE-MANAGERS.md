# Winget and Scoop

The repository holds manifests for the **Windows Package Manager (Winget)** in
[`packaging/winget/`](../packaging/winget/) and for **Scoop** in
[`packaging/scoop/charles.json`](../packaging/scoop/charles.json).

> **Status in v1.3.1: not published.** Charles is not in `microsoft/winget-pkgs` or in a Scoop bucket yet. The
> manifests in the repository carry the placeholder hash `SHA256-PENDING-run-update-manifests` until
> `scripts/update-manifests.cjs` has written the real one; with it, Winget and Scoop refuse them. The commands
> below work only once a release has been stamped and published.

## What the manifests install

The release ZIP `charles-setup-<version>.zip` holds `CharlesSetup.exe` and its `.sha256`. `CharlesSetup.exe`
(`setup/CharlesSetup.cs`) is a per-user setup **wizard**:

- no administrator rights; default folder `%LOCALAPPDATA%\Programs\Charles`;
- it registers the uninstall entry `HKCU\…\Uninstall\ProjectCharles` (name `Charles`, publisher `HzPederPan`,
  the package version);
- **it has no silent or unattended mode.** The only command-line argument is `/uninstall`, used by the
  uninstaller. The manifests therefore declare only an interactive install and no installer switches.
- your data lives in `%APPDATA%\Charles`; the uninstaller deletes it only if you tick that option.

### Winget (`HzPederPan.Charles`)

`InstallerType: zip` with `NestedInstallerType: exe` (`CharlesSetup.exe`), `Scope: user`,
`InstallModes: [interactive]`, `ProductCode: ProjectCharles` so Winget can match the installed entry.

Once published:

```powershell
winget install --id HzPederPan.Charles -e
```

Winget downloads and checks the ZIP and opens the setup wizard. `winget upgrade --id HzPederPan.Charles -e` opens
the wizard of the new version. Charles also updates itself.

### Scoop (`charles`)

Scoop has no setup-wizard model, so the Scoop manifest only downloads and checks the setup: it adds the command
`charles-setup` and a **Charles Setup** Start Menu shortcut, which open the wizard. There is no `persist`: Charles
keeps nothing in the Scoop folder. `scoop uninstall charles` removes only the setup; Charles itself is removed in
Windows Settings → Apps.

Once a stamped manifest is published (for example in a bucket):

```powershell
scoop install <bucket>/charles
charles-setup
```

`checkver` reads the latest release from the GitHub API (`$.tag_name`, `v([\d.]+)-stable`), and `autoupdate`
takes the hash from the release's `charles-setup-<version>.zip.sha256`.

## Stamping the manifests for a release (maintainers)

After `release/v<version>/charles-setup-<version>.zip` and its `.sha256` exist (`python -B scripts/setup-zip.py`,
or the release workflow):

```powershell
node scripts/update-manifests.cjs --version 1.3.1 --setup release/v1.3.1/charles-setup-1.3.1.zip
node scripts/update-manifests.cjs --check
```

| Option | Meaning |
| --- | --- |
| `--version <x.y.z>` | the version; defaults to `package.json` |
| `--setup <file>` | `charles-setup-<version>.zip` or `charles-setup-<version>.zip.sha256` |
| `--sha256 <64 hex>` | the hash itself, when the file is not at hand |
| `--release-dir <dir>` | a folder holding the ZIP and/or its `.sha256` (older form of `--setup`) |
| `--tag <tag>` | the release tag; defaults to `v<version>-stable` (`v<version>` for a pre-release). `--check` expects the default |
| `--root <dir>` | another checkout (tests) |
| `--check` | writes nothing; exits with 1 and lists the problems unless all four manifests agree on version, URL and a real hash |

The script refuses:

- a file with another name, a `.sha256` that names another file, and a ZIP that does not match its `.sha256`;
- the placeholder `SHA256-PENDING-run-update-manifests`, an all-zero hash and anything that is not 64 hex digits.

It prepares all four files before writing any of them, and writes each one through a temporary file, so a failed
run changes nothing. The release workflow ([SIGNING.md](SIGNING.md)) runs it after signing and zipping and uploads
the stamped manifests with the release files. Commit the stamped manifests only together with the published
release.

## Publishing (not done yet)

### Winget

```powershell
winget validate --manifest .\packaging\winget
winget settings --enable LocalManifestFiles
winget install --manifest .\packaging\winget
```

`winget validate` is expected to warn that an `exe` installer has no silent switches. The `microsoft/winget-pkgs`
repository asks for installers that can run unattended, so **a submission is likely to be refused until
`CharlesSetup.exe` gets a real silent mode** (for example `/silent` with the default folder and options). When it
does, add `InstallModes: [interactive, silent, silentWithProgress]` and the matching `InstallerSwitches`, and only
then submit the three files under `manifests/h/HzPederPan/Charles/<version>/`.

### Scoop

```powershell
scoop install .\packaging\scoop\charles.json
```

Copy the stamped `charles.json` into the `bucket/` folder of a Scoop bucket repository. Whether the official
buckets would take a setup-only manifest is up to their maintainers.
