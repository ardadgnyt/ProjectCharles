'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {execFile}=require('node:child_process');
function request(argv){
  const pos=argv.findIndex(a=>/^--charles-files=(ask|convert|share|rack)$/.test(a));
  if(pos<0)return null;
  const paths=argv.slice(pos+1);
  if(!paths.length||paths.length>256||paths.some(p=>!path.isAbsolute(p)||path.parse(p).root===p||p.includes('\0')))return null;
  return {action:argv[pos].split('=')[1],paths};
}
// Register once per installation, including upgrades from the original opt-in build.
function needsRegistration(root,data) {
  if(data.explorerMenu==='removed'||data.explorerMenu===false)return false;
  if(!fs.existsSync(path.join(root,'charles-install.json'))&&!fs.existsSync(path.join(root,'Uninstall Charles.exe')))return false;
  return data.explorerRegistration!==path.resolve(root,'setup','menu-v2') ||
    !['modern','classic'].includes(data.explorerMenu);
}
function register(root,enabled){
  const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
  return new Promise((resolve,reject)=>execFile(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',path.join(root,'setup/register-explorer.ps1'),enabled?'install':'remove'],
    {windowsHide:true,timeout:60000},(e,out,err)=>e?reject(Error(err||e.message)):resolve(out.trim().split(/\s+/).pop())));
}
async function prepare({action,paths},temp){
  const files=[],dirs=[];
  for(const p of paths){
    const stat=await fs.promises.stat(p);
    if(stat.isFile())files.push(p);
    else if(stat.isDirectory())dirs.push(await fs.promises.realpath(p));
  }
  if(action==='ask'){
    if(dirs.length>1)throw Error('Bir proje klasörü seçin.');
    return {action,files,folder:dirs[0]};
  }
  for(const dir of dirs){
    const relative=path.relative(dir,temp);
    if(!relative||(!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)))throw Error('Bu klasör arşivlenemiyor.');
    const area=await fs.promises.mkdtemp(path.join(temp,'charles-shelf-'));
    const target=path.join(area,path.basename(dir)+'.zip');
    await require('../files/archive.cjs').create([dir],target,'zip');
    files.push(target);
  }
  return {action,files};
}
module.exports={request,prepare,register,needsRegistration};
