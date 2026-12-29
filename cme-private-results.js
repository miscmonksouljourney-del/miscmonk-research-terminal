/* CME results are read locally from a user-selected file. Never upload, persist, or fetch imported data. */
(function (root) {
"use strict";
const assets=['MGC','MNQ'], frames=['1H','1m','2m','3m','5m','15m'];
const release='https://github.com/miscmonksouljourney-del/miscmonk-data-engine/releases/tag/cme-playbook-results-2026-12-16';
const record=o=>o&&typeof o==='object'&&!Array.isArray(o);
function assertion(condition,message){if(!condition)throw new Error(message);}
function checkDate(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v;
}
function label(v,required=true){
  if(v==null&&!required)return '';
  assertion(typeof v==='string'&&v.trim().length>0&&v.length<=320,'Expected a short label or note.');
  return v.trim();
}
function parse(file){
  const input=JSON.parse(file);
  assertion(record(input)&&input.version===1&&record(input.assets),'This is not a version 1 CME results bundle.');
  const out={source:label(input.source),assets:Object.create(null),vwapOnly:input.kind==='reviewed-vwap',sessionSmart:input.kind==='session-smart'};
  if(out.vwapOnly) {
    const base=['VWAP Hold','VWAP Cross','VWAP Failure'].flatMap(k=>['Long','Short'].map(side=>k+' · '+side));
    const rotations=[['−','Long'],['+','Short']].flatMap(([sign,side])=>[1,2,3].map(n=>sign+n+'σ Rejection → '+(n===1?'VWAP':sign+(n-1)+'σ')+' · '+side));
    assertion(Object.values(input.assets).every(a=>{
      if(!Array.isArray(a?.cohorts)||![36,72,96].includes(a.cohorts.length)||a.cohorts.some(c=>c?.playbook!=='VWAP'))return false;
      const expected=a.cohorts.length===36?base:[...base,...rotations,...(a.cohorts.length===96?MMVwapContinuation.reviewedSpecs.map(s=>s.label):[])];
      const keys=new Set(a.cohorts.map(c=>JSON.stringify([c.setup,c.timeframe])));
      return keys.size===a.cohorts.length&&expected.every(setup=>frames.every(f=>keys.has(JSON.stringify([setup,f]))));
    }),'Expected a complete reviewed VWAP results bundle (36, 72 or 96 cohorts per asset).');
  }
  let rowCount=0;
  for(const symbol of Object.keys(input.assets)){
    assertion(assets.includes(symbol),'CME bundle assets must be MGC or MNQ.');
    const a=input.assets[symbol];
    assertion(record(a)&&checkDate(a.start)&&checkDate(a.end)&&a.start<=a.end&&Array.isArray(a.cohorts)&&a.cohorts.length>0&&a.cohorts.length<=350,'Invalid asset coverage or cohorts for '+symbol+'.');
    const validDate=d=>checkDate(d)&&d>=a.start&&d<=a.end;
    const rows=(x)=>{
      assertion(Array.isArray(x)&&x.length<=200000&&(rowCount+=x.length)<=3000000,'Invalid or oversized trade list.');
      let last='';
      return x.map(t=>{
        assertion(Array.isArray(t)&&t.length===2&&validDate(t[0])&&last<=t[0]&&typeof t[1]==='number'&&Number.isFinite(t[1])&&Math.abs(t[1])<=1000000,'Trades must contain a chronological CME session date and a finite R value.');
        last=t[0];return [t[0],t[1]];
      });
    };
    let covered=new Set(),previous='';
    const rawSegments=a.sessionSegments??(a.sessions?[a.sessions]:[]);
    assertion(Array.isArray(rawSegments)&&rawSegments.length<=20000,'Invalid eligible session segments.');
    const segments=rawSegments.map(segment=>{
      assertion(Array.isArray(segment)&&segment.length&&covered.size+segment.length<=30000,'Invalid eligible session segment.');
      return segment.map(d=>{assertion(validDate(d)&&previous<d,'Eligible sessions must be unique and sorted.');covered.add(d);previous=d;return d;});
    });
    const uniq=new Set(),cohorts=a.cohorts.map(c=>{
      assertion(record(c)&&frames.includes(c.timeframe)&&['tested','unavailable'].includes(c.status),'Invalid timeframe or evidence status.');
      const playbook=label(c.playbook),setup=label(c.setup), k=JSON.stringify([playbook,setup,c.timeframe]);
      assertion(!uniq.has(k),'Duplicate cohort for '+symbol+'.');uniq.add(k);
      assertion(c.rBasis==null||['gross','net'].includes(c.rBasis),'R basis must be gross or net.');
      const o={playbook,setup,timeframe:c.timeframe,status:c.status,stop:label(c.stop,false),reason:label(c.reason,false),rBasis:c.rBasis??'gross',variants:[]};
      if(c.status==='unavailable'){assertion(!c.trades&&!c.variants?.length,'An unavailable cohort must not contain results.');return o;}
      o.trades=rows(c.trades);
      const raw=c.variants??[], names=new Set();
      assertion(Array.isArray(raw)&&raw.length<=30,'Too many stop variants.');
      for(const v of raw){
        assertion(record(v),'Invalid stop variant.');
        const name=label(v.label);
        assertion(!names.has(name),'Duplicate stop variant label.');names.add(name);
        const trades=rows(v.trades), before=v.baselineTrades?rows(v.baselineTrades):null;
        assertion(!before||(before.length===trades.length&&before.every((t,i)=>t[0]===trades[i][0])),'Invalid matched baseline for '+name+'.');
        if(before){let i=0;for(const t of o.trades)if(i<before.length&&t[0]===before[i][0]&&Math.abs(t[1]-before[i][1])<=1e-9)i++;assertion(i===before.length,'Matched baseline must come from original trades.');}
        o.variants.push({name,trades,before,note:label(v.note,false)});
      }
      return o;
    });
    out.assets[symbol]={start:a.start,end:a.end,cohorts,segments,covered,note:label(a.note,false)};
  }
  assertion(Object.keys(out.assets).length>0,'No CME assets were provided.');
  return out;
}
function combine(existing,fresh){
  if(!existing||(!existing.vwapOnly&&!fresh.vwapOnly))return fresh;
  const base=fresh.vwapOnly?existing:fresh,extra=fresh.vwapOnly?fresh:existing;
  const merged={...base,assets:{...base.assets},vwapOnly:base.vwapOnly&&extra.vwapOnly};
  for(const [symbol,asset] of Object.entries(extra.assets)){
    const prior=merged.assets[symbol];
    if(!prior){merged.assets[symbol]=asset;continue;}
    assertion(prior.start===asset.start&&prior.end===asset.end&&JSON.stringify(prior.segments)===JSON.stringify(asset.segments),
      'VWAP and base files must cover the same verified CME sessions.');
    merged.assets[symbol]={...prior,cohorts:[...prior.cohorts.filter(c=>c.playbook!=='VWAP'),...asset.cohorts]};
  }
  return merged;
}
function stats(rows){
  let total=0,peak=0,maxDD=0,wins=0,loss=0,profit=0,curve=[0],flats=0;
  for(const [,r] of rows){
    total+=r;peak=Math.max(peak,total);maxDD=Math.max(maxDD,peak-total);curve.push(total);
    if(r>0){wins++;profit+=r;}else if(r<0)loss-=r;else flats++;
  }
  return {n:rows.length,total,maxDD,win:rows.length?wins/rows.length:null,expect:rows.length?total/rows.length:null,pf:loss?profit/loss:null,curve,flats};
}
// Only simulate if the complete list of eligible sessions and coverage runs was supplied.
function makeSampler(a,rows){
  if(rows.length<10||!a.segments.length||rows.some(t=>!a.covered.has(t[0])))return null;
  const daily=new Map();
  for(const [d,r] of rows)daily.set(d,(daily.get(d)??0)+r);
  if(daily.size<10)return null;
  const values=[];
  for(const segment of a.segments){const day=segment.map(d=>daily.get(d)??0);for(let i=0;i+4<day.length;i++)values.push(day.slice(i,i+5));}
  if(values.length<10)return null;
  const blocks=Float64Array.from(values.flat());
  let seed=162026,at=0,loss=0;
  const H=20000,P=1500,step=200,fan=Array.from({length:H/step+1},()=>[]),dds=[];
  const q=(a,p)=>a[Math.floor((a.length-1)*p)];
  return {
    run(n){
      for(let stop=Math.min(P,at+n);at<stop;at++){
        let sum=0,peak=0,dd=0,offset=0;
        for(let t=1;t<=H;t++){
          if((t-1)%5===0){
            seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
            offset=((seed>>>0)%values.length)*5;
          }
          sum+=blocks[offset++];peak=Math.max(peak,sum);dd=Math.max(dd,peak-sum);
          if(t%step===0)fan[t/step].push(sum);
        }
        if(sum<0)loss++;dds.push(dd);
      }
      return at===P;
    },
    result(){return {pLoss:loss/P,dd90:q(dds.sort((x,y)=>x-y),.9),fan:fan.map((a,i)=>i?(a.sort((x,y)=>x-y),[q(a,.1),q(a,.5),q(a,.9)]):[0,0,0])};}
  };
}
const lookbacks=[5,11,22,55,100,200];
function dateScope(asset,mode='all',from=asset.start,to=asset.end){
  if(mode==='all')return asset;
  if(mode!=='calendar'){
    const days=Number(mode);
    assertion(lookbacks.includes(days),'Invalid lookback.');
    to=asset.end;
    const t=Date.parse(to+'T00:00:00Z')-(days-1)*86400000;
    from=new Date(t).toISOString().slice(0,10);
    if(from<asset.start)from=asset.start;
  }
  assertion(checkDate(from)&&checkDate(to)&&from>=asset.start&&to<=asset.end&&from<=to,
    'Choose dates within the imported history, with From on or before To.');
  const within=d=>d>=from&&d<=to;
  const segments=asset.segments.map(s=>s.filter(within)).filter(s=>s.length);
  // Clip each coverage segment separately, keeping zero-fill days and
  // preventing bootstraps from crossing gaps or sampling outside the scope.
  return {...asset,start:from,end:to,segments,covered:new Set(segments.flat()),
    cohorts:asset.cohorts.map(c=>c.status==='tested'?{...c,trades:c.trades.filter(t=>within(t[0]))}:c)};
}
if(typeof module!=='undefined'&&module.exports)module.exports={parse,stats,makeSampler,dateScope};
if(!root||!root.document)return;
const doc=root.document, cache=new WeakMap(), performanceScopes=new WeakMap();
let bundle=null, sessionBundle=null, selection=null, generation=0, performance,research, mixScope='',resultsView='backtest';
const mixes=new Map();
const cellKey=c=>JSON.stringify([c.setup,c.timeframe]);
function clearMix(){mixes.clear();mixScope='';}
function poolByDay(a,rows){
  const daily=new Map([...a.covered].map(d=>[d,0]));
  for(const [d,value] of rows)daily.set(d,(daily.get(d)??0)+value);
  return [...daily].sort((a,b)=>a[0].localeCompare(b[0]));
}
const byId=id=>doc.getElementById(id);
function el(tag,cls,txt){
  const e=doc.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=String(txt);return e;
}
const r=(n,dp=2)=>n==null?'—':(n>0?'+':'')+n.toFixed(dp)+'R';
const pct=n=>n==null?'—':(100*n).toFixed(1)+'%';
let metricHelpId=0;
const metric=(rows,basis,dailyRows=null)=>{
  const d=el('dl','rs-stats cme-pr-metrics'),s=stats(rows);
  const n=k=>k==null?'—':k.toLocaleString();
  for(const [key,value] of [['Resolved',n(s.n)],['Win rate',pct(s.win)],[(basis==='gross'?'Gross':'Net')+' R',r(s.total)],['Avg R / trade',r(s.expect,3)],[dailyRows?'Max drawdown · session close':'Max drawdown',r(-(dailyRows?stats(dailyRows).maxDD:s.maxDD))],['Profit factor',s.pf==null?'—':s.pf.toFixed(2)],['Trade variance · '+basis,root.miscMonkTradeAnalytics.varianceLabel(rows.map(t=>t[1]))],['Uncertainty',root.miscMonkTradeAnalytics.sampleUncertaintyLabel(rows.length)]]){
    const wrap=el('div');const title=el('dt','',key),reading=el('dd','',value);
    wrap.append(title,reading);
    const explanation=key==='Uncertainty'?'1 divided by the square root of resolved trades, shown as a percentage. Lower means more trades. It is not a win probability or a confidence interval.'
      :key.startsWith('Trade variance')?'How widely individual trade returns spread around their average. Higher means more spread, not more profit. Measured in R²; at least two resolved trades are needed.':'';
    if(explanation){
      const help=el('button','cme-pr-metric-help','!'),detail=el('small','comparison-note',explanation);
      const id='cme-metric-help-'+(++metricHelpId);
      help.type='button';help.setAttribute('aria-label','About '+key);help.setAttribute('aria-expanded','false');help.setAttribute('aria-controls',id);
      detail.id=id;detail.hidden=true;
      help.onclick=()=>{detail.hidden=!detail.hidden;help.setAttribute('aria-expanded',String(!detail.hidden));};
      title.append(' ',help);reading.append(detail);
    }
    d.append(wrap);
  }
  return d;
};
function performanceScorecard(rows,basis){
  const host=el('div','cme-match-scorehead'), s=byId('fa-directional-scorecard').cloneNode(true);
  const vals=rows.map(t=>t[1]), m=stats(rows), p=vals.filter(x=>x>0), l=vals.filter(x=>x<0);
  const w=p.length, loss=l.length, flats=m.flats, pw=w?p.reduce((a,b)=>a+b,0)/w:null, pl=loss?-l.reduce((a,b)=>a+b,0)/loss:null;
  const ratio=pw!=null&&pl!=null?pw/pl:null, be=ratio!=null?1/(1+ratio):null, observed=w+loss?w/(w+loss):null;
  const byDay=new Map();for(const [d,v] of rows){const k=byDay.get(d)??[0,0];k[0]+=v;k[1]++;byDay.set(d,k);}
  const daily=[...byDay].sort((a,b)=>a[0].localeCompare(b[0])).map(([d,[v]])=>[d,v]);
  const streak=values=>{
    let prior=0,run=0,win=0,lose=0;
    for(const v of values){const sign=Math.sign(v);run=sign?(sign===prior?run+1:1):0;prior=sign;if(sign>0)win=Math.max(win,run);if(sign<0)lose=Math.max(lose,run);}
    return [prior,run,win,lose];
  };
  const spans=(values,unit)=>{
    if(!values.length)return ['—','No resolved '+unit+'s'];
    const [sign,run,win,lose]=streak(values);
    return [sign?run+' '+unit+(run===1?'':'s')+(sign>0?' winning':' losing'):'Flat '+unit,'Longest: '+win+' W · '+lose+' L'];
  };
  const [day,dayNote]=spans(daily.map(t=>t[1]),'day'),[trade,tradeNote]=[...byDay.values()].every(x=>x[1]===1)?spans(vals,'trade'):['—','No intraday exit order in import'];
  const f=n=>n==null?'—':(100*n).toFixed(2)+'%';
  const put=(id,v)=>{const n=s.querySelector('#fa-score-'+id);if(n)n.textContent=v;};
  put('win-gauge',f(m.win));put('win-counts',w+' W · '+flats+' BE · '+loss+' L');
  put('break-even',be==null?'Break-even unavailable':f(observed)+' observed vs '+f(be)+' '+basis+' break-even');
  put('win-gap',be==null?String(m.n)+' resolved trades':((observed-be)*100>=0?'+':'')+((observed-be)*100).toFixed(2)+' pp · '+(w+loss)+' trades excluding flats');
  put('pf',m.pf==null?(w?'∞':'—'):m.pf.toFixed(2));
  put('sharpe',root.miscMonkTradeSharpe?.(vals)??'—');put('variance',root.miscMonkTradeAnalytics.varianceLabel(vals));
  put('win-uncertainty',root.miscMonkTradeAnalytics.sampleUncertaintyLabel(m.n));
  put('win-uncertainty-note',m.n?'1 ÷ √'+m.n+' resolved trades':'No resolved trades');
  put('expectancy',r(m.expect));put('payoff',ratio==null?'—':ratio.toFixed(2)+'×');put('avg',r(pw)+' avg win / '+r(pl==null?null:-pl)+' avg loss');
  put('pnl',m.n?r(m.total):'—');put('drawdown',m.n?stats(daily).maxDD.toFixed(2)+'R':'—');
  put('day',day);put('day-best',dayNote);put('trade',trade);put('trade-best',tradeNote);
  s.querySelector('#fa-score-drawdown + small').textContent='Peak to trough · session close';
  s.querySelector('#fa-score-day').parentElement.querySelector('button').dataset.explanation='Runs of consecutive winning or losing active CME trade dates, measured using each date’s total R. Flat dates break a streak.';
  s.querySelector('#fa-score-drawdown').parentElement.querySelector('button').dataset.explanation='Peak-to-trough decline measured at session close. The private file has session dates, not intraday exit times.';
  s.querySelector('#fa-score-trade').parentElement.querySelector('button').dataset.explanation='Shown only when there is one trade per active session. The private file does not establish intraday exit order.';
  const gauge=s.querySelector('#fa-score-gauge-segments');gauge.replaceChildren();let offset=0;
  [w,flats,loss].forEach((count,i)=>{if(!m.n||!count)return;const size=count/m.n*100,path=doc.createElementNS(svgNS,'path');path.setAttribute('d','M 6,54 A 48,48 0 0 1 102,54');path.setAttribute('pathLength','100');path.setAttribute('stroke-dasharray',size+' '+(100-size));path.setAttribute('stroke-dashoffset',String(-offset));path.style.setProperty('--outcome',['#63d5a5','#aab8cb','#ee9a8b'][i]);gauge.append(path);offset+=size;});
  s.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));s.removeAttribute('id');s.classList.add('cme-match-scorecard');
  if(basis==='net'){
    for(const n of s.querySelectorAll('span,small,button')){
      for(const child of n.childNodes)if(child.nodeType===3)child.textContent=child.textContent.replace(/Before costs/g,'After modeled costs').replace(/gross/gi,m=>m[0]==='G'?'Net':'net');
      for(const k of ['aria-label','data-explanation'])if(n.hasAttribute(k))n.setAttribute(k,n.getAttribute(k).replace(/before costs/gi,'after modeled costs').replace(/gross/gi,m=>m[0]==='G'?'Net':'net'));
    }
  }
  for(const button of s.querySelectorAll('.fa-metric-help')){
    button.removeAttribute('aria-controls');button.addEventListener('click',()=>{
      const detail=button.closest('.fa-metric-label').parentElement.querySelector('.cme-metric-inline');
      if(detail){detail.remove();button.setAttribute('aria-expanded','false');}else{
        button.closest('.fa-metric-label').parentElement.append(el('small','cme-metric-inline',button.dataset.explanation));button.setAttribute('aria-expanded','true');
      }
    });
  }
  host.append(s);return host;
}
const svgNS='http://www.w3.org/2000/svg';
function chart(series,mc=false,mcLength='20,000 sessions',seriesUnit='trades'){
  const svg=doc.createElementNS(svgNS,'svg');
  svg.setAttribute('viewBox','0 0 620 152');svg.setAttribute('role','img');
  svg.setAttribute('aria-label',mc?'Monte Carlo: 10th, 50th and 90th percentile R paths':'Cumulative R across '+seriesUnit);
  function node(tag,attrs,text){const n=doc.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text)n.textContent=text;svg.append(n);}
  const stride=Math.max(1,Math.ceil(series.length/750));
  let sampled=series.filter((_,i)=>(i%stride===0||i===series.length-1));
  if(!mc)sampled=sampled.map(s=>[s,s,s]);
  const min=Math.min(-.1,...sampled.map(s=>s[0])),max=Math.max(.1,...sampled.map(s=>s[2]));
  const x=i=>62+546*i/Math.max(1,sampled.length-1),y=v=>129-118*(v-min)/(max-min);
  const points=k=>sampled.map((s,i)=>x(i).toFixed(1)+','+y(s[k]).toFixed(1));
  if(mc)node('polygon',{points:points(0).concat(points(2).reverse()).join(' '),fill:'#b493ee35'});
  node('line',{x1:61,y1:y(0),x2:609,y2:y(0),stroke:'#9a93a5','stroke-dasharray':'4 4'});
  node('polyline',{points:points(1).join(' '),fill:'none',stroke:'#edce99','stroke-width':1.6});
  node('text',{x:56,y:y(0)+4,'text-anchor':'end',fill:'#c8bed3','font-size':11},'0R');
  node('text',{x:62,y:148,fill:'#c8bed3','font-size':11},'Start');
  node('text',{x:610,y:148,fill:'#c8bed3','font-size':11,'text-anchor':'end'},mc?mcLength:(series.length-1).toLocaleString()+' '+seriesUnit);
  return svg;
}
function optionList(sel,values,value,display=v=>v){
  sel.replaceChildren(...values.map(v=>{const o=el('option','',display(v));o.value=v;return o;}));
  if(values.includes(value))sel.value=value;
}
function card(parent,title){
  const box=el('section','market-panel cme-availability cme-private-result');
  box.hidden=true;
  const heading=el('h2','',title), tools=el('div','cme-pr-controls'),
    msg=el('p','comparison-note'),filters=el('div','cme-pr-controls'),body=el('div','cme-pr-body');
  const source=el('a','','Get private results file');source.href=release;source.target='_blank';source.rel='noopener noreferrer';
  const labelImport=el('label','cme-pr-file','Open private results JSON');
  const file=el('input');file.type='file';file.accept='.json,application/json';
  labelImport.append(file);
  const clear=el('button','','Clear imported data');clear.type='button';
  msg.setAttribute('role','status');
  tools.append(source,labelImport,clear);
  if(title==='Performance'){
    box.classList.add('cme-parity');
    const header=el('header','performance-toolbar'),switcher=el('div','performance-results-switch'),importer=el('details','cme-import-options');
    switcher.setAttribute('role','group');switcher.setAttribute('aria-label','Results source');
    for(const [key,name] of [['backtest','Backtested Results'],['forward','Forward-Tested Results']]){
      const b=el('button','',name);b.type='button';b.dataset.cmeResults=key;
      b.onclick=()=>{resultsView=key;render();};switcher.append(b);
    }
    importer.append(el('summary','','Private CME results'),tools,msg);
    filters.className='performance-controls cme-match-filters';
    header.append(heading,switcher,filters);box.append(header,importer,body);
    box.importer=importer;box.switcher=switcher;
  }else box.append(heading,tools,msg,filters,body);
  parent.prepend(box);
  clear.addEventListener('click',()=>{bundle=null;sessionBundle=null;selection=null;clearMix();generation++;reset();render();});
  file.addEventListener('change',async()=>{
    const f=file.files?.[0];file.value='';if(!f)return;
    try{
      assertion(f.size<=64*1024*1024,'Use a results JSON up to 64 MB.');
      const fresh=parse(await f.text());if(fresh.sessionSmart){assertion(Object.values(fresh.assets).every(a=>a.cohorts.length===8&&a.cohorts.every(c=>c.playbook==='Session Smart'&&c.timeframe==='1H'&&c.rBasis==='net')),'Invalid Session Smart cohort set.');sessionBundle=fresh;selection={symbol:byId('asset').value,book:'Session Smart'};}else{bundle=combine(bundle,fresh);selection=null;}clearMix();generation++;reset();render();
    }catch(e){msg.textContent='File not loaded. '+e.message+(bundle||sessionBundle?' The previous file is still loaded.':'');}
  });
  return {box,heading,msg,filters,body,clear};
}
function reset(){for(const x of [performance,research])if(x)x.variant='';}
function makeSelect(to,labelText,values,wanted,change,display){
  const wrapper=el('label','',labelText),s=el('select');s.setAttribute('aria-label',labelText);optionList(s,values,wanted,display);
  wrapper.append(s);to.append(wrapper);s.addEventListener('change',()=>change(s.value));return s.value;
}
function dateControls(to,asset,state){
  const group=el('div','cme-pr-period'),presets=el('fieldset','cme-pr-presets'),
    form=el('form','cme-pr-controls'),error=el('p','comparison-note');
  presets.append(el('legend','','Lookback'));
  const set=(mode,from,to)=>{
    try{
      performanceScopes.set(asset,{mode,view:dateScope(asset,mode,from,to)});
      render();
    }catch(e){error.textContent=e.message;}
  };
  for(const mode of ['all',...lookbacks.map(String)]){
    const b=el('button','',mode==='all'?'Full history':mode+'D');
    b.type='button';b.setAttribute('aria-pressed',String(mode===state.mode));
    b.setAttribute('aria-label',mode==='all'?'Full history':'Last '+mode+' calendar days');
    b.onclick=()=>set(mode);presets.append(b);
  }
  form.setAttribute('aria-label','Custom CME trade date range');
  const fields=[['From',state.view.start],['To',state.view.end]].map(([name,value])=>{
    const l=el('label','',name),i=el('input');
    i.type='date';i.min=asset.start;i.max=asset.end;i.required=true;i.value=value;
    l.append(i);form.append(l);return i;
  });
  const apply=el('button','','Apply dates');apply.type='submit';form.append(apply);
  form.addEventListener('submit',e=>{e.preventDefault();set('calendar',fields[0].value,fields[1].value);});
  error.setAttribute('role','alert');
  const v=state.view, count=asset.segments.length?' · '+v.covered.size.toLocaleString()+' eligible sessions':'';
  const caption=el('p','comparison-note',(state.mode==='all'?'Full history':state.mode==='calendar'?'Custom range':'Last '+state.mode+' calendar days of imported history')+
    ' · '+v.start+' to '+v.end+' (inclusive CME trade dates)'+count);
  caption.setAttribute('role','status');
  group.append(presets,form,caption,error);to.append(group);
}
let performanceHorizon='sessions',tradeComparisonCache;
function monteTiles(ends,negative,draw){
  const dl=el('dl','cme-pr-monte-metrics');
  for(const [label,value] of [['Typical finish (median)',r(ends[1])],['Middle 80% of finishes',r(ends[0])+' to '+r(ends[2])],['Finished at a loss',pct(negative)],['Large drawdown (90th percentile)',Math.abs(draw).toFixed(2)+'R']]){
    const group=el('div');group.append(el('dt','',label),el('dd','',value));dl.append(group);
  }
  return dl;
}
function showMonte(to,a,rows,rBasis,scope='',auto=false,performanceMode=false){
  const wrap=el('div','cme-pr-mc'),btn=el('button','','Run Monte Carlo'),out=el('div'),note=el('p','comparison-note');
  wrap.append(el('h4','','Monte Carlo'+scope),note,btn,out);to.append(wrap);
  btn.type='button';
  if(performanceMode){
    const holder=el('div','cme-pr-controls');
    const select=el('label','','Simulation length'),picker=el('select');
    optionList(picker,['sessions',...root.miscMonkTradeAnalytics.horizons.map(String)],performanceHorizon,v=>v==='sessions'?'20,000 sessions':Number(v).toLocaleString('en-IN')+' trades');
    select.append(picker);holder.append(select);
    const uncertainty=el('small','comparison-note','Historical sample uncertainty '+root.miscMonkTradeAnalytics.sampleUncertaintyLabel(rows.length));
    uncertainty.title='Uses the number of actual resolved trades in the selected backtest, not the simulation length.';
    holder.append(uncertainty);note.before(holder);
    picker.onchange=()=>{performanceHorizon=picker.value;render();};
    if(performanceHorizon!=='sessions'){
      const n=Number(performanceHorizon),length=n.toLocaleString('en-IN')+' trades';
      btn.hidden=true;
      note.textContent='1,500 paths · '+length+' per path · blocks of up to five consecutive sessions. Trade mode uses the import’s row order within each session; intraday exit order is not verified.';
      const engine=root.miscMonkTradeAnalytics;
      const key=JSON.stringify([a.segments,rows]);
      if(tradeComparisonCache?.key!==key)tradeComparisonCache={key,results:engine.simulateTradeHorizons(rows,a.segments)};
      const results=tradeComparisonCache.results,data=results[n],m=data.m;
      if(!m){out.textContent=data.reason;return wrap;}
      out.append(monteTiles(m.end,m.negative,m.draw),
        el('p','','Losing trades (typical / P90): '+m.lossCount.slice(1).join(' / ')+' · Longest losing streak (typical / P90): '+m.lossStreak.slice(1).join(' / ')),
        chart(m.series,true,length));
      const comparison=el('div','mm-trade-comparison');engine.renderTradeComparison(comparison,results);out.append(comparison);return wrap;
    }
  }
  const sampler=makeSampler(a,rows);
  if(!sampler){btn.hidden=true;note.textContent='Unavailable: requires the eligible-session calendar, ten trading sessions and sufficient uninterrupted five-session blocks.';return wrap;}
  note.textContent='1,500 paths × 20,000 sessions. Five-session block bootstrap including eligible sessions with no fills. Not a forecast.';
  btn.onclick=()=>{
    btn.disabled=true;
    const myGeneration=generation;
    const save=cache.get(rows);
    const finish=v=>{
      const p=v.fan[v.fan.length-1],s=el('p','',rBasis+' R finish (P10 / P50 / P90): '+p.map(n=>r(n)).join(' / ')+' · Finish below zero: '+pct(v.pLoss)+' · Drawdown P90: '+r(-v.dd90));
      out.replaceChildren(performanceMode?monteTiles(p,v.pLoss,v.dd90):s,chart(v.fan,true));btn.hidden=true;
    };
    if(save){finish(save);return;}
    out.textContent='Running simulation…';
    const tick=()=>{
      if(myGeneration!==generation||!wrap.isConnected)return;
      if(!sampler.run(24)){root.setTimeout(tick,0);return;}
      const v=sampler.result();cache.set(rows,v);finish(v);
    };
    root.setTimeout(tick,0);
  };
  if(auto||cache.has(rows))btn.onclick();
  return wrap;
}
function showQuestions(to,a,rows,rBasis,heading=true){
  const wrap=el('section','cme-pr-questions'), host=el('div');
  if(heading)wrap.append(el('h4','','Monte Carlo questions'));wrap.append(host);
  to.append(wrap);
  const shared=root.miscMonkPerformanceEvidence;
  if(!shared?.attachQuestions){host.append(el('p','comparison-note','Reload to load the current question panel.'));return;}
  // Bucket by the session already supplied by the private import. No exit-time
  // or target-hit data is inferred. Equal timestamps retain file order.
  const tape=rows.map(([date,value])=>{const t=Date.parse(date+'T00:00:00Z')/1000;return [t,t,null,value];});
  shared.attachQuestions(host,tape,[...a.covered],
    'Historical resampling of the private CME backtest, not a live forecast or out-of-sample validation.',
    {segments:a.segments,hasTargetHits:false,basis:rBasis});
}
function showResolvedHistory(to,rows,basis){
  const detail=el('details','cme-resolved-history');
  detail.append(el('summary','','Historical fills · '+rows.length.toLocaleString()));
  detail.append(el('p','comparison-note','Showing up to 30 recent resolved results. CME imports do not include intraday fill timestamps or prices.'));
  const table=el('table'),head=el('thead'),hr=el('tr'),body=el('tbody');
  hr.append(el('th','','CME trade date'),el('th','',(basis==='gross'?'Gross':'Net')+' R'));head.append(hr);
  for(const [date,value] of rows.slice(-30).reverse()){const tr=el('tr');tr.append(el('td','',date),el('td','',r(value,3)));body.append(tr);}
  table.append(head,body);detail.append(table);to.append(detail);
}
function overallMatrix(to,a,book,current,choose){
  const eligible=a.cohorts.filter(c=>c.playbook===book&&c.status==='tested'&&c.rBasis===current.rBasis);
  const wrap=el('div','cme-pr-matrix'),table=el('table'),head=el('thead'),header=el('tr'),body=el('tbody'),row=el('tr');
  table.setAttribute('aria-label','Overall results by entry timeframe');wrap.tabIndex=0;
  header.append(el('th','','Event family'));for(const frame of frames)header.append(el('th','',frame));head.append(header);
  const label=el('th','','All backtested events');label.scope='row';row.append(label);
  for(const frame of frames){
    const td=el('td'),cohorts=eligible.filter(c=>c.timeframe===frame),n=cohorts.reduce((t,c)=>t+c.trades.length,0);
    const total=cohorts.reduce((v,c)=>c.trades.reduce((z,t)=>z+t[1],v),0);
    if(!cohorts.length)td.textContent='—';
    else{
      const b=el('button','',n?r(total):'0 trades');b.type='button';
      b.setAttribute('aria-pressed',String(mixes.size===cohorts.length&&cohorts.every(k=>mixes.has(cellKey(k)))));
      b.setAttribute('aria-label','All backtested events, '+frame+', '+n+' trades'+(n?', '+current.rBasis+' expectancy '+r(total/n,3)+'/trade':''));
      if(n)b.append(el('small','',n.toLocaleString()+' trades'),el('small','',r(total/n,3)+'/trade'));
      b.onclick=()=>choose(cohorts,frame);td.append(b);
    }
    row.append(td);
  }
  body.append(row);table.append(head,body);wrap.append(table);
  to.append(el('h4','','Overall results'),wrap,el('p','comparison-note','Groups same-basis setups at each timeframe. Overlapping variants are counted separately.'));
}
function resultMatrix(to, a, book, current, jump){
  const wrap=el('div','cme-pr-matrix'),table=el('table'),head=el('thead'),hdr=el('tr'),body=el('tbody');
  wrap.setAttribute('aria-label','Results by setup and timeframe');wrap.tabIndex=0;
  hdr.append(el('th','','Events'));for(const f of frames)hdr.append(el('th','',f));head.append(hdr);
  const list=a.cohorts.filter(c=>c.playbook===book),names=[...new Set(list.map(c=>c.setup))];
  for(const name of names){
    const row=el('tr'),nameCell=el('th','',name);nameCell.scope='row';row.append(nameCell);
    for(const f of frames){
      const td=el('td'), c=list.find(x=>x.setup===name&&x.timeframe===f);
      if(!c){td.textContent='—';}else{
        const b=el('button','','');b.type='button';b.setAttribute('aria-pressed',String(mixes.size?mixes.has(cellKey(c)):c===current));
        b.disabled=c.status!=='tested';
        const n=c.trades?.length??0;
        const total=c.status==='tested'&&n?c.trades.reduce((sum,t)=>sum+t[1],0):null;
        b.textContent=c.status!=='tested'?'Not tested':n?r(total):'0 trades';
        const perTrade=c.status==='tested'&&n?r(total/n,3)+'/trade':'';
        b.setAttribute('aria-label',name+', '+f+': '+b.textContent+(perTrade?' · '+n+' trades · '+c.rBasis+' expectancy '+perTrade:''));
        if(n)b.append(el('small','',n.toLocaleString()+' trades'));
        if(perTrade){const small=el('small','',perTrade);small.title='Expectancy: average '+c.rBasis+' R per resolved trade.';b.append(small);}
        b.onclick=()=>jump(c);td.append(b);
      }
      row.append(td);
    }
    body.append(row);
  }
  table.append(head,body);wrap.append(table);to.append(el('h4','','Playbook events'),wrap);
}
function render(){
  if(!performance||!research)return;
  generation++;
  const symbol=byId('asset').value,cme=assets.includes(symbol), baseAsset=bundle?.assets[symbol], smartAsset=sessionBundle?.assets[symbol];
  const books=[...new Set([...(baseAsset?.cohorts??[]),...(smartAsset?.cohorts??[])].map(c=>c.playbook))];
  if(selection?.symbol!==symbol){selection={symbol};clearMix();}
  if(!books.includes(selection.book))selection.book=books[0];
  const a=selection.book==='Session Smart'?smartAsset:baseAsset, activeBundle=selection.book==='Session Smart'?sessionBundle:bundle;
  for(const [target,page] of [[performance,'Performance'],[research,'Research']]){
    target.box.hidden=!cme;
    target.filters.replaceChildren();target.body.replaceChildren();
    if(!cme)continue;
    if(page==='Performance'){
      target.heading.replaceChildren(doc.createTextNode('Playbook performance '),el('span','comparison-note','· '+symbol));
      if(!a)target.box.importer.open=true;
      for(const b of target.box.switcher.children)b.setAttribute('aria-pressed',String(b.dataset.cmeResults===resultsView));
    }else target.heading.textContent=symbol+' · '+page;
    target.clear.hidden=!bundle&&!sessionBundle;
    target.msg.textContent=a?(activeBundle.source+' · '+a.start+' to '+a.end+' (CME trade dates). '+(a.note?a.note+' ':'')+'Private file loaded for this page only.'):(bundle||sessionBundle?'No results for '+symbol+' in this file. ':'No private results loaded. ')+'Download the JSON from the private repo and open it here. Nothing is uploaded or stored by this page.';
  }
  if(!cme||!a)return;
  // Source-specific coverage remains separate for the Session Smart import.
  const period=performanceScopes.get(a)??{mode:'all',view:a};
  const update=(key,value)=>{clearMix();selection[key]=value;reset();render();};
  for(const [target,page] of [[performance,'Performance'],[research,'Research']]){
    if(page==='Performance'&&resultsView==='forward'){
      target.body.append(el('p','comparison-note','No forward-tested results are connected for '+symbol+'. Imported backtests stay under Backtested Results.'));continue;
    }
    const selectorHost=page==='Performance'?el('div','performance-playbook-actions'):target.filters;
    if(page==='Performance')target.filters.append(selectorHost);
    selection.book=makeSelect(selectorHost,'Playbook',books,selection.book,k=>{selection.setup=null;selection.frame=null;update('book',k);});
    if(page==='Performance'){
      const guide=el('button','','Open rulebook');guide.type='button';guide.onclick=()=>{
        if(!root.miscMonkOpenCmeRulebook?.(selection.book,selection.setup,selection.frame))byId('tab-playbook').click();
      };selectorHost.append(guide);
    }
    const setups=[...new Set(a.cohorts.filter(c=>c.playbook===selection.book).map(c=>c.setup))];
    selection.setup=makeSelect(target.filters,page==='Performance'?'Event':'Setup',setups,selection.setup,k=>update('setup',k));
    const view=page==='Performance'?period.view:a;
    const choices=view.cohorts.filter(c=>c.playbook===selection.book&&c.setup===selection.setup);
    const available=frames.filter(f=>choices.some(c=>c.timeframe===f));
    const migration=selection.setup.startsWith('Developing Value Migrates');
    const entryLabel=f=>migration?(f==='1H'?'1H-aligned checkpoint':f+' study · 30m checkpoints'):(f==='1H'?'1H close':f+' BOS/CHoCH');
    selection.frame=makeSelect(target.filters,migration?'Study timeframe':'Entry timeframe',available,selection.frame,k=>update('frame',k),entryLabel);
    const c=choices.find(c=>c.timeframe===selection.frame);
    if(page==='Performance'){
      const link=el('button','','Open in Research');link.type='button';link.onclick=()=>byId('tab-stop-research')?.click();target.filters.append(link);
    }
    if(page==='Performance')dateControls(target.body,a,period);
    const jump=other=>{
      const scope=[symbol,selection.book,other.rBasis].join('|'),key=cellKey(other);
      if(mixScope!==scope){clearMix();mixScope=scope;}
      if(mixes.has(key))mixes.delete(key);else mixes.set(key,other);
      const chosen=mixes.get(key)??[...mixes.values()].at(-1)??other;
      selection.setup=chosen.setup;selection.frame=chosen.timeframe;reset();render();
    };
    if(c.status==='unavailable'){target.body.append(el('p','comparison-note','Not backtested. '+(c.reason||'No verified results for this selection.')));if(page==='Performance')resultMatrix(target.body,view,selection.book,c,jump);continue;}
    const stop=c.stop?' · Playbook stop: '+c.stop:'';
    if(page==='Performance'){
      const components=view.cohorts.filter(o=>o.status==='tested'&&o.playbook===c.playbook&&o.rBasis===c.rBasis&&mixes.has(cellKey(o)));
      const mixed=components.length>1;
      const trades=mixed?components.flatMap(o=>o.trades).sort((a,b)=>a[0].localeCompare(b[0])):c.trades;
      const daily=mixed?poolByDay(view,trades):null;
      const basis=c.rBasis==='gross'?'Gross R before fees':'Net R as modeled';
      const note=mixed?components.map(o=>o.setup+' ('+o.timeframe+')').join(' + ')+' · '+basis+
        ' · Session Sharpe: '+(root.miscMonkTradeSharpe?.(daily.map(t=>t[1]))??'—')+
        ' (not annualized). Selected versions are counted separately, even when trades overlap. Click a highlighted cell to remove it.'
        :basis+stop+(c.reason?' · '+c.reason:'');
      const label=(mixed?components.length+' selected setups':c.setup)+' · '+(mixed?[...new Set(components.map(o=>o.timeframe))].join(' + '):c.timeframe);
      target.body.append(performanceScorecard(trades,c.rBasis),el('p','comparison-note',label+' · '+note));
      const charts=el('div','cme-pr-charts cme-match-charts'),trend=el('figure','cme-pr-trend');
      const mc=showMonte(charts,view,trades,c.rBasis,'',true,true);
      showQuestions(mc,view,trades,c.rBasis,false);
      const bySession=new Map();
      for(const [d,v] of trades)bySession.set(d,(bySession.get(d)??0)+v);
      const curve=stats([...bySession].sort((a,b)=>a[0].localeCompare(b[0])));
      const heading=el('figcaption'),text=el('div');
      text.append(el('h4','','Cumulative '+c.rBasis+' R'),el('p','comparison-note',label+' · '+trades.length+' resolved trades · by CME session close'));
      heading.append(text,el('strong','',trades.length?r(curve.total):'—'));trend.append(heading);
      if(trades.length)trend.append(chart(curve.curve,false,'','sessions'));
      else trend.append(el('p','comparison-note','No resolved trades in this selection.'));
      const markov=el('section');markov.setAttribute('aria-label','Markov session-outcome research');
      const engine=root.miscMonkTradeAnalytics;
      engine.renderMarkov(markov,engine.markovOutcomes(trades,view.segments,'session'),c.rBasis,label);
      trend.append(markov);charts.append(trend);target.body.append(charts);
      const choose=(cohorts,frame)=>{
        const all=mixes.size===cohorts.length&&cohorts.every(k=>mixes.has(cellKey(k)));
        clearMix();
        if(!all){mixScope=[symbol,selection.book,c.rBasis].join('|');for(const k of cohorts)mixes.set(cellKey(k),k);}
        selection.setup=cohorts[0].setup;selection.frame=frame;reset();render();
      };
      overallMatrix(target.body,view,selection.book,c,choose);
      resultMatrix(target.body,view,selection.book,c,jump);
      showResolvedHistory(target.body,trades,c.rBasis);
    }else{
      if(!c.variants.some(v=>v.name===target.variant))target.variant='';
      const afterChoices=['No alternative loaded',...c.variants.map(v=>v.name)];
      const chosen=makeSelect(target.filters,'Objective stop',afterChoices,target.variant||afterChoices[0],v=>{target.variant=v===afterChoices[0]?'':v;render();});
      const v=c.variants.find(x=>x.name===chosen);
      const cols=el('div','rs-grid'),before=el('article'),after=el('article');
      before.append(el('h3','','Before · original playbook'),el('p','comparison-note','Full baseline'+stop),metric(c.trades,c.rBasis));showMonte(before,a,c.trades,c.rBasis);
      after.append(el('h3','','After · alternative objective stop'));
      if(!v)after.append(el('p','comparison-note',c.variants.length?'Select an available stop replay.':'No independently replayed alternative stop is included. The full baseline remains available.'));
      else{
        after.append(el('p','comparison-note',v.name+(v.note?' · '+v.note:'')),metric(v.trades,c.rBasis));showMonte(after,a,v.trades,c.rBasis);
        const matched=v.before;
        after.append(el('p','comparison-note',matched?.length?'Matched change in mean R over '+matched.length+' identical original entries: '+r(stats(v.trades).expect-stats(matched).expect,3)+'. Each stop uses its own initial R.':'No same-entry match was supplied; no direct stop effect is claimed.'));
      }
      cols.append(before,after);target.body.append(cols);
    }
  }
}
function init(){
  const asset=byId('asset'),pp=byId('panel-performance'),rr=byId('panel-research');
  if(!asset||!pp||!rr)return;
  const st=el('style');st.textContent='.cme-private-result[hidden]{display:none!important}html[data-asset-kind="cme"] :is(#panel-performance,#panel-research)>.cme-availability:not(.cme-private-result){display:none!important}.cme-private-result .cme-pr-controls{display:flex;gap:6px 10px;align-items:end;flex-wrap:wrap;margin:8px 0}.cme-private-result .cme-pr-controls label{display:grid;gap:3px;color:#d5c8e5;font-size:12px;min-width:0}.cme-private-result .cme-pr-controls a{padding:.35em;color:#ebd0a2}.cme-private-result input[type="file"]{max-width:100%;color:inherit}.cme-private-result .cme-pr-period{margin:9px 0 12px}.cme-private-result .cme-pr-presets{display:flex;flex-wrap:wrap;gap:4px 6px;padding:0;border:0;margin:0;min-width:0}.cme-private-result .cme-pr-presets legend{color:#d5c8e5;font-size:12px;margin-bottom:4px}.cme-private-result .cme-pr-presets button[aria-pressed="true"]{border-color:#d9b875;color:#edce99}.cme-private-result .cme-pr-period input[type="date"]{color-scheme:dark;max-width:100%;min-height:32px;font:inherit;color:#eee4ff;background:transparent;border:1px solid #554871;border-radius:6px;padding:3px 6px}.cme-private-result .cme-pr-period button{min-height:32px}.cme-private-result .cme-pr-period p:empty{display:none}.cme-private-result .cme-pr-body{margin-top:9px}.cme-private-result svg{display:block;max-width:100%;height:auto;max-height:225px}.cme-private-result .cme-pr-mc{margin-top:8px}.cme-private-result .cme-pr-questions{margin:10px 0 12px;padding-top:8px;border-top:1px solid #7d6b9159}.cme-private-result .cme-pr-questions .fa-mc-selectors{display:flex;flex-wrap:wrap;gap:8px 12px;margin-bottom:6px}.cme-private-result .cme-pr-questions label{display:grid;gap:3px;min-width:0;color:#d5c8e5;font-size:12px}.cme-private-result .cme-pr-questions label:first-child{flex:1 1 230px}.cme-private-result .cme-pr-questions label[hidden]{display:none}.cme-private-result .cme-pr-questions select{max-width:100%;min-width:0}.cme-private-result .cme-pr-questions .fa-mc-answer-row{display:flex;justify-content:space-between;gap:8px}.cme-private-result .cme-pr-questions .fa-mc-answer-value{color:#edce99;text-align:right}.cme-private-result .cme-pr-charts{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:12px;margin:8px 0 12px}.cme-private-result .cme-pr-charts .cme-pr-mc,.cme-private-result .cme-pr-charts .cme-pr-trend{min-width:0;margin-top:0}@media(max-width:640px){.cme-private-result .cme-pr-charts{grid-template-columns:minmax(0,1fr)}}.cme-private-result .cme-pr-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:8px}.cme-private-result .cme-pr-metrics div{border-inline-start:1px solid #7d6b9159;padding-inline-start:5px}.cme-private-result .cme-pr-metric-help{font-size:10px;line-height:1;padding:2px 5px;border-radius:9px}.cme-private-result .cme-pr-metrics dd small:not([hidden]){display:block;margin-top:4px;line-height:1.35}.cme-private-result dt{color:#c8bed3;font-size:11px}.cme-private-result dd{margin:3px 0;color:#edce99;font-variant-numeric:tabular-nums}.cme-private-result .cme-pr-matrix{overflow-x:auto}.cme-private-result .cme-pr-matrix table{width:100%;min-width:650px;font-size:12px}.cme-private-result .cme-pr-matrix th,.cme-private-result .cme-pr-matrix td{padding:4px}.cme-private-result .cme-pr-matrix button small{display:block;color:var(--perf-muted,#b2bfd1)}.cme-pr-matrix button[aria-pressed="true"]{border-color:#d9b875;color:#edce99}.cme-private-result .rs-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}@media(max-width:640px){.cme-private-result .rs-grid{grid-template-columns:minmax(0,1fr)}}';
  doc.head.append(st);
  performance=card(pp,'Performance');research=card(rr,'Research');
  asset.addEventListener('change',render);render();
}
if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(typeof window==='undefined'?null:window);
