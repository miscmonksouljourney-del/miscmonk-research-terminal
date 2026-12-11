(()=>{
"use strict";
let data=null,busy=false,bad=false;
const map={"VWAP":"vwap","Order Flow Reversal":"reversal","Trend Continuation":"trend"};
window.miscMonkHourlyClose={
 ensure(){
  if(busy||data||bad)return;
  busy=true;
  fetch(new URL("hourly-close-archive.txt",document.baseURI)).then(r=>{if(!r.ok)throw Error("archive");return r.text();}).then(s=>{
   const bytes=Uint8Array.from(atob(s.trim()),x=>x.charCodeAt(0));
   return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  }).then(o=>{
   if(o.version!==1||o.symbol!=="XAUTUSD"||Object.values(map).some(k=>!o.playbooks[k]))throw Error("schema");
   data=o;
  }).catch(()=>{bad=true;}).finally(()=>{busy=false;document.dispatchEvent(new Event("miscmonk:hourly-history"));});
 },
 dataset(name){const p=data?.playbooks[map[name]];return p?{fields:data.fields,symbol:data.symbol,tapes:p.tapes}:null;},
 slot(name){
  return {failed:()=>bad,coverage:(a,b)=>data?.playbooks[map[name]]?.usable.filter(t=>t>=a&&t<b).length,
   read(id,frame,a,b){
    const t=data?.playbooks[map[name]]?.tapes[id+":"+frame],inside=x=>x[0]>=a&&x[0]<b;
    return t?{rows:t.rows.filter(inside).map(x=>Object.fromEntries(data.fields.map((k,i)=>[k,x[i]]))),skip:t.skip.filter(inside)}:null;
   }
  };
 }
};
})();