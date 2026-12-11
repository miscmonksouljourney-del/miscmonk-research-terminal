const assert=require("node:assert/strict"),fs=require("node:fs"),z=require("node:zlib");
const M=require("../catalog-study.js");
const ids=Object.keys(M.specs);
assert.equal(Object.keys(M.books).length,5);
const keys=ids.flatMap(id=>M.frames.map(f=>id+":"+f)).sort();
const load=s=>JSON.parse(z.gunzipSync(Buffer.from(fs.readFileSync("catalog-"+s+".txt","utf8"),"base64")));
for(const symbol of Object.keys(M.assets)){
 const a=load(symbol);
 assert.equal(a.symbol,symbol);assert.deepEqual(Object.keys(a.tapes).sort(),keys);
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
const index=fs.readFileSync("index.html","utf8");
for(const [,attrs,body] of index.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
 if(!/src=|type=["']application\//.test(attrs)&&body.trim())new Function(body);
}
for(const file of ["catalog-journal.js","paper-event-link.js","outlier-events.js"])new Function(fs.readFileSync(file,"utf8"));
console.log("Catalog coverage and fill invariants verified for",ids.length,"events across",M.frames.length,"timeframes and four Delta assets.");
