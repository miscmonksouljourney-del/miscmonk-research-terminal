(()=>{
"use strict";
const $=id=>document.getElementById(id), asset=$("asset"),play=$("performance-playbook"), forwardPanel=$("fa-forward-journal");
const ASSETS=["BTCUSD","ETHUSD","SOLUSD"],families={"Failed Auction":"failed","VWAP":"vwap","Order Flow Reversal":"reversal","Trend Continuation":"trend"},cache=new Map(),working=new Map(),fail=new Set();
let lastKey="",limit=25;
const key=(s,f)=>s+":"+f,show=t=>new Date(t*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
const number=n=>Number.isFinite(n)?n.toLocaleString("en-IN",{maximumFractionDigits:6}):"—";
async function ensure(sym,fam){
 const k=key(sym,fam);
 if(!ASSETS.includes(sym)||!fam||cache.has(k)||working.has(k)||fail.has(k))return;
 const p=(async()=>{
  const r=await fetch("crypto-"+sym+"-"+fam+".txt");if(!r.ok)throw Error("archive");
  const o=await new Response(new Blob([Uint8Array.from(atob((await r.text()).trim()),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if(o.version!==1||o.symbol!==sym||o.playbook!==fam||!Array.isArray(o.fields)||!Array.isArray(o.specs))throw Error("schema");
  cache.set(k,o);
 })();working.set(k,p);
 try{await p;}catch(_){fail.add(k);}
 finally{working.delete(k);document.dispatchEvent(new CustomEvent("miscmonk:crypto-history",{detail:{sym,fam}}));}
}
function adapter(sym,fam){
 const k=key(sym,fam);
 return {
  failed:()=>fail.has(k),
  coverage(a,b){return cache.get(k)?.usable.filter(t=>t>=a&&t<b).length;},
  read(id,frame,a,b){
   const d=cache.get(k),t=d?.tapes?.[id+":"+frame],inside=x=>x[0]>=a&&x[0]<b;
   return t?{rows:t.rows.filter(inside).map(x=>Object.fromEntries(d.fields.map((n,i)=>[n,x[i]]))),skip:t.skip.filter(inside)}:null;
  }
 };
}
window.miscMonkCryptoHistory={ensure,adapter,read:(sym,fam)=>cache.get(key(sym,fam))};
function cell(values){
 const tr=document.createElement("tr");for(const x of values){const td=document.createElement("td");td.textContent=x;tr.append(td);}$("delta-forward-rows").append(tr);
}
function paint(){
 const sel=window.miscMonkCryptoSelection?.();
 if(!sel?.family||forwardPanel.hidden)return;
 const {symbol,family,frame,key:event}=sel, cap=window.miscMonkCryptoForward, checked=cap?.get(symbol,family),st=cap?.status(symbol,family);
 const age=Date.now()/1000-checked?.verifiedThrough;
 const valid=["ready","partial"].includes(st)&&age>=0&&age<=300;
 const k=event+":"+frame, fullKey=symbol+":"+family+":"+k;
 let track=valid?checked?.tapes?.[k]:null;
 if(valid&&family==="failed"&&event==="fa-base-all"){
  const pair=["long","short"].map(s=>checked?.tapes?.["fa-base-"+s+":"+frame]).filter(Boolean);
  if(pair.length===2)track={rows:pair.flatMap(v=>v.rows??[]),
   skip:[...new Map(pair.flatMap(v=>v.skip??[]).map(r=>[JSON.stringify(r),r])).values()],
   open:pair.find(v=>v.open)?.open,pending:pair.find(v=>v.pending)?.pending};
 }
 if(lastKey!==fullKey){limit=25;lastKey=fullKey;}
 $("delta-forward-status").textContent=valid?"Verified through "+show(checked.verifiedThrough)+" IST · "+(track?.open?"Paper open":track?.pending?"Waiting for "+track.pending:"No open paper position")+(st==="partial"?" · Earlier data gaps excluded.":"."):cap&&Date.now()/1000<cap.activation?"Forward journal starts "+show(cap.activation)+" IST.":"Current forward candles unverified. No current status inferred.";
 $("delta-forward-rows").replaceChildren();
 const rows=[...(track?.rows??[]).map(r=>[r.signal,r]),...(track?.skip??[]).map(r=>[r[0],r])];
 if(valid&&track?.open)rows.push([track.open.signal,{...track.open,outcome:"open"}]);
 rows.sort((a,b)=>b[0]-a[0]);
 const labels={target:"Target first",stop:"Stop first","session cutoff":"Session cutoff",open:"Paper open"};
 for(const [t,r] of rows.slice(0,limit)){
  if(Array.isArray(r))cell([show(t),"—","—",show(r[1]),"Skip · "+r[2],"—"]);
  else cell([show(t),r.trigger+" · "+show(r.entryAt),[r.entry,r.stop,r.target].map(number).join(" / "),r.exitAt?show(r.exitAt):"—",(labels[r.outcome]??r.outcome)+(r.amb?" · same candle":""),number(r.netR)]);
 }
 if(valid&&!rows.length)cell(["—","—","—","—","No recorded paper decisions for this selection","—"]);
 $("delta-forward-more").hidden=rows.length<=limit;
}
function sync(){
 const sel=window.miscMonkCryptoSelection?.();
 if(!sel?.family)return;
 ensure(sel.symbol,sel.family);
 if(!forwardPanel.hidden)window.miscMonkCryptoForward?.refresh(sel.symbol,sel.family);
 paint();
}
asset.addEventListener("change",sync);play.addEventListener("change",sync);
document.addEventListener("miscmonk:crypto-selection",sync);document.addEventListener("miscmonk:crypto-forward",paint);
$("fa-forward-toggle").addEventListener("click",sync);
$("delta-forward-more").addEventListener("click",()=>{limit+=25;paint();});
const params=new URLSearchParams(location.search);
if(params.get("study")==="delta-logs"){
 $("tab-performance").click();asset.value=ASSETS.includes(params.get("asset"))?params.get("asset"):"BTCUSD";asset.dispatchEvent(new Event("change",{bubbles:true}));
 play.value=Object.hasOwn(families,params.get("playbook"))?params.get("playbook"):"VWAP";play.dispatchEvent(new Event("change",{bubbles:true}));
 requestAnimationFrame(()=>{if(window.miscMonkCryptoSelection?.()?.family&&$("fa-paper-log").hidden)$("fa-log-toggle").click();});
}
sync();setInterval(()=>{if(!forwardPanel.hidden&&!$("panel-performance").hidden)sync();},20000);
})();