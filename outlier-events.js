(() => {
"use strict";
const byId=id=>document.getElementById(id);
const panel=byId("outlier-events"), mirror=byId("journal-outliers"), forwardPanel=byId("forward-outliers");
const playbook=byId("performance-playbook"), asset=byId("asset");
const pick=byId("outlier-playbook"), name=byId("outlier-event"), windowPick=byId("outlier-window"), framePick=byId("outlier-frame");
const DAY=86400, lookbacks=[5,11,22,55,100,200];
const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false});
const stamp=t=>clock.format(t*1000)+" IST";
const utc=d=>Date.parse(d+"T00:00:00Z")/1000;
const pct=(n,d)=>d?(100*n/d).toFixed(1)+"%":"—";
const r=n=>(n>0?"+":"")+n.toFixed(2)+"R";
let journal=null, failed=false, loading=false;
for(const day of lookbacks)windowPick.add(new Option(day+"D",day));
windowPick.value="22";
for(const frame of MMCatalog.frames)framePick.add(new Option(frame===60?"1H":frame+"m",frame));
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
  if(populate)filter();
  document.dispatchEvent(new Event("miscmonk:outlier-journal"));
 }catch{failed=true;}finally{loading=false;render();}
}
function filter(){
 const previous=name.value;
 const specs=journal?.specs??[];
 const selected=specs.filter(s=>pick.value==="All playbooks"||s.playbook===pick.value);
 name.replaceChildren(new Option("All events",""),...selected.map(s=>new Option(s.label,s.id)));
 if(selected.some(s=>s.id===previous))name.value=previous;
 render();
}
function rowsFor(sessions,spec,frame){
 const n=spec.catalog?frame:60;
 const eligible=sessions.filter(([,x])=>(!spec.peer||x.paired)&&(!spec.vwapSide||x.eligibleVwap.includes(spec.vwapSide)));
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
function ranked(sessions,specs,frame){
 return specs.map(spec=>({spec,...rowsFor(sessions,spec,frame)})).filter(x=>x.events.length).sort((a,b)=>
  b.events.length*a.eligible-a.events.length*b.eligible||b.events.length-a.events.length||a.spec.label.localeCompare(b.spec.label));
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
function log(sessions,specs,frame,forwardOnly){
 const prefix=forwardOnly?"forward-outlier":"journal-outlier";
 const daily=sessions.filter(([d])=>d>=journal.pilotFrom),history=sessions.filter(([d])=>d<journal.pilotFrom);
 const all=[];
 const stats=specs.map(spec=>{
  const past=rowsFor(history,spec,frame),next=rowsFor(daily,spec,frame);
  const selected=forwardOnly?next.events:[...past.events,...next.events];
  for(const x of selected)all.push({spec,...x});
  if(!past.events.length&&!next.events.length)return null;
  return [spec.label,resultText(spec,past),resultText(spec,next)];
 }).filter(Boolean);
 byId(prefix+"-status").textContent=message(sessions,"Backtest through "+history.at(-1)?.[0]+" UTC. Paper forward from "+
   journal.pilotFrom+" UTC. "+"Trades use next-minute entry, one tick beyond the confirmation minute and a 2R target. Fees and slippage are modeled.")
   +(daily.length?"":" No completed forward session yet.");
 appendRows(byId(prefix+"-stats"),stats);
 all.sort((a,b)=>b.r[2]-a.r[2]||a.spec.label.localeCompare(b.spec.label));
 appendRows(byId(prefix+"-rows"),all.slice(0,40).map(({spec,day,r:record})=>{
  const [,frame,time,detail,fill]=record;
  return [stamp(time),spec.label,frame===60?"1H":frame+"m",day<journal.pilotFrom?"Backtest":"Forward paper",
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
  const specs=journal.specs.filter(s=>(pick.value==="All playbooks"||s.playbook===pick.value)&&(!name.value||s.id===name.value));
  const recent=cutoff(sessions,w);
  const values=ranked(recent,specs,Number(framePick.value));
  appendRows(byId("outlier-event-rows"),values.map(({spec,events,eligible})=>[spec.playbook,spec.label,events.length+"/"+eligible,pct(events.length,eligible)]));
  byId("outlier-event-coverage").textContent=message(recent,"Occurrence = observed ÷ eligible sessions. Auction and VWAP use fixed event rules."+
   (values.length?"":" No occurrences for these filters."));
 }
 if(mirror.open&&!byId("fa-paper-log").hidden)log(sessions,journalSpecs,frame,false);
 if(forwardPanel.open&&!byId("fa-forward-journal").hidden)log(sessions,journalSpecs,frame,true);
}
for(const el of [mirror,forwardPanel])el.addEventListener("toggle",render);
const observer=new MutationObserver(render);
for(const el of [panel,byId("fa-paper-log"),byId("fa-forward-journal")])observer.observe(el,{attributes:true,attributeFilter:["hidden"]});
pick.addEventListener("change",filter);
for(const el of [name,windowPick,framePick,asset,playbook])el.addEventListener("change",render);
document.addEventListener("miscmonk:catalog-selection",render);
window.miscMonkOutlierJournal={
 latest(symbol){
  if(!journal)return [];
  const [day,session]=Object.entries(journal.assets[symbol]??{}).at(-1)??[];
  if(!session||Date.now()/1000-utc(day)>3*DAY)return [];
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
  const history=rowsFor(cutoff(sessions.filter(([day])=>day<journal.pilotFrom),days),spec,frame);
  const paper=rowsFor(sessions.filter(([day])=>day>=journal.pilotFrom),spec,frame);
  const h=tradeStats(history),p=tradeStats(paper);
  return {observation:true,hits:history.events.length,usable:history.eligible,observed:history.events.length,
   through:sessions.filter(([day])=>day<journal.pilotFrom).at(-1)?.[0],historicalTrades:spec.trade?h:null,
   forward:resultText(spec,paper)};
 }
};
load();
setInterval(load,15*60*1000);
})();
