/* node research/build-catalog.cjs <minute-json-directory> <output-directory> <exclusive UTC cut YYYY-MM-DD> */
const fs=require("node:fs"), path=require("node:path"), z=require("node:zlib"),assert=require("node:assert/strict");
const M=require("../catalog-study.js");
const [raw,output,cut]=process.argv.slice(2),end=Date.parse(cut)/1000,start=end-22*M.DAY;
assert(Number.isFinite(end)&&end%M.DAY===0);
const iso=t=>new Date(t*1000).toISOString().slice(0,10);
const data={};
for(const symbol of Object.keys(M.assets)){
 data[symbol]=new Map();
 for(let d=start-M.DAY;d<end;d+=M.DAY){
  const b=JSON.parse(fs.readFileSync(path.join(raw,symbol+"-"+iso(d)+".json")));
  assert(M.valid(b,d,1440),symbol+" invalid "+iso(d));
  data[symbol].set(d,b);
 }
}
for(const [symbol,days] of Object.entries(data)){
 const archive={version:1,symbol,start,end,usable:[],fields:M.fields,tapes:{}};
 const peer=data[M.peers[symbol]];
 for(let d=start;d<end;d+=M.DAY){
  const b=days.get(d),p=days.get(d-M.DAY),r=M.scan(symbol,b,p,-Infinity,peer?{b:peer.get(d),prior:peer.get(d-M.DAY)}:null);
  archive.usable.push(d);
  for(const [key,x] of Object.entries(r)){
   const tape=archive.tapes[key]??={rows:[],skip:[],observations:[]};
   tape.rows.push(...x.rows.map(x=>M.fields.map(f=>typeof x[f]==="number"?+x[f].toFixed(9):x[f])));
   tape.skip.push(...x.skip);tape.observations.push(...x.observations);
  }
 }
 const n=Object.values(archive.tapes).reduce((a,t)=>[a[0]+t.rows.length,a[1]+t.skip.length,a[2]+t.observations.length],[0,0,0]);
 fs.writeFileSync(path.join(output,"catalog-"+symbol+".txt"),z.gzipSync(JSON.stringify(archive),{level:9}).toString("base64"));
 console.log(symbol,archive.usable.length,Object.keys(archive.tapes).length,n.join("/"));
}
