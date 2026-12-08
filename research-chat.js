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
    if(unknown>=0)return {title:"I couldn’t match this step: “"+fragments[unknown]+"”.",body:help};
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
  function submit(question){
    if(!question.trim())return;
    add(messages,"div",question).className="chat-question";
    const reply=add(messages,"article","");
    reply.className="chat-answer";
    const result=answer(question.trim());
    add(reply,"h3",result.title);
    if(result.body)add(reply,"p",result.body);
    if(result.rows?.length)list(reply,result.rows);
    if(result.followers?.length){
      add(reply,"h4","Common later events");
      list(reply,result.followers);
    }else if(result.title.startsWith("Later events"))add(reply,"p","No later events were found in this sample.");
    if(result.note)add(reply,"small",result.note);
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
