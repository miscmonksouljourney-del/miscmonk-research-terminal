
const fs=require("node:fs"),z=require("node:zlib"),assert=require("node:assert/strict"),M=require("./trend-engine.cjs");
const DAY=86400,end=Date.parse('2026-12-11T00:00:00Z')/1000,start=end-200*DAY,date=t=>new Date(t*1000).toISOString().slice(0,10);
const tapes=Object.fromEntries(M.specs.flatMap(s=>M.frames.map(f=>[s.id+":"+f,{rows:[],skip:[]}])));
const fields=["signal","entryAt","exitAt","trigger","entry","stop","target","exit","outcome","amb","netR","unit","netUnit"];
let previous=null;const usable=[],missing=[];
for(let d=start-DAY;d<end;d+=DAY){
 const day=date(d),f="market/"+day+".csv.gz";let b;
 try{b=z.gunzipSync(fs.readFileSync(f)).toString().trim().split(/\r?\n/).slice(1).map(line=>{const [t,o,h,l,c,volume]=line.split(",").map(x=>x===""?NaN:+x);return{t,o,h,l,c,volume};});}catch(_){}
 const valid=M.verify(b,d,1440);
 if(d>=start){
  if(!valid||!previous)missing.push({day,reason:valid?"prior UTC session missing or incomplete":"current UTC session missing or incomplete"});
  else{
   usable.push(d);
   const r=M.day(b,previous);
   for(const [key,v] of Object.entries(r)){
    const side=M.specs.find(s=>key.startsWith(s.id+":")).side,frame=Number(key.split(":")[1]);
    for(const row of v.rows){
     assert(d<=row.signal&&row.signal<row.entryAt&&row.entryAt<=row.exitAt&&row.exitAt<=d+DAY);
     assert.equal((row.entryAt-d)%(frame*60),0);
     assert(side*(row.target-row.entry)>0&&side*(row.entry-row.stop)>0);
     assert(Math.abs(Math.abs(row.target-row.entry)/row.unit-2)<1e-8);
     const last=tapes[key].rows.at(-1);assert(!last||last.exitAt<=row.entryAt);
     assert(Number.isFinite(row.netR)&&Number.isFinite(row.netUnit));
     tapes[key].rows.push(row);
    }
    for(const x of v.skip){assert(d<=x[0]&&x[0]<=x[1]&&x[1]<=d+DAY);tapes[key].skip.push(x);}
   }
  }
 }
 previous=valid?{...M.calculateProfile(b.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d),previousClose:b.at(-1).c}:null;
}
if(Object.keys(tapes).length!==20||usable.length+missing.length!==200)throw Error("coverage");
const stats=Object.entries(tapes).map(([k,t])=>({k,all:M.stats(t.rows),recent:M.stats(t.rows.filter(r=>r.signal>=end-22*DAY)),skips:t.skip.length}));
const out={version:1,symbol:"XAUTUSD",specs:M.specs,fields,usable,missing,start,end,tapes};
for(const q of Object.values(tapes))q.rows=q.rows.map(x=>fields.map(k=>x[k]));
fs.writeFileSync("trend-archive.json",JSON.stringify(out,(_,v)=>typeof v==='number'&&!Number.isInteger(v)?Number(v.toFixed(8)):v));
fs.writeFileSync("summary.json",JSON.stringify(stats));
console.log(JSON.stringify({usable:usable.length,missing,closed:stats.reduce((a,b)=>a+b.all.n,0),positive:stats.filter(s=>s.all.equity>300).length,best:stats.toSorted((a,b)=>b.all.equity-a.all.equity).slice(0,8)}));
