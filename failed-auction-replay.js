(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const panel = byId("panel-performance");
  const asset = byId("asset");
  const report = byId("replay-report");
  const status = byId("replay-status");
  const assetNotice = byId("replay-asset-notice");
  const windowSelect = byId("replay-window");
  const sideSelect = byId("replay-side");
  const costSelect = byId("replay-cost");
  const triggerSelect = byId("replay-log-variant");
  const logSelect = byId("replay-log-status");
  const previous = byId("replay-previous");
  const next = byId("replay-next");
  const pageSize = 20;
  const symbol = "XAUTUSD";
  let study, loading, logRows = [], page = 0;

  const fixed = (value, places = 2) => value == null ? "—" : value.toFixed(places);
  const percent = rate => rate == null ? "—" : (rate * 100).toFixed(1) + "%";
  const dateFormat = new Intl.DateTimeFormat("en-GB", {timeZone:"UTC", day:"numeric", month:"short", year:"numeric"});
  const stampFormat = new Intl.DateTimeFormat("en-IN", {timeZone:"Asia/Kolkata", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
  const stamp = (day, minute) => minute == null ? "—" : stampFormat.format(Date.parse(day + "T00:00:00Z") + minute * 60000);

  function replaceRows(id, values) {
    const tbody = byId(id);
    const fragment = document.createDocumentFragment();
    for (const valuesForRow of values) {
      const row = document.createElement("tr");
      valuesForRow.forEach((value, index) => {
        const cell = document.createElement(index === 0 ? "th" : "td");
        if (index === 0) cell.scope = "row";
        cell.textContent = value;
        row.append(cell);
      });
      fragment.append(row);
    }
    tbody.replaceChildren(fragment);
  }

  function renderLog() {
    const first = page * pageSize;
    const cost = Number(costSelect.value);
    const entries = logRows.slice(first, first + pageSize);
    replaceRows("replay-log-rows", entries.map(row => {
      const [day, side, frame, trigger, reclaim, signal, exitMinute, disposition, reason,
        entry, stop, target, exit, grossR, costPerBp] = row;
      const traded = disposition === "Traded";
      return [day, side, frame + "m " + trigger, stamp(day, reclaim), stamp(day, signal),
        fixed(entry), fixed(stop), fixed(target), stamp(day, exitMinute), fixed(exit),
        traded ? reason : disposition, traded ? fixed(grossR - cost * costPerBp) : "—"];
    }));
    previous.disabled = first === 0;
    next.disabled = first + pageSize >= logRows.length;
    byId("replay-log-range").textContent = logRows.length
      ? (first + 1) + "–" + (first + entries.length) + " of " + logRows.length
      : "No replay entries match these filters.";
  }

  function filterLog() {
    const side = sideSelect.value;
    const variant = triggerSelect.value;
    const disposition = logSelect.value;
    const from = study.windows[windowSelect.value].start;
    logRows = study.records.filter(([date, direction, frame, trigger, , , , status]) =>
      date >= from && (side === "All" || side === direction) &&
      (variant === "All" || variant === frame + "m " + trigger) &&
      (disposition === "All" || (disposition === "Traded") === (status === "Traded"))
    );
    page = 0;
    renderLog();
  }

  function render() {
    const window = study.windows[windowSelect.value];
    const side = sideSelect.value;
    const model = window.sides[side];
    const results = model.costs[costSelect.value];
    const positives = results.filter(row => row[5] > 0).length;
    byId("replay-dates").textContent = dateFormat.format(new Date(window.start)) + "–" +
      dateFormat.format(new Date(study.through)) + " UTC · " + side + " reclaims · " + costSelect.value + " bps round-trip";
    byId("replay-sessions").textContent = window.days;
    byId("replay-reclaims").textContent = model.setups;
    byId("replay-profitable").textContent = positives + " / " + results.length;
    replaceRows("replay-trigger-rows", results.map(row => {
      const [frame, trigger, trades, winRate, pf, expectancy, sharpe, drawdown, total, room] = row;
      return [frame + "m", trigger, trades, percent(winRate), fixed(pf), fixed(expectancy),
        fixed(sharpe), fixed(drawdown), fixed(total), fixed(room)];
    }));
    replaceRows("replay-event-rows", window.events
      .filter(([direction]) => side === "All" || direction === side)
      .map(([direction, event, hits, total]) =>
        [event, direction, hits, total, percent(total ? hits / total : null)]
      ));
    filterLog();
  }

  async function activate() {
    if (panel.hidden) return;
    const supported = asset.value === symbol;
    assetNotice.hidden = supported;
    report.hidden = !supported || !study;
    status.hidden = !supported || Boolean(study);
    if (!supported || study || loading) return;
    status.textContent = "Loading the historical replay…";
    loading = true;
    try {
      const response = await fetch("failed-auction-replay.json", {cache:"no-cache"});
      if (!response.ok) throw new Error("Replay fetch failed");
      const data = await response.json();
      if (data.symbol !== symbol || !data.windows[200] || !Array.isArray(data.records)) {
        throw new Error("Invalid replay data");
      }
      study = data;
      costSelect.value = String(study.defaultCost);
      for (const [frame, trigger] of study.windows[200].sides.All.costs[study.defaultCost]) {
        const label = frame + "m " + trigger;
        triggerSelect.add(new Option(label, label));
      }
      render();
      report.hidden = asset.value !== symbol;
      status.hidden = true;
    } catch (error) {
      status.textContent = "The historical replay could not load. Reopen Performance to retry.";
    } finally {
      loading = false;
    }
  }

  for (const control of [windowSelect, sideSelect, costSelect]) control.addEventListener("change", render);
  for (const control of [triggerSelect, logSelect]) control.addEventListener("change", filterLog);
  previous.addEventListener("click", () => { page--; renderLog(); });
  next.addEventListener("click", () => { page++; renderLog(); });
  byId("replay-switch-asset").addEventListener("click", () => {
    asset.value = symbol;
    asset.dispatchEvent(new Event("change", {bubbles:true}));
    asset.focus();
  });
  asset.addEventListener("change", activate);
  new MutationObserver(activate).observe(panel, {attributes:true, attributeFilter:["hidden"]});
  activate();
})();
