'use strict';
// Recursive descent. The input is never compiled as JavaScript.
function calculate(source,variables=new Map(),degrees=true,preview=false){
  const check=ok=>{if(!ok)throw Error('Invalid expression');};
  const tokens=source.replaceAll('π','pi').replaceAll('×','*').replaceAll('÷','/').replaceAll('−','-')
    .replaceAll('[','(').replaceAll(']',')').replaceAll('√','sqrt')
    .match(/(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?|[a-zA-Z]+|[^\s]/g)||[];
  check(tokens.length>0 && tokens.length<450 && source.length<=2000);
  let i=0;
  const peek=()=>tokens[i],take=()=>tokens[i++];
  const clean=x=>{check(Number.isFinite(x));return x;};
  const integer=x=>Number.isSafeInteger(x)&&x>=0;
  function perm(n,k,choose=false){
    check(integer(n)&&integer(k)&&k<=n);
    if(choose)k=Math.min(k,n-k);
    check(k<=1024);
    let v=1;for(let j=1;j<=k;j++)v=clean(v*((n-j+1)/(choose?j:1)));
    return Math.round(v);
  }
  function fn(name,args){
    const [x,y]=args;
    if(['mean','stdev','stdevp'].includes(name)){
      const avg=args.reduce((a,b)=>a+b,0)/args.length;
      return name==='mean'?avg:Math.sqrt(args.reduce((a,b)=>a+(b-avg)**2,0)/(args.length-(name==='stdev'?1:0)));
    }
    if(name==='root'){check(args.length===2 && x!==0);return y<0 && Math.abs(x%2)===1?-((-y)**(1/x)):y**(1/x);}
    if(name==='nPr'||name==='nCr'){check(args.length===2);return perm(x,y,name==='nCr');}
    if(name==='log'&&args.length===2){check(y>0&&y!==1);return Math.log(x)/Math.log(y);}
    if(name==='round'&&args.length===2){check(Number.isInteger(y)&&Math.abs(y)<=15);return Math.round(x*10**y)/10**y;}
    check(args.length===1);
    // Reduce degrees first. Only exact quarter turns are special; nearby values are meaningful.
    const unit=degrees?180/Math.PI:1;
    const turn=degrees?x%360:x;
    const quadrant=Math.round(turn/(degrees?90:Math.PI/2));
    const cardinal=degrees?turn===quadrant*90:
      Math.abs(quadrant)<=1000000 && x===quadrant*(Math.PI/2);
    const odd=Math.abs(quadrant%2)===1;
    const angle=degrees?turn/unit:x;
    switch(name){
      case 'sin':return cardinal&&!odd?0:Math.sin(angle);
      case 'cos':return cardinal&&odd?0:Math.cos(angle);
      case 'tan':check(!cardinal||!odd);return cardinal?0:Math.tan(angle);
      case 'asin':return Math.asin(x)*unit;
      case 'acos':return Math.acos(x)*unit;
      case 'atan':return Math.atan(x)*unit;
      case 'sqrt':return Math.sqrt(x);
      case 'abs':return Math.abs(x);
      case 'round':return Math.round(x);
      case 'ln':return Math.log(x);
      case 'log':return Math.log10(x);
      case 'exp':return Math.exp(x);
      default:throw Error('Unknown function');
    }
  }
  function atom(){
    const t=take();
    let v;
    if(t==='('){v=expr();check(take()===')');}
    else if(t==='pi')v=Math.PI;
    else if(t==='e')v=Math.E;
    else if(variables.has(t))v=variables.get(t);
    else if(peek()==='(' && /^[a-zA-Z]+$/.test(t)){
      take();const a=[expr()];
      while(peek()===','||peek()===';'){take();a.push(expr());}
      check(take()===')');v=fn(t,a);
    }else{check(/^[\d.]/.test(t));v=Number(t);}
    while(['!','%','°',"'"].includes(peek())){
      const op=take();
      if(op==='!') v=perm(v,v);
      if(op==='%')v/=100;
      if(op==='°'||op==="'")v*=(degrees?1:Math.PI/180)/(op==="'"?60:1);
    }
    return clean(v);
  }
  function unary(){
    if(peek()==='-'){take();return -unary();}
    if(peek()==='+'){take();return unary();}
    const v=atom();
    if(peek()==='^'){take();return clean(v**unary());}
    return v;
  }
  function product(){
    let v=unary();
    while(peek()==='*'||peek()==='/'||/^[a-zA-Z(]/.test(peek()||'')){
      const op=peek();if(op==='*'||op==='/')take();
      const x=unary();v=clean(op==='/'?v/x:v*x);
    }
    return v;
  }
  function expr(){
    let v=product();
    while(peek()==='+'||peek()==='-'){const op=take();v=clean(v+(op==='+'?1:-1)*product());}
    return v;
  }
  let key='';
  if(tokens[1]==='='){key=take();take();check(/^[a-zA-Z]$/.test(key)&&key!=='e');}
  const value=expr();check(i===tokens.length);
  if(!preview){variables.set('ans',value);if(key)variables.set(key,value);}
  return value;
}
if(typeof module!=='undefined')module.exports={calculate};
