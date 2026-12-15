// Shared deterministic Monte Carlo engine for published Performance and Research replays.
(function () {
'use strict';
const HORIZON=20000,PATHS=1500,BLOCK=5,STEP=200,DAY=864e5;
const PRIOR_HORIZON=2000,INITIAL_SEED=307091;
const nextSeed=seed=>(Math.imul(1664525,seed)+1013904223)>>>0;
// Preserve each existing path's first 2,000 sessions; extensions use the subsequent draws.
let extensionSeed=INITIAL_SEED;
for(let i=0;i<PATHS*PRIOR_HORIZON/BLOCK;i++)extensionSeed=nextSeed(extensionSeed);
const REVIEW=30,GOAL=5,LIMITS=[5,10],EPS=1e-10;
function sessionBlocks(coverage, rows) {
  const dates=[...new Set(coverage.map(s=>Date.parse(s+'T00:00:00Z')))].sort((a,b)=>a-b);
  if (!dates.length || !dates.every(Number.isFinite)) return {reason:'Invalid session coverage.'};
  if (rows.length < 10) return {reason:'At least 10 resolved trades are needed.'};
  const perDay=new Map(dates.map(d=>[d,0]));
  for(const [exit, r] of rows){
    const d=Math.floor(exit*1000/DAY)*DAY;
    if(!perDay.has(d)||!Number.isFinite(r))return {reason:'Some resolved trades have an exit outside verified sessions. No simulation shown.'};
    perDay.set(d,perDay.get(d)+r);
  }
  const blocks=[];
  for(let i=0;i+BLOCK<=dates.length;i++)if(dates[i+BLOCK-1]-dates[i]===(BLOCK-1)*DAY)
    blocks.push(dates.slice(i,i+BLOCK).map(d=>perDay.get(d)));
  if(blocks.length<3)return {reason:'At least three five-session blocks are needed.'};
  return {blocks};
}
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
const api={HORIZON,PATHS,BLOCK,STEP,REVIEW,GOAL,sessionBlocks,simulate};
if(typeof module==='object'&&module.exports)module.exports=api;
else self.miscMonkMonteCarlo=api;
})();
