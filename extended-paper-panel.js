(()=>{
"use strict";
const $=x=>document.getElementById(x),E=window.miscMonkExtendedPaper;
if(!E)return;
const pane=$("extended-forward-content"),status=$("extended-forward-status"),rows=$("extended-forward-rows"),more=$("extended-forward-more");
const mode=$("performance-playbook"),frame=$("performance-entry-timeframe"),asset=$("asset"),view=$("fa-forward-journal");
const asOf=t=>new Date(t*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false})+" IST";
const nowSec=()=>Date.now()/1000;
const fam=()=>mode.value==="Trend Continuation"?"trend":mode.value==="VWAP"?"vwap":mode.value==="Order Flow Reversal"?"reversal":null;
const tf=()=>frame.value==="original"?60:Number(frame.value);
const row=(cells)=>{const tr=document.createElement("tr");for(const x of cells){const td=document.createElement("td");td.textContent=x;tr.append(td);}rows.append(tr);};
let shown=25,keySeen="";
function paint(){
 const k=fam(),on=asset.value==="XAUTUSD"&&(k==="trend"||(tf()===60&&["vwap","reversal"].includes(k)));
 pane.hidden=!on;
 if(asset.value==="XAUTUSD"&&mode.value==="VWAP")$("vwap-forward-content").hidden=on;
 if(asset.value==="XAUTUSD"&&mode.value==="Order Flow Reversal")$("reversal-forward-content").hidden=on;
 if(!on||view.hidden)return;
 const sel=window.miscMonkForwardSelection?.(), key=sel?.key+":"+tf();
 if(key!==keySeen){shown=25;keySeen=key;}
 const p=E.get(),x=p?.tracks?.[key], available=E.status()!=="unverified"&&p?.available?.[k]&&nowSec()-p.playbookThrough[k]<=300;
 const s=x?E.stats(x.rows):null, title=available?"Verified through "+asOf(p.playbookThrough[k]):
  nowSec()<E.activation?"Starts "+asOf(E.activation):"Waiting for verified current and prior-session candles";
 const current=available?(x.open?"Paper open":x.pending?"Waiting for "+x.pending:"Flat"):"No current status inferred";
 status.textContent=title+" · "+current+(s?" · "+s.n+" closed · "+s.wins+" net-positive · $"+s.equity.toFixed(2)+" after modeled costs":"");
 if(p?.gaps?.some(g=>g.playbooks.includes(k)))status.textContent+=" · Data gaps not scored.";
 rows.replaceChildren();
 const journal=x?[...x.rows.map(q=>[q.signal,q]),...x.skip.map(q=>[q[0],q]),...(available&&x.open?[[x.open.signal,{...x.open,outcome:"Paper open"}]]:[])]:[];
 journal.sort((a,b)=>b[0]-a[0]);
 const show=v=>Number.isFinite(v)?v.toFixed(2):"—";
 for(const [start,e] of journal.slice(0,shown)){
  if(Array.isArray(e))row([asOf(start),"—","—",asOf(e[1]),"Skip · "+e[2],"—"]);
  else row([asOf(start),e.trigger+" · "+asOf(e.entryAt),[e.entry,e.stop,e.target].map(show).join(" / "),e.exitAt?asOf(e.exitAt):"—",e.outcome+(e.amb?" · both touched":""),show(e.netR)]);
 }
 if(!journal.length)row(["—","—","—","—","No paper decisions in this selection","—"]);
 more.hidden=journal.length<=shown;
}
function sync(){paint();if(!pane.hidden&&!view.hidden)E.refresh();}
function overview(){if(asset.value==="XAUTUSD"&&!$("panel-overview").hidden)E.refresh();}
$("fa-forward-toggle").addEventListener("click",sync);
frame.addEventListener("change",sync);mode.addEventListener("change",sync);asset.addEventListener("change",sync);
for(const type of ["miscmonk:paper-selection","miscmonk:vwap-selection","miscmonk:reversal-selection"])document.addEventListener(type,sync);
document.addEventListener("miscmonk:extended-paper",paint);
more.addEventListener("click",()=>{shown+=25;paint();});
sync();if(new URLSearchParams(location.search).get("paper")!=="forward-reader"){overview();setInterval(overview,30000);}
})();