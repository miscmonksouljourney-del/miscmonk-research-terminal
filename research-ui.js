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
const definitions={
 "prior-extreme":["Prior-day extreme (PDL / PDH)","Prior PDL for longs; prior PDH for shorts."],
 "prior-edge":["Prior value edge (VAL / VAH)","Prior VAL for longs; prior VAH for shorts."],
 "prior-poc":["Prior POC","Prior completed UTC session’s point of control."],
 "edge-tick":["Prior value edge + 1 tick","One tick beyond the prior VAL for longs or prior VAH for shorts."],
 "extreme-tick":["Prior-day extreme + 1 tick","One tick beyond the prior PDL for longs or PDH for shorts."],
 "confirm-wick":["1H confirmation candle extreme + 1 tick","One tick beyond the confirmation candle’s low for longs or high for shorts."],
 swing:["Confirmed 1m swing + 1 tick","Latest qualifying adverse-side pivot from this UTC session, confirmed by two closed candles on its right. One tick outside the pivot."],
 fvg:["1m fair value gap boundary","Far edge of the last completed qualifying three-candle gap on the protective side in the same UTC session."],
 vwap:["Session VWAP","Current UTC session VWAP estimated from volume-weighted typical prices of completed minute candles."],
 "vw-p1":["VWAP +1σ","One volume-weighted standard deviation above UTC session VWAP."],
 "vw-p2":["VWAP +2σ","Two volume-weighted standard deviations above UTC session VWAP."],
 "vw-p3":["VWAP +3σ","Three volume-weighted standard deviations above UTC session VWAP."],
 "vw-m1":["VWAP −1σ","One volume-weighted standard deviation below UTC session VWAP."],
 "vw-m2":["VWAP −2σ","Two volume-weighted standard deviations below UTC session VWAP."],
 "vw-m3":["VWAP −3σ","Three volume-weighted standard deviations below UTC session VWAP."],
 hvn:["Prior-session HVN boundary","Closest qualifying outer boundary of a local high-volume bin in the prior session’s estimated 60-bin profile."],
 lvn:["Prior-session LVN boundary","Closest qualifying outer boundary of a local low-volume bin in the prior session’s estimated 60-bin profile."],
 "first-hour":["First-hour value edge","Developing Value Migrates only: initial profile VAL for longs or VAH for shorts."],
 "developing-edge":["Developing value edge","Developing Value Migrates only: the developing VAL for longs or VAH for shorts, frozen at the time of the setup."]
};
const labels={60:"1H candle close",1:"1m BOS/CHoCH",2:"2m BOS/CHoCH",3:"3m BOS/CHoCH",5:"5m BOS/CHoCH",15:"15m BOS/CHoCH"};
const horizons=[0,5,10,20,30,60,100,200,500,1000,2000,5000,10000,20000];
const r=n=>Number.isFinite(n)?(n>0?"+":"")+n.toLocaleString("en-IN",{maximumFractionDigits:2,minimumFractionDigits:2})+"R":"—";
const pct=n=>Number.isFinite(n)?(100*n).toFixed(1)+"%":"—";
const num=n=>n.toLocaleString("en-IN");
const cache=new Map(), workers=new Map();
let data, baseline, beforePromise, afterPromise, seq=0, changeScope="", selected=null;
const el=(tag,txt)=>Object.assign(document.createElement(tag),{textContent:txt});
function options(sel,arr,wanted=sel.value){sel.replaceChildren(...arr.map(([v,n])=>Object.assign(el("option",n),{value:v})));if(arr.some(([v])=>String(v)===String(wanted)))sel.value=wanted;}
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
 if(!afterPromise)afterPromise=fetch("objective-stop-pairs.b64?through="+encodeURIComponent(through))
  .then(res=>{if(!res.ok)throw Error("Replay data unavailable");return res.text();}).then(decode)
  .then(d=>{
   if(d.version!==1||!d.ids?.every(x=>definitions[x])||!d.assets)throw Error("Unsupported replay data");
   data=d;
  }).catch(err=>{afterPromise=null;throw err;});
 return afterPromise;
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
function stats(host,rows){
 const m=metrics(rows);host.replaceChildren();
 for(const [label,value] of [["Resolved trades",num(m.n)],["Gross expectancy",r(m.mean)+(m.n?" / trade":"")],["Cumulative gross R",m.n?r(m.sum):"—"],["Win rate",pct(m.win)],["Max drawdown",r(m.dd)]]){
  const cell=el("div","");cell.append(el("dt",label),el("dd",value));host.append(cell);
 }
 return m;
}
function nextGraph(host,own){
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
 const line=(tag,atts)=>{const node=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(atts))node.setAttribute(k,v);svg.append(node);return node;};
 const ext=own.fan.flat(), low=Math.min(0,...ext),high=Math.max(0,...ext);
 const x=i=>47+i*306/(horizons.length-1), y=v=>12+111*(high-v)/(high-low||1);
 svg.setAttribute("viewBox","0 0 363 151");svg.setAttribute("role","img");
 svg.setAttribute("aria-label","Cumulative gross R, 10th, 50th, and 90th percentile over 20,000 simulated sessions. Scale shown on each chart.");
 const points=(j,reverse=false)=>(reverse?own.fan.map((_,i)=>i).reverse():own.fan.map((_,i)=>i)).map(i=>x(i)+","+y(own.fan[i][j])).join(" ");
 line("line",{x1:47,y1:y(0),x2:353,y2:y(0),stroke:"#a19aab","stroke-dasharray":"4 3"});
 line("polygon",{points:points(2)+" "+points(0,true),fill:"currentColor","fill-opacity":".20"});
 line("polyline",{points:points(1),fill:"none",stroke:"currentColor","stroke-width":"2"});
 for(const [v,at] of [[high,15],[low,124]])line("text",{x:42,y:at,"text-anchor":"end",fill:"#c1b4d0","font-size":"9"}).textContent=Math.round(v)+"R";
 for(const [i,v] of [[0,"0"],[4,"30"],[9,"1k"],[13,"20k"]])line("text",{x:x(i),y:142,"text-anchor":"middle",fill:"#c1b4d0","font-size":"9"}).textContent=v;
 host.append(svg);
}
function cancelMC(side){
 const w=workers.get(side);
 if(w){workers.delete(side);w.terminate();}
}
function showMC(side,rows,cover,key){
 cancelMC(side);
 const v=by("rs-"+side+"-mc");
 const draw=item=>{
   v.replaceChildren();
   if(!item){v.append(el("p","Too little history for a simulation. Needs 10 resolved trades and 3 five-session blocks."));return;}
   const last=item.fan.at(-1),thirty=item.fan[horizons.indexOf(30)];
   nextGraph(v,item);
   const dl=el("dl","");dl.className="rs-stats";
   for(const [label,val] of [["30 sessions · typical",r(thirty[1])],["30 sessions · middle 80%",r(thirty[0])+" to "+r(thirty[2])],["30 sessions · finish below 0R",pct(item.negative)],["30 sessions · P90 drawdown",r(item.draw)]]){
    const d=el("div","");d.append(el("dt",label),el("dd",val));dl.append(d);
   }
   v.append(dl,el("p","20,000 sessions · median "+r(last[1])+". Long-horizon stress test, not a forecast."));
 };
 if(cache.has(key)){draw(cache.get(key));return;}
 if(rows.length<10){draw(null);return;}
 v.replaceChildren(el("p","Running Monte Carlo…"));
 const fail=()=>v.replaceChildren(el("p","Monte Carlo could not run in this browser."));
 let w;
 try{
  w=new Worker("objective-stop-mc.js?v=research-1");workers.set(side,w);
  w.onmessage=({data:result})=>{
   if(workers.get(side)!==w)return;
   cancelMC(side);const item=result?.[0]??null;
   if(cache.size>=40)cache.delete(cache.keys().next().value);
   cache.set(key,item);draw(item);
  };
  w.onerror=()=>{if(workers.get(side)===w){cancelMC(side);fail();}};
  // The existing worker uses a fixed sequence of whole-session blocks.
  w.postMessage({left:rows,right:rows,cover,horizons});
 }catch{if(workers.get(side)===w)cancelMC(side);fail();}
}
function renderAfter(){
 if(panel.hidden||!selected)return;
 const {scope,tape,candidates,cover,through}=selected;
 const pick=candidates.find(x=>x.key===stop.value);
 if(!pick)return;
 const left=[],right=[];
 for(const row of tape){const alt=row[3][pick.i];if(Array.isArray(alt)){left.push([row[1],row[2]]);right.push(alt);}}
 const m0=metrics(left),m1=stats(by("rs-after-stats"),right);
 by("rs-stop-description").textContent=definitions[pick.key][1]+" Fixed at entry.";
 status.textContent="Full baseline: "+num(tape.length)+" resolved trades · After: "+num(right.length)+" replayed · "+num(cover.length)+" UTC sessions through "+through+".";
 by("rs-delta").textContent=right.length
  ?"On the same "+num(right.length)+" trades only: "+r(m1.mean-m0.mean)+" / trade · "+r(m1.dd-m0.dd)+" max drawdown change. Excluded: "+num(tape.length-pick.valid)+" invalid or unavailable stops; "+num(pick.valid-pick.paired)+" unresolved or ambiguous."
  :"No resolved replays for this stop. The current backtest in Before is unchanged.";
 showMC("after",right,cover,"after:"+scope+":"+pick.key);
}
async function render(){
 if(panel.hidden)return;
 const token=++seq,symbol=asset.value;
 selected=null;
 for(const side of ["before","after"])cancelMC(side);
 for(const id of ["rs-before-stats","rs-after-stats","rs-before-mc","rs-after-mc","rs-delta","rs-stop-description","rs-locked","rs-original"])by(id).replaceChildren();
 stop.disabled=true;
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
 try{await loadAfter(baseline.through);}catch{if(token===seq)status.textContent="After replays could not load. Before still shows the current backtest.";return;}
 if(token!==seq||panel.hidden)return;
 const found=data.assets[symbol];
 if(!found){status.textContent="No alternative stop replays for this asset. Before still shows the current backtest.";return;}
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
  status.textContent="After is on a different backtest snapshot and is withheld until refreshed. Before is current through "+baseline.through+" UTC.";
  return;
 }
 const candidates=data.ids.map((key,i)=>({key,i,valid:tape.filter(row=>row[3][i]!==0).length,paired:tape.filter(row=>Array.isArray(row[3][i])).length})).filter(x=>id==="vp-migrate"||!["first-hour","developing-edge"].includes(x.key));
 const fallback=candidates.find(x=>x.key==="prior-edge"&&x.paired)?.key??candidates.find(x=>x.paired&&x.key!=="prior-extreme")?.key??"prior-edge";
 const retain=changeScope===scope?stop.value:fallback;changeScope=scope;
 options(stop,candidates.map(x=>[x.key,definitions[x.key][0]+(x.valid?"":" · no eligible history")]),retain);
 stop.disabled=false;
 selected={scope,tape,candidates,cover:track.coverage,through:data.through};
 renderAfter();
}
group.addEventListener("change",()=>{setupControls();render();});
setup.addEventListener("change",()=>{timeframes();render();});
frame.addEventListener("change",render);stop.addEventListener("change",renderAfter);asset.addEventListener("change",render);
tab.addEventListener("click",render);
new MutationObserver(()=>{if(!panel.hidden)render();else{seq++;selected=null;cancelMC("before");cancelMC("after");}}).observe(panel,{attributes:true,attributeFilter:["hidden"]});
setupControls();if(!panel.hidden)render();
})();
