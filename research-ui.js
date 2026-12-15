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
const cache=new Map();let data, baseline, promise, seq=0, changeScope="", currentWorker=null;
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
function load(){
 if(!promise)promise=Promise.all([
  decode(by("fa-directional-bundle").textContent),
  fetch("objective-stop-pairs.b64?v=research-1").then(res=>{if(!res.ok)throw Error("Replay data unavailable");return res.text();}).then(decode)
 ]).then(([b,d])=>{
   if(b.version!==6||d.version!==1||!d.ids?.every(x=>definitions[x])||!d.assets)throw Error("Unsupported replay data");
   baseline=b;data=d;
 }).catch(err=>{promise=null;throw err;});
 return promise;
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
function nextGraph(host,own,other){
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
 const line=(tag,atts)=>{const node=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(atts))node.setAttribute(k,v);svg.append(node);return node;};
 const ext=[...own.fan,...other.fan].flat(), low=Math.min(0,...ext),high=Math.max(0,...ext);
 const x=i=>47+i*306/(horizons.length-1), y=v=>12+111*(high-v)/(high-low||1);
 svg.setAttribute("viewBox","0 0 363 151");svg.setAttribute("role","img");
 svg.setAttribute("aria-label","Cumulative gross R, 10th, 50th, and 90th percentile over 20,000 simulated sessions. Shared vertical scale.");
 const points=(j,reverse=false)=>(reverse?own.fan.map((_,i)=>i).reverse():own.fan.map((_,i)=>i)).map(i=>x(i)+","+y(own.fan[i][j])).join(" ");
 line("line",{x1:47,y1:y(0),x2:353,y2:y(0),stroke:"#a19aab","stroke-dasharray":"4 3"});
 line("polygon",{points:points(2)+" "+points(0,true),fill:"currentColor","fill-opacity":".20"});
 line("polyline",{points:points(1),fill:"none",stroke:"currentColor","stroke-width":"2"});
 for(const [v,at] of [[high,15],[low,124]])line("text",{x:42,y:at,"text-anchor":"end",fill:"#c1b4d0","font-size":"9"}).textContent=Math.round(v)+"R";
 for(const [i,v] of [[0,"0"],[4,"30"],[9,"1k"],[13,"20k"]])line("text",{x:x(i),y:142,"text-anchor":"middle",fill:"#c1b4d0","font-size":"9"}).textContent=v;
 host.append(svg);
}
function showMC(left,right,cover,key,token){
 const views=[by("rs-before-mc"),by("rs-after-mc")];
 const draw=result=>{
  if(token!==seq)return;
  views.forEach((v,i)=>{
   v.replaceChildren();
   if(!result){v.append(el("p","Too little matched history for a simulation. Needs 10 resolved pairs and 3 five-session blocks."));return;}
   const item=result[i], last=item.fan.at(-1), thirty=item.fan[horizons.indexOf(30)];
   nextGraph(v,item,result[1-i]);
   const dl=el("dl","");dl.className="rs-stats";
   for(const [label,val] of [["30 sessions · typical",r(thirty[1])],["30 sessions · middle 80%",r(thirty[0])+" to "+r(thirty[2])],["30 sessions · finish below 0R",pct(item.negative)],["30 sessions · P90 drawdown",r(item.draw)]]){
    const d=el("div","");d.append(el("dt",label),el("dd",val));dl.append(d);
   }
   v.append(dl,el("p","20,000 sessions · median "+r(last[1])+". Long-horizon stress test, not a forecast."));
  });
 };
 if(cache.has(key)){draw(cache.get(key));return;}
 if(left.length<10){draw(null);return;}
 views.forEach(v=>v.replaceChildren(el("p","Running paired Monte Carlo…")));
 try{
  const w=new Worker("objective-stop-mc.js?v=research-1");currentWorker=w;
  w.onmessage=({data:result})=>{w.terminate();if(currentWorker===w)currentWorker=null;if(cache.size>=30)cache.delete(cache.keys().next().value);cache.set(key,result);draw(result);};
  w.onerror=()=>{w.terminate();if(currentWorker===w)currentWorker=null;if(token===seq)views.forEach(v=>v.replaceChildren(el("p","Monte Carlo could not run in this browser.")));};
  w.postMessage({left,right,cover,horizons});
 }catch{views.forEach(v=>v.replaceChildren(el("p","Monte Carlo could not run in this browser.")));}
}
function resetOutputs(){
 for(const id of ["rs-before-stats","rs-after-stats","rs-before-mc","rs-after-mc","rs-reference","rs-delta","rs-stop-description"])by(id).replaceChildren();
}
async function render(){
 if(panel.hidden)return;
 const token=++seq,symbol=asset.value;
 currentWorker?.terminate();currentWorker=null;
 resetOutputs(); stop.disabled=true;
 status.textContent="Loading reviewed stop replays…";
 try{await load();}catch{if(token===seq)status.textContent="Stop replays could not load. Reopen Research to retry.";return;}
 if(token!==seq||panel.hidden)return;
 const track=baseline.assets[symbol], found=data.assets[symbol];
 if(!track||!found){status.textContent="No reviewed stop replays for this asset. Choose a Delta asset.";return;}
 const [id,name,original,target]=chosen(),tf=Number(frame.value),scope=symbol+":"+id+":"+tf;
 const tape=id==="vp-migrate"?["-long","-short"].flatMap(side=>found[id+side+":"+tf]??[]):found[id+":"+tf]??[];
 const shared=window.miscMonkPerformanceEvidence;
 const mode=id==="vp-migrate"?id:id.replace(/^fa-/,"").replace(/-(long|short)$/,""),side=id.endsWith("-long")?"long":id.endsWith("-short")?"short":"both";
 const official=shared?.rows(track,mode,tf,side)??[];
 const ref=metrics(official.map(x=>[x[1],x[3]]));
 by("rs-reference").textContent="Full current backtest: "+num(ref.n)+" resolved trades · "+(ref.n?r(ref.sum)+" cumulative · "+r(ref.mean)+" / trade":"no resolved results")+".";
 const entry=id==="vp-migrate"?labels[tf].startsWith("1H")?"1H checkpoint, modeled next minute open":"30m checkpoint, modeled next minute open"
  :tf===60?"Qualifying 1H close":tf+"m BOS/CHoCH breakout close after 1H confirmation";
 by("rs-locked").textContent=name+" · Entry: "+entry+" · Target: "+target;
 by("rs-original").textContent="Objective stop: "+original;
 if(id==="vp-migrate")by("rs-locked").textContent+=" · Original session cutoff unchanged.";
 if(data.through!==baseline.through||tape.length!==official.length){
  status.textContent="Stop study is not on the same published data as Performance. Comparison withheld until both are refreshed.";
  return;
 }
 const candidates=data.ids.map((key,i)=>({key,i,valid:tape.filter(row=>row[3][i]!==0).length,paired:tape.filter(row=>Array.isArray(row[3][i])).length})).filter(x=>id==="vp-migrate"||!["first-hour","developing-edge"].includes(x.key));
 const fallback=candidates.find(x=>x.key==="prior-edge"&&x.paired)?.key??candidates.find(x=>x.paired&&x.key!=="prior-extreme")?.key??"prior-edge";
 const retain=changeScope===scope?stop.value:fallback;changeScope=scope;
 options(stop,candidates.map(x=>[x.key,definitions[x.key][0]+(x.valid?"":" · no eligible history")]),retain);
 stop.disabled=false;
 const pick=candidates.find(x=>x.key===stop.value);if(!pick)return;
 const left=[],right=[];
 for(const row of tape){const alt=row[3][pick.i];if(Array.isArray(alt)){left.push([row[1],row[2]]);right.push(alt);}}
 const m0=stats(by("rs-before-stats"),left),m1=stats(by("rs-after-stats"),right);
 by("rs-stop-description").textContent=definitions[pick.key][1]+" Fixed at entry.";
 status.textContent="Matched comparison · "+num(left.length)+" of "+num(tape.length)+" original resolved entries · "+num(track.coverage.length)+" UTC sessions through "+data.through+".";
 by("rs-delta").textContent=left.length?"After vs Before: "+r(m1.mean-m0.mean)+" / trade · "+r(m1.dd-m0.dd)+" max drawdown. "+num(tape.length-pick.valid)+" without a valid protective stop; "+num(pick.valid-pick.paired)+" unresolved or ambiguous.":"No matched, resolved trades for this stop. Choose another objective level.";
 showMC(left,right,track.coverage,scope+":"+pick.key,token);
}
group.addEventListener("change",()=>{setupControls();render();});
setup.addEventListener("change",()=>{timeframes();render();});
frame.addEventListener("change",render);stop.addEventListener("change",render);asset.addEventListener("change",render);
tab.addEventListener("click",render);
new MutationObserver(()=>{if(!panel.hidden)render();else{seq++;currentWorker?.terminate();currentWorker=null;}}).observe(panel,{attributes:true,attributeFilter:["hidden"]});
setupControls();if(!panel.hidden)render();
})();
