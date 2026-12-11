(()=>{
"use strict";
const $=id=>document.getElementById(id),asset=$("asset"),play=$("performance-playbook"),box=$("delta-event-logs"),
 picker=$("delta-log-event"),timing=$("delta-log-timeframe"),windowDays=$("delta-log-window"),tbody=$("delta-event-log-rows"),status=$("delta-event-log-scope");
const ASSETS=["BTCUSD","ETHUSD","SOLUSD"],families={"Failed Auction":"failed","VWAP":"vwap","Order Flow Reversal":"reversal","Trend Continuation":"trend"},cache=new Map(),working=new Map();
let fail="",limit=25,view="history",lastKey="";
const key=()=>asset.value+":"+families[play.value],show=t=>new Date(t*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
const number=n=>Number.isFinite(n)?n.toLocaleString("en-IN",{maximumFractionDigits:6}):"—";
const usd=t=>new Date(t*1000).toISOString().slice(0,10);
function cell(values){const tr=document.createElement("tr");for(const x of values){const td=document.createElement("td");td.textContent=x;tr.append(td);}tbody.append(tr);}
async function ensure(sym,fam){
 const k=sym+":"+fam;
 if(!ASSETS.includes(sym)||!fam||cache.has(k)||working.has(k))return;
 fail="";const p=(async()=>{
  const r=await fetch("crypto-"+sym+"-"+fam+".txt");if(!r.ok)throw Error("archive");
  const o=await new Response(new Blob([Uint8Array.from(atob((await r.text()).trim()),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if(o.version!==1||o.symbol!==sym||o.playbook!==fam||!Array.isArray(o.fields)||!Array.isArray(o.specs))throw Error("schema");
  cache.set(k,o);
  document.dispatchEvent(new Event("miscmonk:crypto-history"));
 })();working.set(k,p);
 try{await p;}catch(_){if(k===key())fail="Historical event tape unavailable.";}
 finally{working.delete(k);paint();}
}
function paint(){
 const sym=asset.value,f=families[play.value],target=key(),on=ASSETS.includes(sym)&&!!f;
 box.hidden=!on;
 if(on)$("performance-scope").textContent="Use the asset-specific event and timeframe filters below. Performance stats are unchanged.";

 if(!on)return;
 const a=cache.get(target);tbody.replaceChildren();
 if(!a){status.textContent=fail||"Loading the asset’s historical event tape…";return;}
 if(lastKey!==target){
  const prev=picker.value;picker.replaceChildren(...a.specs.map(x=>new Option(x.label,x.id)));
  if(a.specs.some(x=>x.id===prev))picker.value=prev;
  timing.value="60";timing.options[0].textContent=f==="failed"?"1H / original event fill":"1H candle close";limit=25;lastKey=target;
 }
 const fwd=view==="forward",d=Number(windowDays.value),start=a.end-d*86400,tag=picker.value+":"+timing.value;
 const raw=a.tapes[tag],included=t=>t>=start&&t<a.end;
 const cap=window.miscMonkCryptoForward,forward=cap?.get(sym,f),publication=cap?.status(sym,f)??"unverified";
 const age=Date.now()/1000-forward?.verifiedThrough;
 const verified=age>=0&&age<=300&&["ready","partial"].includes(publication);
 const track=verified?forward?.tapes?.[tag]:null;
 $("delta-log-show-history").setAttribute("aria-pressed",String(!fwd));$("delta-log-show-forward").setAttribute("aria-pressed",String(fwd));
 if(fwd){
  status.textContent=verified?"Forward journal verified through "+show(forward.verifiedThrough)+" IST."+(publication==="partial"?" Earlier data gaps excluded.":"")+" Price-only, no live orders or alerts.":cap&&Date.now()/1000<cap.activation?"Forward journal starts "+show(cap.activation)+" IST.":"Awaiting verified forward candles for this asset.";
 }else status.textContent=usd(start)+" through "+usd(a.end-86400)+" UTC · "+a.usable.filter(included).length+"/"+d+" eligible sessions · "+(raw?.rows?.filter(x=>included(x[0])).length||0)+" closed paper trades. Net R uses this asset’s modeled fees and slippage. No USD sizing applied.";
 const fills=fwd?(track?.rows??[]):(raw?.rows??[]).filter(x=>included(x[0])).map(x=>Object.fromEntries(a.fields.map((k,i)=>[k,x[i]])));
 const skips=fwd?(track?.skip??[]):(raw?.skip??[]).filter(x=>included(x[0]));
 const rows=[...fills.map(r=>[r.signal,r]),...skips.map(r=>[r[0],r])];
 if(fwd&&track?.open)rows.push([track.open.signal,{...track.open,outcome:"open"}]);
 rows.sort((p,q)=>q[0]-p[0]);
 const label={target:"Target first",stop:"Stop first","session cutoff":"Session cutoff",open:"Paper open"};
 for(const [t,r] of rows.slice(0,limit)){
  if(Array.isArray(r))cell([show(t),"—","—",show(r[1]),"Skip · "+r[2],"—"]);
  else cell([show(t),r.trigger+" · "+show(r.entryAt),[r.entry,r.stop,r.target].map(number).join(" / "),r.exitAt?show(r.exitAt):"—",(label[r.outcome]??r.outcome)+(r.amb?" · same candle":""),number(r.netR)]);
 }
 if(!rows.length&&(!fwd||verified))cell(["—","—","—","—","No recorded decisions for this selection","—"]);
 $("delta-log-more").hidden=rows.length<=limit;
}
function sync(){
 paint();
 if(ASSETS.includes(asset.value)&&families[play.value]){
   ensure(asset.value,families[play.value]);
   if(view==="forward")window.miscMonkCryptoForward?.refresh(asset.value,families[play.value]);
 }
}
for(const x of [picker,timing,windowDays])x.addEventListener("change",()=>{limit=25;paint();});
for(const [id,v] of [["delta-log-show-history","history"],["delta-log-show-forward","forward"]])$(id).addEventListener("click",()=>{view=v;limit=25;sync();});
$("delta-log-more").addEventListener("click",()=>{limit+=25;paint();});
asset.addEventListener("change",()=>{view="history";sync();});play.addEventListener("change",()=>{view="history";sync();});document.addEventListener("miscmonk:crypto-forward",paint);
window.miscMonkCryptoHistory={ensure,read:(sym,fam)=>cache.get(sym+":"+fam)};
const params=new URLSearchParams(location.search);
if(params.get("study")==="delta-logs"){
 $("tab-performance").click();asset.value=ASSETS.includes(params.get("asset"))?params.get("asset"):"BTCUSD";asset.dispatchEvent(new Event("change",{bubbles:true}));
 play.value=Object.hasOwn(families,params.get("playbook"))?params.get("playbook"):"VWAP";play.dispatchEvent(new Event("change",{bubbles:true}));
}
sync();setInterval(()=>{if(view==="forward"&&!box.hidden&&!$("panel-performance").hidden)sync();},20000);
})();