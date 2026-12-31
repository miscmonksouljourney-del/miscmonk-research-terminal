/* MiscMonk: private research shortlist. The CSV stays in the browser's memory; no uploads or storage. */
(()=>{
  'use strict';
  const windows=['22D','55D','100D','200D','Full'];
  const metrics=['Trades','Win %','Gross R/trade','Cumulative gross R','Net expectancy R/trade','Net profit factor'];
  const playbooks=['Failed Auction','Trend Continuation','Orderflow Reversal','VWAP','FVG','Volume Profile','Session Smart'];
  const fields=['Asset','Playbook','Setup',...windows.flatMap(w=>metrics.map(m=>w+' '+m))];
  const privateURL='https://github.com/miscmonksouljourney-del/miscmonk-data-engine/blob/main/research/2027/MiscMonk_2026_to_2027_Master_Edge_Shortlist.csv';
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
  function parseCSV(text){
    text=text.replace(/^\uFEFF/,'');
    const lines=[];let row=[],value='',quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else quoted=false;}else value+=c;continue;}
      if(c==='"'&&value===''){quoted=true;continue;}
      if(c===','){row.push(value);value='';continue;}
      if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);if(row.some(x=>x!==''))lines.push(row);row=[];value='';continue;}
      value+=c;
    }
    if(quoted)throw Error('The file contains an incomplete quoted field.');
    row.push(value);if(row.some(x=>x!==''))lines.push(row);
    const headers=lines.shift();
    if(!headers||!fields.every(k=>headers.includes(k))||new Set(headers).size!==headers.length)throw Error('Choose the MiscMonk master shortlist CSV with its original headers.');
    if(lines.length<1||lines.length>1000)throw Error('The file must contain 1–1,000 setup rows.');
    const index=Object.fromEntries(headers.map((k,i)=>[k,i]));
    const records=lines.map(cells=>{
      if(cells.length!==headers.length)throw Error('A row has an unexpected number of columns.');
      const obj=Object.fromEntries(headers.map((k,i)=>[k,cells[i]]));
      if(!['MGC','MNQ'].includes(obj.Asset)||!playbooks.includes(obj.Playbook)||!obj.Setup||obj.Setup.length>160)
        throw Error('The file contains an unrecognized asset, playbook, or setup name.');
      for(const w of windows){
        const n=obj[w+' Trades'];
        if(n!==''&&(!/^\d+(?:\.0+)?$/.test(n)||!Number.isSafeInteger(Number(n))))throw Error('An invalid trade count was found.');
        for(const m of metrics.slice(1)){
          const v=obj[w+' '+m]; if(v!==''&&v!=='No losses'&&!Number.isFinite(Number(v)))throw Error('A performance value is invalid.');
        }
      }
      for(const w of ['200D','Full']){
        const v=obj[w+' MC positive %'];if(v&&(!Number.isFinite(Number(v))||Number(v)<0||Number(v)>100))throw Error('A Monte Carlo probability is invalid.');
      }
      return obj;
    });
    return records;
  }
  function init(){
    const host=document.getElementById('panel-research-chat');
    if(!host||document.getElementById('mm-edge-shortlist'))return;
    const css=el('style');css.textContent=`
      #mm-edge-shortlist{margin:0 0 16px;padding:0 0 12px;min-width:0;background:transparent!important;box-shadow:none!important;border:0;border-bottom:1px solid var(--line,currentColor)}
      #mm-edge-shortlist .seq-head{margin:0 0 5px;align-items:center}
      #mm-edge-shortlist h2{font-size:15px;margin:0}
      #mm-edge-shortlist p{margin:5px 0}
      #mm-edge-shortlist .seq-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}
      #mm-edge-shortlist .seq-controls label{display:inline-flex;align-items:center;gap:4px}
      #mm-edge-shortlist .seq-controls button,#mm-edge-shortlist select,#mm-edge-shortlist input{background:transparent!important;box-shadow:none;color:inherit;border:1px solid var(--terminal-line,var(--line,currentColor));font:inherit;padding:4px 7px}
      #mm-edge-shortlist #mm-edge-file{max-width:100%;font-size:12px}
      #mm-edge-shortlist #mm-edge-search{width:180px;max-width:100%}
      #mm-edge-shortlist .fa-structure-scroll{overflow-x:auto;margin-top:6px;max-width:100%;background:transparent!important}
      #mm-edge-shortlist table{min-width:940px;width:100%;border-collapse:collapse;background:transparent!important;font-size:12px}
      #mm-edge-shortlist :is(thead,tbody,tr,th,td){background:transparent!important}
      #mm-edge-shortlist th,#mm-edge-shortlist td{border-bottom:1px solid var(--terminal-line,var(--line,currentColor));padding:7px 6px;white-space:nowrap}
      #mm-edge-shortlist td:nth-child(n+4),#mm-edge-shortlist th:nth-child(n+4){text-align:right;font-variant-numeric:tabular-nums}
      #mm-edge-shortlist th:nth-child(3),#mm-edge-shortlist td:nth-child(3){text-align:left;white-space:normal;min-width:180px}
      #mm-edge-shortlist [hidden]{display:none!important}
      @media(max-width:640px){#mm-edge-shortlist .seq-controls{gap:6px}#mm-edge-shortlist .seq-head{flex-wrap:wrap}}
    `;document.head.append(css);
    const box=el('section','cme-availability');box.id='mm-edge-shortlist';box.setAttribute('aria-labelledby','mm-edge-title');
    const head=el('div','seq-head');const title=el('h2',null,'2026 → 2027 Edge Shortlist');title.id='mm-edge-title';head.append(title);
    const note=el('p','comparison-note','MGC / MNQ potential setups from our year-end research. Forward-validation candidates, not guaranteed edges.');
    const privateNote=el('p','comparison-note','Open the private shortlist CSV to review all assets and history windows. The file is read on this device only; it is never uploaded or saved by the dashboard.');
    const controls=el('div','seq-controls'),download=el('a',null,'Get private shortlist CSV');download.href=privateURL;download.target='_blank';download.rel='noopener noreferrer';
    const fileLabel=el('label',null,'Open CSV '),file=el('input');file.type='file';file.id='mm-edge-file';file.accept='.csv,text/csv';fileLabel.append(file);controls.append(download,fileLabel);
    const status=el('p','comparison-note','Not loaded. Select your private shortlist CSV.');status.id='mm-edge-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const filter=el('div','seq-controls');filter.hidden=true;
    function select(id,caption,choices){const label=el('label',null,caption+' '),s=el('select');s.id=id;for(const [val,txt] of choices){const o=el('option',null,txt);o.value=val;s.append(o);}label.append(s);filter.append(label);return s;}
    const asset=select('mm-edge-asset','Asset',[['all','All assets'],['MGC','MGC'],['MNQ','MNQ']]);
    const playbook=select('mm-edge-playbook','Playbook',[['all','All playbooks'],...playbooks.map(x=>[x,x])]);
    const windowSel=select('mm-edge-window','History',windows.map(x=>[x,x==='Full'?'Full history':x]));windowSel.value='200D';
    const searchLabel=el('label',null,'Setup '),search=el('input');search.type='search';search.placeholder='Filter setups';search.id='mm-edge-search';searchLabel.append(search);filter.append(searchLabel);
    const sort=select('mm-edge-sort','Order',[['original','Playbook order'],['net','Net expectancy ↓'],['win','Win rate ↓'],['mc','MC profitability ↓']]);
    const clear=el('button',null,'Clear');clear.type='button';filter.append(clear);
    const wrap=el('div','fa-structure-scroll');wrap.hidden=true;const table=el('table');table.setAttribute('aria-label','2026 to 2027 asset-specific playbook shortlist');
    const thead=el('thead'),tr=el('tr');
    for(const h of ['Asset','Playbook','Setup','Trades','Win %','Gross R/trade','Cum. gross R','Net E (R/trade)','PF','MC positive %','Full net E']){const th=el('th',null,h);th.scope='col';tr.append(th);}
    thead.append(tr);const tbody=el('tbody');tbody.id='mm-edge-rows';table.append(thead,tbody);wrap.append(table);
    const method=el('p','comparison-note','Net metrics include four modeled ticks per trade. MC uses 100 trades / 20,000 resamples (available for 200D and full history). The same event may have alternative exits; rows are not independent trade opportunities. Data cutoff: 23 Dec 2026.');method.hidden=true;
    box.append(head,note,privateNote,controls,status,filter,wrap,method);host.prepend(box);
    let data=[];
    const numeric=(v,d,signed=false)=>v==null||v===''?'—':v==='No losses'?'No losses':(Number.isFinite(Number(v))?((signed&&Number(v)>0?'+':'')+Number(v).toFixed(d)):'—');
    function render(){
      let w=windowSel.value,q=search.value.trim().toLowerCase();
      let visible=data.filter(x=>(asset.value==='all'||x.Asset===asset.value)&&(playbook.value==='all'||x.Playbook===playbook.value)&&(!q||x.Setup.toLowerCase().includes(q)));
      if(sort.value!=='original'){
        const key=sort.value==='net'?w+' Net expectancy R/trade':sort.value==='win'?w+' Win %':w+' MC positive %';
        visible.sort((a,b)=>(b[key]===''||b[key]==null?-Infinity:Number(b[key]))-(a[key]===''||a[key]==null?-Infinity:Number(a[key])));
      }
      tbody.replaceChildren();
      for(const x of visible){
        const row=el('tr');
        const values=[x.Asset,x.Playbook,x.Setup,numeric(x[w+' Trades'],0),numeric(x[w+' Win %'],1),numeric(x[w+' Gross R/trade'],3,true),numeric(x[w+' Cumulative gross R'],2,true),numeric(x[w+' Net expectancy R/trade'],3,true),numeric(x[w+' Net profit factor'],2),numeric(x[w+' MC positive %'],1),numeric(x['Full Net expectancy R/trade'],3,true)];
        for(const val of values)row.append(el('td',null,val));tbody.append(row);
      }
      const counts=['MGC','MNQ'].map(a=>a+' '+data.filter(x=>x.Asset===a).length).join(' · ');
      status.textContent=visible.length+' of '+data.length+' candidates · '+counts+' · '+(w==='Full'?'Full history':w)+' · private local file';
    }
    for(const s of [asset,playbook,windowSel,sort])s.addEventListener('change',render);search.addEventListener('input',render);
    clear.addEventListener('click',()=>{data=[];file.value='';tbody.replaceChildren();filter.hidden=wrap.hidden=method.hidden=true;status.textContent='Cleared. Select your private shortlist CSV.';});
    file.addEventListener('change',async()=>{
      const f=file.files[0];if(!f)return;
      try{
        if(f.size>2*1024*1024)throw Error('This file is too large for the shortlist.');
        data=parseCSV(await f.text());filter.hidden=wrap.hidden=method.hidden=false;asset.value=playbook.value='all';windowSel.value='200D';search.value='';sort.value='original';render();
      }catch(e){data=[];tbody.replaceChildren();filter.hidden=wrap.hidden=method.hidden=true;status.textContent='Could not open shortlist: '+e.message;file.value='';}
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
