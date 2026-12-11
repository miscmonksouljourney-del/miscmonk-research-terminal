/* Read-only market data; no account, alert, or execution clients. */
(()=>{
"use strict";
const M=MMExtendedPaper,{DAY,activation,playbooks}=M;
const origin=Math.floor(activation/DAY)*DAY;
const readers=new URLSearchParams(location.search).get("paper")==="forward-reader";
const completeRaw=new Map(), completeScores=new Map(), profiles=new Map(), inflight=new Map();
const keys=Object.values(playbooks).flat();
let status="unverified",lastError="",data=null,busy=false,attempted=0;
const get=()=>data;
const asNumber=x=>x==null||x===""?NaN:Number(x);
function publish(){
 let el=document.getElementById("extended-paper-snapshot");
 if(!el&&readers&&document.body){
  el=document.createElement("pre");el.id="extended-paper-snapshot";document.body.append(el);
 }
 if(el){
  if(readers)el.hidden=false;
  el.dataset.status=status;
  el.textContent=JSON.stringify(data??{schema:1,version:1,symbol:"XAUTUSD",activation,verifiedThrough:null,playbooks,tracks:{},gaps:[],available:{}});
 }
 document.dispatchEvent(new CustomEvent("miscmonk:extended-paper",{detail:{status,error:lastError,data}}));
}
async function candles(d,end){
 if(end===d+DAY&&completeRaw.has(d))return completeRaw.get(d);
 const key=d+":"+end;
 if(inflight.has(key))return inflight.get(key);
 const task=(async()=>{
  const q=new URLSearchParams({symbol:"XAUTUSD",resolution:"1m",start:d,end:end-1});
  const res=await fetch("https://api.india.delta.exchange/v2/history/candles?"+q,{cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error("Candle request failed");
  const raw=await res.json();if(!raw.success||!Array.isArray(raw.result))throw Error("Missing candle tape");
  const b=raw.result.map(x=>({t:asNumber(x.time),o:asNumber(x.open),h:asNumber(x.high),l:asNumber(x.low),c:asNumber(x.close),volume:asNumber(x.volume)}))
   .filter(x=>x.t>=d&&x.t<end).sort((a,b)=>a.t-b.t);
  if(!M.verify(b,d,(end-d)/60))throw Error("Incomplete candle tape");
  if(end===d+DAY)completeRaw.set(d,b);
  return b;
 })();
 inflight.set(key,task);
 try{return await task;}finally{inflight.delete(key);}
}
async function previous(d){
 if(profiles.has(d))return profiles.get(d);
 const b=await candles(d,d+DAY),p=M.profile(b,d);profiles.set(d,p);return p;
}
async function compute(d,end){
 if(end===d+DAY&&completeScores.has(d))return completeScores.get(d);
 const [b,p]=await Promise.allSettled([candles(d,end),previous(d-DAY)]);
 if(b.status!=="fulfilled")throw Error("Session candles unavailable");
 const result=M.day(b.value,p.status==="fulfilled"?p.value:null);
 if(end===d+DAY&&p.status==="fulfilled")completeScores.set(d,result);
 return result;
}
async function refresh(){
 const cut=Math.floor((Date.now()/1000-6)/60)*60;
 if(cut<activation||busy||attempted===cut)return data;
 attempted=cut;busy=true;
 try{
  const tracks=Object.fromEntries(keys.map(k=>[k,{rows:[],skip:[],open:null,pending:null}])),gaps=[],days=[];
  const available={vwap:false,reversal:false,trend:false},playbookThrough={vwap:null,reversal:null,trend:null};
  for(let d=origin;d<cut;d+=DAY)days.push(d);
  for(let i=0;i<days.length;i+=3){
   const page=days.slice(i,i+3),batch=await Promise.allSettled(page.map(d=>compute(d,Math.min(d+DAY,cut))));
   for(let j=0;j<batch.length;j++){
    const p=batch[j],d=page[j],end=Math.min(d+DAY,cut);
    const missing=[];
    for(const k of Object.keys(playbooks)){
     const family=p.status==="fulfilled"?p.value[k]:null;
     if(!family){missing.push(k);continue;}
     playbookThrough[k]=end;
     if(end===cut)available[k]=true;
     for(const [track,t] of Object.entries(family)){
      tracks[track].rows.push(...t.rows);
      tracks[track].skip.push(...t.skip);
      tracks[track].open=t.open??null;
      tracks[track].pending=t.pending??null;
     }
    }
    if(missing.length)gaps.push({day:d,playbooks:missing});
   }
  }
  if(!Object.values(available).some(Boolean))throw Error("Current session unavailable");
  lastError="";status=gaps.length?"partial":"ready";
  data={schema:1,version:1,symbol:"XAUTUSD",activation,verifiedThrough:cut,playbookThrough,available,gaps,playbooks,tracks};
 }catch(_){status="unverified";lastError="Forward candles unverified";}
 finally{busy=false;publish();}
 return data;
}
window.miscMonkExtendedPaper={activation,playbooks,get,refresh,stats:M.stats,status:()=>status,error:()=>lastError};
function enabled(){
 if(readers)return true;
 if(document.getElementById("asset")?.value!=="XAUTUSD")return false;
 if(!document.getElementById("panel-overview")?.hidden)return true;
 if(document.getElementById("panel-performance")?.hidden||document.getElementById("fa-forward-journal")?.hidden)return false;
 const play=document.getElementById("performance-playbook")?.value, frame=document.getElementById("performance-entry-timeframe")?.value;
 return play==="Trend Continuation"||(frame==="original"&&["Order Flow Reversal","VWAP"].includes(play));
}
function init(){
 publish();
 if(enabled())refresh();
 const request=()=>{if(enabled())refresh();};
 document.getElementById("asset")?.addEventListener("change",request);
 document.getElementById("tab-overview")?.addEventListener("click",request);
 setInterval(request,20000);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();