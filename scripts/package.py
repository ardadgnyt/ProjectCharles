#!/usr/bin/env python3
"""Builds the installer payload Charles.zip from a Charles folder (developer tool).

    python3 scripts/package.py <Charles klasörü> <çıktı .zip>

Every file is read once; the bytes that go into the zip are the bytes that are hashed, so
charles-manifest.json (inside the zip) describes exactly what was packed. install.ps1 checks
the installed files against it and re-extracts anything that came out wrong.

The build stops if a Windows program or library in the source is not a valid PE file
(e.g. a truncated or zero-filled electron.exe) instead of shipping a broken installer.
"""
import hashlib
import json
import os
import re
import sys
import time
import zipfile

SKIP_DIRS = {'.git', '_to_delete', '_update', '_setup', 'release', 'modules-bundled', '__pycache__', '.qa', '.mimocode', 'alpha-backups', '.codex', '.agents', 'graphify-out', '.claude', 'dist-setup'}
# personal / machine-local files never go into an installer
SKIP_FILES = {
    'Charles.zip',
    'charles-manifest.json',
    'Charles-creator.json',
    'charles-install.json',  # the language chosen in setup on this computer
    '.env',
    # local-only notes (kept out of GitHub and releases)
    'docs/GITHUB.md',
    'docs/VERIFICATION-v0.4.4.md',
}
# v1.0.0: the never-ship rules of scripts/release-pack.cjs (SKIP), at any depth: secrets, keys,
# personal data and logs. Keep the two lists the same.
NEVER = re.compile(
    r'(^|/)(\.git|_update|_setup|dist-setup|_to_delete|__pycache__|graphify-out|history-images|history-videos|\.qa|probe\.exe|ExplorerMenu\.lib|\.DS_Store|Thumbs\.db)(/|$)'
    r'|(^|/)(\.env(\..*)?|Charles-creator\.json|charles-install\.json|charles-manifest\.json|personal\.json'
    r'|companion\.json|charles-history\.(json|sqlite)[^/]*|preferences\.json|subagents\.json(\.bak|\.tmp(-a)?)?'
    r'|mcp-(?:servers|permissions|metrics)\.json(\.bak|\.tmp(-a)?|\.corrupt-[^/]*)?'
    r'|[^/]*\.enc\.json(\.bak|\.tmp(-a)?|\.corrupt-[^/]*)?|[^/]*\.key|[^/]*\.pem|[^/]*\.log)$'
    r'|^Microsoft/Windows/PowerShell/ModuleAnalysisCache$',
    re.I,
)
# v1.0.0: Electron's downloader and its own dependencies (development only: npm's postinstall of
# the electron package uses them to fetch electron.exe). Nothing in app/, dist/, tools/ or the
# shipped packages requires them (checked with a require trace; package-lock marks them "dev"),
# and undici has advisories.
DEV_ONLY = tuple('node_modules/' + p + '/' for p in (
    '@electron/get', '@electron-internal/extract-zip', 'undici', 'env-paths', 'graceful-fs', 'progress',
    'semver', 'sumchecker',
    # The build tool (scripts/build.mjs, npm run build) and its platform programs (esbuild.exe):
    # dist/ is built before packing and nothing on a user's machine compiles (checked with a
    # require trace over the payload; package-lock marks them "dev"). The update zip carries no
    # node_modules at all.
    'esbuild', '@esbuild',
)) + (
    # npm's command shims (name, name.cmd, name.ps1) of the packages above: without their package
    # they would point at nothing
    'node_modules/.bin/esbuild', 'node_modules/.bin/semver', 'node_modules/.bin/install-electron',
)
# v1.0.0: developer folders. src/ is the TypeScript that npm run build turns into dist/, test/ the
# unit tests, scripts/ the build, setup and packing tools; nothing in app/, dist/, public/, setup/,
# tools/ or Charles.exe loads or starts a file in them (checked with a path trace). The repo's
# package.json ships unchanged: its npm scripts are never run on a user's machine.
DEV_ROOTS = ('src/', 'test/', 'scripts/')
STORE = ('.zip', '.gz', '.png', '.jpg', '.ico', '.mp3', '.ogg', '.wav', '.bin', '.onnx', '.woff2', '.7z', '.asar')
PE = ('.exe', '.dll', '.node', '.pyd')
CHUNK = 256 * 1024  # bigger reads come back wrong through the VM folder share


