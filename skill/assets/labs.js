'use strict';
// Small, fixed mathematical models. Only typed data enters these renderers.
window.DTHLabs = (() => {
  const limits = {
    ratio: {base:[0,100],current:[0,100]},
    weighted: {countA:[1,10],meanA:[0,999],countB:[1,10],meanB:[0,999]},
    market: {demand:[21,500],supply:[0,479],demandSlope:[1,15],supplySlope:[1,15],shift:[-20,20]}
  };
  function valid(l) {
    if (!l || typeof l.kind!=='string' || !Object.prototype.hasOwnProperty.call(limits,l.kind)) return false;
    const spec=limits[l.kind], unit=l.kind==='weighted';
    if (Object.keys(l).length!==Object.keys(spec).length+1+Number(unit)) return false;
    for (const [k,[min,max]] of Object.entries(spec)) {
      if (!Number.isInteger(l[k]) || l[k]<min || l[k]>max) return false;
    }
    if (unit && (typeof l.unit!=='string' || !/^[a-zA-Z一-鿿]{1,4}$/.test(l.unit))) return false;
    return l.kind!=='market' || l.demand-l.supply>20;
  }
  const signed=x=>x<0?'−'+Math.abs(x):String(x);
  // Inputs are bounded integers. Round the quotient only once, half away from zero.
  function quotient(n,d) {
    if (!d) return '无定义';
    const cents=Math.floor((Math.abs(n)*200+d)/(2*d));
    return (n*100%d?'≈ ':'')+(n<0?'−':'')+(cents/100);
  }
  function metric(index,label,work,value,unit='') {
    return '<div class="lab-metric"><div><b>'+label+'</b><span class="lab-work">'+work+'</span></div>'+
      '<div class="lab-value"><strong class="lab-result-'+index+'">'+value+'</strong>'+unit+'</div></div>';
  }
  const legend=(a,b)=>'<div class="lab-legend"><span>'+a+'</span><span>'+b+'</span></div>';
  function ratio(l,x) {
    const base=l.base, delta=x-base, amount=Math.abs(delta), lost=delta<0;
    const change=lost?'减少':'增加', relative=base?quotient(delta*100,base)+'%':'无定义';
    const grid=Array.from({length:100},(_,i)=>'<i class="'+(i<Math.min(base,x)?'lab-base':
      i<Math.max(base,x)?(lost?'lab-lost':'lab-gain'):'lab-empty')+'"></i>').join('');
    let explanation;
    if (base===0) explanation='起点是 0%。仍可计算百分点之差，但分母为零，相对变化率没有定义。';
    else if (delta===0) explanation='两次占比相同，百分点之差和相对变化率都是零。';
    else explanation='每 100 份里，'+change+'了 <b>'+amount+' 份</b>。相对变化要和<strong>原来的 '+base+' 份</strong>比，'+
      (amount*2===base?'刚好'+change+'了一半。':'所以用差值除以 '+base+'。');
    return {
      plot:'<div class="lab-grid" aria-hidden="true">'+grid+'</div>'+
        legend((lost?'保留 ':'原有 ')+Math.min(x,base)+' 份',change+' '+amount+' 份'),
      metrics:metric(1,'变化了几个百分点？',x+' − '+base,signed(delta),'个百分点')+
        metric(2,'相对变化率是多少？',base?signed(delta)+' ÷ '+base:'原值为 0，无法相除',relative),
      conditions:'每 100 份为一组，原占比 '+base+'%。正值表示增加，负值表示减少。',
      insight:explanation
    };
  }
  const person='<svg viewBox="0 0 22 34" fill="currentColor" aria-hidden="true"><circle cx="11" cy="7" r="6.5"/><rect x="1" y="16" width="20" height="17" rx="7"/></svg>';
  function weighted(l,x) {
    const {countA:a,meanA:m,meanB:n,unit:u}=l, count=a+x, total=a*m+x*n;
    const group=(key,num)=>'<div><div class="lab-group" aria-hidden="true">'+person.repeat(num)+'</div>'+key+'组 '+num+' 人</div>';
    const statement=m===n?'两组均值相等，人数变化也不会改变合并后的均值。':
      a===x?'两组人数相同，权重各占一半。此时可以直接对两个均值取算术平均。':
      '人数更多的'+(a>x?'甲':'乙')+'组权重更大，总均值更接近 <strong>'+(a>x?m:n)+' '+u+'</strong>。';
    return {
      plot:'<div class="lab-people">'+group('甲',a)+group('乙',x)+'</div>',
      metrics:metric(1,'两组合计多少？',a+' × '+m+' + '+x+' × '+n,total,u)+
        metric(2,'每人平均多少？',total+' ÷ '+count,quotient(total,count),u),
      conditions:'每人只计一次。甲组人均 '+m+' '+u+'，乙组人均 '+n+' '+u+'。',
      insight:'乙组占总人数的 <b>'+x+'/'+count+'</b>。'+statement
    };
  }
  function graph(A,S,b,f,x,p,q) {
    // The entire sweep shares both axes. Clip the lines in model coordinates.
    const xMax=A+20, yMax=Math.min(xMax/b,(xMax-S)/f)*1.08;
    const X=t=>+(30+t*242/xMax).toFixed(2), Y=t=>+(178-t*150/yMax).toFixed(2);
    const line=(x1,y1,x2,y2,style)=>'<path d="M'+X(x1)+' '+Y(y1)+'L'+X(x2)+' '+Y(y2)+'" class="lab-'+style+'"/>';
    function demand(a,style){
      const top=Math.min(a/b,yMax);
      return line(a,0,a-b*top,top,style);
    }
    const p0=(A-S)/(b+f), q0=S+f*p0, pEnd=(xMax-S)/f;
    const dot=(qx,py,style)=>'<circle cx="'+X(qx)+'" cy="'+Y(py)+'" r="5" class="lab-'+style+'"/>';
    return '<svg class="lab-chart" viewBox="0 0 308 207" aria-hidden="true" fill="none">'+
      '<path class="lab-axis" d="M26 23l4-6 4 6M30 17v161h258m-5-4 6 4-6 4"/>'+
      '<text x="1" y="12">价格 P</text><text x="246" y="201">数量 Q</text><text x="11" y="183">0</text>'+
      line(q,0,q,p,'guide')+line(0,p,q,p,'guide')+
      (x?demand(A,'origin'):'')+demand(A+x,'demand')+
      line(S,0,Math.min(xMax,S+f*yMax),Math.min(yMax,pEnd),'supply')+
      (x?dot(q0,p0,'prior'):'')+dot(q,p,'now')+'</svg>'+
      legend('需求','供给')+'<span class="lab-graph-key">'+(x?'虚线与空心点表示变动前':'实心点表示均衡')+'</span>';
  }
  function market(l,x) {
    const {demand:A,supply:S,demandSlope:b,supplySlope:f}=l;
    const num=A+x-S, den=b+f, qNum=S*den+f*num;
    const dir=x>0?'右':'左';
    const eq='需求量 Qd = '+(A+x)+' − '+(b===1?'':b)+'P，供给量 Qs = '+(S?S+' + ':'')+(f===1?'':f)+'P。';
    return {
      plot:graph(A,S,b,f,x,num/den,qNum/den),
      metrics:metric(1,'均衡价格 P', '('+(A+x)+' − '+S+') ÷ ('+b+' + '+f+')', quotient(num,den))+
        metric(2,'均衡数量 Q',S+' + '+f+' × ('+num+'/'+den+')',quotient(qNum,den)),
      conditions:eq+'令 Qd = Qs，价格与数量均非负。',
      insight:x?'价格不变时，需求量'+(x>0?'增加':'减少')+' <b>'+Math.abs(x)+'</b>，需求曲线向'+dir+'平移。供给曲线不变，均衡价格和数量都<strong>'+(x>0?'上升':'下降')+'</strong>。':
        '需求曲线回到原位，供给曲线也未变。实心点所在的交点给出原均衡。'
    };
  }
  function setup(l) {
    if (l.kind==='ratio') {
      const mid=Math.round((l.base+l.current)/2);
      const preset=mid!==l.current&&mid!==l.base?mid:l.current===50?25:50;
      return {draw:ratio,label:'现在的占比',key:'current',unit:'%',preset,action:'试试 '+preset+'%'};
    }
    if (l.kind==='weighted') {
      const preset=l.countA!==l.countB?l.countA:(l.countB===1?3:1);
      return {draw:weighted,label:'乙组人数',key:'countB',unit:' 人',preset,action:preset===l.countA?'人数相同':'试试 '+preset+' 人'};
    }
    return {draw:market,label:'需求平移量',key:'shift',unit:'',preset:l.shift?0:10,action:l.shift?'看原均衡':'右移 10'};
  }
  function contents(l,draw,x) {
    const d=draw(l,x);
    const approx=d.metrics.includes('≈')?' 近似值保留两位小数。':'';
    return {
      board:'<div class="lab-plot">'+d.plot+'</div><div class="lab-results">'+d.metrics+'</div>',
      text:'<div class="lab-assumption">'+d.conditions+approx+'</div><div class="lab-insight">'+d.insight+'</div>'
    };
  }
  const range=(x,min,max)=>(x-min)/(max-min)*100+'%';
  const invalid='<div class="warning">图解参数有误，请核对原资料。</div>';
  function render(l,esc) {
    if (!valid(l)) return invalid;
    const {label,key,unit,draw,action}=setup(l), [min,max]=limits[l.kind][key], value=l[key], val=signed(value)+unit;
    const initial=contents(l,draw,value);
    return '<div class="lab-root" data-kind="'+l.kind+'" data-lab="'+esc(encodeURIComponent(JSON.stringify(l)))+'">'+
      '<div class="lab-card"><div class="lab-board">'+initial.board+'</div><div class="lab-controls">'+
      '<span>'+label+' <b class="lab-readout">'+val+'</b></span>'+
      '<input type="range" aria-label="'+label+'" aria-valuetext="'+val+'" class="lab-slider" min="'+min+'" max="'+max+
      '" step="1" value="'+value+'" style="--lab-position:'+range(value,min,max)+'">'+
      '<button class="lab-preset" type="button">'+action+'</button>'+
      '<button class="lab-reset" type="button" title="恢复初始值" aria-label="恢复初始值">'+
      '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="M4 4v6h6M4 10a8 8 0 1 1 1 7"/></svg></button></div></div>'+
      '<div class="lab-notes" aria-live="polite" aria-atomic="true">'+initial.text+'</div></div>';
  }
  const mounted=new WeakSet();
  function mount(root) {
    const labs=root.matches?.('.lab-root')?[root]:root.querySelectorAll('.lab-root');
    for (const el of labs) {
      if (mounted.has(el)) continue;
      let l;
      try { l=JSON.parse(decodeURIComponent(el.dataset.lab)) } catch { l=null }
      if (!valid(l)) { el.innerHTML=invalid; continue }
      const {key,unit,draw,preset}=setup(l), [min,max]=limits[l.kind][key];
      const get=cls=>el.querySelector('.lab-'+cls), slider=get('slider');
      function update(value) {
        slider.value=value;
        const x=Number(slider.value), val=signed(x)+unit, parts=contents(l,draw,x);
        slider.style.setProperty('--lab-position',range(x,min,max));
        slider.setAttribute('aria-valuetext',val);
        get('readout').textContent=val;
        get('board').innerHTML=parts.board;
        get('notes').innerHTML=parts.text;
      }
      slider.addEventListener('input',()=>update(slider.value));
      get('preset').addEventListener('click',()=>update(preset));
      get('reset').addEventListener('click',()=>update(l[key]));
      if (Number(slider.value)!==l[key]) update(slider.value);
      mounted.add(el);
    }
  }
  return {render,mount};
})();
