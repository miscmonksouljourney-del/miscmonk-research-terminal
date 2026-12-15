"use strict";
self.onmessage=({data:{left,right,cover,horizons}})=>{
 const days=[...new Set(cover.map(d=>Date.parse(d+"T00:00:00Z")/86400000))].sort((a,b)=>a-b);
 const ends=new Set(days),blocks=[];
 const [a,b]=[left,right].map(rows=>{
  const sums=new Map();
  for(const [t,v] of rows){const day=Math.floor(t/86400);if(!ends.has(day))return null;sums.set(day,(sums.get(day)??0)+v);}
  return sums;
 });
 if(!a||!b||left.length<10){self.postMessage(null);return;}
 for(let i=0;i+4<days.length;i++)if(days[i+4]===days[i]+4){
  const batch=days.slice(i,i+5);
  blocks.push([a,b].map(series=>{let total=0,high=0,low=0,dd=0;
   for(const day of batch){total+=series.get(day)??0;high=Math.max(high,total);low=Math.min(low,total);dd=Math.max(dd,high-total);}
   return {total,high,low,dd};
  }));
 }
 if(blocks.length<3){self.postMessage(null);return;}
 const paths=1500, horizon=horizons.at(-1);
 const collect=()=>({points:horizons.map(()=>new Float64Array(paths)),draw:new Float64Array(paths),neg:0});
 const results=[collect(),collect()];
 let seed=62147;
 const pick=()=>blocks[((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296*blocks.length)|0];
 for(let run=0;run<paths;run++){
  let eq0=0,eq1=0,peak0=0,peak1=0,draw0=0,draw1=0,j=1;
  for(let day=5;day<=horizon;day+=5){
   const [s,t]=pick();
   if(day<=30){
    draw0=Math.max(draw0,peak0-eq0-s.low,s.dd);peak0=Math.max(peak0,eq0+s.high);
    draw1=Math.max(draw1,peak1-eq1-t.low,t.dd);peak1=Math.max(peak1,eq1+t.high);
   }
   eq0+=s.total;eq1+=t.total;
   if(day===30){
    results[0].draw[run]=draw0;results[1].draw[run]=draw1;
    results[0].neg+=Number(eq0<0);results[1].neg+=Number(eq1<0);
   }
   if(day===horizons[j]){results[0].points[j][run]=eq0;results[1].points[j++][run]=eq1;}
  }
 }
 const quantile=(sorted,p)=>sorted[Math.floor((sorted.length-1)*p)];
 self.postMessage(results.map(q=>({fan:q.points.map(s=>{s.sort();return [.1,.5,.9].map(p=>quantile(s,p));}),
  draw:quantile(q.draw.sort(),.9),negative:q.neg/paths})));
};
