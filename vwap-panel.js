(()=>{
"use strict";
const $=id=>document.getElementById(id), root=$("vwap-study-panel"), selector=$("performance-playbook"),asset=$("asset");
if(!root||!selector||!asset)return;
const event=$("vwap-event"),frame=$("vwap-frame"),windowSelect=$("vwap-window"),from=$("vwap-from"),to=$("vwap-to");
const M=MMVwap,DAY=86400,ACTIVATION=Date.parse("2026-12-11T09:00:00Z")/1000;
const fresh=$("vwap-fresh"), journal=$("vwap-journal"),snap=$("vwap-paper-snapshot");
const date=t=>new Date(t*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
const utc=t=>new Date(t*1000).toISOString().slice(0,10), usd=v=>"$"+v.toFixed(2);
const signed=(v,n=2)=>(v>=0?"+":"")+v.toFixed(n);
const status={target:"Target first",stop:"Stop first","session cutoff":"Session cutoff"};
const groups=[
 ["VWAP hold / cross / failure",["hold","cross","fail"]],
 ["Full band → VWAP rotations",["rotate1","rotate2","rotate3"]],
 ["Next-inner-band exits",["inner2","inner3"]],
 ["Band continuation",["extend1","extend2"]]
];
for(const [title,prefix] of groups){
 const g=document.createElement("optgroup");g.label=title;
 for(const name of prefix)for(const spec of M.specs.filter(s=>s.id.startsWith(name+"-")))g.append(new Option(spec.label,spec.id));
 event.append(g);
}
for(const f of M.frames)frame.add(new Option(f+"m",f));
frame.value="2";
let historical=null,inFlight=false,backFailed=false,view=null,limit=25,lastAttempt=0;
const viewButtons={stats:$("vwap-stats-btn"),backtest:$("vwap-historical"),forward:$("vwap-forward-btn")};
const statsPanel=$("vwap-stats-panel"),logPanel=$("vwap-log-panel");
let forward=null,fetching=false,failure="";
const dayCache=new Map();
async function history(){
 if(historical||inFlight)return;
 inFlight=true;backFailed=false;
 try{
  const res=await fetch(new URL("vwap-archive.txt",document.baseURI));if(!res.ok)throw Error("archive");
  const zipped=Uint8Array.from(atob((await res.text()).trim()),x=>x.charCodeAt(0));
  const data=await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if(data.version!==1||M.keys().some(k=>!data.tapes[k]))throw Error("archive schema");
  historical=data;from.min=to.min=utc(data.start);from.max=to.max=utc(data.end-DAY);from.value=utc(data.end-22*DAY);to.value=utc(data.end-DAY);
 }catch(_){backFailed=true;}finally{inFlight=false;render();}
}
function unpack(rows){return rows.map(r=>Object.fromEntries(historical.fields.map((k,j)=>[k,r[j]])));}
function range(){
 if(!historical)return [0,0];
 if(windowSelect.value==="Dates")return [Math.max(historical.start,Date.parse(from.value+"T00:00:00Z")/1000),Math.min(historical.end,Date.parse(to.value+"T00:00:00Z")/1000+DAY)];
 return [historical.end-parseInt(windowSelect.value,10)*DAY,historical.end];
}
function selected(k,isForward=false){
 if(isForward)return forward?.tapes[k]??{rows:[],skip:[],open:null};
 const t=historical?.tapes[k];
 const [start,end]=range(),inRange=t=>t>=start&&t<end;
 return !t?{rows:[],skip:[],open:null}:{rows:unpack(t.rows.filter(r=>inRange(r[0]))),skip:t.skip.filter(x=>inRange(x[0])),open:null};
}
function row(tb,cells){
 const tr=document.createElement("tr");cells.forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td);});tb.append(tr);
}
function metrics(a){const s=M.stats(a.rows);return [s.n,s.targets+"/"+s.n,s.wins+"/"+s.n,s.n?signed(s.net/s.n,3):"—",usd(s.equity)];}
function renderMetrics(id,s,ready){
 const cards=$(id);cards.replaceChildren();
 for(const [label,value] of [["Closed",s.n],["Target first",s.targets+"/"+s.n],["Net positive",s.wins+"/"+s.n],["Net R / trade",s.n?signed(s.net/s.n,3):"—"],["Paper equity",usd(s.equity)],["Max drawdown",(100*s.dd).toFixed(1)+"%"]]){
  const card=document.createElement("div");card.className="fa-kpi";
  const title=document.createElement("dt"),number=document.createElement("dd");
  title.textContent=label;number.textContent=ready?value:"—";card.append(title,number);cards.append(card);
 }
}
function renderOverview(trades,start,end,ready){
 const s=M.stats(trades), loss=trades.filter(r=>r.netR<0).length, even=s.n-s.wins-loss;
 renderMetrics("vwap-summary",s,ready);
 $("vwap-donut-count").textContent=ready?s.n:"—";
 const pct=n=>s.n?100*n/s.n:0;
 const winEnd=pct(s.wins)+"%",lossEnd=pct(s.wins+loss)+"%";
 const colors=["var(--fa-good)","var(--fa-bad)","var(--fa-even)"];
 $("vwap-donut").style.background=s.n?"conic-gradient("+colors[0]+" 0 "+winEnd+", "+colors[1]+" "+winEnd+" "+lossEnd+", "+colors[2]+" "+lossEnd+" 100%)":"";
 const legend=$("vwap-distribution");legend.replaceChildren();
 [["Winners",s.wins],["Losers",loss],["Breakevens",even]].forEach(([label,n],i)=>{
  const line=document.createElement("div"),title=document.createElement("dt"),count=document.createElement("dd"),share=document.createElement("dd");
  line.style.setProperty("--dot",colors[i]);title.textContent=label;count.textContent=ready?n:"—";share.textContent=s.n?pct(n).toFixed(1)+"%":"—";
  line.append(title,count,share);legend.append(line);
 });
 const chart=$("vwap-equity-svg"),total=$("vwap-equity-end"),empty=$("vwap-equity-empty");
 chart.hidden=!s.n;
 empty.hidden=!!s.n;
 empty.textContent=ready?"No closed trades for this selection.":backFailed?"VWAP historical archive unavailable.":historical?"Choose a valid UTC date range.":"Loading VWAP history…";
 total.textContent=s.n?signed(s.net)+"R":"—";total.toggleAttribute("data-negative",s.net<0);
 if(!s.n)return;
 const ordered=[...trades].sort((a,b)=>a.exitAt-b.exitAt);
 let cumulative=0;
 const points=[[start,0],...ordered.map(r=>[r.exitAt,cumulative+=r.netR])];
 end=Math.max(end,ordered.at(-1).exitAt);
 points.push([end,cumulative]);
 const values=points.map(([,v])=>v),lo=Math.min(...values),hi=Math.max(...values);
 const span=Math.max(hi-lo,1),floor=lo-.07*span,ceiling=Math.max(hi,lo+span)+.07*span;
 const x=t=>4+592*(t-start)/(end-start),y=v=>6+128*(ceiling-v)/(ceiling-floor);
 let path="M4 "+y(0);
 for(const [time,value] of points.slice(1))path+=" H"+x(time).toFixed(2)+" V"+y(value).toFixed(2);
 $("vwap-equity-path").setAttribute("d",path);
 $("vwap-zero").setAttribute("y1",y(0));$("vwap-zero").setAttribute("y2",y(0));
 chart.setAttribute("aria-label","Cumulative net P&L of "+signed(s.net)+"R across "+s.n+" closed trades.");
}
function render(){
 if(root.hidden)return;
 const key=event.value+":"+frame.value,spec=M.specs.find(x=>x.id===event.value);
 $("vwap-rule").textContent=({
 hold:"1H trend-side close and slope → VWAP pullback holds → BOS/CHoCH. Stop beyond the pullback; target the pre-pullback extreme.",
 cross:"1H cross → later VWAP retest holds → BOS/CHoCH. Stop beyond retest; target the first band.",
 fail:"1H break against the original side → later 1H VWAP reclaim → BOS/CHoCH. Stop beyond excursion; target the first band.",
 reject:"1H closes outside the named band → later 1H re-enters without already passing VWAP → BOS/CHoCH. Stop beyond excursion; use the selected target.",
 extend:"1H closes outside the named band → later retest holds → BOS/CHoCH. Stop beyond retest; target next outer band."
 })[spec?.mode]||"";
 const [a,b]=range(), good=Number.isFinite(a)&&Number.isFinite(b)&&a<b;
 $("vwap-cov").textContent=historical?(good?utc(a)+" to "+utc(b-DAY)+" UTC · "+historical.usable.filter(t=>t>=a&&t<b).length+"/"+Math.round((b-a)/DAY)+" complete days.":"Choose a valid UTC date range."):(backFailed?"Historical archive unavailable. Switch playbooks to retry.":"Loading VWAP history…");
 $("vwap-from-wrap").hidden=$("vwap-to-wrap").hidden=windowSelect.value!=="Dates";
 renderOverview(selected(key).rows,a,b,!!historical&&good);
 if(view==="stats"){
  const matrix=$("vwap-matrix");matrix.replaceChildren();
  if(historical&&good)for(const x of M.specs)row(matrix,[x.label,...metrics(selected(x.id+":"+frame.value))]);
 }
 if(logPanel.hidden)return;
 const ff=view==="forward",ar=selected(key,ff);
 $("vwap-log-title").textContent=ff?"Forward paper log":"Backtest logs & modeled fills";
 $("vwap-forward-summary").hidden=!ff;
 if(ff)renderMetrics("vwap-forward-summary",M.stats(ar.rows),!!forward);
 fresh.textContent=ff?(forward?(failure?failure+" · Last verified ":"Verified through ")+date(forward.cut)+" IST"+(forward.gaps.length?" · Missing sessions: "+forward.gaps.map(utc).join(", "):"")+" · "+(ar.open?"Paper position open":ar.pending?"Waiting for "+ar.pending:"Flat"):(failure||"Waiting for verified forward candles")+" · starts "+date(ACTIVATION)+" IST. No alerts or live orders."):"Next-minute fills. Same-minute stop and target count as stop-first; the log flags these cases.";
 const decorated=[...ar.rows.map(q=>[q.signal,q]),...ar.skip.map(q=>[q[0],q])];if(ar.open)decorated.push([ar.open.signal,{...ar.open,outcome:"Paper open",trigger:ar.open.kind}]);
 decorated.sort((a,b)=>b[0]-a[0]);journal.replaceChildren();
 for(const [t,q] of decorated.slice(0,limit)){
  if(Array.isArray(q))row(journal,[date(t),"—","—",date(q[1]),"Skip · "+q[2],"—"]);
  else row(journal,[date(t),q.trigger+" · "+date(q.entryAt),[q.entry,q.stop,q.target].map(v=>v.toFixed(2)).join(" / "),q.exitAt?date(q.exitAt):"—",(status[q.outcome]||q.outcome)+(q.amb?" · both touched":""),Number.isFinite(q.netR)?signed(q.netR,3):"—"]);
 }
 if(!decorated.length)row(journal,["—","—","—","—","No "+(ff?"forward":"historical")+" decisions for this selection","—"]);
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
function showView(next){
 view=next;
 limit=25;
 for(const [name,button] of Object.entries(viewButtons))button.setAttribute("aria-expanded",String(view===name));
 statsPanel.hidden=view!=="stats";
 logPanel.hidden=view!=="backtest"&&view!=="forward";
 if(view==="forward")refresh();
 render();
}
function sync(){
 const on=selector.value==="VWAP"&&asset.value==="XAUTUSD";
 root.hidden=!on;
 $("vwap-panel-controls").hidden=!on;
 if(on){history();refresh();render();}
 else showView(null);
}
for(const el of [event,frame,windowSelect,from,to])el.addEventListener("change",()=>{limit=25;render();});
for(const [name,button] of Object.entries(viewButtons))button.addEventListener("click",()=>showView(view===name?null:name));
$("vwap-more").addEventListener("click",()=>{limit+=25;render();});
selector.addEventListener("change",sync);asset.addEventListener("change",sync);
setInterval(()=>{if(selector.value==="VWAP"&&asset.value==="XAUTUSD")refresh();},20000);
const params=new URLSearchParams(location.search),study=params.get("study"),reader=params.get("paper")==="forward-reader";
if(reader){snap.hidden=false;refresh();setInterval(refresh,20000);}
if(study==="vwap"||study==="vwap-forward"){
 $("tab-performance")?.click();selector.value="VWAP";selector.dispatchEvent(new Event("change",{bubbles:true}));
 if(study==="vwap-forward"&&!root.hidden)showView("forward");
}
sync();
})();