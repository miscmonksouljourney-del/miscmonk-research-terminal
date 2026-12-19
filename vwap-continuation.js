/* VWAP continuation no-retest v1; isolated from the legacy replay and its pinned refresh. */
const MMVwapContinuation=(()=>{
"use strict";
const TICK=.01,FEE=.000118,SLIP=.0001;
const reviewedFrames=[60,1,2,3,5,15];
const bandLabel=n=>n===0?"VWAP":(n>0?"+":"−")+Math.abs(n)+"σ";
const reviewedSpecs=[1,-1].flatMap(side=>[1,2].map(n=>({id:"continue"+n+(side>0?"-long":"-short"),side,mode:"continuation",band:side*n,stopBand:side*(n-1),goal:side*(n+1),label:bandLabel(side*n)+" Breakout → "+bandLabel(side*(n+1))+" · "+(side>0?"Long":"Short")+" · No retest"})));
const reviewedKeys=()=>reviewedSpecs.flatMap(x=>reviewedFrames.map(f=>x.id+":"+f));
function prepare(b){
 let w=0,m=0,v=0;
 return b.map(x=>{
   const p=(x.h+x.l+x.c)/3, weight=x.volume;
   if(weight>0){const next=w+weight,delta=p-m;m+=delta*weight/next;v+=weight*delta*(p-m);w=next;}
   return w?[m,Math.sqrt(Math.max(0,v/w))]:null;
 });
}
const level=(z,n)=>z?z[0]+n*z[1]:NaN;

function reviewedStructure(b,frame){
 const out=new Map(),q=[];let ph=null,pl=null,prev=null,regime=0;
 for(let i=0;i+frame<=b.length;i+=frame){
  const bars=b.slice(i,i+frame).filter(x=>!x.missing);
  if(!bars.length){q.length=0;ph=pl=prev=null;regime=0;continue;}
  const k={o:bars[0].o,h:Math.max(...bars.map(x=>x.h)),l:Math.min(...bars.map(x=>x.l)),c:bars.at(-1).c};
  q.push(k);if(q.length>5)q.shift();
  let side=0;
  if(ph!=null&&prev<=ph&&k.c>ph){if(k.c>k.o)side=1;ph=null;}
  else if(pl!=null&&prev>=pl&&k.c<pl){if(k.c<k.o)side=-1;pl=null;}
  if(side){out.set(i+frame,{side,kind:regime&&regime!==side?"CHoCH":"BOS"});regime=side;}
  if(q.length===5){const pivot=q[2],other=q.filter((_,j)=>j!==2);if(other.every(x=>x.h<pivot.h))ph=pivot.h;if(other.every(x=>x.l>pivot.l))pl=pivot.l;}
  prev=k.c;
 }
 return out;
}

function continuationSignals(b,z){
 const out=new Map();let previous=null;
 for(let end=60;end<=b.length;end+=60){
  const bars=b.slice(end-60,end).filter(x=>!x.missing&&x.volume>0);
  if(!bars.length){previous=null;continue;}
  const close=bars.at(-1).c, q=z[end-1];
  if(previous&&q){
   const found=reviewedSpecs.filter(s=>s.side*(previous.close-level(previous.q,s.band))<=0&&s.side*(close-level(q,s.band))>0);
   if(found.length)out.set(end,found);
  }
  previous=q?{close,q}:null;
 }
 return out;
}
function reviewedDay(b,opts={}){
 const {tick=TICK,fee=FEE,slip=SLIP,feePerUnit=0,activation=-Infinity,complete=b.length===1440,requireTrade=true,minDistance=0}=opts;
 const output=Object.fromEntries(reviewedKeys().map(k=>[k,{rows:[],skip:[],open:null,pending:null,lastConfirmation:null}]));
 if(!b.length)return output;
 if(!Number.isFinite(tick)||tick<=0||![fee,slip,feePerUnit].every(x=>Number.isFinite(x)&&x>=0))throw Error("Invalid VWAP model parameters");
 if(!b.every((k,i)=>k.t===b[0].t+60*i&&[k.o,k.h,k.l,k.c,k.volume].every(Number.isFinite)&&k.l>0&&k.l<=Math.min(k.o,k.c)&&k.h>=Math.max(k.o,k.c)&&k.volume>=0&&(!k.missing||k.volume===0)))throw Error("Incomplete or invalid VWAP session candles");
 const z=prepare(b),signals=continuationSignals(b,z),n=b.length,at=i=>b[0].t+i*60;
 const observedClose=[];let last=null;for(const k of b){if(!k.missing)last=k;observedClose.push(last);}
 for(const frame of reviewedFrames){
  const breaks=frame===60?null:reviewedStructure(b,frame);
  for(const spec of reviewedSpecs){
   const {side:s,id}=spec,out=output[id+":"+frame];let pos=null,pending=null;
   const skip=(signal,reason,i)=>out.skip.push([signal,at(i),reason]);
   function enter(i,signal,kind){
    if(complete&&i===n){skip(signal,"no time before session cutoff",i);return;}
    const k=observedClose[i-1],entry=k?.c,q=z[i-1],stop=level(q,spec.stopBand),target=level(q,spec.goal);
    if(![entry,stop,target].every(Number.isFinite)||s*(entry-level(q,spec.band))<=0||s*(entry-stop)<=0||s*(target-entry)<=0){skip(signal,"entry outside fixed band bracket",i);return;}
    if(minDistance>0&&(s*(entry-stop)<minDistance-1e-8||s*(target-entry)<minDistance-1e-8)){skip(signal,"insufficient executable band distance",i);return;}
    if(requireTrade&&(b[i-1].missing||!k.volume)){skip(signal,"no recorded trade in entry minute",i);return;}
    pos={signal,entryAt:at(i),trigger:kind,entry,stop,target,side:s};
   }
   function exit(i,price,outcome,amb=false){
    const p=pos;pos=null;const gross=s*(price-p.entry),cost=(price+p.entry)*fee+feePerUnit+(p.entry+(outcome==="target"?0:price))*slip,unit=Math.abs(p.entry-p.stop);
    out.rows.push({...p,exitAt:at(i),exit:price,outcome,amb,grossR:gross/unit,netR:(gross-cost)/unit,unit,netUnit:gross-cost});
   }
   for(let i=0;i<n;i++){
    const x=i+1,k=b[i];
    if(pos&&!k.missing&&(!requireTrade||k.volume>0)){
     const bad=s*(k.o-pos.stop)<=0,good=s*(k.o-pos.target)>=0,hitStop=s*((s>0?k.l:k.h)-pos.stop)<=0,hitTarget=s*((s>0?k.h:k.l)-pos.target)>=0;
     if(bad)exit(i,k.o,"stop");else if(good)exit(i,pos.target,"target");else if(hitStop)exit(x,pos.stop,"stop",hitTarget);else if(hitTarget)exit(x,pos.target,"target");
    }
    if(pending&&x%60===0){
     const close=observedClose[i];
     if(!close||close.t<at(x-60)||s*(close.c-level(z[i],spec.band))<0){skip(at(pending.i),"1H invalidation or missing hour before entry",x);pending=null;}
    }
    const br=breaks?.get(x);
    if(pending&&br?.side===s&&x>pending.i){enter(x,at(pending.i),br.kind);pending=null;}
    const signal=signals.get(x)?.find(y=>y.id===id);
    if(signal&&at(x)>=activation){
      out.lastConfirmation={time:at(x),side:s,id};
      if(!pos&&!pending){if(frame===60)enter(x,at(x),"1H close");else pending={i:x};}
    }
   }
   if(complete){
    if(pos&&observedClose[n-1])exit(n,observedClose[n-1].c,"session cutoff");
    if(pending)skip(at(pending.i),"no directional trigger before cutoff",n);
   } else {
    out.open=pos;out.pending=pending?{time:at(pending.i),trigger:"BOS/CHoCH"}:null;
   }
  }
 }
 return output;
}

return {reviewedSpecs,reviewedFrames,reviewedKeys,reviewedDay,bandLabel};
})();
if(typeof module!=="undefined")module.exports=MMVwapContinuation;
