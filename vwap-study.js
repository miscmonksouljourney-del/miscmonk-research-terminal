/* MiscMonk VWAP paper research only. No execution or alert hooks. */
const MMVwap=(()=>{
const frames=[1,2,3,5,15], DAY=86400,TICK=.01, FEE=.000118, SLIP=.0001;
const specs=[];
for(const [side,dir,k] of [[1,"Long","long"],[-1,"Short","short"]]){
 const add=(id,label,mode,band=0,goal=0)=>specs.push({id:id+"-"+k,label,mode,side,band,goal});
 const sig=n=>(n>0?"+":"−")+Math.abs(n)+"σ";
 add("hold","VWAP hold · "+dir,"hold",0,9);
 add("cross","VWAP cross + retest · "+dir,"cross",0,side);
 add("fail","Failed VWAP cross · "+dir,"fail",0,side);
 for(let i=1;i<=3;i++){const n=-side*i;add("rotate"+i,sig(n)+" → VWAP","reject",n);}
 for(let i=2;i<=3;i++){const n=-side*i;add("inner"+i,sig(n)+" → "+sig(n+side),"reject",n,n+side);}
 for(let i=1;i<=2;i++){const n=side*i;add("extend"+i,sig(n)+" → "+sig(n+side),"extend",n,n+side);}
}
function verify(b,d,n){
 return Number.isInteger(d)&&d%DAY===0&&Array.isArray(b)&&n>0&&n<=1440&&b.length===n&&b.every((x,i)=>x.t===d+60*i&&[x.o,x.h,x.l,x.c,x.volume].every(Number.isFinite)&&x.l>0&&x.l<=Math.min(x.o,x.c)&&x.h>=Math.max(x.o,x.c)&&x.volume>=0);
}
function prepare(b){
 let w=0,m=0,v=0;
 return b.map(x=>{
   const p=(x.h+x.l+x.c)/3, weight=x.volume;
   if(weight>0){const next=w+weight,delta=p-m;m+=delta*weight/next;v+=weight*delta*(p-m);w=next;}
   return w?[m,Math.sqrt(Math.max(0,v/w))]:null;
 });
}
const level=(z,n)=>z?z[0]+n*z[1]:NaN;
function structure(b,frame){
 const out=new Map(),q=[];let ph=null,pl=null,p=null,regime=0;
 for(let i=0;i+frame<=b.length;i+=frame){
   const bars=b.slice(i,i+frame),end=i+frame;
   const k={h:Math.max(...bars.map(x=>x.h)),l:Math.min(...bars.map(x=>x.l)),c:bars.at(-1).c};
   q.push(k);if(q.length>5)q.shift();
   let s=0;if(ph!=null&&p<=ph&&k.c>ph){s=1;ph=null;}else if(pl!=null&&p>=pl&&k.c<pl){s=-1;pl=null;}
   if(s){out.set(end,{side:s,kind:regime&&regime!==s?"CHoCH":"BOS"});regime=s;}
   if(q.length===5){const pivot=q[2],other=q.filter((_,j)=>j!==2);if(other.every(x=>x.h<pivot.h))ph=pivot.h;if(other.every(x=>x.l>pivot.l))pl=pivot.l;}
   p=k.c;
 }
 return out;
}
function day(b,activation=-Infinity){
 const z=prepare(b), n=b.length, origin=b[0].t, at=i=>origin+i*60, output={};
 for(const frame of frames){
  const breaks=structure(b,frame);
  for(const spec of specs){
   const {side:s,mode,band,goal}=spec, res={rows:[],skip:[],open:null};
   let pos=null, setup=null, planned=null, watch=null, excursion=null, prevHour=null,lastHour=null,lo=Infinity,hi=-Infinity,priorExtreme=null;
   const outside=(c,k,dir)=>Number.isFinite(k)&&(c-k)*dir>0;
   const stopOf=ext=>ext-s*TICK;
   const bracket=(p,o)=>Number.isFinite(p.target)&&Number.isFinite(p.stop)&&s*(o-p.stop)>0&&s*(p.target-o)>0;
   const bad=(p,k,g)=>{const ts=s*(s>0?k.l-p.stop:k.h-p.stop)<=0, tg=s*(s>0?k.h-g:k.l-g)>=0;return ts&&tg?"stop and target before entry":ts?"stop before entry":tg?"target before entry":null;};
   const record=(p,why,i)=>res.skip.push([at(p.i),at(i),why]);
   const goalAt=(p,i)=>goal===9?p.fixed:level(z[i-1],goal);
   function arm(i,ext,fixed){
    if(at(i)<activation||pos||planned||setup)return;
    const p={i,stop:stopOf(ext),fixed};const target=goalAt(p,i);
    if(!bracket({...p,target},b[i-1].c)){record(p,"no room to target or stop",i);return;}
    setup=p;
   }
   function exit(i,price,why,amb=false){
    const p=pos;pos=null;
    const outgoing=price*(why==="target"?1:1-s*SLIP);
    const gross=(outgoing-p.entry)*s,cost=(outgoing+p.entry)*FEE;
    const perUnit=Math.abs(p.entry-p.stop);
    res.rows.push({signal:p.signal,entryAt:p.entryAt,exitAt:at(i),trigger:p.kind,entry:p.entry,stop:p.stop,target:p.target,exit:outgoing,outcome:why,amb,netR:(gross-cost)/perUnit,unit:perUnit,netUnit:gross-cost});
   }
   for(let i=0;i<n;i++){
    const b1=b[i],x=i+1, t=at(i);
    if(planned){
     const p=planned;planned=null;
     const entry=b1.o*(1+s*SLIP),target=goalAt(p,i);
     if(!bracket({...p,target},b1.o)||!bracket({...p,target},entry))record(p,"open outside bracket after costs",i);
     else pos={signal:at(p.i),entryAt:t,entry,stop:p.stop,target,kind:p.kind};
    }
    if(pos){
     const badOpen=s*(b1.o-pos.stop)<=0,goodOpen=s*(b1.o-pos.target)>=0;
     const hitStop=s*(s>0?b1.l-pos.stop:b1.h-pos.stop)<=0,hitTarget=s*(s>0?b1.h-pos.target:b1.l-pos.target)>=0;
     if(badOpen)exit(i,b1.o,"stop");
     else if(goodOpen)exit(i,pos.target,"target");
     else if(hitStop)exit(x,pos.stop,"stop",hitTarget);
     else if(hitTarget)exit(x,pos.target,"target");
    }
    if(setup&&i>=setup.i){
     const reason=bad(setup,b1,goalAt(setup,i));if(reason){record(setup,reason,x);setup=null;}
    }
    const ext=s>0?b1.l:b1.h;
    if(watch)watch.ext=s>0?Math.min(watch.ext,ext):Math.max(watch.ext,ext);
    if(excursion)excursion.ext=s>0?Math.min(excursion.ext,ext):Math.max(excursion.ext,ext);
    lo=Math.min(lo,b1.l);hi=Math.max(hi,b1.h);
    if(x%frame===0){
     const ref=level(z[x-frame-1],band),close=b1.c;
     const bb=b.slice(x-frame,x),rl=Math.min(...bb.map(p=>p.l)),rh=Math.max(...bb.map(p=>p.h));
     const touched=s>0?rl<=ref:rh>=ref;
     if(mode==="hold"&&lastHour&&prevHour&&x-frame>=lastHour.i){
      const stable=outside(lastHour.c,lastHour.v,s)&&outside(lastHour.v,prevHour.v,s);
      if(!setup&&!pos&&!planned&&stable&&outside(bb[0].o,ref,s)&&touched&&outside(close,ref,s)){
       arm(x,s>0?rl:rh,priorExtreme??(s>0?lastHour.h:lastHour.l));
      }
      priorExtreme=priorExtreme==null?(s>0?rh:rl):(s>0?Math.max(priorExtreme,rh):Math.min(priorExtreme,rl));
     }
     if((mode==="cross"||mode==="extend")&&watch&&x-frame>=watch.i){
      if(!outside(close,ref,s)){if(at(watch.i)>=activation)record(watch,"failed retest",x);watch=null;}
      else if(touched){arm(x,s>0?rl:rh,null);watch=null;}
     }
     const br=breaks.get(x);
     if(setup&&br?.side===s&&x>setup.i&&x<1440){planned={...setup,kind:br.kind};setup=null;}
    }
    if(x%60===0){
     const hr={i:x,c:b1.c,v:level(z[i],0),k:level(z[i],band),l:lo,h:hi};
     const e=s>0?lo:hi;
     if(mode==="cross"||mode==="extend"){
      if(lastHour&&outside(hr.c,hr.k,s)&&!outside(lastHour.c,lastHour.k,s))watch={i:x,ext:e};
      else if(!outside(hr.c,hr.k,s))watch=null;
     }
     if(mode==="reject"){
      if(outside(hr.c,hr.k,-s)){
       if(!excursion)excursion={i:x,ext:e};
      }else if(excursion&&outside(hr.c,hr.k,s)){
       if(outside(hr.c,hr.v,-s))arm(x,excursion.ext,null);
       else if(at(x)>=activation&&!setup&&!pos&&!planned)record({i:x},"already at or past VWAP on reclaim",x);
       excursion=null;
      }
     }
     if(mode==="fail"){
      if(lastHour&&outside(lastHour.c,lastHour.v,s)&&outside(hr.c,hr.v,-s))excursion={i:x,ext:e};
      else if(excursion&&outside(hr.c,hr.v,s)){arm(x,excursion.ext,null);excursion=null;}
     }
     prevHour=lastHour;lastHour=hr;priorExtreme=s>0?hr.h:hr.l;lo=Infinity;hi=-Infinity;
    }
   }
   if(n===1440){
    if(pos)exit(n,b.at(-1).c,"session cutoff");
    if(setup)record(setup,"no directional trigger before cutoff",n);
    if(planned)record(planned,"no entry before cutoff",n);
    if(watch&&at(watch.i)>=activation&&watch.i<1440)record(watch,"no retest before cutoff",n);
   }else{
    res.open=pos;res.pending=planned?"next minute open":setup?"BOS/CHoCH":watch?"retest":null;
   }
   output[spec.id+":"+frame]=res;
  }
 }
 return output;
}
function stats(rows){
 let wins=0,targets=0,amb=0,net=0,equity=300,peak=300,dd=0;
 for(const r of rows){
  wins+=Number(r.netR>0);targets+=Number(r.outcome==="target");amb+=Number(r.amb);net+=r.netR;
  const s=r.target>r.entry?1:-1, estStop=r.stop*(1-s*SLIP);
  const planned=Math.abs(r.entry-estStop)+(r.entry+estStop)*FEE;
  const q=Math.floor(Math.min(equity*.01/planned,equity*10/r.entry)*1000)/1000;
  equity+=q*r.netUnit;peak=Math.max(peak,equity);dd=Math.max(dd,(peak-equity)/peak);
 }
 return {n:rows.length,wins,targets,amb,net,equity,dd};
}
const reviewedFrames=[60,...frames], reviewedSpecs=specs.filter(x=>["hold","cross","fail"].includes(x.mode)||x.id.startsWith("rotate")).map(x=>({...x,goal:x.mode==="reject"?x.band+x.side:x.side,stopBand:x.mode==="reject"?x.band-x.side:-x.side,label:x.mode==="reject"?((x.side>0?"−":"+")+Math.abs(x.band)+"σ Rejection → "+(Math.abs(x.band)===1?"VWAP":(x.side>0?"−":"+")+(Math.abs(x.band)-1)+"σ")+" · "+(x.side>0?"Long":"Short")):"VWAP "+({hold:"Hold",cross:"Cross",fail:"Failure"}[x.mode])+" · "+(x.side>0?"Long":"Short")}));
const reviewedKeys=()=>reviewedSpecs.flatMap(x=>reviewedFrames.map(f=>x.id+":"+f));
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
function reviewedSignals(b,z,tick){
 const out=new Map(),pending={1:false,"-1":false};
 let previous=null;
 const bandPending=[{},{},{},{}];
 for(let begin=0;begin+60<=b.length;begin+=60){
  const end=begin+60, observed=b.slice(begin,end).filter(x=>!x.missing);
  if(!observed.length){pending[1]=pending[-1]=false;for(const p of bandPending)p[1]=p[-1]=false;previous=null;continue;}
  const open=observed[0].o,close=observed.at(-1).c,q=z[end-1];
  const start=Math.sign(open-z[begin-1]?.[0]),finish=Math.sign(close-q?.[0]),body=Math.sign(close-open);
  const touch={1:false,"-1":false},through={1:false,"-1":false},bandTouch=[{},{},{},{}];
  for(let i=begin;i<end;i++){
   if(b[i].missing||b[i].volume<=0)continue;
   const ref=z[i-1]?.[0];
   if(Number.isFinite(ref)){
    const target=Math.round(ref/tick),lo=Math.round(b[i].l/tick),hi=Math.round(b[i].h/tick);
    for(const s of [1,-1]){
     const edge=s>0?lo:hi;
     if((edge-target)*s<0)through[s]=true;
     if(edge===target&&Math.sign(previous-ref)===s)touch[s]=true;
     for(const n of [1,2,3]){
      const band=level(z[i-1],-n*s),ticks=Math.round(band/tick);
      if(Number.isFinite(band)&&(previous-band)*s>0&&(edge-ticks)*s<=0)bandTouch[n][s]=true;
     }
    }
   }
   previous=b[i].c;
  }
  for(const s of [1,-1]){
   for(const n of [1,2,3]){
   const bandFinish=s*(close-level(q,-n*s));
   if(bandFinish<0)bandPending[n][s]=false;
   else if(Number.isFinite(bandFinish)&&bandTouch[n][s])bandPending[n][s]=true;
   if(bandPending[n][s]&&bandFinish>0&&body===s){
    bandPending[n][s]=false;
    if(!out.has(end))out.set(end,[]);
    out.get(end).push({id:"rotate"+n+"-"+(s>0?"long":"short"),side:s});
   }
   }
   if(finish===-s||through[s])pending[s]=false;
   else if(touch[s]&&start!==-s&&Number.isFinite(finish))pending[s]=true;
   let mode=null;
   if(finish===s&&body===s){
    if(start===s&&through[s])mode="fail";
    else if(start===-s&&through[-s])mode="cross";
    else if(pending[s])mode="hold";
   }
   if(mode){
    pending[s]=false;
    if(!out.has(end))out.set(end,[]);
    out.get(end).push({id:mode+(s>0?"-long":"-short"),side:s});
   }
  }
 }
 return out;
}
function reviewedDay(b,opts={}){
 const {tick=TICK,fee=FEE,slip=SLIP,feePerUnit=0,activation=-Infinity,complete=b.length===1440,requireTrade=true,minDistance=0}=opts;
 const output=Object.fromEntries(reviewedKeys().map(k=>[k,{rows:[],skip:[],open:null,pending:null,lastConfirmation:null}]));
 if(!b.length)return output;
 if(!Number.isFinite(tick)||tick<=0||![fee,slip,feePerUnit].every(x=>Number.isFinite(x)&&x>=0))throw Error("Invalid VWAP model parameters");
 if(!b.every((k,i)=>k.t===b[0].t+60*i&&[k.o,k.h,k.l,k.c,k.volume].every(Number.isFinite)&&k.l>0&&k.l<=Math.min(k.o,k.c)&&k.h>=Math.max(k.o,k.c)&&k.volume>=0&&(!k.missing||k.volume===0)))throw Error("Incomplete or invalid VWAP session candles");
 const z=prepare(b),signals=reviewedSignals(b,z,tick),n=b.length,at=i=>b[0].t+i*60;
 const observedClose=[];let last=null;for(const k of b){if(!k.missing)last=k;observedClose.push(last);}
 for(const frame of reviewedFrames){
  const breaks=frame===60?null:reviewedStructure(b,frame);
  for(const spec of reviewedSpecs){
   const {side:s,id}=spec,out=output[id+":"+frame];let pos=null,pending=null;
   const skip=(signal,reason,i)=>out.skip.push([signal,at(i),reason]);
   function enter(i,signal,kind){
    if(complete&&i===n){skip(signal,"no time before session cutoff",i);return;}
    const k=observedClose[i-1],entry=k?.c,q=z[i-1],stop=level(q,spec.stopBand),target=level(q,spec.goal);
    if(![entry,stop,target].every(Number.isFinite)||s*(entry-stop)<=0||s*(target-entry)<=0){skip(signal,"entry outside fixed band bracket",i);return;}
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
const keys=()=>specs.flatMap(s=>frames.map(f=>s.id+":"+f));
return {frames,specs,keys,day,verify,stats,reviewedFrames,reviewedSpecs,reviewedKeys,reviewedDay};
})();
if(typeof module!=="undefined")module.exports=MMVwap;
