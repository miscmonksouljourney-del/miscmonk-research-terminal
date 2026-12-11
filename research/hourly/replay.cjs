
const z=require('node:zlib'),f=require('node:fs'),A=require('node:assert/strict'), V=require('./vwap-1h.cjs'),R=require('./reversal-1h.cjs'),T=require('./trend-1h.cjs');
const DAY=86400,end=Date.parse("2026-12-11T00:00:00Z")/1000,start=end-200*DAY;
const defs={vwap:V,reversal:R,trend:T};
const data={version:1,symbol:"XAUTUSD",fields:["signal","entryAt","exitAt","trigger","entry","stop","target","exit","outcome","amb","netR","unit","netUnit"],playbooks:{}};
for(const [p,e] of Object.entries(defs))data.playbooks[p]={usable:[],tapes:Object.fromEntries(e.specs.map(x=>[x.id+":60",{rows:[],skip:[]}]))};
let prev=null;
for(let d=start-DAY;d<end;d+=DAY){
 const date=new Date(d*1000).toISOString().slice(0,10);
 const file="market/"+date+".csv.gz";let b;
 if(f.existsSync(file))b=z.gunzipSync(f.readFileSync(file)).toString().trim().split(/\r?\n/).slice(1).map(l=>{const [t,o,h,lw,c,volume]=l.split(",").map(x=>x===""?NaN:+x);return {t,o,h,l:lw,c,volume};});
 const valid=V.verify(b,d,1440);
 if(d>=start&&valid)for(const [p,e] of Object.entries(defs)){
  if(p!=="vwap"&&!prev)continue;
  const a=p==="vwap"?e.day(b):e.day(b,prev),dest=data.playbooks[p];dest.usable.push(d);
  for(const [k,q] of Object.entries(a)){
   const destTape=dest.tapes[k],spec=e.specs.find(x=>k.startsWith(x.id+":"));
   for(const r of q.rows){
    A.equal(r.entryAt,r.signal);A.equal(r.entryAt%3600,0);A.equal(r.trigger,"1H close");
    A(r.entryAt>=d&&r.exitAt>=r.entryAt&&r.exitAt<=d+DAY);
    A(spec.side*(r.entry-r.stop)>0&&spec.side*(r.target-r.entry)>0&&Number.isFinite(r.netR));
    if(p==="trend")A(Math.abs((r.target-r.entry)/(r.entry-r.stop)-2)<1e-9);
    if(p==="reversal")A.equal(r.target,prev.POC);
    const last=destTape.rows.at(-1);A(!last||last.exitAt<=r.entryAt);
    destTape.rows.push(r);
   }
   destTape.skip.push(...q.skip);
  }
 }
 prev=valid?{...R.calculateProfile(b.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d),previousClose:b.at(-1).c}:null;
}
for(const [k,q] of Object.entries(data.playbooks)){
 const all=Object.entries(q.tapes).map(([event,f])=>({event,n:f.rows.length,...defs[k].stats(f.rows)})).sort((a,b)=>b.equity-a.equity);
 console.log(JSON.stringify({k,days:q.usable.length,tracks:all.length,closed:all.reduce((s,x)=>s+x.n,0),positive:all.filter(x=>x.equity>300).length,top:all.slice(0,3)}));
 for(const t of Object.values(q.tapes))t.rows=t.rows.map(r=>data.fields.map(x=>r[x]));
}
f.writeFileSync("hourly-close-archive.txt",z.gzipSync(JSON.stringify(data,(_,x)=>typeof x==="number"&&!Number.isInteger(x)?Number(x.toFixed(8)):x),{level:9}).toString("base64"));
