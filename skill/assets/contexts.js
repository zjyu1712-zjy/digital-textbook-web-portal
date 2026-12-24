'use strict';
// All names and teaching text are data. Only trusted, fixed strings supply markup.
(() => {
  const shape=(row,keys)=>row && typeof row==='object' && !Array.isArray(row) &&
    Object.keys(row).length===keys.length && keys.every(k=>Object.hasOwn(row,k));
  const text=v=>typeof v==='string' && v.trim().length>0;
  const unique=(rows,key)=>new Set(rows.map(r=>r[key].trim())).size===rows.length;
  const money=(n,min)=>Number.isInteger(n) && n>=min && n<=999999999;
  function validLedger(o) {
    if (!shape(o,['kind','accounts','cases']) || o.kind!=='ledger') return false;
    const {accounts,cases}=o;
    if (!Array.isArray(accounts) || accounts.length<2 || accounts.length>6 ||
        !Array.isArray(cases) || cases.length<2 || cases.length>5) return false;
    if (!accounts.every(a=>shape(a,['name','side','opening']) && text(a.name) &&
        ['debit','credit'].includes(a.side) && money(a.opening,0)) || !unique(accounts,'name')) return false;
    const names=new Set(accounts.map(a=>a.name));
    return cases.every(c=>shape(c,['label','event','amount','debit','credit','why']) &&
      text(c.label) && text(c.event) && text(c.why) && money(c.amount,1) &&
      c.debit!==c.credit && names.has(c.debit) && names.has(c.credit)) &&
      unique(cases,'label') && unique(cases,'event');
  }
  function validEvidence(o) {
    if (!shape(o,['kind','fragments']) || o.kind!=='evidence') return false;
    const rows=o.fragments;
    const keys=['text','principle','reason','limit'];
    return Array.isArray(rows) && rows.length>=2 && rows.length<=6 &&
      rows.every(r=>shape(r,keys) && keys.every(k=>text(r[k]))) && unique(rows,'text');
  }
  const moneyText=n=>String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  const num=i=>String(i+1).padStart(2,'0');
  const direction=n=>n>0?'借方余额':n<0?'贷方余额':'无余额';
  const mark=i=>'<span class="ctx-idx" aria-hidden="true">'+num(i)+'</span>';
  function control(i,caption) {
    return '<button type="button" class="xp-control" aria-pressed="'+(i===0)+'">'+caption+'</button>';
  }
  function top(title,action) {
    return '<div class="ctx-top"><strong>'+title+'</strong><button class="xp-reset" type="button">'+
      '<svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="M3 3v5h5M3 8a6.25 6.25 0 1 1 .5 5"/></svg>'+action+'</button></div>';
  }
  const output=html=>'<div class="xp-output" aria-live="polite" aria-atomic="true">'+html+'</div>';
  // A single posting starts from the supplied signed opening on every switch.
  function tAccount(a,posting,esc) {
    const opening=a.side==='debit'?a.opening:-a.opening;
    const end=opening+posting, side=posting>0?'借':'贷';
    const reversed=opening*end<0;
    const row=(label,signed,cls)=>'<div class="ctx-row '+cls+'"><span>'+label+'</span>'+
      '<span>'+(signed>0?moneyText(signed):'—')+'</span><span>'+(signed<0?moneyText(signed):'—')+'</span></div>';
    const formula=(opening<0?'−':'')+moneyText(opening)+(posting>0?' + ':' − ')+
      moneyText(posting)+' = '+(end<0?'−':'')+moneyText(end);
    return '<div class="ctx-account '+(posting>0?'ctx-debit':'ctx-credit')+'">'+
      '<div class="ctx-entry"><b>'+side+'</b><strong>'+esc(a.name)+'</strong><span>'+moneyText(posting)+'</span></div>'+
      '<div class="ctx-row ctx-rule"><span></span><span>借方</span><span>贷方</span></div>'+
      row('期初',opening,'ctx-open')+row('本笔',posting,'ctx-move')+
      '<div class="ctx-end"><span>'+direction(end)+'</span><strong>'+moneyText(end)+'</strong></div>'+
      '<div class="ctx-math">'+formula+'</div>'+
      (reversed?'<div class="ctx-warn">余额方向改变，请核对该科目是否允许。</div>':'')+'</div>';
  }
  function ledger(o,index,esc) {
    const c=o.cases[index], find=name=>o.accounts.find(a=>a.name===name);
    const entries=tAccount(find(c.debit),c.amount,esc)+tAccount(find(c.credit),-c.amount,esc);
    return '<div class="ctx-event">'+esc(c.event)+'</div><div class="ctx-pair">'+entries+'</div>'+
      '<div class="ctx-note">单位为元。余额计算以借为正、贷为负。只列本笔涉及的科目。</div>'+
      '<div class="ctx-why"><b>为什么这样记</b><div>'+esc(c.why)+'</div></div>'+
      '<div class="ctx-warning">本笔借贷各 '+moneyText(c.amount)+' 元。金额相等仍需核实业务、科目和方向。</div>';
  }
  function evidence(o,index,esc) {
    const f=o.fragments[index];
    return '<div class="ctx-reading"><div class="ctx-anchor">'+mark(index)+' 对应原理</div>'+
      '<strong class="ctx-principle">'+esc(f.principle)+'</strong></div>'+
      '<div class="ctx-infer"><b>怎样从材料推出</b><div>'+esc(f.reason)+'</div></div>'+
      '<div class="ctx-boundary"><b>结论的边界</b><div>'+esc(f.limit)+'</div></div>';
  }
  function renderLedger(o,esc) {
    return '<div class="ctx-box ctx-ledger">'+top('切换业务，看分录与账户','回到首项')+
      '<div class="ctx-note">各情境从相同期初余额开始，切换不累加。</div>'+
      '<div role="group" aria-label="选择业务情境" class="ctx-options">'+
      o.cases.map((c,i)=>control(i,esc(c.label))).join('')+'</div>'+output(ledger(o,0,esc))+'</div>';
  }
  function renderEvidence(o,esc) {
    return '<div class="ctx-box ctx-evidence">'+top('点选材料，查看论证','回到首段')+
      '<div class="ctx-compare"><div role="group" aria-label="按原顺序选择材料片段" class="ctx-lines">'+
      o.fragments.map((f,i)=>control(i,mark(i)+'<span>'+esc(f.text)+'</span>')).join('')+
      '</div>'+output(evidence(o,0,esc))+'</div></div>';
  }
  const mountFor=draw=>(root,o,esc)=>{
    const buttons=root.querySelectorAll('button.xp-control'), output=root.querySelector('.xp-output');
    function choose(i) {
      buttons.forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)));
      output.innerHTML=draw(o,i,esc);
    }
    buttons.forEach((button,i)=>button.addEventListener('click',()=>choose(i)));
    root.querySelector('button.xp-reset').addEventListener('click',()=>choose(0));
  };
  DTHExperiments.register('ledger',{valid:validLedger,render:renderLedger,mount:mountFor(ledger)});
  DTHExperiments.register('evidence',{valid:validEvidence,render:renderEvidence,mount:mountFor(evidence)});
})();
