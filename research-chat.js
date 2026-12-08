(()=>{
  "use strict";
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  function windowGroups(trace,scope){
    const sessions=trace.split("|");
    if(scope!=="all")return sessions[Number(scope)].split(".");
    return sessions.flatMap((part,i)=>part.split(".").slice(i?1:0));
  }
  function analyze(bands,lookback,scope,path){
    const stages=Array(path.length).fill(0),followers=new Map();
    let eligible=0;
    for(const band of bands.slice(0,lookback+1)){
      for(const [trace,days] of band){
        eligible+=days;
        if(!path.length)continue;
        const groups=windowGroups(trace,scope);
        let step=0;
        for(let i=0;i<groups.length;i++){
          if(!groups[i].includes(path[step]))continue;
          stages[step]+=days;
          step++;
          if(step===path.length){
            const later=new Set(groups.slice(i+1).join(""));
            for(const key of later)followers.set(key,(followers.get(key)||0)+days);
            break;
          }
        }
      }
    }
    return {eligible,stages,followers};
  }

  window.miscMonkSequences=Object.freeze({alphabet,analyze});

  const form=document.getElementById("research-chat-form");
  const input=document.getElementById("research-chat-question");
  const messages=document.getElementById("research-chat-log");
  const assetPicker=document.getElementById("asset");
  const sessionPicker=document.getElementById("manual-session");
  const historyPicker=document.getElementById("manual-history");
  const assetLabels={XAUTUSD:"XAUTUSD.P",BTCUSD:"BTCUSD.P",ETHUSD:"ETHUSD.P",SOLUSD:"SOLUSD.P"};
  const symbols={
    xautusd:"XAUTUSD",xauusdt:"XAUTUSD",btc:"BTCUSD",btcusd:"BTCUSD",
    eth:"ETHUSD",ethusd:"ETHUSD",sol:"SOLUSD",solusd:"SOLUSD",mgc:"MGC",mnq:"MNQ"
  };
  const scopeLabels={all:"All sessions (UTC day)",0:"Asia",1:"London",2:"New York"};
  const assetPattern=/\b(xautusd|xauusdt|btcusd|ethusd|solusd|btc|eth|sol|mgc|mnq)(?:\.p)?\b/g;
  const sessionPattern=/\b(all sessions|asia(?:n)?|london|new york|ny)\b/g;
  const periodPattern=/\b(?:last\s+|past\s+|over\s+)?(\d+)\s*(?:days?\b|d\b)/g;
  const help="Ask how often events occurred in order, or what tended to happen after a sequence. Try “Opened inside value, broke VAH, then touched PDH in London over 55 days.”";

  const targetHorizons=[
    {id:0,label:"Next hour",pattern:/\b(?:next (?:1\s*h(?:our)?|hour|60\s*(?:min(?:ute)?s?))|(?:within|in) (?:an hour|1\s*h(?:our)?|60\s*(?:min(?:ute)?s?)))\b/i},
    {id:1,label:"By UTC day close",pattern:/\b(?:by (?:the )?(?:end of (?:the )?day|utc day close|day close)|(?:by|before) midnight utc|by (?:the )?day(?:'s)? end|by end of today)\b/i}
  ];
  let pendingTarget=null;
  let pendingEvent=null;
  let targetArchive;

  function horizonFor(text){
    return targetHorizons.find(item=>item.pattern.test(text));
  }

  function getTargetRequest(question){
    const lower=question.toLowerCase().replace(/(?<=\d),(?=\d{3}(?:[.,\s?!]|$))/g,"");
    const m=lower.match(/\b(?:reach(?:es|ed|ing)?|hit(?:s|ting)?|touch(?:es|ed|ing)?|get (?:up |down )?to|trade (?:up |down )?to|make it to)\s+(?:the (?:price|level)(?: of)?\s+)?(?:usd\s*|\$\s*)?(\d+(?:\.\d+)?)(?=\s|[.?,!;]|$)/);
    if(!m)return null;
    const assets=[...new Set([...lower.matchAll(assetPattern)].map(match=>symbols[match[1]]))];
    const periods=[...new Set([...lower.matchAll(periodPattern)].map(match=>Number(match[1])))];
    const target=Number(m[1]);
    if(!Number.isFinite(target)||target<=0)return {error:"Enter a positive target price."};
    if(assets.length>1||periods.length>1)return {error:"Use one asset and one historical lookback per price target."};
    if(/\b(?:how often did|how many times did|historically(?:,)? did|how often has)\b/.test(lower)){
      return {error:"Do you mean the odds of reaching "+target+" from the current price? Ask “What are the chances price reaches "+target+"?” to run that study."};
    }
    const asset=assets[0]||assetPicker.value;
    if(!Object.hasOwn(assetLabels,asset))return {error:"Price-target estimates are available for the four Delta assets."};
    const days=periods[0]||Number(historyPicker.value);
    if(!window.miscMonkDailyResearch?.index?.windows.includes(days))return {error:"Choose a supported historical lookback: 5, 11, 22, 55, 100, or 200 days."};
    const horizon=horizonFor(lower);
    if(/\b(?:london|asia|new york|frankfurt|after|before)\b/.test(horizon?lower.replace(horizon.pattern," "):lower)){
      return {error:"This price-target study starts from the current price. Choose the next hour or the UTC day close as the horizon."};
    }
    return {asset,days,target,horizon};
  }

  function targetQuestion(request){
    return {
      title:"What time horizon should I use for "+assetLabels[request.asset]+" at "+formatPrice(request.target)+"?",
      body:"Choose a horizon for an estimate from the latest completed 1-minute close. UTC day close is 5:30 a.m. IST.",
      choices:targetHorizons.map(option=>option.label)
    };
  }

  function formatPrice(price){
    return new Intl.NumberFormat("en-US",{maximumFractionDigits:8}).format(price);
  }

  async function getTargetArchive(){
    if(!targetArchive){
      const url=window.miscMonkDailyResearch?.priceTargetDataUrl;
      if(!url)throw Error("The price-target research file is unavailable.");
      targetArchive=fetch(url).then(res=>new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json())
        .catch(error=>{targetArchive=null;throw error;});
    }
    return targetArchive;
  }

  async function currentReference(symbol){
    const end=Math.floor(Date.now()/60000)*60;
    const url=new URL("https://api.india.delta.exchange/v2/history/candles");
    url.search=new URLSearchParams({resolution:"1m",symbol,start:end-360,end});
    const response=await fetch(url,{signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error("Delta candle feed unavailable");
    const data=await response.json();
    if(!data.success||!Array.isArray(data.result))throw Error("Delta candle response unavailable");
    const rows=data.result.filter(row=>Number.isFinite(Number(row.time))&&Number(row.time)+60<=end
      &&Number(row.time)+60>=end-180&&Number(row.close)>0&&Number.isFinite(Number(row.close)));
    const latest=rows.sort((a,b)=>Number(b.time)-Number(a.time))[0];
    if(!latest)throw Error("No recent completed candle");
    return {price:Number(latest.close),time:new Date((Number(latest.time)+60)*1000)};
  }

  async function targetAnswer({asset,days,target,horizon}){
    try{
      const [archive,reference]=await Promise.all([getTargetArchive(),currentReference(asset)]);
      const hour=reference.time.getUTCHours();
      const timestamp=reference.time.toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"});
      const body=assetLabels[asset]+" · Reference "+formatPrice(reference.price)+" at "+timestamp+" IST · "+days+"D · Through "+archive.end+" UTC";
      if(target===reference.price)return {title:"The latest completed candle closed at "+formatPrice(target)+".",body};
      const direction=target>reference.price?0:1;
      const basisPoints=Math.ceil(Math.abs(target/reference.price-1)*10000-1e-9);
      const samples=archive.symbols[asset][hour].slice(0,archive.windows.indexOf(days)+1)
        .flatMap(bucket=>bucket[horizon.id][direction]);
      const hits=samples.filter(value=>value>=basisPoints).length;
      return {
        title:"Historical estimate to reach "+formatPrice(target)+" · "+ratio(hits,samples.length),
        body,
        rows:[[horizon.label,(basisPoints/100).toFixed(2)+"% "+(direction?"below":"above")+" the reference, rounded up to 0.01%"]],
        note:(samples.length<20?"Small sample. ":"")+"Estimates use the same UTC hour in historical sessions. Next-hour estimates use 60-minute moves from historical hour starts. The estimate is based on price distance and time of day."
      };
    }catch{
      return {title:"I couldn’t calculate the price-target estimate.",body:"The calculation needs a recent completed Delta minute candle and the published price-target archive."};
    }
  }

  function eventLabel(fragment, events){
    const words=fragment.replace(/\b(?:the|price|it|market|was|an?)\b/g," ").replace(/\s+/g," ").trim();
    const exact=events.find(label=>label.toLowerCase()===words);
    if(exact)return exact;

    let m=words.match(/^open(?:ed|s|ing)? (?:at |within |in )?(above|below|inside|value boundary)(?: value(?: area)?)?$/);
    if(m)return "Opened "+(m[1]==="value boundary"?"at a value boundary":m[1]+" value");
    m=words.match(/^(?:1\s*h|hourly) clos(?:e|ed|es|ing) (above|below|inside) (value(?: area)?|pdh|pdl)$/);
    if(m)return "1H close "+m[1]+" "+(m[2].startsWith("value")?"value":m[2].toUpperCase());
    if(/^(?:1\s*h|hourly) clos(?:e|ed|es|ing) at value boundary$/.test(words))return "1H close at a value boundary";
    m=words.match(/^(?:1\s*h|hourly) (?:reclaim(?:ed|s)?|return(?:ed|s)?) (?:back )?inside(?: value)? from (above|below)(?: value)?$/);
    if(m)return "1H return inside from "+m[1]+" value";
    m=words.match(/^(?:touch(?:ed|es|ing)?|hit|reached|reach(?:es|ing)?) (pdh|pdl|vah|val|poc)$/)
      ||words.match(/^(pdh|pdl|vah|val|poc) (?:touch(?:ed|es)?|hit|reached)$/);
    if(m)return m[1].toUpperCase()+" touched";
    m=words.match(/^(?:(break(?:s|ing)?|broke|cross(?:ed|es|ing)?)\s+(above|below|upward|downward)?\s*(pdh|pdl|vah|val|poc)|(pdh|pdl|vah|val|poc) (?:break|broken|breach(?:ed)?))$/);
    if(m){
      const level=(m[3]||m[4]).toUpperCase();
      const direction=m[2]||({PDH:"above",VAH:"above",PDL:"below",VAL:"below"})[level];
      if(direction)return level+" crossed "+(["above","upward"].includes(direction)?"upward":"downward");
    }
    m=words.match(/^(?:made )?(?:new|fresh) (?:day )?(high|low)$/);
    return m?"Fresh day "+m[1]:null;
  }

  function context(question, index){
    const lower=question.toLowerCase().replace(/\bxau\s*\/\s*usdt?\b/g,"xautusd");
    const assets=[...new Set([...lower.matchAll(assetPattern)].map(m=>symbols[m[1]]))];
    const periods=[...new Set([...lower.matchAll(periodPattern)].map(m=>Number(m[1])))];
    const scopes=[...new Set([...lower.matchAll(sessionPattern)].map(m=>m[1]==="all sessions"?"all":m[1].startsWith("asia")?"0":m[1]==="london"?"1":"2"))];
    const days=periods[0]||Number(historyPicker.value);
    if(assets.length>1||periods.length>1||scopes.length>1)return {error:"Use one asset, one lookback, and one session per question."};
    if(periods.some(n=>!index.windows.includes(n)))return {error:"Available lookbacks are "+index.windows.join(", ")+" days."};
    if(/\b(?:frankfurt|tokyo|overnight|today|yesterday|tomorrow|next session)\b/.test(lower)){
      return {error:"This chat uses completed historical days and supports All Sessions, Asia, London, or New York. Ask about one of those windows."};
    }
    const removeQualifier=(value,pattern,tail="")=>value.replace(
      new RegExp("(?:\\b(?:in|during|for|over|on|within|of)\\s+(?:the\\s+)?)?"+pattern.source+tail,"g")," ");
    const text=removeQualifier(removeQualifier(removeQualifier(lower,assetPattern),periodPattern),sessionPattern,"(?:\\s+session\\b)?")
      .replace(/\b(?:in|during|for|over|on|within)\s*(?=[,.;!?]|$)/g," ")
      .replace(/[!?؛;]+$/g,"").replace(/\s+/g," ").trim();
    return {text,asset:assets[0]||assetPicker.value,days,scope:scopes[0]||sessionPicker.value};
  }

  function ratio(hits,total){
    return total?(100*hits/total).toFixed(1)+"% ("+hits+"/"+total+")":"No eligible sample";
  }

  function answer(question){
    const index=window.miscMonkDailyResearch?.index;
    if(!index)return {title:"Historical data is unavailable.",body:"Reload the dashboard once the daily research file is available."};
    if(/^(?:help|what can you (?:do|answer)|(?:show |list )?(?:available |supported )?events)\s*[?!.]*$/i.test(question)){
      return {title:"Questions you can ask",body:help,rows:index.events.map(label=>[label])};
    }
    const query=context(question,index);
    if(query.error)return {title:query.error,body:help};
    const {text,asset,days,scope}=query;
    if(!index.symbols[asset]){
      return {title:"Sequence data is unavailable for "+asset+".",body:"MGC and MNQ have archived breakout statistics in Market Overview. For ordered events, ask about XAUTUSD.P, BTCUSD.P, ETHUSD.P, or SOLUSD.P."};
    }
    const metadata=assetLabels[asset]+" · "+scopeLabels[scope]+" · "+days+"D · Through "+index.end+" UTC";
    const bands=index.symbols[asset];
    const lookback=index.windows.indexOf(days);
    if(/^(?:show |what is |what's )?(?:data |historical |archive )?coverage\s*[.,]*$/.test(text)){
      const {eligible}=analyze(bands,lookback,scope,[]);
      return {title:eligible+" eligible days",body:metadata};
    }
    if(/\b(?:not|never|without|until|before|same minute|win rate|profit|stop loss|monte carlo|vs|versus|first|or)\b/.test(text)){
      return {title:"This question needs a different calculation.",body:"This chat measures ordered historical sequences and later events. It cannot infer races, exclusions, trade returns, or simultaneous events. "+help};
    }
    const later=/^(?:show|list|what)\s+(?:(?:tended to|usually|typically)\s+)?(?:happened|happens|followed|comes|events (?:followed|follow))\s+(?:next\s+)?(?:after\s+)?/.exec(text);
    const cleaned=(later ? text.slice(later[0].length) : text.replace(/^(?:how (?:often|many times)(?: did| does| has)?|what (?:percentage|percent|proportion) of (?:days|sessions)(?: did| had)?|(?:what(?: is|'s) (?:the )?)?(?:probability|chance|odds)(?: of| that)?|how likely(?: is it that)?|show(?: me)?|count)\s+/,""))
      .replace(/^(?:the )?(?:sequence |event )/,"").replace(/[.?,\s]+$/g,"");
    const ordered=cleaned.split(/\s+after\s+/);
    if(ordered.length>2)return {title:"Use “then” to order each step.",body:help};
    const normalized=ordered.length===2?ordered[1]+" then "+ordered[0]:cleaned;
    const fragments=normalized.split(/\s*(?:→|->|\s+-\s+|,\s*(?:then\b)?|\b(?:and then|followed by|then|and)\b)\s*/).filter(Boolean);
    if(!fragments.length||fragments.length>6)return {title:"Use one to six ordered events.",body:help};
    const labels=fragments.map(step=>eventLabel(step,index.events));
    const unknown=labels.findIndex(label=>!index.events.includes(label));
    if(unknown>=0){
      const step=fragments[unknown];
      const level=step.match(/\b(pdh|pdl|vah|val|poc)\b/i)?.[1].toUpperCase();
      if(level){
        const options=[level+" touched",level+" crossed upward",level+" crossed downward"];
        pendingEvent={step,fragments,index:unknown,asset,days,scope,later:Boolean(later),options};
        return {title:"What should “"+step+"” mean in this sequence?",body:"Choose a historical event for that step.",choices:options};
      }
      return {title:"Which event did you mean by “"+step+"”?",
        body:"Tell me whether price opened in a zone, touched a level, crossed it, or closed above or below it. If you mean a numerical price target, include the level you want to test.",
        choices:["Show available events"]};
    }
    const path=labels.map(label=>alphabet[index.events.indexOf(label)]);
    const stats=analyze(bands,lookback,scope,path);
    const matches=stats.stages.at(-1);
    const rows=labels.map((label,i)=>[
      label, i?ratio(stats.stages[i],stats.stages[i-1]):ratio(stats.stages[i],stats.eligible)
    ]);
    const followers=[...stats.followers].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,4)
      .map(([key,count])=>[index.events[alphabet.indexOf(key)],ratio(count,matches)]);
    return {
      title:later?"Later events after "+matches+" matched days":"Full sequence matched "+ratio(matches,stats.eligible),
      body:metadata,rows,followers,
      note:(matches>0&&matches<20?"Small matched sample. ":"")+"Each day counts once. Steps are on separate candles. Step rates after the first use days that completed all earlier steps."
    };
  }

  function add(target,tag,value){
    const node=document.createElement(tag);
    node.textContent=value;
    target.append(node);
    return node;
  }
  function list(target, rows){
    const items=add(target,"ul","");
    for(const row of rows)add(items,"li",row.join(" · "));
  }
  async function submit(question){
    if(!question.trim())return;
    for(const oldChoice of messages.querySelectorAll(".chat-choices button:not(:disabled)"))oldChoice.disabled=true;
    add(messages,"div",question).className="chat-question";
    const reply=add(messages,"article","");
    reply.className="chat-answer";
    const text=question.trim();
    let result;
    const request=getTargetRequest(text);
    const prior=pendingEvent;
    const interpretations={up:prior?.options[1],upward:prior?.options[1],down:prior?.options[2],downward:prior?.options[2]};
    const selectedEvent=eventLabel(text.toLowerCase(),window.miscMonkDailyResearch?.index?.events||[]);
    const answerToEvent=prior?.options.find(choice=>choice===selectedEvent||choice===interpretations[text.toLowerCase()]);
    const horizon=horizonFor(text);
    if(request){
      pendingTarget=null;
      pendingEvent=null;
      if(request.error)result={title:request.error};
      else if(request.horizon)result=targetAnswer(request);
      else{
        pendingTarget=request;
        result=targetQuestion(request);
      }
    }else if(pendingTarget&&horizon){
      result=targetAnswer({...pendingTarget,horizon});
      pendingTarget=null;
    }else if(answerToEvent){
      pendingEvent=null;
      const scope=prior.scope==="all"?"All Sessions":scopeLabels[prior.scope];
      const sequence=prior.fragments.map((step,i)=>i===prior.index?answerToEvent:step).join(" then ");
      result=answer((prior.later?"What happened after ":"")+sequence+" for "+assetLabels[prior.asset]+" in "+scope+" over "+prior.days+" days");
    }else if(pendingTarget&&/\b(?:minutes?|hours?|session|today|tomorrow|by|fifteen|thirty|close)\b/i.test(text)){
      result=targetQuestion(pendingTarget);
    }else{
      pendingTarget=null;
      pendingEvent=null;
      result=answer(text);
    }
    if(result instanceof Promise){
      reply.textContent="Checking the latest price and historical sample…";
      result=await result;
      reply.textContent="";
    }
    add(reply,"h3",result.title);
    if(result.body)add(reply,"p",result.body);
    if(result.rows?.length)list(reply,result.rows);
    if(result.followers?.length){
      add(reply,"h4","Common later events");
      list(reply,result.followers);
    }else if(result.title.startsWith("Later events"))add(reply,"p","No later events were found in this sample.");
    if(result.note)add(reply,"small",result.note);
    if(result.choices?.length){
      const choices=add(reply,"div","");
      choices.className="seq-controls chat-choices";
      for(const choice of result.choices){
        const button=add(choices,"button",choice);
        button.type="button";
        button.addEventListener("click",()=>{
          submit(choice);
          input.focus();
        });
      }
    }
    messages.scrollTop=messages.scrollHeight;
  }
  form.addEventListener("submit",event=>{
    event.preventDefault();
    submit(input.value);
    input.value="";
    input.focus();
  });
  document.getElementById("research-chat-examples").addEventListener("click",event=>{
    const button=event.target.closest("button");
    if(!button)return;
    submit(button.textContent);
    input.focus();
  });
})();
