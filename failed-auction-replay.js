(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const panel = byId("panel-performance");
  const asset = byId("asset");
  const playbook = byId("performance-playbook");
  const eventSelect = byId("performance-event");
  const chartButton = byId("performance-chart-toggle");
  const chartPanel = byId("performance-chart");
  const canvas = byId("performance-chart-canvas");
  const stages = byId("performance-chart-stages");
  const cards = byId("performance-cards");
  const scope = byId("performance-scope");
  const gold = "XAUTUSD";
  const archive = window.miscMonkDailyResearch?.index;
  const dateFormat = new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  const dateLabel = date => date ? dateFormat.format(new Date(date)) + " UTC" : "archive cutoff unavailable";
  const fixed = (n, places=2) => Number.isFinite(n) ? n.toFixed(places) : "—";
  const rLabel = n => Number.isFinite(n) ? fixed(n) + "R" : "—";
  const percent = n => Number.isFinite(n) ? (100*n).toFixed(1) + "%" : "—";
  let replay, loading, events = [], generation = 0;

  function add(parent, tag, text, cssClass) {
    const child = document.createElement(tag);
    child.textContent = text;
    if (cssClass) child.className = cssClass;
    parent.append(child);
    return child;
  }

  function historicalEvents(book, symbol) {
    if (!archive?.symbols?.[symbol]) return [];
    const pairs = book === "Failed Auction" ? [[1,"VAL"],[-1,"VAH"]]
      : book === "Trend Continuation" ? [[1,"VAH"],[-1,"VAL"],[1,"PDH"],[-1,"PDL"]]
      : [[1,"PDL"],[-1,"PDH"],[1,"VAL"],[-1,"VAH"]];
    return pairs.flatMap(([direction,level]) => {
      const result = window.miscMonkPerformanceStudy({name:book,symbol,direction,level});
      const cohort = result?.cohort;
      if (!cohort?.total) return [];
      const side = direction === 1 ? "Long" : "Short";
      return result.scenarios.map(([label,i]) => ({
        label:side + " · " + level + " · " + label,
        side, level, hits:cohort.hits[i], eligible:cohort.eligible[i],
        description:result.details + " Through " + dateLabel(archive.end) + ".",
      }));
    });
  }

  function goldEvents() {
    const window = replay.windows[200];
    const market = window.events.map(([side,label,hits,eligible]) => ({
      label:side + " · " + label, side, hits, eligible,
      description:"200D historical event study through " + dateLabel(replay.through) + ".",
    }));
    const variants = window.sides.All.costs[replay.defaultCost].map(row => {
      const [frame,trigger] = row;
      return {label:frame + "m " + trigger + " · POC target", frame, trigger, row,
        description:"200D simulated trade replay through " + dateLabel(replay.through) +
          " · " + replay.defaultCost + " bps assumed round trip · R per trade."};
    });
    return [...market,...variants];
  }

  function metric(title,value,detail) {
    const card = add(cards,"div","","performance-metric");
    add(card,"dt",title);
    add(card,"dd",value);
    if (detail) add(card,"p",detail);
  }

  function gauge(title, hits, eligible, misses, flat, trade) {
    const card = add(cards,"div","","performance-metric performance-gauge-card");
    const rate = eligible ? hits/eligible : null;
    add(card,"dt",title);
    const value = add(card,"dd","","performance-gauge-value");
    const ring = add(value,"div","","performance-gauge");
    ring.style.setProperty("--covered",percent(rate ?? 0));
    ring.style.setProperty("--losing",percent(eligible ? (hits+misses)/eligible : 0));
    if (trade) ring.dataset.trade = "";
    add(value,"span",percent(rate));
    const counts = add(card,"p","","performance-counts");
    add(counts,"span",hits + (trade ? " wins" : " hits"),"performance-positive");
    if (trade) add(counts,"span",flat + " flat");
    add(counts,"span",misses + (trade ? " losses" : " misses"),trade ? "performance-negative" : "");
  }

  function currentStreak(values) {
    const sign = Math.sign(values.at(-1) ?? 0);
    if (!sign) return values.length?"Flat":"—";
    let count = 0;
    for (let i=values.length-1;i>=0&&Math.sign(values[i])===sign;i--) count++;
    const unit=sign>0?(count===1?"win":"wins"):(count===1?"loss":"losses");
    return count+" "+unit;
  }

  function showTrade(event) {
    const [, ,trades, ,pf,expectancy,sharpe,drawdown,net] = event.row;
    const date = replay.windows[200].start;
    const fills = replay.records.filter(([day,,frame,trigger,,,,disposition]) =>
      day>=date && frame===event.frame && trigger===event.trigger && disposition==="Traded")
      .sort((a,b)=>a[0].localeCompare(b[0]) || a[6]-b[6]);
    const outcomes = fills.map(row=>row[13]-row[14]*replay.defaultCost);
    const wins = outcomes.filter(r=>r>0), losses = outcomes.filter(r=>r<0);
    const average = values=>values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
    const avgWin = average(wins),avgLoss = average(losses);
    const days = new Map();
    fills.forEach((row,i)=>days.set(row[0],(days.get(row[0])??0)+outcomes[i]));
    const dayStreak = currentStreak([...days.values()]);
    const tradeStreak = currentStreak(outcomes);
    gauge("Trade win rate",wins.length,trades,losses.length,trades-wins.length-losses.length,true);
    metric("Profit factor",fixed(pf),pf==null&&wins.length?"No losing trades":"Positive R ÷ absolute negative R");
    metric("Trade expectancy",rLabel(expectancy),"Per trade · Sharpe "+fixed(sharpe));
    metric("Average win / loss",avgWin!=null&&avgLoss!=null?fixed(avgWin/Math.abs(avgLoss))+"×":"—",
           rLabel(avgWin)+" average win · "+rLabel(avgLoss)+" average loss");
    metric("Net result",rLabel(net),trades+" simulated trades · Max drawdown "+rLabel(drawdown));
    metric("Day streak",dayStreak,"Latest run of simulated trading days");
    metric("Trade streak",tradeStreak,"Latest run of simulated trades");
  }

  function showStats() {
    cards.replaceChildren();
    const event = events[eventSelect.value];
    if (!event) return;
    scope.textContent = event.description;
    if (event.row) showTrade(event);
    else {
      const missed = event.eligible-event.hits;
      gauge("Event hit rate",event.hits,event.eligible,missed,0,false);
      metric("Eligible cases",event.eligible);
      metric("Event occurred",event.hits);
      metric("Event did not occur",missed);
    }
    updateChart();
  }

  function chartModel() {
    const event = events[eventSelect.value];
    const down = event?.side === "Short";
    const inside = down ? "below" : "above";
    const outside = down ? "above" : "below";
    const near = down ? "VAH" : "VAL";
    const far = down ? "VAL" : "VAH";
    if (playbook.value === "Trend Continuation") {
      const level = event?.level || (down ? "VAL" : "VAH");
      return {down, levels:[[.61,level]],points:[2,4,6],
        path:[.79,.71,.50,.41,.61,.43,.30],
        rules:["A completed 1H candle closes "+inside+" "+level+".",
          "Watch for a held retest or a break of the 2m micro-range.",
          "Require a closed 2m break with supportive footprint and delta."]};
    }
    if (playbook.value === "Order Flow Reversal") {
      const level = event?.level || (down ? "PDH" : "PDL");
      return {down,levels:[[.67,level]],points:[2,4,6],path:[.43,.59,.71,.62,.49,.57,.36],
        rules:["Price tests "+level+" and shows absorption or exhaustion.",
          "Look for opposing initiative, then a 2m CHoCH and pullback.",
          "Confirm BOS with supportive footprint and delta."]};
    }
    return {down,levels:[[.62,near],[.32,"POC"],[.14,far]],points:[1,3,5,7],path:[.72,.78,.69,.51,.59,.45,.32,.14],
      rules:["A prior 1H candle closes "+outside+" "+near+".",
        "A completed 1H candle closes back inside value.",
        "For live entry, look for confirmed 2m structure with supportive footprint and delta.",
        "POC is the first rotation target. "+far+" is the opposite value edge."]};
  }

  function drawChart() {
    if (chartPanel.hidden || panel.hidden || !canvas.clientWidth) return;
    const model = chartModel();
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio||1,2);
    canvas.width = Math.round(width*ratio);
    canvas.height = Math.round(height*ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const left=52,right=width-22,top=14,bottom=height-14;
    const x=i=>left+(right-left)*i/(model.path.length-1);
    const y=v=>top+(bottom-top)*(model.down?1-v:v);
    ctx.font="11px system-ui";
    ctx.textBaseline="middle";
    for (const [position,label] of model.levels) {
      ctx.setLineDash([4,4]);
      ctx.strokeStyle="#66567e";
      ctx.beginPath();ctx.moveTo(left,y(position));ctx.lineTo(right,y(position));ctx.stroke();
      ctx.fillStyle="#d9caec";ctx.fillText(label,10,y(position));
    }
    ctx.setLineDash([]);
    ctx.strokeStyle="#8dddb9";ctx.lineWidth=2.5;ctx.lineJoin="round";
    ctx.beginPath();
    model.path.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));
    ctx.stroke();
    ctx.textAlign="center";
    model.points.forEach((point,i)=>{
      const left=x(point),top=y(model.path[point]);
      ctx.fillStyle="#c6aff6";ctx.beginPath();ctx.arc(left,top,9,0,2*Math.PI);ctx.fill();
      ctx.fillStyle="#151728";ctx.fillText(String(i+1),left,top);
    });
  }

  function updateChart() {
    if (chartPanel.hidden) return;
    const model = chartModel();
    stages.replaceChildren();
    for (const rule of model.rules) add(stages,"li",rule);
    drawChart();
  }

  function setEvents(next) {
    const prior = events[eventSelect.value]?.label;
    const same = next.findIndex(e=>e.label===prior);
    events = next;
    eventSelect.replaceChildren();
    eventSelect.disabled = !events.length;
    if (!events.length) {
      eventSelect.add(new Option("No events available",""));
      cards.replaceChildren();
      updateChart();
      return;
    }
    for (const [label,matched] of [["Market events",e=>!e.row],["Simulated trade events",e=>Boolean(e.row)]]) {
      const group = document.createElement("optgroup");
      group.label = label;
      events.forEach((event,i)=>{if(matched(event))group.append(new Option(event.label,String(i)));});
      if (group.children.length) eventSelect.append(group);
    }
    eventSelect.value = String(Math.max(same,0));
    showStats();
  }

  async function loadGoldReplay() {
    if (replay) return replay;
    if (!loading) {
      loading = fetch("failed-auction-replay.json",{cache:"no-cache"}).then(response=>{
        if (!response.ok) throw Error("Replay unavailable");
        return response.json();
      }).then(data=>{
        if (data.symbol!==gold||!data.windows?.[200]) throw Error("Invalid replay");
        replay=data;
        return data;
      }).finally(()=>{loading=null;});
    }
    return loading;
  }

  async function refresh() {
    if (panel.hidden) return;
    const version = ++generation;
    const book=playbook.value,symbol=asset.value;
    if (book==="Failed Auction" && symbol===gold) {
      if (!replay) {
        setEvents([]);
        scope.textContent="Loading replay events…";
      }
      try {
        await loadGoldReplay();
        if (version===generation) setEvents(goldEvents());
      } catch {
        if (version===generation) scope.textContent="The Failed Auction replay could not be loaded.";
      }
      return;
    }
    const result=historicalEvents(book,symbol);
    setEvents(result);
    if(!result.length) scope.textContent="No historical event study is available for this playbook and asset.";
  }

  function showChart(open) {
    chartPanel.hidden=!open;
    chartButton.setAttribute("aria-expanded",String(open));
    chartButton.textContent=open?"Hide event chart":"Show event chart";
    updateChart();
  }
  chartButton.addEventListener("click",()=>showChart(chartPanel.hidden));
  eventSelect.addEventListener("change",showStats);
  playbook.addEventListener("change",()=>{
    showChart(true);
    refresh();
  });
  asset.addEventListener("change",refresh);
  new ResizeObserver(drawChart).observe(canvas);
  new MutationObserver(refresh).observe(panel,{attributes:true,attributeFilter:["hidden"]});
  refresh();
})();
