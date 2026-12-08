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
  const interval=120000;
  const timeFormat=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  const decimal=new Intl.NumberFormat("en-US",{maximumFractionDigits:8});
  const clock=time=>timeFormat.format(time)+" IST";
  const signed=value=>value>0?"+"+decimal.format(value):decimal.format(value);
  const floor=time=>Math.floor(time/interval)*interval;

  let socket, running=false, retry, heartbeat, ticker, lastMessage=0;
  let subscribed=false, firstBar=0, attempts=0;
  let states=new Map(), snapshot=null, snapshotRequest, snapshotNote="";
  let observedAsset="";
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
        firstBar=floor(Date.now())+interval;
        states=new Map(symbols.map(symbol=>[symbol,{bars:new Map(),cvd:0}]));
        return;
      }
      if(!subscribed||data.type!=="trades")return;
      const state=states.get(data.sy);
      const fill=trade(data.p,data.s,{m:"maker",t:"taker"}[data.r],data.t);
      if(!state||!fill||fill.time<firstBar||fill.time>Date.now()+2000)return;
      const start=floor(fill.time);
      if(start<floor(Date.now())-interval*8)return;
      if(!state.bars.has(start))state.bars.set(start,bar());
      addFill(state.bars.get(start),fill);
      state.cvd+=fill.buy?fill.size:-fill.size;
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

  function put(parent,tag,value){
    const node=document.createElement(tag);
    node.textContent=value;
    parent.append(node);
    return node;
  }
  function render(now=Date.now()){
    if(panel.hidden)return;
    const symbol=asset.value;
    const state=states.get(symbol);
    refresh.disabled=mode.value!=="recent"||!symbols.includes(symbol);
    let sample=null, label="", cvd=null;
    if(!symbols.includes(symbol)){
      label="Live footprint data is available for XAUTUSD.P, BTCUSD.P, ETHUSD.P, and SOLUSD.P.";
    }else if(mode.value==="recent"){
      sample=snapshot;
      label=sample?"Latest "+sample.count+" returned fills · "+clock(sample.from)+"–"+clock(sample.to)+" · sample only":snapshotNote;
    }else if(subscribed&&state&&now>=firstBar){
      const cutoff=mode.value==="closed"?floor(now-3000)-interval:floor(now);
      if(cutoff>=firstBar){
        sample=state.bars.get(cutoff)||bar();
        label=clock(cutoff)+"–"+clock(cutoff+interval)+" · "+(mode.value==="closed"?"closed 2m bar":"forming 2m bar");
      }else label="First fully captured 2m bar closes at "+clock(firstBar+interval)+".";
      cvd=state.cvd;
    }else if(subscribed){
      label="Clean 2m capture starts at "+clock(firstBar)+". Recent fills are available now.";
    }else{
      label="Waiting for the live trades connection. Recent fills are available as a separate snapshot.";
    }
    const status=subscribed?"Delta trade stream connected":socket?"Connecting to Delta trades…":"Delta trade stream reconnecting…";
    if(details.textContent!==status)details.textContent=status;
    if(coverage.textContent!==label)coverage.textContent=label;
    totals.replaceChildren();
    body.replaceChildren();
    if(sample){
      for(const [name,value] of [["Bid volume",decimal.format(sample.sells)],["Ask volume",decimal.format(sample.buys)],["Delta",signed(sample.buys-sample.sells)],["Fills",decimal.format(sample.count)]]){
        const metric=put(totals,"span","");
        put(metric,"small",name);
        put(metric,"strong",value);
      }
      for(const row of [...sample.levels.values()].sort((a,b)=>b.price-a.price)){
        const tr=put(body,"tr","");
        const price=put(tr,"th",decimal.format(row.price));price.scope="row";
        put(tr,"td",decimal.format(row.bid));
        put(tr,"td",decimal.format(row.ask));
        const delta=put(tr,"td",signed(row.ask-row.bid));
        if(row.ask!==row.bid)delta.dataset.direction=row.ask>row.bid?"buy":"sell";
      }
      if(!sample.count)put(put(body,"tr",""),"td","No fills captured in this bar.").colSpan=4;
    }
    if(cvd!==null){
      const metric=put(totals,"span","");
      put(metric,"small","Capture CVD since "+clock(firstBar));
      put(metric,"strong",signed(cvd));
    }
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
    if(panel.hidden)return;
    if(!running){
      running=true;
      connect();
      ticker=setInterval(()=>render(),1000);
      heartbeat=setInterval(()=>{
        const now=Date.now();
        if(socket&&now-lastMessage>30000)socket.close();
        for(const state of states.values()){
          for(const start of state.bars.keys())if(start<floor(now)-interval*8)state.bars.delete(start);
        }
      },5000);
    }
    select();
  }
  new MutationObserver(activate).observe(panel,{attributes:true,attributeFilter:["hidden"]});
  asset.addEventListener("change",select);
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
    invalidate();
  });
  window.addEventListener("pageshow",activate);
  activate();
})();
