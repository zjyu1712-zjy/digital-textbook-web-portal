'use strict';
(() => {
  const integer=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
  function validBasis(obj){
    const m=obj?.matrix;
    return obj?.kind==='basis' && Object.keys(obj).length===2 && Array.isArray(m) && m.length===2 &&
      m.every(row=>Array.isArray(row)&&row.length===2&&row.every(v=>integer(v,-5,5))) &&
      (m[0][0]!==0 || m[1][0]!==0);
  }
  function validSample(obj){
    if(obj?.kind!=='sample' || Object.keys(obj).some(k=>!['kind','values','min','max','index','unit'].includes(k)))return false;
    const {min,max,index,values,unit}=obj;
    return integer(min,-999,999)&&integer(max,-999,999)&&min<max&&Array.isArray(values)&&
      integer(values.length,3,15)&&integer(index,0,values.length-1)&&values.every(v=>integer(v,min,max))&&
      (!('unit' in obj) || (typeof unit==='string'&&/^[a-zA-Z一-鿿]{1,4}$/.test(unit)));
  }
  const number=n=>String(n).replace('-','−');
  const gcd=(a,b)=>b ? gcd(b,a%b) : a;
  function fraction(n,k){
    const g=gcd(Math.abs(n),k);
    return g===k ? number(n/k) : number(n/g)+'/'+(k/g);
  }
  function mean(total,n){
    const cents=Math.floor((200*Math.abs(total)+n)/(2*n));
    return (100*total%n?'≈ ':'')+number((total<0?-cents:cents)/100);
  }
  const line=(x1,y1,x2,y2,klass)=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" class="'+klass+'"/>';
  const dot=(x,y,r,klass)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" class="'+klass+'"/>';
  const label=(x,y,s)=>'<text x="'+x+'" y="'+y+'" text-anchor="middle">'+s+'</text>';
  const metric=(name,exact,value,work,unit='')=>'<div class="q-metric"><b>'+name+'</b><div><strong data-quant="'+
    exact+'">'+value+'</strong>'+unit+'</div><span>'+work+'</span></div>';

  // Columns u and v are adjacent sides. Equal scaling on both axes preserves angles.
  function parallelogram(a,b,c,d,det){
    const xx=[0,a,a+b,b],yy=[0,c,c+d,d];
    const left=Math.min(...xx),right=Math.max(...xx),bottom=Math.min(...yy),top=Math.max(...yy);
    const vertical=Math.abs(a)>=Math.abs(c);
    // A fixed unit square keeps states visually comparable. Pan only at the margins.
    const scale=Math.min(262/(Math.abs(a)+(vertical?Math.abs(b):6)),
                         192/(Math.abs(c)+(vertical?6:Math.abs(d))),37);
    const ox=Math.max(22-left*scale,Math.min(284-right*scale,153-a*scale/2));
    const oy=Math.max(33+top*scale,Math.min(225+bottom*scale,129+c*scale/2));
    const x=v=>ox+v*scale,y=v=>oy-v*scale;
    const points=xx.map((e,i)=>x(e)+','+y(yy[i])).join(' ');
    const grid=[];
    for(let i=-24;i<=24;i++){
      if(i!==0&&x(i)>9&&x(i)<298)grid.push(line(x(i),21,x(i),236,'q-grid'));
      if(i!==0&&y(i)>21&&y(i)<236)grid.push(line(9,y(i),298,y(i),'q-grid'));
    }
    function arrow(dx,dy,klass){
      const length=Math.hypot(dx,dy)*scale;
      if(!length)return dot(x(0),y(0),7,'q-zero');
      const h=Math.min(11,length*.67),p=Math.min(5.2,h*.52);
      return line(x(0),y(0),x(dx),y(dy),klass)+
        '<path class="'+klass+'-head" d="M0 0L-'+h+' '+p+'V-'+p+'Z" transform="translate('+
        x(dx)+' '+y(dy)+') rotate('+Math.atan2(-dy,dx)*180/Math.PI+')"/>';
    }
    return '<svg viewBox="0 0 316 248" aria-hidden="true" class="q-plane">'+grid.join('')+
      (det?'<polygon points="'+points+'" class="q-face"/>':'')+
      line(9,y(0),302,y(0),'q-axis')+line(x(0),236,x(0),20,'q-axis')+
      label(309,y(0)+4,'x')+label(x(0),13,'y')+
      arrow(a,c,'q-u')+arrow(b,d,'q-v')+dot(x(0),y(0),3.2,'q-point')+'</svg>';
  }
  function basis(obj){
    const [[a,b],[c,d]]=obj.matrix;
    const k=Math.max(Math.abs(a),Math.abs(c)),vertical=k===Math.abs(a);
    const axis=vertical?'y':'x',initial=(vertical?d:b)*k;
    // Det changes by exactly one per tick. The zero determinant is always reachable.
    const sign=vertical?Math.sign(a):-Math.sign(c);
    const zero=sign*(vertical?c*b:-a*d);
    const show=t=>fraction(t,k);
    function frame(t){
      const vx=vertical?b:t/k,vy=vertical?t/k:d;
      const col=[number(a),vertical?number(b):show(t),number(c),vertical?show(t):number(d)];
      const det=sign*(t-zero),area=Math.abs(det);
      const matrix='<div class="q-mat-row"><b>矩阵 A</b><div class="q-mat">'+
        col.map((n,i)=>'<span class="'+(i%2?'q-second':'q-first')+'">'+n+'</span>').join('')+'</div></div>';
      const signed=n=>n.startsWith('−')?'('+n+')':n;
      const work=col.map(signed);
      const calc=work[0]+' × '+work[3]+' − '+work[1]+' × '+work[2];
      const legend='<div class="q-key"><span>第一列 u</span><span>第二列 v</span></div>';
      return {
        board:'<div class="q-space">'+parallelogram(a,vx,c,vy,det)+legend+'</div>'+
          '<div class="q-basis-work">'+matrix+'<div class="q-metrics">'+
          metric('行列式',det,number(det),'det A')+metric('面积',area,area,'|det A|')+
          '</div><div class="q-calc">'+calc+' = '+number(det)+'</div></div>',
        note: det===0 ? (vx===0&&vy===0?'第二列是零向量。':'两列向量共线。')+
          '平行四边形退化成线段，行列式和面积都为 <b>0</b>。' :
          '从 u 转向 v，较小的转角为<b>'+(det>0?'逆时针':'顺时针')+'</b>，行列式为'+
          (det>0?'正':'负')+'。平行四边形的面积取绝对值，等于 <strong>'+area+'</strong>。'
      };
    }
    return {frame,initial,min:-6*k,max:6*k,show,label:'第二列的 '+axis+' 坐标',preset:zero,action:'看共线',
      origin:'原第二列为 ('+number(b)+', '+number(d)+')。每格边长为 1，视野可平移。拖动只改变演示矩阵。'};
  }

  // Pack only in the vertical direction so a dot never leaves its true x coordinate.
  function pointPlot(obj,data,total,mid2){
    const span=obj.max-obj.min,px=v=>31+304*(v-obj.min)/span;
    const layers=[],points=[];
    for(const {v,i} of data){
      const x=px(v);
      let row=layers.findIndex(last=>x-last>=15);
      if(row===-1)row=layers.length;
      layers[row]=x;
      points.push({x,row,selected:i===obj.index});
    }
    const base=24+15*Math.max(4,obj.values.length),m=px(total/data.length),median=px(mid2/2);
    const ticks=[obj.min,Math.round(obj.min+span/2),obj.max];
    if(span<2)ticks.splice(1,1);
    return '<svg class="q-plot" viewBox="0 0 366 '+(base+35)+'" aria-hidden="true">'+
      ticks.map(v=>line(px(v),13,px(v),base+5,'q-grid')+label(px(v),base+26,number(v))).join('')+
      line(20,base,346,base,'q-axis')+
      line(m,12,m,base,'q-average')+line(median,12,median,base,'q-med')+
      '<path d="M'+m+' 3l7 7-7 7-7-7z" class="q-mean-mark"/>'+
      '<path d="M'+median+' '+(base-7)+'l7 12h-14Z" class="q-med-mark"/>'+
      points.map(({x,row,selected})=>dot(x,base-16-row*15,6.3,selected?'q-active':'q-fixed')).join('')+'</svg>';
  }
  function sample(obj,esc){
    const {values,index,min,max}=obj,initial=values[index],unit=esc(obj.unit||'');
    const n=values.length,lo=Math.floor((n-1)/2),hi=Math.floor(n/2);
    const ordered=v=>values.map((x,i)=>({i,v:i===index?v:x})).sort((a,b)=>a.v-b.v||a.i-b.i);
    const original=ordered(initial),oldTotal=values.reduce((x,y)=>x+y,0);
    const old2=original[lo].v+original[hi].v;
    function frame(v){
      const data=ordered(v),total=oldTotal+v-initial;
      const a=data[lo].v,b=data[hi].v,mid2=a+b;
      const name=a=>a<0?'('+number(a)+')':number(a);
      const key='<div class="q-key"><span>其余观测</span><span>第 '+(index+1)+' 项</span></div>';
      const sort='<div class="q-sorted"><span>从小到大</span>'+data.map(({i,v},j)=>
        '<b class="'+(i===index?'q-selected ':'')+(j===lo||j===hi?'q-middle':'')+'">'+number(v)+'</b>').join('')+'</div>';
      const medianWork=hi===lo?'第 '+(lo+1)+' 项':'('+name(a)+' + '+name(b)+') ÷ 2';
      const relation=x=>x>0?'上升':x<0?'下降':'不变';
      return {
        board:'<div class="q-space">'+pointPlot(obj,data,total,mid2)+key+'</div><div class="q-data">'+
          '<div class="q-metrics">'+metric('<i>◆</i> 均值',total,mean(total,n),number(total)+' ÷ '+n,unit)+
          metric('<i>▲</i> 中位数',mid2,number(mid2/2),medianWork,unit)+'</div>'+sort+'</div>',
        note:(v===initial?'原样本有 <strong>'+n+' 项</strong>。均值用到每一项。':
          '假设第 '+(index+1)+' 项由 '+number(initial)+' 改为 <b>'+number(v)+'</b>，均值'+relation(v-initial)+
          '，中位数'+relation(mid2-old2)+'。')+
          (lo===hi?'中位数取排序后的第 '+(lo+1)+' 项。':'中位数取排序后第 '+(lo+1)+' 项和第 '+(hi+1)+' 项的平均。')+
          (100*total%n?'均值四舍五入到小数点后两位。':'')
      };
    }
    const preset=initial-min<max-initial?max:min;
    return {frame,initial,min,max,show:v=>number(v)+unit,label:'第 '+(index+1)+' 项',preset,action:'试试 '+number(preset),
      origin:'原样本'+(unit?'（'+unit+'）':'')+'　'+values.map((v,i)=>i===index?'<b>'+number(v)+'</b>':number(v)).join('、')+
        '。图中每个点代表一项，纵向错开以免重叠。拖动仅作假设。'};
  }

  function render(obj,esc){
    const s=obj.kind==='basis'?basis(obj):sample(obj,esc);
    const frame=s.frame(s.initial),val=s.show(s.initial);
    return '<div class="q-frame"><div class="q-board">'+frame.board+'</div><div class="q-actions">'+
      '<span>'+s.label+' <b class="q-readout">'+val+'</b></span>'+
      '<input type="range" class="xp-control" min="'+s.min+'" max="'+s.max+'" value="'+s.initial+
      '" step="1" aria-label="'+s.label+'" aria-valuetext="'+val+'">'+
      '<button class="q-preset" type="button">'+s.action+'</button>'+
      '<button class="xp-reset" type="button">复位</button></div></div>'+
      '<div class="q-original">'+s.origin+'</div>'+
      '<div class="q-note xp-output" aria-live="polite" aria-atomic="true">'+frame.note+'</div>';
  }
  function mount(root,obj,esc){
    const s=obj.kind==='basis'?basis(obj):sample(obj,esc);
    const el=selector=>root.querySelector(selector),control=el('.xp-control');
    function update(t){
      control.value=t;
      const v=Number(control.value),frame=s.frame(v),text=s.show(v);
      control.setAttribute('aria-valuetext',text);
      el('.q-board').innerHTML=frame.board;
      el('.q-readout').textContent=text;
      el('.xp-output').innerHTML=frame.note;
    }
    control.addEventListener('input',()=>update(control.value));
    el('.q-preset').addEventListener('click',()=>update(s.preset));
    el('.xp-reset').addEventListener('click',()=>update(s.initial));
    if(Number(control.value)!==s.initial)update(s.initial);
  }
  DTHExperiments.register('basis',{valid:validBasis,render,mount});
  DTHExperiments.register('sample',{valid:validSample,render,mount});
})();
