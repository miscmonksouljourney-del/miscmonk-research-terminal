(() => {
"use strict";
const by=id=>document.getElementById(id), panel=by("panel-research"), tab=by("tab-stop-research"), asset=by("asset");
if(!panel||!tab||!asset)return;
const group=by("rs-playbook"), setup=by("rs-setup"), frame=by("rs-frame"), stop=by("rs-stop"), status=by("rs-status");
const config={
 fa:[
  ["fa-base-long","Long VAL → POC","Prior PDL","Prior POC"],["fa-base-short","Short VAH → POC","Prior PDH","Prior POC"],
  ["fa-rotation-long","Long VAL → VAH","Prior PDL","Prior VAH"],["fa-rotation-short","Short VAH → VAL","Prior PDH","Prior VAL"],
  ["fa-close-long","VAH → POC → VAH","Prior VAL","Prior VAH"],["fa-close-short","VAL → POC → VAL","Prior VAH","Prior VAL"]
 ],
 vp:[
  ["vp-edge-long","Long VAL rejection → POC","Prior PDL","Prior POC",true],["vp-edge-short","Short VAH rejection → POC","Prior PDH","Prior POC",true],
  ["vp-rotation-long","Long VAL → VAH inside-value rotation","Prior PDL","Prior VAH"],
  ["vp-rotation-short","Short VAH → VAL inside-value rotation","Prior PDH","Prior VAL"],
  ["vp-migrate","Developing Value Migrates","Nearest adverse key level","Original 2R target price"]
 ]
};
const catalog=window.miscMonkStopCatalog;
if(!catalog)return;
const labels={60:"1H candle close",1:"1m BOS/CHoCH",2:"2m BOS/CHoCH",3:"3m BOS/CHoCH",5:"5m BOS/CHoCH",15:"15m BOS/CHoCH"};
const r=n=>Number.isFinite(n)?(n>0?"+":"")+n.toLocaleString("en-IN",{maximumFractionDigits:2,minimumFractionDigits:2})+"R":"—";
const pct=n=>Number.isFinite(n)?(100*n).toFixed(1)+"%":"—";
const num=n=>n.toLocaleString("en-IN");
const cache=new Map(), workers=new Map();
let data, baseline, beforePromise, seq=0, changeScope="", selected=null;
const el=(tag,txt)=>Object.assign(document.createElement(tag),{textContent:txt});
function options(sel,arr,wanted=sel.value){sel.replaceChildren(...arr.map(([v,n])=>Object.assign(el("option",n),{value:v})));if(arr.some(([v])=>String(v)===String(wanted)))sel.value=wanted;}
const vwap=window.miscMonkReviewedVwap;
const vwapSpecs=typeof MMVwap==="undefined"?[]:[...MMVwap.reviewedSpecs,...MMVwapContinuation.reviewedSpecs];
const bandLabel=n=>n===0?"Session VWAP":(n>0?"+":"−")+Math.abs(n)+"σ VWAP band";
if(vwap&&vwapSpecs.length){
 config.vwap=vwapSpecs.map(spec=>{
  if(spec.mode==="continuation")return [spec.id,spec.label,bandLabel(spec.stopBand),bandLabel(spec.goal)];
  const n=/^rotate([123])-/.exec(spec.id);
  return [spec.id,spec.label,bandLabel(n?-spec.side*(Number(n[1])+1):-spec.side),bandLabel(n?-spec.side*(Number(n[1])-1):spec.side)];
 });
 group.append(Object.assign(el("option","VWAP"),{value:"vwap"}));
}
function setupControls(){
 options(setup,config[group.value].map(([key,name])=>[key,name]));
 timeframes();
}
function chosen(){return config[group.value].find(x=>x[0]===setup.value);}
function timeframes(){
 const [key,,,,only]=chosen();
 options(frame,(only?[60]:[60,1,2,3,5,15]).map(i=>[i,key==="vp-migrate"?(i===60?"1H study":i+"m study (30m checkpoints)"):labels[i]]),frame.value||"60");
}
async function decode(s){
 const bytes=Uint8Array.from(atob(s.trim()),c=>c.charCodeAt(0));
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}
function loadBefore(){
 if(!beforePromise)beforePromise=decode(by("fa-directional-bundle").textContent).then(b=>{
   if(b.version!==6||!b.assets)throw Error("Unsupported backtest data");
   baseline=b;
 }).catch(err=>{beforePromise=null;throw err;});
 return beforePromise;
}
function loadAfter(through){
 return catalog.loadPairs(through).then(d=>{data=d;});
}
function metrics(rows){
 let sum=0,wins=0,peak=0,dd=0;
 const ordered=rows.slice().sort((a,b)=>a[0]-b[0]);
 for(let i=0;i<ordered.length;){
  const at=ordered[i][0];
  do{const value=ordered[i++][1];sum+=value;wins+=Number(value>0);}while(i<ordered.length&&ordered[i][0]===at);
  peak=Math.max(peak,sum);dd=Math.max(dd,peak-sum);
 }
 return {n:rows.length,sum,mean:rows.length?sum/rows.length:null,win:rows.length?wins/rows.length:null,dd:rows.length?dd:null};
}
function stats(host,rows,basis="gross"){
 const m=metrics(rows);host.replaceChildren();
 for(const [label,value] of [["Resolved trades",num(m.n)],[basis==="net"?"Net expectancy":"Gross expectancy",r(m.mean)+(m.n?" / trade":"")],["Cumulative "+basis+" R",m.n?r(m.sum):"—"],["Win rate",pct(m.win)],["Max drawdown",r(m.dd)]]){
  const cell=el("div","");cell.append(el("dt",label),el("dd",value));host.append(cell);
 }
 return m;
}
function nextGraph(host,own,basis){
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
 const line=(tag,atts)=>{const node=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(atts))node.setAttribute(k,v);svg.append(node);return node;};
 const ext=own.series.flat(), low=Math.min(0,...ext),high=Math.max(0,...ext);
 const x=i=>47+i*306/(own.series.length-1), y=v=>12+111*(high-v)/(high-low||1);
 svg.setAttribute("viewBox","0 0 363 151");svg.setAttribute("role","img");
 svg.setAttribute("aria-label","Cumulative "+basis+" R, 10th, 50th, and 90th percentile over 20,000 simulated sessions. Scale shown on each chart.");
 const points=(j,reverse=false)=>(reverse?own.series.map((_,i)=>i).reverse():own.series.map((_,i)=>i)).map(i=>x(i)+","+y(own.series[i][j])).join(" ");
 line("line",{x1:47,y1:y(0),x2:353,y2:y(0),stroke:"#a19aab","stroke-dasharray":"4 3"});
 line("polygon",{points:points(2)+" "+points(0,true),fill:"currentColor","fill-opacity":".20"});
 line("polyline",{points:points(1),fill:"none",stroke:"currentColor","stroke-width":"2"});
 for(const [v,at] of [[high,15],[low,124]])line("text",{x:42,y:at,"text-anchor":"end",fill:"#c1b4d0","font-size":"9"}).textContent=Math.round(v)+"R";
 for(const [i,v] of [[0,"0"],[5000,"5k"],[10000,"10k"],[15000,"15k"],[20000,"20k"]])line("text",{x:x(i/own.step),y:142,"text-anchor":"middle",fill:"#c1b4d0","font-size":"9"}).textContent=v;
 host.append(svg);
}
function cancelMC(side){
 const w=workers.get(side);
 if(w){workers.delete(side);w.terminate();}
}
function showMC(side,rows,cover,key,basis="gross"){
 cancelMC(side);
 const v=by("rs-"+side+"-mc");
 const draw=item=>{
   v.replaceChildren();
   if(item.reason){v.append(el("p",item.reason));return;}
   const [p10,median,p90]=item.end;
   nextGraph(v,item,basis);
   const dl=el("dl","");dl.className="rs-stats";
   for(const [label,val] of [["Typical finish",r(median)],["Middle 80% finish",r(p10)+" to "+r(p90)],["Finish below 0R",pct(item.negative)],["P90 max drawdown",r(item.draw)]]){
    const d=el("div","");d.append(el("dt",label),el("dd",val));dl.append(d);
   }
   v.append(dl,el("p",num(item.horizon)+" sessions per path · "+num(item.paths)+" paths · 5-session blocks. Stress test, not a forecast."));
 };
 if(cache.has(key)){draw(cache.get(key));return;}
 if(rows.length<10){draw({reason:"At least 10 resolved trades are needed."});return;}
 v.replaceChildren(el("p","Running Monte Carlo…"));
 const fail=()=>v.replaceChildren(el("p","Monte Carlo could not run in this browser."));
 let w;
 try{
  w=new Worker("objective-stop-mc.js?v=performance-parity-1");workers.set(side,w);
  w.onmessage=({data:result})=>{
   if(workers.get(side)!==w)return;
   cancelMC(side);const item=result;
   if(cache.size>=40)cache.delete(cache.keys().next().value);
   cache.set(key,item);draw(item);
  };
  w.onerror=()=>{if(workers.get(side)===w){cancelMC(side);fail();}};
  w.postMessage({rows,cover});
 }catch{if(workers.get(side)===w)cancelMC(side);fail();}
}
const rankMin=10,eps=1e-8;
function candidateResults(tape,keys){
 return new Map(keys.map((key,i)=>{
  let valid=0;const left=[],right=[];
  for(const row of tape){
   const alt=row[3][i];if(alt!==0)valid++;
   if(Array.isArray(alt)&&Number.isFinite(alt[0])&&Number.isFinite(alt[1])){
    left.push([row[1],row[2]]);right.push(alt);
   }
  }
  const before=metrics(left),after=metrics(right);
  return [key,{before,after,right,valid,paired:right.length,
    uplift:right.length?after.mean-before.mean:null,drawDelta:right.length?after.dd-before.dd:null}];
 }));
}
function difference(value,kind){
 if(Math.abs(value)<.005)return kind==="return"?"the same gross expectancy":"the same max drawdown";
 return kind==="return"?r(value)+" gross R per trade vs Before":r(Math.abs(value))+(value>0?" deeper":" shallower")+" max drawdown";
}
function compareText(item,total){
 return r(item.before.mean)+" → "+r(item.after.mean)+" gross expectancy per trade ("+r(Math.abs(item.uplift)<.005?0:item.uplift)+" change), with "+difference(item.drawDelta,"drawdown")+" on "+num(item.paired)+"/"+num(total)+" matched trades.";
}
function updateChoices(){
 if(!selected)return;
 const {scope,tape,results,id,symbol}=selected;
 const candidates=catalog.list(symbol,id).map(item=>({...item,...results?.get(item.key)}));
 selected.candidates=candidates;
 const fallback=candidates.find(x=>x.key==="prior-edge"&&x.paired)?.key??candidates.find(x=>x.paired&&x.key!=="prior-extreme")?.key??candidates[0]?.key;
 const retain=changeScope===scope?stop.value:fallback;changeScope=scope;
 options(stop,candidates.map(x=>[x.key,x.name+(!x.right?" · awaiting replay":!x.valid?" · no eligible history":!x.paired?" · no resolved trades":"")]),retain);
 stop.disabled=!candidates.length;
 renderNarrative();
}
function renderNarrative(){
 const lead=by("rs-stop-leader");
 if(!selected?.results){lead.textContent="The current historical replay is needed to rank stops.";return;}
 const {tape,candidates}=selected;
 const ordered=candidates.filter(x=>x.paired>=rankMin)
   .sort((a,b)=>Math.abs(b.uplift-a.uplift)>eps?b.uplift-a.uplift:b.paired-a.paired||a.drawDelta-b.drawDelta);
 const full=ordered.find(x=>x.paired===tape.length&&x.uplift>eps&&x.after.mean>0);
 const partial=ordered.find(x=>x.paired<tape.length&&x.uplift>eps&&x.after.mean>0);
 const salvage=ordered.find(x=>x.paired===tape.length&&x.uplift>eps);
 const count=ordered.length;
 let line=full?"Highest gross expectancy uplift on the full sample: "+full.name+". "+compareText(full,tape.length)
   :!count?"No stop has "+rankMin+" matched, resolved trades yet. Not enough evidence to rank stops."
   :salvage?"No alternative led to positive gross expectancy across the full sample. "+salvage.name+" improved on Before, but still averaged "+r(salvage.after.mean)+" per trade."
   :"No alternative improved on Before with positive gross expectancy across the full sample.";
 if(partial&&(!full||partial.uplift>full.uplift+eps))line+=" On a partial sample, "+partial.name+": "+compareText(partial,tape.length)+" Not a full-sample winner.";
 if(count)line+=" Historical replay, before fees and funding.";
 lead.textContent=line;
}
function renderAfter(){
 if(panel.hidden||!selected)return;
 const {scope,tape,candidates,cover,through,officialCount}=selected;
 const pick=candidates.find(x=>x.key===stop.value);
 if(!pick)return;
 const {right,paired,valid}=pick;
 by("rs-stop-description").textContent=pick.method+(right?" Fixed at entry.":"");
 by("rs-stop-selected").textContent="";
 if(!right){
  cancelMC("after");by("rs-after-stats").replaceChildren();
  by("rs-after-mc").replaceChildren(el("p","Monte Carlo waits for a replay on the same published entries."));
  by("rs-delta").textContent="";
  status.textContent="Full baseline: "+num(officialCount)+" resolved trades through "+through+" UTC.";
  by("rs-stop-selected").textContent=pick.name+" is listed, but has no matching replay for this setup and timeframe yet.";
  return;
 }
 stats(by("rs-after-stats"),right);
 status.textContent="Full baseline: "+num(tape.length)+" resolved trades · After: "+num(paired)+" replayed · "+num(cover.length)+" UTC sessions through "+through+".";
 by("rs-delta").textContent="Excluded: "+num(tape.length-valid)+" invalid or unavailable stops; "+num(valid-paired)+" unresolved or ambiguous.";
 by("rs-stop-selected").textContent=paired
   ?"Selected: "+pick.name+". "+compareText(pick,tape.length)+(paired<rankMin?" Too few matches to rank.":"")
   :"Selected: "+pick.name+". No resolved replays for this stop.";
 showMC("after",right,cover,"after:"+scope+":"+pick.key);
}
function renderVwap(symbol){
 const [id,name,original,target]=chosen(),tf=Number(frame.value);
 const archive=vwap.archive(symbol),cover=archive.dates(id),read=archive.read(id,tf);
 const entry=tf===60?"Qualifying 1H close":tf+"m BOS/CHoCH breakout close after 1H confirmation";
 by("rs-locked").textContent=name+" · Entry: "+entry+" · Target: "+target+" (frozen at entry)";
 by("rs-original").textContent="Objective stop: "+original+" (frozen at entry)";
 options(stop,[["","No alternative replay"]],"");
 by("rs-stop-description").textContent="No same-entry alternate-stop replay is available for this VWAP setup.";
 by("rs-after-mc").replaceChildren(el("p","Monte Carlo is unavailable until an alternate stop is replayed on the same entries."));
 by("rs-stop-leader").textContent="Before is the reviewed performance baseline. After and stop rankings are withheld until a matching replay is available.";
 if(!cover?.length||!read){
   status.textContent=!vwap.assets.has(symbol)?"No reviewed VWAP history for this asset.":archive.failed(id)?"Reviewed VWAP history unavailable. Legacy data is not substituted.":"Loading reviewed VWAP history…";
   return;
 }
 const rows=read.rows.filter(t=>Number.isFinite(t.netR)).map(t=>[t.exitAt>t.entryAt&&t.exitAt%86400===0?t.exitAt-1:t.exitAt,window.miscMonkDeltaFees?.repricedR(symbol,t)??t.netR]);
 stats(by("rs-before-stats"),rows,"net");
 const date=t=>new Date(t*1000).toISOString().slice(0,10);
 status.textContent="Full current backtest · "+date(cover[0])+(cover.length>1?" to "+date(cover.at(-1)):"")+" UTC · "+num(cover.length)+" verified sessions. Net of modeled fees and slippage.";
 showMC("before",rows,cover,["vwap",symbol,id,tf,cover[0],cover.at(-1),rows.length,rows.reduce((a,x)=>a+x[1],0)].join(":"),"net");
}
async function render(){
 if(panel.hidden)return;
 const token=++seq,symbol=asset.value;
 selected=null;
 for(const side of ["before","after"])cancelMC(side);
 for(const id of ["rs-before-stats","rs-after-stats","rs-before-mc","rs-after-mc","rs-delta","rs-stop-description","rs-locked","rs-original","rs-stop-leader","rs-stop-selected"])by(id).replaceChildren();
 stop.disabled=true;
 if(group.value==="vwap"){renderVwap(symbol);return;}
 options(stop,[["","Loading stops…"]],"");
 status.textContent="Loading the current backtest…";
 try{await loadBefore();}catch{if(token===seq)status.textContent="The current backtest could not load. Reopen Research to retry.";return;}
 if(token!==seq||panel.hidden)return;
 const track=baseline.assets[symbol],shared=window.miscMonkPerformanceEvidence;
 if(!track||!shared){status.textContent="No reviewed backtest for this asset. Choose a Delta asset.";return;}
 const [id,name,original,target]=chosen(),tf=Number(frame.value),scope=symbol+":"+id+":"+tf+":"+baseline.through;
 const mode=id==="vp-migrate"?id:id.replace(/^fa-/,"").replace(/-(long|short)$/,""),side=id.endsWith("-long")?"long":id.endsWith("-short")?"short":"both";
 const official=shared.rows(track,mode,tf,side);
 const before=official.map(x=>[x[1],x[3]]);
 stats(by("rs-before-stats"),before);
 showMC("before",before,track.coverage,"before:"+scope);
 const entry=id==="vp-migrate"?tf===60?"1H checkpoint, modeled next minute open":"30m checkpoint, modeled next minute open"
  :tf===60?"Qualifying 1H close":tf+"m BOS/CHoCH breakout close after 1H confirmation";
 by("rs-locked").textContent=name+" · Entry: "+entry+" · Target: "+target;
 by("rs-original").textContent="Objective stop: "+original;
 if(id==="vp-migrate")by("rs-locked").textContent+=" · Original session cutoff unchanged.";
 status.textContent="Full current backtest through "+baseline.through+" UTC. Loading After replays…";
 const pending=()=>{selected={scope,id,symbol,tape:[],results:null,cover:track.coverage,through:baseline.through,officialCount:official.length};updateChoices();renderAfter();};
 try{await loadAfter(baseline.through);}catch{if(token===seq){pending();status.textContent+=" After replays could not load.";}return;}
 if(token!==seq||panel.hidden)return;
 const found=data.assets[symbol];
 if(!found){pending();status.textContent+=" No alternative stop replays for this asset.";return;}
 const tape=id==="vp-migrate"?["-long","-short"].flatMap(side=>found[id+side+":"+tf]??[]):found[id+":"+tf]??[];
 const identity=(at,exit,value)=>at+":"+exit+":"+Math.round(value*1e6);
 const seen=new Map();
 for(const x of official){const k=identity(x[0],x[1],x[3]);seen.set(k,(seen.get(k)??0)+1);}
 // The alternative tape holds unrounded R; allow its last digit to differ at exact half ties.
 const same=tape.length===official.length&&tape.every(x=>{
   const k=identity(x[0],x[1],x[2]), n=seen.get(k)??0;
   if(n){seen.set(k,n-1);return true;}
   for(const epsilon of [-1e-9,1e-9]){
    const near=identity(x[0],x[1],x[2]+epsilon), c=seen.get(near)??0;
    if(c){seen.set(near,c-1);return true;}
   }
   return false;
 });
 if(data.through!==baseline.through||!same){
  pending();status.textContent="After is on a different backtest snapshot and is withheld until refreshed. Before is current through "+baseline.through+" UTC.";
  return;
 }
 selected={scope,tape,id,symbol,results:candidateResults(tape,data.ids),cover:track.coverage,through:data.through,officialCount:official.length};
 updateChoices();
 renderAfter();
}
group.addEventListener("change",()=>{setupControls();render();});
setup.addEventListener("change",()=>{timeframes();render();});
frame.addEventListener("change",render);stop.addEventListener("change",renderAfter);asset.addEventListener("change",render);
tab.addEventListener("click",render);
document.addEventListener("miscmonk:vwap-reviewed-history",e=>{if(!panel.hidden&&group.value==="vwap"&&e.detail.symbol===asset.value)render();});
document.addEventListener("miscmonk:stop-catalog-updated",()=>{if(panel.hidden||!selected)return;const current=stop.value;updateChoices();if(current!==stop.value)renderAfter();});
new MutationObserver(()=>{if(!panel.hidden)render();else{seq++;selected=null;cancelMC("before");cancelMC("after");}}).observe(panel,{attributes:true,attributeFilter:["hidden"]});
setupControls();if(!panel.hidden)render();
})();
