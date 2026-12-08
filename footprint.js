(()=>{
  "use strict";
  const panel=document.getElementById("panel-footprint");
  const asset=document.getElementById("asset");
  const details=document.getElementById("footprint-status");
  const coverage=document.getElementById("footprint-coverage");
  const mode=document.getElementById("footprint-mode");
  const refresh=document.getElementById("footprint-refresh");
  const totals=document.getElementById("footprint-totals");
  const body=document.getElementById("footprint-rows");
  const symbols=["XAUTUSD","BTCUSD","ETHUSD","SOLUSD"];
  const minute=60000, interval=2*minute, halfHour=30*minute, fourHours=240*minute;
  const retained=96*minute;
  const candlesHost="https://api.india.delta.exchange/v2/history/candles";
  const byId=id=>document.getElementById(id);
  const volume=sample=>sample.buys+sample.sells;
  const delta=sample=>sample.buys-sample.sells;
  const timeFormat=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  const decimal=new Intl.NumberFormat("en-US",{maximumFractionDigits:8});
  const clock=time=>timeFormat.format(time)+" IST";
  const signed=value=>value>0?"+"+decimal.format(value):decimal.format(value);
  const floor=time=>Math.floor(time/interval)*interval;

  let socket, running=false, retry, heartbeat, ticker, lastMessage=0;
  let subscribed=false, firstBar=0, attempts=0;
  let states=new Map(), snapshot=null, snapshotRequest, snapshotNote="";
  let observedAsset="", auction, prices, fourHourBars, pricesRequest, fourHourRequest;
  let lastAnalysisKey="", streamStart=0;
  const day=1440*minute, week=7*day;
  const boardFrames=[
    ["1m",minute,0],["2m",interval,0],["3m",3*minute,0],["5m",5*minute,0],
    ["15m",15*minute,0],["30m",halfHour,0],["1H",60*minute,1],
    ["4H",fourHours,2],["Daily",day,4],["Weekly",week,8],["Monthly",0,16]
  ];
  const priceSteps={XAUTUSD:.25,BTCUSD:5,ETHUSD:.25,SOLUSD:.01};
  const boardStamp=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});

  function boardStart(label,span,time){
    if(label==="Monthly"){
      const date=new Date(time);
      return Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1);
    }
    const offset=label==="Weekly"?4*day:0;
    return Math.floor((time-offset)/span)*span+offset;
  }

  function captureBoard(state,symbol,fill){
    for(const [label,span,group] of boardFrames){
      const start=boardStart(label,span,fill.time);
      let window=state.windows.get(label);
      if(!window||start>window.start){
        window={start,sample:bar()};
        state.windows.set(label,window);
      }
      if(start!==window.start)continue;
      const step=priceSteps[symbol]*group;
      const price=step?Number((Math.floor(fill.price/step+1e-9)*step).toFixed(8)):fill.price;
      addFill(window.sample,{...fill,price});
    }
  }
  function bar(){
    return {levels:new Map(),buys:0,sells:0,count:0,from:null,to:null};
  }
  function trade(price,size,role,time){
    const level=Number(price),volume=Number(size),stamp=Number(time)/1000;
    if(!Number.isFinite(level)||level<=0||!Number.isFinite(volume)||volume<=0||
      !Number.isFinite(stamp)||stamp<=0||!["maker","taker"].includes(role))return null;
    return {price:level,size:volume,buy:role==="taker",time:stamp};
  }
  function addFill(b,fill){
    let row=b.levels.get(fill.price);
    if(!row){row={price:fill.price,bid:0,ask:0};b.levels.set(fill.price,row);}
    if(fill.buy){row.ask+=fill.size;b.buys+=fill.size;}
    else{row.bid+=fill.size;b.sells+=fill.size;}
    b.count++;
    b.from=b.from===null?fill.time:Math.min(b.from,fill.time);
    b.to=b.to===null?fill.time:Math.max(b.to,fill.time);
  }
  function invalidate(){
    subscribed=false;
    firstBar=0;
    streamStart=0;
    states=new Map();
  }
  function connect(){
    if(!running)return;
    const connection=new WebSocket("wss://public-socket.india.delta.exchange");
    socket=connection;
    lastMessage=Date.now();
    connection.addEventListener("open",()=>{
      if(connection!==socket)return;
      lastMessage=Date.now();
      connection.send(JSON.stringify({type:"enable_heartbeat"}));
      connection.send(JSON.stringify({type:"subscribe",payload:{channels:[{name:"trades",symbols}]}}));
    });
    connection.addEventListener("message",event=>{
      if(connection!==socket)return;
      let data;
      try{data=JSON.parse(event.data);}catch{return;}
      lastMessage=Date.now();
      if(data.type==="subscriptions"){
        if(subscribed||!data.channels?.some(channel=>channel.name==="trades"&&symbols.every(s=>channel.symbols?.includes(s))))return;
        attempts=0;
        subscribed=true;
        streamStart=Date.now();
        firstBar=floor(streamStart)+interval;
        states=new Map(symbols.map(symbol=>[symbol,{bars:new Map(),windows:new Map(),cvd:0,revision:0}]));
        return;
      }
      if(!subscribed||data.type!=="trades")return;
      const state=states.get(data.sy);
      const fill=trade(data.p,data.s,{m:"maker",t:"taker"}[data.r],data.t);
      if(!state||!fill||fill.time<streamStart||fill.time>Date.now()+2000)return;
      captureBoard(state,data.sy,fill);
      if(fill.time<firstBar)return;
      const start=floor(fill.time);
      if(start<floor(Date.now())-retained)return;
      if(!state.bars.has(start))state.bars.set(start,bar());
      addFill(state.bars.get(start),fill);
      state.cvd+=fill.buy?fill.size:-fill.size;
      if(start<floor(Date.now()-3000))state.revision++;
    });
    connection.addEventListener("close",()=>{
      if(connection!==socket)return;
      socket=null;
      invalidate();
      if(running)retry=setTimeout(connect,Math.min(30000,1000*2**Math.min(attempts++,5)));
    });
    connection.addEventListener("error",()=>connection.close());
  }

  async function recent(symbol){
    snapshotRequest?.abort();
    snapshot=null;
    if(!symbols.includes(symbol)){snapshotNote="";return;}
    const request=new AbortController();
    snapshotRequest=request;
    snapshotNote="Loading recent trades…";
    render();
    try{
      const response=await fetch("https://api.india.delta.exchange/v2/trades/"+symbol,
        {cache:"no-store",signal:AbortSignal.any([request.signal,AbortSignal.timeout(9000)])});
      if(!response.ok)throw Error("Trade feed unavailable");
      const data=await response.json();
      if(!data.success||!Array.isArray(data.result))throw Error("Trade response unavailable");
      const sample=bar();
      for(const row of data.result){
        if(row.symbol!==symbol)continue;
        const fill=trade(row.price,row.size,row.buyer_role,row.timestamp);
        if(fill)addFill(sample,fill);
      }
      if(snapshotRequest!==request)return;
      if(!sample.count)throw Error("No verified trades");
      snapshot=sample;
      snapshotNote="";
    }catch{
      if(snapshotRequest!==request||request.signal.aborted)return;
      snapshotNote="Recent trade data is unavailable. Try refreshing the sample.";
    }
    render();
  }

  function collect(state,start,end){
    const sample=bar();
    for(let stamp=start;stamp<end;stamp+=interval){
      const part=state?.bars.get(stamp);
      if(!part)continue;
      sample.buys+=part.buys;
      sample.sells+=part.sells;
      sample.count+=part.count;
      sample.from??=part.from;
      sample.to=part.to;
      for(const row of part.levels.values()){
        const level=sample.levels.get(row.price)||{price:row.price,bid:0,ask:0};
        level.ask+=row.ask;
        level.bid+=row.bid;
        sample.levels.set(row.price,level);
      }
    }
    return sample;
  }

  async function candles(symbol,resolution,start,end,signal){
    const query=new URLSearchParams({resolution,symbol,start:start/1000,end:end/1000});
    const response=await fetch(candlesHost+"?"+query,{cache:"no-store",signal});
    if(!response.ok)throw Error("Candle feed unavailable");
    const payload=await response.json();
    if(!payload.success||!Array.isArray(payload.result))throw Error("Invalid candle feed");
    return new Map(payload.result.map(row=>[Number(row.time)*1000,{
      open:Number(row.open),high:Number(row.high),low:Number(row.low),
      close:Number(row.close),volume:row.volume==null?NaN:Number(row.volume)
    }]).filter(([time,row])=>Number.isFinite(time)&&row.low>0&&
      row.low<=Math.min(row.open,row.close)&&row.high>=Math.max(row.open,row.close)&&
      Object.values(row).every(Number.isFinite)&&row.volume>=0));
  }

  let pricesRetry=0, fourHourRetry=0;
  function refreshPrices(now=Date.now()){
    const symbol=asset.value;
    if(!running||!symbols.includes(symbol))return;
    const cut=Math.floor((now-3000)/minute)*minute;
    const fourCut=Math.floor((now-3000)/fourHours)*fourHours;
    if(!pricesRequest&&prices?.cut!==cut&&now>=pricesRetry){
      const request=pricesRequest=new AbortController();
      pricesRetry=now+15000;
      candles(symbol,"1m",cut-90*minute,cut,AbortSignal.any([request.signal,AbortSignal.timeout(12000)]))
        .then(rows=>{
          if(pricesRequest===request&&rows.has(cut-minute))prices={symbol,cut,rows};
        }).catch(()=>{}).finally(()=>{if(pricesRequest===request)pricesRequest=null;});
    }
    if(!fourHourRequest&&fourHourBars?.cut!==fourCut&&now>=fourHourRetry){
      const request=fourHourRequest=new AbortController();
      fourHourRetry=now+60000;
      candles(symbol,"4h",fourCut-2*fourHours,fourCut,AbortSignal.any([request.signal,AbortSignal.timeout(12000)]))
        .then(rows=>{
          if(fourHourRequest===request&&rows.has(fourCut-fourHours))fourHourBars={symbol,cut:fourCut,rows};
        }).catch(()=>{}).finally(()=>{if(fourHourRequest===request)fourHourRequest=null;});
    }
  }

  function aggregate(rows,start,end,step=minute){
    const result={start,end,open:rows?.get(start)?.open,high:-Infinity,low:Infinity,volume:0};
    for(let stamp=start;stamp<end;stamp+=step){
      const row=rows?.get(stamp);
      if(!row)return null;
      result.high=Math.max(result.high,row.high);
      result.low=Math.min(result.low,row.low);
      result.close=row.close;
      result.volume+=row.volume;
    }
    return result;
  }

  function verifiedFootprint(state,start,end){
    if(!state||firstBar>start)return null;
    for(let stamp=start;stamp<end;stamp+=interval){
      const expected=aggregate(prices?.rows,stamp,stamp+interval);
      const captured=state.bars.get(stamp);
      if(!expected||Math.abs(expected.volume-(captured?volume(captured):0))>
        Math.max(1e-7,expected.volume*1e-9))return null;
      if(captured&&[...captured.levels.keys()].some(price=>price<expected.low||price>expected.high))return null;
    }
    return collect(state,start,end);
  }

  function bins(sample,candle){
    const width=(candle.high-candle.low)/24;
    if(!width)return [];
    const rows=Array.from({length:24},(_,i)=>({low:candle.low+i*width,
      high:candle.low+(i+1)*width,bid:0,ask:0}));
    for(const row of sample.levels.values()){
      const bin=rows[Math.max(0,Math.min(23,Math.floor((row.price-candle.low)/width)))];
      bin.bid+=row.bid;
      bin.ask+=row.ask;
    }
    return rows;
  }

  function stacked(rows,total){
    const stacks=[];
    for(const [side,own,opposite,offset] of [["Buy","ask","bid",-1],["Sell","bid","ask",1]]){
      let start=-1;
      for(let i=0;i<=rows.length;i++){
        const peer=rows[i+offset]?.[opposite];
        const imbalance=i<rows.length&&peer>0&&rows[i][own]>=3*peer&&rows[i][own]>=total*.01;
        if(imbalance&&start<0)start=i;
        if(!imbalance&&start>=0){
          if(i-start>=3)stacks.push({side,low:rows[start].low,high:rows[i-1].high,count:i-start});
          start=-1;
        }
      }
    }
    return stacks;
  }

  function footprintRead(sample,candle,previous,priorCandle,levels){
    const total=volume(sample), net=delta(sample);
    const range=candle.high-candle.low;
    const rows=bins(sample,candle);
    const share=(area,field)=>area.reduce((sum,row)=>sum+row[field],0)/total;
    const lowSell=share(rows.slice(0,3),"bid"), highBuy=share(rows.slice(-3),"ask");
    const price=decimal.format;
    const nearest=Object.entries(levels||{}).sort((a,b)=>Math.abs(a[1]-candle.close)-Math.abs(b[1]-candle.close))[0];
    const edge=(extreme)=>Object.entries(levels||{}).filter(([,level])=>Math.abs(level-extreme)<=range/8)
      .sort((a,b)=>Math.abs(a[1]-extreme)-Math.abs(b[1]-extreme))[0];
    const low=edge(candle.low), high=edge(candle.high);
    const offLow=range>0&&candle.close>=candle.low+.45*range;
    const offHigh=range>0&&candle.close<=candle.high-.45*range;
    const absorbedSell=low&&offLow&&lowSell>=.18&&candle.close>low[1];
    const absorbedBuy=high&&offHigh&&highBuy>=.18&&candle.close<high[1];
    const absorption=[
      absorbedSell&&"Sell volume absorbed near "+low[0]+" "+price(low[1])+" ("+Math.round(lowSell*100)+"% of bar volume at the low)",
      absorbedBuy&&"Buy volume absorbed near "+high[0]+" "+price(high[1])+" ("+Math.round(highBuy*100)+"% at the high)"
    ].filter(Boolean).join(" · ");
    const priorDelta=previous&&volume(previous)>0?delta(previous)/volume(previous):null;
    const exhaustedBuy=priorDelta!==null&&candle.high>priorCandle.high&&offHigh&&highBuy<=.05&&net/total<priorDelta;
    const exhaustedSell=priorDelta!==null&&candle.low<priorCandle.low&&offLow&&lowSell<=.05&&net/total>priorDelta;
    const exhaustion=[
      exhaustedBuy&&"Buy participation faded at "+price(candle.high)+" and price closed off the high",
      exhaustedSell&&"Sell participation faded at "+price(candle.low)+" and price closed off the low"
    ].filter(Boolean).join(" · ");
    const stacks=stacked(rows,total).sort((a,b)=>b.count-a.count);
    const vwap=[...sample.levels.values()].reduce((sum,row)=>sum+row.price*(row.ask+row.bid),0)/total;
    const divergence=previous&&volume(previous)>0&&net<0&&candle.high>priorCandle.high?" · New high with falling capture CVD":
      previous&&volume(previous)>0&&net>0&&candle.low<priorCandle.low?" · New low with rising capture CVD":"";
    const direction=range&&net/total>=.1&&candle.close>candle.open&&candle.close>vwap&&
      candle.close>=candle.low+.7*range?1:range&&net/total<=-.1&&candle.close<candle.open&&
      candle.close<vwap&&candle.close<=candle.low+.3*range?-1:0;
    return {
      direction,reversal:absorbedSell&&!absorbedBuy?{direction:1,level:low}:absorbedBuy&&!absorbedSell?{direction:-1,level:high}:null,
      location:"Close "+price(candle.close)+" · 30m traded VWAP "+price(vwap)+
        (nearest?" · Near "+nearest[0]+" "+price(nearest[1]):"")+divergence,
      absorption:absorption||"No absorption pattern at a tracked level.",
      exhaustion:exhaustion||(priorDelta!==null?"No exhaustion pattern detected.":"Exhaustion comparison awaits the previous verified 30m bar."),
      imbalance:stacks.length?stacks.slice(0,3).map(stack=>stack.side+" stack "+price(stack.low)+"–"+price(stack.high)+
        " ("+stack.count+" rows, close "+(candle.close>stack.high?"above":candle.close<stack.low?"below":"within")+")").join(" · "):"No stacked imbalance detected.",
      delta:signed(net)+" ("+(100*net/total).toFixed(1)+"%)"
    };
  }

  function timeframe(rows,cut,size,count){
    const bars=[];
    const end=Math.floor(cut/size)*size;
    for(let i=count;i>0;i--){
      const bar=aggregate(rows,end-i*size,end-(i-1)*size);
      if(!bar)return [];
      bars.push(bar);
    }
    return bars;
  }

  function structure(bars,direction,after){
    const orient=row=>direction===1?row:{...row,high:-row.low,low:-row.high,close:-row.close};
    const rows=bars.map(orient);
    let swingHigh,swingLow,change,pullback,continuation,signal;
    for(let i=2;i<rows.length;i++){
      const pivot=rows[i-1], before=rows[i-2], current=rows[i];
      if(pivot.low<before.low&&pivot.low<current.low){
        if(change&&pivot.start>change.start&&pivot.low>change.low){
          pullback=pivot;
          continuation=swingHigh;
        }
        swingLow=pivot;
      }
      if(pivot.high>before.high&&pivot.high>current.high)swingHigh=pivot;
      if(change&&current.low<=change.low){
        change=pullback=continuation=signal=null;
      }
      if(change&&pullback&&continuation&&current.close>continuation.high&&rows[i-1].close<=continuation.high)
        signal=current;
      if(!change&&current.start>=after&&swingHigh&&swingLow&&
        current.close>swingHigh.high&&rows[i-1].close<=swingHigh.high){
        change={start:current.start,low:swingLow.low};
      }
    }
    return {change,pullback,signal};
  }

  function decide(context,read,byTime,closedCut,state){
    if(!context)return {name:"Awaiting a verified 1H close",next:"Wait for the 1H auction context and prior-day levels.",support:[]};
    const {levels,cut,close,previous}=context;
    const {VAL,VAH,POC,PDL,PDH}=levels;
    let direction=0,key,name="Watch the value boundaries",trigger="Wait for a 1H close outside value or a reclaim after an excursion.";
    let after=cut*1000;
    if(context.state==="inside"&&(previous<VAL||previous>VAH)){
      direction=previous<VAL?1:-1;
      key=direction===1?"VAL":"VAH";
      name="Failed Auction";
    }else if(context.state==="above"||context.state==="below"){
      direction=context.state==="above"?1:-1;
      key=direction===1?(close>PDH?"PDH":"VAH"):(close<PDL?"PDL":"VAL");
      name="Trend Continuation";
    }
    const higher=fourHourBars?.rows, fourCut=fourHourBars?.cut;
    const a=higher?.get(fourCut-2*fourHours), b=higher?.get(fourCut-fourHours);
    const bias=a&&b?(b.high>a.high&&b.low>a.low?1:b.high<a.high&&b.low<a.low?-1:0):null;
    const support=[["4H",bias===null?"Awaiting closed bars.":bias===0?"Mixed range structure.":
      (bias===1?"Higher high and higher low.":"Lower high and lower low.")+(direction&&bias!==direction?" Opposes the 1H playbook.":"")],
      ["1H",clock(cut*1000)+" · "+(context.state==="inside"?"Inside prior value":context.state==="above"?"Above prior VAH":context.state==="below"?"Below prior VAL":"At a value boundary")+"."]];
    if(!direction&&read?.reversal&&context.state==="inside"){
      ({direction}=read.reversal);
      [key]=read.reversal.level;
      name="Order Flow Reversal";
      after=Math.max(after,Math.floor(closedCut/halfHour)*halfHour);
    }
    if(!direction){
      for(const size of [15,5,2]){
        const bar=byTime[size].at(-1);
        const location=bar?.close>VAH?"above VAH":bar?.close<VAL?"below VAL":"inside or at prior value";
        support.push([size+"m",bar?clock(bar.end)+" · Closed "+location+" ("+decimal.format(bar.close)+").":"Awaiting a closed bar."]);
      }
      return {name,next:trigger,support};
    }
    const directionLabel=direction===1?"Long":"Short";
    const level=levels[key];
    const rangeBars=byTime[2].slice(-22,-1);
    const microHigh=rangeBars.length===21?Math.max(...rangeBars.map(bar=>bar.high)):null;
    const microLow=rangeBars.length===21?Math.min(...rangeBars.map(bar=>bar.low)):null;
    const micro=direction===1?microHigh:microLow;
    for(const size of [15,5]){
      const bar=byTime[size].at(-1);
      const crossed=bar&&bar.low<=level&&bar.high>=level;
      const held=bar&&(bar.close-level)*direction>0;
      support.push([size+"m",!bar?"Awaiting a closed bar.":clock(bar.end)+" · "+
        (crossed?(held?"Tested and held":"Tested and closed through")+" "+key:
          "Closed "+(bar.close>level?"above ":bar.close<level?"below ":"at ")+key)+" ("+decimal.format(bar.close)+")."]);
    }
    const last=byTime[2].at(-1);
    const two=structure(byTime[2],direction,after);
    const continuation=name==="Trend Continuation";
    const broke=last&&last.start>=after&&micro!==null&&(last.close-micro)*direction>0;
    const five=byTime[5].at(-1);
    const retest=five&&five.start>=after&&five.low<=level&&five.high>=level&&(five.close-level)*direction>0;
    const signal=continuation?(broke||(retest&&two.signal===last)?last:null):two.signal;
    const entry=signal?verifiedFootprint(state,signal.start,signal.end):null;
    const confirmed=entry&&volume(entry)>0&&delta(entry)*direction>0;
    const failed=byTime[5].length===2&&byTime[5].every(bar=>bar.start>=after&&(bar.close-level)*direction<0);
    const pocket=name==="Failed Auction"&&byTime[2].some(bar=>bar.start>=after&&
      (direction===1?bar.high>=POC:bar.low<=POC));
    support.push(["2m",confirmed?"Trigger fired "+clock(signal.end)+" · Delta "+signed(delta(entry))+".":
      signal?"Price trigger "+clock(signal.end)+" · "+(entry?"Delta did not confirm.":"Awaiting verified footprint."):
        two.pullback?(direction===1?"Higher low formed":"Lower high formed")+" · Watch for BOS.":
        two.change?"Structure shifted · Watch for a pullback.":"Awaiting a confirmed structure trigger."]);
    trigger=continuation?"Watch "+key+" "+decimal.format(level)+" for a retest and 2m break"+
      (micro===null?".":" or a 2m close "+(direction===1?"above ":"below ")+decimal.format(micro)+" (21-bar range)."):
      "Watch for 2m CHoCH → "+(direction===1?"higher low":"lower high")+" → BOS from "+key+" "+decimal.format(level)+".";
    const targets=name==="Failed Auction"?" First target POC "+decimal.format(POC)+", then "+(direction===1?"VAH.":"VAL."):"";
    const invalidation=" Invalidate if price accepts "+(direction===1?"below ":"above ")+key+".";
    if(failed)trigger="Setup invalidated by two closed 5m bars "+(direction===1?"below ":"above ")+key+". Wait for a new setup.";
    else if(pocket)trigger="POC already traded after the 1H reclaim. Reassess the remaining rotation.";
    else if(confirmed)trigger="2m trigger fired at "+clock(signal.end)+" with supportive delta."+targets+invalidation;
    else trigger+=" Require supportive 2m footprint and delta."+targets+invalidation;
    return {name:name+" · "+directionLabel+(failed?" · invalidated":pocket?" watch":confirmed?" · 2m trigger fired":" watch"),next:trigger,support};
  }

  let lastAnalysis={bar:null,coverage:"Waiting for Delta trades."};
  function updateAnalysis(now){
    const symbol=asset.value;
    const state=states.get(symbol);
    const closedCut=Math.floor((now-3000)/halfHour)*halfHour;
    const cut=Math.floor((now-3000)/minute)*minute;
    const context=auction?.symbol===symbol&&auction.cut*1000===Math.floor(now/3600000)*3600000?auction:null;
    const key=[symbol,closedCut,cut,firstBar,prices?.cut,fourHourBars?.cut,context?.cut,state?.revision].join(":");
    if(key===lastAnalysisKey)return lastAnalysis;
    lastAnalysisKey=key;
    const start=closedCut-halfHour;
    const candle=aggregate(prices?.rows,start,closedCut);
    const sample=verifiedFootprint(state,start,closedCut);
    const priorCandle=aggregate(prices?.rows,start-halfHour,start);
    const previous=verifiedFootprint(state,start-halfHour,start);
    const read=sample&&candle&&volume(sample)>0?footprintRead(sample,candle,previous,priorCandle,context?.levels):null;
    const coverage=!symbols.includes(symbol)?"30m footprint unavailable for "+symbol+". Select a Delta instrument.":
      !subscribed?"Waiting for the Delta trade connection.":
      start<firstBar?"First full 30m capture closes at "+clock(Math.ceil(firstBar/halfHour)*halfHour+halfHour)+".":
      !sample?"Waiting for the 30m capture to match the exchange’s closed candle volume.":
      "No traded volume in the last closed 30m bar.";
    const latest=prices?.cut===cut?prices.rows:null;
    const byTime=Object.fromEntries([[2,36],[5,2],[15,2]].map(([size,count])=>[size,timeframe(latest,cut,size*minute,count)]));
    const plan=decide(context,read,byTime,cut,state);
    const initiative=read?.direction===1?"Buyers":read?.direction===-1?"Sellers":"Unconfirmed";
    const flow=read?"30m closed "+clock(closedCut)+" · "+initiative+" initiative · Delta "+read.delta:"30m · "+coverage;
    byId("order-flow-playbook").textContent=plan.name;
    byId("order-flow-read").textContent=flow+(read?" · "+read.absorption:"");
    byId("order-flow-next").textContent=plan.next;
    const list=byId("order-flow-timeframes");
    list.replaceChildren();
    for(const [name,description] of plan.support){
      const row=put(list,"div","");
      put(row,"dt",name);
      put(row,"dd",description);
    }
    byId("footprint-location").textContent=read?.location||coverage;
    byId("footprint-absorption").textContent=read?"Absorption · "+read.absorption:"";
    byId("footprint-exhaustion").textContent=read?"Exhaustion · "+read.exhaustion:"";
    byId("footprint-imbalance").textContent=read?"Imbalances · "+read.imbalance:"";
    byId("footprint-initiative").textContent=read?flow:"";
    lastAnalysis={bar:sample,coverage,plan,read};
    return lastAnalysis;
  }

  function boardFlow(sample){
    if(!sample?.count)return null;
    const share=100*delta(sample)/volume(sample);
    return {label:share>=10?"buy-led":share<=-10?"sell-led":"mixed",
      direction:share>=10?"buy":share<=-10?"sell":"mixed", share};
  }

  function boardCard(root,frame,start,sample,flow,symbol){
    const [label,,group]=frame;
    const card=put(root,"article","");
    card.className="footprint-time-card";
    put(card,"h4",label);
    put(card,"p",boardStamp.format(start)+" IST · Forming");
    const capture=streamStart>start?"Partial since "+boardStamp.format(streamStart)+" IST":
      streamStart?"Captured from open":"Awaiting stream";
    put(card,"p",capture);
    const description=flow?"Δ "+(flow.share>0?"+":"")+flow.share.toFixed(1)+"% · "+decimal.format(volume(sample))+" contracts":"Awaiting trades";
    const headline=put(card,"p",description);
    headline.className="footprint-card-delta";
    if(flow)headline.dataset.direction=flow.direction;

    const table=put(card,"table","");
    table.setAttribute("aria-label",label+" footprint");
    const header=put(put(table,"thead",""),"tr","");
    const step=priceSteps[symbol]*group;
    for(const name of [step?"Price band":"Price","Bid","Ask"]){
      const cell=put(header,"th",name);
      cell.scope="col";
    }
    const body=put(table,"tbody","");
    if(!sample?.count){
      const empty=put(put(body,"tr",""),"td","No captured trades");
      empty.className="footprint-empty";
      empty.colSpan=3;
      return;
    }
    const top=[...sample.levels.values()].sort((a,b)=>(b.bid+b.ask)-(a.bid+a.ask)||b.price-a.price)
      .slice(0,7).sort((a,b)=>b.price-a.price);
    const max=Math.max(...top.map(row=>Math.max(row.bid,row.ask)));
    for(const row of top){
      const tr=put(body,"tr","");
      const price=put(tr,"th",step?decimal.format(row.price)+"–"+decimal.format(row.price+step):decimal.format(row.price));
      price.scope="row";
      if(step)price.title="From "+decimal.format(row.price)+" up to "+decimal.format(row.price+step)+" (exclusive)";
      for(const [amount,side] of [[row.bid,"sell"],[row.ask,"buy"]]){
        const cell=put(tr,"td",decimal.format(amount));
        if(amount){
          cell.dataset.direction=side;
          cell.style.setProperty("--footprint-fill",100*amount/max+"%");
        }
      }
    }
  }

  let boardKey="";
  function renderBoard(state,symbol,now,analysis){
    const root=byId("footprint-board"), summary=byId("footprint-live-summary");
    const playbook=byId("footprint-live-playbook"), coverage=byId("footprint-live-capture");
    const supported=symbols.includes(symbol);
    const windows=boardFrames.map(frame=>{
      const start=boardStart(frame[0],frame[1],now);
      const live=state?.windows?.get(frame[0]);
      const sample=live?.start===start?live.sample:null;
      return {frame,start,sample,flow:boardFlow(sample)};
    });
    const key=[symbol,streamStart,analysis.plan?.name,analysis.plan?.next,analysis.read?.delta,
      ...windows.flatMap(({start,sample})=>[start,sample?.count])].join("|");
    if(key===boardKey)return;
    boardKey=key;
    root.replaceChildren();
    for(const {frame,start,sample,flow} of windows)boardCard(root,frame,start,sample,flow,symbol);
    playbook.textContent="";
    coverage.textContent="";
    if(!supported){
      summary.textContent="A live footprint feed is unavailable for "+symbol+".";
      return;
    }

    const active=windows.filter(window=>window.flow);
    if(!active.length){
      summary.textContent=subscribed?"Connected. Waiting for trades in the selected instrument.":"Waiting for the Delta trade stream.";
    }else{
      const byHorizon=[
        ["Execution",[0,4]],["Intraday",[4,7]],["Higher timeframes",[7,11]]
      ].map(([horizon,[start,end]])=>{
        const reads=windows.slice(start,end).filter(window=>window.flow);
        if(!reads.length)return horizon+" awaiting trades";
        const directions=new Set(reads.map(window=>window.flow.label));
        if(directions.size===1)return horizon+" "+reads[0].flow.label+" ("+reads.map(window=>window.frame[0]).join(", ")+")";
        return horizon+" split ("+reads.map(window=>window.frame[0]+" "+window.flow.label).join(", ")+")";
      });
      summary.textContent=byHorizon.join(" · ")+".";
      const partial=active.filter(window=>streamStart>window.start).map(window=>window.frame[0]);
      coverage.textContent="Live since "+boardStamp.format(streamStart)+" IST."+
        (partial.length?" Partial candles: "+partial.join(", ")+".":" All displayed candles were captured from their open.")+
        " Timeframes share trades. The forming readings can change.";
    }
    const closed=analysis.read;
    const confirmed=closed?"Last verified 30m: "+(closed.direction===1?"buyer initiative":closed.direction===-1?"seller initiative":"initiative unconfirmed")+
      ", delta "+closed.delta+". ":"";
    const plan=analysis.plan;
    playbook.textContent=confirmed+(plan?plan.name+" · "+plan.next:"");
  }

  function put(parent,tag,value){
    const node=document.createElement(tag);
    node.textContent=value;
    parent.append(node);
    return node;
  }
  function render(now=Date.now()){
    const symbol=asset.value;
    const next=updateAnalysis(now);
    if(panel.hidden)return;
    const state=states.get(symbol);
    renderBoard(state,symbol,now,next);
    refresh.hidden=mode.value!=="recent"||!symbols.includes(symbol);
    let sample=null, label="", cvd=null;
    if(!symbols.includes(symbol)){
      label="Live footprint data is available for XAUTUSD.P, BTCUSD.P, ETHUSD.P, and SOLUSD.P.";
    }else if(mode.value==="recent"){
      sample=snapshot;
      label=sample?"Latest "+sample.count+" returned fills · "+clock(sample.from)+"–"+clock(sample.to)+" · sample only":snapshotNote;
    }else if(mode.value==="closed30"||mode.value==="forming30"){
      const forming=mode.value==="forming30";
      const cut=forming?Math.floor(now/halfHour)*halfHour:Math.floor((now-3000)/halfHour)*halfHour-halfHour;
      if(forming&&subscribed&&firstBar<=cut){
        sample=collect(state,cut,Math.min(floor(now)+interval,cut+halfHour));
        label=clock(cut)+"–"+clock(cut+halfHour)+" · Forming 30m bar";
      }else if(!forming&&next.bar){
        sample=next.bar;
        label=clock(cut)+"–"+clock(cut+halfHour)+" · Verified closed 30m bar";
      }else if(forming&&subscribed){
        const live=state?.windows?.get("30m");
        sample=live?.start===cut?live.sample:null;
        label="Forming 30m bar · "+(streamStart>cut?"Partial capture since "+clock(streamStart):"Capture from bar open");
      }else label=next.coverage;
      cvd=subscribed&&now>=firstBar?state.cvd:null;
    }else if(subscribed&&state&&now>=firstBar){
      const cutoff=mode.value==="closed"?floor(now-3000)-interval:floor(now);
      if(cutoff>=firstBar){
        const closed=mode.value==="closed";
        sample=closed?verifiedFootprint(state,cutoff,cutoff+interval):state.bars.get(cutoff)||bar();
        label=sample?clock(cutoff)+"–"+clock(cutoff+interval)+" · "+(closed?"verified closed 2m bar":"forming 2m bar"):
          "Waiting for the 2m capture to match the exchange’s closed candle volume.";
      }else label="First fully captured 2m bar closes at "+clock(firstBar+interval)+".";
      cvd=state.cvd;
    }else if(subscribed){
      label="Clean 2m capture starts at "+clock(firstBar)+". Recent fills are available now.";
    }else{
      label="Waiting for the live trades connection. Recent fills are available as a separate snapshot.";
    }
    const supported=symbols.includes(symbol);
    const status=!supported?"Delta feed unavailable for "+symbol:subscribed?"Delta trade stream connected":
      socket?"Connecting to Delta trades…":"Delta trade stream reconnecting…";
    if(details.textContent!==status)details.textContent=status;
    details.dataset.state=supported&&subscribed?"live":"waiting";
    if(coverage.textContent!==label)coverage.textContent=label;
    totals.replaceChildren();
    body.replaceChildren();

    function metric(name,value,direction){
      const tile=put(totals,"span","");
      put(tile,"small",name);
      const number=put(tile,"strong",value);
      if(direction)number.dataset.direction=direction;
    }
    const tone=value=>value>0?"buy":value<0?"sell":"";
    if(sample){
      const total=volume(sample), net=delta(sample);
      metric("Bid volume",decimal.format(sample.sells),sample.sells?"sell":"");
      metric("Ask volume",decimal.format(sample.buys),sample.buys?"buy":"");
      metric("Delta",signed(net),tone(net));
      if(total)metric("Delta %",(net>0?"+":"")+(100*net/total).toFixed(1)+"%",tone(net));
      metric("Fills",decimal.format(sample.count));
      const rows=[...sample.levels.values()].sort((a,b)=>b.price-a.price);
      let maxPrint=0, peakVolume=0;
      for(const row of rows){
        maxPrint=Math.max(maxPrint,row.bid,row.ask);
        peakVolume=Math.max(peakVolume,row.bid+row.ask);
      }
      function fillCell(tr,size,direction){
        const cell=put(tr,"td",decimal.format(size));
        if(size){
          cell.dataset.direction=direction;
          cell.style.setProperty("--footprint-fill",100*size/maxPrint+"%");
        }
      }
      for(const row of rows){
        const tr=put(body,"tr","");
        const price=put(tr,"th",decimal.format(row.price));
        price.scope="row";
        if(row.bid+row.ask===peakVolume){
          tr.dataset.peak="";
          price.title="Most traded price in this view";
        }
        fillCell(tr,row.bid,"sell");
        fillCell(tr,row.ask,"buy");
        const change=row.ask-row.bid;
        put(tr,"td",signed(change)).dataset.direction=tone(change);
      }
    }
    if(!sample?.count){
      const empty=put(put(body,"tr",""),"td",sample?"No fills captured in this window.":"No price levels available for this view yet.");
      empty.className="footprint-empty";
      empty.colSpan=4;
    }
    if(cvd!==null)metric("Capture CVD since "+clock(firstBar),signed(cvd),tone(cvd));
  }

  function select(){
    if(panel.hidden)return;
    if(asset.value!==observedAsset){
      observedAsset=asset.value;
      snapshotRequest?.abort();
      snapshot=null;
      snapshotNote="";
    }
    if(mode.value==="recent")recent(observedAsset);
    else render();
  }
  function activate(){
    if(!running){
      running=true;
      connect();
      ticker=setInterval(()=>{
        refreshPrices();
        render();
      },1000);
      heartbeat=setInterval(()=>{
        const now=Date.now();
        if(socket&&now-lastMessage>40000)socket.close();
        else if(socket?.readyState===WebSocket.OPEN&&now-lastMessage>15000)socket.send(JSON.stringify({type:"ping"}));
        for(const state of states.values()){
          for(const start of state.bars.keys())if(start<floor(now)-retained)state.bars.delete(start);
        }
      },5000);
    }
    select();
    refreshPrices();
  }
  new MutationObserver(activate).observe(panel,{attributes:true,attributeFilter:["hidden"]});
  asset.addEventListener("change",()=>{
    auction=null;
    prices=null;
    fourHourBars=null;
    pricesRetry=0;
    fourHourRetry=0;
    pricesRequest?.abort();
    fourHourRequest?.abort();
    pricesRequest=null;
    fourHourRequest=null;
    select();
    refreshPrices();
    render();
  });
  document.addEventListener("miscmonk:auction",event=>{
    auction=event.detail;
    render();
  });
  mode.addEventListener("change",select);
  refresh.addEventListener("click",()=>recent(asset.value));
  window.addEventListener("pagehide",()=>{
    running=false;
    clearTimeout(retry);
    clearInterval(ticker);
    clearInterval(heartbeat);
    const connection=socket;
    socket=null;
    connection?.close();
    snapshotRequest?.abort();
    pricesRequest?.abort();
    fourHourRequest?.abort();
    pricesRequest=null;
    fourHourRequest=null;
    invalidate();
  });
  window.addEventListener("pageshow",activate);
  activate();
})();
