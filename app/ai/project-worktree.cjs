'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash, randomUUID} = require('node:crypto');
const {promisify} = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const fsp = fs.promises;

function repoRoot(folder) {
  for (let dir=path.resolve(folder);;dir=path.dirname(dir)) {
    if (fs.existsSync(path.join(dir,'.git'))) return dir;
    if (dir===path.dirname(dir)) return null;
  }
}
function executable() {
  if (process.platform!=='win32') return 'git';
  const desktop=path.join(process.env.LOCALAPPDATA || os.homedir(),'GitHubDesktop');
  const found = [process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA,'Programs')]
    .filter(Boolean).map(dir=>path.join(dir,'Git','cmd','git.exe'));
  try {
    for (const app of fs.readdirSync(desktop).filter(s=>/^app-[\d.]+$/.test(s)).sort().reverse())
      found.push(path.join(desktop,app,'resources','app','git','cmd','git.exe'));
  } catch {}
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (path.isAbsolute(dir)) found.push(path.join(dir,'git.exe'));
  }
  const binary=found.find(p=>fs.existsSync(p));
  if (!binary) throw Error('Git bulunamadı.');
  return binary;
}
async function git(cwd,...args) {
  const env={...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'};
  for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR']) delete env[k];
  const {stdout}=await exec(executable(),['-c','core.hooksPath='+path.join(os.tmpdir(),'charles-no-hooks-'+randomUUID()),'-c','core.fsmonitor=false',...args],
    {cwd,env,windowsHide:true,timeout:90000,maxBuffer:32*1024*1024,encoding:'utf8'});
  return stdout;
}
// Never traverse a reparse point in the source tree or in the agent's output.
function fileIn(root,relative) {
  const parts=relative.split(/[\\/]/);
  let full=root;
  for(const part of parts){
    if(!part || part==='.' || part==='..' || /^\.git$/i.test(part) || /[:\0]/.test(part)) throw Error('Geçersiz proje yolu.');
    full=path.join(full,part);
    const stat=fs.lstatSync(full,{throwIfNoEntry:false});
    if(stat?.isSymbolicLink()) throw Error('Bağlantılı yol işlenmedi: '+relative);
  }
  return full;
}
function hash(full) {
  const st=fs.lstatSync(full,{throwIfNoEntry:false});
  if (!st) return null;
  if (!st.isFile()) throw Error('Dosya bekleniyordu: '+full);
  const fd=fs.openSync(full,'r'), digest=createHash('sha256'), buf=Buffer.allocUnsafe(65536);
  try {
    for(let size;(size=fs.readSync(fd,buf,0,buf.length,null));) digest.update(buf.subarray(0,size));
    return digest.digest('hex');
  } finally { fs.closeSync(fd); }
}
// Yield while scanning large snapshots. Only the final comparison of edited files and their
// application must be synchronous, so two completing agents cannot interleave writes.
async function snapshotHash(file,signal) {
  const st = await fsp.lstat(file).catch(e=>{ if (e.code!=='ENOENT') throw e; });
  if (!st) return null;
  if (!st.isFile()) throw Error('Dosya bekleniyordu: '+file);
  const digest=createHash('sha256');
  if (st.size<1048576) digest.update(await fsp.readFile(file,{signal}));
  else for await (const chunk of fs.createReadStream(file,{signal})) digest.update(chunk);
  return digest.digest('hex');
}
async function files(dir,all=false) {
  const names=await git(dir,'ls-files','--cached','--others',...(all?[]:['--exclude-standard']),'-z','--','.');
  return new Set(names.split('\0').filter(Boolean));
}
// Each writer starts with a snapshot of current (including dirty) files. The real Git index is never touched.
async function isolate(project,signal) {
  const original=path.resolve(project), repo=repoRoot(original);
  if(!repo || !fs.existsSync(original)) return null;
  if(original!==repo) {
    try { await git(repo,'check-ignore','-q','--',path.relative(repo,original)); return null; }
    catch (e) { if(e.code!==1) throw e; }
  }
  const location=await fsp.mkdtemp(path.join(os.tmpdir(),'charles-agent-'));
  const tree=path.join(location,'tree'), cwd=path.join(tree,path.relative(repo,original));
  const base=new Map();
  let registered=false;
  async function dispose(){
    if(registered) await git(repo,'worktree','remove','--force',tree);
    await fsp.rmdir(location);
  }
  try {
    await git(repo,'worktree','add','--no-checkout','--detach',tree,'HEAD');
    registered=true;
    await git(tree,'read-tree','HEAD');
    await fsp.mkdir(cwd,{recursive:true});
    for(const relative of await files(original)){
      signal?.throwIfAborted();
      const source=fileIn(original,relative),dest=fileIn(cwd,relative);
      const st=await fsp.lstat(source).catch(e=>{if(e.code!=='ENOENT')throw e;});
      if(!st?.isFile()) continue;
      await fsp.mkdir(path.dirname(dest),{recursive:true});
      await fsp.copyFile(source,dest,fs.constants.COPYFILE_EXCL);
      base.set(relative,await snapshotHash(dest,signal));
    }
  }catch(e){
    await dispose().catch(()=>{});
    throw Error('Git worktree açılamadı. Git ve ilk commit gerekli. '+e.message);
  }
  async function integrate(){
    const names=new Set([...base.keys(),...await files(cwd,true)]);
    const changes=[];
    for(const relative of names){
      signal?.throwIfAborted();
      const src=fileIn(cwd,relative), before=base.get(relative) || null;
      const st=fs.lstatSync(src,{throwIfNoEntry:false});
      if(!before && st?.isDirectory()) continue;
      const after=await snapshotHash(src,signal);
      if(after!==before) changes.push({relative,src,before,after});
    }
    // Synchronous check + apply serializes competing jobs in this process. Check the entire set before changing anything.
    signal?.throwIfAborted();
    const pending=changes.filter(c=>{
      c.target=fileIn(original,c.relative);
      if(hash(c.src)!==c.after) throw Error('Worktree değişti: '+c.relative);
      const now=hash(c.target);
      if(now===c.after) return false;
      if(now!==c.before) throw Error('Çakışma: '+c.relative);
      return true;
    });
    for(const {src,target,before,after} of pending){
      if(!after){fs.unlinkSync(target);continue;}
      fs.mkdirSync(path.dirname(target),{recursive:true});
      if (!before) fs.copyFileSync(src,target,fs.constants.COPYFILE_EXCL);
      else {
        const temp=path.join(path.dirname(target),'.charles-'+randomUUID());
        fs.copyFileSync(src,temp,fs.constants.COPYFILE_EXCL);
        try { fs.renameSync(temp,target); } finally { fs.rmSync(temp,{force:true}); }
      }
    }
    return pending.length;
  }
  return {cwd,integrate,dispose};
}
module.exports={isolate,repoRoot};
