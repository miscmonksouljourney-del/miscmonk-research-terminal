(()=>{
"use strict";
const $=id=>document.getElementById(id), M=MMReversal, DAY=86400,
 START=Date.parse("2026-12-11T10:00:00Z")/1000,
 origin=Math.floor(START/DAY)*DAY, snap=$("reversal-paper-snapshot"),
 params=new URLSearchParams(location.search), reader=params.get("paper")==="forward-reader";
const fmt=t=>new Date(t*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false});
const utc=t=>new Date(t*1000).toISOString().slice(0,10), money=x=>"$"+x.toFixed(2),
 r=x=>Number.isFinite(x)?(x>=0?"+":"")+x.toFixed(2)+"R":"—";
const active=()=>$("asset").value==="XAUTUSD"&&$("performance-playbook").value==="Order Flow Reversal";
const keys=M.specs.flatMap(s=>M.frames.map(f=>s.id+":"+f));
let data=null,busy=false,attempted=0,error="",limit=25;
const profileCache=new Map(), dayCache=new Map(), rawCache=new Map();
const asNumber=x=>x==null||x===""?NaN:Number(x);
async function fetchDay(d,end){
 if(end===d+DAY&&rawCache.has(d))return rawCache.get(d);
 const query=new URLSearchParams({symbol:"XAUTUSD",resolution:"1m",start:d,end:end-1});
 const res=await fetch("https://api.india.delta.exchange/v2/history/candles?"+query,{cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error("Missing minute tape");
 const raw=await res.json();if(!raw.success||!Array.isArray(raw.result))throw Error("Missing minute tape");
 const b=raw.result.map(x=>({t:asNumber(x.time),o:asNumber(x.open),h:asNumber(x.high),l:asNumber(x.low),c:asNumber(x.close),volume:asNumber(x.volume)})).
  filter(x=>x.t>=d&&x.t<end).sort((a,b)=>a.t-b.t);
 if(!M.verify(b,d,(end-d)/60))throw Error("Incomplete minute tape");
 if(end===d+DAY)rawCache.set(d,b);
 return b;
}
async function profile(d){
 if(profileCache.has(d))return profileCache.get(d);
 const b=await fetchDay(d,d+DAY),p=M.calculateProfile(b.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d);
 profileCache.set(d,p);return p;
}
async function compute(d,end){
 if(end===d+DAY&&dayCache.has(d))return dayCache.get(d);
 const [b,p]=await Promise.all([fetchDay(d,end),profile(d-DAY)]);
 const out=M.day(b,p,START);
 if(end===d+DAY)dayCache.set(d,out);
 return out;
}
function row(tb,values){
 const tr=document.createElement("tr");
 for(const v of values){const td=document.createElement("td");td.textContent=v;tr.append(td);}
 tb.append(tr);
}
function render(){
 if(!active()||$("fa-forward-journal").hidden)return;
 const {key,frame}=window.miscMonkReversalSelection();
 const status=$("reversal-forward-status"),body=$("reversal-forward-rows"),more=$("reversal-forward-more");
 if(!frame){status.textContent="The 1H candle-close baseline is historical only. Choose 1m–15m for active Reversal forward tracks.";body.replaceChildren();more.hidden=true;return;}
 const book=data?.tracks[key+":"+frame]??{rows:[],skip:[],open:null};
 const stats=M.stats(book.rows),state=book.open?"Paper position open":book.pending?"Waiting for "+book.pending:"Flat";
 status.textContent=data?(error?"Feed unverified · last verified ":"Verified through ")+fmt(data.verifiedThrough)+" IST · "+state+
  " · "+stats.n+" closed · "+stats.wins+" net-positive · "+money(stats.equity)+" paper equity"+
  (data.gaps.length?" · Unusable UTC sessions: "+data.gaps.map(utc).join(", "):""):
  (error||"Waiting for verified candles")+" · starts "+fmt(START)+" IST.";
 const entries=[...book.rows.map(r=>[r.signal,r]),...book.skip.map(r=>[r[0],r])];
 if(book.open)entries.push([book.open.signal,{...book.open,outcome:"Paper open"}]);entries.sort((a,b)=>b[0]-a[0]);body.replaceChildren();
 const tags={target:"Target first",stop:"Stop first","session cutoff":"Session cutoff"};
 for(const [t,e] of entries.slice(0,limit)){
  if(Array.isArray(e))row(body,[fmt(t),"—","—",fmt(e[1]),"Skip · "+e[2],"—"]);
  else row(body,[fmt(t),e.trigger+" · "+fmt(e.entryAt),[e.entry,e.stop,e.target].map(v=>v.toFixed(2)).join(" / "),e.exitAt?fmt(e.exitAt):"—",(tags[e.outcome]??e.outcome)+(e.amb?" · both touched":""),r(e.netR)]);
 }
 if(!entries.length)row(body,["—","—","—","—","No forward decisions for this selection","—"]);
 more.hidden=entries.length<=limit;
}
async function refresh(){
 const cut=Math.floor((Date.now()/1000-6)/60)*60;
 if(cut<START||busy||attempted===cut)return;
 attempted=cut;busy=true;
 try{
  const tracks=Object.fromEntries(keys.map(k=>[k,{rows:[],skip:[],open:null,pending:null}])),gaps=[],days=[];
  for(let d=origin;d<cut;d+=DAY)days.push(d);
  let verifiedThrough=cut;
  for(let i=0;i<days.length;i+=3){
   const page=days.slice(i,i+3),batch=await Promise.allSettled(page.map(d=>compute(d,Math.min(d+DAY,cut))));
   for(let j=0;j<batch.length;j++){
    const r=batch[j],d=page[j];
    if(r.status==="rejected"){gaps.push(d);if(d+DAY>=cut)verifiedThrough=null;continue;}
    for(const [k,x] of Object.entries(r.value)){
     tracks[k].rows.push(...x.rows);tracks[k].skip.push(...x.skip);
     tracks[k].open=x.open;tracks[k].pending=x.pending;
    }
   }
  }
  if(!verifiedThrough)throw Error("Current session or its prior-day profile is incomplete");
  error="";data={version:1,symbol:"XAUTUSD",activation:START,verifiedThrough,gaps,tracks};
  snap.dataset.status=gaps.length?"partial":"ready";snap.textContent=JSON.stringify(data);
 }catch(_){error="Forward data unverified";snap.dataset.status="unverified";}
 finally{busy=false;render();}
}
window.miscMonkGoldReversalRefresh=refresh;
function sync(){if(active()){limit=25;refresh();render();}}
document.addEventListener("miscmonk:reversal-selection",sync);
$("fa-forward-toggle").addEventListener("click",sync);
$("reversal-forward-more").addEventListener("click",()=>{limit+=25;render();});
if(reader){snap.hidden=false;refresh();}
if(params.get("study")==="reversal-forward"){
 $("tab-performance").click();
 const picker=$("performance-playbook");picker.value="Order Flow Reversal";picker.dispatchEvent(new Event("change",{bubbles:true}));
 requestAnimationFrame(()=>{if(active()&&$("fa-forward-journal").hidden)$("fa-forward-toggle").click();});
}
setInterval(()=>{if(reader||active()||($("asset").value==="XAUTUSD"&&!$("panel-overview").hidden))refresh();},20000);sync();
})();