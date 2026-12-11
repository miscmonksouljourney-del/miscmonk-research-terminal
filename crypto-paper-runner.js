(()=>{
"use strict";
const DAY=86400,activation=Date.parse("2026-12-11T10:30:00Z")/1000,origin=Math.floor(activation/DAY)*DAY;
const symbols=["BTCUSD","ETHUSD","SOLUSD"],books=["failed","vwap","reversal","trend"],out=new Map(),phase=new Map(),last=new Map(),working=new Map(),complete=new Map(),scored=new Map(),reqs=new Map();
const isReader=new URLSearchParams(location.search).get("paper")==="forward-reader";
const k=(sym,fam)=>sym+":"+fam;
function publish(){
 const el=document.getElementById("crypto-paper-snapshot");
 if(el&&isReader){el.hidden=false;el.textContent=JSON.stringify({version:1,activation,studies:Object.fromEntries([...out]),status:Object.fromEntries([...phase])});}
 document.dispatchEvent(new Event("miscmonk:crypto-forward"));
}
function valid(b,d,n){return Array.isArray(b)&&n>0&&n<=1440&&b.length===n&&b.every((x,i)=>x.t===d+60*i&&[x.o,x.h,x.l,x.c,x.volume].every(Number.isFinite)&&x.l>0&&x.l<=Math.min(x.o,x.c)&&x.h>=Math.max(x.o,x.c)&&x.volume>=0);}
const number=x=>x==null||x===""?NaN:Number(x);
async function candles(sym,d,end){
 const full=end===d+DAY,id=sym+":"+d,request=id+":"+end;
 if(full&&complete.has(id))return complete.get(id);
 if(reqs.has(request))return reqs.get(request);
 const p=(async()=>{
  const query=new URLSearchParams({symbol:sym,resolution:"1m",start:d,end:end-1});
  const res=await fetch("https://api.india.delta.exchange/v2/history/candles?"+query,{cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error("market data");const j=await res.json();if(!j.success||!Array.isArray(j.result))throw Error("market data");
  const b=j.result.map(x=>({t:number(x.time),o:number(x.open),h:number(x.high),l:number(x.low),c:number(x.close),volume:number(x.volume)})).filter(x=>x.t>=d&&x.t<end).sort((a,b)=>a.t-b.t);
  if(!valid(b,d,(end-d)/60))throw Error("candle gap");if(full)complete.set(id,b);return b;
 })();reqs.set(request,p);try{return await p;}finally{reqs.delete(request);}
}
async function day(sym,fam,d,end,engine){
 const full=end===d+DAY,id=k(sym,fam)+":"+d;
 if(full&&scored.has(id))return scored.get(id);
 const b=await candles(sym,d,end);
 let prev=null;
 if(fam!=="vwap"){
  const p=await candles(sym,d-DAY,d);
  prev={...engine[fam][0].calculateProfile(p.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d-DAY),previousClose:p.at(-1).c};
 }
 const rows=Object.assign({},...engine[fam].map(M=>fam==="vwap"?M.day(b,activation):M.day(b,prev,activation)));
 if(full)scored.set(id,rows);
 return rows;
}
async function refresh(sym,fam){
 if(!symbols.includes(sym)||!books.includes(fam))return;
 const cut=Math.floor((Date.now()/1000-6)/60)*60,id=k(sym,fam);
 if(cut<activation||last.get(id)===cut||working.has(id))return;
 const engine=window.miscMonkCryptoEngine?.[sym], fa=window.miscMonkCryptoFailedEngine?.[sym];
 if(fam==="failed"?!fa:!engine?.[fam])return;
 last.set(id,cut);working.set(id,true);
 try{
  if(fam==="failed"){
   const sessions=[];
   for(let d=origin-DAY;d<cut;d+=DAY){
    const end=Math.min(d+DAY,cut),b=await candles(sym,d,end);
    const p=end===d+DAY?fa.calculateProfile(b.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d):null;
    sessions.push({b,p});
   }
   const tapes=fa.replay(sessions,origin,cut,activation);
   if(Object.keys(tapes).length!==48)throw Error("Failed Auction coverage");
   out.set(id,{symbol:sym,playbook:fam,activation,verifiedThrough:cut,gaps:[],tapes});phase.set(id,"ready");return;
  }
  const blank=()=>({rows:[],skip:[],open:null,pending:null}),tapes=Object.fromEntries(engine[fam].flatMap(M=>M.specs.flatMap(spec=>M.frames.map(f=>[spec.id+":"+f,blank()]))));
  if(Object.keys(tapes).length!==({vwap:120,reversal:36,trend:24})[fam])throw Error("coverage");
  const gaps=[];let verifiedThrough=null;
  for(let d=origin;d<cut;d+=DAY){
   const end=Math.min(cut,d+DAY);
   try{const x=await day(sym,fam,d,end,engine);
    if(Object.keys(x).length!==Object.keys(tapes).length)throw Error("incomplete coverage");
    for(const [k,a] of Object.entries(x)){
     if(!tapes[k])throw Error("event identifier");
     tapes[k].rows.push(...a.rows);tapes[k].skip.push(...a.skip);
     tapes[k].open=a.open??null;tapes[k].pending=a.pending??null;
    }
    verifiedThrough=end;
   }catch(_){gaps.push(d);}
  }
  if(verifiedThrough!==cut)throw Error("current session unverified");
  out.set(id,{symbol:sym,playbook:fam,activation,verifiedThrough,gaps,tapes});phase.set(id,gaps.length?"partial":"ready");
 }catch(_){phase.set(id,"unverified");}
 finally{working.delete(id);publish();}
}
window.miscMonkCryptoForward={activation,refresh,get:(sym,fam)=>out.get(k(sym,fam)),status:(sym,fam)=>phase.get(k(sym,fam))??"unverified"};
function start(){
 if(isReader){for(const s of symbols)for(const f of books)refresh(s,f);return;}
 const sym=document.getElementById("asset")?.value;
 if(!symbols.includes(sym)||document.getElementById("panel-overview")?.hidden)return;
 for(const f of books)refresh(sym,f);
}
start();setInterval(start,20000);
})();