/* Supplemental study. Reflection entries never supply grades. */
window.DTHDeepReading=(()=>{
 'use strict';
 const layerLabels={intuition:'直观理解',motivation:'为什么需要',definition:'准确表述',condition:'适用条件',
  reason:'推理依据',apply:'怎样使用',contrast:'别混淆',check:'怎样自检'};
 const relations={requires:'先补基础',application:'后续应用',contrast:'对照辨析',cause:'原因',related:'相关内容'};
 const reversed={requires:'后续应用',application:'回看基础',contrast:'对照辨析',cause:'影响',related:'相关内容'};
 const labels={read:'已阅读',practice:'还需巩固',unclear:'没看懂',mastered:'已掌握',unread:'未学习'};
 const seen=new WeakSet(),questions=new Map(),sections=new Map(),neighbors=new Map(),points=new Map(),trail=[];
 let book,marks=new Map(),returning;
 function setup(course){
  book=course;questions.clear();
  for(const q of course.questions||[])questions.set(q.id,q);
  if(!book.deepReading)return;
  for(const c of book.chapters)for(const s of c.sections){
   sections.set(s.id,{s,c});neighbors.set(s.id,[]);
   const titles=new Map((s.knowledgePoints||book.studyPoints?.[s.id]||[]).map(p=>[p.id,p.title]));
   points.set(s.id,{titles,items:[]});
  }
  for(const item of course.recallItems||[])points.get(item.sectionId)?.items.push(item);
  for(const [id,g] of Object.entries(book.deepReading))for(const edge of g.links||[]){
   const to=edge.sectionId;
   if(!sections.has(id)||!sections.has(to))continue;
   neighbors.get(id).push({sid:to,label:relations[edge.kind],why:edge.why});
   if(!book.deepReading[to]?.links?.some(e=>e.sectionId===id))
    neighbors.get(to).push({sid:id,label:reversed[edge.kind],why:edge.why});
  }
 }
 function syncMarks(states){
  marks=states;
  for(const badge of document.querySelectorAll('[data-deep-state]')){
   const state=marks.get(badge.dataset.deepState)?.state||'unread';
   badge.textContent=labels[state]||labels.unread;
   badge.dataset.level=state;
  }
 }
 function stepDetails(step,i,esc,math,inLesson){
  const attrs=key=>inLesson?' data-why="'+i+'.'+key+'"':'';
  return '<details class="why-step"><summary>'+esc(step.question)+'</summary>'+
   '<div><p'+attrs('reason')+'>'+esc(step.reason)+'</p>'+
   (step.tex?'<div class="deep-math" role="region" tabindex="0" aria-label="推理公式">'+math(step.tex,true)+'</div>':'')+
   '<p class="why-check"><b>试着验证</b> <span'+attrs('check')+'>'+esc(step.check)+'</span></p></div></details>';
 }
 function suggested(q,answers,esc,math,snapshot=null){
  if(!answers||!book?.deepReading||q?.answer?.status!=='ready')return '';
  const current=questions.get(q.id);
  if(!current||current!==q&&DTHMistakes.stable(current)!==DTHMistakes.stable(q))return '';
  if(snapshot&&DTHMistakes.stable(snapshot)!==DTHMistakes.stable(window.DTHParts?.snapshot(current)))return '';
  const parts=DTHGrading.diagnostics(q,answers),rows=new Map(),checks=new Map();
  // Offer only explicitly authored prerequisites, never infer one from a wrong value.
  const revisit=(sid,label)=>{
   const section=sections.get(sid);
   if(!section)return '';
   return '<a class="feedback-example" data-knowledge="'+esc(q.id)+'" href="#focus/'+
    esc(section.c.id)+'/'+esc(sid)+'">'+esc(label+' · '+section.s.title)+' →</a>';
  };
  const prerequisite=sid=>{
   const links=book.deepReading[sid]?.links?.filter(e=>e.kind==='requires'&&sections.has(e.sectionId))||[];
   return links.length===1?'<p>'+revisit(links[0].sectionId,'先补基础')+'</p>':'';
  };
  for(const sid of q.knowledgeIds||[]){
   for(const step of book.deepReading[sid]?.whySteps||[]){
    const m=step.match;
    if(m?.questionId!==q.id)continue;
    const idx=q.parts.findIndex(p=>p.fields.some(f=>f.id===m.fieldId));
    const target=parts[idx]?.fields.find(f=>f.id===m.fieldId);
    if(target?.status!=='incorrect')continue;
    const reply=step.feedback,part=q.parts[idx];
    if(reply?.partId===part.id&&reply.selfCheck&&book.partSolutions?.[q.id]?.[part.id]?.status==='ready'&&!checks.has(target.id)){
     checks.set(target.id,reply.selfCheck);
    }
    const input=answers[m.fieldId];
    const spec=q.grading.kind==='mixed'?q.grading.parts.find(r=>r.partId===parts[idx].id):q.grading;
    const rule=spec?.rules?.find(r=>r.fieldId===m.fieldId);
    if(!rule)continue;
    if(spec.kind==='numeric'){
     if(!DTHGrading.matchesValue(input,rule,m.value))continue;
    }else if(spec.kind!=='choice'||input!==m.value)continue;
    // One cue per field, then sort by the actual question order. The lesson
    // formula might be for a different worked example, so never replay it as
    // this question's result. Read the conclusion from this exact solution.
    if(rows.has(m.fieldId))continue;
    const label=esc(part.label||'第 '+(idx+1)+' 问');
    const title=label+' · '+esc(step.question);
    const chapter=sections.get(sid)?.c.id;
    const link=(text,demo)=>chapter?'<a class="feedback-example" data-knowledge="'+esc(q.id)+'" '+
     (demo?'data-feedback-demo ':'')+'href="#focus/'+esc(chapter)+'/'+esc(sid)+'">'+esc(text)+' →</a>':'';
    const source=book.partSolutions?.[q.id]?.[part.id];
    const end=source?.conclusion,block=q.answer.blocks[end?.block];
    const exact=source?.status==='ready'&&source.blocks.includes(end?.block)&&
     (end?.quote?'<p>'+esc(end.quote)+'</p>':block?.type==='math'?'<div class="deep-math">'+math(block.tex,true)+'</div>':'');
    // One conclusion or display equation may contain every result in
    // the part. Do not try to split it on punctuation or infer ownership.
    const shared=part.fields.length>1||Object.entries(book.partSolutions?.[q.id]||{}).some(
     ([id,r])=>id!==part.id&&r?.conclusion?.block===end?.block&&
      (!end?.quote||!r.conclusion?.quote||end.quote.includes(r.conclusion.quote)));
    const excerpt=!shared&&exact||'';
    const local=reply?.partId===part.id&&exact;
    const body=local?excerpt+'<p>'+esc(reply.reason)+'</p><p class="why-check"><b>试着验证</b> '+
     esc(reply.check)+'</p>'+(reply.exampleTitle?link(reply.exampleTitle,true):''):
     excerpt+'<p class="why-check">参照本问的原始解析核对，再对照课内例子。两处的条件可能不同。</p>'+
     link('回到课内讲解',false);
    rows.set(m.fieldId,{idx,title,part:part.id,field:m.fieldId,shared,body:body+prerequisite(sid)});
   }
  }
  // Group self-checks in one disclosure. Do not infer a cause from an
  // unrecognized value or attach another field's worked error to it.
  const missing=[],incomplete=[],cues=[];
  for(const part of parts){
   if(!['incorrect','invalid-input'].includes(part.status))continue;
   for(const field of part.fields){
    const name=part.label+(part.fields.length>1?' · '+field.label:'');
    if(field.status==='incorrect'){
     if(rows.has(field.id))cues.push(rows.get(field.id));
     else missing.push({id:field.id,name,tip:checks.get(field.id)});
    }else if(['blank','uncertain'].includes(field.status)){
     incomplete.push(part.label+' · '+field.label+(field.status==='blank'?'未填':'格式待核对'));
    }
   }
  }
  if(!cues.length&&!missing.length)return '';
  const review=missing.length&&q.knowledgeIds?.length===1?revisit(q.knowledgeIds[0],'回看本节'):'';
  const check=missing.length?'<details data-feedback-check><summary>自查 · '+
   (missing.length===1?esc(missing[0].name):missing.length+' 项')+'</summary>'+
   missing.map(m=>'<p data-check-field="'+esc(m.id)+'">'+(missing.length>1?'<b>'+esc(m.name)+'</b>　':'')+
    esc(m.tip||'对照题设和原解，找到最早出现差异的一步。遮住答案再试一次。')+'</p>').join('')+review+'</details>':'';
  const notice=incomplete.length?'<small data-feedback-incomplete>'+esc(incomplete.join('、'))+'，仅核对能单独判断的输入。</small>':'';
  return '<div class="why-guide" role="note"><small>可先核对这一步 · AI 辅助</small>'+notice+
    cues.map(({part,field,title,body,shared},i)=>{
     const tip=checks.get(field);
     const hint=tip?'<p class="why-cue" data-first-check="'+esc(field)+'">'+esc(tip)+'</p>':'';
     const open=!i&&cues.length>1&&!shared&&!incomplete.length;
     return hint+'<details class="why-step" data-feedback-part="'+esc(part)+'" data-feedback-field="'+esc(field)+'"'+
      (open?' open':'')+'><summary>'+title+'</summary><div>'+body+'</div></details>';
    }).join('')+check+'</div>';
 }
 function focusExample(root,sid){
  const box=[...root.querySelectorAll('.deep-guide')].find(node=>node.dataset.deepId===sid);
  if(!box)return;
  const widget=box.closest('.lesson')?.querySelector('.experiment,.lab-root');
  const control=widget?.querySelector('input[type=range],button.xp-control')||box.querySelector('[data-deep-option]');
  if(!control)return;
  if(box.contains(control))box.open=true;
  control.focus({preventScroll:true});
  control.scrollIntoView({block:'center',behavior:'instant'});
 }
 function changeCase(c,esc,assist){
  if(!c)return '';
  const text=k=>'<span data-change="'+k+'">'+esc(c[k])+'</span>';
  return '<div class="case-compare"><small>换个条件 · AI 辅助</small><p>'+text('prompt')+'</p>'+
   (assist?DTHReflection.input('prediction'):'')+'<details><summary>先想一想，再核对推理</summary><dl>'+
   [['fixed','保持不变'],['change','只改这一处'],['reason','从这里重想'],['boundary','结论的边界']].map(
    ([k,title])=>'<div><dt>'+title+'</dt><dd>'+text(k)+'</dd></div>').join('')+
   '</dl>'+(assist?DTHReflection.input('correction'):'')+(c.practiceId?'<a class="case-try" href="#question/'+esc(c.practiceId)+'">回到本节练习 →</a>':'')+'</details></div>';
 }
 function why(g,esc,math){
  return g.whySteps?.length?'<div class="why-guide"><small>这一步为什么成立？ · AI 辅助</small>'+
   g.whySteps.map((step,i)=>stepDetails(step,i,esc,math,true)).join('')+'</div>':'';
 }
 function bridge(g,s,esc){
  if(!g.bridge)return '';
  const m=s.teaching?.experiment;
  const parts={intuition:'直观理解',reason:'一步步推',contrast:'换个条件',check:'自己核对'};
  const path=Object.entries(parts).map(([key,name])=>'<div class="explain-row"><b>'+name+
    '</b><p data-explain="'+key+'">'+esc(g.bridge[key])+'</p></div>').join('');
  const rounds=m?.kind==='multiplier'?'<div class="rounds"><label>另设情境 · 边际消费倾向 <output></output>'+
    '<input aria-label="边际消费倾向" type="range" min="0" max="99" step="1" value="'+esc(m.mpc)+'"></label>'+
    '<small>沿用上图的投资变动，单独调整消费倾向。金额单位为亿元，显示值取到百分位。</small>'+
    '<div class="round-bars"></div><p role="status"></p><button type="button">恢复原消费倾向</button></div>':'';
  return '<details class="explain"><summary>'+esc(g.bridge.question)+'</summary>'+
   '<div class="explain-body"><small>AI 辅助讲解 · 固定情境</small>'+path+rounds+'</div></details>';
 }
 function updateRounds(box,x){
  const group=box.querySelector('.rounds');
  if(!group)return;
  const factor=Number(group.querySelector('input').value)/100;
  group.querySelector('output').textContent=factor.toFixed(2);
  const list=group.querySelector('.round-bars');
  list.replaceChildren();
  let sum=0;
  for(let i=0;i<4;i++){
   const amount=x*factor**i;
   sum+=amount;
   const bar=document.createElement('i'),row=document.createElement('div');
   bar.style.width=(x?factor**i*100:0)+'%';
   bar.dataset.direction=x<0?'loss':'gain';
   const span=document.createElement('span');
   span.append(bar);
   row.append('第 '+(i+1)+' 轮',span,String(Number(amount.toFixed(2))));
   list.append(row);
  }
  const total=x/(1-factor);
  group.querySelector('p').textContent='前四轮合计 '+Number(sum.toFixed(2))+'，后续各轮合计 '+
   Number((total-sum).toFixed(2))+'。全部产出变化约为 '+Number(total.toFixed(2))+' 亿元。';
 }
 function render(section,esc,math){
  const sid=section.id;
  if(!book?.deepReading||!Object.hasOwn(book.deepReading,sid)||!sections.has(sid))return '';
  const g=book.deepReading[sid],{c}=sections.get(sid);
  const steps=g.layers.map(l=>'<div class="deep-layer" data-topic="'+esc(l.kind)+'"><b>'+layerLabels[l.kind]+
    '</b><div><span class="deep-text">'+esc(l.text)+'</span>'+(l.tex?'<div class="deep-math" tabindex="0" role="region" aria-label="推导公式">'+math(l.tex,true)+'</div>':'')+'</div></div>').join('');
  const kind=g.explore?.kind;
  const badgeText=section.teaching?.experiment?.kind==='evidence'?'找依据':kind?'跟着算':'想一想';
  const controls=kind==='missingMean'?'<div class="deep-switch" role="group" aria-label="末行的记录">'+
    '<button type="button" data-deep-option="missing" aria-pressed="true">末行空白</button>'+
    '<button type="button" data-deep-option="zero" aria-pressed="false">测到有效零</button></div>'+
    '<div class="deep-plot" aria-label="有效观测与均值"></div>':'';
  const detail=kind?'<div class="deep-live"><small>当前实验 · 随操作更新</small>'+controls+'<div class="deep-result" role="status" aria-atomic="true"></div><ol class="deep-steps"></ol></div>':'';
  const badge=id=>'<small data-deep-state="'+esc(id)+'"></small>';
  const routes=neighbors.get(sid).map(n=>{
   const target=sections.get(n.sid);
   return '<div class="deep-edge"><span>'+n.label+'</span><div><a data-deep-sid="'+esc(n.sid)+'" href="#focus/'+
     esc(target.c.id)+'/'+esc(n.sid)+'">'+esc(target.s.title)+' ↗</a>'+badge(n.sid)+'<div>'+esc(n.why)+'</div></div></div>';
  }).join('');
  const local=points.get(sid);
  const review=local.items.map((item,i)=>'<a href="#recall/'+esc(c.id)+'/'+esc(sid)+'/'+esc(item.id)+'/!new">'+
    esc(local.titles.get(item.pointId)||'回忆')+' · 第 '+(i+1)+' 问 →</a>').join('')||
    '<a href="#recall/'+esc(c.id)+'/'+esc(sid)+'/!new">不看讲解，自己回想 →</a>';
  const sources=g.sourceRefs.map(r=>esc(r.locator)).join('、');
  return '<details class="deep-guide" data-deep-id="'+esc(sid)+'"><summary><b>'+badgeText+
   '</b>'+esc(g.title)+'</summary><div class="deep-content">'+bridge(g,section,esc)+why(g,esc,math)+changeCase(g.changeCase,esc,g.support)+DTHReflection.panel(g,esc)+detail+DTHCoach.panel(g.coach,esc,!!kind)+'<div class="deep-layers">'+steps+
   '</div><div class="deep-route"><div class="deep-here">当前小节 · '+esc(section.title)+badge(sid)+'</div>'+
   routes+'<div class="deep-test">'+review+'</div></div><small class="deep-foot">'+
   (g.origin==='ai'?'AI 辅助讲解':'据本节资料改编')+' · '+sources+'</small></div></details>';
 }

 // Fractions preserve the exact coordinate when the slider advances in thirds.
 const frac=(n,d)=>n%d===0?String(n/d):n+'/'+d;
 const approx=(n,d)=>n*100%d?'≈ '+(Math.sign(n)*Math.round(Math.abs(n)*100/d)/100):String(n/d);
 function derive(obj,x){
  if(obj.kind==='basis'){
   const [[a,b],[c,d]]=obj.matrix,k=Math.max(Math.abs(a),Math.abs(c)),vertical=k===Math.abs(a);
   const vx=vertical?b*k:x,vy=vertical?x:d,det=(a*vy-c*vx)/k;
   return ['行列式 '+det+'　面积 '+Math.abs(det),
    '把第一列 ('+a+', '+c+') 逆时针转 90°，得到法向量 ('+(-c)+', '+a+')。旋转前后长度相同。',
    '与第二列作点积，('+(-c)+') × ('+frac(vx,k)+') + ('+a+') × ('+frac(vy,k)+') = '+det+'。这个值等于底长乘有向高。',
    det?'取绝对值得面积 '+Math.abs(det)+'。从第一列到第二列的较小转角是'+(det>0?'逆':'顺')+'时针。':'有向高为零，两列线性相关，矩阵不可逆。'];
  }
  if(obj.kind==='ledger'){
   const c=obj.cases[x];
   const end=(name,delta)=>{
    const a=obj.accounts.find(v=>v.name===name),start=a.side==='debit'?a.opening:-a.opening;
    const v=start+delta;
    return name+'　'+start+(delta<0?' − ':' + ')+Math.abs(delta)+' = '+v+' 元'+(v?'（'+(v>0?'借':'贷')+'方余额）':'（结清）');
   };
   return [c.label+' · 借贷各 '+c.amount+' 元',c.event+' '+c.why,
     '以借为正、贷为负。'+end(c.debit,c.amount),'另一方对应核对。'+end(c.credit,-c.amount)];
  }
  if(obj.kind==='evidence'){
   const f=obj.fragments[x];
   return ['第 '+(x+1)+' 段 · '+f.principle,'先找事实。'+f.text,'给出推理。'+f.reason,'说明限度。'+f.limit];
  }
  if(obj.kind==='multiplier'){
   const den=100-obj.mpc,a=obj.consumption+obj.investment+x;
   return ['均衡产出 Y 为 '+approx(a*100,den),
    '投资调整到 '+(obj.investment+x)+'，自主支出为 '+obj.consumption+' + '+(obj.investment+x)+' = '+a+'。',
    '交点满足 E = Y。把 '+obj.mpc/100+'Y 移到等式左边，得到 '+den/100+'Y = '+a+'。',
    '两边除以 '+den/100+'，得到当前均衡。和原均衡相比，产出变化量为 '+x+' ÷ '+den/100+'，结果为 '+approx(x*100,den)+'。'];
  }
  if(obj.kind==='sample'){
   const values=obj.values.slice(),n=values.length;
   values[obj.index]=x;values.sort((a,b)=>a-b);
   const total=values.reduce((a,b)=>a+b,0),lo=values[Math.floor((n-1)/2)],hi=values[Math.floor(n/2)];
   return ['均值 '+approx(total,n)+'　中位数 '+(lo+hi)/2+(obj.unit||''),
    '重新排序得到 '+values.join('、')+'。相等的观测各占一个位置。',
    '总和 '+total+' 除以 '+n+'，得到 '+approx(total,n)+(obj.unit||'')+'。',
    n%2?'第 '+((n+1)/2)+' 个数位于正中，取 '+lo+'。':'取中间两个数的平均，('+lo+' + '+hi+') ÷ 2 = '+(lo+hi)/2+'。'];
  }
  if(obj.kind==='ratio'){
   const b=obj.base,d=x-b;
   return ['变化 '+d+' 个百分点　相对变化'+(b?' '+approx(d*100,b)+'%':'无定义'),
    '统一成每百份来比较。起点 '+b+' 份，当前 '+x+' 份。',
    '直接相减得到 '+x+' − '+b+' = '+d+'，单位是百分点。',
    b?'用起点作分母。('+d+' ÷ '+b+') × 100% 得 '+approx(d*100,b)+'%。':'起点为零，不能计算相对于起点的增长率。'];
  }
  if(obj.kind==='weighted'){
   const a=obj.countA,n=a+x,total=a*obj.meanA+x*obj.meanB;
   return ['合并均值 '+approx(total,n)+obj.unit,
    '甲组合计 '+a+' × '+obj.meanA+' = '+a*obj.meanA+'，乙组合计 '+x+' × '+obj.meanB+' = '+x*obj.meanB+'。',
    '总和 '+total+' 由 '+n+' 人分摊。乙组权重为 '+x+'/'+n+'。',
    '合并计算为 '+total+' ÷ '+n+'，结果为 '+approx(total,n)+obj.unit+'。'];
  }
  if(obj.kind==='market'){
   const a=obj.demand+x,s=obj.supply,b=obj.demandSlope,f=obj.supplySlope;
   return ['均衡价格 '+approx(a-s,b+f)+'　数量 '+approx(s*b+a*f,b+f),
    '需求量 '+a+' − '+b+'P 与供给量 '+s+' + '+f+'P 在交点相等。',
    '把含 P 的项放到一起，得到 '+(b+f)+'P = '+(a-s)+'。',
    '将未舍入的价格代入供给式，得到 '+approx(s*b+a*f,b+f)+'。'];
  }
  return ['请核对本节演示参数。'];
 }

 function mean(input,include,plot){
  const xs=input.values,sum=xs.reduce((a,b)=>a+b,0),n=xs.length+Number(include),unit=input.unit;
  const ratio=100/Math.max(1,...xs);
  plot.replaceChildren();
  for(const [i,v] of [...xs,include?0:null].entries()){
   const row=document.createElement('div'),bar=document.createElement('span'),label=document.createElement('span');
   const line=document.createElement('i');
   label.textContent='第 '+(i+1)+' 项';
   bar.className='deep-meter';
   bar.style.setProperty('--mean',String(sum*ratio/n)+'%');
   line.style.width=String(v*ratio)+'%';
   bar.append(line);
   row.append(label,bar,document.createTextNode(v===null?'空白':String(v)));
   plot.append(row);
  }
  return ['均值 '+approx(sum,n)+unit+'　·　有效次数 '+n,
    include?'最后一次测得 0，计入一次观测。':'空白行没有读数，暂不计入。',
    '总和 '+xs.join(' + ')+(include?' + 0':'')+' = '+sum+unit+'。',
    '把总和分给 '+n+' 次观测。'+sum+' ÷ '+n+' 得 '+approx(sum,n)+unit+'，图中竖线标出均值。'];
 }
 function mount(root){
  if(!book?.deepReading)return;
  const here=location.hash.slice(1);
  if(trail.length&&trail.at(-1).to!==here)trail.length=0;
  if(trail.length){
   const back=document.createElement('button');
   back.type='button';back.className='deep-back';back.textContent='← 返回刚才的讲解';
   back.onclick=async()=>{
    if(!trail.length||back.disabled)return;
    back.disabled=true;
    returning=trail.pop();
    try{await DTH.go(returning.from,false,{anchor:returning.anchor})}
    finally{returning=null}
   };
   // Outside the question content so the return button can never shift source indices.
   if(root.querySelector('#question-content'))root.prepend(back);
   else root.querySelector('.lesson')?.prepend(back);
  }
  for(const box of root.querySelectorAll('.deep-guide')){
   if(seen.has(box))continue;
   seen.add(box);
   DTHCoach.mount(box,book.deepReading[box.dataset.deepId].coach);
   const sid=box.dataset.deepId,g=book.deepReading[sid],source=sections.get(sid).s;
   if(g.support)DTHReflection.mount(box,book,sid,g,returning?.sid===sid?returning:null);
   const scope=box.closest('.lesson'),widget=scope?.querySelector('.experiment,.lab-root');
   const slider=widget?.querySelector('input[type=range]');
   const choices=widget?[...widget.querySelectorAll('button.xp-control')]:[];
   const options=[...box.querySelectorAll('[data-deep-option]')];
   const selected=()=>slider?Number(slider.value):choices.length?choices.findIndex(v=>v.getAttribute('aria-pressed')==='true'):
       Number(options[1]?.getAttribute('aria-pressed')==='true');
   const compare=box.querySelector('.coach'),path=compare?.querySelector('.coach-path');
   const trial=compare?[...compare.querySelectorAll('[data-compare]')]:[];
   const apply=n=>{
    if(slider){slider.value=n;slider.dispatchEvent(new Event('input',{bubbles:true}))}
    else (choices[n]||options[n])?.click();
   };
   const live=box.querySelector('.deep-live');
   const experiment=source.teaching?.experiment||source.teaching?.lab;
   const matrix=experiment?.kind==='basis'?experiment.matrix:null;
   const tick=matrix?Math.max(Math.abs(matrix[0][0]),Math.abs(matrix[1][0])):1;
   const target=g.coach?.demoValue;
   const linked=Number.isInteger(target)&&live&&(slider||choices.length||options.length);
   let compareMode=false,match,check;
   const refresh=()=>{
    if(!g.explore)return;
    if(g.explore.kind==='linked'&&(!widget||(!slider&&selected()<0))){
     box.querySelector('.deep-result').textContent='演示参数需要核对，完整讲解保留在下方。';
     return;
    }
    const x=selected(),values=g.explore.kind==='missingMean'?mean(g.explore,x,box.querySelector('.deep-plot')):
      derive(source.teaching.experiment||source.teaching.lab,x);
    if(experiment?.kind==='multiplier')updateRounds(box,x);
    if(match){
     const same=x===target*tick;
     match.textContent=compareMode?'选一个判断，再用实验验证':same?'实验已与题设一致':'题设固定，当前实验条件不同';
     check.textContent=compareMode?'直接看实验':same?'查看实验 ↑':'把题设应用到实验 ↑';
    }
    box.querySelector('.deep-result').textContent=values[0];
    box.querySelector('.deep-steps').replaceChildren(...values.slice(1).map(text=>{
     const step=document.createElement('li');step.textContent=text;return step;
    }));
   };
   const insight=box.querySelector('.explain'),propensity=box.querySelector('.rounds input');
   if(propensity){
    propensity.oninput=refresh;
    box.querySelector('.rounds button').onclick=()=>{propensity.value=experiment.mpc;refresh()};
   }
   options.forEach(b=>b.onclick=()=>{
    options.forEach(t=>t.setAttribute('aria-pressed',String(t===b)));refresh();
   });
   if(g.explore?.kind==='linked'){
    widget?.addEventListener('input',refresh);
    widget?.addEventListener('click',e=>{if(e.target.closest('button'))refresh()});
   }
   if(linked){
    const origin=widget||box,hero=widget||live;
    match=compare.querySelector('.coach-scenario');
    const start=document.createElement('button');
    start.type='button';start.className='coach-first';
    start.textContent='遮住实验，先猜一猜';
    origin.before(start);
    check=document.createElement('button');
    check.type='button';check.className='coach-apply';
    compare.querySelector('.coach-reason').after(check);
    const hideResult=hide=>{
     compareMode=hide;
     start.hidden=hide;
     live.hidden=hide;
     if(insight)insight.hidden=hide;
     const help=box.querySelector('.why-guide');
     if(help)help.hidden=hide;
     const variation=box.querySelector('.case-compare');
     if(variation)variation.hidden=hide;
     const support=box.querySelector('.reflection');if(support)support.hidden=hide;
     if(widget)widget.hidden=hide;
    };
    const verify=(jump)=>{
     hideResult(false);
     apply(target*tick);
     refresh();
     if(jump)hero.scrollIntoView({block:'center',behavior:'instant'});
    };
    start.onclick=()=>{
     path.open=false;
     for(const b of trial)b.setAttribute('aria-pressed','false');
     compare.querySelector('.coach-reason').hidden=true;
     hideResult(true);box.open=true;refresh();
     compare.scrollIntoView({block:'center',behavior:'instant'});
     trial[0].focus({preventScroll:true});
    };
    check.onclick=()=>verify(true);
    for(const b of trial)b.addEventListener('click',()=>{
     if(compareMode){
      verify(false);
      compare.scrollIntoView({block:'center',behavior:'instant'});
     }
    });
    box.addEventListener('toggle',()=>{
     if(!box.open&&compareMode){hideResult(false);refresh()}
    });
   }
   if(returning?.sid===sid){
    box.open=true;
    if(insight)insight.open=!!returning.insight;
    const review=box.querySelector('.case-compare details');
    if(review)review.open=!!returning.change;
    box.querySelectorAll('.why-step').forEach((el,i)=>el.open=!!returning.steps?.[i]);
    if(propensity&&returning.mpc!==undefined)propensity.value=returning.mpc;
    apply(returning.selected);
    if(path)path.open=returning.open;
    trial[returning.answer]?.click();
   }
   refresh();
   // The trail is local to this tab and never supplies a mastery event.
   box.addEventListener('click',ev=>{
    const link=ev.target.closest('a[data-deep-sid],a.coach-try,a.case-try,a.support-try,.point-practice a');
    if(!link)return;
    trail.push({from:here,to:link.hash.slice(1),anchor:DTHStudy.capture(),sid,selected:selected(),
      support:!!box.querySelector('.study-support[open]'),solution:!!box.querySelector('.support-solution[open]'),
      change:!!box.querySelector('.case-compare details[open]'),steps:Array.from(box.querySelectorAll('.why-step'),el=>el.open),open:!!path?.open,insight:!!insight?.open,mpc:propensity?.value,answer:trial.findIndex(b=>b.getAttribute('aria-pressed')==='true')});
    if(trail.length>24)trail.shift();
   });
  }
  syncMarks(marks);
 }
 return {setup,render,mount,syncMarks,suggested,focusExample};
})();
