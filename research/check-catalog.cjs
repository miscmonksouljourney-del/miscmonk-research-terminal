const assert=require("node:assert/strict"),fs=require("node:fs"),z=require("node:zlib");
const M=require("../catalog-study.js");
const ids=Object.keys(M.specs);
const naked=require("../naked-poc-study-data.js");
assert.equal(Object.keys(M.books).length,5);
const keys=ids.flatMap(id=>M.frames.map(f=>id+":"+f)).sort();
const load=s=>JSON.parse(z.gunzipSync(Buffer.from(fs.readFileSync("catalog-"+s+".txt","utf8"),"base64")));
for(const symbol of Object.keys(M.assets)){
 const a=load(symbol);
 assert.equal(a.symbol,symbol);
 const extra=naked[symbol];
 assert.equal(extra.start,a.start);assert.equal(extra.end,a.end);assert.deepEqual(extra.usable,a.usable);
 for(const k of Object.keys(extra.tapes)){assert(k.startsWith("vp-npoc-"));assert(!a.tapes[k]);}
 Object.assign(a.tapes,extra.tapes);
 assert.deepEqual(Object.keys(a.tapes).sort(),keys);
 assert.deepEqual(a.fields,M.fields);assert.equal(a.usable.length,22);
 for(const [key,tape] of Object.entries(a.tapes)){
  const id=key.split(":")[0],spec=M.specs[id];
  const lookup=Object.fromEntries(a.fields.map((f,i)=>[f,i]));
  for(const r of tape.rows){
   const {signal,entryAt,exitAt,entry,stop,target,netR,side}=Object.fromEntries(a.fields.map((f,i)=>[f,r[i]]));
   assert(spec.kind==="trade"&&entryAt>=signal&&exitAt>=entryAt&&Number.isFinite(netR));
   assert(side*(entry-stop)>0&&side*(target-entry)>0);
   assert(signal>=a.start&&signal<=a.end);
   assert(["target","stop","session cutoff"].includes(r[lookup.outcome]));
  }
  if(spec.kind==="observation")assert.equal(tape.rows.length,0);
  if(id==="ict-smt"&&!M.peers[symbol])assert.equal(tape.observations.length,0);
 }
 const date=a.end;
 function candles(start,n){return Array.from({length:n},(_,i)=>{
  const o=100+3*Math.sin(i/15),c=100+3*Math.sin((i+1)/15);
  return {t:start+i*60,o,c,h:Math.max(o,c)+.2,l:Math.min(o,c)-.2,volume:2};
 });}
 const b=candles(date,1440),prior=candles(date-M.DAY,1440),c=b.slice(0,930);
 const partial=M.scan(symbol,c,prior,date);
 assert.deepEqual(Object.keys(partial).sort(),keys);
 for(const t of Object.values(partial))for(const r of t.rows){
  assert(r.exitAt<=c.at(-1).t+60);
  assert(r.outcome!=="session cutoff");
 }
 const pre=M.scan(symbol,b,prior,date+M.DAY+60);
 assert(Object.values(pre).every(x=>!x.rows.length&&!x.observations.length&&!x.skip.length&&!x.open));
}

const date=1796947200;
const priorPOC=Array.from({length:1440},(_,i)=>{
 const close=i<432?120.5:i<1008?130.5:140.5;
 return {t:date-M.DAY+i*60,o:close,c:close,l:100,h:160,volume:1};
});
const sample=(cross=false)=>Array.from({length:1440},(_,i)=>{
 const o=i<76?125:cross?132:129,c=i<75?125:cross?132:129;
 return {t:date+i*60,o,c,l:i===0?119:i===120&&cross?130.4:Math.min(o,c)-.1,h:Math.max(o,c)+.1+(i===75&&!cross?2:0),volume:1};
});
const rejectedPOC=M.scan("XAUTUSD",sample(),priorPOC);
assert.equal(rejectedPOC["vp-poc:60"].observations[0][0],date+76*60);
assert.equal(rejectedPOC["vp-npoc-target:60"].rows[0].outcome,"target");
assert.equal(rejectedPOC["vp-npoc-reject:60"].rows[0].side,-1);
assert.equal(rejectedPOC["vp-npoc-accept:60"].rows.length,0);
const acceptedPOC=M.scan("XAUTUSD",sample(true),priorPOC);
assert.equal(acceptedPOC["vp-npoc-accept:60"].rows[0].signal,date+180*60);
assert.equal(acceptedPOC["vp-npoc-reject:60"].rows.length,0);
assert.equal(M.scan("XAUTUSD",sample(true).slice(0,130),priorPOC)["vp-npoc-accept:60"].rows.length,0);
const touched=sample();touched[0].h=131;
assert.equal(M.scan("XAUTUSD",touched,priorPOC)["vp-npoc-target:60"].rows.length,0);