def hashed(rel):
    low = rel.lower()
    return low.endswith(PE) or low.startswith('node_modules/electron/dist/')


def must_be_pe(rel):
    # Windows binaries Charles runs. Other platforms' prebuilds (linux/darwin .node files)
    # and npm's placeholder scripts named *.exe are not Windows programs and are fine.
    low = rel.lower()
    if 'linux' in low or 'darwin' in low:
        return False
    return low.startswith('node_modules/electron/dist/') and low.endswith(PE) or (
        low.endswith(PE) and ('win32' in low or 'windows' in low or low.startswith(('tools/', 'app/voice/')))
    )


def read_all(path, size):
    # Folders shared from Windows into the VM sometimes end a read early on big files
    # (seen: electron.exe stopping at 16 MB / 85 MB). Reopen and continue from the same
    # position until the whole file is read; give up after repeated empty reads.
    done, empty = 0, 0
    while done < size and empty < 20:
        with open(path, 'rb') as f:
            f.seek(done)
            while done < size:
                block = f.read(min(CHUNK, size - done))
                if not block:
                    break
                done += len(block)
                empty = 0
                yield block
        if done < size:
            empty += 1
            time.sleep(0.25)


def valid_pe(head):
    if len(head) < 64 or head[:2] != b'MZ':
        return False
    off = int.from_bytes(head[0x3C:0x40], 'little')
    return 0 < off and off + 6 <= len(head) and head[off:off + 4] == b'PE\0\0'


def collect(src):
    """The files that go into the payload (paths relative to src, with forward slashes)."""
    files = []
    for root, dirs, names in os.walk(src):
        dirs[:] = sorted(
            d for d in dirs
            if d not in SKIP_DIRS and d.lower() not in {'releases', 'whisper-tools'}
            and os.path.relpath(os.path.join(root, d), src).replace(os.sep, '/').lower()
            not in {'modules/download', 'tools/voice-setup', 'tools/whisper'}
        )
        for name in sorted(names):
            rel = os.path.relpath(os.path.join(root, name), src).replace(os.sep, '/')
            # CLI self-updaters leave very large obsolete executable backups.
            # They are not runtime dependencies and can exceed release limits.
            if rel.startswith(('tools/', 'node_modules/')) and rel.lower().endswith(('.old', '.bak', '.download')):
                continue
            if rel in SKIP_FILES or rel.endswith(('.tar', '.log', '.pyc')) or (rel.startswith('node_modules/electron/dist/charles-host-') and rel.endswith('.exe')):
                continue
            if NEVER.search(rel) or rel.startswith(DEV_ONLY + DEV_ROOTS):
                continue
            files.append(rel)
    return files


