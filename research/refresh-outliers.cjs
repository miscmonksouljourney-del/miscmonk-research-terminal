/* Run from the repository root. Use --fixtures DIR for deterministic replay.
 * Live refreshes add completed UTC sessions only; a valid prior session is required
 * to build the reference profile. An incomplete feed does not create an empty day.
 */
const fs=require("node:fs/promises"),path=require("node:path");
const M=require("../catalog-study.js"),{replay,specs}=require("./outlier-replay.cjs");
const discovery=require("../outlier-discovery.js");
const DAY=M.DAY,symbols=Object.keys(M.assets),seedFrom="2026-11-19",pilotFrom="2026-12-11";
const iso=t=>new Date(t*1000).toISOString().slice(0,10),stamp=d=>Date.parse(d+"T00:00:00Z")/1000;
const [input,output,mode,fixtureDir,fixtureThrough]=process.argv.slice(2);
const fixtures=mode==="--fixtures", cutoff=fixtures?stamp(fixtureThrough)+DAY:Math.floor(Date.now()/1000/DAY)*DAY;
const parsed=JSON.parse(awaitFile(input));
function awaitFile(file){return require("node:fs").readFileSync(file,"utf8");}
if(!Number.isFinite(cutoff)||parsed.version!==1||parsed.seedFrom!==seedFrom||parsed.pilotFrom!==pilotFrom||!symbols.every(s=>parsed.assets?.[s]))throw Error("Invalid outlier journal input");
const cache=new Map();
const numeric=v=>v==null||v===""?NaN:Number(v);
async function fetchDay(symbol,day){
 if(fixtures)return JSON.parse(await fs.readFile(path.join(fixtureDir,symbol+"-"+iso(day)+".json"),"utf8"));
 const q=new URLSearchParams({symbol,resolution:"1m",start:day,end:day+DAY-60});
 const r=await fetch("https://api.india.delta.exchange/v2/history/candles?"+q,{signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error("Delta returned HTTP "+r.status);
 const data=await r.json();if(!data.success||!Array.isArray(data.result))throw Error("Missing Delta minute tape");
 return data.result.map(x=>({t:numeric(x.time),o:numeric(x.open),h:numeric(x.high),l:numeric(x.low),c:numeric(x.close),volume:numeric(x.volume)}))
  .filter(x=>x.t>=day&&x.t<day+DAY).sort((a,b)=>a.t-b.t);
}
async function candles(symbol,day){
 const key=symbol+":"+day;
 if(!cache.has(key)){
  cache.set(key,(async()=>{
   const b=await fetchDay(symbol,day);
   if(!M.valid(b,day,1440))throw Error("Incomplete minute tape for "+key);
   return b;
  })());
 }
 return cache.get(key);
}
async function dayData(symbol,d){
 const peer=M.peers[symbol];
 const paired=peer?Promise.allSettled([candles(peer,d),candles(peer,d-DAY)]):null;
 const [b,prev,p]=await Promise.all([candles(symbol,d),candles(symbol,d-DAY),paired]);
 return replay(symbol,b,prev,p?.every(x=>x.status==="fulfilled")?{b:p[0].value,prior:p[1].value}:null);
}
async function refresh(){
 const out={...parsed,specs,frames:M.frames};
 const registry=new Map([...specs,...parsed.specs??[]].map(spec=>[spec.id,spec]));
 // Use the verified baseline when migrating older durable journals.
 const baseline=process.env.OUTLIER_DISCOVERY_BASELINE?JSON.parse(await fs.readFile(process.env.OUTLIER_DISCOVERY_BASELINE,"utf8")):null;
 if(baseline?.version===out.version){
  for(const spec of baseline.specs)registry.set(spec.id,spec);
  for(const s of symbols)for(const [date,x] of Object.entries(baseline.assets[s]??{})){
   const prior=out.assets[s][date];
   if(!prior)out.assets[s][date]=x;
   else if(prior.discoveryVersion!==discovery.version&&x.discoveryVersion===discovery.version){
    prior.discoveryVersion=x.discoveryVersion;prior.anchors=x.anchors;
    const ids=new Set(prior.rows.map(row=>row[0]+":"+row[1]));
    prior.rows.push(...x.rows.filter(row=>registry.get(row[0])?.discovered&&!ids.has(row[0]+":"+row[1])));
    prior.rows.sort((a,b)=>a[2]-b[2]||a[0].localeCompare(b[0])||a[1]-b[1]);
   }
  }
 }
 let updated=0, misses=0;
 for(let d=stamp(seedFrom);d<cutoff;d+=DAY){
  const date=iso(d);
  const needs=symbols.filter(s=>out.assets[s][date]?.discoveryVersion!==discovery.version||(M.peers[s]&&!out.assets[s][date].paired));
  if(!needs.length)continue;
  const batch=await Promise.allSettled(needs.map(s=>dayData(s,d)));
  for(const [i,x] of batch.entries()){
   const symbol=needs[i];
   if(x.status==="fulfilled"){
    const {discovered,...session}=x.value;
    for(const spec of discovered)registry.set(spec.id,spec);
    out.assets[symbol][date]=session;updated++;
    if(M.peers[symbol]&&!x.value.paired){misses++;console.warn(symbol,date,"peer archive unavailable");}
   }else {misses++;console.warn(symbol,date,x.reason.message);}
  }
  for(const key of cache.keys())if(Number(key.split(":")[1])<d)cache.delete(key);
 }
 for(const s of symbols)out.assets[s]=Object.fromEntries(Object.entries(out.assets[s]).sort(([a],[b])=>a.localeCompare(b)));
 out.specs=[...registry.values()].sort((a,b)=>a.id.localeCompare(b.id));
 await fs.writeFile(output,JSON.stringify(out)+"\n");
 console.log(JSON.stringify({updated,misses,latest:Object.fromEntries(symbols.map(s=>[s,Object.keys(out.assets[s]).at(-1)]))}));
 if(fixtures&&misses)process.exitCode=1;
}
refresh().catch(e=>{console.error(e);process.exitCode=1;});
