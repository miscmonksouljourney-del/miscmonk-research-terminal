/* Deployment gate: reject a dashboard release that drops registered paper coverage. */
const assert=require("node:assert/strict"),fs=require("node:fs"),z=require("node:zlib"),vm=require("node:vm");
const read=n=>fs.readFileSync(n,"utf8"),zip=n=>JSON.parse(z.gunzipSync(Buffer.from(read(n).trim(),"base64")));
const days=[1,2,3,5,15],all=[...days,60],families={vwap:20,reversal:6,trend:4};
const check=(actual,expected,context)=>assert.deepEqual(Object.keys(actual).sort(),[...expected].sort(),context);
const keys=(ids,frames)=>ids.flatMap(id=>frames.map(f=>id+":"+f));
const historical={vwap:zip("vwap-archive.txt"),reversal:zip("reversal-archive.txt"),trend:JSON.parse(read("trend-archive.json"))};
const hourly=zip("hourly-close-archive.txt").playbooks, ext=require("../extended-paper-study"),vwap=require("../vwap-study"),rv=require("../reversal-study");
for(const f of Object.keys(families)){
 const a=historical[f],ids=f==="vwap"?vwap.specs.map(x=>x.id):a.specs.map(x=>x.id);
 assert.equal(new Set(ids).size,families[f],f+" event registry count");
 check(a.tapes,keys(ids,days),f+" lower-timeframe historical coverage");
 check(hourly[f].tapes,keys(ids,[60]),f+" hourly historical coverage");
 check(Object.fromEntries(ext.playbooks[f].map(k=>[k,true])),keys(ids,f==="trend"?all:[60]),f+" supplemental forward coverage");
 if(f!=="trend")check(Object.fromEntries((f==="vwap"?vwap:rv).specs.flatMap(x=>days.map(t=>[x.id+":"+t,true]))),keys(ids,days),f+" existing forward coverage");
}
const box={window:{}};vm.runInNewContext(read("structure-backtest-data.js"),box);
check(box.window.miscMonkStructureBacktests,keys(["base","close","retest","rotation"],days),"Failed Auction historical structure portfolio coverage");
const ui=read("index.html");
for(const token of ["fa-paper-snapshot","vwap-paper-snapshot","reversal-paper-snapshot","extended-paper-snapshot","outlier-events","shared-paper-event-stats"])assert(ui.includes('id="'+token+'"'),"missing "+token);
for(const sym of ["BTCUSD","ETHUSD","SOLUSD"]){
 const engineBox={window:{}};vm.runInNewContext(read("crypto-"+sym+"-engine.js"),engineBox);
 const engine=engineBox.window.miscMonkCryptoEngine[sym];
 for(const f of Object.keys(families)){
  const a=zip("crypto-"+sym+"-"+f+".txt"),ids=a.specs.map(x=>x.id);
  assert.equal(new Set(ids).size,families[f],sym+" "+f+" registered events");
  assert.equal(a.symbol,sym);assert.equal(a.playbook,f);
  check(a.tapes,keys(ids,all),sym+" "+f+" historical coverage");
  check(Object.fromEntries(engine[f].flatMap(m=>m.specs.flatMap(x=>m.frames.map(tf=>[x.id+":"+tf,true])))),keys(ids,all),sym+" "+f+" forward coverage");
 }
 const failed=zip("crypto-"+sym+"-failed.txt"), ids=failed.specs.map(x=>x.id);
 assert.equal(new Set(ids).size,8,sym+" Failed Auction event registry");
 check(failed.tapes,keys(ids,all),sym+" Failed Auction historical coverage");
 vm.runInNewContext(read("crypto-"+sym+"-failed-engine.js"),engineBox);
 const fa=engineBox.window.miscMonkCryptoFailedEngine[sym];
 assert.equal(typeof fa.replay,"function",sym+" Failed Auction forward engine");
 const d=1796947200, DAY=86400;
 const bars=(start,n)=>Array.from({length:n},(_,i)=>{
   const o=1000+Math.sin(i/24)*5,c=1000+Math.sin((i+1)/24)*5;
   return {t:start+i*60,o,c,h:Math.max(o,c)+1,l:Math.min(o,c)-1,volume:10};
 });
 const prev=bars(d-DAY,1440), current=bars(d,121);
 const profile=fa.calculateProfile(prev.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),d-DAY);
 check(fa.replay([{b:prev,p:profile},{b:current,p:null}],d,d+121*60,d),keys(ids,all),sym+" Failed Auction forward replay on a partial session");
}
console.log("Verified declared coverage: 228 directional paper settings for each of the four supported Delta symbols. Unspecified swing rules are outside this release gate.");
