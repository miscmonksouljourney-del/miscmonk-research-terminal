/* Daily outlier observations and price-only paper studies. */
const M=require("../catalog-study.js");
const {calculateProfile}=require("../reversal-study.js");
const discovery=require("../outlier-discovery.js");
const DAY=M.DAY;
const rules=[
 ["fa-lower-fail","Failed Auction","Lower reclaim → POC → closes back below value",["reclaim-low","poc","below"],null,-1],
 ["fa-upper-fail","Failed Auction","Upper reclaim → POC → closes back above value",["reclaim-high","poc","above"],null,1],
 ["tc-pdh-fail","Trend Continuation","PDH close above → opposite-side PDH retest held first",["close-pdh","pdh-below"],"pdh-above",-1],
 ["tc-pdl-fail","Trend Continuation","PDL close below → opposite-side PDL retest held first",["close-pdl","pdl-above"],"pdl-below",1],
 ["of-pdh-fail","Order Flow Reversal","PDH retest held below → hourly close above PDH",["pdh-below","close-pdh"],null,1],
 ["of-pdl-fail","Order Flow Reversal","PDL retest held above → hourly close below PDL",["pdl-above","close-pdl"],null,-1]
];
const vwap=[1,-1].flatMap(side=>{
 const sign=side>0?"+":"−";
 return [[2,"holds beyond "+sign+"2σ",side],[1,"closes between "+sign+"2σ and VWAP",0],[3,"closes at or through VWAP",0]]
  .map(([outcome,label,paperSide])=>({id:"vw-"+(side>0?"upper":"lower")+"-"+outcome,label:sign+"3σ 1H close → next 1H "+label,playbook:"VWAP",side,outcome,paperSide}));
});
const catalog=Object.values(M.books).flatMap(book=>book.specs.filter(x=>x.kind==="observation")
 .map(x=>({id:x.id,label:x.label,playbook:book.name,catalog:true,peer:x.id==="ict-smt"})));
