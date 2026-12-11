(()=>{
"use strict";
const $=id=>document.getElementById(id),selector=$("performance-playbook"),asset=$("asset");
const M=MMVwap,DAY=86400,ACTIVATION=Date.parse("2026-12-11T09:00:00Z")/1000;
const fresh=$("vwap-fresh"),journal=$("vwap-journal"),snap=$("vwap-paper-snapshot");
const date=t=>new Date(t*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
const utc=t=>new Date(t*1000).toISOString().slice(0,10);
const signed=(v,n=2)=>(v>=0?"+":"")+v.toFixed(n);
const status={target:"Target first",stop:"Stop first","session cutoff":"Session cutoff"};
let historical=null,inFlight=false,backFailed=false,limit=25,lastAttempt=0;
let forward=null,fetching=false,failure="";
const dayCache=new Map();
window.miscMonkVwapHistory={
 read(id,frame,start,end){
  const tape=historical?.tapes[id+":"+frame];
  if(!tape)return null;
  const inRange=row=>row[0]>=start&&row[0]<end;
  return {rows:tape.rows.filter(inRange).map(row=>Object.fromEntries(historical.fields.map((key,i)=>[key,row[i]]))),skip:tape.skip.filter(inRange)};
 },
 coverage(start,end){return historical?.usable.filter(t=>t>=start&&t<end).length;},
 failed(){return backFailed;}
};
async function history(){
 if(historical||inFlight)return;
 inFlight=true;backFailed=false;
 try{
  const res=await fetch(new URL("vwap-archive.txt",document.baseURI));if(!res.ok)throw Error("archive");
  const zipped=Uint8Array.from(atob((await res.text()).trim()),x=>x.charCodeAt(0));
  const data=await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if(data.version!==1||M.keys().some(k=>!data.tapes[k]))throw Error("archive schema");
  historical=data;
 }catch(_){backFailed=true;}finally{inFlight=false;document.dispatchEvent(new Event("miscmonk:vwap-history"));}
}

function row(tb,cells){
 const tr=document.createElement("tr");
 for(const value of cells){const td=document.createElement("td");td.textContent=value;tr.append(td);}
 tb.append(tr);
}
function active(){return selector.value==="VWAP"&&asset.value==="XAUTUSD";}
function render(){
 if(!active()||$("fa-forward-journal").hidden)return;
 const {key,frame}=window.miscMonkVwapSelection();
 if(!frame){
  fresh.textContent="The 1H candle-close baseline is historical only. Choose 1m–15m for active VWAP forward tracks.";
  journal.replaceChildren();
  $("vwap-more").hidden=true;
  return;
 }
 const ar=forward?.tapes[key+":"+frame]??{rows:[],skip:[],open:null};
 fresh.textContent=forward?(failure?failure+" · Last verified ":"Verified through ")+date(forward.cut)+" IST"+
  (forward.gaps.length?" · Missing sessions: "+forward.gaps.map(utc).join(", "):"")+" · "+(ar.open?"Paper position open":ar.pending?"Waiting for "+ar.pending:"Flat"):
  (failure||"Waiting for verified forward candles")+" · starts "+date(ACTIVATION)+" IST.";
 const decorated=[...ar.rows.map(q=>[q.signal,q]),...ar.skip.map(q=>[q[0],q])];if(ar.open)decorated.push([ar.open.signal,{...ar.open,outcome:"Paper open",trigger:ar.open.kind}]);
 decorated.sort((a,b)=>b[0]-a[0]);journal.replaceChildren();
 for(const [t,q] of decorated.slice(0,limit)){
  if(Array.isArray(q))row(journal,[date(t),"—","—",date(q[1]),"Skip · "+q[2],"—"]);
  else row(journal,[date(t),q.trigger+" · "+date(q.entryAt),[q.entry,q.stop,q.target].map(v=>v.toFixed(2)).join(" / "),q.exitAt?date(q.exitAt):"—",(status[q.outcome]||q.outcome)+(q.amb?" · both touched":""),Number.isFinite(q.netR)?signed(q.netR,3):"—"]);
 }
 if(!decorated.length)row(journal,["—","—","—","—","No forward decisions for this selection","—"]);
 $("vwap-more").hidden=decorated.length<=limit;
}
async function fetchDay(d,end){
 if(end===d+DAY&&dayCache.has(d))return dayCache.get(d);
 const q=new URLSearchParams({resolution:"1m",symbol:"XAUTUSD",start:d,end:end-1});
 const res=await fetch("https://api.india.delta.exchange/v2/history/candles?"+q,{cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error("feed");
 const raw=await res.json();if(!raw.success||!Array.isArray(raw.result))throw Error("feed");
 const val=v=>v==null||v===""?NaN:Number(v);
 const bars=raw.result.map(r=>({t:val(r.time),o:val(r.open),h:val(r.high),l:val(r.low),c:val(r.close),volume:val(r.volume)})).sort((a,b)=>a.t-b.t);
 if(!M.verify(bars,d,(end-d)/60))throw Error("gap");
 const out=M.day(bars,ACTIVATION);if(end===d+DAY)dayCache.set(d,out);
 return out;
}
async function refresh(){
 const cut=Math.floor((Date.now()/1000-6)/60)*60;
 if(fetching||cut<ACTIVATION||cut===lastAttempt)return;lastAttempt=cut;fetching=true;
 try{
  const origin=Math.floor(ACTIVATION/DAY)*DAY, gaps=[], tapes=Object.fromEntries(M.keys().map(k=>[k,{rows:[],skip:[],open:null,pending:null}]));
  const dates=[];for(let d=origin;d<cut;d+=DAY)dates.push(d);
  let verified=cut;
  for(let i=0;i<dates.length;i+=3){
   const results=await Promise.allSettled(dates.slice(i,i+3).map(d=>fetchDay(d,Math.min(d+DAY,cut))));
   for(let j=0;j<results.length;j++){
    const r=results[j],d=dates[i+j];
    if(r.status==="rejected"){gaps.push(d);if(d+DAY>=cut)verified=null;continue;}
    for(const [k,x] of Object.entries(r.value)){
      tapes[k].rows.push(...x.rows);tapes[k].skip.push(...x.skip);
      tapes[k].open=x.open;tapes[k].pending=x.pending;
    }
   }
  }
  if(verified===null||!dates.length)throw Error("current session incomplete");
  failure="";forward={cut:verified,gaps,tapes};
  snap.dataset.status=gaps.length?"partial":"ready";
  snap.textContent=JSON.stringify({version:1,activation:ACTIVATION,symbol:"XAUTUSD",verifiedThrough:verified,gaps,tapes});
 }catch(_){failure="Forward feed unverified";snap.dataset.status="unverified";}
 finally{fetching=false;render();}
}

window.miscMonkGoldVwapRefresh=refresh;
function sync(){
 if(active()){history();refresh();render();}
}
document.addEventListener("miscmonk:vwap-selection",()=>{limit=25;render();});
$("fa-forward-toggle").addEventListener("click",()=>{limit=25;render();});
$("vwap-more").addEventListener("click",()=>{limit+=25;render();});
selector.addEventListener("change",sync);asset.addEventListener("change",sync);
const params=new URLSearchParams(location.search),study=params.get("study"),reader=params.get("paper")==="forward-reader";
if(reader){snap.hidden=false;refresh();}
setInterval(()=>{if(reader||active()||($("asset").value==="XAUTUSD"&&!$("panel-overview").hidden))refresh();},20000);
if(study==="vwap"||study==="vwap-forward"){
 $("tab-performance")?.click();selector.value="VWAP";selector.dispatchEvent(new Event("change",{bubbles:true}));
 if(study==="vwap-forward"&&active()&&$("fa-forward-journal").hidden)$("fa-forward-toggle").click();
}
sync();
})();