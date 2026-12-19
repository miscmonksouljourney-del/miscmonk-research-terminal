"use strict";
const fs=require("node:fs"),z=require("node:zlib"),assert=require("node:assert/strict");
const M=require("../vwap-study");
const read=s=>JSON.parse(z.gunzipSync(Buffer.from(fs.readFileSync("vwap-reviewed-"+s+".txt","utf8").trim(),"base64")));
for(const sym of ["XAUTUSD","BTCUSD","ETHUSD","SOLUSD","QQQBUSD"]){
 const a=read(sym);assert.equal(a.version,2);assert.equal(a.symbol,sym);
 assert.equal(new Set(a.usable).size,a.usable.length);
 assert(a.usable.every((t,i)=>t%86400===0&&(!i||a.usable[i-1]<t)));
 assert.deepEqual(Object.keys(a.tapes).sort(),M.reviewedKeys().sort());
 assert(a.usable.length>0);
 for(const [key,tape] of Object.entries(a.tapes)){
  const side=key.includes("-long:")?1:-1,tf=Number(key.split(":").at(-1));
  for(const row of tape.rows){
    const r=Object.fromEntries(a.fields.map((f,i)=>[f,row[i]]));
    assert.equal(r.side,side);assert(a.usable.includes(Math.floor(r.signal/86400)*86400));
    assert(r.exitAt>=r.entryAt&&r.signal<=r.entryAt&&r.entryAt%60===0&&r.signal%3600===0);
    assert(tf===60?r.signal===r.entryAt:r.signal<r.entryAt&&r.entryAt%(tf*60)===0);
    assert(side*(r.entry-r.stop)>0&&side*(r.target-r.entry)>0);
    assert(Math.abs(side*(r.exit-r.entry)/r.unit-r.grossR)<.0001&&r.netR<=r.grossR);
  }
 }
 console.log(a.symbol,a.usable.length,"verified sessions",Object.values(a.tapes).reduce((a,t)=>a+t.rows.length,0),"resolved VWAP replays");
}
