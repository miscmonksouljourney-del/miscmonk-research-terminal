/* Offline, price-only research. This module never sends orders. */
const fs=require("node:fs"),path=require("node:path");
const ROOT=path.resolve(__dirname,"..");
const paths=[
 ["vwap","vwap-study.js","research/hourly/vwap-1h.cjs"],
 ["reversal","research/reversal-engine.cjs","research/hourly/reversal-1h.cjs"],
 ["trend","research/trend-engine.cjs","research/hourly/trend-1h.cjs"]
];
const config=Object.freeze({
 BTCUSD:Object.freeze({tick:0.5,lot:0.001}),
 ETHUSD:Object.freeze({tick:0.05,lot:0.01}),
 SOLUSD:Object.freeze({tick:0.0001,lot:1})
});
function stagedSource(code,book,cfg,{forward=false}={}){
 code=code.replace("TICK=.01","TICK="+cfg.tick).replace(/FEE=\.000118/g,"FEE="+(.0005*1.18));
 if(!forward)return code;
 if(book==="vwap")return code.replace("i>=n||at(i)<activation","i>=1440||at(i)<activation");
 code=code.replace("function day(b,p){","function day(b,p,activation=-Infinity){")
  .replace(/x<n/g,"x<1440")
  .replace("if(i===n)return;","if(i>=1440||at(i)<activation)return;")
  .replace('if(exc&&mode==="retest"&&x<1440){','if(exc&&mode==="retest"&&x<1440&&at(x)>=activation){')
  .replace('if(accepted(m.c)&&!accepted(lastHour)&&x<1440){','if(accepted(m.c)&&!accepted(lastHour)&&x<1440&&at(x)>=activation){')
  .replace('function record(q,i,reason){skip.push','function record(q,i,reason){if(at(q.i)>=activation)skip.push')
  .replace('if(r.i<n)skip.push','if(r.i<n&&at(r.i)>=activation)skip.push')
  .replace('   if(position)close(n,b.at(-1).c,"session cutoff");','   if(n===1440){\n   if(position)close(n,b.at(-1).c,"session cutoff");')
  .replace('   ret[spec.id+":"+f]={rows,skip};','   }\n   ret[spec.id+":"+f]={rows,skip,open:position,pending:queued?"next minute open":setup?"CHoCH/BOS":watch?"retest":null};');
 return code;
}
function sources(symbol,opts={}){
 const cfg=config[symbol];if(!cfg)throw Error("Unsupported symbol");
 return Object.fromEntries(paths.map(([book,...p])=>[book,p.map(f=>stagedSource(fs.readFileSync(path.join(ROOT,f),"utf8"),book,cfg,opts))]));
}
function build(symbol,opts={}){
 return Object.fromEntries(Object.entries(sources(symbol,opts)).map(([book,codes])=>[book,codes.map(s=>{const m={exports:{}};new Function("module",s)(m);const {stats:unusedLegacyStats,...safe}=m.exports;return safe;})]));
}
function browserSource(symbol,opts={forward:true}){
 const inner=Object.entries(sources(symbol,opts)).map(([book,codes])=>JSON.stringify(book)+":["+codes.map(s=>"(function(){const module={exports:{}};\n"+s+"\nconst {stats:unusedLegacyStats,...safe}=module.exports;return safe;})()").join(",")+"]").join(",\n");
 return "window.miscMonkCryptoEngine=window.miscMonkCryptoEngine||{};\nwindow.miscMonkCryptoEngine["+JSON.stringify(symbol)+"]={"+inner+"};\n";
}
module.exports={build,sources,browserSource,stagedSource,config};