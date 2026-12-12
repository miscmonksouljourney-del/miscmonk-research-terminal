(()=>{
  "use strict";
  const panel=document.getElementById("panel-footprint");
  const overview=document.getElementById("panel-overview");
  const chartTabPanel=document.getElementById("panel-chart");
  const heatmapTabPanel=document.getElementById("panel-heatmap");
  const asset=document.getElementById("asset");
  const details=document.getElementById("footprint-status");
  const coverage=document.getElementById("footprint-coverage");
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
  let states=new Map();
  let auction, prices, pricesRequest;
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

  function candleEnd(label,span,start){
    const date=new Date(start);
    return label==="Monthly"?Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1):start+span;
  }

  function groupedPrice(price,step){
    return step?Number((Math.floor(price/step+1e-9)*step).toFixed(8)):price;
  }

  const bubbleWindow=60*minute, bubbleCapacity=1024;
  function captureBubble(state,fill){
    state.tradeTape[state.fillSequence%bubbleCapacity]=fill;
    state.fillSequence++;
    if(!state.latestFill||fill.time>=state.latestFill.time)state.latestFill=fill;
  }

  function largeTrades(tape,now){
    const fills=(tape||[]).filter(fill=>fill.time>=now-bubbleWindow&&fill.time<=now);
    if(fills.length<30)return {fills:[],waiting:true};
    const ranked=fills.sort((a,b)=>b.size-a.size||b.time-a.time);
    const cutoff=ranked[Math.ceil(ranked.length*.05)-1].size;
    const median=ranked[Math.floor(ranked.length/2)].size;
    return {fills:ranked.filter(fill=>fill.size>=cutoff&&fill.size>median).slice(0,48),waiting:false};
  }

  window.miscMonkLargeTrades=(symbol,now=Date.now())=>largeTrades(states.get(symbol)?.tradeTape,now);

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
      const price=groupedPrice(fill.price,step);
      const sample=window.sample;
      if(sample.openTime===undefined||fill.time<sample.openTime){
        sample.openTime=fill.time;
        sample.open=fill.price;
      }
      if(sample.lastTime===undefined||fill.time>=sample.lastTime){
        sample.lastTime=fill.time;
        sample.last=fill.price;
      }
      sample.high=Math.max(sample.high??fill.price,fill.price);
      sample.low=Math.min(sample.low??fill.price,fill.price);
      addFill(sample,{...fill,price});
    }
  }
  function bar(){
    return {levels:new Map(),buys:0,sells:0,count:0};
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
  }
  function invalidate(){
    subscribed=false;
    firstBar=0;
    streamStart=0;
    previousPrint=null;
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
        states=new Map(symbols.map(symbol=>[symbol,{bars:new Map(),windows:new Map(),tradeTape:[],fillSequence:0,cvd:0,revision:0}]));
        return;
      }
      if(!subscribed||data.type!=="trades")return;
      const state=states.get(data.sy);
      const fill=trade(data.p,data.s,{m:"maker",t:"taker"}[data.r],data.t);
      if(!state||!fill||fill.time<streamStart||fill.time>Date.now()+2000)return;
      captureBoard(state,data.sy,fill);
      captureBubble(state,fill);
      observeChartLevels(data.sy,fill);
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

  function collect(state,start,end){
    const sample=bar();
    for(let stamp=start;stamp<end;stamp+=interval){
      const part=state?.bars.get(stamp);
      if(!part)continue;
      sample.buys+=part.buys;
      sample.sells+=part.sells;
      sample.count+=part.count;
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

  let pricesRetry=0;
  function refreshPrices(now=Date.now()){
    const symbol=asset.value;
    if(!running||!symbols.includes(symbol))return;
    const cut=Math.floor((now-3000)/minute)*minute;
    if(!pricesRequest&&prices?.cut!==cut&&now>=pricesRetry){
      const request=pricesRequest=new AbortController();
      pricesRetry=now+15000;
      candles(symbol,"1m",cut-90*minute,cut,AbortSignal.any([request.signal,AbortSignal.timeout(12000)]))
        .then(rows=>{
          if(pricesRequest===request&&rows.has(cut-minute)){
            prices={symbol,cut,rows};
            document.dispatchEvent(new CustomEvent("miscmonk:minute-feed",{detail:prices}));
          }
        }).catch(()=>{}).finally(()=>{if(pricesRequest===request)pricesRequest=null;});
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

  // A read-only view of the existing verified tape. Only the last completed,
  // fully elapsed 2m window before the simulated entry may confirm the gate.
  window.miscMonkGateFootprint=(symbol,entryAt,side)=>{
    if(!subscribed||prices?.symbol!==symbol||![1,-1].includes(side)||!Number.isFinite(entryAt))return null;
    const end=Math.floor(entryAt*1000/interval)*interval, start=end-interval;
    if(prices.cut<end)return null;
    const sample=verifiedFootprint(states.get(symbol),start,end);
    if(!sample||volume(sample)<=0)return null;
    return {directional:delta(sample)*side>0};
  };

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
    const rejectsSell=absorbedSell||exhaustedSell&&low&&candle.close>low[1];
    const rejectsBuy=absorbedBuy||exhaustedBuy&&high&&candle.close<high[1];
    const reversal=rejectsSell&&!rejectsBuy?{direction:1,level:low,evidence:absorbedSell?"Absorption":"Exhaustion"}:
      rejectsBuy&&!rejectsSell?{direction:-1,level:high,evidence:absorbedBuy?"Absorption":"Exhaustion"}:null;
    return {
      direction,reversal,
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
    if(!context)return {name:"Awaiting a verified 1H close",next:"Wait for the 1H auction context and prior-day levels."};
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
    const reaction=read?.reversal;
    const outerReversal=reaction&&direction&&reaction.direction!==direction&&["PDH","PDL"].includes(reaction.level[0]);
    let evidence="";
    if(name!=="Failed Auction"&&reaction&&(context.state==="inside"||outerReversal)){
      ({direction,evidence}=reaction);
      [key]=reaction.level;
      name="Order Flow Reversal";
      after=Math.max(after,Math.floor(closedCut/halfHour)*halfHour);
    }
    if(!direction)return {name,next:trigger};
    const directionLabel=direction===1?"Long":"Short";
    const level=levels[key];
    const rangeBars=byTime[2].slice(-22,-1);
    const microHigh=rangeBars.length===21?Math.max(...rangeBars.map(bar=>bar.high)):null;
    const microLow=rangeBars.length===21?Math.min(...rangeBars.map(bar=>bar.low)):null;
    const micro=direction===1?microHigh:microLow;
    const last=byTime[2].at(-1);
    const two=structure(byTime[2],direction,after);
    const continuation=name==="Trend Continuation";
    const broke=last&&last.start>=after&&micro!==null&&(last.close-micro)*direction>0&&(last.close-level)*direction>0;
    const five=byTime[5].at(-1);
    const retest=five&&five.start>=after&&five.low<=level&&five.high>=level&&(five.close-level)*direction>0;
    const signal=continuation?(broke||(retest&&two.signal===last)?last:null):two.signal;
    const entry=signal?verifiedFootprint(state,signal.start,signal.end):null;
    const confirmed=entry&&volume(entry)>0&&delta(entry)*direction>0;
    const failed=byTime[5].length===2&&byTime[5].every(bar=>bar.start>=after&&(bar.close-level)*direction<0);
    const pocket=name==="Failed Auction"&&byTime[2].some(bar=>bar.start>=after&&
      (direction===1?bar.high>=POC:bar.low<=POC));
    trigger=continuation?"Watch a "+key+" retest and 2m break, or continuation without a retest"+
      (micro===null?" on a confirmed 2m micro-range break.":" on a 2m close "+(direction===1?"above ":"below ")+decimal.format(micro)+"."):
      "Watch for 2m CHoCH → "+(direction===1?"higher low":"lower high")+" → BOS from "+key+" "+decimal.format(level)+".";
    const targets=name==="Failed Auction"?" First target POC "+decimal.format(POC)+", then "+(direction===1?"VAH.":"VAL."):"";
    const invalidation=" Invalidate if price accepts "+(direction===1?"below ":"above ")+key+".";
    if(failed)trigger="Setup invalidated by two closed 5m bars "+(direction===1?"below ":"above ")+key+". Wait for a new setup.";
    else if(pocket)trigger="POC already traded after the 1H reclaim. Reassess the remaining rotation.";
    else if(confirmed)trigger="2m trigger fired at "+clock(signal.end)+" with supportive delta."+targets+invalidation;
    else trigger+=" Require supportive 2m footprint and delta."+targets+invalidation;
    const side=direction===1?"Buy":"Sell";
    const status=failed?"Setup invalidated":pocket?"POC already traded":confirmed?side+" trigger confirmed":
      signal?(entry?side+" price trigger · Delta did not confirm":side+" price trigger · Waiting for verified footprint"):
      side+" watch · Waiting for the 2m trigger";
    return {name:name+" · "+directionLabel+(failed?" · invalidated":pocket?" watch":confirmed?" · 2m trigger fired":" watch"),next:trigger,
      status,side:confirmed&&!failed&&!pocket?side.toLowerCase():"",
      history:{name,direction,level:key,evidence,wickOnly:name==="Failed Auction"&&!(context.previousHourly<VAL||context.previousHourly>VAH)}};
  }

  function livePlaybookWatch(symbol,auction,trade,forming,now,plan){
    const cut=Math.floor(now/3600000)*3600;
    const wait=(title,because,next)=>({title,tone:"wait",because,next});
    if(auction?.symbol!==symbol||auction.cut!==cut)
      return wait("Wait · confirming the hourly close","The last completed hour is not verified yet.","Don't read the new candle as confirmation.");
    const {VAL,VAH,POC}=auction.levels||{};
    if(![VAL,VAH,POC].every(Number.isFinite))
      return wait("Wait · value levels unavailable","I can't place price against verified prior value.","");
    if(!trade||!Number.isFinite(trade.price)||now-trade.time>30000)
      return wait("Wait · latest trade is stale","The hourly close is known, but live price is not current.","");
    const price=trade.price, below=forming?.low<VAL||price<VAL, above=forming?.high>VAH||price>VAH;
    const inside=price>VAL&&price<VAH;
    const [name,rule,edge]=auction.watch;
    const level=n=>(symbol==="SOLUSD"?decimal:overlayPrice).format(n);
    const closeNote="The last 1H closed "+(auction.state==="inside"?"inside prior value":
      auction.state==="boundary"?"at a value edge":auction.state==="below"?"below VAL":"above VAH")+
      " at "+level(auction.close)+".";
    if(auction.state==="inside"&&below&&above)
      return wait("Wait · both value edges swept","This hour traded beyond both VAL and VAH. That's not a clean Failed Auction.","Let the 1H close establish which side held.");
    if(auction.state==="inside"&&(below||above)){
      const e=below?"VAL":"VAH", boundary=below?VAL:VAH, side=below?"long":"short", lean=below?"bullish":"bearish";
      return {...wait("Wait · Failed Auction "+side+" candidate",
        inside?"Price swept "+e+" ("+level(boundary)+") and is back inside value, but the 1H candle is still open.":
          "Price tested outside "+e+" ("+level(boundary)+"). This hour has not closed back inside value.",
        "First, a 1H close back inside. Then look for "+lean+" 2m structure and footprint delta. A close outside "+e+" cancels this candidate."),edge:e};
    }
    if(name.startsWith("Failed Auction")){
      const long=edge==="VAL", beyond=long?price<=VAL:price>=VAH;
      if(beyond)return wait("Wait · reclaim under pressure","The last 1H closed back inside, but price is back at or through "+edge+".","Don't count the earlier reclaim as confirmation that this retest held.");
      const reached=long?forming?.high>=POC||price>=POC:forming?.low<=POC||price<=POC;
      if(reached)return wait("Skip · first target already traded","Price has reached POC ("+level(POC)+") since the reclaim close.","A move beyond POC is a different setup.");
      return {title:name,tone:"watch",because:"The 1H reclaim is confirmed. POC ("+level(POC)+") is the first target if still untouched.",
        next:"Wait for "+(long?"bullish":"bearish")+" 2m CHoCH/BOS and supportive footprint delta. Check room to POC against the structural stop."};
    }
    if((auction.state==="below"&&price>=VAL)||(auction.state==="above"&&price<=VAH)){
      const e=auction.state==="below"?"VAL":"VAH";
      const liveLocation=inside?"back inside value":price===auction.levels[e]?"testing "+e:"at or through the opposite value edge";
      return {...wait("Wait · reclaim attempt", closeNote+" Price is now "+liveLocation+".",
        "Watch the next 1H close. A close back inside value puts Failed Auction on watch."),edge:e};
    }
    if(name.startsWith("Trend Continuation")){
      const short=auction.state==="below";
      const reference=plan.history?.name==="Trend Continuation"?plan.history.level:edge;
      const boundary=auction.levels[reference];
      const beyond=short?price<boundary:price>boundary;
      const side=short?"below":"above";
      const location=price===boundary?"at "+reference:beyond?side+" "+reference:(short?"back above ":"back below ")+reference;
      const crossed=short?forming?.high>=boundary:forming?.low<=boundary;
      const retest=beyond&&crossed?" This forming hour has already reached that level.":"";
      const because=closeNote+" Price is now "+location+" ("+level(boundary)+")."+retest;
      if(plan.history?.name==="Order Flow Reversal")return wait("Wait · "+plan.name,because,plan.next);
      return {title:"WAIT · "+(short?"short watch":"long watch")+(beyond?" "+side+" "+reference:" · "+reference+" test"),
        because,
        next:plan.history?.name==="Trend Continuation"?plan.next:rule};
    }
    const liveLocation=inside?"inside prior value":below&&price<VAL?"below VAL":above&&price>VAH?"above VAH":"at a value edge";
    return wait("Wait · no confirmed setup",closeNote+" Price is now "+liveLocation+".",
      "Watch the next 1H close at VAL or VAH.");
  }

  function renderPlaybookNarrative(symbol,context,state,now,plan){
    const status=byId("live-trade-status"), condition=byId("live-trade-condition");
    const triggered=plan.side||["Setup invalidated","POC already traded"].includes(plan.status)||plan.status?.includes("price trigger");
    const auctionRead=window.miscMonkAuctionRead?.();
    let watch=null;
    if(symbols.includes(symbol)&&!triggered){
      const start=Math.floor(now/3600000)*3600000;
      const hour=state?.windows.get("1H");
      const sample=hour?.start===start?hour.sample:null;
      const cut=prices?.symbol===symbol?Math.min(now,prices.cut):start;
      const verified=cut>start?aggregate(prices.rows,start,cut):null;
      const range={low:Math.min(verified?.low??Infinity,sample?.low??Infinity),
        high:Math.max(verified?.high??-Infinity,sample?.high??-Infinity)};
      watch=livePlaybookWatch(symbol,auctionRead,state?.latestFill,range,now,plan);
    }
    let title;
    if(plan.side)title=plan.side.toUpperCase()+" · 2m trigger confirmed";
    else if(watch){
      const action=watch.title.match(/^(Wait|Skip) · /i);
      title=action?watch.title.replace(action[1],action[1].toUpperCase()):"WAIT · "+watch.title;
    }else title="WAIT · "+(plan.status|| (context?"watching for a setup":"confirming the hourly close"));
    const explanation=watch?.because??(context?
      "The last verified 1H closed at "+(symbol==="SOLUSD"?decimal:overlayPrice).format(context.close)+".":"");
    const next=watch?.next??plan.next;
    if(status.textContent!==title)status.textContent=title;
    const side=plan.side||"wait";
    if(status.dataset.side!==side)status.dataset.side=side;
    const reason=byId("live-trade-reason");
    if(reason.textContent!==explanation)reason.textContent=explanation;
    if(condition.textContent!==next)condition.textContent=next;
    const priceLabel=byId("live-decision-price");
    const fill=state?.latestFill;
    if(priceLabel){
      const price=fill&&now-fill.time<=30000?"Last "+(symbol==="SOLUSD"?decimal:overlayPrice).format(fill.price):"";
      if(priceLabel.textContent!==price)priceLabel.textContent=price;
    }
  }

  let activePlan;
  function updateAnalysis(now){
    const symbol=asset.value;
    const state=states.get(symbol);
    const closedCut=Math.floor((now-3000)/halfHour)*halfHour;
    const cut=Math.floor((now-3000)/minute)*minute;
    const context=auction?.symbol===symbol&&auction.cut*1000===Math.floor(now/3600000)*3600000?auction:null;
    const key=[symbol,closedCut,cut,firstBar,prices?.cut,context?.cut,state?.revision].join(":");
    if(key===lastAnalysisKey){renderPlaybookNarrative(symbol,context,state,now,activePlan);return;}
    lastAnalysisKey=key;
    const start=closedCut-halfHour;
    const candle=aggregate(prices?.rows,start,closedCut);
    const sample=verifiedFootprint(state,start,closedCut);
    const priorCandle=aggregate(prices?.rows,start-halfHour,start);
    const previous=verifiedFootprint(state,start-halfHour,start);
    const read=sample&&candle&&volume(sample)>0?footprintRead(sample,candle,previous,priorCandle,context?.levels):null;
    const latest=prices?.cut===cut?prices.rows:null;
    const byTime=Object.fromEntries([[2,36],[5,2]].map(([size,count])=>[size,timeframe(latest,cut,size*minute,count)]));
    const plan=activePlan=decide(context,read,byTime,cut,state);
    renderPlaybookNarrative(symbol,context,state,now,plan);
    const direction=byId("live-direction");
    direction.textContent=plan.side==="buy"?"Buy":plan.side==="sell"?"Sell":"Wait";
    direction.dataset.side=plan.side||"wait";
    if(plan.history){
      const {name,direction,level,evidence}=plan.history;
      byId("playbook-name").textContent=plan.name;
      byId("playbook-note").textContent=name==="Trend Continuation"?
        "Watch "+level+" retest or direct 2m micro-range "+(direction===1?"breakout.":"breakdown."):
        name==="Order Flow Reversal"?evidence+" near "+level+" · Await 2m structure and delta.":"1H back inside value · First rotation reference POC.";
    }else{
      byId("playbook-name").textContent="Wait";
      byId("playbook-note").textContent=plan.next;
    }
    const playbook=plan.history?{...plan.history,symbol,cut:context.cut}:null;
    document.dispatchEvent(new CustomEvent("miscmonk:playbook",{detail:playbook}));
  }

  function boardFlow(sample){
    if(!sample?.count)return null;
    const share=100*delta(sample)/volume(sample);
    return {label:share>=10?"buy-led":share<=-10?"sell-led":"mixed",
      direction:share>=10?"buy":share<=-10?"sell":"mixed", share};
  }

  function priceLabel(price,step){
    return step?decimal.format(price)+"–"+decimal.format(price+step):decimal.format(price);
  }

  function describeFlow(root,sample,flow,peak,step){
    if(!flow){
      put(root,"p","Waiting for trades in this window.");
      return;
    }
    const lead=flow.direction==="buy"?"Buy-led":flow.direction==="sell"?"Sell-led":"Mixed";
    const direction=put(root,"strong",lead);
    if(flow.direction!=="mixed")direction.dataset.direction=flow.direction;
    put(root,"p",decimal.format(sample.buys)+" bought at the ask and "+decimal.format(sample.sells)+" sold at the bid. Net delta "+
      signed(delta(sample))+" contracts ("+(flow.share>0?"+":"")+flow.share.toFixed(1)+"%).");
    if(sample.count>1){
      const move=Math.sign(sample.last-sample.open);
      let response="Price is unchanged from the first captured trade at "+decimal.format(sample.open)+".";
      if(move){
        response="Price moved "+(move>0?"up":"down")+" from "+decimal.format(sample.open)+" to "+decimal.format(sample.last)+".";
        if(flow.direction!=="mixed"){
          const aligned=move>0?flow.direction==="buy":flow.direction==="sell";
          response+=" Price "+(aligned?"moved with":"moved against")+" the dominant aggressive flow.";
        }
      }
      put(root,"p",response);
    }
    if(peak){
      const total=peak.bid+peak.ask;
      put(root,"p","Most traded "+(step?"band ":"price ")+priceLabel(peak.price,step)+
        " had "+decimal.format(total)+" contracts ("+(100*total/volume(sample)).toFixed(1)+"% of captured volume).");
    }
  }

  function boardCard(root,frame,start,sample,flow,symbol,signal,levels){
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
    const ranked=[...sample.levels.values()].sort((a,b)=>(b.bid+b.ask)-(a.bid+a.ask)||b.price-a.price);
    const markers=new Map();
    for(const type of ["absorption","exhaustion"]){
      for(const event of signal?.[type]||[]){
        const price=groupedPrice(event.price,step);
        if(!markers.has(price))markers.set(price,[]);
        markers.get(price).push({type,event});
      }
    }
    const shown=new Map(ranked.slice(0,7).map(row=>[row.price,row]));
    for(const price of markers.keys()){
      if(sample.levels.has(price))shown.set(price,sample.levels.get(price));
    }
    const references=new Map();
    for(const [name,color] of Object.entries(levelColors)){
      const level=levels?.[name];
      if(!Number.isFinite(level)||level<sample.low||level>sample.high)continue;
      const price=groupedPrice(level,step);
      if(!references.has(price))references.set(price,[]);
      references.get(price).push({name,level,color});
      shown.set(price,sample.levels.get(price)??{price});
    }
    const top=[...shown.values()].sort((a,b)=>b.price-a.price);
    const max=Math.max(...top.map(row=>Math.max(row.bid??0,row.ask??0)));
    for(const row of top){
      const tr=put(body,"tr","");
      const price=put(tr,"th",priceLabel(row.price,step));
      price.scope="row";
      if(step)price.title="From "+decimal.format(row.price)+" up to "+decimal.format(row.price+step)+" (exclusive)";
      const keys=references.get(row.price);
      if(keys){
        tr.dataset.keyLevel="";
        tr.style.setProperty("--level-color",keys[0].color);
        for(const {name,level,color} of keys){
          const badge=put(price,"span",name);
          badge.className="footprint-level-badge";
          badge.style.setProperty("--badge-color",color);
          badge.title=name+" "+decimal.format(level);
        }
      }
      for(const {type,event} of markers.get(row.price)||[]){
        tr.dataset.patternRow="";
        const badge=put(price,"span",type==="absorption"?"A":"E");
        badge.className="footprint-pattern";
        badge.dataset.pattern=type;
        badge.title="Possible "+type+" · "+event.text;
        badge.setAttribute("aria-label",badge.title);
      }
      for(const [amount,side] of [[row.bid,"sell"],[row.ask,"buy"]]){
        const cell=put(tr,"td",amount===undefined?"—":decimal.format(amount));
        if(amount===undefined){
          cell.className="footprint-reference-only";
          cell.setAttribute("aria-label","No captured trades at this price");
          cell.title="No captured trades at this price";
        }else if(amount){
          cell.dataset.direction=side;
          cell.style.setProperty("--footprint-fill",100*amount/max+"%");
        }
      }
    }
  }

  const chartFrame=byId("footprint-candle-frame"), orderFrame=byId("footprint-order-frame");
  const fitLevels=byId("footprint-fit-levels"), chart=byId("footprint-candle-chart");
  const showBubbles=byId("footprint-big-trades"), bubbleStatus=byId("footprint-bubble-status");
  const countdown=byId("footprint-candle-countdown");
  const overlayTools=document.createElement("div");
  overlayTools.id="xaut-auction-overlays";
  overlayTools.hidden=true;
  const overlayControls=document.createElement("div");
  overlayControls.style.cssText="display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:8px";
  overlayTools.append(overlayControls);
  function overlayToggle(id,title){
    const label=document.createElement("label");
    const input=document.createElement("input");
    input.type="checkbox";input.id=id;input.checked=true;
    label.append(input," "+title);overlayControls.append(label);
    input.addEventListener("change",()=>render());
    return input;
  }
  const showVwap=overlayToggle("xaut-session-vwap","Session VWAP");
  const showNodes=overlayToggle("xaut-prior-nodes","Prior-day LVN / HVN");
  const overlayNote=document.createElement("p");
  overlayNote.className="comparison-note";
  overlayTools.append(overlayNote);
  fitLevels.closest("label").after(overlayTools);

  const overlaysBySymbol=new Map();
  let overlayVersion=0;
  const utcDate=stamp=>new Date(stamp).toISOString().slice(0,10);
  const overlayPrice=new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
  function contiguous(rows,start,end){
    const ordered=[];
    for(let t=start;t<end;t+=minute){
      if(!rows.has(t))return null;
      ordered.push([t,rows.get(t)]);
    }
    return ordered;
  }
  function addVwap(rows,weighted=0,volume=0,points=new Map()){
    for(const [start,bar] of rows){
      weighted+=(bar.high+bar.low+bar.close)/3*bar.volume;
      volume+=bar.volume;
      if(volume>0)points.set(start+minute,weighted/volume);
    }
    return {weighted,volume,points};
  }
  function estimateNodes(rows){
    const floor=Math.min(...rows.map(([,r])=>r.low)),ceil=Math.max(...rows.map(([,r])=>r.high));
    const step=(ceil-floor)/50;
    if(!(step>0))return [];
    const bins=new Float64Array(50);
    const index=price=>Math.max(0,Math.min(49,Math.floor((price-floor)/step)));
    for(const [,r] of rows){
      if(r.high===r.low){bins[index(r.close)]+=r.volume;continue;}
      for(let i=index(r.low);i<=index(r.high);i++){
        const overlap=Math.max(0,Math.min(r.high,floor+(i+1)*step)-Math.max(r.low,floor+i*step));
        bins[i]+=r.volume*overlap/(r.high-r.low);
      }
    }
    const smooth=Array.from(bins,(v,i)=>((bins[i-1]??v)+2*v+(bins[i+1]??v))/4);
    const peak=Math.max(...smooth);
    if(!(peak>0))return [];
    const candidates={HVN:[],LVN:[]};
    for(let i=2;i<smooth.length-2;i++){
      const around=smooth.slice(i-2,i+3);
      const mid=smooth[i];
      if(mid===Math.max(...around)&&mid>smooth[i-1]&&mid>=peak*.35)
        candidates.HVN.push({i,score:mid,kind:"HVN",price:floor+(i+.5)*step});
      const left=Math.max(...smooth.slice(Math.max(0,i-14),i));
      const right=Math.max(...smooth.slice(i+1,i+15));
      const shoulder=Math.min(left,right);
      if(mid===Math.min(...around)&&mid<smooth[i-1]&&shoulder>=peak*.12&&mid<=shoulder*.6)
        candidates.LVN.push({i,score:shoulder-mid,kind:"LVN",price:floor+(i+.5)*step});
    }
    function pick(list){const chosen=[];for(const n of list.sort((a,b)=>b.score-a.score)){
      if(chosen.every(c=>Math.abs(c.i-n.i)>=4))chosen.push(n);
      if(chosen.length===2)break;
    }return chosen;}
    return [...pick(candidates.HVN),...pick(candidates.LVN)];
  }
  function refreshOverlays(symbol,now,needVwap,needNodes){
    const anchor=Math.floor(now/day)*day,cut=Math.floor((now-3000)/minute)*minute;
    if(overlaysBySymbol.get(symbol)?.anchor!==anchor)overlaysBySymbol.set(symbol,{anchor,cut:anchor,nodes:null,vwap:null,retry:{}});
    const state=overlaysBySymbol.get(symbol);
    const current=()=>overlaysBySymbol.get(symbol)===state;
    function load(key,start,end,apply){
      if(state[key+"Busy"]||now<(state.retry[key]??0)||end<=start)return;
      state[key+"Busy"]=true;state.retry[key]=now+20000;
      candles(symbol,"1m",start,end-minute,AbortSignal.timeout(15000)).then(feed=>{
        const rows=contiguous(feed,start,end);
        if(!rows)throw Error("Missing candles");
        if(current()){apply(rows);state[key+"Error"]=false;}
      }).catch(()=>{if(current())state[key+"Error"]=true;}).finally(()=>{
        state[key+"Busy"]=false;
        if(current()){overlayVersion++;render();}
      });
    }
    if(needNodes&&state.nodes===null)load("nodes",anchor-day,anchor,rows=>{state.nodes=estimateNodes(rows);});
    if(needVwap&&cut>state.cut){
      const recent=prices?.symbol===symbol?contiguous(prices.rows,state.cut,cut):null;
      const apply=rows=>{const vwap=state.vwap;
        state.vwap=addVwap(rows,vwap?.weighted,vwap?.volume,vwap?.points);state.cut=cut;};
      if(recent&&!state.vwapBusy){apply(recent);state.vwapError=false;overlayVersion++;}
      else load("vwap",state.cut,cut,apply);
    }
    return state;
  }
  window.miscMonkPriorNodes=(symbol,now)=>{
    if(!symbols.includes(symbol))return null;
    const state=refreshOverlays(symbol,now,false,true);
    return {anchor:state.anchor,nodes:state.nodes,error:!!state.nodesError};
  };
  window.miscMonkPriorGoldNodes=now=>window.miscMonkPriorNodes("XAUTUSD",now);
  const chartLevelNarrative=byId("chart-level-narrative");
  const chartTradeNarrative=byId("chart-large-trade-narrative");
  const chartPatternNarrative=byId("chart-pattern-narrative");
  const levelBrief=byId("chart-level-brief"),tradeBrief=byId("chart-trade-brief"),patternBrief=byId("chart-pattern-brief");
  const narrativePrice=new Intl.NumberFormat("en-US",{maximumFractionDigits:4});
  function setNarrative(node,text){
    if(node.textContent!==text)node.textContent=text;
  }
  const keyLevelNames=["PDH","VAH","POC","VAL","PDL"];
  let monitoredSymbol,previousPrint;
  const monitoredLevels=new Map();
  function updateChartLevels(symbol,now){
    if(symbol!==monitoredSymbol){
      monitoredSymbol=symbol;
      monitoredLevels.clear();
      previousPrint=null;
    }
    if(!symbols.includes(symbol))return;
    const levels=auction?.symbol===symbol&&auction.cut*1000===Math.floor(now/3600000)*3600000?auction.levels:null;
    const nodes=window.miscMonkPriorNodes(symbol,now)?.nodes??[];
    const current=[
      ...keyLevelNames.map(name=>({name,price:levels?.[name]})),
      ...nodes.map(({kind,price})=>({name:kind,price}))
    ];
    const active=new Set();
    for(const {name,price} of current){
      if(!Number.isFinite(price)||price<=0)continue;
      const id=name+":"+price;
      active.add(id);
      if(!monitoredLevels.has(id))monitoredLevels.set(id,{name,price,near:false,touched:false});
    }
    for(const id of monitoredLevels.keys())if(!active.has(id))monitoredLevels.delete(id);
    const recent=[...monitoredLevels.values()]
      .filter(level=>level.event&&now-level.event.time<=30*minute)
      .sort((a,b)=>b.event.time-a.event.time).slice(0,3);
    const latest=recent[0];
    setNarrative(levelBrief,latest?(latest.event.touched?latest.name+" touched":"Near "+latest.name):"Key levels");
    const text=recent.map(({name,price,event})=>event.touched
      ? name+" touched · "+narrativePrice.format(price)+" · "+clock(event.time)
      : "Approaching "+name+" · "+narrativePrice.format(price)+" · "+clock(event.time)).join("  |  ");
    setNarrative(chartLevelNarrative,text||"No recent approaches or touches observed.");
  }
  function observeChartLevels(symbol,fill){
    if((chartTabPanel.hidden&&heatmapTabPanel.hidden)||symbol!==monitoredSymbol||fill.time<(previousPrint?.time??0))return;
    const previous=previousPrint&&fill.time-previousPrint.time<=15000?previousPrint:null;
    previousPrint=fill;
    for(const level of monitoredLevels.values()){
      const gap=fill.price-level.price;
      const near=Math.abs(gap)<=level.price*.0005;
      const crossed=previous&&(previous.price-level.price)*gap<0;
      const touched=Math.abs(gap)<=level.price*1e-10||crossed;
      if(touched&&!level.touched)level.event={touched:true,time:fill.time};
      else if(near&&!level.near&&!touched)level.event={touched:false,time:fill.time};
      level.touched=near&&(level.touched||Boolean(touched));
      level.near=near;
    }
  }

  let bubbleHits=[],candlePatternHits=[];
  const chartPanel=byId("candlestick-panel");
  const chartBarLimit=label=>label==="Monthly"?24:60;
  let lastPlot;
  const viewport=window.miscMonkChartViewport(chart,()=>{if(lastPlot)drawCandles(...lastPlot);});

  function updateCountdown([label,span],start,now){
    const end=candleEnd(label,span,start);
    const seconds=Math.max(0,Math.ceil((end-now)/1000));
    const days=Math.floor(seconds/86400);
    const parts=[Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60];
    const value=(days?days+"d ":"")+parts.map(part=>String(part).padStart(2,"0")).join(":");
    if(countdown.textContent!==value)countdown.textContent=value;
    countdown.toggleAttribute("data-soon",seconds<=15);
    countdown.title="Closes "+boardStamp.format(end)+" IST";
  }
  const workspaceStyle=getComputedStyle(byId("live-chart-workspace"));
  const levelColors=Object.fromEntries(["PDH","VAH","POC","VAL","PDL"].map(name=>[
    name,workspaceStyle.getPropertyValue("--key-level-"+name.toLowerCase()).trim()
  ]));
  const candleSources={"1m":"1m","2m":"1m","3m":"3m","5m":"5m","15m":"15m","30m":"30m",
    "1H":"1h","4H":"4h",Daily:"1d",Weekly:"1d",Monthly:"1d"};
  let chartData,chartRequest,chartRetry=0,chartVersion=0,boardKey="";

  function comparisonRows(rows,frame,now){
    const [label,span]=frame;
    const current=boardStart(label,span,now);
    const base=label==="2m"?minute:label==="Weekly"||label==="Monthly"?day:span;
    const result=[];
    let end=candleEnd(label,span,current);
    let start=current;
    for(let i=0;i<chartBarLimit(label);i++){
      const observedEnd=end>now?Math.floor(now/base)*base+base:end;
      const row=aggregate(rows,start,observedEnd,base);
      if(row)result.unshift({...row,start,end,forming:end>now});
      end=start;
      start=boardStart(label,span,start-1);
    }
    return result;
  }

  function refreshComparison(symbol,frame,now){
    if(!symbols.includes(symbol))return;
    const [label,span]=frame;
    const key=symbol+":"+label;
    if(chartRequest?.key===key||now<chartRetry&&chartData?.key===key)return;
    chartRequest?.controller.abort();
    const controller=new AbortController();
    const request=chartRequest={key,controller};
    chartRetry=now+15000;
    if(chartData?.key!==key)chartData={key};
    const start=boardStart(label,span,now-(span||32*day)*(chartBarLimit(label)+1));
    candles(symbol,candleSources[label],start,Math.floor(now/1000)*1000,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]))
      .then(rows=>{
        if(chartRequest!==request)return;
        const history=comparisonRows(rows,frame,now);
        chartData={key,history,fetchedAt:now};
      }).catch(()=>{
        if(chartRequest===request)chartData={...chartData,error:true};
      }).finally(()=>{
        if(chartRequest!==request)return;
        chartRequest=null;
        chartVersion++;
        render();
      });
  }

  function displayedCandles(data,live,start){
    const rows=(data?.history||[]).filter(row=>row.start<=start&&(!row.forming||row.start===start)).map(row=>({...row,forming:row.start===start}));
    if(live?.start!==start||!live.sample.count)return rows;
    const sample=live.sample;
    const last=rows.at(-1);
    if(last?.start===start){
      if(sample.lastTime>=data.fetchedAt){
        last.high=Math.max(last.high,sample.high);
        last.low=Math.min(last.low,sample.low);
        last.close=sample.last;
      }
    }else rows.push({start,forming:true,partial:true,open:sample.open,high:sample.high,low:sample.low,close:sample.last});
    return rows;
  }

  function drawCandles(rows,levels,frame,bubbles,overlays,feedError){
    lastPlot=[rows,levels,frame,bubbles,overlays,feedError];
    const [selection,span]=frame;
    viewport.setKey(asset.value+":"+selection);
    bubbleHits=[];candlePatternHits=[];
    const width=chart.clientWidth||350,height=chart.clientHeight||240;
    const scale=window.devicePixelRatio||1;
    chart.width=width*scale;
    chart.height=height*scale;
    const ctx=chart.getContext("2d");
    const guideList=Object.entries(levelColors).filter(([name])=>Number.isFinite(levels?.[name]));
    byId("footprint-candle-levels").textContent=guideList.length?guideList.map(([name])=>name+" "+decimal.format(levels[name])).join(" · "):
      "Key levels appear after the 1H auction context loads.";
    if(!ctx||!rows.length){
      chart.setAttribute("aria-label",selection+" candlestick chart awaiting data");
      byId("footprint-candle-status").textContent=feedError?"Candle feed unavailable · retrying":"Loading exchange candles…";
      viewport.clear();
      return;
    }
    ctx.scale(scale,scale);
    ctx.font="11px system-ui";
    const left=12,right=width-91,top=13,bottom=height-27;
    if(right<=left){viewport.clear();return;}
    const [start,end]=viewport.timeRange(0,rows.length,rows.length,Math.min(4,rows.length));
    viewport.layout(left,right,top,bottom);
    rows=rows.slice(Math.floor(start),Math.ceil(end));
    const latest=rows.at(-1);
    chart.setAttribute("aria-label",selection+" candlestick chart showing "+rows.length+" candles");
    byId("footprint-candle-status").textContent=rows.length+" "+selection+" candles · "+
      (latest.partial?"live capture only":latest.forming?"last forming":"completed only")+(feedError?" · feed retrying":"");
    const slot=(right-left)/(end-start), xAt=i=>left+slot*(i+Math.floor(start)-start+.5);
    let high=Math.max(...rows.map(row=>row.high)),low=Math.min(...rows.map(row=>row.low));
    if(fitLevels.checked&&guideList.length){
      high=Math.max(high,...guideList.map(([name])=>levels[name]));
      low=Math.min(low,...guideList.map(([name])=>levels[name]));
    }
    const latestVwap=overlays?.vwap?.points.get(overlays.cut);
    if(fitLevels.checked&&Number.isFinite(latestVwap)){
      high=Math.max(high,latestVwap);low=Math.min(low,latestVwap);
    }
    const space=Math.max((high-low)*.08,high*1e-6);
    [low,high]=viewport.priceRange(low-space,high+space);
    const y=price=>top+(high-price)/(high-low)*(bottom-top);
    const line=(x1,y1,x2,y2,color)=>{
      ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    };
    for(let i=0;i<5;i++){
      const price=high-(high-low)*i/4;
      const at=y(price);
      line(left,at,right,at,"#7086a23b");
      ctx.fillStyle="#91a9c4";
      ctx.fillText(price.toLocaleString("en-US",{maximumFractionDigits:price<100?4:2}),right+6,at+4);
    }
    const bodyWidth=Math.max(1,Math.min(34,slot*.59));
    ctx.save();
    ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
    rows.forEach((row,i)=>{
      const x=xAt(i), color=row.close>=row.open?"#79d8ad":"#f28da1";
      line(x,y(row.high),x,y(row.low),color);
      ctx.fillStyle=color;
      ctx.globalAlpha=row.forming ? .62 : 1;
      ctx.fillRect(x-bodyWidth/2,Math.min(y(row.open),y(row.close)),bodyWidth,Math.max(1,Math.abs(y(row.open)-y(row.close))));
      ctx.globalAlpha=1;
    });
    if(overlays){
      ctx.save();
      ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
      const trace=overlays.vwap?.points;
      if(trace){
        ctx.strokeStyle="#7de5f5";ctx.lineWidth=1.8;ctx.beginPath();
        let started=false;
        rows.forEach((row,i)=>{
          if(row.start<overlays.anchor)return;
          const end=Math.min(candleEnd(selection,span,row.start),overlays.cut);
          const value=trace.get(end);
          if(end<=row.start||!Number.isFinite(value)){started=false;return;}
          const x=xAt(i);
          if(started)ctx.lineTo(x,y(value));else ctx.moveTo(x,y(value));
          if(i===rows.length-1)ctx.lineTo(Math.min(right,x+slot*.45),y(value));
          started=true;
        });
        ctx.stroke();
      }
      for(const node of overlays.nodes??[]){
        if(node.price<low||node.price>high)continue;
        const at=y(node.price), color=node.kind==="LVN"?"#ffd282":"#c5a6ff";
        ctx.lineWidth=1;ctx.setLineDash(node.kind==="LVN"?[2,4]:[7,4]);
        line(left,at,right,at,color);ctx.setLineDash([]);
        ctx.fillStyle="#101622";ctx.fillRect(right-32,at-12,31,11);
        ctx.fillStyle=color;ctx.fillText(node.kind,right-30,at-3);
      }
      ctx.restore();
    }
    const indexByStart=new Map(rows.map((row,index)=>[row.start,index]));
    const visibleFills=bubbles.filter(fill=>indexByStart.has(boardStart(selection,span,fill.time))&&fill.price>=low&&fill.price<=high);
    const largest=Math.max(1,...visibleFills.map(fill=>fill.size));
    for(const fill of [...visibleFills].reverse()){
      const start=boardStart(selection,span,fill.time), index=indexByStart.get(start);
      const fraction=(fill.time-start)/(candleEnd(selection,span,start)-start);
      const x=xAt(index)+slot*(fraction-.5)*.6, at=y(fill.price);
      const radius=3+8*Math.sqrt(fill.size/largest);
      ctx.beginPath();
      ctx.arc(x,at,radius,0,Math.PI*2);
      ctx.fillStyle=fill.buy?"#5bdda76e":"#ff809873";
      ctx.fill();
      ctx.strokeStyle=fill.buy?"#93f3c9":"#ffa9b9";
      ctx.stroke();
      bubbleHits.push({x,y:at,radius,fill});
    }
    const visibleLevels=guideList.filter(([name])=>levels[name]>=low&&levels[name]<=high)
      .sort(([a],[b])=>levels[b]-levels[a]);
    let labelY=top-15;
    for(const [name,color] of visibleLevels){
      const at=y(levels[name]);
      ctx.setLineDash([4,3]);
      line(left,at,right,at,color);
      ctx.setLineDash([]);
      labelY=Math.max(at,labelY+14);
      if(labelY>bottom+2)continue;
      ctx.fillStyle="#101622";
      ctx.fillRect(left+1,labelY-8,30,12);
      ctx.fillStyle=color;
      ctx.fillText(name,left+3,labelY+1);
    }
    ctx.restore();
    const markers=window.miscMonkFootprintMarkers(asset.value);
    candlePatternHits=window.miscMonkPaintFootprintMarkers(ctx,markers,{left,right,top,bottom,y},event=>{
      const bucket=boardStart(selection,span,event.time),index=indexByStart.get(bucket);
      if(index===undefined)return null;
      const fraction=(event.time-bucket)/(candleEnd(selection,span,bucket)-bucket);
      return {bucket,x:xAt(index)+(fraction-.5)*slot*.72};
    });
    if(candlePatternHits.length)chart.setAttribute("aria-label",chart.getAttribute("aria-label")+
      " and "+candlePatternHits.length+" possible footprint signals");
    const at=stamp=>selection==="Daily"||selection==="Weekly"||selection==="Monthly"?
      new Date(stamp).toLocaleDateString("en-IN",{month:"short",day:"numeric",timeZone:"Asia/Kolkata"}):clock(stamp).replace(/:\d{2} IST$/,"");
    ctx.fillStyle="#a6b9d1";
    ctx.fillText(at(rows[0].start),left,height-8);
    ctx.textAlign="right";
    ctx.fillText(at(rows.at(-1).start)+" IST",right,height-8);
  }

  function footprintPatterns(sample,step){
    const range=sample.high-sample.low;
    if(sample.count<12||sample.levels.size<4||range<=step*4||range<=0)return null;
    const bins=Array.from({length:8},()=>({bid:0,ask:0}));
    for(const row of sample.levels.values()){
      const index=Math.max(0,Math.min(7,Math.floor(8*(row.price+step/2-sample.low)/range)));
      bins[index].bid+=row.bid;
      bins[index].ask+=row.ask;
    }
    const total=volume(sample), absorption=[], exhaustion=[];
    for(const [side,field,opposite,edgeIndex,nextIndex,extreme,rejection] of [
      ["sell","bid","ask",0,1,sample.low,sample.last>=sample.low+.35*range],
      ["buy","ask","bid",7,6,sample.high,sample.last<=sample.high-.35*range]
    ]){
      if(!rejection)continue;
      const edge=bins[edgeIndex][field], other=bins[edgeIndex][opposite], nearby=bins[nextIndex][field];
      const share=Math.round(100*edge/total), price=decimal.format(extreme);
      if(edge>=total*.18&&edge>=other*1.5)absorption.push({price:extreme,side,text:side+" aggression near "+price+
        " made up "+share+"% of captured volume, then price moved away from that extreme"});
      if(edge+other>0&&edge<=total*.05&&nearby>=total*.12)exhaustion.push({price:extreme,side,text:side+" aggression thinned near "+price+
        " ("+share+"% of volume at the edge vs "+Math.round(100*nearby/total)+"% in the adjacent band), then price moved away"});
    }
    return {absorption,exhaustion};
  }

  const patternTypes=["absorption","exhaustion"];
  window.miscMonkFootprintMarkers=symbol=>{
    const slots=states.get(symbol)?.patternMarkers?.get(orderFrame.value);
    return slots?[...slots.values()].flat():[];
  };

  window.miscMonkPaintFootprintMarkers=(ctx,markers,{left,right,top,bottom,y},project)=>{
    const hits=[],shown=new Set();
    ctx.save();
    ctx.font="bold 10px system-ui";
    ctx.textAlign="center";ctx.textBaseline="middle";
    const ordered=[...markers].sort((a,b)=>b.time-a.time);
    for(const event of ordered){
      const at=project(event),py=y(event.price);
      if(!at||at.x<left||at.x>right||py<top||py>bottom)continue;
      const key=[at.bucket,event.type,event.side].join("|");
      if(shown.has(key))continue;
      shown.add(key);
      const absorption=event.type==="absorption";
      const x=Math.max(left+9,Math.min(right-9,at.x+(absorption?-8:8)));
      const cy=Math.max(top+9,Math.min(bottom-9,py+(event.side==="buy"?-17:17)));
      const color=absorption?"#8ee7ed":"#ffda8d";
      ctx.strokeStyle=color;ctx.lineWidth=1;
      ctx.beginPath();ctx.moveTo(at.x,py);ctx.lineTo(x,cy);ctx.stroke();
      ctx.beginPath();ctx.arc(x,cy,8,0,Math.PI*2);
      ctx.fillStyle="#172438";ctx.fill();ctx.stroke();
      ctx.fillStyle=color;ctx.fillText(absorption?"A":"E",x,cy+.5);
      hits.push({x,y:cy,event});
    }
    ctx.restore();
    return hits;
  };

  function rememberFootprintMarkers(state,frame,start,sample,signal){
    if(!state)return;
    state.patternMarkers??=new Map();
    if(!state.patternMarkers.has(frame))state.patternMarkers.set(frame,new Map());
    const slots=state.patternMarkers.get(frame);
    const previous=slots.get(start)||[];
    const marks=signal?patternTypes.flatMap(type=>signal[type].map(event=>{
      const match=previous.find(mark=>mark.type===type&&mark.side===event.side&&mark.price===event.price);
      return {...event,type,time:match?.time??sample.lastTime,frame};
    })):[];
    if(marks.length)slots.set(start,marks);
    else slots.delete(start);
    if(slots.size>120)slots.delete(slots.keys().next().value);
  }

  function renderFootprintPatterns(root,signal){
    if(!signal){
      put(root,"p","Awaiting enough trades to assess absorption or exhaustion.");
      return;
    }
    if(!patternTypes.some(type=>signal[type].length)){
      put(root,"p","No clear absorption or exhaustion.");
      return;
    }
    for(const type of patternTypes){
      for(const event of signal[type]){
        const line=put(root,"p","");
        const label=put(line,"strong","Possible "+type);
        label.dataset.pattern=type;
        line.append(" · "+event.text+".");
      }
    }
  }

  function readFootprint(state,symbol,now){
    const frame=boardFrames.find(item=>item[0]===orderFrame.value);
    const start=boardStart(frame[0],frame[1],now);
    const window=state?.windows.get(frame[0]);
    const sample=window?.start===start?window.sample:null;
    const signal=sample?footprintPatterns(sample,priceSteps[symbol]*frame[2]):null;
    rememberFootprintMarkers(state,frame[0],start,sample,signal);
    return {frame,start,sample,signal};
  }

  function renderFlowNarrative(symbol,now,big,footprint){
    const recent=[...big.fills].sort((a,b)=>b.time-a.time).slice(0,2);
    const lastFill=recent[0];
    setNarrative(tradeBrief,lastFill?(lastFill.buy?"Buy ":"Sell ")+decimal.format(lastFill.size)+" ct":"Large trades");
    const trades=recent.map(fill=>(fill.buy?"Buy":"Sell")+" · "+decimal.format(fill.size)+
      (fill.size===1?" contract":" contracts")+" @ "+narrativePrice.format(fill.price)+" · "+clock(fill.time));
    setNarrative(chartTradeNarrative,trades.join("  |  ")||
      (big.waiting?"Sampling live executions…":"No large executions in the captured sample."));
    const frame=footprint.frame[0];
    const patterns=window.miscMonkFootprintMarkers(symbol)
      .filter(event=>event.time>=now-30*minute)
      .sort((a,b)=>b.time-a.time);
    const latest=patternTypes.map(type=>patterns.find(event=>event.type===type)).filter(Boolean)
      .sort((a,b)=>b.time-a.time);
    const lastPattern=latest[0];
    setNarrative(patternBrief,lastPattern?"Possible "+lastPattern.type:"Footprint");
    const text=latest.map(event=>"Possible "+event.type+" of "+event.side+" aggression @ "+
      narrativePrice.format(event.price)+" · "+event.frame+" footprint · "+clock(event.time));
    setNarrative(chartPatternNarrative,text.join("  |  ")||(footprint.signal?
      "No clear absorption or exhaustion · "+frame:"Sampling the "+frame+" footprint…"));
  }

  function renderBoard(state,symbol,now,footprint,big){
    const root=byId("footprint-board"), patterns=byId("footprint-pattern-details");
    const candle=boardFrames.find(frame=>frame[0]===chartFrame.value);
    const {frame,start,sample,signal}=footprint;
    const supported=symbols.includes(symbol);
    if(supported)refreshComparison(symbol,candle,now);
    const intraday=candle[1]>0&&candle[1]<day;
    overlayTools.hidden=!supported;
    showVwap.disabled=!intraday;
    const overlay=supported&&!chartPanel.hidden&&(showNodes.checked||showVwap.checked&&intraday)?
      refreshOverlays(symbol,now,showVwap.checked&&intraday,showNodes.checked):null;
    const candleStart=boardStart(candle[0],candle[1],now);
    updateCountdown(candle,candleStart,now);
    const liveCandle=state?.windows?.get(candle[0]);
    const levels=auction?.symbol===symbol&&auction.cut*1000===Math.floor(now/3600000)*3600000?auction.levels:null;
    const key=[symbol,candle[0],frame[0],chartVersion,overlayVersion,overlay?.anchor,showVwap.checked,showNodes.checked,fitLevels.checked,showBubbles.checked,chart.clientWidth,chart.clientHeight,streamStart,start,
      showBubbles.checked?Math.floor(now/minute):0,state?.fillSequence,
      sample?.count,candleStart,liveCandle?.sample.count,...Object.keys(levelColors).map(name=>levels?.[name])].join("|");
    if(key===boardKey)return;
    boardKey=key;
    root.replaceChildren();
    patterns.replaceChildren();
    const status=byId("footprint-candle-status");
    if(!supported){
      drawCandles([],null,candle,[]);
      bubbleStatus.textContent="";
      status.textContent="Live comparison is unavailable for "+symbol+".";
      put(root,"p","Select a Delta instrument.");
      return;
    }
    const data=chartData?.key===symbol+":"+candle[0]?chartData:null;
    const rows=displayedCandles(data,liveCandle,candleStart);
    if(!showBubbles.checked)big=null;
    const displayed=overlay?{
      anchor:overlay.anchor,cut:overlay.cut,
      vwap:showVwap.checked&&intraday?overlay.vwap:null,
      nodes:showNodes.checked?overlay.nodes:null
    }:null;
    drawCandles(rows,levels,candle,big?.fills||[],displayed,data?.error);
    if(supported){
      const levelPrice=symbol==="SOLUSD"?decimal:overlayPrice;
      const vwap=displayed?.vwap?.points.get(displayed.cut), parts=[];
      if(showVwap.checked)parts.push(!intraday?"VWAP is shown on intraday frames.":Number.isFinite(vwap)?
        "VWAP "+levelPrice.format(vwap)+" · 5:30 a.m. IST reset · through "+clock(displayed.cut)+(overlay.vwapError?" (refresh incomplete)":""):
        overlay?.vwapError?"VWAP unavailable: session candles incomplete.":"Loading session VWAP…");
      if(showNodes.checked)parts.push(displayed?.nodes?
        "Estimated "+utcDate(displayed.anchor-day)+" UTC nodes (1m candles): "+(displayed.nodes.length?
        displayed.nodes.map(n=>n.kind+" "+levelPrice.format(n.price)).join(" · "):"no distinct nodes"):
        overlay?.nodesError?"Prior-day LVN / HVN unavailable: candles incomplete.":"Loading prior-day LVN / HVN…");
      overlayNote.textContent=parts.join(" | ");
    }
    bubbleStatus.textContent=!big?"":big.waiting?"Large-trade overlay is sampling live executions.":
      bubbleHits.length+" large executions shown · Green buy · Red sell · Size by contracts. Top 5% of up to 1,024 captured trades in the last hour.";
    const flow=boardFlow(sample);
    boardCard(root,frame,start,sample,flow,symbol,signal,levels);
    renderFootprintPatterns(patterns,signal);
  }

  function put(parent,tag,value){
    const node=document.createElement(tag);
    node.textContent=value;
    parent.append(node);
    return node;
  }
  let formingMinuteKey="";
  function publishFormingMinute(state,symbol,now){
    const live=state?.windows.get("1m");
    const start=Math.floor(now/minute)*minute;
    const sample=live?.start===start?live.sample:null;
    const key=[symbol,start,sample?.low,sample?.high].join("|");
    if(key===formingMinuteKey)return;
    formingMinuteKey=key;
    document.dispatchEvent(new CustomEvent("miscmonk:forming-minute",{detail:sample?{symbol,start,low:sample.low,high:sample.high}:null}));
  }

  function render(now=Date.now()){
    const symbol=asset.value;
    updateAnalysis(now);
    const chartVisible=!chartTabPanel.hidden||!heatmapTabPanel.hidden;
    const boardVisible=!chartTabPanel.hidden||(!panel.hidden&&!overview.hidden);
    if(chartVisible)updateChartLevels(symbol,now);
    if((!chartVisible&&!boardVisible)||!symbols.includes(symbol))return;
    const state=states.get(symbol);
    const footprint=readFootprint(state,symbol,now);
    const big=largeTrades(state?.tradeTape,now);
    if(chartVisible)renderFlowNarrative(symbol,now,big,footprint);
    if(!boardVisible)return;
    publishFormingMinute(state,symbol,now);
    renderBoard(state,symbol,now,footprint,big);
    const supported=symbols.includes(symbol);
    const status=!supported?"Delta feed unavailable for "+symbol:subscribed?"Delta trade stream connected":
      socket?"Connecting to Delta trades…":"Delta trade stream reconnecting…";
    if(details.textContent!==status)details.textContent=status;
    details.dataset.state=supported&&subscribed?"live":"waiting";
    if(byId("footprint-detail-ladder").hidden)return;
    const cut=Math.floor(now/halfHour)*halfHour;
    const live=state?.windows.get("30m");
    const sample=live?.start===cut?live.sample:null;
    const cvd=state&&now>=firstBar?state.cvd:null;
    const label=!supported?"Live footprint is available for XAUTUSD.P, BTCUSD.P, ETHUSD.P, and SOLUSD.P.":
      !subscribed?"Waiting for the Delta trade stream.":
      clock(cut)+"–"+clock(cut+halfHour)+" · Forming · "+
        (streamStart>cut?"Partial capture since "+clock(streamStart):"Captured from open");
    if(coverage.textContent!==label)coverage.textContent=label;
    totals.replaceChildren();
    body.replaceChildren();
    const ladderRead=byId("footprint-ladder-narrative");
    ladderRead.replaceChildren();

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
      let maxPrint=0, peak, strongestBuy, strongestSell;
      for(const row of rows){
        maxPrint=Math.max(maxPrint,row.bid,row.ask);
        if(!peak||row.bid+row.ask>peak.bid+peak.ask)peak=row;
        const net=row.ask-row.bid;
        if(net>(strongestBuy?strongestBuy.ask-strongestBuy.bid:0))strongestBuy=row;
        if(net<(strongestSell?strongestSell.ask-strongestSell.bid:0))strongestSell=row;
      }
      describeFlow(ladderRead,sample,boardFlow(sample),peak,0);
      const pockets=[
        strongestBuy&&"Largest positive delta "+signed(strongestBuy.ask-strongestBuy.bid)+" at "+decimal.format(strongestBuy.price),
        strongestSell&&"Largest negative delta "+signed(strongestSell.ask-strongestSell.bid)+" at "+decimal.format(strongestSell.price)
      ].filter(Boolean);
      if(pockets.length)put(ladderRead,"p",pockets.join(" · ")+".");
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
        if(row===peak){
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
      put(ladderRead,"p",supported?"Waiting for trades in the current 30m window.":"The live ladder requires a Delta instrument.");
      const empty=put(put(body,"tr",""),"td",sample?"No fills captured in this window.":"No price levels available for this view yet.");
      empty.className="footprint-empty";
      empty.colSpan=4;
    }
    if(cvd!==null)metric("Capture CVD since "+clock(firstBar),signed(cvd),tone(cvd));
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
    refreshPrices();
    render();
  }
  const tabObserver=new MutationObserver(activate);
  for(const tabPanel of [overview,chartTabPanel,heatmapTabPanel])tabObserver.observe(tabPanel,{attributeFilter:["hidden"]});
  asset.addEventListener("change",()=>{
    auction=null;
    prices=null;
    pricesRetry=0;
    pricesRequest?.abort();
    pricesRequest=null;
    refreshPrices();
    render();
  });
  document.addEventListener("miscmonk:auction",event=>{
    auction=event.detail;
    render();
  });
  for(const control of [chartFrame,orderFrame,fitLevels,showBubbles])control.addEventListener("change",()=>render());
  chart.addEventListener("pointermove",event=>{
    const rect=chart.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
    const marker=candlePatternHits.find(point=>Math.hypot(x-point.x,y-point.y)<=9);
    if(marker){
      const {event}=marker;
      chart.title=event.frame+" footprint · Possible "+event.type+" · "+clock(event.time)+" · "+event.text;
      return;
    }
    const hit=bubbleHits.findLast(point=>Math.hypot(x-point.x,y-point.y)<=point.radius);
    chart.title=hit?(hit.fill.buy?"Buyer":"Seller")+"-initiated · "+decimal.format(hit.fill.size)+
      " contracts at "+decimal.format(hit.fill.price)+" · "+clock(hit.fill.time):"";
  });
  chart.addEventListener("pointerleave",()=>{chart.title="";});
  new ResizeObserver(()=>{if(chart.clientWidth&&lastPlot)drawCandles(...lastPlot);}).observe(chart);
  window.addEventListener("resize",()=>{boardKey="";render();});
  window.addEventListener("pagehide",()=>{
    chartRequest?.controller.abort();
    chartRequest=null;
    chartRetry=0;
    running=false;
    clearTimeout(retry);
    clearInterval(ticker);
    clearInterval(heartbeat);
    const connection=socket;
    socket=null;
    connection?.close();
    pricesRequest?.abort();
    pricesRequest=null;
    invalidate();
  });
  window.addEventListener("pageshow",activate);
  activate();
})();
