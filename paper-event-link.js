(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const asset = byId("asset");
  const note = byId("shared-paper-event-narrative");
  const coach = byId("live-paper-event-narrative");
  const stats = byId("shared-paper-event-stats");
  const outlook = byId("outlook-paper-events");
  const outlookStatus = byId("outlook-paper-event-status");
  const outlookRows = byId("outlook-paper-event-rows");
  const evidencePanel=byId("playbook-journal-evidence"), evidenceRows=byId("playbook-journal-evidence-rows");
  const windows=byId("overview-stats-lookback");
  let activePlaybook=null;
  const percent=(n,d)=>d?(100*n/d).toFixed(1)+"% ("+n+"/"+d+")":"—";
  const nameOf=e=>e.playbook??(e.family==="catalog"?MMCatalog.books[MMCatalog.specs[e.id].group].name:families[e.family]);
  const studyFrame=e=>e.family==="catalog"||e.family==="outlier"?(e.frame===60?"1H study":e.frame+"m study"):frameLabel(e.frame);
  if (!note || !coach || !stats || !outlook || !outlookStatus || !outlookRows) return;

  const DAY = 86400, ageLimit = 300, recent = 3600;
  const historical = new Map(), loading = new Map(), attempted = new Map();
  const statusLabels = {target: "target reached", stop: "stopped", "session cutoff": "closed at cutoff", open: "paper open"};
  const archives = {vwap: "vwap-archive.txt", reversal: "reversal-archive.txt", trend: "trend-archive.json", hourly: "hourly-close-archive.txt"};
  const families = {failed: "Failed Auction", vwap: "VWAP", reversal: "Order Flow Reversal", trend: "Trend Continuation"};
  const validFrames = [0, 1, 2, 3, 5, 15, 60];
  const displayTime = new Intl.DateTimeFormat("en-IN", {timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false});
  const time = t => displayTime.format(t * 1000) + " IST";
  const utcDay = t => new Date(t * 1000).toISOString().slice(0, 10);
  const frameLabel = f => f === 0 ? "original fill rule" : f === 60 ? "1H candle close" : f + "m BOS/CHoCH";
  function write(node, message) {
    if (node.textContent !== message) node.textContent = message;
  }
  async function loadArchive(key) {
    if (historical.has(key) || loading.has(key) || Date.now() - (attempted.get(key) ?? 0) < 15000) return;
    attempted.set(key, Date.now());
    const task = (async () => {
      const url = archives[key], response = await fetch(url);
      if (!response.ok) throw Error("Historical journal unavailable");
      if (url.endsWith(".json")) return response.json();
      const zipped = Uint8Array.from(atob((await response.text()).trim()), c => c.charCodeAt(0));
      return new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
    })();
    loading.set(key, task);
    try {
      const data = await task;
      if (data.version === 1 && Array.isArray(data.fields)) historical.set(key, data);
    } catch {
      // A later journal refresh retries after a transient network failure.
    } finally {
      loading.delete(key);
    }
    if (historical.has(key)) paint();
  }
  function archiveSummary(archive, fields, event, frame, days) {
    const track = archive?.tapes?.[event + ":" + frame];
    const end = archive?.end ?? ((archive?.usable?.at(-1) ?? NaN) + DAY);
    if (!track || !Array.isArray(fields) || !Number.isFinite(end)) return null;
    const signal = fields.indexOf("signal"), outcome = fields.indexOf("outcome"), net = fields.indexOf("netR");
    if (signal < 0 || outcome < 0 || net < 0) return null;
    const start = end - days * DAY;
    const matches = t => t >= start && t < end;
    const closed = track.rows.filter(r => matches(r[signal]) && Number.isFinite(r[net]) && r[outcome] !== "open");
    return {closed: closed.length, target: closed.filter(r => r[outcome] === "target").length,
      positive: closed.filter(r => r[net] > 0).length, usable: archive.usable?.filter(matches).length,
      through: utcDay(end - DAY)};
  }
  function evidence(event, days) {
    const {symbol, family, id, frame} = event;
    if(family==="outlier")return window.miscMonkOutlierJournal?.summary(symbol,id,frame,days)??null;
    if (family === "catalog") {
      const r=window.miscMonkCatalog?.summary(symbol,id,frame,days);
      return r?{...r,closed:r.n,usable:r.days,observation:MMCatalog.specs[id].kind==="observation"}:null;
    }
    if (symbol !== "XAUTUSD") {
      const history = window.miscMonkCryptoHistory;
      const archive = history?.read(symbol, family);
      if (!archive) history?.ensure(symbol, family);
      return archiveSummary(archive, archive?.fields, id, frame, days);
    }
    if (family === "failed") return window.miscMonkOriginalEventEvidence?.(id, frame, days) ?? null;
    const key = frame === 60 ? "hourly" : family;
    const archive = historical.get(key);
    if (!archive) loadArchive(key);
    return archiveSummary(key === "hourly" ? archive?.playbooks[family] : archive, archive?.fields, id, frame, days);
  }
  function evidenceText(e, days) {
    const s = evidence(e, days);
    if (!s) return "Matching backtest unavailable";
    if (s.unavailable)return s.unavailable;
    if (s.observation) {
      if (!s.usable)return "No eligible observation sessions";
      return s.hits+"/"+s.usable+" eligible UTC sessions ("+(100*s.hits/s.usable).toFixed(1)+"%) · "+s.observed+" occurrences through "+s.through+" UTC";
    }
    const period = days + "D backtest" + (s.through ? " through " + s.through + " UTC" : "");
    const coverage = s.usable == null ? "" : " · " + s.usable + "/" + days + " eligible sessions";
    if (!s.closed) return "No resolved trades in " + period + coverage;
    const targets = (100 * s.target / s.closed).toFixed(1) + "% target first (" + s.target + "/" + s.closed + ")";
    const positive = s.positive == null ? "" : " · " + s.positive + "/" + s.closed + " net-positive";
    return targets + positive + " · " + period + coverage;
  }
  function fresh(p, symbol, now) {
    return p?.symbol === symbol && Number.isFinite(p.verifiedThrough) &&
      p.verifiedThrough <= now && now - p.verifiedThrough <= ageLimit;
  }
  function snapshot(id, now) {
    const element = byId(id);
    if (!element || !["ready", "partial"].includes(element.dataset.status)) return null;
    try {
      const p = JSON.parse(element.textContent);
      return fresh(p, "XAUTUSD", now) ? p : null;
    } catch {
      return null;
    }
  }
  function specFor(family, id) {
    const collection = family === "vwap" && typeof MMVwap !== "undefined" ? MMVwap.specs :
      family === "reversal" ? window.miscMonkReversal?.specs : window.miscMonkTrend?.specs;
    return collection?.find(s => s.id === id)?.label;
  }
  function gateHistory(c){
    const {symbol,family,id,frame}=c;
    if(family==="catalog"){
      if(MMCatalog.specs[id]?.kind!=="trade")return null;
      const h=window.miscMonkCatalog?.history(symbol);
      if(!h){window.miscMonkCatalog?.ensure(symbol);return null;}
      return window.miscMonkCatalog.archive(symbol).read(id,frame,h.start,h.end)?.rows??null;
    }
    if(family==="failed"&&symbol==="XAUTUSD")return window.miscMonkOriginalGateHistory?.(id,frame)??null;
    let archive,fields;
    if(symbol!=="XAUTUSD"){
      const history=window.miscMonkCryptoHistory;
      archive=history?.read(symbol,family);
      if(!archive){history?.ensure(symbol,family);return null;}
      fields=archive.fields;
    }else{
      const key=frame===60?"hourly":family, data=historical.get(key);
      if(!data){loadArchive(key);return null;}
      archive=key==="hourly"?data.playbooks[family]:data;
      fields=data.fields;
    }
    const tape=archive?.tapes?.[id+":"+frame];
    if(!tape||!Array.isArray(fields))return null;
    return tape.rows.map(r=>Object.fromEntries(fields.map((f,i)=>[f,r[i]])));
  }
  function collect(now, symbol) {
    const found = new Map(), gate = new Map();
    const sessionStart = Math.floor(now / DAY) * DAY;
    let verified = 0;
    const forward=new Map();
    const trackKey=(family,id,frame)=>[family,id,frame].join(":");
    function add(family, id, frame, name, t, outcome, through, skip = false) {
      if (!name || !validFrames.includes(frame) || !Number.isFinite(t) || t > through || t < sessionStart) return;
      const key = [family, id, frame, t, skip ? outcome : "fill"].join(":");
      const previous = found.get(key);
      if (!previous || through >= previous.through) found.set(key, {family, id, frame, name, t, outcome, through, skip, symbol});
    }
    function bracketRecord(family,id,frame,name,x,through,outcome=x.outcome){
      if(!x||!name||!Number.isFinite(x.entryAt)||x.entryAt>through)return;
      const side=x.side??Math.sign(x.target-x.entry);
      const book=family==="catalog"?MMCatalog.books[MMCatalog.specs[id]?.group]?.name:families[family];
      const c={symbol,family,id,frame,book,name,entryAt:x.entryAt,side,entry:x.entry,stop:x.stop,target:x.target,
        through,outcome,exitAt:x.exitAt,amb:!!x.amb};
      if(!book||!window.miscMonkGateInput||!MMLiveGate.bracket(c))return;
      const key=MMLiveGate.tradeKey(c),last=gate.get(key);
      if(!last||last.outcome==="open"&&outcome!=="open")gate.set(key,c);
    }
    function tape(family, key, name, track, through) {
      const [id, frame] = key.split(":");
      const settled=(track.rows??[]).filter(x=>Number.isFinite(x.netR)||["target","stop","session cutoff"].includes(x.outcome));
      forward.set(trackKey(family,id,+frame),{n:settled.length,target:settled.filter(x=>x.outcome==="target").length,
        open:!!track.open,observed:track.observations?.length??0});
      const addFill = (x, outcome = x.outcome) => {
        if (Number.isFinite(x.entryAt)) add(family, id, +frame, name, x.entryAt, statusLabels[outcome] ?? outcome, through);
        bracketRecord(family,id,+frame,name,x,through,outcome);
      };
      if (track.open) addFill(track.open, "open");
      for (const x of (track.rows ?? []).slice(-20)) addFill(x);
      for (const [signal, decision, reason] of (track.skip ?? []).slice(-20)) {
        add(family, id, +frame, name, decision ?? signal, "Skip · " + reason, through, true);
      }
    }
    if (symbol !== "XAUTUSD") {
      const forward = window.miscMonkCryptoForward;
      for (const family of Object.keys(families)) {
        if (!["ready", "partial"].includes(forward?.status(symbol, family))) continue;
        const data = forward.get(symbol, family);
        if (!fresh(data, symbol, now)) continue;
        verified = Math.max(verified, data.verifiedThrough);
        const history = window.miscMonkCryptoHistory;
        const archive = history?.read(symbol, family);
        if (!archive && Object.values(data.tapes).some(t => t.open || t.rows?.length || t.skip?.length)) history?.ensure(symbol, family);
        for (const [key, track] of Object.entries(data.tapes)) {
          const id = key.split(":")[0];
          const name = archive?.specs.find(x => x.id === id)?.label ?? id;
          tape(family, key, name, track, data.verifiedThrough);
        }
      }
    } else {
      for (const [dom, family, property] of [
        ["vwap-paper-snapshot", "vwap", "tapes"], ["reversal-paper-snapshot", "reversal", "tracks"]
      ]) {
        const p = snapshot(dom, now);
        if (!p) continue;
        verified = Math.max(verified, p.verifiedThrough);
        for (const [key, track] of Object.entries(p[property] ?? {})) tape(family, key, specFor(family, key.split(":")[0]), track, p.verifiedThrough);
      }
      const extra = snapshot("extended-paper-snapshot", now);
      if (extra) for (const [family, keys] of Object.entries(extra.playbooks ?? {})) {
        if (!extra.available?.[family]) continue;
        verified = Math.max(verified, extra.verifiedThrough);
        for (const key of keys) {
          const track = extra.tracks?.[key];
          if (track) tape(family, key, specFor(family, key.split(":")[0]), track, extra.verifiedThrough);
        }
      }
      const fa = snapshot("fa-paper-snapshot", now);
      if (fa?.playbook === "FA-POC-v2") {
        verified = Math.max(verified, fa.verifiedThrough);
        const names = {
          base: ["VAL → POC", "VAH → POC"],
          rotation: ["VAL → VAH", "VAH → VAL"],
          close: ["VAH → POC → VAH · 1H close", "VAL → POC → VAL · 1H close"],
          retest: ["VAH → POC → VAH · POC retest", "VAL → POC → VAL · POC retest"]
        };
        const record = (track, frame, x) => {
          if (!names[track] || ![1, -1].includes(x.side)) return;
          const id = (track === "base" ? "" : track === "rotation" ? "rotate-" : track + "-") + (x.side === 1 ? "long" : "short");
          const filled = Number.isFinite(x.entry);
          const outcome = statusLabels[x.outcome] ?? x.outcome;
          if (!outcome) return;
          const key=trackKey("failed",id,frame);
          const totals=forward.get(key)??{n:0,target:0,open:false,observed:0};
          if(filled&&["target","stop"].includes(x.outcome)){totals.n++;if(x.outcome==="target")totals.target++;}
          if(filled&&x.outcome==="open")totals.open=true;
          forward.set(key,totals);
          add("failed", id, frame, names[track][x.side === 1 ? 0 : 1],
            x.entryAt ?? x.signal, filled ? outcome : "Skip · " + outcome.replaceAll("_", " "), fa.verifiedThrough, !filled);
        };
        for (const [track, records] of Object.entries(fa.forward ?? {})) {
          for (const x of records) if (x.leg === (["close", "retest"].includes(track) ? 2 : 1)) record(track, 0, x);
        }
        const actual=window.miscMonkGoldFaJournal?.();
        if(actual?.verifiedThrough===fa.verifiedThrough)for(const [mode,tr] of Object.entries(actual.tracks)){
          for(const x of (["close","retest"].includes(mode)?tr.follow:tr.first)){
            if(x.t<actual.activation||![1,-1].includes(x.side))continue;
            const family="failed",id=(mode==="base"?"":mode==="rotation"?"rotate-":mode+"-")+(x.side===1?"long":"short");
            bracketRecord(family,id,0,names[mode]?.[x.side===1?0:1],{...x,entryAt:x.t},fa.verifiedThrough,x.key);
          }
        }
        const structure = fa.structureStudy;
        if (structure?.verifiedThrough === fa.verifiedThrough) {
          for (const [key, track] of Object.entries(structure.tracks ?? {})) {
            const [mode, frame] = key.split(":");
            for (const x of track.rows ?? []) {
              record(mode, +frame, x);
              if(![1,-1].includes(x.side))continue;
              const id=(mode==="base"?"":mode==="rotation"?"rotate-":mode+"-")+(x.side===1?"long":"short");
              bracketRecord("failed",id,+frame,names[mode]?.[x.side===1?0:1],x,fa.verifiedThrough);
            }
          }
        }
      }
    }
    const catalog = window.miscMonkCatalog?.get(symbol);
    if(catalog){
      verified=Math.max(verified,catalog.verifiedThrough);
      for(const [key,track] of Object.entries(catalog.tracks)){
        const [id,frame]=key.split(":"),spec=MMCatalog.specs[id];
        if(id==="ict-smt"&&!catalog.paired)continue;
        tape("catalog",key,spec.label,track,catalog.verifiedThrough);
        for(const [t,,what] of track.observations.slice(-20))add("catalog",id,+frame,spec.label,t,"Observed · "+what,catalog.verifiedThrough,true);
      }
    }
    const rows = [...found.values()].sort((a, b) => b.t - a.t || Number(a.skip) - Number(b.skip) ||
      Math.abs(a.frame - 2) - Math.abs(b.frame - 2) || a.id.localeCompare(b.id));
    return {verified, rows,forward,gate:[...gate.values()]};
  }
  function renderEvidence(symbol,context){
    if(!evidencePanel||!evidenceRows)return;
    const enabled=windows?.querySelectorAll("input:checked")??[];
    const selected=[...enabled].map(x=>Number(x.value));
    const active=activePlaybook?.symbol===symbol?activePlaybook.name:null;
    const seen=new Set();
    const live=context.rows.slice().sort((a,b)=>Number(nameOf(b)===active)-Number(nameOf(a)===active)||
      Number(a.skip)-Number(b.skip)||b.t-a.t);
    const unique=live.filter(e=>{
      const key=[e.family,e.id,e.frame].join(":");
      if(seen.has(key))return false;
      seen.add(key);return true;
    }).slice(0,4);
    const completed=(window.miscMonkOutlierJournal?.latest(symbol)??[]).slice().sort((a,b)=>
      Number(b.playbook===active)-Number(a.playbook===active)||b.t-a.t).slice(0,2);
    const relevant=[...unique,...completed];
    evidencePanel.hidden=!relevant.length||!selected.length;
    const rows=relevant.map(e=>{
      const results=selected.map(w=>{
        const s=evidence(e,w);
        return {w,hits:s?.observation?s.hits:s?.target,total:s?.observation?s.usable:s?.closed};
      });
      const totals=results.reduce((a,x)=>[a[0]+(x.hits??0),a[1]+(x.total??0)],[0,0]);
      const forward=context.forward?.get([e.family,e.id,e.frame].join(":"));
      const papers=e.family==="outlier"?evidence(e,selected.at(-1))?.forward:
        forward?((forward.n?percent(forward.target,forward.n)+" target first":"0 closed")+
          (forward.open?" · paper open":"")+(forward.observed?" · "+forward.observed+" observations":"")):null;
      return [nameOf(e)+" → "+e.name+" · "+studyFrame(e)+(e.day?" · "+e.day+" UTC":""),
        percent(...totals),results.map(x=>x.w+"D "+percent(x.hits,x.total)).join(" · "),papers??e.outcome];
    });
    const signature=JSON.stringify(rows);
    if(evidenceRows.dataset.signature===signature)return;
    evidenceRows.dataset.signature=signature;
    evidenceRows.replaceChildren();
    for(const values of rows){
      const tr=document.createElement("tr");
      for(const value of values){const td=document.createElement("td");td.textContent=value;tr.append(td);}
      evidenceRows.append(tr);
    }
  }
  function paint() {
    const symbol = asset.value;
    const isDelta = ["XAUTUSD", "BTCUSD", "ETHUSD", "SOLUSD"].includes(symbol);
    outlook.hidden = !isDelta;
    const context = isDelta ? collect(Date.now() / 1000, symbol) : {rows: [], verified: 0};
    const days = Number(byId("outlook-paper-event-lookback").value);
    const links=window.miscMonkPlaybookEventLinks;
    links?.publish(symbol,context.verified,context.rows);
    renderEvidence(symbol,context);
    if(isDelta)window.miscMonkGateInput?.(symbol,Math.floor(Date.now()/1000),context.verified,context.gate,gateHistory);
    const oldest = context.verified ? "Verified paper feed through " + time(context.verified) + "." : "Waiting for a fresh paper event feed.";
    const cutoff = Date.now() / 1000 - recent;
    const headline = context.rows.find(x => !x.skip && x.t >= cutoff) ?? context.rows[0];
    const makeName=e=>nameOf(e)+" → "+e.name;
    const describing = headline ? makeName(headline) + " · " + studyFrame(headline) + " at " + time(headline.t) +
      " (" + headline.outcome + "). " + evidenceText(headline, days) + "." : "";
    write(note, describing);
    write(coach, describing ? (headline.t < cutoff ? "Earlier this UTC session · " : "Paper journal · ") + describing : "");
    write(stats, describing || (isDelta ? oldest : ""));
    write(outlookStatus, oldest + (context.rows.length ? " Latest decisions in this UTC session." :
      context.verified ? " No paper decisions in this UTC session." : ""));
    const rows = context.rows.slice(0, 6).map(event => [makeName(event), studyFrame(event),
      time(event.t), event.outcome, evidenceText(event, days)]);
    const signature = JSON.stringify([days,rows,context.rows.slice(0,6).map(({symbol,family,id,frame})=>[symbol,family,id,frame])]);
    if (outlookRows.dataset.signature === signature) return;
    outlookRows.dataset.signature = signature;
    outlookRows.replaceChildren();
    for (const [index,cells] of rows.entries()) {
      const event=context.rows[index];
      const tr = document.createElement("tr");
      for (const text of cells) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      if(links?.canOpen(event)){
        const button=document.createElement("button");
        button.type="button";
        button.className="matched-backtest-link";
        button.textContent="Open matching backtest";
        button.setAttribute("aria-label","Open matching backtest for "+event.name+" · "+studyFrame(event));
        button.addEventListener("click",()=>links.open(event,days));
        tr.cells[0].append(button);
      }
      outlookRows.append(tr);
    }
  }
  byId("outlook-paper-event-lookback").addEventListener("change", paint);
  for (const id of ["fa-paper-snapshot", "vwap-paper-snapshot", "reversal-paper-snapshot", "extended-paper-snapshot"]) {
    const x = byId(id);
    if (x) new MutationObserver(paint).observe(x, {childList: true, attributes: true, attributeFilter: ["data-status"]});
  }
  asset.addEventListener("change", paint);
  windows?.addEventListener("change",paint);
  document.addEventListener("miscmonk:playbook",e=>{
    const next=e.detail;
    if(next?.symbol===activePlaybook?.symbol&&next?.name===activePlaybook?.name)return;
    activePlaybook=next;paint();
  });
  for (const event of ["miscmonk:extended-paper", "miscmonk:crypto-forward", "miscmonk:crypto-history", "miscmonk:catalog-history", "miscmonk:catalog-forward", "miscmonk:outlier-journal"]) document.addEventListener(event, paint);
  paint();
  setInterval(paint, 30000);
})();
