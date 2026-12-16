'use strict';
const fs=require('node:fs'), path=require('node:path'), z=require('node:zlib'), assert=require('node:assert/strict');
const daySeconds=86400, frames=[1,2,3,5,15];
const iso=t=>new Date(t*1000).toISOString().slice(0,10);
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

function edgeStructure(minuteMap,begin,until,n){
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

function minutes(root,symbol,day){
  const stem=path.join(root,symbol,iso(day));
  const csv=fs.existsSync(stem+'.csv.gz');
  const body=z.gunzipSync(fs.readFileSync(stem+(csv?'.csv.gz':'.json.gz'))).toString();
  let tuples;
  if(csv){
    const [header,...lines]=body.trim().split(/\r?\n/);
    const columns=header.split(',');
    const index=['time','open','high','low','close','volume'].map(key=>columns.indexOf(key));
    assert(index.every(i=>i>=0),"Missing candle column "+symbol+" "+iso(day));
    tuples=lines.map(line=>{
      const fields=line.split(',');
      return index.map(i=>fields[i]?.trim()?Number(fields[i]):NaN);
    });
  }else{
    tuples=JSON.parse(body);
  }
  const rows=tuples.map(([t,o,h,l,c,volume])=>({t,o,h,l,c,volume})).sort((a,b)=>a.t-b.t);
  assert(rows.length===1440&&rows.every((b,i)=>b.t===day+i*60&&[b.o,b.h,b.l,b.c,b.volume].every(Number.isFinite)&&b.l>0&&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c)&&b.volume>=0),"Incomplete minute series "+symbol+" "+iso(day));
  return rows;
}
function inside(arm,price){
  return arm.side*(price-arm.stop)>0&&arm.side*(arm.target-price)>0;
}
function valueArms(rows,levels,side){
  const boundary=side===1?levels.VAH:levels.VAL, target=side===1?levels.PDH:levels.PDL;
  const arms=[];
  let accepted=false;
  for(let i=0;i<rows.length;i+=60){
    const hour=rows.slice(i,i+60),open=hour[0].o,entry=hour.at(-1).c;
    const outside=side*(entry-boundary)>0;
    const touched=side===1?hour.some(b=>b.l<=boundary):hour.some(b=>b.h>=boundary);
    const arm={side,entry,stop:levels.POC,target,entryAt:hour.at(-1).t+60};
    if(accepted&&outside&&touched&&side*(entry-open)>0&&inside(arm,entry)&&i+60<rows.length){
      arms.push(arm);
      accepted=false;
    }else if(!outside){accepted=false;}
    else if(!accepted){accepted=true;}
  }
  return arms;
}
function replay(rows,arms,signals,resetTarget){
  const result=[];
  const byTime=new Map(arms.map(arm=>[arm.entryAt,arm]));
  let pending=null,position=null;
  for(const bar of rows){
    const arm=byTime.get(bar.t);
    if(!position&&arm){
      if(signals)pending=arm;
      else position={...arm,unit:Math.abs(arm.entry-arm.stop)};
    }
    const bracket=position??pending;
    if(!bracket)continue;
    const side=bracket.side;
    const stop=side===1?bar.l<=bracket.stop:bar.h>=bracket.stop;
    const target=side===1?bar.h>=bracket.target:bar.l<=bracket.target;
    if(position){
      const atOpen=side*(bar.o-position.stop)<=0?"stop":side*(bar.o-position.target)>=0?"target":null;
      const cutoff=bar===rows.at(-1);
      if(atOpen||stop||target||cutoff){
        const outcome=atOpen??(stop?"stop":target?"target":"session cutoff");
        const price=outcome==="stop"?(atOpen==="stop"?bar.o:position.stop):outcome==="target"?position.target:bar.c;
        const exit=outcome==="target"?price:price*(1-side*.0001);
        result.push({...position,exit,exitAt:bar.t+60,outcome,amb:!atOpen&&stop&&target});
        position=null;
      }
    }else if(stop||target){
      pending=null;
    }else if(bar!==rows.at(-1)&&signals.get(bar.t+60)?.side===side&&inside(pending,bar.c)){
      const unit=Math.abs(bar.c-pending.stop);
      position={...pending,entryAt:bar.t+60,entry:bar.c,unit,target:resetTarget?bar.c+side*2*unit:pending.target};
      pending=null;
    }
  }
  return result;
}
function build(html,root){
  const source=html.match(/id="mm-revised-trend-tape"[^>]*>([^<]+)/)?.[1]?.trim();
  assert(source,"Missing reviewed 1H trend tape");
  const baseline=JSON.parse(z.gunzipSync(Buffer.from(source,'base64')));
  const output={version:1,assets:{}};
  for(const [symbol,tape] of Object.entries(baseline.assets)){
    const tapes={};
    for(const id of ['tc-pdh-long','tc-pdl-short','tc-vah-long','tc-val-short']){
      for(const tf of [60,...frames])tapes[id+':'+tf]={rows:[]};
    }
    for(const day of tape.coverage){
      const bars=minutes(root,symbol,day), prior=minutes(root,symbol,day-daySeconds);
      const levels=calculateProfile(prior.map(b=>({time:b.t,low:b.l,high:b.h,close:b.c,volume:b.volume})),day-daySeconds);
      const minuteMap=new Map(bars.map(bar=>[bar.t,bar]));
      const setups=new Map(frames.map(tf=>[tf,edgeStructure(minuteMap,day,day+daySeconds,tf)]));
      for(const id of ['tc-pdh-long','tc-pdl-short','tc-vah-long','tc-val-short']){
        const priorExtreme=!!tape.tapes[id];
        const arms=priorExtreme?tape.tapes[id].rows.filter(row=>row.entryAt>=day&&row.entryAt<day+daySeconds):
          valueArms(bars,levels,id.endsWith('long')?1:-1);
        tapes[id+':60'].rows.push(...(priorExtreme?arms:replay(bars,arms,null,false)));
        for(const tf of frames)tapes[id+':'+tf].rows.push(...replay(bars,arms,setups.get(tf),priorExtreme));
      }
    }
    output.assets[symbol]={coverage:tape.coverage,tapes};
  }
  return output;
}
if(require.main===module){
  const [, ,html,root,output]=process.argv;
  fs.writeFileSync(output,JSON.stringify(build(fs.readFileSync(html,'utf8'),root)));
}
module.exports={replay,valueArms,build};

