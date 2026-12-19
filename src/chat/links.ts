import { t } from '../settings/i18n';
import { el, icon } from '../workspace/icons';

export function chatLinks(api:any,notice:(s:string)=>void){
  let id='',refs:any[]=[],epoch=0;
  const trigger=el('button','link-trigger',icon('mention'));
  trigger.type='button';
  trigger.setAttribute('aria-label',t('Sohbet bağla'));
  const chips=el('div','link-chips');
  document.getElementById('composer-plus')!.after(trigger);
  document.querySelector('.model-picker')!.after(chips);
  chips.addEventListener('wheel',e=>{
    if(chips.scrollWidth<=chips.clientWidth || !e.deltaY)return;
    chips.scrollLeft+=e.deltaY;e.preventDefault();
  },{passive:false});
  const menu=el('div','link-menu');
  menu.hidden=true;
  document.getElementById('workspace')?.append(menu);
  const close=()=>{epoch++;menu.hidden=true;menu.replaceChildren();};
  document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target as Node)&&!trigger.contains(e.target as Node))close();},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){e.stopPropagation();close();trigger.focus();}},true);
  async function toggle(key:string){
    const owner=id;
    try{
      const next=await api.linkChat({id,key,remove:refs.some(x=>x.key===key)});
      if(owner!==id)return;
      refs=next;paint();close();
    } catch(e){notice((e as Error).message);}
  }
  function paint(){
    chips.replaceChildren(...refs.map(x=>{
      const b=el('button','link-chip',el('span','','@'+x.name),icon('x'));
      b.type='button';b.translate=false;b.setAttribute('aria-label',x.name);b.onclick=()=>void toggle(x.key);
      return b;
    }));
    chips.hidden=!refs.length;
  }
  trigger.onclick=async()=>{
    if(!menu.hidden)return close();
    const seq=++epoch;
    try{
      const state=await api.foldersRead({references:true});
      if(seq!==epoch)return;
      id=state.activeId;
      const input=el('input');input.type='search';input.placeholder=t('Sohbetlerde ara');
      const list=el('div','link-results');
      const button=(key:string,name:string)=>{
        const b=el('button','',el('span','',name),icon(refs.some(x=>x.key===key)?'check':'plus'));
        b.translate=false;b.type='button';b.onclick=()=>void toggle(key);return b;
      };
      function render(){
        const fold=(s:string)=>s.toLocaleLowerCase('tr-TR').replaceAll('ı','i');
        const q=fold(input.value.trim());
        list.replaceChildren();
        const rooms=state.rooms.filter((r:any)=>r.id!==id&&!r.temporary);
        const match=(r:any)=>fold(r.name).includes(q);
        const room=(r:any)=>{
          const b=button('r:'+r.id,r.name);b.prepend(icon('chat'));return b;
        };
        for(const [title,groups,prop] of [['Projeler',state.projects,'projectId'],['Klasörler',state.folders,'folderId']] as const){
          list.append(el('small','',t(title)));
          const seen=new Set<string>();
          const group=(g:any):HTMLDetailsElement|null=>{
            if(seen.has(g.id))return null;
            seen.add(g.id);
            const children=rooms.filter((r:any)=>r[prop]===g.id && (match(g)||match(r)));
            const nested=prop==='folderId'?groups.filter((f:any)=>f.parentId===g.id).map(group).filter(Boolean):[];
            if(!children.length&&!nested.length&&!match(g))return null;
            const name=el('span','link-name',g.name);name.translate=false;
            const d=el('details'),summary=el('summary','',icon(prop==='projectId'?'project':'folder'),name);
            if(prop==='projectId'){
              const link=button('p:'+g.id,t('Projeyi bağla'));
              link.onclick=e=>{e.preventDefault();void toggle('p:'+g.id);};
              summary.append(link);
            }
            summary.append(icon('chevronDown','link-chevron'));
            d.open=!!q;
            d.append(summary,...nested,...children.map(room));
            return d;
          };
          for(const g of groups){
            if(prop==='folderId'&&g.parentId)continue;
            const d=group(g);if(d)list.append(d);
          }
        }
        list.append(el('small','',t('Sohbetler')),...rooms.filter((r:any)=>!r.projectId&&!r.folderId&&match(r)).map(room));
      }
      menu.replaceChildren(input,list);menu.hidden=false;
      input.oninput=render;render();
      const pos=trigger.getBoundingClientRect();
      menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-10,pos.left))+'px';
      menu.style.bottom=innerHeight-pos.top+6+'px';
      input.focus();
    }catch(e){notice((e as Error).message);}
  };
  api.onFoldersChanged?.(async()=>{
    const owner=id;
    if(!refs.length&&!document.body.classList.contains('temporary-chat'))return;
    const data=await api.foldersRead({references:true}).catch(()=>null);
    if(!data||owner!==id)return;
    const r=data.rooms.find((r:any)=>r.id===id);
    if(r)document.body.classList.toggle('temporary-chat',!!r.temporary);
    refs=refs.flatMap(x=>{
      const item=(x.key.startsWith('p:')?data.projects:data.rooms).find((r:any)=>r.id===x.key.slice(2));
      return item?[{key:x.key,name:item.name}]:[];
    });paint();
  });
  return {switchTo(r:any){
    id=r.id;refs=r.refs||[];close();paint();
    document.body.classList.toggle('temporary-chat',!!r.temporary);
  }};
}

export function sideThread(api:any,target:any){
  const token=crypto.randomUUID();
  const box=el('div','side-ask');
  const log=el('div','side-log',el('small','',t('Panel kapatıldığında bu konuşma silinir.')));
  const input=el('textarea');input.placeholder=t('Yan soru');input.maxLength=12000;
  const send=el('button','','↑');send.type='button';send.setAttribute('aria-label',t('Gönder'));
  let closed=false;
  send.onclick=async()=>{
    const question=input.value.trim();
    if(!question||send.disabled)return;
    input.value='';send.disabled=true;
    const user=el('div','side-user',question),reply=el('div','side-reply','…');
    user.translate=reply.translate=false;log.append(user,reply);log.scrollTop=log.scrollHeight;
    try{
      const value=await api.sideQuestion({...target,token,question});
      if(!closed)reply.textContent=value;
    }catch(e){if(!closed)reply.textContent=(e as Error).message;}
    finally{send.disabled=false;log.scrollTop=log.scrollHeight;}
  };
  input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send.click();}};
  box.append(log,el('div','side-input',input,send));
  return {box,dispose(){closed=true;box.replaceChildren();void api.sideQuestion({token,close:true}).catch(()=>{});},focus(){input.focus();}};
}
