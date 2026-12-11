(()=>{
"use strict";
const $=id=>document.getElementById(id),box=$("outlier-events"),pick=$("outlier-playbook"),name=$("outlier-event"),windowPick=$("outlier-window"),symbol=$("asset");
if(!box)return;
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",days=[5,11,22,55,100,200];
const tests=[
 ["Failed Auction","Lower reclaim → POC → closes back below value",["1H return inside from below value","POC touched","1H close below value"]],
 ["Failed Auction","Upper reclaim → POC → closes back above value",["1H return inside from above value","POC touched","1H close above value"]],
 ["Trend Continuation","PDH close above → opposite-side PDH retest held first",["1H close above PDH","PDH retest held below"],"PDH retest held above"],
 ["Trend Continuation","PDL close below → opposite-side PDL retest held first",["1H close below PDL","PDL retest held above"],"PDL retest held below"],
 ["Order Flow Reversal","PDH retest held below → hourly close above PDH",["PDH retest held below","1H close above PDH"]],
 ["Order Flow Reversal","PDL retest held above → hourly close below PDL",["PDL retest held above","1H close below PDL"]]
];
const vwapByDay={"XAUTUSD":[[0,0],[2,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,2]],"BTCUSD":[[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,2],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[1,0],[0,0],[0,0],[0,0],[0,0]],"ETHUSD":[[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,2],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[1,0],[0,0],[0,0],[0,0],[0,0]],"SOLUSD":[[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[1,0],[0,0],[0,0],[0,0],[0,0]]};
const vwapTests=[0,1].flatMap(side=>{
 const sign=side===0?"+":"−";
 return [[2,"holds beyond "+sign+"2σ"],[1,"closes between "+sign+"2σ and VWAP"],[3,"closes at or through VWAP"]]
  .map(([result,label])=>[sign+"3σ 1H close → next 1H "+label,side,result]);
});
const catalogObservations=Object.values(MMCatalog.books).flatMap(book=>book.specs.filter(x=>x.kind==="observation").map(spec=>[book.name,spec.label,spec.id,book.id]));
const picks=["All playbooks",...new Set(tests.map(q=>q[0])),"VWAP",...new Set(catalogObservations.map(x=>x[0]))];
for(const text of picks)pick.add(new Option(text,text));
for(const n of days)windowPick.add(new Option(n+"D",n));windowPick.value="22";
const framePick=$("outlier-frame");
for(const frame of MMCatalog.frames)framePick.add(new Option(frame===60?"1H":frame+"m",frame));
function filter(){
 const previous=name.value;name.replaceChildren(new Option("All events",""));
 for(const [play,text] of [...tests,...vwapTests.map(([text])=>["VWAP",text]),...catalogObservations].filter(q=>pick.value==="All playbooks"||q[0]===pick.value))name.add(new Option(text,text));
 if(Array.from(name.options).some(o=>o.value===previous))name.value=previous;
 render();
}
function match(trace,stages,blocked){
 let stage=0, groups=trace.split("|").flatMap((x,i)=>x.split(".").slice(i?1:0));
 for(const g of groups){
  if(stage&&blocked&&g.includes(blocked)){stage=0;continue;}
  if(g.includes(stages[stage])&&++stage===stages.length)return true;
 }
 return false;
}
function matchingRows(playbook,event,w,symbolId,frame){
 const includes=(p,n)=>(playbook==="All playbooks"||p===playbook)&&(!event||n===event);
 const ix=window.miscMonkDailyResearch?.index;
 const h=days.indexOf(w),bands=ix?.symbols?.[symbolId];
 const tape=bands?.slice(0,h+1).flat()??[];
 const total=tape.reduce((n,x)=>n+x[1],0);
 const toCode=s=>alphabet[ix.events.indexOf(s)];
 const rows=[];
 if(total)for(const [play,text,steps,avoid] of tests){
  if(!includes(play,text))continue;
  const codes=steps.map(toCode),excluded=avoid?toCode(avoid):null;
  if(codes.some(x=>!x)||avoid&&!excluded)continue;
  const count=tape.reduce((n,[trace,weight])=>n+(match(trace,codes,excluded)?weight:0),0);
  if(count)rows.push([play,text,count,total]);
 }
 const coverage=[];
 if(tests.some(([p,n])=>includes(p,n))&&total)coverage.push(total+" usable auction sessions through "+ix.end+" UTC.");
 const sessionRows=vwapByDay[symbolId];
 if(sessionRows&&vwapTests.some(([text])=>includes("VWAP",text))){
  if(w<=22){
   for(const [text,side,outcome] of vwapTests){
    if(!includes("VWAP",text))continue;
    const sample=sessionRows.slice(0,w).filter(day=>day[side]>0);
    const count=sample.filter(day=>day[side]===outcome).length;
    if(count)rows.push(["VWAP",text,count,sample.length]);
   }
   coverage.push("VWAP eligibility requires a ±3σ close with another hour remaining.");
  }else coverage.push("VWAP has 5D, 11D and 22D coverage.");
 }
 const catalogSelected=catalogObservations.filter(([p,n])=>includes(p,n));
 const catalog=window.miscMonkCatalog;
 if(catalogSelected.length&&catalog&&Object.hasOwn(MMCatalog.assets,symbolId)){
  if(catalog.history(symbolId)){
   for(const [p,n,id] of catalogSelected){
    const result=catalog.summary(symbolId,id,frame,w);
    if(result?.observed&&result.days)rows.push([p,n,result.hits,result.days]);
   }
   coverage.push("Catalog observations use "+(frame===60?"1H":frame+"m")+" study candles and up to 22 verified UTC sessions.");
  }else if(catalog.archive(symbolId).failed()){
   coverage.push("Catalog history is unavailable.");
  }else{
   catalog.ensure(symbolId);
   coverage.push("Loading catalog history.");
  }
 }
 rows.sort((a,b)=>b[2]*a[3]-a[2]*b[3]||b[2]-a[2]||a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));
 return {rows,coverage};
}
function paint(body,note,result){
 body.replaceChildren();
 for(const [playbook,event,seen,eligible] of result.rows){
  const tr=document.createElement("tr");
  for(const value of [playbook,event,seen+"/"+eligible,(100*seen/eligible).toFixed(1)+"%"]){
   const td=document.createElement("td");td.textContent=value;tr.append(td);
  }
  body.append(tr);
 }
 const status=result.rows.length?"Occurrence is observed sessions divided by eligible sessions.":"No recorded observations for these filters.";
 note.textContent=[...result.coverage,status].join(" ");
}
function render(){
 const mirror=$("journal-outliers");
 const w=Number(windowPick.value),sym=symbol.value,frame=window.miscMonkCatalogSelection?.()?.frame??60;
 if(!box.hidden)paint($("outlier-event-rows"),$("outlier-event-coverage"),matchingRows(pick.value,name.value,w,sym,Number(framePick.value)));
 if(mirror?.open){
  const play=$("performance-playbook"),group=MMCatalog.books[play.value]?.name??play.value;
  paint($("journal-outlier-rows"),$("journal-outlier-status"),matchingRows(group,"",w,sym,frame));
 }
}
pick.addEventListener("change",filter);
name.addEventListener("change",render);
windowPick.addEventListener("change",render);
framePick.addEventListener("change",render);
new MutationObserver(render).observe(box,{attributes:true,attributeFilter:["hidden"]});
symbol.addEventListener("change",render);
$("journal-outliers")?.addEventListener("toggle",render);
$("performance-playbook").addEventListener("change",render);
document.addEventListener("miscmonk:catalog-history",render);
document.addEventListener("miscmonk:catalog-selection",render);
filter();
})();