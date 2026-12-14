// Build-time Monte Carlo. Fixed parameters; the dashboard only reads the result.
'use strict';
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const HORIZON=20000,PATHS=1500,BLOCK=5,STEP=200,DAY=864e5;
const PRIOR_HORIZON=2000,INITIAL_SEED=307091;
const nextSeed=seed=>(Math.imul(1664525,seed)+1013904223)>>>0;
// Preserve each existing path's first 2,000 sessions; extensions use the subsequent draws.
let extensionSeed=INITIAL_SEED;
for(let i=0;i<PATHS*PRIOR_HORIZON/BLOCK;i++)extensionSeed=nextSeed(extensionSeed);
const REVIEW=30,GOAL=5,LIMITS=[5,10],EPS=1e-10;
const FRAMES=[60,1,2,3,5,15], MODES=['base','rotation','close'], SIDES=['both','long','short'];
const token=s=>[s.length,s.slice(0,32),s.slice(-32)].join(':');
function simulate(blocks){
  const ends=[],draw=[],underwater=[],races=LIMITS.map(limit=>({limit,stop:0,target:0,neither:0})),marks=Array.from({length:HORIZON/STEP+1},()=>[]);
  let seed=INITIAL_SEED,extension=extensionSeed,negative=0;
  const pick=(n,j)=>Math.floor((j<PRIOR_HORIZON?(seed=nextSeed(seed)):(extension=nextSeed(extension)))/4294967296*n);
  for(let p=0;p<PATHS;p++){
    let sum=0,peak=0,dd=0,j=0,below=0,longest=0,nextMark=STEP;
    const first=LIMITS.map(()=>null);
    marks[0].push(0);
    while(j<HORIZON)for(const r of blocks[pick(blocks.length,j)]){
      sum+=r;peak=Math.max(sum,peak);const dip=peak-sum;dd=Math.max(dd,dip);j++;
      below=dip>EPS?below+1:0;longest=Math.max(longest,below);
      if(j<=REVIEW)for(let i=0;i<LIMITS.length;i++)if(first[i]===null){
        if(dip>=LIMITS[i]-EPS)first[i]='stop';
        else if(sum>=GOAL-EPS)first[i]='target';
      }
      if(j===nextMark){marks[j/STEP].push(sum);nextMark+=STEP;}
      if(j===HORIZON)break;
    }
    ends.push(sum);draw.push(dd);underwater.push(longest);if(sum< -EPS)negative++;
    first.forEach((outcome,i)=>races[i][outcome??'neither']++);
  }
  const quantiles=arr=>{arr.sort((a,b)=>a-b);return [.1,.5,.9].map(q=>Number(arr[Math.ceil(q*arr.length)-1].toFixed(8)));};
  return {end:quantiles(ends),draw:quantiles(draw)[2],negative:negative/PATHS,series:marks.map(quantiles),
    underwater90:quantiles(underwater)[2],races};
}
function build(tape,source){
  assert(tape.version===6&&tape.assets,"Unsupported Failed Auction dataset");
  const output={version:3,source,horizon:HORIZON,paths:PATHS,step:STEP,block:BLOCK,review:REVIEW,goal:GOAL,results:{}};
  for(const [asset,t] of Object.entries(tape.assets)){
    const dates=[...new Set(t.coverage.map(s=>Date.parse(s+'T00:00:00Z')))].sort((a,b)=>a-b);
    assert(dates.length&&dates.every(Number.isFinite),"Invalid session coverage for "+asset);
    const selections=MODES.flatMap(mode=>SIDES.flatMap(side=>FRAMES.map(tf=>[mode,side,tf])));
    if(t.valueRejection?.version>=2)for(const side of ['long','short']){
      selections.push(['vp-edge',side,60]);
      for(const tf of FRAMES)if(t.valueRejection.rotations?.[side]?.[tf])selections.push(['vp-rotation',side,tf]);
    }
    if(t.valueMigration?.version===1)for(const tf of FRAMES)if(t.valueMigration.frames[tf])for(const side of SIDES)selections.push(['vp-migrate',side,tf]);
    for(const [mode,side,tf] of selections){
      const rows=mode==='vp-migrate'?t.valueMigration.frames[tf].rows.filter(row=>side==='both'||row[4]===side):
        mode==='vp-edge'?t.valueRejection[side].rows:mode==='vp-rotation'?t.valueRejection.rotations[side][tf].rows:
        (side==='both'?['long','short']:[side]).flatMap(dir=>t.directional['fa-'+mode+'-'+dir+':'+tf]??[]);
      const out=output.results[[asset,mode,side,tf].join('|')]={n:rows.length,sessions:dates.length};
      if(rows.length<10){out.reason='At least 10 resolved trades are needed.';continue;}
      const perDay=new Map(dates.map(d=>[d,0]));
      let valid=true;
      for(const row of rows){
        const d=Math.floor(row[1]*1000/DAY)*DAY;
        if(!perDay.has(d)||!Number.isFinite(row[3])){valid=false;break;}
        perDay.set(d,perDay.get(d)+row[3]);
      }
      if(!valid){out.reason='Some resolved trades have an exit outside verified sessions. No simulation shown.';continue;}
      const blocks=[];
      for(let i=0;i+BLOCK<=dates.length;i++)if(dates[i+BLOCK-1]-dates[i]===(BLOCK-1)*DAY)
        blocks.push(dates.slice(i,i+BLOCK).map(d=>perDay.get(d)));
      if(blocks.length<3){out.reason='At least three five-session blocks are needed.';continue;}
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
  const results=Object.values(output.results);
  assert(results.some(r=>r.m),'Monte Carlo has no usable cohort');
  assert(results.every(r=>!r.m||JSON.stringify(r.m.end)===JSON.stringify(r.m.series.at(-1))),'Chart finish differs from result');
  assert(results.every(r=>!r.m||r.m.races.every(x=>x.stop+x.target+x.neither===PATHS)),'Incomplete first-hit results');
  fs.writeFileSync(process.argv[3],JSON.stringify(output)+'\n');
  console.log('Prepared '+results.filter(r=>r.m).length+' Monte Carlo cohorts ('+HORIZON+' sessions, '+PATHS+' paths each).');
}
module.exports={build,token,simulate};
