
/* Trend continuation research: historical simulation only. */
const DAY=86400,daySeconds=DAY,TICK=.01,FEE=.000118,SLIP=.0001;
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


function day(b,p){
 const origin=b[0].t,n=b.length,at=i=>origin+i*60,ret={};
 for(const f of frames){
  const triggers=structure(b,f);
  for(const spec of specs){
   const s=spec.side,edge=p[spec.edge],rows=[],skip=[];
   let lastHour=p.previousClose,watch=null,setup=null,queued=null,position=null;
   const accepted=v=>(v-edge)*s>0;
   function record(q,i,reason){skip.push([at(q.i),at(i),reason]);}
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
       if((extreme-edge)*s<=0&&x<n){
        const stop=extreme-s*TICK,entry=m.c*(1+s*SLIP),risk=s*(entry-stop);
        if(!accepted(entry)||!(risk>0))record(watch,x,"close back inside or at stop after costs");
        else position={signal:at(x),entryAt:at(x),trigger:"1H close",entry,stop,target:entry+s*2*risk};
        watch=null;
       }
      }
     }
     const br=triggers.get(x);
     if(setup&&x>setup.retest&&br?.side===s&&x<n){queued={...setup,kind:br.kind};setup=null;}
    }
    if(x%60===0){
     if(accepted(m.c)&&!accepted(lastHour)&&x<n){
      if(watch||setup||queued||position)record({i:x},x,"track already waiting or open");
      else watch={i:x};
     }
     lastHour=m.c;
    }
   }
   if(position)close(n,b.at(-1).c,"session cutoff");
   if(setup)record(setup,n,"no directional trigger before cutoff");
   if(watch)record(watch,n,"no retest before cutoff");
   ret[spec.id+":"+f]={rows,skip};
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