def main(src, out):
    files = collect(src)
    voice = 'app/voice/whisper-cpu/'
    vad = 'app/voice/ggml-silero-v6.2.0.bin'
    if vad not in files or 'licenses/SILERO-VAD.txt' not in files:
        raise ValueError('Missing Silero VAD model or license. Run npm run setup:voice.')
    with open(os.path.join(src, vad), 'rb') as model:
        if hashlib.sha256(model.read()).hexdigest() != '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987':
            raise ValueError('Silero VAD checksum mismatch.')
    for name in ['whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll']:
        if voice + name not in files:
            raise ValueError('Missing CPU speech runtime: ' + name + '. Run npm run setup:voice.')
    for rel in files:
        if rel.lower().startswith(voice) and not re.fullmatch(
            r'whisper-cli\.exe|whisper\.dll|ggml(?:-base|-cpu-[a-z0-9]+)?\.dll', rel[len(voice):], re.I
        ):
            raise ValueError('Unexpected file in CPU speech runtime: ' + rel)
    piper = 'app/voice/piper/'
    if 'licenses/PIPER-LICENSE.txt' not in files:
        raise ValueError('Missing Piper license file licenses/PIPER-LICENSE.txt.')
    for name in [
        'piper.exe',
        'piper_phonemize.dll',
        'espeak-ng.dll',
        'onnxruntime.dll',
        'onnxruntime_providers_shared.dll',
        'models/tr_TR-cem-high.onnx',
        'models/tr_TR-cem-high.onnx.json',
        'models/en_US-john-medium.onnx',
        'models/en_US-john-medium.onnx.json',
    ]:
        if piper + name not in files:
            raise ValueError('Missing Built-in Piper TTS asset: ' + name + '. Run npm run setup:voice.')
    for rel_m, expected_sha in [
        (piper + 'models/tr_TR-cem-high.onnx', 'c4090e21a40edddb604eb7bc1083231970a90f24cbee5b0c75c819934c5fd7f4'),
        (piper + 'models/en_US-john-medium.onnx', '789c6c875726e627ddee93d51d8727859abe9c091c3d141591f4b83c2072e988'),
    ]:
        with open(os.path.join(src, rel_m), 'rb') as mf:
            h = hashlib.sha256()
            for blk in iter(lambda: mf.read(1024 * 1024), b''):
                h.update(blk)
            if h.hexdigest() != expected_sha:
                raise ValueError('Built-in Piper model checksum mismatch: ' + rel_m)
    manifest, problems, full = {}, [], {}
    with zipfile.ZipFile(out, 'w', allowZip64=True) as z:
        for rel in files:
            path = os.path.join(src, rel)
            size = os.path.getsize(path)
            # v0.9.24: large programs are compressed too: they are the setup's biggest saving
            store = rel.lower().endswith(STORE) or rel.startswith('models/')
            info = zipfile.ZipInfo.from_file(path, rel)
            info.compress_type = zipfile.ZIP_STORED if store else zipfile.ZIP_DEFLATED
            digest, total, head = hashlib.sha256(), 0, b''
            with z.open(info, 'w', force_zip64=size > 2**31) as w:
                for block in read_all(path, size):
                    if len(head) < 4096:
                        head += block[: 4096 - len(head)]
                    digest.update(block)
                    w.write(block)
                    total += len(block)
            if total != size:
                problems.append(f'{rel}: {total} bayt okundu, {size} bekleniyordu')
            if must_be_pe(rel) and not valid_pe(head):
                problems.append(f'{rel}: geçerli bir Windows programı değil')
            full[rel] = digest.hexdigest().upper()
            manifest[rel] = [total, full[rel] if hashed(rel) else None]
        z.writestr('charles-manifest.json', json.dumps({'format': 1, 'files': manifest}))
    if problems:
        os.remove(out)
        print('PAKET OLUŞTURULMADI:\n  ' + '\n  '.join(problems[:20]))
        sys.exit(1)
    # Every file's hash, for a second independent read of the source (see DEVELOPMENT.md).
    json.dump(full, open(out + '.hashes.json', 'w'))
    exe = manifest.get('node_modules/electron/dist/electron.exe')
    print(f'{len(files)} dosya paketlendi; electron.exe {exe[0] if exe else "YOK"} bayt')


if __name__ == '__main__':
    # --list <folder>: print what would be packed, write nothing (used to check the rules)
    if sys.argv[1] == '--list':
        sys.stdout.reconfigure(encoding='utf-8')
        print('\n'.join(collect(sys.argv[2])))
    else:
        main(sys.argv[1], sys.argv[2])
