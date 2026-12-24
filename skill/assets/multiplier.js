'use strict';
(()=>{
  const bounds={consumption:[0,500],investment:[1,500],mpc:[0,95],delta:[-100,100]};
  function valid(o){
    return o?.kind==='multiplier'&&Object.keys(o).length===5&&Object.entries(bounds).every(
      ([k,[lo,hi]])=>Number.isInteger(o[k])&&o[k]>=lo&&o[k]<=hi)&&o.investment+o.delta>=0;
  }
  const fmt=(n,d=1)=>{
    const v=Math.round(Math.abs(n)*100/d)/100;
    return (n*100%d?'≈ ':'')+(n<0?'−':'')+v;
  };
  const signed=n=>(n>0?'+':'')+fmt(n);
  function plot(o,delta){
    const a=o.consumption+o.investment,c=o.mpc/100,den=100-o.mpc;
    const y0=a*100/den, y1=(a+delta)*100/den, end=Math.max(y0,y1)*1.22;
    const x=y=>38+208*y/end,y=e=>242-208*e/end;
    const line=(x1,y1,x2,y2,style)=>'<path class="'+style+'" d="M'+x1+' '+y1+'L'+x2+' '+y2+'"/>';
    const xy=(v,cls)=>'<circle class="'+cls+'" cx="'+x(v)+'" cy="'+y(v)+'" r="4.5"/>';
    const path=(v,cls)=>line(38,y(v),x(end),y(v+c*end),cls);
    const grid=[1,2,3,4].map(i=>line(38,242-52*i,246,242-52*i,'grid')+line(38+52*i,34,38+52*i,242,'grid')).join('');
    return '<svg class="xp-cross" viewBox="0 0 284 277" aria-hidden="true">'+grid+
      '<path class="axes" d="M38 21v221h229m-5-4 5 4-5 4M34 26l4-5 4 5"/>'+
      '<text x="10" y="14">计划支出 E</text><text x="276" y="266" text-anchor="end">产出 Y</text><text x="18" y="258">0</text>'+
      line(38,242,246,34,'diag')+'<text x="226" y="26" text-anchor="end">E = Y</text>'+
      (delta?path(a,'old')+xy(y0,'prior'):'')+path(a+delta,'new')+
      line(x(y1),y(y1),x(y1),242,'guide')+line(38,y(y1),x(y1),y(y1),'guide')+xy(y1,'now')+'</svg>';
  }
  function result(o,d){
    const a=o.consumption+o.investment,den=100-o.mpc;
    const metric=(label,value,key)=>'<div><span>'+label+'</span><strong class="xp-'+key+'">'+value+'</strong></div>';
    return '<div class="xp-cross-chart">'+plot(o,d)+
      '<div class="xp-cross-key"><span>当前支出</span>'+(d?'<span>原支出</span>':'')+'</div></div>'+
      '<div class="xp-cross-values"><div class="xp-equation">E = '+(a+d)+' + '+(o.mpc/100)+'Y</div>'+
      metric('原均衡产出',fmt(a*100,den),'base')+metric('当前均衡产出',fmt((a+d)*100,den),'income')+
      metric('投资乘数',fmt(100,den),'factor')+metric('产出变动 ΔY',fmt(d*100,den),'change')+'</div>';
  }
  function explain(o,d){
    const den=100-o.mpc;
    let msg='投资回到原值，支出线与原线重合。';
    if(d)msg='自主投资'+(d>0?'增加':'减少')+Math.abs(d)+'，计划支出线平行'+(d>0?'上移':'下移')+'，均衡产出'+(d>0?'增加':'减少')+fmt(Math.abs(d)*100,den)+'。';
    return msg+(o.mpc===0?'新增收入不带来消费变化，乘数为 1。':'收入每变动 1，消费同向变动 '+o.mpc/100+'。')+
      ' ΔY = '+fmt(d)+' ÷ (1 − '+o.mpc/100+')。';
  }
  function render(o){
    const min=Math.max(-100,-o.investment);
    return '<div class="xp-multiplier"><div class="xp-cross-panel">'+result(o,o.delta)+'</div>'+
      '<div class="xp-cross-tools"><span>投资变动 <b>'+signed(o.delta)+'</b></span>'+
      '<input type="range" class="xp-control" aria-label="投资变动量" min="'+min+'" max="100" step="1" value="'+o.delta+'">'+
      '<button type="button" class="xp-zero">回到原均衡</button><button type="button" class="xp-reset">复位</button></div></div>'+
      '<div class="xp-cross-note">两部门、价格固定、产能有余。原消费函数 C = '+o.consumption+' + '+(o.mpc/100)+'Y，原投资 '+o.investment+'。两轴同尺度，随范围缩放。近似值最多显示两位小数。</div>'+
      '<div class="xp-output" aria-live="polite">'+explain(o,o.delta)+'</div>';
  }
  function mount(root,o){
    const get=s=>root.querySelector(s),slider=get('input');
    function update(d){
      slider.value=d;
      get('.xp-cross-tools b').textContent=signed(d);
      get('.xp-cross-panel').innerHTML=result(o,d);
      get('.xp-output').textContent=explain(o,d);
    }
    slider.addEventListener('input',()=>update(Number(slider.value)));
    get('.xp-zero').onclick=()=>update(0);
    get('.xp-reset').onclick=()=>update(o.delta);
    update(o.delta);
  }
  DTHExperiments.register('multiplier',{valid,render,mount});
})();
