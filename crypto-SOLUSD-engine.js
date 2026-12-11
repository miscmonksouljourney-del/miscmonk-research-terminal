window.miscMonkCryptoEngine=window.miscMonkCryptoEngine||{};
window.miscMonkCryptoEngine["SOLUSD"]={"vwap":[(function(){const module={exports:{}};
/* MiscMonk VWAP paper research only. No execution or alert hooks. */
const MMVwap=(()=>{
const frames=[1,2,3,5,15], DAY=86400,TICK=0.0001, FEE=0.00059, SLIP=.0001;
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
const keys=()=>specs.flatMap(s=>frames.map(f=>s.id+":"+f));
return {frames,specs,keys,day,verify,stats};
})();
if(typeof module!=="undefined")module.exports=MMVwap;

const {stats:unusedLegacyStats,...safe}=module.exports;return safe;})(),(function(){const module={exports:{}};
/* MiscMonk VWAP paper research only. No execution or alert hooks. */
const MMVwap=(()=>{
const frames=[60], DAY=86400,TICK=0.0001, FEE=0.00059, SLIP=.0001;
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
    if(i>=1440||at(i)<activation||pos||planned||setup)return;
    const p={i,stop:stopOf(ext),fixed};const target=goalAt(p,i);
    const close=b[i-1].c, entry=close*(1+s*SLIP);
    if(!bracket({...p,target},close)||!bracket({...p,target},entry)){record(p,"close outside bracket after costs",i);return;}
    pos={signal:at(i),entryAt:at(i),entry,stop:p.stop,target,kind:"1H close"};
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
const keys=()=>specs.flatMap(s=>frames.map(f=>s.id+":"+f));
return {frames,specs,keys,day,verify,stats};
})();
if(typeof module!=="undefined")module.exports=MMVwap;

const {stats:unusedLegacyStats,...safe}=module.exports;return safe;})()],
"reversal":[(function(){const module={exports:{}};

/* Directional reversal research: historical simulation only. */
const DAY=86400,daySeconds=DAY,TICK=0.0001,FEE=0.00059,SLIP=.0001;
const frames=[1,2,3,5,15];
const specs=[
 {id:"rv-wick-long",label:"PDL wick sweep → POC · Long",mode:"wick",side:1},
 {id:"rv-wick-short",label:"PDH wick sweep → POC · Short",mode:"wick",side:-1},
 {id:"rv-close-long",label:"PDL 1H close outside → reclaim → POC · Long",mode:"close",side:1},
 {id:"rv-close-short",label:"PDH 1H close outside → reclaim → POC · Short",mode:"close",side:-1},
 {id:"rv-retest-long",label:"Failed PDL breakdown → retest → POC · Long",mode:"retest",side:1},
 {id:"rv-retest-short",label:"Failed PDH breakout → retest → POC · Short",mode:"retest",side:-1}
];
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

function day(b,p,activation=-Infinity){
 const origin=b[0].t,n=b.length,at=i=>origin+i*60, ret={};
 for(const f of frames){
  const triggers=structure(b,f);
  for(const spec of specs){
   const s=spec.side, edge=s>0?p.PDL:p.PDH,target=p.POC,mode=spec.mode, rows=[],skip=[];
   let lows=Infinity,highs=-Infinity,exc=null,watch=null,setup=null,queued=null,position=null;
   const inSide=v=>(v-edge)*s>0, targetHit=k=>(s>0?k.h-target:k.l-target)*s>=0;
   const hitStop=(p,k)=>(s>0?k.l-p.stop:k.h-p.stop)*s<=0;
   const bracket=(v,g)=>s*(v-g.stop)>0&&s*(target-v)>0;
   const record=(r,i,why)=>{if(r.i<n&&at(r.i)>=activation)skip.push([at(r.i),at(i),why]);};
   function arm(i,ext){
    if(i>=1440||at(i)<activation)return;
    const r={i,stop:ext-s*TICK};
    if(position||setup||queued){record(r,i,"track already waiting or open");return;}
    if(!bracket(b[i-1].c,r))record(r,i,"no room to POC or stop");
    else setup=r;
   }
   function close(i,price,outcome,amb=false){
    const q=position;position=null;
    const exit=price*(outcome==="target"?1:1-s*SLIP);
    const netUnit=s*(exit-q.entry)-(exit+q.entry)*FEE,unit=Math.abs(q.entry-q.stop);
    rows.push({...q,exitAt:at(i),exit,outcome,amb,unit,netUnit,netR:netUnit/unit});
   }
   for(let i=0;i<n;i++){
    const m=b[i],x=i+1;
    if(queued){
     const q=queued;queued=null;
     const paid=m.o*(1+s*SLIP);
     if(!bracket(m.o,q)||!bracket(paid,q))record(q,i,"next open outside bracket after costs");
     else position={signal:at(q.i),entryAt:at(i),trigger:q.kind,entry:paid,stop:q.stop,target};
    }
    if(position){
     if(s*(m.o-position.stop)<=0)close(i,m.o,"stop");
     else if(s*(m.o-target)>=0)close(i,target,"target");
     else if(hitStop(position,m))close(x,position.stop,"stop",targetHit(m));
     else if(targetHit(m))close(x,target,"target");
    }
    if(setup&&i>=setup.i){
     const hit=hitStop(setup,m),tg=targetHit(m);
     if(hit||tg){record(setup,x,hit&&tg?"stop and POC before entry":hit?"stop before entry":"POC before entry");setup=null;}
    }
    if(watch&&i>=watch.i&&targetHit(m)){record(watch,x,"POC before retest");watch=null;}
    lows=Math.min(lows,m.l);highs=Math.max(highs,m.h);
    if(exc)exc.ext=s>0?Math.min(exc.ext,m.l):Math.max(exc.ext,m.h);
    if(x%f===0){
     if(mode==="retest"&&watch&&x-f>=watch.i){
      if(!inSide(m.c)){record(watch,x,"failed retest: close back outside");watch=null;}
      else if(inSide(b[x-f].o)){
       const ext=s>0?Math.min(...b.slice(x-f,x).map(q=>q.l)):Math.max(...b.slice(x-f,x).map(q=>q.h));
       if((ext-edge)*s<=0){watch=null;arm(x,ext);}
      }
     }
     const br=triggers.get(x);
     if(setup&&x>setup.i&&br?.side===s&&x<1440){queued={...setup,kind:br.kind};setup=null;}
    }
    if(x%60===0){
     const ext=s>0?lows:highs, beyond=(m.c-edge)*s<0,went=(ext-edge)*s<0;
     const reclaimed=inSide(m.c)&&m.c>p.PDL&&m.c<p.PDH;
     if(beyond){
      if(!exc)exc={ext};
     }else if(reclaimed){
      if(mode==="wick"&&!exc&&went)arm(x,ext);
      if(exc&&mode==="close")arm(x,exc.ext);
      if(exc&&mode==="retest"&&x<1440&&at(x)>=activation){
       const w={i:x};
       if((target-m.c)*s<=0)record(w,x,"POC at or behind reclaim");
       else if(watch||setup||position||queued)record(w,x,"track already waiting or open");
       else watch=w;
      }
      exc=null;
     }
     lows=Infinity;highs=-Infinity;
    }
   }
   if(n===1440){
   if(position)close(n,b.at(-1).c,"session cutoff");
   if(setup)record(setup,n,"no directional trigger before cutoff");
   if(watch)record(watch,n,"no retest before cutoff");
   }
   ret[spec.id+":"+f]={rows,skip,open:position,pending:queued?"next minute open":setup?"CHoCH/BOS":watch?"retest":null};
  }
 }
 return ret;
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

module.exports={frames,specs,calculateProfile,verify,day,stats};

const {stats:unusedLegacyStats,...safe}=module.exports;return safe;})(),(function(){const module={exports:{}};

/* Directional reversal research: historical simulation only. */
const DAY=86400,daySeconds=DAY,TICK=0.0001,FEE=0.00059,SLIP=.0001;
const frames=[60];
const specs=[
 {id:"rv-wick-long",label:"PDL wick sweep → POC · Long",mode:"wick",side:1},
 {id:"rv-wick-short",label:"PDH wick sweep → POC · Short",mode:"wick",side:-1},
 {id:"rv-close-long",label:"PDL 1H close outside → reclaim → POC · Long",mode:"close",side:1},
 {id:"rv-close-short",label:"PDH 1H close outside → reclaim → POC · Short",mode:"close",side:-1},
 {id:"rv-retest-long",label:"Failed PDL breakdown → retest → POC · Long",mode:"retest",side:1},
 {id:"rv-retest-short",label:"Failed PDH breakout → retest → POC · Short",mode:"retest",side:-1}
];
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

function day(b,p,activation=-Infinity){
 const origin=b[0].t,n=b.length,at=i=>origin+i*60, ret={};
 for(const f of frames){
  const triggers=structure(b,f);
  for(const spec of specs){
   const s=spec.side, edge=s>0?p.PDL:p.PDH,target=p.POC,mode=spec.mode, rows=[],skip=[];
   let lows=Infinity,highs=-Infinity,exc=null,watch=null,setup=null,queued=null,position=null;
   const inSide=v=>(v-edge)*s>0, targetHit=k=>(s>0?k.h-target:k.l-target)*s>=0;
   const hitStop=(p,k)=>(s>0?k.l-p.stop:k.h-p.stop)*s<=0;
   const bracket=(v,g)=>s*(v-g.stop)>0&&s*(target-v)>0;
   const record=(r,i,why)=>{if(r.i<n&&at(r.i)>=activation)skip.push([at(r.i),at(i),why]);};
   function arm(i,ext){
    if(i>=1440||at(i)<activation)return;
    const r={i,stop:ext-s*TICK};
    if(position||setup||queued){record(r,i,"track already waiting or open");return;}
    const close=b[i-1].c,entry=close*(1+s*SLIP);
    if(!bracket(close,r)||!bracket(entry,r))record(r,i,"close outside POC/stop bracket after costs");
    else position={signal:at(i),entryAt:at(i),trigger:"1H close",entry,stop:r.stop,target};
   }
   function close(i,price,outcome,amb=false){
    const q=position;position=null;
    const exit=price*(outcome==="target"?1:1-s*SLIP);
    const netUnit=s*(exit-q.entry)-(exit+q.entry)*FEE,unit=Math.abs(q.entry-q.stop);
    rows.push({...q,exitAt:at(i),exit,outcome,amb,unit,netUnit,netR:netUnit/unit});
   }
   for(let i=0;i<n;i++){
    const m=b[i],x=i+1;
    if(queued){
     const q=queued;queued=null;
     const paid=m.o*(1+s*SLIP);
     if(!bracket(m.o,q)||!bracket(paid,q))record(q,i,"next open outside bracket after costs");
     else position={signal:at(q.i),entryAt:at(i),trigger:q.kind,entry:paid,stop:q.stop,target};
    }
    if(position){
     if(s*(m.o-position.stop)<=0)close(i,m.o,"stop");
     else if(s*(m.o-target)>=0)close(i,target,"target");
     else if(hitStop(position,m))close(x,position.stop,"stop",targetHit(m));
     else if(targetHit(m))close(x,target,"target");
    }
    if(setup&&i>=setup.i){
     const hit=hitStop(setup,m),tg=targetHit(m);
     if(hit||tg){record(setup,x,hit&&tg?"stop and POC before entry":hit?"stop before entry":"POC before entry");setup=null;}
    }
    if(watch&&i>=watch.i&&targetHit(m)){record(watch,x,"POC before retest");watch=null;}
    lows=Math.min(lows,m.l);highs=Math.max(highs,m.h);
    if(exc)exc.ext=s>0?Math.min(exc.ext,m.l):Math.max(exc.ext,m.h);
    if(x%f===0){
     if(mode==="retest"&&watch&&x-f>=watch.i){
      if(!inSide(m.c)){record(watch,x,"failed retest: close back outside");watch=null;}
      else if(inSide(b[x-f].o)){
       const ext=s>0?Math.min(...b.slice(x-f,x).map(q=>q.l)):Math.max(...b.slice(x-f,x).map(q=>q.h));
       if((ext-edge)*s<=0){watch=null;arm(x,ext);}
      }
     }
     const br=triggers.get(x);
     if(setup&&x>setup.i&&br?.side===s&&x<1440){queued={...setup,kind:br.kind};setup=null;}
    }
    if(x%60===0){
     const ext=s>0?lows:highs, beyond=(m.c-edge)*s<0,went=(ext-edge)*s<0;
     const reclaimed=inSide(m.c)&&m.c>p.PDL&&m.c<p.PDH;
     if(beyond){
      if(!exc)exc={ext};
     }else if(reclaimed){
      if(mode==="wick"&&!exc&&went)arm(x,ext);
      if(exc&&mode==="close")arm(x,exc.ext);
      if(exc&&mode==="retest"&&x<1440&&at(x)>=activation){
       const w={i:x};
       if((target-m.c)*s<=0)record(w,x,"POC at or behind reclaim");
       else if(watch||setup||position||queued)record(w,x,"track already waiting or open");
       else watch=w;
      }
      exc=null;
     }
     lows=Infinity;highs=-Infinity;
    }
   }
   if(n===1440){
   if(position)close(n,b.at(-1).c,"session cutoff");
   if(setup)record(setup,n,"no directional trigger before cutoff");
   if(watch)record(watch,n,"no retest before cutoff");
   }
   ret[spec.id+":"+f]={rows,skip,open:position,pending:queued?"next minute open":setup?"CHoCH/BOS":watch?"retest":null};
  }
 }
 return ret;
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

module.exports={frames,specs,calculateProfile,verify,day,stats};

const {stats:unusedLegacyStats,...safe}=module.exports;return safe;})()],
"trend":[(function(){const module={exports:{}};

/* Trend continuation research: historical simulation only. */
const DAY=86400,daySeconds=DAY,TICK=0.0001,FEE=0.00059,SLIP=.0001;
const frames=[1,2,3,5,15];
const specs=[
 {id:"tc-pdh-long",label:"PDH breakout → retest · Long",mode:"prior",side:1,edge:"PDH"},
 {id:"tc-pdl-short",label:"PDL breakdown → retest · Short",mode:"prior",side:-1,edge:"PDL"},
 {id:"tc-vah-long",label:"VAH acceptance → retest · Long",mode:"value",side:1,edge:"VAH"},
 {id:"tc-val-short",label:"VAL acceptance → retest · Short",mode:"value",side:-1,edge:"VAL"}
];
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


function day(b,p,activation=-Infinity){
 const origin=b[0].t,n=b.length,at=i=>origin+i*60,ret={};
 for(const f of frames){
  const triggers=structure(b,f);
  for(const spec of specs){
   const s=spec.side,edge=p[spec.edge],rows=[],skip=[];
   let lastHour=p.previousClose,watch=null,setup=null,queued=null,position=null;
   const accepted=v=>(v-edge)*s>0;
   function record(q,i,reason){if(at(q.i)>=activation)skip.push([at(q.i),at(i),reason]);}
   function close(i,price,outcome,amb=false){
    const q=position;position=null;
    const exit=price*(outcome==="target"?1:1-s*SLIP);
    const netUnit=s*(exit-q.entry)-(exit+q.entry)*FEE,unit=Math.abs(q.entry-q.stop);
    rows.push({...q,exitAt:at(i),exit,outcome,amb,unit,netUnit,netR:netUnit/unit});
   }
   for(let i=0;i<n;i++){
    const m=b[i],x=i+1;
    if(queued){
     const q=queued;queued=null;
     const entry=m.o*(1+s*SLIP),risk=s*(entry-q.stop);
     if(!accepted(m.o)||!accepted(entry)||!(risk>0))record(q,i,"next open back inside or at stop");
     else position={signal:at(q.i),entryAt:at(i),trigger:q.kind,entry,stop:q.stop,target:entry+s*2*risk};
    }
    if(position){
     const {stop,target}=position, hit=s*((s>0?m.l:m.h)-stop)<=0,goal=s*((s>0?m.h:m.l)-target)>=0;
     if(s*(m.o-stop)<=0)close(i,m.o,"stop");
     else if(s*(m.o-target)>=0)close(i,target,"target");
     else if(hit)close(x,stop,"stop",goal);
     else if(goal)close(x,target,"target");
    }
    if(setup&&i>=setup.retest&&s*((s>0?m.l:m.h)-setup.stop)<=0){
     record(setup,x,"retest stop touched before entry");setup=null;
    }
    if(x%f===0){
     if(setup&&!accepted(m.c)){record(setup,x,"invalidated after retest: close back inside");setup=null;}
     if(watch&&x-f>=watch.i){
      if(!accepted(m.c)){record(watch,x,"invalidated before retest: close back inside");watch=null;}
      else if(accepted(b[x-f].o)){
       const w=b.slice(x-f,x), extreme=s>0?Math.min(...w.map(q=>q.l)):Math.max(...w.map(q=>q.h));
       if((extreme-edge)*s<=0){setup={...watch,retest:x,stop:extreme-s*TICK};watch=null;}
      }
     }
     const br=triggers.get(x);
     if(setup&&x>setup.retest&&br?.side===s&&x<1440){queued={...setup,kind:br.kind};setup=null;}
    }
    if(x%60===0){
     if(accepted(m.c)&&!accepted(lastHour)&&x<1440&&at(x)>=activation){
      if(watch||setup||queued||position)record({i:x},x,"track already waiting or open");
      else watch={i:x};
     }
     lastHour=m.c;
    }
   }
   if(n===1440){
   if(position)close(n,b.at(-1).c,"session cutoff");
   if(setup)record(setup,n,"no directional trigger before cutoff");
   if(watch)record(watch,n,"no retest before cutoff");
   }
   ret[spec.id+":"+f]={rows,skip,open:position,pending:queued?"next minute open":setup?"CHoCH/BOS":watch?"retest":null};
  }
 }
 return ret;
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

module.exports={frames,specs,calculateProfile,verify,day,stats};

const {stats:unusedLegacyStats,...safe}=module.exports;return safe;})(),(function(){const module={exports:{}};

/* Trend continuation research: historical simulation only. */
const DAY=86400,daySeconds=DAY,TICK=0.0001,FEE=0.00059,SLIP=.0001;
const frames=[60];
const specs=[
 {id:"tc-pdh-long",label:"PDH breakout → retest · Long",mode:"prior",side:1,edge:"PDH"},
 {id:"tc-pdl-short",label:"PDL breakdown → retest · Short",mode:"prior",side:-1,edge:"PDL"},
 {id:"tc-vah-long",label:"VAH acceptance → retest · Long",mode:"value",side:1,edge:"VAH"},
 {id:"tc-val-short",label:"VAL acceptance → retest · Short",mode:"value",side:-1,edge:"VAL"}
];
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


function day(b,p,activation=-Infinity){
 const origin=b[0].t,n=b.length,at=i=>origin+i*60,ret={};
 for(const f of frames){
  const triggers=structure(b,f);
  for(const spec of specs){
   const s=spec.side,edge=p[spec.edge],rows=[],skip=[];
   let lastHour=p.previousClose,watch=null,setup=null,queued=null,position=null;
   const accepted=v=>(v-edge)*s>0;
   function record(q,i,reason){if(at(q.i)>=activation)skip.push([at(q.i),at(i),reason]);}
   function close(i,price,outcome,amb=false){
    const q=position;position=null;
    const exit=price*(outcome==="target"?1:1-s*SLIP);
    const netUnit=s*(exit-q.entry)-(exit+q.entry)*FEE,unit=Math.abs(q.entry-q.stop);
    rows.push({...q,exitAt:at(i),exit,outcome,amb,unit,netUnit,netR:netUnit/unit});
   }
   for(let i=0;i<n;i++){
    const m=b[i],x=i+1;
    if(queued){
     const q=queued;queued=null;
     const entry=m.o*(1+s*SLIP),risk=s*(entry-q.stop);
     if(!accepted(m.o)||!accepted(entry)||!(risk>0))record(q,i,"next open back inside or at stop");
     else position={signal:at(q.i),entryAt:at(i),trigger:q.kind,entry,stop:q.stop,target:entry+s*2*risk};
    }
    if(position){
     const {stop,target}=position, hit=s*((s>0?m.l:m.h)-stop)<=0,goal=s*((s>0?m.h:m.l)-target)>=0;
     if(s*(m.o-stop)<=0)close(i,m.o,"stop");
     else if(s*(m.o-target)>=0)close(i,target,"target");
     else if(hit)close(x,stop,"stop",goal);
     else if(goal)close(x,target,"target");
    }
    if(setup&&i>=setup.retest&&s*((s>0?m.l:m.h)-setup.stop)<=0){
     record(setup,x,"retest stop touched before entry");setup=null;
    }
    if(x%f===0){
     if(setup&&!accepted(m.c)){record(setup,x,"invalidated after retest: close back inside");setup=null;}
     if(watch&&x-f>=watch.i){
      if(!accepted(m.c)){record(watch,x,"invalidated before retest: close back inside");watch=null;}
      else if(accepted(b[x-f].o)){
       const w=b.slice(x-f,x), extreme=s>0?Math.min(...w.map(q=>q.l)):Math.max(...w.map(q=>q.h));
       if((extreme-edge)*s<=0&&x<1440){
        const stop=extreme-s*TICK,entry=m.c*(1+s*SLIP),risk=s*(entry-stop);
        if(!accepted(entry)||!(risk>0))record(watch,x,"close back inside or at stop after costs");
        else position={signal:at(x),entryAt:at(x),trigger:"1H close",entry,stop,target:entry+s*2*risk};
        watch=null;
       }
      }
     }
     const br=triggers.get(x);
     if(setup&&x>setup.retest&&br?.side===s&&x<1440){queued={...setup,kind:br.kind};setup=null;}
    }
    if(x%60===0){
     if(accepted(m.c)&&!accepted(lastHour)&&x<1440&&at(x)>=activation){
      if(watch||setup||queued||position)record({i:x},x,"track already waiting or open");
      else watch={i:x};
     }
     lastHour=m.c;
    }
   }
   if(n===1440){
   if(position)close(n,b.at(-1).c,"session cutoff");
   if(setup)record(setup,n,"no directional trigger before cutoff");
   if(watch)record(watch,n,"no retest before cutoff");
   }
   ret[spec.id+":"+f]={rows,skip,open:position,pending:queued?"next minute open":setup?"CHoCH/BOS":watch?"retest":null};
  }
 }
 return ret;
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

module.exports={frames,specs,calculateProfile,verify,day,stats};

const {stats:unusedLegacyStats,...safe}=module.exports;return safe;})()]};
