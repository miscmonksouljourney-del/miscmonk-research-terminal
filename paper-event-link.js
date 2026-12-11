(()=>{
"use strict";
const $=id=>document.getElementById(id), asset=$("asset"),note=$("shared-paper-event-narrative"),stats=$("shared-paper-event-stats");
if(!note||!stats)return;
const historical=new Map(),loading=new Map(),tags={target:"target reached",stop:"stopped","session cutoff":"closed at cutoff",open:"open in paper"};
const labelAt=t=>new Date(t*1000).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hour12:false})+" IST";
const frameLabel=f=>f===0?"original fill rule":f===60?"1H candle close":f+"m BOS/CHoCH";
const archives={vwap:"vwap-archive.txt",reversal:"reversal-archive.txt",trend:"trend-archive.json",hourly:"hourly-close-archive.txt"};
const families={failed:"Failed Auction",vwap:"VWAP",reversal:"Order Flow Reversal",trend:"Trend Continuation",fa:"Failed Auction"};
async function getArchive(k){
 if(historical.has(k)||loading.has(k))return;
 const p=(async()=>{const u=archives[k];if(!u)return;
 const r=await fetch(u);if(!r.ok)throw Error("archive unavailable");
 const data=u.endsWith(".json")?await r.json():await new Response(new Blob([Uint8Array.from(atob((await r.text()).trim()),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
 if(data.version!==1)throw Error("archive format");historical.set(k,data);})();
 loading.set(k,p);
 try{await p;paint();}catch(_){}
}
function evidence(e){
 if(e.type==="fa")return window.miscMonkOriginalEventEvidence?.(e.id,e.frame,200)??null;
 const k=e.frame===60?"hourly":e.type;
 const a=historical.get(k);if(!a){getArchive(k);return null;}
 const tape=(k==="hourly"?a.playbooks[e.type]:a)?.tapes?.[e.id+":"+e.frame];
 if(!tape||!Array.isArray(a.fields))return null;
 const c=a.fields.indexOf("outcome"),net=a.fields.indexOf("netR");
 if(c<0||net<0)return null;
 return {closed:tape.rows.length,target:tape.rows.filter(r=>r[c]==="target").length,positive:tape.rows.filter(r=>r[net]>0).length};
}
function snapshot(id,now){
 const el=$(id);if(!el||!["ready","partial"].includes(el.dataset.status))return null;
 try{
 const p=JSON.parse(el.textContent),t=p.verifiedThrough;
 if(p.symbol!=="XAUTUSD"||!Number.isFinite(t)||t>now||now-t>300)return null;
 if((p.gaps??[]).some(x=>(typeof x==="number"?x:x.day)===Math.floor(t/86400)*86400))return null;
 return p;
 }catch(_){return null;}
}
function paint(){
 const now=Date.now()/1000;
 if(!["BTCUSD","ETHUSD","SOLUSD","XAUTUSD"].includes(asset.value)){note.textContent="";stats.textContent="";return;}

 if(asset.value!=="XAUTUSD"){
  const sym=asset.value,cap=window.miscMonkCryptoForward,hist=window.miscMonkCryptoHistory,recent=[];
  for(const family of ["failed","vwap","reversal","trend"]){
   if(!["ready","partial"].includes(cap?.status(sym,family)))continue;
   const p=cap.get(sym,family);
   if(!p||!Number.isFinite(p.verifiedThrough)||p.verifiedThrough>now||now-p.verifiedThrough>300)continue;
   for(const [k,x] of Object.entries(p.tapes)){
    const candidate=x.open?{...x.open,outcome:"open"}:x.rows?.at(-1);
    if(!candidate||!Number.isFinite(candidate.entryAt)||candidate.entryAt>p.verifiedThrough||candidate.entryAt<now-3600)continue;
    recent.push({k,family,candidate});
   }
  }
  recent.sort((a,b)=>b.candidate.entryAt-a.candidate.entryAt||a.k.localeCompare(b.k));
  const e=recent[0];
  if(!e){note.textContent="";stats.textContent="No verified recent trade-journal fill to match. Historical auction observations above are price-event rates, not trade wins.";return;}
  const a=hist?.read(sym,e.family);if(!a)hist?.ensure(sym,e.family);
  const [id,f]=e.k.split(":"),name=a?.specs?.find(x=>x.id===id)?.label??id;
  const lines=a?.tapes?.[e.k]?.rows??[],out=a?.fields?.indexOf("outcome"),net=a?.fields?.indexOf("netR");
  const match=lines.length&&out>=0&&net>=0?lines.filter(x=>x[out]==="target").length+"/"+lines.length+" target first; "+lines.filter(x=>x[net]>0).length+"/"+lines.length+" positive net R in the matching 200D backtest.":"No matched historical trade rate available yet.";
  const text=families[e.family]+" → "+name+" · "+(e.family==="failed"&&+f===60?"original event fill":frameLabel(+f))+" at "+labelAt(e.candidate.entryAt)+" ("+(tags[e.candidate.outcome]??e.candidate.outcome)+"). "+match;
  note.textContent="Paper journal: "+text;stats.textContent=text+" Separate from the live setup recommendation.";return;
 }
 const found=[];
 function add(type,id,frame,name,r,snap){
  const t=r.entryAt??r.signal;
  if(!Number.isFinite(t)||t>snap.verifiedThrough||t<now-3600||!["open","target","stop","session cutoff"].includes(r.outcome))return;
  found.push({type,id,frame,name,t,outcome:r.outcome});
 }
 function tape(type, k,r,p){
  const [id,f]=k.split(":"),frame=Number(f);
  const specs=type==="vwap"&&typeof MMVwap!=="undefined"?MMVwap.specs:type==="reversal"?window.miscMonkReversal?.specs:window.miscMonkTrend?.specs;
  const spec=specs?.find(x=>x.id===id);
  if(!spec||![1,2,3,5,15,60].includes(frame)||!r)return;
  if(r.open)add(type,id,frame,spec.label,{...r.open,outcome:"open"},p);
  for(const row of (r.rows??[]).slice(-10))add(type,id,frame,spec.label,row,p);
 }
 for(const [dom,type,field] of [["vwap-paper-snapshot","vwap","tapes"],["reversal-paper-snapshot","reversal","tracks"]]){
  const p=snapshot(dom,now);if(!p)continue;for(const [k,r] of Object.entries(p[field]??{}))tape(type,k,r,p);
 }
 const more=snapshot("extended-paper-snapshot",now);
 if(more)for(const [type,keys] of Object.entries(more.playbooks??{}))
  if(["vwap","reversal","trend"].includes(type)&&more.available?.[type]&&Array.isArray(keys))for(const k of keys)tape(type,k,more.tracks?.[k],more);
 const fa=snapshot("fa-paper-snapshot",now);
 if(fa?.playbook==="FA-POC-v2"){
  const id=(track,side)=>(track==="base"?"":track==="rotation"?"rotate-":track+"-")+(side===1?"long":"short");
  const name=(track,side)=>track==="base"?(side===1?"VAL → POC":"VAH → POC"):track==="rotation"?(side===1?"VAL → VAH":"VAH → VAL"):(side===1?"VAH → POC → VAH":"VAL → POC → VAL")+(track==="retest"?" · POC retest":" · 1H close");
  for(const [track,rows] of Object.entries(fa.forward??{}))if(["base","close","retest","rotation"].includes(track))for(const r of rows)
   if(r.side===1||r.side===-1)if(r.leg===(track==="close"||track==="retest"?2:1))add("fa",id(track,r.side),0,name(track,r.side),r,fa);
  for(const [k,v] of Object.entries(fa.structureStudy?.tracks??{})){
   const [track,f]=k.split(":");
   for(const r of v.rows??[])if(r.side===1||r.side===-1)add("fa",id(track,r.side),Number(f),name(track,r.side),{...r,outcome:r.outcome??r.key},fa);
  }
 }
 found.sort((a,b)=>b.t-a.t||Number(b.outcome==="open")-Number(a.outcome==="open")||Math.abs(a.frame-2)-Math.abs(b.frame-2)||a.id.localeCompare(b.id));
 const e=found[0];
 if(!e){
  note.textContent="";
  stats.textContent="No verified paper fill in the last hour to link to a trade backtest. Follow-through above describes price events, not win rates.";
  return;
 }
 const s=evidence(e),who=families[e.type]+" → "+e.name+" · "+frameLabel(e.frame),record=who+" at "+labelAt(e.t)+" ("+tags[e.outcome]+").";
 const desc=s&&s.closed?s.target+"/"+s.closed+" target first"+(s.positive!=null?"; "+s.positive+"/"+s.closed+" positive after modeled costs":"")+" in the matching 200D backtest.":"No scored matching 200D results available yet.";
 note.textContent="Paper journal: "+record+" "+desc;
 stats.textContent=record+" "+desc+" Separate from the live setup recommendation.";
}
function attach(){
 for(const id of ["fa-paper-snapshot","vwap-paper-snapshot","reversal-paper-snapshot","extended-paper-snapshot"]){const x=$(id);if(x)new MutationObserver(paint).observe(x,{childList:true,subtree:true,attributes:true,attributeFilter:["data-status"]});}
}
asset.addEventListener("change",paint);document.addEventListener("miscmonk:extended-paper",paint);document.addEventListener("miscmonk:crypto-forward",paint);
attach();paint();setInterval(paint,30000);
})();