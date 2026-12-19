'use strict';
const $=id=>document.getElementById(id),field=$('expr'),memory=new Map([['ans',0]]);
const lang=new URLSearchParams(location.search).get('lang')||'tr';
const labels=({
 en:['Scientific Calculator','Main','Functions','DEG','Clear all','Invalid expression'],
 de:['Wissenschaftlicher Rechner','Basis','Funktionen','GRAD','Löschen','Ungültiger Ausdruck'],
 fr:['Calculatrice scientifique','Base','Fonctions','DEG','Effacer','Expression incorrecte'],
 es:['Calculadora científica','Inicio','Funciones','GRAD','Borrar','Expresión no válida'],
 zh:['科学计算器','基本','函数','角度','清空','无效表达式']
})[lang]||['Bilimsel Hesap Makinesi','Ana','Fonk','DERECE','Tümünü temizle','Geçersiz ifade'];
document.documentElement.lang=lang;
document.title=labels[0]+' · Charles';
field.setAttribute('aria-label',labels[0]);
let deg=true,mode=0,upper=false;
const states=[''];let step=0;
function key(text,fn){const b=document.createElement('button');b.textContent=text;b.onmousedown=e=>e.preventDefault();b.onclick=()=>{fn();field.focus();};return b;}
const format=v=>Number(v.toPrecision(13)).toString();
function update(remember=true){
  const text=field.value;
  if(remember && states[step]!==text){
    states.splice(++step,Infinity,text);
    if(step>120){states.shift();step--;}
  }
  $('undo').disabled=step===0;$('redo').disabled=step===states.length-1;
  $('pretty').replaceChildren();
  // MathML is native in Chromium. Only create text nodes for user-entered strings.
  const node=(tag,...children)=>{const n=document.createElementNS('http://www.w3.org/1998/Math/MathML',tag);n.append(...children);return n;};
  const math=node('math');
  for(const m of text.matchAll(/root\((\d+),([^()]+)\)|sqrt\(([^()]+)\)|([a-zA-Z0-9.]+)([\/^])([a-zA-Z0-9.]+)|./gu)){
    const val=s=>node('mtext',s);
    if(m[1])math.append(node('mroot',val(m[2]),val(m[1])));
    else if(m[3])math.append(node('msqrt',val(m[3])));
    else if(m[4])math.append(node(m[5]==='/'?'mfrac':'msup',val(m[4]),val(m[6])));
    else math.append(val(m[0]));
  }
  $('pretty').append(math);
  try{$('value').textContent='= '+format(calculate(text,memory,deg,true));}catch{$('value').textContent='';}
}
function commit(){
  if(!field.value.trim())return;
  const text=field.value;
  try{
    const answer=format(calculate(text,memory,deg));
    const line=key(answer,()=>{field.value=text;update();});
    const lbl=document.createElement('span');lbl.textContent=text;line.prepend(lbl);
    const h=$('history');h.append(line);if(h.children.length>180)h.firstChild.remove();h.scrollTop=h.scrollHeight;
    field.value='';update();
  }catch{$('value').textContent=labels[5];}
}
const functions='sin cos tan asin acos atan mean stdev stdevp nPr nCr ln log abs round sqrt root exp'.split(' ');
function press(k){
  let a=field.selectionStart,b=field.selectionEnd;
  if(k==='↵')return commit();
  if(k==='⇧'){upper=!upper;return layout();}
  if(k==='←'||k==='→'){const at=Math.max(0,a+(k==='←'?-1:1));field.setSelectionRange(at,at);return;}
  if(k==='⌫'){if(a===b)a=Math.max(0,a-1);k='';}
  const selection=field.value.slice(a,b);
  if(functions.includes(k)){
    k+='('+selection;
    if(selection){k+=')';}
  } else if(k==='a²')k=(selection?'('+selection+')':'')+'^2';
  else if(k==='aᵇ')k=(selection?'('+selection+')':'')+'^';
  else if(k==='a/b'){k=selection?'('+selection+')/':'/';}
  else if(mode===1&&upper)k=k.toUpperCase();
  field.setRangeText(k,a,b,'end');update();
}
const names={sqrt:'√',root:'ⁿ√',abs:'|a|',asin:'sin⁻¹',acos:'cos⁻¹',atan:'tan⁻¹',exp:'eˣ'};
function layout(){
  $('tabs').replaceChildren(...[labels[1],'abc',labels[2]].map((name,i)=>{const b=key(name,()=>{mode=i;layout();});b.classList.toggle('on',i===mode);return b;}));
  $('units').replaceChildren(...['RAD',labels[3]].map((name,i)=>{const b=key(name,()=>{deg=!!i;layout();update(false);});b.classList.toggle('on',!!i===deg);return b;}));
  const rows=[
    'a² aᵇ abs 7 8 9 ÷ % a/b sqrt root π 4 5 6 × ← → sin cos tan 1 2 3 − ⌫ ( ) , 0 . ans + ↵',
    "q w e r t y u i o p a s d f g h j k l = z x c v b n m , . ⌫ ⇧ ( ) [ ] ! ' ° ← ↵",
    'sin cos tan aᵇ sqrt root asin acos atan exp abs round mean stdev stdevp ln log ⌫ nPr nCr ! e π ↵'
  ];
  const keys=$('keys');keys.style.gridTemplateColumns='repeat('+[9,10,6][mode]+',minmax(0,1fr))';
  keys.replaceChildren(...rows[mode].split(' ').map(k=>{
    const b=key(mode===1&&upper?k.toUpperCase():mode===2&&k==='abs'?k:names[k]||k,()=>press(k));
    b.className=k==='↵'?'enter':/^\d$/.test(k)?'digit':'÷×−+%⌫'.includes(k)?'op':'';
    if(k==='root')b.title='root(n, x)';
    return b;
  }));
  if(mode===0)for(const i of [25,33]) keys.children[i].style.gridColumn='span 2';
}
field.oninput=()=>update();
field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();commit();}else if(e.key==='Escape'){field.value='';update();}};
$('clear').textContent=labels[4];$('clear').onclick=()=>{field.value='';memory.clear();memory.set('ans',0);$('history').replaceChildren();states.splice(1);step=0;update();field.focus();};
$('undo').onclick=()=>{if(step>0)field.value=states[--step];update(false);field.focus();};
$('redo').onclick=()=>{if(step<states.length-1)field.value=states[++step];update(false);field.focus();};
layout();update();
