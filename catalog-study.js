/* Candle research. Closed bars decide signals; the first subsequent minute supplies fills. */
const MMCatalog=(()=>{
"use strict";
const DAY=86400, frames=[60,1,2,3,5,15], fmt=(zone)=>new Intl.DateTimeFormat("en-GB",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const ny=fmt("America/New_York"), london=fmt("Europe/London");
const assets={XAUTUSD:[.01,.000118],BTCUSD:[.5,.00059],ETHUSD:[.05,.00059],SOLUSD:[.0001,.00059]};
const specs={}, books={};
function book(id,name,list){
 const group="research-"+id;books[group]={id:group,name,specs:[]};
 for(const [key,label,rule,kind="trade"] of list){
  const spec={id:key,label,rule,kind,group};specs[key]=spec;books[group].specs.push(spec);
 }
}
book("liquidity","Liquidity Trading",[
 ["liq-reclaim","First sweep and reclaim","Sweep a frozen prior-day high or low and close back inside. Target the untouched opposite edge."],
 ["liq-second","Early entry gets swept","After the first reclaim, confirm a pullback swing, sweep and reclaim that swing, then break structure in the reversal direction. Target the untouched opposite prior-day edge."],
 ["liq-retest","Sweep → reclaim → retest hold","After a prior-day sweep and reclaim, revisit the level from inside and close inside. Target the untouched opposite edge."],
 ["liq-outside","Sweep without reclaim","A bar breaks and closes beyond a prior-day extreme. The next bar closes outside too. Target 2R."],
 ["liq-internal","Internal to external liquidity","Sweep and reclaim a confirmed internal swing inside the prior-day range. Target the opposing prior-day edge."],
 ["liq-dual","Sweep of both range edges","Log the first break of both prior-day extremes, including which side broke first when minute data resolves the order.","observation"],
 ["liq-block","Liquidity Block retest","Research proxy: after a prior-day sweep and reclaim, a displacement CHoCH marks the last opposite candle. Retest that candle’s full range and close back beyond its near edge. Target the opposite prior-day extreme."],
]);
book("smc","SMC · Market Structure",[
 ["smc-bos","BOS continuation","Close beyond a confirmed swing in the direction of the last swing break. Target 2R."],
 ["smc-choch","CHoCH reversal","Close beyond a confirmed swing against the direction of the last swing break. Target 2R."],
 ["smc-retest","CHoCH → retest → BOS","After CHoCH, retest the broken swing from the new side, then require a fresh same-direction break. Target 2R."],
 ["smc-induce","Inducement sweep → structure shift","Sweep and reclaim the most recent opposing swing; within six bars, a CHoCH confirms the reversal. Target 2R."],
 ["smc-ob","Order block mitigation","A displacement structure break marks the most recent opposite candle within five bars. Retest its full range and close back beyond the near edge. Target 2R."],
 ["smc-breaker","Failed order block → breaker retest","Close through the far edge of an active order block, revisit it from the opposite side and close back beyond it. Target 2R."],
 ["smc-mid","Premium or discount reaction","Use the prior-day midpoint as the dealing-range midpoint. Take a CHoCH with close below midpoint for longs or above it for shorts. Target the opposite prior-day edge."],
 ["smc-nested","Nested structure alignment","A lower-frame BOS agrees with the most recent completed 1H swing break. Target 2R."],
]);
book("ict","ICT · Time and Execution",[
 ["ict-raid","Liquidity raid → Market Structure Shift → FVG","Prior-day sweep and reclaim → directional CHoCH → fresh directional fair value gap → first retest rejection. Each stage may take up to six study bars. Target 2R."],
 ["ict-fvg","FVG continuation","A displacement three-candle gap forms. Its first retest touches the gap and closes back beyond the near edge. Target 2R."],
 ["ict-fill","FVG fill-through","On the first retest of a displacement gap, log a completed close through the far edge.","observation"],
 ["ict-inverse","Inverse FVG retest","A displacement gap closes through its far edge; revisit that boundary and close beyond it from the opposite side. Target 2R."],
 ["ict-balanced","Balanced Price Range retest","Intersect two recent opposite displacement gaps. Retest the overlap and close outside it in the direction of the newer gap. Target 2R."],
 ["ict-ote","Optimal Trade Entry retracement","After a directional structure break, measure from the confirmed opposing swing to the impulse close. First reach of the 62–79% zone must close back beyond the shallow edge. Target the impulse close."],
 ["ict-judas","Judas Swing / Power of Three","After the NY 09:30–10:00 opening range, sweep and reclaim an edge before noon NY time. Target the opposite opening-range edge."],
 ...[3,10,14].map(h=>["ict-sb-"+h,"Silver Bullet · "+String(h).padStart(2,"0")+":00 New York","Sweep and reclaim a prior-day level, confirm a directional CHoCH, create a displacement gap and reject its first retest within this one-hour New York window. Target 2R."]),
 ["ict-smt","SMT divergence","Research observation using synchronized minute candles. The asset takes a prior-day extreme while its fixed peer has yet to take the matching extreme. BTC and ETH are peers; SOL uses ETH.","observation"],
]);
book("session","Session / Opening Range",[
 ["ses-or","Opening-range breakout and retest","Freeze the NY 09:30–10:00 opening range. Close beyond an edge, retest from outside and hold before noon NY time. Target 2R."],
 ["ses-fail","Opening-range failed break · midpoint","Before noon NY time, sweep and reclaim the NY opening range. Target its midpoint."],
 ["ses-opp","Opening-range failed break · opposite edge","Use the same NY opening-range sweep and reclaim. Target its opposite edge."],
 ["ses-asia","Asia range sweep in London","Freeze 00:00–06:00 UTC Asia range. During London 08:00–11:00 local, sweep an edge and close back inside. Target the opposite edge."],
 ["ses-london","London range sweep in New York","Freeze London 08:00–12:00 local. During New York 09:30–12:30 local, sweep an edge and close back inside. Target the opposite edge."],
 ["ses-ib","Initial Balance extension or failure","After the New York 09:30–10:30 initial balance, log the first close outside and whether the next study bar holds outside or returns inside.","observation"],
]);
book("profile","Volume Profile / Value Migration",[
 ["vp-migrate","Developing value migrates","Compare completed 30-minute close-binned profiles with the first-hour profile. After a prior-value break, POC and the supporting value edge migrate at least one bin in the same direction. Target 2R."],
 ["vp-no-value","Price breaks without value following","After a close beyond prior value, log the next 30-minute profile check when POC and the supporting value edge have failed to migrate together.","observation"],
 ["vp-lvn","LVN rejection or traversal","On the first qualifying revisit of the frozen prior-day low-volume bin, measure rejection as a close back outside the entry edge. Target 2R."],
 ["vp-through","LVN traversal","Log a first revisit of the prior low-volume bin that closes through the far edge.","observation"],
 ["vp-hvn","HVN acceptance or rotation","Two successive study bars close inside the frozen prior-day POC bin, with the first opening outside. Target the opposite bin edge."],
 ["vp-poc","Naked POC · first touch (observation)","Freeze the previous UTC session’s estimated POC. Count the first subsequent minute range that contains it, through the UTC session cutoff. This counts sessions, not wins.","observation"],
 ["vp-npoc-target","Naked POC · value reclaim → POC","Before the prior UTC POC is touched, require the first candle to trade outside prior value and close back between that value edge and POC. Enter at the next minute open; stop one tick beyond the reclaim candle; target the untouched POC."],
 ["vp-npoc-reject","Naked POC · first-touch rejection","Find the first minute to reach the POC from a known side. If its study candle closes back on the approach side, enter at the next minute open away from POC. Stop one tick beyond the touch candle; target 2R."],
 ["vp-npoc-accept","Naked POC · cross and retest hold","If the first-touch study candle closes across POC, wait up to six study candles for the first retest. It must open and close on the new side without an intervening close back through POC. Enter at the next minute open; stop one tick beyond the retest candle; target 2R."],
]);
const peers={BTCUSD:"ETHUSD",ETHUSD:"BTCUSD",SOLUSD:"ETHUSD"};
const fields=["signal","entryAt","exitAt","trigger","entry","stop","target","exit","outcome","amb","netR","side"];
const timeMinute=(formatter,t)=>{const p=formatter.formatToParts(new Date(t*1000));return 60*+p.find(x=>x.type==="hour").value + +p.find(x=>x.type==="minute").value;};
function valid(b,d,n){
 return n>0&&n<=1440&&b.length===n&&b.every((x,i)=>x.t===d+i*60&&[x.o,x.h,x.l,x.c,x.volume].every(Number.isFinite)&&x.l>0&&x.l<=Math.min(x.o,x.c)&&x.h>=Math.max(x.o,x.c)&&x.volume>=0);
}
function aggregate(b,start,end){
 const x=b.slice(start,end);
 if(!x.length)return null;
 return {i:start,end,t:x[0].t,until:x.at(-1).t+60,o:x[0].o,c:x.at(-1).c,h:Math.max(...x.map(r=>r.h)),l:Math.min(...x.map(r=>r.l))};
}
function profile(b,base=null){
 const lo=base?.lo??Math.min(...b.map(x=>x.l)),hi=base?.hi??Math.max(...b.map(x=>x.h));
 const width=(hi-lo)/60;
 if(!(width>0))return null;
 const bins=new Float64Array(60);
 for(const x of b)bins[Math.min(59,Math.max(0,Math.floor((x.c-lo)/width)))]+=x.volume;
 const total=bins.reduce((a,x)=>a+x,0);
 if(total<=0)return null;
 const peak=bins.indexOf(Math.max(...bins)), level=i=>lo+i*width;
 let left=peak,right=peak,volume=bins[peak];
 while(volume<.7*total&&(left>0||right<59)){
  if((bins[left-1]??-1)>=(bins[right+1]??-1))volume+=bins[--left];else volume+=bins[++right];
 }
 const nodes=Array.from(bins.keys()).filter(i=>i>left&&i<right&&bins[i]>0&&bins[i]<bins[i-1]&&bins[i]<bins[i+1]);
 nodes.sort((a,b)=>bins[a]-bins[b]||Math.abs(a-peak)-Math.abs(b-peak)||a-b);
 const node=nodes[0];
 return {lo,hi,width,POC:level(peak+.5),VAL:level(left),VAH:level(right+1),hvn:[level(peak),level(peak+1)],lvn:node==null?null:[level(node),level(node+1)]};
}
function structure(b,frame){
 const out=[],window=[];
 let high=null,low=null,regime=0;
 for(let end=frame;end<=b.length;end+=frame){
  const bar=aggregate(b,end-frame,end),prior=out.at(-1);
  let direction=0;
  if(high&&prior?.c<=high.price&&bar.c>high.price){direction=1;bar.breakLevel=high.price;high=null;}
  else if(low&&prior?.c>=low.price&&bar.c<low.price){direction=-1;bar.breakLevel=low.price;low=null;}
  bar.direction=direction;
  bar.before=regime;
  bar.event=direction?(regime&&regime!==direction?"CHoCH":regime?"BOS":"first break"):null;
  if(direction)regime=direction;
  bar.regime=regime;
  bar.high=high;bar.low=low;
  window.push(bar);
  if(window.length===5){
   const p=window[2],other=window.filter((_,k)=>k!==2);
   if(other.every(x=>x.h<p.h))high={price:p.h,at:p.until};
   if(other.every(x=>x.l>p.l))low={price:p.l,at:p.until};
   window.shift();
  }
  out.push(bar);
 }
 return out;
}
const touch=(x,r)=>x.l<=r&&x.h>=r;
const merge=(a,b)=>[Math.max(a[0],b[0]),Math.min(a[1],b[1])];
const beforeSide=(band,s)=>band[s===1?1:0];
const farSide=(band,s)=>band[s===1?0:1];
const onSide=(price,level,s)=>s*(price-level)>0;
const swept=(bar,level,s)=>s===1?bar.l<level:bar.h>level;
const extreme=(bar,s)=>s===1?bar.l:bar.h;
function sweep(bar,range){
 if(!range)return null;
 const long=bar.l<range.l&&bar.c>range.l&&bar.c<range.h;
 const short=bar.h>range.h&&bar.c<range.h&&bar.c>range.l;
 return long===short?null:long?1:-1;
}
function scan(symbol,b,prior,activation=-Infinity,peer=null){
 const origin=b[0].t,n=b.length,[tick,fee]=assets[symbol],slip=.0001;
 const priorRange=aggregate(prior,0,prior.length),vp=profile(prior),fixed={lo:priorRange.l,hi:priorRange.h};
 const map=(formatter,h)=>{const index=b.findIndex(x=>timeMinute(formatter,x.t)===h);return index<0?null:index;};
 const nyOpen=map(ny,570),lonOpen=map(london,480),lonEnd=map(london,720);
 const ready=(left,right)=>left!=null&&right<=n&&left<right?aggregate(b,left,right):null;
 const opening=ready(nyOpen,nyOpen+30),ib=ready(nyOpen,nyOpen+60),asia=ready(0,360),lon=ready(lonOpen,lonEnd??Infinity);
 const localNY=b.map(x=>timeMinute(ny,x.t)),localLondon=b.map(x=>timeMinute(london,x.t));
 const hourly=structure(b,60);const developing=new Map();
 if(vp)for(let end=60;end<=n;end+=30)developing.set(end,profile(b.slice(0,end),fixed));
 const baseline=developing.get(60);
 const beforeHigh=new Array(n+1),beforeLow=new Array(n+1);
 beforeHigh[0]=-Infinity;beforeLow[0]=Infinity;
 for(let i=0;i<n;i++){beforeHigh[i+1]=Math.max(beforeHigh[i],b[i].h);beforeLow[i+1]=Math.min(beforeLow[i],b[i].l);}
 const touches=[b.findIndex(x=>x.l<priorRange.l),b.findIndex(x=>x.h>priorRange.h)];
 const peerRange=peer?aggregate(peer.prior,0,peer.prior.length):null;
 const peerHigh=peer?new Array(n+1):null,peerLow=peer?new Array(n+1):null;
 if(peerHigh){
  peerHigh[0]=-Infinity;peerLow[0]=Infinity;
  for(let i=0;i<n;i++){peerHigh[i+1]=Math.max(peerHigh[i],peer.b[i].h);peerLow[i+1]=Math.min(peerLow[i],peer.b[i].l);}
 }
 const out={};
 const firstPOCTouch=vp?b.findIndex(x=>touch(x,vp.POC)):-1;
 const touchApproach=firstPOCTouch<0?0:Math.sign(b[firstPOCTouch].o-vp.POC);
 for(const frame of frames){
  const bars=frame===60?hourly:structure(b,frame);
  const candidates={},observations={},mem={};
  const add=(id,k,side,stop,target,trigger)=>{
   if(k.until<activation)return;
   (candidates[id]??=[]).push({signal:k.until,index:k.end,side,stop:stop-side*tick,target,trigger});
  };
  const observed=(id,t,text,side=0)=>{
   if(t>=activation)(observations[id]??=[]).push([t,t,text,side]);
  };
  if(touches.every(i=>i>=0)){
   const time=Math.max(...touches), first=touches[0]===touches[1]?"Both extremes in the same minute · order unknown":touches[0]<touches[1]?"Prior low swept first":"Prior high swept first";
   observed("liq-dual",b[time].t+60,first);
  }
  if(firstPOCTouch>=0)observed("vp-poc",b[firstPOCTouch].t+60,"First minute-range touch of frozen prior POC");
  let pocReclaimed=false, pocCross=null;
  let hour=0, hourSide=0, fvg=null, flipped=null, balanced=null, order=null, breaker=null,block=null;
  let raid=null, choch=null, induced=null, ote=null, orBreak=null, ibBreak=null, lvnSeen=false, noValue=false, migrated=false;
  for(let j=0;j<bars.length;j++){
   const k=bars[j], previous=bars[j-1],s=k.direction;
   while(hour<hourly.length&&hourly[hour].until<=k.until){hourSide=hourly[hour].regime;hour++;}
   const near=j>=10?bars.slice(j-10,j):[];
   const displaced=near.length&&Math.abs(k.c-k.o)>=near.reduce((v,x)=>v+x.h-x.l,0)/near.length;
   // One prior-session level per UTC day. A candle reaching it cannot also arm a trade toward it.
   if(vp&&vp.VAL<vp.POC&&vp.POC<vp.VAH){
    const level=vp.POC;
    if(k.until>=activation&&(firstPOCTouch<0||firstPOCTouch>=k.end)&&!pocReclaimed){
     const d=k.l<vp.VAL&&k.c>vp.VAL&&k.c<level?1:k.h>vp.VAH&&k.c<vp.VAH&&k.c>level?-1:0;
     // Reject gap-through bars that closed on the opposite side without showing a touch.
     if(d&&d*(level-k.o)>0&&d*(level-k.c)>0){
      add("vp-npoc-target",k,d,extreme(k,d),level,"Value reclaim toward untouched POC");pocReclaimed=true;
     }
    }
    if(touchApproach&&firstPOCTouch>=k.i&&firstPOCTouch<k.end){
     if(onSide(k.c,level,touchApproach))add("vp-npoc-reject",k,touchApproach,extreme(k,touchApproach),null,"First-touch rejection");
     else if(onSide(k.c,level,-touchApproach))pocCross={j,d:-touchApproach};
    }else if(pocCross){
     const {d,j:cross}=pocCross;
     if(j-cross>6||!onSide(k.c,level,d))pocCross=null;
     else if(touch(k,level)){
      if(onSide(k.o,level,d))add("vp-npoc-accept",k,d,extreme(k,d),null,"First retest held after POC cross");
      pocCross=null;
     }
    }
   }
   const sw=sweep(k,priorRange);
   const edge=d=>d>0?priorRange.l:priorRange.h, opposite=d=>edge(-d);
   const untouched=d=>d>0?beforeHigh[k.end]<priorRange.h:beforeLow[k.end]>priorRange.l;
   if(peerRange){
    if(touches[0]>=k.i&&touches[0]<k.end&&peerLow[k.end]>=peerRange.l)observed("ict-smt",k.until,"Prior low swept while "+peers[symbol]+" held its prior low",1);
    if(touches[1]>=k.i&&touches[1]<k.end&&peerHigh[k.end]<=peerRange.h)observed("ict-smt",k.until,"Prior high swept while "+peers[symbol]+" held its prior high",-1);
   }
   if(sw){
    if(!mem[sw]){
     mem[sw]={bar:k,stage:"swing"};
     if(untouched(sw))add("liq-reclaim",k,sw,extreme(k,sw),opposite(sw),"Reclaim close");
     else observed("liq-reclaim",k.until,"Skip · opposite prior-day edge already touched",sw);
    }
    raid={j,side:sw,shift:null,window:Math.floor(localNY[k.i]/60)};
   }
   for(const d of [1,-1]){
    const m=mem[d], level=edge(d), pull=d>0?k.low:k.high;
    if(m&&k.i>=m.bar.end){
     if(!m.retested&&onSide(k.o,level,d)&&swept(k,level,d)&&onSide(k.c,level,d)){
      m.retested=true;
      if(untouched(d))add("liq-retest",k,d,extreme(k,d),opposite(d),"Reclaimed level held");
      else observed("liq-retest",k.until,"Skip · opposite prior-day edge already touched",d);
     }
     if(m.stage==="swing"&&pull?.at>m.bar.until){m.pull=pull.price;m.stage="sweep";}
     if(m.stage==="sweep"&&swept(k,m.pull,d)&&onSide(k.c,m.pull,d)){m.stop=extreme(k,d);m.stage="break";m.at=k.end;}
     if(m.stage==="break"&&k.i>=m.at){
      if(swept(k,m.stop,d)){m.stage="done";observed("liq-second",k.until,"Skip · second sweep extreme broken before confirmation",d);}
      else if(s===d){
       m.stage="done";
       if(untouched(d))add("liq-second",k,d,m.stop,opposite(d),k.event);
       else observed("liq-second",k.until,"Skip · opposite prior-day edge already touched",d);
      }
     }
    }
    if(previous&&j>=2&&onSide(k.c,opposite(d),d)&&onSide(previous.c,opposite(d),d)&&!onSide(bars[j-2].c,opposite(d),d))
     add("liq-outside",k,d,extreme(previous,d),null,"Second outside close");
    if(pull&&pull.price>priorRange.l&&pull.price<priorRange.h&&swept(k,pull.price,d)&&onSide(k.c,pull.price,d)){
     induced={j,side:d,stop:extreme(k,d)};
     add("liq-internal",k,d,extreme(k,d),opposite(d),"Internal swing reclaim");
    }
   }
   if(s){
    const stop=extreme(k,s), midpoint=(priorRange.h+priorRange.l)/2;
    if(k.event==="BOS"){
     add("smc-bos",k,s,stop,null,"BOS");
     if(frame!==60&&hourSide===s)add("smc-nested",k,s,stop,null,"BOS with 1H alignment");
    }
    if(k.event==="CHoCH"){
     if(raid&&raid.side===s&&j-raid.j<=6)raid.shift=j;
     add("smc-choch",k,s,stop,null,"CHoCH");
     if(induced?.side===s&&j>induced.j&&j-induced.j<=6)add("smc-induce",k,s,induced.stop,null,"CHoCH after sweep");
     if(!onSide(k.c,midpoint,s))add("smc-mid",k,s,stop,opposite(s),"CHoCH in prior-day half");
     choch={level:k.breakLevel,side:s,retest:null,j};
    }
    const anchor=s>0?k.low:k.high;
    if(anchor&&onSide(k.c,anchor.price,s)){
     const zone=merge([0,Infinity],[Math.min(k.c-s*.79*Math.abs(k.c-anchor.price),k.c-s*.62*Math.abs(k.c-anchor.price)),Math.max(k.c-s*.79*Math.abs(k.c-anchor.price),k.c-s*.62*Math.abs(k.c-anchor.price))]);
     ote={j,s,zone,stop:anchor.price,target:k.c};
    }
    if(displaced){
     const src=bars.slice(Math.max(0,j-5),j).findLast(r=>!onSide(r.c,r.o,s));
     if(src){
      order={j,s,band:[src.l,src.h],used:false};
      if(k.event==="CHoCH"&&raid?.shift===j)block={...order};
     }
    }
   }
   if(choch&&j>choch.j&&j-choch.j<=12){
    const d=choch.side,l=choch.level;
    if(!onSide(k.c,l,d))choch=null;
    else if(choch.retest!=null&&s===d){add("smc-retest",k,d,choch.retest,null,"BOS after retest");choch=null;}
    else if(choch.retest==null&&onSide(k.o,l,d)&&swept(k,l,d))choch.retest=extreme(k,d);
   }
   if(ote&&j>ote.j&&j-ote.j<=12&&k.l<=ote.zone[1]&&k.h>=ote.zone[0]){
    if(onSide(k.c,beforeSide(ote.zone,ote.s),ote.s)&&onSide(k.c,k.o,ote.s))
     add("ict-ote",k,ote.s,ote.stop,ote.target,"Retracement rejection");
    else observed("ict-ote",k.until,"Skip · first retracement did not reject",ote.s);
    ote=null;
   }
   function revisit(zone,fillId,breakId){
    if(!zone||j<=zone.j||j-zone.j>16)return zone;
    const d=zone.s, band=zone.band, near=beforeSide(band,d), far=farSide(band,d);
    const overlapping=k.l<=band[1]&&k.h>=band[0];
    if(!onSide(k.c,far,d)){
     if(overlapping&&breakId==="ict-fill"&&!zone.used)observed(breakId,k.until,"First retest closed through the far edge",d);
     if(fillId==="ict-fvg")flipped={j,s:-d,band,used:false};
     if(fillId==="smc-ob")breaker={j,s:-d,band,used:false};
     return null;
    }
    if(!zone.used&&overlapping&&onSide(k.o,near,d)&&onSide(k.c,near,d)){
     const stop=d>0?Math.min(k.l,far):Math.max(k.h,far);
     if(fillId!=="liq-block"||untouched(d))add(fillId,k,d,stop,fillId==="liq-block"?opposite(d):null,"First retest rejection");
     else observed(fillId,k.until,"Skip · opposite prior-day edge already touched",d);
     if(fillId==="ict-fvg"&&zone.raid&&j-zone.j<=6){
      add("ict-raid",k,d,extreme(k,d),null,"Raid, shift and FVG");
      const window=zone.raid.window;
      if([3,10,14].includes(window)&&zone.raid.sameWindow&&Math.floor(localNY[k.i]/60)===window&&Math.floor(localNY[k.end-1]/60)===window)
       add("ict-sb-"+window,k,d,extreme(k,d),null,"Silver Bullet retest");
     }
    }
    if(overlapping)zone.used=true;
    return zone;
   }
   block=revisit(block,"liq-block");order=revisit(order,"smc-ob");breaker=revisit(breaker,"smc-breaker");
   fvg=revisit(fvg,"ict-fvg","ict-fill");flipped=revisit(flipped,"ict-inverse");balanced=revisit(balanced,"ict-balanced");
   if(j>=2&&previous&&near.length&&Math.abs(previous.c-previous.o)>=near.reduce((v,x)=>v+x.h-x.l,0)/near.length){
    const first=bars[j-2], gap=k.l>first.h?{j,s:1,band:[first.h,k.l]}:k.h<first.l?{j,s:-1,band:[k.h,first.l]}:null;
    if(gap){
     if(fvg&&fvg.s!==gap.s&&j-fvg.j<=12){
      const band=merge(fvg.band,gap.band);
      if(band[0]<band[1])balanced={j,s:gap.s,band,used:false};
     }
     if(raid?.shift!=null&&raid.side===gap.s&&j-raid.shift<=6)gap.raid={...raid,sameWindow:Math.floor(localNY[bars[raid.shift].end-1]/60)===raid.window&&Math.floor(localNY[k.end-1]/60)===raid.window};
     fvg={...gap,used:false};
    }
   }
   if(opening&&k.i>=opening.end&&localNY[k.end-1]<720){
    const d=sweep(k,opening);
    if(d){
     const goal=d>0?opening.h:opening.l;
     add("ses-fail",k,d,extreme(k,d),(opening.h+opening.l)/2,"Opening range reclaim");
     add("ses-opp",k,d,extreme(k,d),goal,"Opening range reclaim");
     add("ict-judas",k,d,extreme(k,d),goal,"Opening range raid reclaimed");
    }
    const bias=k.c>opening.h?1:k.c<opening.l?-1:0;
    if(orBreak){
     const d=orBreak,n=d>0?opening.h:opening.l;
     if(bias!==d)orBreak=null;
     else if(onSide(k.o,n,d)&&swept(k,n,d)){add("ses-or",k,d,extreme(k,d),null,"Breakout retest held");orBreak=null;}
    }
    if(bias&&!orBreak&&previous&&(!onSide(previous.c,bias>0?opening.h:opening.l,bias)))orBreak=bias;
   }
   if(asia&&k.i>=asia.end&&localLondon[k.i]>=480&&localLondon[k.end-1]<660){
    const d=sweep(k,asia);if(d)add("ses-asia",k,d,extreme(k,d),d>0?asia.h:asia.l,"Asia edge reclaimed");
   }
   if(lon&&k.i>=lon.end&&localNY[k.i]>=570&&localNY[k.end-1]<750){
    const d=sweep(k,lon);if(d)add("ses-london",k,d,extreme(k,d),d>0?lon.h:lon.l,"London edge reclaimed");
   }
   if(ib&&k.i>=ib.end){
    if(ibBreak&&!ibBreak.done){
     observed("ses-ib",k.until,onSide(k.c,ibBreak.edge,ibBreak.side)?"Next close held beyond initial balance":"Next close returned through the initial-balance edge",ibBreak.side);ibBreak.done=true;
    }
    if(!ibBreak&&(k.c>ib.h||k.c<ib.l))ibBreak={side:k.c>ib.h?1:-1,edge:k.c>ib.h?ib.h:ib.l,done:false};
   }
   if(vp?.lvn&&!lvnSeen){
    const [lo,hi]=vp.lvn,d=k.o>hi?1:k.o<lo?-1:0;
    if(d&&touch(k,d>0?hi:lo)){
     lvnSeen=true;
     if(onSide(k.c,d>0?hi:lo,d))add("vp-lvn",k,d,extreme(k,d),null,"First LVN edge rejected");
     else if(onSide(k.c,d>0?lo:hi,-d))observed("vp-through",k.until,"First LVN revisit crossed the entire zone",-d);
    }
   }
   if(vp&&previous){
    const [lo,hi]=vp.hvn,d=previous.o<lo?1:previous.o>hi?-1:0;
    if(d&&[previous.c,k.c].every(x=>x>lo&&x<hi))add("vp-hvn",k,d,d>0?lo:hi,d>0?hi:lo,"Two closes in POC bin");
   }
   const dev=developing.get(k.end);
   if(vp&&dev&&baseline&&k.end>60){
    const d=k.c>vp.VAH?1:k.c<vp.VAL?-1:0;
    const e=d>0?"VAL":"VAH";
    if(d){
     const following=d*(dev.POC-baseline.POC)>=vp.width*.99&&d*(dev[e]-baseline[e])>=vp.width*.99;
     if(following&&!migrated){add("vp-migrate",k,d,extreme(k,d),null,"POC and value edge migrated");migrated=true;}
     else if(!following&&!noValue){observed("vp-no-value",k.until,"Price outside prior value without confirmed migration",d);noValue=true;}
    }
   }
  }
  for(const spec of Object.values(specs)){
   if(spec.kind==="pending")continue;
   const rows=[],skip=[],seen=observations[spec.id]??[];
   let open=null,busyUntil=0;
   for(const setup of candidates[spec.id]??[]){
    const {index,signal,side,stop,trigger}=setup;
    if(index<busyUntil){skip.push([signal,signal,"Track already open"]);continue;}
    if(index===n){if(n===1440)skip.push([signal,signal,"Session cutoff before entry"]);continue;}
    const entry=b[index].o*(1+side*slip),risk=side*(entry-stop);
    const target=setup.target??entry+side*2*risk;
    if(!(risk>0&&stop>0&&target>0&&side*(target-entry)>0)){skip.push([signal,signal,"Next open outside stop or target"]);continue;}
    const trade={signal,entryAt:b[index].t,trigger,entry,stop,target,side};
    let result=null;
    for(let i=index;i<n;i++){
     const x=b[i], hit=side*(extreme(x,-side)-target)>=0, loss=side*(extreme(x,side)-stop)<=0;
     if(!onSide(x.o,stop,side))result=[x.t,x.o,"stop",false];
     else if(!onSide(x.o,target,-side))result=[x.t,target,"target",false];
     else if(loss)result=[x.t+60,stop,"stop",hit];
     else if(hit)result=[x.t+60,target,"target",false];
     if(result){busyUntil=i+1;break;}
    }
    if(!result&&n===1440){result=[origin+DAY,b.at(-1).c,"session cutoff",false];busyUntil=n;}
    if(!result){open=trade;busyUntil=n;continue;}
    const [exitAt,raw,outcome,amb]=result,exit=raw*(outcome==="target"?1:1-side*slip);
    rows.push({...trade,exitAt,exit,outcome,amb,netR:(side*(exit-entry)-fee*(entry+exit))/risk});
   }
   for(const obs of seen)if(obs[2].startsWith("Skip · "))skip.push([obs[0],obs[1],obs[2].slice(7)]);
   out[spec.id+":"+frame]={rows,skip,observations:seen.filter(x=>!x[2].startsWith("Skip · ")),open,
    pending:n<1440&&(candidates[spec.id]??[]).some(x=>x.index===n)&&!open?"next minute open":null};
  }
 }
 return out;
}
return {DAY,frames,assets,peers,books,specs,valid,fields,scan};
})();
if(typeof module!=="undefined")module.exports=MMCatalog;
