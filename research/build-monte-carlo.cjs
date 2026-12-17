// Build-time Monte Carlo. Fixed parameters; the dashboard only reads the result.
'use strict';
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const {HORIZON,PATHS,BLOCK,STEP,REVIEW,GOAL,sessionBlocks,simulate}=require('../monte-carlo-core.js');
const FRAMES=[60,1,2,3,5,15], MODES=['base','rotation','close'], SIDES=['both','long','short'];
const token=s=>[s.length,s.slice(0,32),s.slice(-32)].join(':');
function build(tape,source){
  assert(tape.version===6&&tape.assets,"Unsupported Failed Auction dataset");
  const output={version:3,source,horizon:HORIZON,paths:PATHS,step:STEP,block:BLOCK,review:REVIEW,goal:GOAL,results:{}};
  for(const [asset,t] of Object.entries(tape.assets)){
    const dates=[...new Set(t.coverage.map(s=>Date.parse(s+'T00:00:00Z')))].sort((a,b)=>a-b);
    assert(dates.length&&dates.every(Number.isFinite),"Invalid session coverage for "+asset);
    const selections=MODES.flatMap(mode=>SIDES.flatMap(side=>FRAMES.map(tf=>[mode,side,tf])));
    if(t.valueRejection?.version>=2)for(const side of ['long','short']){
      selections.push(['vp-edge',side,60]);
      for(const tf of FRAMES)if(tf!==60&&t.valueRejection.edgeFrames?.[side]?.[tf])selections.push(['vp-edge',side,tf]);
      for(const tf of FRAMES)if(t.valueRejection.rotations?.[side]?.[tf])selections.push(['vp-rotation',side,tf]);
    }
    if(t.valueMigration?.version===1)for(const tf of FRAMES)if(t.valueMigration.frames[tf])for(const side of SIDES)selections.push(['vp-migrate',side,tf]);
    for(const [mode,side,tf] of selections){
      const rows=mode==='vp-migrate'?t.valueMigration.frames[tf].rows.filter(row=>side==='both'||row[4]===side):
        mode==='vp-edge'?(tf===60?t.valueRejection[side]:t.valueRejection.edgeFrames[side][tf]).rows:mode==='vp-rotation'?t.valueRejection.rotations[side][tf].rows:
        (side==='both'?['long','short']:[side]).flatMap(dir=>t.directional['fa-'+mode+'-'+dir+':'+tf]??[]);
      const out=output.results[[asset,mode,side,tf].join('|')]={n:rows.length,sessions:dates.length};
      const {blocks,reason}=sessionBlocks(t.coverage,rows.map(row=>[row[1],row[3]]));
      if(reason){out.reason=reason;continue;}
      out.m=simulate(blocks);
    }
  }
  return output;
}
if(require.main===module){
  const html=fs.readFileSync(process.argv[2],'utf8');
  const source=html.match(/id="fa-directional-bundle">([\s\S]*?)<\/script>/)?.[1]?.trim();
  assert(source,'Missing Failed Auction replay bundle');
  const tape=JSON.parse(z.gunzipSync(Buffer.from(source,'base64')));
  const output=build(tape,token(source));
  const expandedTrend=process.argv[4]?JSON.parse(z.gunzipSync(Buffer.from(fs.readFileSync(process.argv[4],'utf8').trim(),'base64'))):null;
  const trendSource=html.match(/id="mm-revised-trend-tape"[^>]*>([\s\S]*?)<\/script>/)?.[1]?.trim();
  if(expandedTrend||trendSource){
    const trend=expandedTrend??JSON.parse(z.gunzipSync(Buffer.from(trendSource,'base64')));
    assert(trend.version===1&&trend.assets,"Unsupported Trend Continuation dataset");
    for(const [asset,tape] of Object.entries(trend.assets)){
      const coverage=tape.coverage.map(day=>new Date(day*1000).toISOString().slice(0,10));
      for(const [key,cohort] of Object.entries(tape.tapes)){
        const [id,timeframe='60']=key.split(':');
        const side=cohort.side??(id.endsWith('-long')?'long':'short');
        const rows=cohort.rows.map(trade=>[trade.exitAt%86400===0&&trade.exitAt>trade.entryAt?trade.exitAt-1:trade.exitAt,trade.side*(trade.exit-trade.entry)/trade.unit]);
        const result=output.results[[asset,id,side,timeframe].join('|')]={n:rows.length,sessions:coverage.length};
        const {blocks,reason}=sessionBlocks(coverage,rows);
        if(reason)result.reason=reason;
        else result.m=simulate(blocks);
      }
    }
  }
  const reversalSource=html.match(/id="rf-reviewed-bundle"[^>]*>([\s\S]*?)<\/script>/)?.[1]?.trim();
  if(reversalSource){
    const reversal=JSON.parse(z.gunzipSync(Buffer.from(reversalSource,'base64')));
    for(const [asset,tape] of Object.entries(reversal.assets)){
      for(const [id,event] of Object.entries(tape.events)){
        const side=id.endsWith('-long')?'long':'short';
        for(const [tf,cohort] of Object.entries(event.variants??{})){
          const rows=cohort.rows;
          const result=output.results[[asset,id,side,tf].join('|')]={n:rows.length,sessions:tape.coverage.length};
          const {blocks,reason}=sessionBlocks(tape.coverage,rows.map(row=>[row[1],row[3]]));
          if(reason)result.reason=reason;
          else result.m=simulate(blocks);
        }
      }
    }
  }
  const results=Object.values(output.results);
  assert(results.some(r=>r.m),'Monte Carlo has no usable cohort');
  assert(results.every(r=>!r.m||JSON.stringify(r.m.end)===JSON.stringify(r.m.series.at(-1))),'Chart finish differs from result');
  assert(results.every(r=>!r.m||r.m.races.every(x=>x.stop+x.target+x.neither===PATHS)),'Incomplete first-hit results');
  fs.writeFileSync(process.argv[3],JSON.stringify(output)+'\n');
  console.log('Prepared '+results.filter(r=>r.m).length+' Monte Carlo cohorts ('+HORIZON+' sessions, '+PATHS+' paths each).');
}
module.exports={build,token,simulate};

