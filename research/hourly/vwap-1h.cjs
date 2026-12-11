/* MiscMonk VWAP paper research only. No execution or alert hooks. */
const MMVwap=(()=>{
const frames=[60], DAY=86400,TICK=.01, FEE=.000118, SLIP=.0001;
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
    if(i>=n||at(i)<activation||pos||planned||setup)return;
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
