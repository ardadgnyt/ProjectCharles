# Windows code signing

[`.github/workflows/release.yml`](../.github/workflows/release.yml) can sign the Windows programs of Charles with
Authenticode using a certificate file (`.pfx`) through `signtool.exe`. Signing is optional. **Without the
certificate secrets the workflow skips signing and builds the same packages unsigned**; it does not fail.

> Status in v1.3.1: no code-signing certificate is configured yet. Charles v1.3.1 is published unsigned, as every
> release before it, so Windows SmartScreen may warn about it. Local Kaspersky scan results for the published
> packages are available in [`docs/SCAN-v1.3.1.md`](SCAN-v1.3.1.md).

## When the workflow runs

- **Manual dispatch only** (**Actions → Release → Run workflow**). Automatic `push: tags` triggers are disabled so
  that publishing a locally built release tag (`v1.3.1-stable`) by hand never triggers CI to race with or overwrite
  the local packages.
- By default, a manual run uploads the build files as a workflow artifact without touching GitHub Releases. Set the
  `create_draft_release` workflow input to `true` when you want CI to create a **draft** GitHub Release for review.
- The workflow never edits `package.json`. Once signing and CI fetching of helper tools are active, tag triggers
  can be re-enabled if desired.

## Order of the steps

1. `npm ci`, `npm run setup`, `npm run setup:voice`, `python -B scripts/setup-quickshare.py`, `npm run build`, and
   the tests when the checkout has them (`test/` is not tracked in git, so in CI they are normally skipped and run
   locally before tagging).
2. `Charles.exe` and `app/system/charles-helper.exe` are signed when the `.pfx` secrets are configured.
3. `npm run release:pack -- release/v<version>` packs the update package with the signed programs and writes its
   `.sha256`.
4. The setup:
   - When signing is configured and `setup/CharlesSetup.cs` carries `SIGNED-FOOTER-V1` (enabled since v1.3.0): `CharlesSetup.exe` is built, signed, its payload is verified behind the Authenticode certificate table, and only then it is hashed and zipped into `charles-setup-<version>.zip` + `.sha256`.
   - Without signing secrets (or without `SIGNED-FOOTER-V1`): `python -B scripts/setup-zip.py release/v<version>` builds unsigned `CharlesSetup.exe`, verifies its payload and writes `charles-setup-<version>.zip` and its `.sha256`.
5. `node scripts/update-manifests.cjs` writes the version, URL and SHA-256 of the final setup ZIP into the Winget and
   Scoop manifests ([PACKAGE-MANAGERS.md](PACKAGE-MANAGERS.md)), and `--check` checks them.

All checksums are made after signing, so they describe the files that are published.

## How CharlesSetup.exe stays readable when signed (`SIGNED-FOOTER-V1`)

`scripts/setup-pack.py` builds `CharlesSetup.exe` as the compiled setup program followed by the payload and a
56-byte footer:

```text
[setup program][Charles.zip payload][32 B payload SHA-256][8 B payload start][8 B payload length]["CHARLES1"]
```

Authenticode signing appends the certificate table (`WIN_CERTIFICATE`, data directory 4 of the PE header) after the
footer, padded to 8 bytes. Starting in v1.3.0, `Package.Find` in `setup/CharlesSetup.cs` (`SIGNED-FOOTER-V1`) reads
the PE security directory (`DataEnd`) to locate the end of the program's own bytes before the certificate table and
scans 0–7 bytes of alignment padding for `"CHARLES1"`, validating `Stub + Length + 56 == end - pad`. Unsigned builds
still read directly from the end of the file, and the CI workflow verifies the signed payload layout before zipping
and hashing `CharlesSetup.exe`.

`Charles.exe` and `charles-helper.exe` carry nothing after their PE data and are signed without any change. The host
stamp that `scripts/release-pack.cjs` looks for in `Charles.exe` stays inside the file when it is signed.

## Certificate file (`signtool.exe`)

For an OV code-signing certificate that can be exported as `.pfx`. (EV certificates and most certificates issued
since June 2023 live on a hardware token or in a cloud HSM and cannot be used as a file; use the provider's own
signing service or cloud HSM tooling for those.)

1. Encode the file:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes('.\charles-signing.pfx')) | Set-Clipboard
   ```

2. Add two repository **secrets** (Settings → Secrets and variables → Actions):

   | Secret | Content |
   | --- | --- |
   | `WINDOWS_SIGN_CERT_BASE64` | the Base64 text of the `.pfx` |
   | `WINDOWS_SIGN_CERT_PASSWORD` | its password |

The workflow writes the certificate to `%RUNNER_TEMP%\charles-sign.pfx`, signs with
`signtool sign /fd SHA256 /td SHA256 /tr <timestamp server>` (DigiCert, then Sectigo), checks with
`signtool verify /pa`, and deletes the file in a step that always runs. The secrets go into environment variables
first; none is written to the log or used in an `if:` condition.

## File metadata

Every Windows binary carries consistent `ProductName`, `ProductVersion`, `FileVersion`, and `CompanyName`
attributes verified by the release workflow:

| Binary | `ProductName` | `ProductVersion` / `FileVersion` | `CompanyName` |
| --- | --- | --- | --- |
| `Charles.exe` (`setup/CharlesLauncher.cs`) | `Charles` | `<major>.<minor>.<patch>.0` (e.g. `1.3.1.0`) | `HzPederPan` |
| `app/system/charles-helper.exe` (`setup/CharlesHelper.cs`) | `Charles` | `<major>.<minor>.<patch>.0` (e.g. `1.3.1.0`) | `HzPederPan` |
| `CharlesSetup.exe` (`setup/CharlesSetup.cs`) | `Charles` | `<major>.<minor>.<patch>.0` (e.g. `1.3.1.0`) | `HzPederPan` |

See [`docs/PRIVACY.md`](PRIVACY.md) for the project's privacy policy.

## Limits of the CI build

- **Antigravity and Cursor helpers:** `tools/antigravity` and `tools/cursor` are not in git and no script downloads
  them. A package built in CI does not contain them; the workflow warns. Until they get a pinned download, build the
  release packages locally (DEVELOPMENT.md, section 9) when they are needed.
- **Tests:** `test/` is not tracked, so CI normally does not run them.
- **Not tried in CI yet:** signing with a real certificate has not run for this project, because none is configured.
  The steps follow the documentation of `signtool`, and the first signed run should be checked by hand (draft
  release, `Get-AuthenticodeSignature`, a test install).
- **Hugging Face model files** from `npm run setup:voice` come from the `main` branch with a fixed SHA-256; if a file
  there changes, the download fails rather than packing something else.

## SmartScreen

A signature shows the publisher, but SmartScreen also uses reputation: a new certificate, and every new file, can
still show "Windows protected your PC" until enough people have run it. Timestamping (`/tr`, `/td SHA256`) keeps the
signature valid after the certificate expires.

## Checking a download

```powershell
Get-AuthenticodeSignature .\CharlesSetup.exe | Format-List Status, StatusMessage, SignerCertificate, TimeStamperCertificate
(Get-FileHash .\charles-setup-1.3.1.zip -Algorithm SHA256).Hash.ToLower()
Get-Content .\charles-setup-1.3.1.zip.sha256
```

An unsigned file reports `NotSigned`; a signed one `Valid`. The two hashes must be the same.