const index=fs.readFileSync("index.html","utf8");
for(const [,attrs,body] of index.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
 if(!/src=|type=["']application\//.test(attrs)&&body.trim())new Function(body);
}
for(const file of ["catalog-journal.js","paper-event-link.js","outlier-events.js"])new Function(fs.readFileSync(file,"utf8"));
console.log("Catalog coverage and fill invariants verified for",ids.length,"events across",M.frames.length,"timeframes and four Delta assets.");

const Gate=require("../live-paper-gate.js"), entry=1796997600;
const candidate={symbol:"XAUTUSD",family:"failed",id:"short",frame:2,side:-1,
 entryAt:entry,through:entry+60,entry:100,stop:110,target:80,outcome:"open"};
const history=Array.from({length:32},(_,i)=>{
 const entryAt=entry-(i+1)*Gate.DAY;
 return {entryAt,exitAt:entryAt+(i<24?300:1200),outcome:i<24?"target":"stop",side:-1};
});
const grade=(rows,flow={directional:true},c=candidate)=>Gate.rank([c],()=>rows,entry+60,()=>flow);
const thinEdge=history.map((r,i)=>({...r,outcome:i<19?"target":"stop"}));
assert.equal(grade(thinEdge)[0].s.p,19/32);
assert.ok(grade(thinEdge)[0].s.interval.lower<0.51);
assert.equal(grade(thinEdge)[0].reason,"75% CI lower bound below 51%");
const justPass=history.map((r,i)=>({...r,outcome:i<20?"target":"stop"}));
assert.ok(grade(justPass)[0].s.interval.lower>=0.51);
assert.equal(grade(justPass)[0].reason,"Qualified");
assert.equal(grade(justPass.slice(0,29))[0].reason,"Too few matched trades or days");
assert.equal(Gate.interval(0,32).lower,0);
assert.equal(Gate.interval(32,32).upper,1);
assert.equal(Gate.interval(0,0),null);
const stronger=history.map((r,i)=>i===24?{...r,outcome:"target"}:r);
assert.equal(grade(stronger)[0].reason,"Qualified");
assert.equal(grade(stronger,null)[0].reason,"Verified 2m footprint unavailable");
assert.deepEqual(Gate.rank([{...candidate,through:entry-1}],()=>stronger,entry+60,()=>({directional:true})),[]);
const surviving=Array.from({length:40},(_,i)=>{
 const entryAt=entry-(i+1)*Gate.DAY;
 return {entryAt,exitAt:entryAt+930,outcome:i<18?"target":"stop",side:-1};
});
assert.equal(Gate.exitCheck(surviving,candidate,900).exit,true);
assert.equal(Gate.exitCheck(surviving.slice(0,5),candidate,900),null);
assert.equal(Gate.exitCheck(surviving,candidate,899),null);
assert.equal(Gate.sample([...stronger,stronger[0],{...stronger[0],entryAt:entry+60,exitAt:entry+120}],candidate).n,32);
assert.equal(Gate.sample([{...stronger[0],amb:true}],candidate).n,0);
assert.equal(Gate.sample([{...stronger[0],entryAt:stronger[0].entryAt-8*3600}],candidate).n,0);
console.log("Live paper gate: 51% Wilson lower bound, matched-session evidence, footprint and early-exit guards verified.");
