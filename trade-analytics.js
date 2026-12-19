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
  for(const segment of segments){
    if(!segment.length)continue;
    // Keep short verified runs intact (e.g. between CME coverage gaps).
    const size=Math.min(segment.length,5);
    for(let i=0;i+size<=segment.length;i++){
      const block=segment.slice(i,i+size).flatMap(d=>daily.get(d));
      verifiedBlocks++;
      if(block.length)blocks.push(block);
    }
  }
  if(verifiedBlocks<3||!blocks.length)return {reason:"At least three verified session blocks are needed."};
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
function winInterval(wins,n){
  if(!Number.isInteger(n)||!Number.isInteger(wins)||n<=0||wins<0||wins>n)return null;
  const p=wins/n,z=1.96,den=1+z*z/n;
  const center=(p+z*z/(2*n))/den;
  const margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den;
  return [Math.max(0,center-margin),Math.min(1,center+margin)];
}
function winIntervalLabel(wins,n){
  if(n<10)return "—";
  return winInterval(wins,n)?.map(p=>(p*100).toFixed(1)+"%").join(" to ")??"—";
}
const api={sampleVariance,varianceLabel,tradePaths,utcSegments,winInterval,winIntervalLabel};
if(typeof module==="object"&&module.exports)module.exports=api;
else root.miscMonkTradeAnalytics=api;
})(typeof globalThis==="undefined"?this:globalThis);
