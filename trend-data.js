(()=>{
"use strict";
const specs=[
 {id:"tc-pdh-long",label:"PDH breakout → retest · Long",mode:"prior",side:1},
 {id:"tc-pdl-short",label:"PDL breakdown → retest · Short",mode:"prior",side:-1},
 {id:"tc-vah-long",label:"VAH acceptance → retest · Long",mode:"value",side:1},
 {id:"tc-val-short",label:"VAL acceptance → retest · Short",mode:"value",side:-1}
];
let history=null,busy=false,failed=false;
window.miscMonkTrend={
 specs,failed:()=>failed,
 coverage(a,b){return history?.usable.filter(t=>t>=a&&t<b).length;},
 read(id,frame,a,b){
  const t=history?.tapes[id+":"+frame], inRange=x=>x[0]>=a&&x[0]<b;
  return t?{rows:t.rows.filter(inRange).map(x=>Object.fromEntries(history.fields.map((k,j)=>[k,x[j]]))),skip:t.skip.filter(inRange)}:null;
 }
};
const active=()=>document.getElementById("performance-playbook").value==="Trend Continuation"&&document.getElementById("asset").value==="XAUTUSD";
async function load(){
 if(!active()||history||busy)return;
 busy=true;failed=false;
 try{
  const res=await fetch(new URL("trend-archive.json",document.baseURI));if(!res.ok)throw Error("archive missing");
  const a=await res.json();
  if(a.version!==1||a.symbol!=="XAUTUSD"||specs.some(s=>[1,2,3,5,15].some(f=>!a.tapes[s.id+":"+f])))throw Error("archive schema");
  history=a;document.getElementById("fa-trend-export").disabled=!window.miscMonkHourlyClose?.dataset("Trend Continuation");
 }catch(_){failed=true;}finally{busy=false;document.dispatchEvent(new Event("miscmonk:trend-history"));}
}
document.addEventListener("DOMContentLoaded",()=>{
 const p=document.getElementById("performance-playbook"), a=document.getElementById("asset");

 const button=document.getElementById("fa-trend-export");
 button.disabled=true;
 const sync=()=>{button.hidden=!active();if(active())window.miscMonkHourlyClose?.ensure();load();};
 document.addEventListener("miscmonk:hourly-history",()=>{button.disabled=!history||!window.miscMonkHourlyClose?.dataset("Trend Continuation");});
 button.addEventListener("click",()=>{
  if(!history||!active())return;
  const output=[["symbol","event","entry_timeframe_minutes","decision","setup_utc","entry_utc","exit_or_skip_utc","trigger","entry","stop","target","exit","outcome","both_touched","net_r"]];
  const ts=t=>new Date(t*1000).toISOString();
  const rows=[];
  const h1=window.miscMonkHourlyClose?.dataset("Trend Continuation");if(!h1)return;
  for(const archive of [history,h1])for(const [key,data] of Object.entries(archive.tapes)){
   const [id,n]=key.split(":"),spec=specs.find(x=>x.id===id);if(!spec)continue;
   for(const rec of data.rows){const v=Object.fromEntries(archive.fields.map((x,i)=>[x,rec[i]]));
    rows.push([v.signal,[history.symbol,spec.label,n,"filled",ts(v.signal),ts(v.entryAt),ts(v.exitAt),v.trigger,v.entry,v.stop,v.target,v.exit,v.outcome,v.amb,v.netR]]);}
   for(const [signal,at,reason] of data.skip)rows.push([signal,[history.symbol,spec.label,n,"skipped",ts(signal),"",ts(at),"","","","","",reason,"",""]]);
  }
  for(const [,v] of rows.sort((a,b)=>b[0]-a[0]))output.push(v);
  const csv=output.map(row=>row.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(",")).join("\r\n")+"\r\n";
  const link=document.createElement("a"),url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  link.href=url;link.download="MiscMonk-Trend-Continuation-XAUTUSD.csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 p.addEventListener("change",sync);a.addEventListener("change",sync);
 if(new URLSearchParams(location.search).get("study")==="trend"){
  document.getElementById("tab-performance")?.click();p.value="Trend Continuation";p.dispatchEvent(new Event("change",{bubbles:true}));
  requestAnimationFrame(()=>{if(active()&&document.getElementById("fa-paper-log").hidden)document.getElementById("fa-log-toggle").click();});
 }
 sync();
});
})();