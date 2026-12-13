"use strict";
const fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const api="https://api.india.delta.exchange/v2/products/";
const page="https://www.delta.exchange/fees?tab=trading-fees";
const symbols=["XAUTUSD","BTCUSD","ETHUSD","SOLUSD"];
const assert=(v,m)=>{if(!v)throw Error(m);};
function product(symbol,json){
 const p=json?.result, number=x=>(typeof x==="string"&&x.trim()!==""||typeof x==="number")?Number(x):NaN;
 assert(json?.success===true&&p?.symbol===symbol&&p.state==="live"&&p.notional_type==="vanilla"&&p.contract_type==="perpetual_futures",symbol+": unexpected product");
 const row={maker:number(p.maker_commission_rate),taker:number(p.taker_commission_rate),lot:number(p.contract_value),fundingHours:number(p.product_specs?.rate_exchange_interval)/3600};
 assert([row.maker,row.taker].every(n=>Number.isFinite(n)&&n>=0&&n<=.02)&&row.lot>0&&Number.isFinite(row.lot)&&row.fundingHours>0&&row.fundingHours<=24,symbol+": invalid specification");
 return row;
}
function gstFrom(html){
 const clean=html.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ");
 const found=[...new Set([...clean.matchAll(/(\d+(?:\.\d+)?)\s*%\s+GST\s+is\s+applicable\s+on\s+trading\s+fees/gi)].map(m=>Number(m[1])))];
 assert(found.length===1&&found[0]>=0&&found[0]<=50,"Missing or conflicting GST in Delta fee schedule");
 return found[0]/100;
}
function snapshot(docs,html,now){
 return {version:1,checkedAt:now.toISOString(),gst:gstFrom(html),assets:Object.fromEntries(symbols.map(s=>[s,product(s,docs[s])]))};
}
function parse(raw){return JSON.parse(raw.trim().replace(/^window\.miscMonkDeltaFeeData\s*=\s*/,"").replace(/;$/,""));}
function serialize(d){return "window.miscMonkDeltaFeeData = "+JSON.stringify(d)+";\n";}
function fetchText(url){
 return execFileSync("curl",["--fail","--silent","--show-error","--location","--retry","2","--max-time","15","--max-filesize","12000000",url],{encoding:"utf8",maxBuffer:12000000,timeout:55000});
}
if(require.main===module){
 const [old,output,fixtures]=process.argv.slice(2);
 const previous=parse(fs.readFileSync(old,"utf8")), now=new Date(), day=now.toISOString().slice(0,10);
 if(!fixtures&&previous.checkedAt?.slice(0,10)===day&&process.env.MM_FEE_FORCE!=="1"){fs.writeFileSync(output,serialize(previous));console.log("Fee snapshot already verified today");}
 else {
  const docs=Object.fromEntries(symbols.map(s=>[s,JSON.parse(fixtures?fs.readFileSync(fixtures+"/"+s+".json","utf8"):fetchText(api+s))]));
  const next=snapshot(docs,fixtures?fs.readFileSync(fixtures+"/fee.html","utf8"):fetchText(page),now);
  const changes=JSON.stringify([previous.gst,previous.assets])!==JSON.stringify([next.gst,next.assets]);
  next.changedAt=changes?next.checkedAt:(previous.changedAt??previous.checkedAt);
  fs.writeFileSync(output,serialize(next));
  console.log(changes?"Delta contract cost parameters changed":"Delta contract cost parameters unchanged");
 }
}
module.exports={snapshot,product,gstFrom,parse,serialize};
