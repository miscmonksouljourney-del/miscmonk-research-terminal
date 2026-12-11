/* Stable event identities shared by the daily archive and live preview. */
const MMOutlierDiscovery=(()=>{
"use strict";
const version=1,windowMinutes=60;
const levels=["PDH","VAH","POC","VAL","PDL"];
const anchors={
 "fa-up":["Failed Auction","1H reclaim from below value",["POC","VAH"]],
 "fa-down":["Failed Auction","1H reclaim from above value",["POC","VAL"]],
 "tc-up":["Trend Continuation","First 1H close above prior value",["VAH","PDH"]],
 "tc-down":["Trend Continuation","First 1H close below prior value",["VAL","PDL"]],
 "of-up":["Order Flow Reversal","1H sweep below PDL and reclaim",["POC","PDL"]],
 "of-down":["Order Flow Reversal","1H sweep above PDH and reclaim",["POC","PDH"]],
 "vw-up":["VWAP","1H close above the upper 3σ band",[]],
 "vw-down":["VWAP","1H close below the lower 3σ band",[]]
};
const touched=(b,price)=>b&&b.l<=price&&price<=b.h;
function scan(b,p){
 if(!b.length)return {version,anchors:[],matches:[]};
 const windows=[], opportunities=new Set(), matches=new Map();
 let previous=null,lastOutside=null,sigmaSide=0,low=Infinity,high=-Infinity,weight=0,mean=0,variance=0;
 for(let i=0;i<b.length;i++){
  const candle=b[i],closing=(i+1)%60===0,t=candle.t+60;
  if(candle.volume>0){
   const price=(candle.h+candle.l+candle.c)/3,d=price-mean;
   weight+=candle.volume;mean+=d*candle.volume/weight;variance+=candle.volume*d*(price-mean);
  }
  low=Math.min(low,candle.l);high=Math.max(high,candle.h);
  // The setup candle cannot also settle its own follow-on. Same-minute ties stay unordered.
  for(const w of windows){
   if(w.done||i>w.at+windowMinutes)continue;
   const reached=levels.filter(k=>!w.excluded.includes(k)&&touched(candle,p[k])&&!touched(b[i-1],p[k]));
   if(reached.length!==1){if(reached.length>1)w.done=true;continue;}
   const level=reached[0],relative=candle.c>p[level]?"above":candle.c<p[level]?"below":"at";
   const id=["discovery",w.key,level,relative].join(":");
   if(!matches.has(id))matches.set(id,{spec:{id,playbook:anchors[w.key][0],label:anchors[w.key][1]+" → "+level+" touch, minute closes "+relative,anchor:w.key,discovered:true},
    row:[id,60,t,"First eligible new key-level touch within 60 minutes of setup",null]});
   w.done=true;
  }
  if(!closing)continue;
  const c=candle.c,state=c>p.VAH?"above":c<p.VAL?"below":c>p.VAL&&c<p.VAH?"inside":"edge";
  const keys=[];
  if(state==="inside"&&lastOutside){keys.push(lastOutside==="below"?"fa-up":"fa-down");lastOutside=null;}
  if(state==="above"||state==="below"){
   if(previous&&previous!==state)keys.push(state==="above"?"tc-up":"tc-down");
   lastOutside=state;
  }
  if(c>p.PDL&&c<p.PDH&&(low<p.PDL)!==(high>p.PDH))keys.push(low<p.PDL?"of-up":"of-down");
  if(variance>0){
   const z=(c-mean)/Math.sqrt(variance/weight),s=z>3?1:z< -3?-1:0;
   if(s&&s!==sigmaSide)keys.push(s>0?"vw-up":"vw-down");
   sigmaSide=s;
  }
  for(const key of keys){
   if(i+windowMinutes<1440)opportunities.add(key);
   if(i+1<1440)windows.push({key,at:i,excluded:anchors[key][2],done:false});
  }
  previous=state;low=Infinity;high=-Infinity;
 }
 return {version,anchors:[...opportunities],matches:[...matches.values()].filter(x=>opportunities.has(x.spec.anchor))};
}
return {version,scan};
})();
if(typeof module!=="undefined")module.exports=MMOutlierDiscovery;
