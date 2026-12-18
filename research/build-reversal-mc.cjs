'use strict';
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const {HORIZON,PATHS,BLOCK,sessionBlocks,simulate}=require('../monte-carlo-core.js');
const html=fs.readFileSync(process.argv[2],'utf8');
const encoded=html.match(/id="rf-reviewed-bundle"[^>]*>([^<]+)<\/script>/)?.[1]?.trim();
assert(encoded,'Missing Order Flow Reversal tape');
const tape=JSON.parse(z.gunzipSync(Buffer.from(encoded,'base64')));
assert(tape.version===1&&tape.reversalStructureVersion===1);
const output={version:1,through:tape.through,source:[encoded.length,encoded.slice(0,32),encoded.slice(-32)].join(':'),horizon:HORIZON,paths:PATHS,block:BLOCK,results:{}};
for(const [symbol,{coverage,events}] of Object.entries(tape.assets))for(const [id,event] of Object.entries(events)){
  for(const [frame,cohort] of [[60,event],...Object.entries(event.variants)]){
    const rows=cohort.rows.map(([entry,exit,hit,r])=>[exit>entry&&exit%86400===0?exit-1:exit,r]);
    const {blocks,reason}=sessionBlocks(coverage,rows);
    const result=output.results[[symbol,id,frame].join('|')]={n:rows.length,sessions:coverage.length};
    if(reason){result.reason=reason;continue;}
    result.m=simulate(blocks);
    assert.deepEqual(result.m.end,result.m.series.at(-1));
    assert(result.m.races.every(r=>r.stop+r.target+r.neither===PATHS));
  }
}
fs.writeFileSync(process.argv[3],JSON.stringify(output)+'\n');
console.log(Object.values(output.results).reduce((a,x)=>(x.m?a.ok++:a.skip++,a),{ok:0,skip:0}));
