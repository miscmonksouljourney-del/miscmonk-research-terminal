/* Reviewed VWAP replay loader. Never falls back to legacy results. */
(()=> {
"use strict";
const baseIds=MMVwap.reviewedSpecs.map(x=>x.id), extraIds=MMVwapContinuation.reviewedSpecs.map(x=>x.id),ids=[...baseIds,...extraIds];
const extra=id=>extraIds.includes(id);
const continuations=new Map(),extraLoading=new Set(),extraFailures=new Map();
function ensureContinuation(symbol){
  if(!assets.has(symbol)||continuations.has(symbol)||extraLoading.has(symbol)||Date.now()-(extraFailures.get(symbol)||0)<60000)return;
  extraLoading.add(symbol);
  (async()=>{
    const r=await fetch("vwap-continuation-"+symbol+".txt?v=1",{cache:"no-cache"});
    if(!r.ok)throw Error("Continuation archive unavailable");
    const raw=Uint8Array.from(atob((await r.text()).trim()),x=>x.charCodeAt(0));
    const d=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
    if(d.version!==1||d.symbol!==symbol||!Array.isArray(d.usable)||!d.usable.length||!d.usable.every((a,i)=>Number.isFinite(a)&&a%DAY===0&&(!i||a>d.usable[i-1]))||!["signal","entryAt","exitAt","entry","stop","target","exit","netR","outcome"].every(f=>d.fields?.includes(f))||!extraIds.every(id=>frames.every(tf=>Array.isArray(d.tapes?.[id+":"+tf]?.rows)&&Array.isArray(d.tapes?.[id+":"+tf]?.skip))))throw Error("Invalid continuation archive");
    continuations.set(symbol,d);extraFailures.delete(symbol);
  })().catch(()=>extraFailures.set(symbol,Date.now())).finally(()=>{
    extraLoading.delete(symbol);document.dispatchEvent(new CustomEvent("miscmonk:vwap-reviewed-history",{detail:{symbol}}));
  });
}
const frames=[60,1,2,3,5,15], assets=new Set(["XAUTUSD","BTCUSD","ETHUSD","SOLUSD","QQQBUSD"]);
const history=new Map(), loading=new Map(), failures=new Map(), DAY=86400;
function ensure(symbol){
  if(!assets.has(symbol)||history.has(symbol)||loading.has(symbol)||Date.now()-(failures.get(symbol)||0)<60000)return;
  const task=(async()=>{
    const r=await fetch("vwap-reviewed-"+symbol+".txt?v=band-reject-v2",{cache:"no-cache"});
    if(!r.ok)throw Error("Reviewed archive unavailable");
    const raw=Uint8Array.from(atob((await r.text()).trim()),x=>x.charCodeAt(0));
    const d=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
    if(d.version!==2||d.symbol!==symbol||!Array.isArray(d.usable)||!Array.isArray(d.fields)||
      !["signal","entryAt","exitAt","entry","stop","target","exit","netR","outcome"].every(f=>d.fields.includes(f))||
      !baseIds.every(id=>frames.every(tf=>Array.isArray(d.tapes?.[id+":"+tf]?.rows)&&Array.isArray(d.tapes?.[id+":"+tf]?.skip))))
      throw Error("Unexpected reviewed VWAP replay schema");
    history.set(symbol,d);
    failures.delete(symbol);
  })();
  loading.set(symbol,task);
  task.catch(()=>failures.set(symbol,Date.now())).finally(()=>{
    loading.delete(symbol);
    document.dispatchEvent(new CustomEvent("miscmonk:vwap-reviewed-history",{detail:{symbol}}));
  });
}
function archive(symbol){
  ensure(symbol);ensureContinuation(symbol);
  const source=id=>(extra(id)?continuations:history).get(symbol);
  return {
    failed:id=>(extra(id)?extraFailures:failures).has(symbol),
    bounds(id){const d=source(id)?.usable;return d?.length?[d[0],d.at(-1)+DAY]:null;},
    dates(id){return source(id)?.usable;},
    coverage(id){return source(id)?.usable.length;},
    read(id,frame){
      const h=source(id),t=h?.tapes?.[id+":"+frame];
      if(!t)return null;
      return {rows:t.rows.map(row=>Object.fromEntries(h.fields.map((f,i)=>[f,row[i]]))),skip:t.skip};
    }
  };
}
window.miscMonkReviewedVwap={ids,frames,assets,archive,ensure,reviewed:id=>ids.includes(id)};
})();
