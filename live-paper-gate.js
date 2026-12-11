/* Live, read-only decision support. Paper comparisons never contact an order endpoint. */
const MMLiveGate=(()=>{
"use strict";
const DAY=86400, MIN_N=30, MIN_D=20, ENTRY=.51, EARLY=.50, CHECK=900;
const ENTRY_Z=1.150349380376008, ENTRY_RULE='wilson75-lower51-v1';
const inSession=t=>{const h=Math.floor((t%DAY)/60);return h<390?"Asia":h<780?"London":"New York";};
const finite=Number.isFinite;
const track=r=>[r.symbol,r.family,r.id,r.frame,r.side].join("|");
const tradeKey=r=>track(r)+"|"+r.entryAt;
const bracket=r=>[1,-1].includes(r.side)&&[r.entry,r.stop,r.target].every(v=>finite(v)&&v>0)&&
 r.side*(r.entry-r.stop)>0&&r.side*(r.target-r.entry)>0;
function interval(hits,n){
 if(!Number.isInteger(n)||!Number.isInteger(hits)||n<=0||hits<0||hits>n)return null;
 const p=hits/n, z2=ENTRY_Z*ENTRY_Z, denominator=1+z2/n;
 const center=(p+z2/(2*n))/denominator;
 const half=ENTRY_Z*Math.sqrt(p*(1-p)/n+z2/(4*n*n))/denominator;
 return {lower:hits===0?0:Math.max(0,center-half),upper:hits===n?1:Math.min(1,center+half)};
}
function sample(rows,c,age=0){
 const session=inSession(c.entryAt), unique=new Map();
 for(const r of rows??[]){
  if(!finite(r.entryAt)||!finite(r.exitAt)||r.exitAt<r.entryAt||r.exitAt>=c.entryAt||r.entryAt<c.entryAt-200*DAY||
   r.side&&r.side!==c.side||inSession(r.entryAt)!==session||
   r.amb||!["target","stop","session cutoff","time exit"].includes(r.outcome)||
   age>0&&r.exitAt-r.entryAt<=age)continue;
  unique.set(r.entryAt,r);
 }
 const n=unique.size, days=new Set([...unique.values()].map(r=>Math.floor(r.entryAt/DAY))).size;
 const hits=[...unique.values()].filter(r=>r.outcome==="target").length;
 return {n,days,hits,p:n?hits/n:null,interval:interval(hits,n),eligible:n>=MIN_N&&days>=MIN_D,session};
}
function rank(candidates,history,now,confirmation){
 const rows=[];
 for(const c of candidates){
  if(!bracket(c)||c.outcome!=="open"||c.entryAt>now||c.through<c.entryAt||now-c.through>180||now-c.entryAt>180)continue;
  const past=history(c),s=past==null?null:sample(past,c);
  const flow=confirmation(c);
  const reason=!s?"Matching history unavailable":!s.eligible?"Too few matched trades or days":
   !(s.interval?.lower>=ENTRY)?"75% CI lower bound below 51%":!flow?"Verified 2m footprint unavailable":
   !flow.directional?flow.reason??"2m delta did not support the direction":"Qualified";
  rows.push({c,s,reason});
 }
 return rows.sort((a,b)=>(b.s?.interval?.lower??-1)-(a.s?.interval?.lower??-1)||(b.s?.days??0)-(a.s?.days??0)||
  Math.abs(a.c.frame-2)-Math.abs(b.c.frame-2)||b.c.entryAt-a.c.entryAt||tradeKey(a.c).localeCompare(tradeKey(b.c)));
}
function exitCheck(rows,c,age){
 if(!(age>0&&age%CHECK===0))return null;
 const r=sample(rows,c,age);
 return r.eligible?{...r,exit:r.p<EARLY}:null;
}
return {DAY,MIN_N,MIN_D,ENTRY,ENTRY_RULE,EARLY,CHECK,interval,tradeKey,bracket,sample,rank,exitCheck};
})();
if(typeof module!=="undefined")module.exports=MMLiveGate;
if(typeof document!=="undefined")(()=>{
"use strict";
const M=MMLiveGate,$=id=>document.getElementById(id), asset=$("asset"), panel=$("live-gate"),
 meta=$("live-gate-status"), nowRead=$("live-gate-now"), next=$("live-gate-next"), exec=$("live-gate-execution"),
 body=$("live-gate-candidates"), journal=$("live-gate-journal");
const enabled=new Set(["XAUTUSD","BTCUSD","ETHUSD","SOLUSD"]);
const display=new Intl.NumberFormat("en-IN",{maximumFractionDigits:5});
const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const stamp=t=>time.format(t*1000)+" IST";
const rate=s=>s&&s.n?(100*s.p).toFixed(1)+"% ("+s.hits+"/"+s.n+", "+s.days+" days · "+s.session+")":"No matched trades";
const ci=s=>s?.interval?" · 75% CI "+(100*s.interval.lower).toFixed(2)+"–"+(100*s.interval.upper).toFixed(2)+"%":"";
const evidence=s=>rate(s)+ci(s);
const price=n=>display.format(n);
const watchlist=[...panel.querySelectorAll("[data-quant-asset]")];
const states={inside:"Inside prior value",above:"Above VAH",below:"Below VAL",boundary:"At a value edge"};
const quotes=new Map();
let quotesPending=false;
function renderQuotes(){
 for(const button of watchlist){
  const symbol=button.dataset.quantAsset, quote=quotes.get(symbol);
  const fresh=quote?.t&&Date.now()-quote.t<=75000;
  button.setAttribute("aria-pressed",String(asset.value===symbol));
  write(button.querySelector("strong"),fresh?"$"+price(quote.value):"—");
  write(button.querySelector("small"),fresh?"Fetched "+stamp(quote.t/1000):quote?"Quote unavailable":"Checking quote");
 }
}
async function refreshQuotes(){
 if(quotesPending||$("panel-overview").hidden||!enabled.has(asset.value)||document.hidden)return;
 quotesPending=true;
 try{
  await Promise.all(watchlist.map(async button=>{
   const symbol=button.dataset.quantAsset;
   try{
    const response=await fetch("https://api.india.delta.exchange/v2/tickers/"+encodeURIComponent(symbol),
     {cache:"no-store",signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error("Ticker unavailable");
    const data=await response.json(), value=Number(data.result?.close);
    if(!data.success||data.result?.symbol!==symbol||!Number.isFinite(value)||value<=0)throw Error("Invalid quote");
    quotes.set(symbol,{value,t:Date.now()});
   }catch{
    if(!quotes.get(symbol)?.t)quotes.set(symbol,{});
   }
   renderQuotes();
  }));
 }finally{quotesPending=false;}
}
function metric(id,value,note){
 write($("quant-"+id),value);
 write($("quant-"+id+"-note"),note);
}
function renderQuant(ctx,current,freshMinute,healthy,open,lead,all){
 renderQuotes();
 metric("regime",current?states[ctx.state]??"Verified close":"Verifying",
  current?price(ctx.close)+" · "+stamp(ctx.cut):"Awaiting completed 1H candle");
 const s=open?open.evidence:lead?.s, c=open?.c??lead?.c;
 const frame=c&&(c.frame===0||c.frame===60?"1H":c.frame+"m");
 metric("backtest",s?.n?(100*s.p).toFixed(1)+"% target first":"—",
  s?.n?s.hits+"/"+s.n+" · "+s.days+" days · "+s.session+" · "+frame:"No matched sample for a current setup");
 if(c){
  const risk=Math.abs(c.entry-c.stop), reward=Math.abs(c.target-c.entry);
  const mode=open?(healthy?"Open paper trade":"Open · awaiting data"):"Candidate · no paper fill";
  metric("risk",(100*risk/c.entry).toFixed(2)+"% to stop · "+(reward/risk).toFixed(2)+"R",
   mode+" · stop "+price(c.stop));
 }else metric("risk","—",freshMinute?"No current paper bracket":"Awaiting verified minute data");
 const targets=all.filter(x=>x.fixed?.label==="Target").length, stops=all.filter(x=>x.fixed?.label==="Stop").length;
 const closed=all.filter(x=>x.fixed).length, active=all.length-closed;
 metric("paper",active+" open · "+closed+" closed",
  all.length?targets+" target · "+stops+" stop · "+(closed-targets-stops)+" other · this browser":"No qualified records in this browser");
}
let source=null, minute=null, refreshID=0;
const storeKey="miscmonk-live-paper-v1";
let ledger={};
try{const v=JSON.parse(localStorage.getItem(storeKey));if(v&&typeof v==="object"&&!Array.isArray(v))ledger=v;}catch{}
const items=symbol=>Array.isArray(ledger[symbol])?ledger[symbol].filter(x=>x?.c?.symbol===symbol&&M.bracket(x.c)):[];
function putLedger(symbol,rows){
 ledger[symbol]=rows.slice(-30);
 try{localStorage.setItem(storeKey,JSON.stringify(ledger));}catch{}
}
function write(node,value){if(node.textContent!==value)node.textContent=value;}
function table(node,values){
 const key=JSON.stringify(values);
 if(key===node.dataset.key)return;
 node.dataset.key=key;node.replaceChildren();
 for(const row of values){
  const tr=document.createElement("tr");
  for(const v of row){const td=document.createElement("td");td.textContent=v;tr.append(td)}
  node.append(tr);
 }
}
const fixedName={target:"Target",stop:"Stop","session cutoff":"Session cutoff","time exit":"Time exit",ambiguous:"Unscored · ambiguous",touch_order_unknown:"Unscored · touch order",data_gap:"Unscored · data gap"};
function trackPositions(all,candidates,minute,history,now,healthy){
 let changed=false;
 for(const x of all){
  const c=x.c,key=M.tradeKey(c);
  const latest=candidates.find(r=>M.tradeKey(r)===key&&r.outcome!=="open");
  if(latest&&!x.fixed){
   const close=latest.amb?"ambiguous":latest.outcome, valid=Number.isFinite(latest.exitAt)&&latest.exitAt>=c.entryAt;
   x.fixed={label:fixedName[close]??close,t:valid?latest.exitAt:null};
   if(!x.early||!valid||latest.exitAt<=x.early.t)x.early={...x.fixed};
   changed=true;
  }
  if(x.fixed||x.early||!healthy||!minute||minute.symbol!==c.symbol||
   !Number.isFinite(minute.cut)||now-minute.cut/1000>180||
   !candidates.some(r=>M.tradeKey(r)===key&&r.outcome==="open"&&r.through>=minute.cut/1000))continue;
  // No catch-up exits: evaluate only a just-closed minute at a scheduled age checkpoint.
  const at=minute.cut/1000, age=at-c.entryAt;
  if(age<=0||age%M.CHECK||x.checkedAt===at)continue;
  const cohort=M.exitCheck(history(c),c,age), candle=minute.rows?.get(minute.cut-60000);
  if(!cohort||!Number.isFinite(candle?.close)||candle.close<=0)continue;
  x.checkedAt=at;x.remaining=cohort;changed=true;
  if(cohort.exit)x.early={label:"Below 50% · time-in-trade test",t:at,price:candle.close,r:c.side*(candle.close-c.entry)/Math.abs(c.entry-c.stop)};
 }
 return changed;
}
function render(){
 const symbol=asset.value, now=Math.floor(Date.now()/1000);
 panel.hidden=!enabled.has(symbol);
 $("live-gate-unsupported").hidden=!panel.hidden;
 if(panel.hidden||$("panel-overview").hidden)return;
 const ctx=window.miscMonkAuctionRead?.(), current=ctx?.symbol===symbol&&ctx.cut===Math.floor(now/3600)*3600;
 const freshMinute=minute?.symbol===symbol&&now-minute.cut/1000>=0&&now-minute.cut/1000<=180;
 const read=id=>$(id)?.innerText?.trim();
 // These are existing event-sequence observations, not target-before-stop estimates.
 const observed=read("live-observed-event"),observedDetail=read("live-observed-detail"),likely=read("live-trade-outlook");
 const verifiedTouch=freshMinute&&observed&&/touched/.test(observed)&&/1m candle verified/.test(observedDetail??"");
 const touches=verifiedTouch?observed+" · "+(observedDetail??""):"";
 const regime=current?({inside:"Latest 1H closed inside prior value",above:"Latest 1H closed above VAH",below:"Latest 1H closed below VAL",boundary:"Latest 1H closed at a value edge"}[ctx.state]??"Latest 1H verified"):"Waiting for a verified 1H close";
 write(nowRead,regime+(touches?". "+touches:"")+".");
 write(next,current&&freshMinute&&likely?likely+" Event frequency, not a trade win rate.":"Waiting for verified observations and comparable history.");
 const feed=source?.symbol===symbol&&now-source.now<=180?source:null;
 const all=items(symbol),candidates=feed?.candidates??[];
 const history=c=>feed?.history(c)??null;
 const healthy=!!(current&&freshMinute&&feed);
 const ranked=healthy?M.rank(candidates,history,now,c=>{
  const flow=window.miscMonkGateFootprint?.(c.symbol,c.entryAt,c.side);
  if(!flow)return null;
  if(!flow.directional)return flow;
  const end=minute.cut/1000;
  if(c.through<end||c.entryAt>end)return {directional:false,reason:"Waiting for the matching paper snapshot"};
  for(let t=c.entryAt;t<end;t+=60){
    const bar=minute.rows?.get(t*1000);
    if(!bar)return {directional:false,reason:"Entry-to-now candles unverified"};
    if(c.side>0?(bar.low<=c.stop||bar.high>=c.target):(bar.high>=c.stop||bar.low<=c.target))
      return {directional:false,reason:"Stop or target already traded"};
  }
  return flow;
 }):[];
 let changed=trackPositions(all,candidates,minute,history,now,healthy);
 let open=all.findLast(x=>!x.fixed)??null;
 const lead=ranked.find(x=>x.reason==="Qualified");
 if(!open&&lead&&!all.some(x=>M.tradeKey(x.c)===M.tradeKey(lead.c))){
  open={c:lead.c,qualifiedAt:now,evidence:lead.s,entryRule:M.ENTRY_RULE};all.push(open);changed=true;
 }
 if(changed)putLedger(symbol,all);
 renderQuant(ctx,current,freshMinute,healthy,open,ranked[0],all);
 const bracket=c=>"Entry "+price(c.entry)+" · Stop "+price(c.stop)+" · Target "+price(c.target);
 if(open){
  write(meta,healthy?"PAPER OPEN · "+open.c.name:"PAPER OPEN · awaiting verified update");
  write(exec,bracket(open.c)+". At entry: "+(open.entryRule===M.ENTRY_RULE?evidence(open.evidence):rate(open.evidence)+" (prior rule)")+". "+
   (open.early?"Early-exit comparison: "+open.early.label+".":open.remaining?"Still-open cohort: "+rate(open.remaining)+".":"Fixed bracket active; early-exit test waits for a matched time checkpoint."));
 }else{
  const first=ranked[0], recent=all.at(-1);
  const wait=!current?"hourly context not verified":!freshMinute?"waiting for closed-minute data":
   !feed?.verified?"paper feed not verified":!first?"no fresh bracketed setup":first.reason.toLowerCase();
  write(meta,"WAIT · "+wait);
  write(exec,first?first.c.name+" · "+bracket(first.c)+". "+evidence(first.s)+". No qualified paper entry.":
   recent?.fixed?"Last qualified paper trade: "+recent.fixed.label+".":"No qualified entry. Entry, stop and target appear after a matching trigger.");
 }
 table(body,ranked.slice(0,12).map(x=>[x.c.book+" · "+x.c.name,(x.c.frame===60||x.c.frame===0?"1H":x.c.frame+"m"),evidence(x.s),bracket(x.c),x.reason]));
 table(journal,all.slice(-12).reverse().map(x=>[stamp(x.c.entryAt),x.c.book+" · "+x.c.name,x.entryRule===M.ENTRY_RULE?evidence(x.evidence):rate(x.evidence)+" · prior rule",x.fixed?.label??"Open",x.early?(x.early.label+(Number.isFinite(x.early.price)?" at "+price(x.early.price)+" ("+x.early.r.toFixed(2)+"R)":"")):"Open"]));
}
function queue(){clearTimeout(refreshID);refreshID=setTimeout(render,40);}
window.miscMonkGateInput=(symbol,now,verified,candidates,history)=>{source={symbol,now,verified,candidates,history};queue();};
document.addEventListener("miscmonk:minute-feed",e=>{minute=e.detail;queue();});
document.addEventListener("miscmonk:auction",queue);
document.addEventListener("miscmonk:forming-minute",queue);
for(const button of watchlist)button.addEventListener("click",()=>{
 const symbol=button.dataset.quantAsset;
 if(asset.value===symbol)return;
 asset.value=symbol;
 asset.dispatchEvent(new Event("change",{bubbles:true}));
});
$("quant-journal-link").addEventListener("click",()=>{
 $("tab-performance")?.click();
 if($("fa-forward-journal")?.hidden)$("fa-forward-toggle")?.click();
 const title=$("combined-paper-title");
 title.focus();
 title.scrollIntoView({block:"nearest"});
});
asset.addEventListener("change",queue);
new MutationObserver(()=>{
 queue();
 if(!quotes.size)refreshQuotes();
}).observe($("panel-overview"),{attributes:true,attributeFilter:["hidden"]});
setInterval(queue,15000);
setInterval(refreshQuotes,30000);
queue();refreshQuotes();
})();