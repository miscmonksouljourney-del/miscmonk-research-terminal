(()=>{
"use strict";
const specs=[
 {id:"rv-wick-long",label:"PDL wick sweep → POC · Long",mode:"wick",side:1},
 {id:"rv-wick-short",label:"PDH wick sweep → POC · Short",mode:"wick",side:-1},
 {id:"rv-close-long",label:"PDL 1H close outside → reclaim → POC · Long",mode:"close",side:1},
 {id:"rv-close-short",label:"PDH 1H close outside → reclaim → POC · Short",mode:"close",side:-1},
 {id:"rv-retest-long",label:"Failed PDL breakdown → retest → POC · Long",mode:"retest",side:1},
 {id:"rv-retest-short",label:"Failed PDH breakout → retest → POC · Short",mode:"retest",side:-1}
];
let history=null,busy=false,failed=false;
window.miscMonkReversal={
 specs,failed:()=>failed,
 coverage(a,b){return history?.usable.filter(t=>t>=a&&t<b).length;},
 read(id,frame,a,b){
  const t=history?.tapes[id+":"+frame], inRange=x=>x[0]>=a&&x[0]<b;
  return t?{rows:t.rows.filter(inRange).map(x=>Object.fromEntries(history.fields.map((k,j)=>[k,x[j]]))),skip:t.skip.filter(inRange)}:null;
 }
};
const active=()=>document.getElementById("performance-playbook").value==="Order Flow Reversal"&&document.getElementById("asset").value==="XAUTUSD";
async function load(){
 if(!active()||history||busy)return;
 busy=true;failed=false;
 try{
  const res=await fetch(new URL("reversal-archive.txt",document.baseURI));if(!res.ok)throw Error("archive missing");
  const bytes=Uint8Array.from(atob((await res.text()).trim()),c=>c.charCodeAt(0));
  const a=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if(a.version!==1||a.symbol!=="XAUTUSD"||specs.some(s=>[1,2,3,5,15].some(f=>!a.tapes[s.id+":"+f])))throw Error("archive schema");
  history=a;
 }catch(_){failed=true;}finally{busy=false;document.dispatchEvent(new Event("miscmonk:reversal-history"));}
}
document.addEventListener("DOMContentLoaded",()=>{
 const p=document.getElementById("performance-playbook"), a=document.getElementById("asset");
 p.addEventListener("change",load);a.addEventListener("change",load);
 if(new URLSearchParams(location.search).get("study")==="reversal"){
  document.getElementById("tab-performance")?.click();p.value="Order Flow Reversal";p.dispatchEvent(new Event("change",{bubbles:true}));
 }
 load();
});
})();