(() => {
"use strict";
const M=MMCatalog, byId=id=>document.getElementById(id), asset=byId("asset"), picker=byId("performance-playbook");
const DAY=M.DAY, activation=Date.parse("2026-12-11T11:15:00Z")/1000, origin=Math.floor(activation/DAY)*DAY;
// New Naked POC tracks start fresh on the first full UTC session after release.
const nakedPOCActivation=Date.parse("2026-12-12T00:00:00Z")/1000;
const reader=new URLSearchParams(location.search).get("paper")==="forward-reader";
const snapshots=new Map(), busy=new Map(), tried=new Map(), history=new Map(), getting=new Map(), failed=new Set(), fullDays=new Map(), requests=new Map(), scored=new Map();
const format=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false});
const stamp=t=>Number.isFinite(t)?format.format(t*1000)+" IST":"—";
const completeSet=Object.values(M.specs).flatMap(spec=>M.frames.map(frame=>spec.id+":"+frame));
const event=name=>document.dispatchEvent(new Event("miscmonk:catalog-"+name));
const within=(x,start,end)=>x>=start&&x<end;
const selected=()=>window.miscMonkCatalogSelection?.();
function ensure(symbol){
 if(!M.assets[symbol]||history.has(symbol)||getting.has(symbol))return getting.get(symbol);
 const task=(async()=>{
  const r=await fetch("catalog-"+symbol+".txt");if(!r.ok)throw Error("Missing replay");
  const bytes=Uint8Array.from(atob((await r.text()).trim()),x=>x.charCodeAt(0));
  const a=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  const extra=MMNakedPOCArchive[symbol];
  if(a.version!==1||a.symbol!==symbol||!Array.isArray(a.usable)||!extra||a.start!==extra.start||a.end!==extra.end||
    JSON.stringify(a.usable)!==JSON.stringify(extra.usable)||JSON.stringify(a.fields)!==JSON.stringify(M.fields))
    throw Error("Invalid replay");
  Object.assign(a.tapes,extra.tapes);
  if(!completeSet.every(k=>a.tapes[k]))throw Error("Incomplete replay");
  history.set(symbol,a);failed.delete(symbol);
 })();
 getting.set(symbol,task);
 task.catch(()=>failed.add(symbol)).finally(()=>{getting.delete(symbol);event("history");});
 return task;
}
function archive(symbol){
 return {
  failed:()=>failed.has(symbol),
  coverage:(a,b)=>history.get(symbol)?.usable.filter(t=>within(t,a,b)).length,
  read(id,frame,a,b){
   const h=history.get(symbol),t=h?.tapes[id+":"+frame];
   if(!t)return null;
   const filter=rows=>rows.filter(x=>within(x[0],a,b));
   return {rows:filter(t.rows).map(x=>Object.fromEntries(h.fields.map((f,i)=>[f,x[i]]))),
    skip:filter(t.skip),observations:filter(t.observations)};
  }
 };
}
const number=x=>x==null||x===""?NaN:Number(x);
async function candles(symbol,day,cut){
 const full=cut===day+DAY, key=symbol+":"+day, request=key+":"+cut;
 if(full&&fullDays.has(key))return fullDays.get(key);
 if(requests.has(request))return requests.get(request);
 const task=(async()=>{
  const q=new URLSearchParams({symbol,resolution:"1m",start:day,end:cut-60});
  const r=await fetch("https://api.india.delta.exchange/v2/history/candles?"+q,{cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Candle feed unavailable");
  const a=await r.json();if(!a.success||!Array.isArray(a.result))throw Error("Candle feed unavailable");
  const b=a.result.map(x=>({t:number(x.time),o:number(x.open),h:number(x.high),l:number(x.low),c:number(x.close),volume:number(x.volume)}))
   .filter(x=>x.t>=day&&x.t<cut).sort((l,r)=>l.t-r.t);
  if(!M.valid(b,day,(cut-day)/60))throw Error("Incomplete minute candles");
  if(full)fullDays.set(key,b);
  return b;
 })();
 requests.set(request,task);
 try{return await task;}finally{requests.delete(request);}
}
async function replay(symbol,day,end){
 const full=end===day+DAY,key=symbol+":"+day;
 if(full&&scored.has(key))return scored.get(key);
 const peerSymbol=M.peers[symbol];
 const peer=peerSymbol?Promise.allSettled([candles(peerSymbol,day,end),candles(peerSymbol,day-DAY,day)]):null;
 const [b,prior,paired]=await Promise.all([candles(symbol,day,end),candles(symbol,day-DAY,day),peer]);
 const actualPair=paired?.every(x=>x.status==="fulfilled")?{b:paired[0].value,prior:paired[1].value}:null;
 const result={tapes:M.scan(symbol,b,prior,activation,actualPair),paired:!!actualPair};
 if(full&&(!peerSymbol||actualPair))scored.set(key,result);
 return result;
}
async function refresh(symbol){
 const cut=Math.floor((Date.now()/1000-6)/60)*60;
 if(!M.assets[symbol]||cut<=activation||busy.has(symbol)||tried.get(symbol)===cut)return;
 busy.set(symbol,cut);tried.set(symbol,cut);
 try{
  const tracks=Object.fromEntries(completeSet.map(k=>[k,{rows:[],skip:[],observations:[],open:null,pending:null}]));
  let through=null,paired=false;
  const gaps=[];
  for(let d=origin;d<cut;d+=DAY){
   const end=Math.min(d+DAY,cut);
   try{
    const run=await replay(symbol,d,end);
    for(const [key,x] of Object.entries(run.tapes)){
     if(key.startsWith("vp-npoc-")&&d<nakedPOCActivation)continue;
     const track=tracks[key];
     track.rows.push(...x.rows);track.skip.push(...x.skip);track.observations.push(...x.observations);track.open=x.open;track.pending=x.pending;
    }
    through=end;paired=run.paired;
   }catch{gaps.push(d);}
  }
  if(through!==cut)throw Error("Closed minute candles unavailable");
  snapshots.set(symbol,{symbol,verifiedThrough:through,activation,gaps,paired,tracks});
 }catch{snapshots.delete(symbol);}
 finally{
  busy.delete(symbol);
  if(reader){
   const el=byId("catalog-paper-snapshot");el.hidden=false;
   el.textContent=JSON.stringify(Object.fromEntries([...snapshots].map(([symbol,p])=>[symbol,{
    verifiedThrough:p.verifiedThrough,paired:p.paired,gaps:p.gaps,tracks:Object.keys(p.tracks).length,decisions:Object.values(p.tracks).reduce((n,t)=>n+t.rows.length+t.skip.length+t.observations.length+Number(!!t.open),0)
   }])));
  }
  event("forward");render();
 }
}
function get(symbol){
 const p=snapshots.get(symbol), age=Date.now()/1000-p?.verifiedThrough;
 return age>=0&&age<=300?p:null;
}
function summary(symbol,id,frame,lookback){
 const a=history.get(symbol);
 if(!a){if(!failed.has(symbol))ensure(symbol);return null;}
 if(id==="ict-smt"&&!M.peers[symbol])return {unavailable:"A synchronized gold peer is unconfigured"};
 const start=a.end-lookback*DAY, result=archive(symbol).read(id,frame,start,a.end);
 if(!result)return null;
 const day=t=>Math.floor((t-1)/DAY)*DAY;
 const hits=new Set(result.observations.map(x=>day(x[0]))).size;
 return {n:result.rows.length,target:result.rows.filter(r=>r.outcome==="target").length,
  positive:result.rows.filter(r=>r.netR>0).length,hits,observed:result.observations.length,
  r:result.rows.reduce((n,x)=>n+x.netR,0),days:a.usable.filter(t=>t>=start).length,
  through:new Date((a.end-DAY)*1000).toISOString().slice(0,10)};
}
const labels={open:"Paper open",target:"Target reached",stop:"Stopped","session cutoff":"Closed at UTC cutoff"};
function render(){
 const pane=byId("catalog-forward-content"),selection=selected();
 pane.hidden=!selection;
 if(!selection||byId("fa-forward-journal").hidden)return;
 const {id,frame}=selection, symbol=asset.value,p=get(symbol), track=p?.tracks[id+":"+frame], spec=M.specs[id];
 const status=byId("catalog-forward-status"),body=byId("catalog-forward-rows");
 body.replaceChildren();
 if(id.startsWith("vp-npoc-")&&Date.now()/1000<nakedPOCActivation){status.textContent="Paper journal starts "+stamp(nakedPOCActivation)+".";return;}
 if(id==="ict-smt"&&!M.peers[symbol]){status.textContent="A synchronized gold peer is unconfigured.";return;}
 if(id==="ict-smt"&&p&&!p.paired){status.textContent="The peer minute feed is unverified.";return;}
 if(!p){status.textContent=Date.now()/1000<activation?"Paper journal starts "+stamp(activation)+".":"Waiting for complete verified minute candles.";return;}
 const records=[
  ...track.rows.map(x=>[x.entryAt,x.trigger,labels[x.outcome]+(x.amb?" · both touched":""),x]),
  ...track.skip.map(x=>[x[1],"—","Skip · "+x[2],null]),
  ...track.observations.map(x=>[x[0],"Observation",x[2],null]),
  ...(track.open?[[track.open.entryAt,track.open.trigger,"Paper open",track.open]]:[])
 ].sort((a,b)=>b[0]-a[0]);
 status.textContent=spec.label+" · "+(frame===60?"1H":frame+"m")+" · Verified through "+stamp(p.verifiedThrough)+
  " · Paper pilot from "+stamp(id.startsWith("vp-npoc-")?nakedPOCActivation:activation)+(p.gaps.length?" · "+p.gaps.length+" session gaps":"")+
  (track.pending?" · Waiting for "+track.pending:"")+(records.length?" · "+records.length+" decisions":" · No decisions yet")+".";
 for(const [time,trigger,outcome,x] of records.slice(0,40)){
  const tr=document.createElement("tr");
  for(const value of [stamp(time),trigger,outcome,x?[x.entry,x.stop,x.target].map(v=>v.toLocaleString("en-IN",{maximumFractionDigits:5})).join(" / "):"—",
    stamp(x?.exitAt),Number.isFinite(x?.netR)?x.netR.toFixed(3)+"R":"—"]){
   const td=document.createElement("td");td.textContent=value;tr.append(td);
  }
  body.append(tr);
 }
}
function sync(){
 const selectedAsset=asset.value;
 if(M.assets[selectedAsset]&&M.books[picker.value])ensure(selectedAsset);
 if(reader){for(const symbol of Object.keys(M.assets))refresh(symbol);}
 else if(M.assets[selectedAsset]&&(!byId("panel-overview").hidden||selected()&&!byId("fa-forward-journal").hidden))refresh(selectedAsset);
 render();
}
window.miscMonkCatalog={ensure,archive,get,refresh,summary,activation,history:s=>history.get(s)};
for(const tab of ["tab-overview","tab-performance"])byId(tab).addEventListener("click",sync);
byId("fa-forward-toggle").addEventListener("click",sync);
asset.addEventListener("change",sync);picker.addEventListener("change",sync);
document.addEventListener("miscmonk:catalog-selection",sync);
sync();setInterval(sync,22000);
})();
