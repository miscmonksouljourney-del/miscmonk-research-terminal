(() => {
"use strict";
const byId=id=>document.getElementById(id);
const panel=byId("outlier-events"), mirror=byId("journal-outliers"), forwardPanel=byId("forward-outliers");
const playbook=byId("performance-playbook"), asset=byId("asset");
const pick=byId("outlier-playbook"), name=byId("outlier-event"), windowPick=byId("outlier-window");
const assetLabel=()=>asset.selectedOptions[0]?.textContent??asset.value;
const DAY=86400, lookbacks=[5,11,22,55,100,200];
const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false});
const stamp=t=>clock.format(t*1000)+" IST";
const utc=d=>Date.parse(d+"T00:00:00Z")/1000;
const pct=(n,d)=>d?(100*n/d).toFixed(1)+"%":"—";
const r=n=>(n>0?"+":"")+n.toFixed(2)+"R";
let journal=null, failed=false, loading=false;
for(const day of lookbacks)windowPick.add(new Option(day+"D",day));
windowPick.value="22";
const live=new Map(),pending=new Set(),profiles=new Map();
const number=x=>x==null||x===""?NaN:Number(x);
async function tape(symbol,day,count){
 const q=new URLSearchParams({symbol,resolution:"1m",start:day,end:day+(count-1)*60});
 const response=await fetch("https://api.india.delta.exchange/v2/history/candles?"+q,{cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error("Minute tape unavailable");
 const reply=await response.json();
 if(!reply.success||!Array.isArray(reply.result))throw Error("Minute tape unavailable");
 const bars=reply.result.map(x=>({t:number(x.time),o:number(x.open),h:number(x.high),l:number(x.low),c:number(x.close),volume:number(x.volume)}))
  .filter(x=>x.t>=day&&x.t<day+count*60).sort((a,b)=>a.t-b.t);
 if(!MMCatalog.valid(bars,day,count))throw Error("Incomplete minute tape");
 return bars;
}
async function refreshPreview(){
 const symbol=asset.value;
 if(!Object.hasOwn(MMCatalog.assets,symbol)||pending.has(symbol))return;
 const cut=Math.floor((Date.now()/1000-6)/60)*60,day=Math.floor(cut/DAY)*DAY;
 const viewed=active()||!byId("chart-statistics-panel").hidden;
 const previous=live.get(symbol);
 if(cut<=day||previous?.cut===cut||(!viewed&&previous&&Math.floor(previous.cut/3600)===Math.floor(cut/3600)))return;
 pending.add(symbol);
 try{
  const profileKey=symbol+":"+day;
  let profile=profiles.get(profileKey);
  const current=tape(symbol,day,(cut-day)/60);
  if(!profile){
   const [previous,bars]=await Promise.all([tape(symbol,day-DAY,1440),current]);
   profile=MMReversal.calculateProfile(previous.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),day-DAY);
   profiles.set(profileKey,profile);
   live.set(symbol,{day,cut,...MMOutlierDiscovery.scan(bars,profile)});
  }else live.set(symbol,{day,cut,...MMOutlierDiscovery.scan(await current,profile)});
 }catch{
  live.set(symbol,{day,cut,error:true});
 }finally{
  pending.delete(symbol);
  if(asset.value===symbol){filter();document.dispatchEvent(new Event("miscmonk:outlier-journal"));}
 }
}
function liveMatches(symbol,unknown){
 const now=live.get(symbol);
 if(!journal||!now||now.error||Math.floor(Date.now()/1000/DAY)*DAY!==now.day)return [];
 const registered=new Set(Object.values(journal.assets[symbol]??{}).flatMap(x=>x.rows.map(r=>r[0])));
 return now.matches.filter(({spec})=>registered.has(spec.id)!==unknown);
}
const active=()=>!(panel.hidden&&(!mirror.open||byId("fa-paper-log").hidden)&&(!forwardPanel.open||byId("fa-forward-journal").hidden));
async function load(){
 if(loading)return;
 loading=true;failed=false;
 try{
  const response=await fetch("outlier-journal.json",{cache:"no-cache"});
  if(!response.ok)throw Error("Journal unavailable");
  const data=await response.json();
  if(data.version!==1||!data.assets||!Array.isArray(data.specs))throw Error("Invalid journal");
  const populate=!journal;
  journal=data;
  if(populate)for(const book of ["All playbooks",...new Set(data.specs.map(x=>x.playbook))])pick.add(new Option(book,book));
  filter();
  document.dispatchEvent(new Event("miscmonk:outlier-journal"));
 }catch{failed=true;}finally{loading=false;render();}
}
function filter(){
 const previous=name.value;
 const specs=liveMatches(asset.value,true).map(x=>x.spec);
 const selected=specs.filter(s=>pick.value==="All playbooks"||s.playbook===pick.value);
 name.replaceChildren(new Option("All events",""),...selected.map(s=>new Option(s.label,s.id)));
 if(selected.some(s=>s.id===previous))name.value=previous;
 render();
}
function rowsFor(sessions,spec,frame){
 const n=spec.catalog?frame:60;
 const eligible=sessions.filter(([,x])=>(!spec.peer||x.paired)&&(!spec.vwapSide||x.eligibleVwap.includes(spec.vwapSide))&&
  (!spec.discovered||x.anchors?.includes(spec.anchor)));
 const events=eligible.flatMap(([day,x])=>x.rows.filter(r=>r[0]===spec.id&&r[1]===n).map(r=>({day,r})));
 return {eligible:eligible.length,events};
}
function tradeStats(sample){
 const fills=sample.events.map(x=>x.r[4]).filter(x=>Number.isFinite(x?.r));
 return {fills:fills.length,wins:fills.filter(x=>x.r>0).length,targets:fills.filter(x=>x.outcome==="Target").length,
  r:fills.reduce((sum,x)=>sum+x.r,0)};
}
function appendRows(body,rows){
 body.replaceChildren();
 for(const values of rows){
  const tr=document.createElement("tr");
  for(const value of values){
   const td=document.createElement("td");td.textContent=value;tr.append(td);
  }
  body.append(tr);
 }
}
function message(sessions,suffix){
 return sessions.length?"Verified UTC sessions through "+sessions.at(-1)[0]+". "+suffix:"No verified sessions for this asset.";
}
function cutoff(sessions,w){
 const latest=sessions.at(-1)?.[0];
 const threshold=latest?utc(latest)-(w-1)*DAY:Infinity;
 return sessions.filter(([d])=>utc(d)>=threshold);
}
function resultText(spec,sample){
 if(!sample.eligible)return "No eligible sessions";
 const observations=sample.events.length+"/"+sample.eligible+" sessions";
 if(!spec.trade)return observations+" observed";
 const t=tradeStats(sample);
 if(!t.fills)return observations+" · 0 closed paper trades";
 return observations+" · "+t.wins+"/"+t.fills+" net wins ("+pct(t.wins,t.fills)+") · "+t.targets+"/"+t.fills+" targets · "+r(t.r)+" net";
}
function log(sessions,specs,frame,forwardOnly,lookback){
 const prefix=forwardOnly?"forward-outlier":"journal-outlier";
 const daily=sessions.filter(([d])=>d>=journal.pilotFrom),history=sessions.filter(([d])=>d<journal.pilotFrom);
 const all=[];
 const rolling=cutoff(sessions,lookback);
 const provisional=liveMatches(asset.value,false).filter(x=>specs.some(spec=>spec.id===x.spec.id)&&x.row[1]===frame);
 const stats=specs.map(spec=>{
  const past=rowsFor(history,spec,frame),next=rowsFor(daily,spec,frame);
  const selected=forwardOnly?next.events:[...past.events,...next.events];
  for(const x of selected)all.push({spec,...x});
  const fresh=provisional.filter(x=>x.spec.id===spec.id);
  if(!past.events.length&&!next.events.length&&!fresh.length)return null;
  for(const x of fresh)all.push({spec,r:x.row,live:true});
  return [assetLabel(),spec.label,resultText(spec,past),resultText(spec,rowsFor(rolling,spec,frame)),
    resultText(spec,next)+(fresh.length?" · "+fresh.length+" live observation pending daily close":"")];
 }).filter(Boolean);
 byId(prefix+"-status").textContent=message(sessions,"Backtest through "+history.at(-1)?.[0]+" UTC. Paper forward from "+
   journal.pilotFrom+" UTC. Discovered patterns use observation stats. Trades use next-minute entry, one tick beyond the confirmation minute and a 2R target. Fees and slippage are modeled.")
   +(daily.length?"":" No completed forward session yet.");
 appendRows(byId(prefix+"-stats"),stats);
 all.sort((a,b)=>b.r[2]-a.r[2]||a.spec.label.localeCompare(b.spec.label));
 appendRows(byId(prefix+"-rows"),all.slice(0,40).map(({spec,day,live,r:record})=>{
  const [,frame,time,detail,fill]=record;
  return [assetLabel(),stamp(time),spec.label,frame===60?"1H":frame+"m",live?"Live observation":day<journal.pilotFrom?"Backtest":"Forward paper",
   detail,fill?fill.outcome+(fill.ambiguous?" · both touched":"")+(Number.isFinite(fill.r)?" · "+r(fill.r):""):"Observation"];
 }));
}
function render(){
 if(!active())return;
 const status=failed?"Outlier journal unavailable.":"Loading the daily outlier journal…";
 if(!journal){
  for(const id of ["outlier-event-coverage","journal-outlier-status","forward-outlier-status"])byId(id).textContent=status;
  return;
 }
 const sessions=Object.entries(journal.assets[asset.value]??{});
 const w=Number(windowPick.value),group=MMCatalog.books[playbook.value]?.name??playbook.value;
 const journalSpecs=journal.specs.filter(s=>s.playbook===group);
 const frame=window.miscMonkCatalogSelection?.()?.frame??60;
 if(!panel.hidden){
  const now=live.get(asset.value);
  const recent=now?sessions.filter(([date])=>utc(date)>=now.day-(w-1)*DAY&&utc(date)<now.day):[];
  const pendingRows=liveMatches(asset.value,true).filter(({spec})=>(pick.value==="All playbooks"||spec.playbook===pick.value)&&(!name.value||spec.id===name.value))
   .map(({spec,row})=>({spec,row,eligible:1+recent.filter(([,x])=>x.anchors?.includes(spec.anchor)).length}))
   .sort((a,b)=>a.eligible-b.eligible||b.row[2]-a.row[2]);
  appendRows(byId("outlier-event-rows"),pendingRows.map(({spec,row,eligible})=>[assetLabel(),spec.playbook,spec.label,stamp(row[2]),"1/"+eligible,pct(1,eligible)]));
  let note="Waiting for verified closed minute candles.";
  if(!Object.hasOwn(MMCatalog.assets,asset.value))note="No discovery feed for this asset.";
  else if(now?.error)note="Minute history could not be verified. The preview will retry on the next candle.";
  else if(now)note="Scanned through "+stamp(now.cut)+". "+
   (pendingRows.length?pendingRows.length+" new pattern"+(pendingRows.length===1?"":"s")+" awaiting the daily log. Rates include today’s open session.":"No unlogged patterns for these filters.");
  byId("outlier-event-coverage").textContent=note;
 }
 if(mirror.open&&!byId("fa-paper-log").hidden)log(sessions,journalSpecs,frame,false,w);
 if(forwardPanel.open&&!byId("fa-forward-journal").hidden)log(sessions,journalSpecs,frame,true,w);
}
for(const el of [mirror,forwardPanel])el.addEventListener("toggle",render);
const observer=new MutationObserver(render);
for(const el of [panel,byId("fa-paper-log"),byId("fa-forward-journal")])observer.observe(el,{attributes:true,attributeFilter:["hidden"]});
pick.addEventListener("change",filter);
for(const el of [name,windowPick,playbook])el.addEventListener("change",render);
asset.addEventListener("change",()=>{filter();refreshPreview();});
const previewObserver=new MutationObserver(refreshPreview);
for(const el of [panel,byId("chart-statistics-panel"),byId("fa-paper-log"),byId("fa-forward-journal")]){
 previewObserver.observe(el,{attributes:true,attributeFilter:["hidden"]});
}
setInterval(refreshPreview,25000);
document.addEventListener("miscmonk:catalog-selection",render);
window.miscMonkOutlierJournal={
 forwardRecords(symbol){
  if(!journal)return [];
  const specs=new Map(journal.specs.filter(spec=>!spec.catalog).map(spec=>[spec.id,spec]));
  return Object.entries(journal.assets[symbol]??{}).filter(([day])=>day>=journal.pilotFrom)
   .flatMap(([,session])=>session.rows.flatMap(record=>specs.has(record[0])?[{spec:specs.get(record[0]),record}]:[]));
 },
 latest(symbol){
  if(!journal)return [];
  const [day,session]=Object.entries(journal.assets[symbol]??{}).at(-1)??[];
  if(!session||Date.now()/1000-utc(day)>3*DAY)return [];
  const fresh=liveMatches(symbol,false).map(({spec,row})=>({family:"outlier",playbook:spec.playbook,id:spec.id,name:spec.label,symbol,frame:row[1],t:row[2],outcome:"Live observation pending daily close",skip:true}));
  if(fresh.length)return fresh.sort((a,b)=>b.t-a.t);
  return session.rows.filter(row=>row[1]===60).map(row=>{
   const spec=journal.specs.find(s=>s.id===row[0]);
   return {family:"outlier",playbook:spec.playbook,id:spec.id,name:spec.label,symbol,frame:row[1],t:row[2],
    outcome:row[4]?.outcome??"Observed",day,skip:!row[4]?.entryAt};
  }).sort((a,b)=>b.t-a.t);
 },
 summary(symbol,id,frame,days){
  const spec=journal?.specs.find(s=>s.id===id);
  if(!spec)return null;
  const sessions=Object.entries(journal.assets[symbol]??{});
  const history=rowsFor(cutoff(sessions,days),spec,frame);
  const paper=rowsFor(sessions.filter(([day])=>day>=journal.pilotFrom),spec,frame);
  const h=tradeStats(history),p=tradeStats(paper);
  return {observation:true,hits:history.events.length,usable:history.eligible,observed:history.events.length,
   through:sessions.at(-1)?.[0],historicalTrades:spec.trade?h:null,
   forward:resultText(spec,paper)};
 }
};
load();refreshPreview();
setInterval(load,15*60*1000);
})();
