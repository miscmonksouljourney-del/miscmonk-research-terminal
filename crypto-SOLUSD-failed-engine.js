window.miscMonkCryptoFailedEngine=window.miscMonkCryptoFailedEngine||{};
window.miscMonkCryptoFailedEngine["SOLUSD"]=(function(){
"use strict";const DAY=86400,daySeconds=DAY,TICK=0.0001,FEE=.00059,SLIP=.0001; const assert=x=>{if(!x)throw Error("FA structure invariant");};
function calculateProfile(candles, start) {
  const rows = candles.filter(row => Number(row.time) >= start && Number(row.time) < start + daySeconds)
    .map(row => [row.time, row.low, row.high, row.close, row.volume]
      .map(value => value == null || value === "" ? NaN : Number(value)))
    .sort((a, b) => a[0] - b[0]);
  if (rows.length !== 1440 || rows.some(([time, low, high, close, volume], index) =>
    time !== start + index * 60 || ![low, high, close, volume].every(Number.isFinite) ||
    low <= 0 || close < low || close > high || volume < 0)) {
    throw new Error("Previous UTC day has incomplete or invalid minute candles.");
  }

  // Match the data engine's experimental 1,000-row, 70% volume profile.
  const PDL = Math.min(...rows.map(row => row[1]));
  const PDH = Math.max(...rows.map(row => row[2]));
  const total = rows.reduce((sum, row) => sum + row[4], 0);
  if (PDH <= PDL || total <= 0) throw new Error("Previous-day volume profile is unavailable.");

  const bins = new Float64Array(1000);
  const step = (PDH - PDL) / bins.length;
  const bin = price => Math.max(0, Math.min(bins.length - 1, Math.floor((price - PDL) / step)));
  for (const [, low, high, close, volume] of rows) {
    if (low === high) {
      bins[bin(close)] += volume;
      continue;
    }
    for (let i = bin(low); i <= bin(high); i++) {
      const overlap = Math.max(0, Math.min(high, PDL + (i + 1) * step) - Math.max(low, PDL + i * step));
      bins[i] += volume * overlap / (high - low);
    }
  }
  const allocated = bins.reduce((sum, volume) => sum + volume, 0);
  if (Math.abs(allocated - total) > Math.max(total * 1e-9, 1e-7)) {
    throw new Error("Previous-day volume profile failed its volume check.");
  }

  const midpoint = (bins.length - 1) / 2;
  let peak = 0;
  for (let i = 1; i < bins.length; i++) {
    if (bins[i] > bins[peak] || (bins[i] === bins[peak] &&
      Math.abs(i - midpoint) < Math.abs(peak - midpoint))) peak = i;
  }
  let left = peak, right = peak, covered = bins[peak];
  while (covered < 0.7 * total && (left > 0 || right < bins.length - 1)) {
    if ((bins[left - 1] ?? -1) >= (bins[right + 1] ?? -1)) covered += bins[--left];
    else covered += bins[++right];
  }
  return {PDL, PDH, VAL: PDL + left * step, POC: PDL + (peak + 0.5) * step,
    VAH: right === bins.length - 1 ? PDH : PDL + (right + 1) * step};
}

function verify(b,d,n){
 return Number.isInteger(d)&&d%DAY===0&&Array.isArray(b)&&n>0&&n<=1440&&b.length===n&&b.every((x,i)=>x.t===d+60*i&&[x.o,x.h,x.l,x.c,x.volume].every(Number.isFinite)&&x.l>0&&x.l<=Math.min(x.o,x.c)&&x.h>=Math.max(x.o,x.c)&&x.volume>=0);
}
const FAReturn=(()=>{
const validEntry=(x,p)=>p.side*(p.target-x)>0&&p.side*(x-p.stop)>0;
const openExit=(p,o)=>p.side*(o-p.stop)<=0?"stop":p.side*(o-p.target)>=0?"target":null;
const stopTouch=(p,b)=>p.side===1?b.l<=p.stop:b.h>=p.stop;
const tpTouch=(p,b)=>p.side===1?b.h>=p.target:b.l<=p.target;
function run(mode,minuteMap,firsts,start,until,activation){
 let pos=null,idea=null;
 const out={first:[],follow:[],skips:[],flow:{notConfirmedByCutoff:0,notFilledByCutoff:0,overwritten:0,confirmationPastTarget:0,targetBeforeRetest:0,confirmation:0,dataGap:0},pending:null};
 function close(key,t,intrabar){
  const p=pos;
  const risk=p.side*(p.entry-p.stop),rr=key==="target"?p.side*(p.target-p.entry)/risk:key==="stop"?-1:null;
  (p.leg===1?out.first:out.follow).push({...p,key,exitAt:t,exitOpen:minuteMap.get(t)?.o,rr});
  pos=null;
  if(mode==="none"||mode==="rotation"||p.leg!==1||key!=="target"||t<activation)return;
  const nextSide=-p.side;
  idea={side:nextSide,poc:p.target,stop:nextSide===1?p.p.VAL:p.p.VAH,target:nextSide===1?p.p.VAH:p.p.VAL,parent:p.t,firstConfirmAfter:intrabar?t+60:t+1};
 }
 function expire(key,t){out.skips.push({...idea,leg:2,key,t,rr:null});idea=null;}
 function fillRetest(t){pos={...idea,leg:2,entry:idea.poc,t};idea=null;}
 for(let t=start;t<=until;t+=60){
  const b=minuteMap.get(t),prior=minuteMap.get(t-60);
  if(!b&&t<until){if(pos){close("data_gap",t,false);}if(idea){out.flow.dataGap++;expire("data_gap",t);}continue;}
  if(pos&&b){const k=openExit(pos,b.o);if(k)close(k,t,false);}
  let armNow=false;
  if(!pos&&idea&&!idea.confirm&&t%3600===0&&prior&&t>=idea.firstConfirmAfter&&idea.side*(prior.c-idea.poc)>0){
   out.flow.confirmation++;
   if(!validEntry(prior.c,idea)){expire("confirmation_past_target",t);out.flow.confirmationPastTarget++;}
   else if(mode==="close"){pos={...idea,leg:2,entry:prior.c,t,confirm:t};idea=null;}
   else{idea.confirm=t;armNow=true;}
  }
  if(!pos&&idea?.confirm&&b){
    if(idea.side*(b.o-idea.target)>=0){expire("target_before_retest",t);out.flow.targetBeforeRetest++;}
    else if(idea.side*(b.o-idea.poc)<=0)fillRetest(t);
  }
  if(!pos&&!armNow&&firsts.has(t)){
   if(idea){out.flow.overwritten++;expire("replaced_by_new_first_leg",t);}
   const a=firsts.get(t);
   if(a.side)pos={leg:1,t,side:a.side,entry:a.entry,target:a.target,stop:a.stop,p:a.p};
  }
  if(mode==="rotation"&&firsts.has(t)){
    const a=firsts.get(t);
    if(!a.side)out.skips.push({t,side:0,leg:1,key:"two_sided_reclaim"});
    else if(pos&&pos.t<t)out.skips.push({t,side:a.side,leg:1,key:"position_open"});
  }
  if(!b)break;
  if(pos){
    const gap=openExit(pos,b.o),stop=stopTouch(pos,b),target=tpTouch(pos,b);
    if(gap||stop||target)close(gap||(stop&&target?"ambiguous":stop?"stop":"target"),t,!gap);
  }else if(idea?.confirm){
    const fill=idea.side===1?b.l<=idea.poc:b.h>=idea.poc;
    const target=tpTouch(idea,b);
    if(target&&!fill){expire("target_before_retest",t);out.flow.targetBeforeRetest++;}
    else if(fill){
      fillRetest(t);
      if(target)close("touch_order_unknown",t,true);
      else if(stopTouch(pos,b))close("stop",t,true);
    }
  }
 }
 if(pos)(pos.leg===1?out.first:out.follow).push({...pos,key:"open",rr:null});
 if(idea){out.flow[idea.confirm?"notFilledByCutoff":"notConfirmedByCutoff"]++;out.pending=idea;}
 out.open=pos;
 return out;
}

function prepare(rows,rotationStart=Infinity){
 const minutes=new Map(),firsts=new Map(),rotations=new Map();
 for(let i=1;i<rows.length;i++){
   const current=rows[i].b,previous=rows[i-1],p=previous.p;
   if(!p||!previous.b.length)throw Error("Return-track prior profile missing");
   const {VAL,POC,VAH}=p;let last=previous.b.at(-1).c;
   let lo=Infinity,hi=-Infinity;
   for(let n=0;n<current.length;n++){
     const x=current[n];minutes.set(x.t,x);lo=Math.min(lo,x.l);hi=Math.max(hi,x.h);
     if((n+1)%60!==0)continue;
     if(x.c>VAL&&x.c<VAH){
       const long=lo<VAL||last<VAL,short=hi>VAH||last>VAH;
       const side=x.c<POC?(long?1:0):x.c>POC?(short?-1:0):0;
       if(side)firsts.set(x.t+60,{p,side,entry:x.c,target:POC,stop:side===1?VAL-TICK:VAH+TICK});
       if(x.t+60>=rotationStart&&(long||short)){
         const {PDL,PDH}=p;
         if(!Number.isFinite(PDL)||!Number.isFinite(PDH)||PDL>VAL||PDH<VAH)throw Error("Full rotation prior range missing");
         if(long&&short)rotations.set(x.t+60,{side:0});
         else rotations.set(x.t+60,{p,side:long?1:-1,entry:x.c,target:long?VAH:VAL,stop:long?PDL:PDH});
       }
     }
     last=x.c;lo=Infinity;hi=-Infinity;
   }
 }
 return {minutes,firsts,rotations};
}

return {run,prepare};
})();

const MMStructureStudy=(()=>{

function run(days,anchor,cut,activation){
 const minuteMap=new Map(),firsts=new Map(),rotation=new Map(),begin=anchor,until=cut;
 for(const day of days)for(const bar of day.b)minuteMap.set(bar.t,bar);
 for(let d=1;d<days.length;d++){
   const p=days[d-1].p;let prior=days[d-1].b.at(-1)?.c;
   if(!p||!Number.isFinite(prior)||![p.VAL,p.POC,p.VAH,p.PDH,p.PDL].every(Number.isFinite))throw Error("Missing prior session levels");
   let lo=Infinity,hi=-Infinity;
   for(let i=0;i<days[d].b.length;i++){
     const x=days[d].b[i];lo=Math.min(lo,x.l);hi=Math.max(hi,x.h);
     if((i+1)%60!==0)continue;
     const t=x.t+60;
     if(t>=activation&&x.c>p.VAL&&x.c<p.VAH){
       const long=lo<p.VAL||prior<p.VAL,short=hi>p.VAH||prior>p.VAH;
       const side=x.c<p.POC&&long?1:x.c>p.POC&&short?-1:0;
       if(side)firsts.set(t,{p,side,entry:x.c,stop:side===1?p.VAL-TICK:p.VAH+TICK,target:p.POC});
       if(long!==short)rotation.set(t,{p,side:long?1:-1,entry:x.c,stop:long?p.PDL:p.PDH,target:long?p.VAH:p.VAL});
     }
     prior=x.c;lo=Infinity;hi=-Infinity;
   }
 }
const up=(p,m)=>p.side*(m-p.target)>=0, down=(p,m)=>p.side*(m-p.stop)<=0;
const between=(p,m)=>!up(p,m)&&!down(p,m);
const touchedTarget=(p,b)=>up(p,p.side===1?b.h:b.l);
const touchedStop=(p,b)=>down(p,p.side===1?b.l:b.h);

function structure(n){
 const out=new Map(),step=n*60;
 let last=-1,q=[],hi=null,lo=null,state=0,prev=null;
 for(let t=begin;t+step<=until;t+=step){
  let H=-Infinity,L=Infinity,C;
  for(let u=t;u<t+step;u+=60){const b=minuteMap.get(u);if(!b){C=undefined;break;}C=b.c;H=Math.max(H,b.h);L=Math.min(L,b.l);}
  if(C===undefined){q=[];hi=null;lo=null;state=0;prev=null;continue;}
  const bar={h:H,l:L,c:C};q.push(bar);if(q.length>5)q.shift();
  let side=0;
  if(hi!=null&&C>hi&&prev<=hi){side=1;hi=null;}
  else if(lo!=null&&C<lo&&prev>=lo){side=-1;lo=null;}
  if(side){out.set(t+step,{side,kind:state&&state!==side?"CHoCH":"BOS"});state=side;}
  if(q.length===5){
   const p=q[2],others=[q[0],q[1],q[3],q[4]];
   if(others.every(x=>p.h>x.h))hi=p.h;
   if(others.every(x=>p.l<x.l))lo=p.l;
  }
  prev=C;
 }
 return out;
}

function simulate(mode,events){
 let pos=null,pending=null;
 const keep=[],skips=[],flow={activated:0,stopBefore:0,targetBefore:0,bothBefore:0,replaced:0,gaps:0,atFill:0,ambiguous:0};
 const starts=mode==="rotation"?rotation:firsts, isReturn=mode==="close"||mode==="retest";
 function settle(key,t,intrabar){
  const p=pos;pos=null;
  if(p.scored)keep.push({...p,key,exitAt:t});
  if(p.scored&&key==="ambiguous")flow.ambiguous++;
  if(!p.scored&&key==="target"){
   const side=-p.side;
   pending={side,stage:"hour",poc:p.target,stop:side===1?p.p.VAL:p.p.VAH,target:side===1?p.p.VAH:p.p.VAL,earliest:t+(intrabar?60:1),isReturn:true};
  }
 }
 function cancelWhy(p,b){
  const s=touchedStop(p,b),g=touchedTarget(p,b);
  return s&&g?"bothBefore":s?"stopBefore":g?"targetBefore":null;
 }
 function open(p,b,t,signal){
  if(!between(p,b.o)){flow.atFill++;skips.push({side:p.side,t:p.armedAt,exitAt:t,key:"entry outside bracket"});return;}
  assert(t>p.armedAt);
  pos={...p,t,entry:b.o,kind:signal.kind,scored:true};
 }
 for(let t=begin;t<=until;t+=60){
  const b=minuteMap.get(t), prev=minuteMap.get(t-60),event=events.get(t);
  if(!b){
   if(t===until)break;
   if(pos)settle("data_gap",t,false);
   if(pending){skips.push({side:pending.side,t:pending.armedAt??t,exitAt:t,key:"data gap before entry"});pending=null;flow.gaps++;}continue;
  }
  if(pos){
   const atOpen=down(pos,b.o)?"stop":up(pos,b.o)?"target":null;
   if(atOpen)settle(atOpen,t,false);
  }
  if(!pos&&isReturn&&pending?.stage==="hour"&&t>=pending.earliest&&t%3600===0&&prev&&pending.side*(prev.c-pending.poc)>0){
   if(!between(pending,prev.c)){skips.push({side:pending.side,t,exitAt:t,key:"confirmation outside bracket"});pending=null;flow.targetBefore++;}
   else{
    pending={...pending,hourAt:t,stage:mode==="close"?"break":"retest",armedAt:t};
    flow.activated++;
   }
  }
  if(!pos&&pending?.stage==="break"&&event?.side===pending.side&&t>pending.armedAt){
   const p=pending;pending=null;open(p,b,t,event);
  }
  if(!pos&&starts.has(t)){
   const p=starts.get(t);
   if(!isReturn||pending?.hourAt!==t){
    if(pending){flow.replaced++;skips.push({side:pending.side,t:pending.armedAt??t,exitAt:t,key:"replaced by new setup"});}
    pending=null;
    if(isReturn)pos={...p,t,scored:false};
    else{pending={...p,stage:"break",armedAt:t};flow.activated++;}
   }
  }
  if(pos){
   let result;
   if(down(pos,b.o))result="stop";else if(up(pos,b.o))result="target";
   else {const d=touchedStop(pos,b),u=touchedTarget(pos,b);result=d&&u?"ambiguous":d?"stop":u?"target":null;}
   if(result)settle(result,t,!(down(pos,b.o)||up(pos,b.o)));
  }else if(pending&&pending.stage!=="hour"){
   const reason=cancelWhy(pending,b);
   if(reason){flow[reason]++;skips.push({side:pending.side,t:pending.armedAt??t,exitAt:t,key:reason});pending=null;}
   else if(pending.stage==="retest"&&(pending.side===1?b.l<=pending.poc:b.h>=pending.poc)){
    pending={...pending,stage:"break",armedAt:t}; // Lower-TF candle needs to close after retest minute begins.
   }
  }
 }
 if(pos?.scored)keep.push({...pos,key:"open",exitAt:until});
 return {keep,flow,skips,pending};
}


 const tracks={};
 for(const m of [1,2,3,5,15]){
   const signals=structure(m);
   for(const mode of ["base","close","retest","rotation"]){
     tracks[mode+":"+m]=simulate(mode,signals);
   }
 }
 return tracks;
}
return {run};
})();
const frames=[1,2,3,5,15,60],modes=["base","close","retest","rotation"];
const names={"base:1":"VAL → POC · Long","base:-1":"VAH → POC · Short","close:1":"VAH → POC → VAH · 1H close","close:-1":"VAL → POC → VAL · 1H close","retest:1":"VAH → POC → VAH · POC retest","retest:-1":"VAL → POC → VAL · POC retest","rotation:1":"VAL → VAH · PDL stop","rotation:-1":"VAH → VAL · PDH stop"};
const specs=modes.flatMap(mode=>[1,-1].map(side=>({id:"fa-"+mode+"-"+(side===1?"long":"short"),label:names[mode+":"+side],mode,side})));
const reason=k=>({"ambiguous":"stop and target touched; order unknown","touch_order_unknown":"POC fill and target same minute; order unknown","data_gap":"data gap","open":"open at historical cutoff","position_open":"position already open","two_sided_reclaim":"both value edges qualified","confirmation_past_target":"confirmation at or past target","target_before_retest":"target before POC retest","replaced_by_new_first_leg":"replaced by new first leg","stopBefore":"stop before entry","targetBefore":"target before entry","bothBefore":"stop and target before entry"})[k]??k;
function replay(input,start,cut,activation=start){
 if(input.length<2)throw Error("Requires prior and current UTC sessions");
 for(let i=0;i<input.length;i++){
   const b=input[i].b,d=b[0]?.t;
   if(!verify(b,d,b.length)||i>0&&d!==input[i-1].b[0].t+DAY||i<input.length-1&&b.length!==1440||i===input.length-1&&b.at(-1).t+60!==cut)throw Error("Incomplete or noncontiguous tape");
 }
 const tapes=Object.fromEntries(specs.flatMap(s=>frames.map(frame=>[s.id+":"+frame,{rows:[],skip:[],open:null,pending:null}])));
 const key=(mode,side,f)=>"fa-"+mode+"-"+(side===1?"long":"short")+":"+f;
 const {minutes,firsts,rotations}=FAReturn.prepare(input,activation);
 for(const t of firsts.keys())if(t<activation)firsts.delete(t);
 function add(mode,f,x){
  const t=tapes[key(mode,x.side,f)], signal=x.armedAt??x.t, rawEntry=x.entry;
  if(signal<activation)return;
  if(x.key!=="target"&&x.key!=="stop"&&x.key!=="open"){t.skip.push([signal,x.exitAt??x.t,reason(x.key)]);return;}
  const side=x.side,unit=side*(rawEntry-x.stop),entry=rawEntry*(1+side*SLIP);
  if(!(unit>0)||side*(entry-x.stop)<=0||side*(x.target-entry)<=0){t.skip.push([signal,x.t,"modeled entry outside bracket"]);return;}
  const trigger=x.kind??(mode==="retest"?"1H close → POC retest":"1H close");
  const o={signal,entryAt:x.t,trigger,entry,stop:x.stop,target:x.target,rawEntry};
  if(x.key==="open"){t.open=o;return;}
  const stopOpen=x.exitOpen??minutes.get(x.exitAt)?.o;
  const raw=x.key==="stop"&&Number.isFinite(stopOpen)?(side===1?Math.min(x.stop,stopOpen):Math.max(x.stop,stopOpen)):x.key==="stop"?x.stop:x.target;
  const exit=x.key==="target"?raw:raw*(1-side*SLIP),netUnit=side*(exit-entry)-FEE*(exit+entry);
  t.rows.push({...o,exitAt:x.exitAt,exit,outcome:x.key,amb:false,netR:netUnit/unit,unit,netUnit});
 }
 function skip(mode,f,x){
  for(const side of x.side?[x.side]:[1,-1])tapes[key(mode,side,f)].skip.push([x.t,x.exitAt??x.t,reason(x.key)]);
 }
 for(const mode of modes){
  const o=FAReturn.run(mode==="base"?"none":mode,minutes,mode==="rotation"?rotations:firsts,start,cut,activation);
  for(const x of (mode==="base"||mode==="rotation"?o.first:o.follow))add(mode,60,x);
  for(const x of o.skips)skip(mode,60,x);
  if(o.pending)tapes[key(mode,o.pending.side,60)].pending=o.pending.confirm?"POC retest":"1H return confirmation";
 }
 const tracks=MMStructureStudy.run(input,start,cut,activation);
 for(const [k,r] of Object.entries(tracks)){
  const [mode,f]=k.split(":");
  for(const x of r.keep)add(mode,f,x);
  for(const x of r.skips)skip(mode,f,x);
  if(r.pending){const p=r.pending;tapes[key(mode,p.side,f)].pending=p.stage==="hour"?"1H return confirmation":p.stage==="retest"?"POC retest":"BOS/CHoCH";}
 }
 return tapes;
}
return {replay,calculateProfile,verify,specs,frames};
})();
