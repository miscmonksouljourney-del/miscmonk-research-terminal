#!/usr/bin/env node
/* Usage: node research/delta-crypto-backtest.cjs /path/to/private/data /writable/output [YYYY-MM-DD] */
const z=require("node:zlib"),f=require("node:fs"),P=require("node:path"),A=require("node:assert/strict"),{build,config}=require("./delta-crypto-engines.cjs");
const [source,output,asOf="2026-12-10"]=process.argv.slice(2);
if(!source||!output)throw Error("Pass a private data directory and an output directory");
const DAY=86400,end=Date.parse(asOf+"T00:00:00Z")/1000+DAY,start=end-200*DAY;
const fields=["signal","entryAt","exitAt","trigger","entry","stop","target","exit","outcome","amb","netR","unit","netUnit"];
for(const [symbol,cfg] of Object.entries(config)){
 const defs=build(symbol); 
 const tape=Object.fromEntries(Object.entries(defs).map(([k,engines])=>[k,{version:1,symbol,playbook:k,tick:cfg.tick,lot:cfg.lot,feePerSide:.0005*1.18,baseTakerFee:.0005,gst:.18,slippage:.0001,model:"Non-promotional futures taker rate on both sides, plus GST; 1 bp adverse entry and stop/session-exit slippage; no funding/liquidation. Structural levels continuous unless tick is a stop buffer. No equity is calculated.",start,end,usable:[],fields,specs:engines[0].specs,tapes:Object.fromEntries(engines.flatMap(e=>e.specs.flatMap(s=>e.frames.map(j=>[s.id+":"+j,{rows:[],skip:[]}]))))}]));
 let prev=null;
 for(let d=start-DAY;d<end;d+=DAY){
  const file=P.join(source,symbol,new Date(d*1000).toISOString().slice(0,10)+".csv.gz");let bars;
  if(f.existsSync(file))bars=z.gunzipSync(f.readFileSync(file)).toString().trim().split(/\r?\n/).slice(1).map(l=>{const [t,o,h,lw,c,volume]=l.split(",").map(x=>x===""?NaN:+x);return {t,o,h,l:lw,c,volume};});
  const valid=defs.vwap[0].verify(bars,d,1440);
  if(d>=start&&valid)for(const [k,engines] of Object.entries(defs)){
   if(k!=="vwap"&&!prev)continue;
   const p=tape[k];p.usable.push(d);
   for(const e of engines)for(const [key,q] of Object.entries(k==="vwap"?e.day(bars):e.day(bars,prev))){
    const t=p.tapes[key],spec=e.specs.find(x=>key.startsWith(x.id+":")),frame=Number(key.split(":")[1]);A(t&&spec);
    for(const r of q.rows){
      A(r.signal>=d&&r.entryAt>=r.signal&&r.exitAt>=r.entryAt&&r.exitAt<=d+DAY);
      A.equal(r.entryAt%(frame*60),0);A.equal(r.trigger==="1H close",frame===60);
      A(spec.side*(r.entry-r.stop)>0&&spec.side*(r.target-r.entry)>0&&Number.isFinite(r.netR));
      if(k==="trend")A(Math.abs((r.target-r.entry)/(r.entry-r.stop)-2)<1e-8);
      if(k==="reversal")A.equal(r.target,prev.POC);
      A(!t.rows.length||t.rows.at(-1)[2]<=r.entryAt);t.rows.push(fields.map(x=>r[x]));
    }
    t.skip.push(...q.skip);
   }
  }
  prev=valid?{...defs.reversal[0].calculateProfile(bars.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d),previousClose:bars.at(-1).c}:null;
 }
 f.mkdirSync(output,{recursive:true});
 for(const [k,t] of Object.entries(tape)){
  const serial=z.gzipSync(JSON.stringify(t,(_,x)=>typeof x==="number"&&!Number.isInteger(x)?Number(x.toFixed(8)):x),{level:9}).toString("base64");
  f.writeFileSync(P.join(output,"crypto-"+symbol+"-"+k+".txt"),serial);
  console.log(symbol,k,t.usable.length,Object.keys(t.tapes).length,Object.values(t.tapes).reduce((a,b)=>a+b.rows.length,0));
 }
}