const specs=[
 ...rules.map(([id,playbook,label,,,,])=>({id,playbook,label,trade:true})),
 ...vwap.map(({id,playbook,label,side,paperSide})=>({id,playbook,label,vwapSide:side,trade:!!paperSide})),
 ...catalog
];
const round=x=>+x.toFixed(9);
function paper(symbol,b,index,side){
 const [tick,fee]=M.assets[symbol], slip=.0001, confirmed=b[index], next=b[index+1];
 if(!next)return {outcome:"Session ended before entry"};
 const signalRisk=(side>0?confirmed.l:confirmed.h)-side*tick;
 const entry=next.o*(1+side*slip),risk=side*(entry-signalRisk),target=entry+2*side*risk;
 if(!(risk>0&&signalRisk>0&&target>0))return {outcome:"Next open outside stop bracket"};
 let exitTime=b[0].t+DAY,exit=b.at(-1).c,outcome="Session cutoff",ambiguous=false;
 for(let i=index+1;i<b.length;i++){
  const k=b[i],stopHit=side*((side>0?k.l:k.h)-signalRisk)<=0, targetHit=side*((side>0?k.h:k.l)-target)>=0;
  if(side*(k.o-signalRisk)<=0){exit=k.o;exitTime=k.t;outcome="Stop";break;}
  if(side*(k.o-target)>=0){exit=target;exitTime=k.t;outcome="Target";break;}
  if(stopHit||targetHit){exit=stopHit?signalRisk:target;exitTime=k.t+60;outcome=stopHit?"Stop":"Target";ambiguous=stopHit&&targetHit;break;}
 }
 const modeledExit=outcome==="Target"?exit:exit*(1-side*slip);
 return {side,entryAt:next.t,entry:round(entry),stop:round(signalRisk),target:round(target),exitAt:exitTime,exit:round(modeledExit),outcome,ambiguous,
  r:round((side*(modeledExit-entry)-fee*(entry+modeledExit))/risk)};
}
function auction(symbol,b,p){
 let lastOutside=null;
 const pending=rules.map(rule=>({rule,stage:0,done:false})), found=[];
 for(const [i,k] of b.entries()){
  const last=b[i-1],prev=last?.c??k.o,g=new Set;
  if(k.l<=p.POC&&p.POC<=k.h&&!(last&&last.l<=p.POC&&p.POC<=last.h))g.add("poc");
  for(const [key,tag] of [["PDH","pdh"],["PDL","pdl"]]){
   const price=p[key];
   if(k.l<=price&&price<=k.h){
    if(prev>price&&k.c>price)g.add(tag+"-above");
    if(prev<price&&k.c<price)g.add(tag+"-below");
   }
  }
  if((i+1)%60===0){
   if(k.c>p.PDH)g.add("close-pdh");
   if(k.c<p.PDL)g.add("close-pdl");
   if(k.c>p.VAH||k.c<p.VAL){lastOutside=k.c>p.VAH?"high":"low";g.add(lastOutside==="high"?"above":"below");}
   else if(k.c>p.VAL&&k.c<p.VAH){if(lastOutside)g.add("reclaim-"+lastOutside);lastOutside=null;}
  }
  for(const t of pending){
   const [id,,,stages,blocked,side]=t.rule;
   if(t.done)continue;
   if(t.stage&&blocked&&g.has(blocked)){t.stage=0;continue;}
   if(g.has(stages[t.stage])&&++t.stage===stages.length){
    t.done=true;found.push([id,60,k.t+60,"Ordered auction sequence confirmed",paper(symbol,b,i,side)]);
   }
  }
 }
 return found;
}
function vwapOutliers(symbol,b){
 let weight=0,mean=0,variance=0;
 const first=new Map(),eligible=[],found=[];
 for(const [i,k] of b.entries()){
  if(k.volume>0){
   const price=(k.h+k.l+k.c)/3,d=price-mean;
   weight+=k.volume;mean+=d*k.volume/weight;variance+=k.volume*d*(price-mean);
  }
  if((i+1)%60||!(variance>0))continue;
  const z=(k.c-mean)/Math.sqrt(variance/weight);
  for(const side of [1,-1]){
   const value=z*side;
   if(!first.has(side)&&value>3&&i+1<b.length){first.set(side,i);continue;}
   if(first.get(side)!==i-60)continue;
   const ending=value>2?2:value<=0?3:1, spec=vwap.find(x=>x.side===side&&x.outcome===ending);
   eligible.push(side);
   found.push([spec.id,60,k.t+60,"Next completed 1H close after the first ±3σ close",spec.paperSide?paper(symbol,b,i,spec.paperSide):null]);
  }
 }
 return {eligible,found};
}
function replay(symbol,b,prior,peer){
 const d=b[0]?.t;
 if(!M.valid(b,d,1440)||!M.valid(prior,d-DAY,1440))throw Error("Incomplete consecutive UTC candles");
 const paired=!!peer&&M.valid(peer.b,d,1440)&&M.valid(peer.prior,d-DAY,1440);
 const profile=calculateProfile(prior.map(x=>({time:x.t,low:x.l,high:x.h,close:x.c,volume:x.volume})),prior[0].t);
 const novel=discovery.scan(b,profile);
 const v=vwapOutliers(symbol,b), rows=[...auction(symbol,b,profile),...v.found,...novel.matches.map(x=>x.row)];
 const tracks=M.scan(symbol,b,prior,-Infinity,paired?peer:null);
 for(const spec of catalog)for(const frame of M.frames){
  const obs=tracks[spec.id+":"+frame].observations[0];
  if(obs)rows.push([spec.id,frame,obs[0],obs[2],null]);
 }
 rows.sort((a,b)=>a[2]-b[2]||a[0].localeCompare(b[0])||a[1]-b[1]);
 return {paired,eligibleVwap:v.eligible,rows,discoveryVersion:novel.version,anchors:novel.anchors,discovered:novel.matches.map(x=>x.spec)};
}
module.exports={replay,specs};
