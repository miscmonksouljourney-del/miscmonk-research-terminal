/* Reviewed VWAP replay loader. Never falls back to legacy results. */
(()=> {
"use strict";
const ids=["hold-long","hold-short","cross-long","cross-short","fail-long","fail-short"];
const frames=[60,1,2,3,5,15], assets=new Set(["XAUTUSD","BTCUSD","ETHUSD","SOLUSD","QQQBUSD"]);
const history=new Map(), loading=new Map(), failures=new Map(), DAY=86400;
function ensure(symbol){
  if(!assets.has(symbol)||history.has(symbol)||loading.has(symbol)||Date.now()-(failures.get(symbol)||0)<60000)return;
  const task=(async()=>{
    const r=await fetch("vwap-reviewed-"+symbol+".txt?v=fixed-entry-v1");
    if(!r.ok)throw Error("Reviewed archive unavailable");
    const raw=Uint8Array.from(atob((await r.text()).trim()),x=>x.charCodeAt(0));
    const d=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
    if(d.version!==2||d.symbol!==symbol||!Array.isArray(d.usable)||!Array.isArray(d.fields)||
      !["signal","entryAt","exitAt","entry","stop","target","exit","netR","outcome"].every(f=>d.fields.includes(f))||
      !ids.every(id=>frames.every(tf=>Array.isArray(d.tapes?.[id+":"+tf]?.rows)&&Array.isArray(d.tapes?.[id+":"+tf]?.skip))))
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
  ensure(symbol);
  return {
    failed:()=>failures.has(symbol),
    bounds(){const d=history.get(symbol)?.usable;return d?.length?[d[0],d.at(-1)+DAY]:null;},
    dates(){return history.get(symbol)?.usable;},
    coverage(){return history.get(symbol)?.usable.length;},
    read(id,frame){
      const h=history.get(symbol),t=h?.tapes?.[id+":"+frame];
      if(!t)return null;
      return {rows:t.rows.map(row=>Object.fromEntries(h.fields.map((f,i)=>[f,row[i]]))),skip:t.skip};
    }
  };
}
window.miscMonkReviewedVwap={ids,frames,assets,archive,ensure,reviewed:id=>ids.includes(id)};
})();
