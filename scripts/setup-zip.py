"""Package the checksum-verified CharlesSetup payload as a downloadable setup ZIP."""
import hashlib
import json
import pathlib
import struct
import subprocess
import sys
import tempfile
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
version = json.loads((root / 'package.json').read_text(encoding='utf-8'))['version']
out = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root / 'release' / ('v'+version)
# anywhere else in the project the unfinished setup and older packages would be packed into the new one
if (out == root or root in out.parents) and (root / 'release') not in (out, *out.parents):
    raise SystemExit('The target must be under release/ or outside the project: '+str(out))
out.mkdir(exist_ok=True,parents=True)
target = out / ('charles-setup-'+version+'.zip')
with tempfile.TemporaryDirectory(dir=out) as work:
    subprocess.run([sys.executable,'-B',str(root/'scripts/setup-pack.py'),work],check=True)
    exe = pathlib.Path(work)/'CharlesSetup.exe'
    with exe.open('rb') as stream:
        stream.seek(-56,2)
        digest, start, size, magic = struct.unpack('<32sqq8s',stream.read(56))
        if magic != b'CHARLES1' or size + start + 56 != exe.stat().st_size:
            raise ValueError('Invalid setup footer')
        stream.seek(start)
        sha = hashlib.sha256()
        while size:
            chunk = stream.read(min(size,1048576))
            if not chunk:
                raise ValueError('Truncated setup payload')
            sha.update(chunk)
            size -= len(chunk)
        if sha.digest() != digest:
            raise ValueError('Invalid embedded setup checksum')
    temp = pathlib.Path(work)/target.name
    with zipfile.ZipFile(temp,'w',compression=zipfile.ZIP_STORED,allowZip64=True) as package:
        package.write(exe, exe.name)
        package.write(str(exe)+'.sha256', exe.name+'.sha256')
    with zipfile.ZipFile(temp) as package:
        with package.open(exe.name) as src:
            actual = hashlib.file_digest(src,'sha256').hexdigest()
        if actual != package.read(exe.name+'.sha256').decode().split()[0]:
            raise ValueError('Installer checksum mismatch')
    temp.replace(target)
with target.open('rb') as src:
    value = hashlib.file_digest(src,'sha256').hexdigest()
pathlib.Path(str(target)+'.sha256').write_text(value+'  '+target.name+'\n',encoding='utf-8')
print(target.name,value)
