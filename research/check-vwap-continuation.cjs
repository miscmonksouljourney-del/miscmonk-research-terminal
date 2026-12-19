"use strict";
const fs=require("node:fs"), z=require("node:zlib"), a=require("node:assert/strict"), M=require("../vwap-continuation.js");
const load=f=>JSON.parse(z.gunzipSync(Buffer.from(fs.readFileSync(f,"utf8").trim(),"base64")));
a.equal(M.reviewedKeys().length,24);
for(const symbol of ["XAUTUSD","BTCUSD","ETHUSD","SOLUSD","QQQBUSD"]){
 const d=load("vwap-continuation-"+symbol+".txt"),base=load("vwap-reviewed-"+symbol+".txt");
 a.equal(d.symbol,symbol);a.equal(d.version,1);a.deepEqual(d.fields,base.fields);
 // Independent, versioned archive: a new baseline day must never be shown as a day of continuation history.
 a(d.usable.every(day=>base.usable.includes(day)));
 a.deepEqual(Object.keys(d.tapes).sort(),M.reviewedKeys().sort());
 let hits=0;
 for(const [key,tape] of Object.entries(d.tapes)){
  const [id,f]=key.split(":"),tf=+f,s=M.reviewedSpecs.find(q=>q.id===id).side;
  a(Array.isArray(tape.rows)&&Array.isArray(tape.skip));
  for(const row of tape.rows){
   const t=Object.fromEntries(d.fields.map((name,i)=>[name,row[i]]));hits++;
   a.equal(t.side,s);a.equal(t.signal%3600,0);a.equal(t.entryAt%(tf*60),0);
   a(tf===60?t.entryAt===t.signal:t.entryAt>t.signal);
   a(s*(t.entry-t.stop)>0&&s*(t.target-t.entry)>0);
   a(t.exitAt>=t.entryAt&&t.netR<=t.grossR+1e-9);
  }
 }
 a(hits>0);console.log(symbol,d.usable.length,"sessions, continuation fills:",hits);
}
