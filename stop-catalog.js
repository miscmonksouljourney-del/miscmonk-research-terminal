(() => {
"use strict";
const definitions={
 "prior-extreme":["Prior-day extreme (PDL / PDH)","Prior PDL for longs; prior PDH for shorts."],
 "prior-edge":["Prior value edge (VAL / VAH)","Prior VAL for longs; prior VAH for shorts."],
 "prior-poc":["Prior POC","Prior completed UTC session’s point of control."],
 "edge-tick":["Prior value edge + 1 tick","One tick beyond the prior VAL for longs or prior VAH for shorts."],
 "extreme-tick":["Prior-day extreme + 1 tick","One tick beyond the prior PDL for longs or PDH for shorts."],
 "confirm-wick":["1H confirmation candle extreme + 1 tick","One tick beyond the confirmation candle’s low for longs or high for shorts."],
 swing:["Confirmed 1m swing + 1 tick","Latest qualifying adverse-side pivot from this UTC session, confirmed by two closed candles on its right. One tick outside the pivot."],
 fvg:["1m fair value gap boundary","Far edge of the last completed qualifying three-candle gap on the protective side in the same UTC session."],
 vwap:["Session VWAP","Current UTC session VWAP estimated from volume-weighted typical prices of completed minute candles."],
 "vw-p1":["VWAP +1σ","One volume-weighted standard deviation above UTC session VWAP."],
 "vw-p2":["VWAP +2σ","Two volume-weighted standard deviations above UTC session VWAP."],
 "vw-p3":["VWAP +3σ","Three volume-weighted standard deviations above UTC session VWAP."],
 "vw-p4":["VWAP +4σ","Four volume-weighted standard deviations above session VWAP. Objective stop for the reviewed +3σ short rejection, fixed at its entry-time value."],
 "vw-m4":["VWAP −4σ","Four volume-weighted standard deviations below session VWAP. Objective stop for the reviewed −3σ long rejection, fixed at its entry-time value."],
 "vw-m1":["VWAP −1σ","One volume-weighted standard deviation below UTC session VWAP."],
 "vw-m2":["VWAP −2σ","Two volume-weighted standard deviations below UTC session VWAP."],
 "vw-m3":["VWAP −3σ","Three volume-weighted standard deviations below UTC session VWAP."],
 hvn:["Prior-session HVN boundary","Closest qualifying outer boundary of a local high-volume bin in the prior session’s estimated 60-bin profile."],
 lvn:["Prior-session LVN boundary","Closest qualifying outer boundary of a local low-volume bin in the prior session’s estimated 60-bin profile."],
 "first-hour":["First-hour value edge","Developing Value Migrates only: initial profile VAL for longs or VAH for shorts."],
 "developing-edge":["Developing value edge","Developing Value Migrates only: the developing VAL for longs or VAH for shorts, frozen at the time of the setup."]
};

const studies=new Map(), replayed=new Set(), discovered=new Map();
const aliases={"value-edge":"edge-tick","day-extreme":"prior-extreme","reclaim-wick":"confirm-wick","value-edge-plus-tick":"edge-tick","prior-day-extreme":"prior-extreme","prior-day-extreme-plus-tick":"extreme-tick"};
const allowed=new Set(["XAUTUSD","BTCUSD","ETHUSD","SOLUSD"]);
const goodKey=id=>typeof id==="string"&&/^[a-z0-9-]{1,64}$/.test(id)&&id!=="rulebook";
const human=id=>id.replace(/-/g," ").replace(/^./,c=>c.toUpperCase());
function info(id){
 const rule=definitions[id],study=studies.get(id);
 return {key:id,name:rule?.[0]??study?.name??human(id),method:rule?.[1]??study?.method??"Objective level from the published stop research."};
}
const notify=()=>document.dispatchEvent(new Event("miscmonk:stop-catalog-updated"));
function registerPairs(data){
 let changed=false;
 for(const id of data.ids)if(!replayed.has(id)){replayed.add(id);changed=true;}
 if(changed)notify();
}
function collect(candidates,persist=true){
 let changed=false;
 for(const x of candidates.slice(0,160)){
  if(!goodKey(x?.id)||typeof x.name!=="string"||!x.name.trim()||typeof x.method!=="string"||!x.method.trim()||(x.symbol!=null&&!allowed.has(x.symbol)))continue;
  const key=Object.hasOwn(aliases,x.id)?aliases[x.id]:x.id;
  const row={id:key,name:x.name.trim().slice(0,100),method:x.method.trim().slice(0,240),symbol:x.symbol??null};
  const tag=(row.symbol??"")+":"+key;
  if(JSON.stringify(discovered.get(tag))!==JSON.stringify(row)){discovered.set(tag,row);changed=true;}
 }
 while(discovered.size>160)discovered.delete(discovered.keys().next().value);
 if(changed&&persist){
   try{localStorage.setItem("miscmonk-stop-discoveries-v1",JSON.stringify([...discovered.values()]));}catch{}
   notify();
 }
}
try{const raw=JSON.parse(localStorage.getItem("miscmonk-stop-discoveries-v1")??"[]");if(Array.isArray(raw))collect(raw,false);}catch{}
function syncNavigatorStudies(){
 const source=window.miscMonkObjectiveStops;
 for(const item of source?.candidates??[]){
   if(!goodKey(item?.id))continue;
   if(item.id==="adverse-excursion"){
    for(const n of [50,75,90])studies.set("mae-p"+n,{name:"Historical adverse excursion · P"+n,method:"Stop distance based on the "+n+"th percentile of historical adverse movement. Legacy gold 1H study; not yet replayed on the current entries.",legacy:true});
   }else studies.set(Object.hasOwn(aliases,item.id)?aliases[item.id]:item.id,item);
 }
}
function list(symbol,setup){
 syncNavigatorStudies();
 const daily=window.miscMonkDailyObjectiveStops?.assets?.[symbol], extra=new Map();
 for(const track of Object.values(daily?.tracks??{}))for(const id of Object.keys(track))if(goodKey(id)){const key=Object.hasOwn(aliases,id)?aliases[id]:id;extra.set(key,info(key));}
 const out=new Map();
 for(const key of new Set([...Object.keys(definitions),...replayed,...studies.keys(),...extra.keys()])){
  if(setup&&setup!=="vp-migrate"&&["first-hour","developing-edge"].includes(key))continue;
  if(studies.get(key)?.legacy&&(symbol!=="XAUTUSD"||(setup&&!setup.startsWith("fa-base")&&!setup.startsWith("fa-rotation"))))continue;
  out.set(key,{...info(key),replayed:replayed.has(key)});
 }
 for(const row of discovered.values()){
   if(row.symbol&&row.symbol!==symbol)continue;
   if(!out.has(row.id)||(!Object.hasOwn(definitions,row.id)&&!studies.has(row.id)))
    out.set(row.id,{key:row.id,name:row.name,method:row.method,replayed:replayed.has(row.id)});
 }
 return [...out.values()];
}
let loading=null;
function loadPairs(through){
 if(!loading)loading=fetch("objective-stop-pairs.b64?through="+encodeURIComponent(through||"latest"))
  .then(res=>{if(!res.ok)throw Error("Replay data unavailable");return res.text();})
  .then(s=>{
   const bytes=Uint8Array.from(atob(s.trim()),c=>c.charCodeAt(0));
   return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  }).then(d=>{
   if(d.version!==1||!Array.isArray(d.ids)||!d.ids.every(goodKey)||new Set(d.ids).size!==d.ids.length||!d.assets)throw Error("Unsupported replay data");
   registerPairs(d);return d;
  }).catch(err=>{loading=null;throw err;});
 return loading;
}
window.miscMonkStopCatalog=Object.freeze({list,loadPairs,validId:goodKey});
document.addEventListener("miscmonk:objective-stops",e=>{if(Array.isArray(e.detail?.candidates))collect(e.detail.candidates);});
window.addEventListener("storage",e=>{if(e.key==="miscmonk-stop-discoveries-v1")try{
 const items=JSON.parse(e.newValue??"[]");if(Array.isArray(items)){collect(items,false);notify();}
}catch{}});
function render(){
 const asset=document.getElementById("asset"),wrap=document.getElementById("mm-stop-catalog");
 if(!asset||!wrap)return;
 wrap.replaceChildren(...list(asset.value).map(item=>Object.assign(document.createElement("li"),{
  title:item.method,
  textContent:item.name+(item.replayed?"":" · "+(definitions[item.key]?"Replay availability varies":"Awaiting matching replay"))})));
}
document.addEventListener("miscmonk:stop-catalog-updated",render);
document.addEventListener("DOMContentLoaded",()=>{
 const asset=document.getElementById("asset");asset?.addEventListener("change",render);render();
 const details=document.getElementById("mm-stop-catalog")?.closest("details");
 details?.addEventListener("toggle",()=>{if(details.open)loadPairs(window.miscMonkDailyObjectiveStops?.assets?.[asset.value]?.through).catch(()=>{});});
},{once:true});
})();
