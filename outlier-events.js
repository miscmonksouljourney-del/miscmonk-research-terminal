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
function render(){
 const mirror=$("journal-outliers");
 if(!box.open&&!mirror?.open)return;
 const root=$("outlier-event-rows"),msg=$("outlier-event-coverage"),w=Number(windowPick.value),ix=window.miscMonkDailyResearch?.index;
 root.replaceChildren();
 if(!ix?.symbols?.[symbol.value]){
  msg.textContent="No compatible historical auction event index for this asset.";
  $("journal-outlier-status").textContent=msg.textContent;
  $("journal-outlier-rows").replaceChildren();
  return;
 }
 const h=days.indexOf(w),ts=tests.filter(([p,n])=>(pick.value==="All playbooks"||p===pick.value)&&(!name.value||n===name.value));
 const tape=ix.symbols[symbol.value].slice(0,h+1).flat(),toCode=s=>alphabet[ix.events.indexOf(s)];
 const total=tape.reduce((n,x)=>n+x[1],0);
 const ordered=ts.flatMap(([play,text,steps,avoid])=>{
  const codes=steps.map(toCode),excluded=avoid?toCode(avoid):null;
  if(codes.some(x=>!x)||avoid&&!excluded)return [];
  const count=tape.reduce((a,[trace,n])=>a+(match(trace,codes,excluded)?n:0),0);return count?[[play,text,count,total]]:[];
 });
 const vwapSelected=pick.value==="VWAP"||(pick.value==="All playbooks"&&(!name.value||vwapTests.some(([text])=>text===name.value)));
 const sessionRows=vwapByDay[symbol.value];
 if(vwapSelected&&w<=22&&sessionRows){
  for(const [text,side,outcome] of vwapTests){
   if(name.value&&name.value!==text)continue;
   const sample=sessionRows.slice(0,w).filter(day=>day[side]>0);
   const count=sample.filter(day=>day[side]===outcome).length;
   if(count)ordered.push(["VWAP",text,count,sample.length]);
  }
 }
 const catalogSelected=catalogObservations.filter(([p,n])=>(pick.value==="All playbooks"||p===pick.value)&&(!name.value||n===name.value));
 const catalog=window.miscMonkCatalog;
 const actualFrame=window.miscMonkCatalogSelection?.()?.frame??60;
 if(catalogSelected.length&&catalog?.history(symbol.value)){
  for(const [p,n,id] of catalogSelected){
   const result=catalog.summary(symbol.value,id,actualFrame,w);
   if(result?.observed)ordered.push([p,n,result.hits,result.days]);
  }
 }else if(catalogSelected.length&&catalog&&!catalog.archive(symbol.value).failed())catalog.ensure(symbol.value);
 for(const values of ordered){
  const tr=document.createElement("tr");
  for(const v of [values[0],values[1],values[2]+"/"+values[3]]){const td=document.createElement("td");td.textContent=v;tr.append(td);}
  root.append(tr);
 }
 const auctionScope=pick.value==="VWAP"?"":w+"D · "+total+" usable auction sessions through "+ix.end+" UTC. ";
 const vwapScope=vwapSelected?(w<=22&&sessionRows?"VWAP · "+w+" complete sessions through 2026-12-10 UTC. VWAP counts are conditional on a ±3σ close with another hour remaining. ":"VWAP has 5D, 11D and 22D coverage. "):"";
 const catalogScope=catalogSelected.length?" Catalog observations use "+(actualFrame===60?"1H":actualFrame+"m")+" study candles and up to 22 verified UTC sessions. ":"";
 msg.textContent=auctionScope+vwapScope+catalogScope+(ordered.length?"Historical occurrences only.":"No matching occurrences for these filters.");
 const play=$("performance-playbook"),group=MMCatalog.books[play.value]?.name??play.value;
 const target=$("journal-outlier-rows");target.replaceChildren();
 const visible=ordered.filter(x=>x[0]===group);
 for(const [playbook,event,seen,n] of visible){
  const tr=document.createElement("tr");
  for(const text of [playbook,event,seen+"/"+n+" ("+(100*seen/n).toFixed(1)+"%)"]){const td=document.createElement("td");td.textContent=text;tr.append(td);}
  target.append(tr);
 }
 $("journal-outlier-status").textContent=visible.length?msg.textContent:"No recorded observations for this playbook and the current Outlier Events filters.";
}
pick.addEventListener("change",filter);name.addEventListener("change",render);windowPick.addEventListener("change",render);box.addEventListener("toggle",render);symbol.addEventListener("change",render);$("journal-outliers")?.addEventListener("toggle",render);
$("performance-playbook").addEventListener("change",render);
document.addEventListener("miscmonk:catalog-history",render);
document.addEventListener("miscmonk:catalog-selection",render);
filter();
})();