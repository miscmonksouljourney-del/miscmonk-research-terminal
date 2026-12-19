/* Fixed trade-count paths using the same consecutive five-session resampling as Performance. */
(function(root){
"use strict";
function sampleVariance(values){
  if(values.length<2||values.some(value=>!Number.isFinite(value)))return null;
  if(values.every(value=>value===values[0]))return 0;
  const mean=values.reduce((a,b)=>a+b,0)/values.length;
  return values.reduce((a,b)=>a+(b-mean)**2,0)/(values.length-1);
}
function varianceLabel(values){
  const v=sampleVariance(values);
  return v===null?"—":new Intl.NumberFormat("en-US",{maximumSignificantDigits:4}).format(v)+" R²";
}
function tradePaths(rows,segments,horizon){
  if(![100,500,1000].includes(horizon))throw Error("Unsupported Monte Carlo trade horizon.");
  if(rows.length<10)return {reason:"At least 10 resolved trades are needed."};
  const daily=new Map(segments.flat().map(d=>[d,[]]));
  for(const [day,r] of rows){
    if(!daily.has(day)||!Number.isFinite(r))return {reason:"Some trade results lack a verified session."};
    daily.get(day).push(r);
  }
  const blocks=[];
  let verifiedBlocks=0;
  const included=new Set();
  for(const segment of segments)for(let i=0;i+5<=segment.length;i++){
    const days=segment.slice(i,i+5);
    const block=days.flatMap(d=>daily.get(d));
    verifiedBlocks++;
    if(block.length){blocks.push(block);for(const day of days)included.add(day);}
  }
  if(verifiedBlocks<3||!blocks.length)return {reason:"At least three verified five-session blocks are needed."};
  if(rows.some(([day])=>!included.has(day)))return {reason:"Some selected trades are outside complete five-session blocks. No trades were silently dropped."};
  const count=1500,step=horizon/100,marks=Array.from({length:101},()=>[]),finish=[],draw=[],underwater=[],losses=[],streaks=[];
  let negative=0;
  for(let p=0;p<count;p++){
    // Independent per-path seed: the same path is extended at longer horizons.
    let seed=Math.imul(p+1,0x9e3779b9)>>>0;
    let j=0,total=0,peak=0,maxDD=0,below=0,longest=0,lossesCount=0,run=0,longRun=0;
    marks[0].push(0);
    while(j<horizon){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      for(const r of blocks[Math.floor(seed/4294967296*blocks.length)]){
        total+=r;peak=Math.max(total,peak);const dip=peak-total;
        maxDD=Math.max(maxDD,dip);below=dip>1e-10?below+1:0;longest=Math.max(longest,below);
        if(r<0){lossesCount++;longRun=Math.max(longRun,++run);}else run=0;
        if(++j%step===0)marks[j/step].push(total);
        if(j===horizon)break;
      }
    }
    finish.push(total);draw.push(maxDD);underwater.push(longest);losses.push(lossesCount);streaks.push(longRun);
    if(total< -1e-10)negative++;
  }
  const qs=a=>{a.sort((x,y)=>x-y);return [.1,.5,.9].map(q=>a[Math.ceil(q*a.length)-1]);};
  return {m:{end:qs(finish),draw:qs(draw)[2],negative:negative/count,series:marks.map(qs),underwater90:qs(underwater)[2],lossCount:qs(losses),lossStreak:qs(streaks)}};
}
function utcSegments(days){
  const result=[];
  let previous=NaN;
  for(const day of [...new Set(days)].sort()){
    const next=Date.parse(day+"T00:00:00Z");
    if(next-previous!==86400000)result.push([]);
    result.at(-1).push(day);previous=next;
  }
  return result;
}
const api={sampleVariance,varianceLabel,tradePaths,utcSegments};
if(typeof module==="object"&&module.exports)module.exports=api;
else root.miscMonkTradeAnalytics=api;
})(typeof globalThis==="undefined"?this:globalThis);
