
const z=require("node:zlib"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs"),raw=new Map();
const [symbol,source,output,asOf="2026-12-10"]=process.argv.slice(2);
const configs={BTCUSD:[.5,.001],ETHUSD:[.05,.01],SOLUSD:[.0001,1]};
if(!configs[symbol]||!source||!output)throw Error("Usage: node research/delta-crypto-fa-replay.cjs SYMBOL PRIVATE_DATA_DIR OUTPUT_DIR [LAST_COMPLETE_UTC_DAY]");
const [tick,lot]=configs[symbol], win={};
new Function("window",fs.readFileSync(path.join(__dirname,"..","crypto-"+symbol+"-failed-engine.js"),"utf8"))(win);
const E=win.miscMonkCryptoFailedEngine[symbol];
const DAY=86400,end=Date.parse(asOf+"T00:00:00Z")/1000+DAY,start=end-200*DAY;
let packed;
function run(){
 const fields=["signal","entryAt","exitAt","trigger","entry","stop","target","exit","outcome","amb","netR","unit","netUnit","rawEntry"],usable=[],input=[];
 for(let d=start-DAY;d<end;d+=DAY){
  const date=new Date(d*1000).toISOString().slice(0,10), en=fs.readFileSync(path.join(source,symbol,date+".csv.gz")).toString("base64");assert(en);
  const b=z.gunzipSync(Buffer.from(en,"base64")).toString().trim().split(/\r?\n/).slice(1).map(l=>{const [t,o,h,lw,c,volume]=l.split(",").map(x=>x===""?NaN:+x);return {t,o,h,l:lw,c,volume};});
  assert(E.verify(b,d,1440));
  const p=E.calculateProfile(b.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d);
  input.push({b,p});if(d>=start)usable.push(d);
 }
 const q=E.replay(input,start,end),tapes={};let scored=0,ambiguous=0,skips=0,opens=0;
 for(const [k,v] of Object.entries(q)){
   const s=E.specs.find(x=>k.startsWith(x.id+":"));assert(s);
   for(const r of v.rows){
    assert(r.signal>=start&&r.entryAt>=r.signal&&r.exitAt>=r.entryAt&&r.exitAt<end);
    assert(s.side*(r.entry-r.stop)>0&&s.side*(r.target-r.entry)>0&&Number.isFinite(r.netR));
   }
   if(v.open){opens++;v.skip.push([v.open.signal,end,"open at historical cutoff"]);}
   ambiguous+=v.skip.filter(x=>x[2].includes("order unknown")).length;skips+=v.skip.length;scored+=v.rows.length;
   tapes[k]={rows:v.rows.map(r=>fields.map(x=>r[x])),skip:v.skip};
 }
 assert.equal(Object.keys(tapes).length,48);
 const pack={version:1,symbol,playbook:"failed",tick,lot,feePerSide:.00059,baseTakerFee:.0005,gst:.18,slippage:.0001,model:"Delta crypto taker plus GST; 1 bp adverse modeled entry and stop; original POC-retest fills at nominal POC before costs; missing or unresolved exits not scored and positions can carry through UTC midnight. No equity computed.",start,end,usable,fields,specs:E.specs,tapes};
 packed=z.gzipSync(JSON.stringify(pack,(_,x)=>typeof x==="number"&&!Number.isInteger(x)?Number(x.toFixed(8)):x),{level:9}).toString("base64");
 const d=input.at(-1).b[0].t,cut=d+60*900,activation=d+3600*4;
 const b=input.at(-1).b,previous=input.at(-2);
 const part=E.replay([previous,{b:b.slice(0,900),p:null}],d,cut,activation),full=E.replay([previous,input.at(-1)],d,d+DAY,activation);
 for(const [k,v] of Object.entries(part)){
   assert(v.rows.every(r=>r.signal>=activation&&r.exitAt<cut&&full[k].rows.some(y=>JSON.stringify(r)===JSON.stringify(y))));
 }
 console.log("RUN "+JSON.stringify({symbol,size:packed.length,usable:usable.length,scored,skips,ambiguous,opens,partialRows:Object.values(part).reduce((n,x)=>n+x.rows.length,0)}));
}

run();fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,"crypto-"+symbol+"-failed.txt"),packed);
