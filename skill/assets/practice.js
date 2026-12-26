/* Optional work beside a source problem. Never mutate that problem, its grading
   rules, or its submitted snapshots. Every action goes through the training log. */
window.DTHPractice=(()=>{
 'use strict';
 const names={steps:'分步练习',hint:'原题提示',variant:'变式训练',cause:'错因复盘'};
 const kinds={condition:'条件',number:'数值',reverse:'逆向',context:'情境',combined:'综合'};
 const ratings=['掌握','部分掌握','需重学'];
 const reasons=new Map([
  ['概念混淆',['对照定义，写出两个概念的区别，再试着说明这道题属于哪一种。','source']],
  ['忽略条件',['先圈出会影响结论的条件，试着说明少了这个条件会怎样。','condition']],
  ['方法选择',['比较已知量和目标量。哪个条件支持你选择的方法？','reverse']],
  ['公式记忆',['遮住解析，写出公式和成立条件，再与章节原文核对。','source']],
  ['推导步骤',['从第一个拿不准的步骤重新写起，并解释这一步的依据。','steps']],
  ['计算出错',['先估计数量级，分步核对符号、小数点和单位。','number']],
  ['审题偏差',['分开写下“已知条件”和“要求什么”，再比较两道题的差异。','context']],
  ['表达不完整',['按小问列出结论、证据和适用范围，再核对漏掉的部分。','steps']],
  ['公式选择',['先对照适用条件、量纲和目标量，再比较公式之间的差别。','condition']],
  ['图表理解',['重新标出坐标、单位和读数范围，再把图表信息写成条件。','context']],
  ['依赖提示',['先遮住答案，独立写出第一步及理由。完成后再做一次无提示检测。','source']],
  ['暂不确定',['保留你的疑问。先对照讲解，再决定是否需要重新练习。','source']]
 ]);
 const text=v=>typeof v==='string'?v:'';
 const count=(n,max)=>Number.isSafeInteger(n)&&n>0?Math.min(max,n):0;
 const ai='AI生成参考答案，非官方答案，请结合教材与课程要求核对。';
 const errors=new Map();
 let queue=Promise.resolve(),pending=0;
 function enqueue(fn){
  pending++;
  const task=queue.then(fn).finally(()=>pending--);
  queue=task.catch(()=>{});
  return task;
 }
 async function flush(){while(pending)await queue}
 function itemState(spec,old={}){
  const visible=['correct','incorrect','self','shown'].includes(old?.status)&&old?.revealed===true;
  return {
   id:spec.id,prompt:spec.prompt||'',input:text(old?.input),hints:count(old?.hints,spec.hints?.length||0),
   revealed:visible,status:visible?old.status:'draft',rating:visible&&ratings.includes(old.rating)?old.rating:'',
   helpAttempt:text(old?.helpAttempt),...(spec.pointId?{pointId:spec.pointId}:{}),
   ...(spec.kind?{kind:spec.kind,change:spec.change,method:spec.method}:{}),
   ...(visible?{reason:spec.reason||''}:{})
  };
 }
 function grade(spec,value){
  if(!value.trim())return {error:'先试着写下思路，或直接查看参考。'};
  if(!Number.isFinite(spec.expected))return {status:'self'};
  // Use the same precision and input checks as the question bank.
  const result=DTHGrading.grade({answer:{status:'ready',provenance:'ai'},
   grading:{kind:'numeric',rules:[{fieldId:'value',expected:spec.expected}],rationale:'按本次训练核对的数值'},
   parts:[{fields:[{id:'value',kind:'number'}]}]}, {value:value.replace(/−/g,'-')});
  return ['correct','incorrect'].includes(result.status)?{status:result.status}:
   {error:result.errors?.[0]?.message||'此输入无法可靠判定，请先核对数值格式。'};
 }
 // A transient return link is attached to this visit only. Training still uses
 // the same versioned activity records. Entering a step never submits an answer.
 let mounted=null;
 async function revisit(ctx,q,path){
  const {action,id,run,index,back}=path;
  if(!['steps','variant'].includes(action)||!Number.isSafeInteger(index)||index<0||
     !/^[0-9a-f-]{36}$/.test(run)||back!=='quiz/'+run+'/'+index)return;
  const list=ctx.course.active?.questions?.[q.id]?.[action==='steps'?'steps':'variants']||[];
  const pos=list.findIndex(row=>row.id===id);
  if(pos<0)return;
  await ctx.go('question/'+q.id,false,{atStart:true});
  if(mounted?.live()&&mounted.q.id===q.id)await mounted.openAt(action,pos,back,index);
 }
 function mount(ctx){
  mounted=null;
  const {course,D,store,main,esc,math,q,entry,seq,isCurrent,canWrite,notice,link}=ctx;
  const form=main.querySelector('#answer-form');
  if(!form||!isCurrent(seq))return;
  const cfg=course.active?.questions?.[q.id]||{};
  const {hints=[],steps=[],variants=[]}=cfg;
  const tabs=Object.keys(names).filter(k=>({steps:steps.length,hint:hints.length,variant:variants.length,cause:true})[k]);
  // Only explicit material links qualify. Do not infer a point from a part's position.
  const sources=[],topics=new Map();
  for(const c of course.chapters)for(const section of c.sections){
   if(!q.knowledgeIds?.includes(section.id))continue;
   const source={chapter:c.id,section:section.id,title:section.title};
   sources.push(source);
   for(const point of section.knowledgePoints||course.studyPoints?.[section.id]||[]){
    if(point.questionIds?.includes(q.id))topics.set(point.id,{...source,point:point.id,title:point.title});
   }
  }
  const targets=new Map();
  if(q.parts.length>1)for(const part of q.parts){
   const point=topics.get(cfg.parts?.[part.id]);
   targets.set(part.id,{...point,partId:part.id,label:(part.label||part.id)+(point?' · '+point.title:'')});
  }
  // Include points without mapped parts, and disambiguate several linked sections.
  for(const t of topics.values())if(![...targets.values()].some(v=>v.point===t.point)){
   targets.set('point/'+t.point,{...t,label:t.title});
  }
  if(sources.length>1)for(const t of sources)targets.set('section/'+t.section,{...t,label:t.title});
  function targetData(token){
   const target=targets.get(token);
   return {targetKey:target?token:'',partId:target?.partId||'',pointId:target?.point||'',
    sectionId:target?.section||'',targetLabel:target?.label||''};
  }
  const rich=value=>text(value).split(/(\$[^$\n]+\$)/g).map((s,i)=>i%2?math(s.slice(1,-1),false):esc(s)).join('');
  const label=q.number+' · '+q.title;
  const box=document.createElement('details');
  box.id='practice';
  box.innerHTML='<summary><span>'+(tabs.length===1?'记录错因':'试着练一练')+'</span>'+
   (tabs.length>1?'<small>'+tabs.map(t=>({steps:'分步',hint:'提示',variant:'变式',cause:'错因'})[t]).join(' · ')+'</small>':'')+'</summary>'+
   '<div class="pr-body"><div class="pr-panel"></div><p class="pr-state" role="status" aria-live="polite"></p></div>';
  form.after(box);
  const panel=box.querySelector('.pr-panel'),message=box.querySelector('.pr-state');
  let choosing=false;
  let tab=tabs[0],variant=0,state=null,busy=false,opened=false,causeAttempt='',recent=[];
  const cache=new Map(),unmasked=new WeakSet();
  const version=course.activeVersions?.[q.id]||cfg.version||D.activeVersion?.(q)||q.version+'|'+q.answer.version;
  const live=()=>box.isConnected&&isCurrent(seq)&&!entry.retrying;
  const defaultKey=()=>{
   const key={kind:tab,id:tab==='variant'?variants[variant].id:tab,scope:'question',version,target:q.id};
   if(tab==='hint'||tab==='cause')key.attempt=tab==='cause'&&causeAttempt||entry.draft.id;
   return key;
  };
  const selected=()=>tab==='steps'?state.data.items[state.data.index]:state.data;
  const spec=()=>tab==='steps'?steps[state.data.index]:variants[variant];
  function status(msg='',failure=false){
   message.classList.toggle('pr-failed',failure||!canWrite());
   message.textContent=!canWrite()&&!failure?'存储不可用 · 仅供临时练习，关闭后无法恢复。':msg;
  }
  function restore(key,latest){
   const old=latest?.data||{},data={questionLabel:label,attempt:key.attempt||text(old.attempt)||entry.draft.id};
   if(tab==='steps'){
    const prev=new Map((Array.isArray(old.items)?old.items:[]).map(r=>[r?.id,r]));
    data.index=count(old.index,steps.length-1);
    data.items=steps.map(s=>itemState(s,prev.get(s.id)));
    data.itemId=data.items[data.index].id;
   }else if(tab==='variant')Object.assign(data,itemState(variants[variant],old));
   else if(tab==='hint')data.hints=count(old.hints,hints.length);
   else{
    data.cause=reasons.has(old.cause)?old.cause:'';
    data.detail=text(old.detail);
    Object.assign(data,targetData(text(old.targetKey)));
   }
   return {data,key,latest};
  }
  async function load(){
   const key=defaultKey(),token=JSON.stringify(key);
   if(!cache.has(token))cache.set(token,restore(key,D.db?await store.load(key):null));
   state=cache.get(token);
  }
  function save(action){
   const st=state;
   const data=structuredClone(st.data);
   // Collapse only queued keystrokes. Hints, reveals, submissions and resets stay independent.
   st.lastDraft=action==='draft'?data:null;
   data.afterSubmission=!!entry.submitted||!!st.key.attempt&&st.key.attempt!==entry.draft.id;
   if(tab==='steps')data.itemId=data.items[data.index].id;
   // Keep the source attempt link even if a user requests help before typing.
   const aid=tab==='hint'||tab==='cause'||tab==='steps'&&['hint','reveal','submit'].includes(action);
   const bind=aid&&(!st.key.attempt||st.key.attempt===entry.draft.id);
   const origin=entry.draft.id;
   if(action==='hint')data.hint=tab==='hint'?hints[data.hints-1]:spec().hints[selected().hints-1];
   status('正在保存…');
   return enqueue(async()=>{
    if(action==='draft'&&st.lastDraft&&st.lastDraft!==data)return true;
    if(!canWrite())throw Error('本机无法写入。');
    if(bind&&!entry.submitted&&!entry.draft.rev)await ctx.ensureDraft();
    const attempt=bind?entry.draft.id:st.key.attempt||origin;
    if(bind&&st.key.attempt&&st.key.attempt!==attempt)throw Error('原题草稿已切换，请重新打开本题。');
    data.attempt=attempt;
    const latest=await store.save(st.key,data,action,st.latest);
    st.latest=latest;
    st.data.attempt=data.attempt;
    errors.delete(st);
    if(live()&&state===st&&pending===1)status('已保存');
    return true;
   }).catch(e=>{
    errors.set(st,{key:st.key,data,action,error:e.message});
    if(live()&&state===st)status('训练未保存，先保留输入。'+e.message,true);
    else notice('训练未保存。'+e.message);
    return false;
   });
  }
  function button(key,title,cls='',attr=''){
   return '<button type="button" data-pr="'+key+'" class="'+cls+'" '+attr+'>'+esc(title)+'</button>';
  }
  function hintRows(material,n){
   return material.slice(0,n).map((v,i)=>'<div class="pr-hint"><b>提示 '+(i+1)+'</b> '+rich(v)+'</div>').join('');
  }
  function moreHint(list,n){
   if(!list||n>=list.length)return '';
   return button('hint',n?'下一条提示':'给我提示','pr-soft');
  }
  function original(){
   const n=state.data.hints;
   return '<div class="pr-eyeline">AI 辅助提示 · 已看 '+n+' / '+hints.length+' 条</div>'+
    (n?hintRows(hints,n):'<p>先整理已知条件。遇到困难时，可以一次只看一条提示。</p>')+
    '<div class="pr-row">'+moreHint(hints,n)+button('back','回到作答')+'</div>';
  }
  function worked(s,item){
   const n=item.hints;
   if(!item.revealed){
    const numeric=Number.isFinite(s.expected);
    return '<label class="pr-input"><span>'+ (numeric?'填一个数值':'写下你的思路')+'</span>'+
      '<textarea rows="'+(numeric?1:3)+'" maxlength="12000" data-pr-input '+(numeric&&s.expected>=0?'inputmode="decimal" ':'')+'placeholder="'+
      (numeric?'只填数字，不带单位':'可以写步骤、依据或暂时的想法')+'">'+esc(item.input)+'</textarea></label>'+
      hintRows(s.hints||[],n)+'<div class="pr-row">'+button('verify',tab==='steps'?'核对这一步':'核对变式','pr-primary')+
      moreHint(s.hints,n)+button('reveal','直接看参考')+'</div>';
   }
   const title={self:'对照思路 · 请自评',shown:'直接查看 · 未提交',correct:'符合参考值',incorrect:'与参考值不同'}[item.status];
   const showRating=item.status==='self'||item.status==='shown';
   return '<div class="pr-result" data-status="'+item.status+'">'+
    '<strong>'+title+'</strong>'+(n?' <small>已用 '+n+' 条提示</small>':'')+
    (item.input?'<p class="pr-response">我的思路　'+esc(item.input)+'</p>':'')+
    '<p>'+rich(s.reason)+'</p>'+(tab==='variant'?'<p><b>方法对照</b>　'+rich(s.method)+'</p>':'')+
    '<small>'+ai+'</small></div>'+
    (showRating?'<div class="pr-row pr-rating" role="group" aria-label="本次训练自评">'+
     ratings.map(v=>button('rate',v,'','data-rating="'+v+'" aria-pressed="'+(item.rating===v)+'"')).join('')+'</div>':'')+
    '<div class="pr-row">'+(tab==='steps'&&state.data.index<steps.length-1?button('next','下一步 →','pr-primary'):
     tab==='steps'&&variants.length?button('target','试试变式','pr-primary','data-pr-target="variant"'):button('back','回到作答','pr-primary'))+
     button('retry',tab==='steps'?'重练本步':'再练一次')+button('target','分析错因','','data-pr-target="cause"')+'</div>';
  }
  function stepsView(masked){
   const data=state.data,s=spec();
   return '<div class="pr-eyeline">AI 分步练习 · 第 '+(data.index+1)+' / '+steps.length+' 步</div>'+
    '<div class="pr-trail" role="group" aria-label="选择解题步骤">'+steps.map((t,i)=>
     button('step',i+1,'','data-index="'+i+'" aria-pressed="'+(i===data.index)+'" aria-label="第 '+(i+1)+' 步" data-state="'+data.items[i].status+'"')).join('')+
    '</div><p class="pr-prompt">'+rich(s.prompt)+'</p>'+(masked?previousResult():worked(s,selected()));
  }
  function variantView(masked){
   if(choosing)return '<div class="pr-eyeline">其他变式 · 请选择练习类型</div><div class="pr-row">'+
    variants.map((v,i)=>button('variant',(i+1)+' · '+kinds[v.kind]+(topics.has(v.pointId)?' · '+topics.get(v.pointId).title:''),'','data-index="'+i+'"')).join('')+'</div>';
   const s=spec(),linked=course.questions.find(v=>v.id===s.questionId);
   let html='<div class="pr-eyeline">'+(linked?'关联题库':'AI 自编辅助题')+' · '+kinds[s.kind]+'变式</div>';
   if(variants.length>1)html+='<div class="pr-row" role="group" aria-label="选择变式">'+
    variants.map((v,i)=>button('variant',(i+1)+' · '+kinds[v.kind],'','data-index="'+i+'" aria-pressed="'+(i===variant)+'"')).join('')+'</div>';
   html+='<p class="pr-diff">与本题相比　'+rich(s.change)+'</p>';
   if(linked){
    const origin={textbook_example:'教材例题',textbook_exercise:'教材原题',exam:'试卷题',teacher_exercise:'课件练习',auxiliary_exercise:'辅助资料题',ai_supplement:'AI 自编辅助题'}[linked.origin];
    return html+'<p class="pr-prompt">'+esc(linked.number)+'　'+esc(linked.title)+'</p>'+
     '<small>'+esc(origin)+' · 保留题干与全部小问</small><div class="pr-row">'+link('question/'+linked.id,'打开关联题','class="pr-linked"')+
     (masked?button('resume','比较方法'):selected().revealed?'':button('reveal','比较方法'))+'</div>'+
     (!masked&&selected().revealed?'<div class="pr-result"><strong>AI 方法对照</strong><p>'+rich(s.method)+'</p></div>':'');
   }
   return html+'<p class="pr-prompt">'+rich(s.prompt)+'</p>'+(masked?previousResult():worked(s,selected()));
  }
  function recommendation(){
   const [suggestion,want]=reasons.get(state.data.cause);
   const target=targets.get(state.data.targetKey),point=target?.point;
   const source=target?.section?target:sources.length===1?sources[0]:null;
   const exact=unit=>!target||(point?unit.pointId===point:target.partId?false:topics.get(unit.pointId)?.section===target.section);
   const variantIndex=variants.findIndex(v=>v.kind===want&&exact(v));
   const matching=steps.map((step,i)=>exact(step)?i:-1).filter(i=>i>=0);
   const unavailable=Object.hasOwn(kinds,want)&&variantIndex<0;
   const stepLinks=matching.length?matching.map(i=>button('target',matching.length===1?'分步核对':'第 '+(i+1)+' 步','',
    'data-pr-target="steps" data-index="'+i+'"')).join(''):'';
   const toSource=t=>link('chapter/'+t.chapter+'/'+t.section,'复习原文'+(sources.length>1?' · '+t.title:''),'class="pr-linked" data-knowledge="'+esc(q.id)+'"');
   const sourceLinks=source?toSource(source):sources.map(toSource).join('');
   const next=variantIndex>=0?button('target','练一道'+kinds[want]+'变式','pr-primary','data-pr-target="variant" data-index="'+variantIndex+'"'):
    want==='source'?sourceLinks||stepLinks:stepLinks||sourceLinks;
   const gap=unavailable?'没有匹配的'+kinds[want]+'变式。':want==='steps'&&!stepLinks?'没有匹配的分步练习。':'';
   return '<div class="pr-result"><strong>建议这样补练</strong>'+(target?'<div class="pr-focus">'+esc(target.label)+'</div>':'')+
    '<p>'+esc(suggestion)+'</p>'+(gap?'<p class="pr-gap">'+gap+(stepLinks?'先核对推理过程。':sourceLinks?'请回到相关原文。':'')+'</p>':'')+
    '<div class="pr-row">'+(next||button('back','回到作答','pr-primary'))+'</div></div>'+
    (unavailable&&variants.length?button('target','自行选择其他变式','','data-pr-target="variant" data-pr-other'):'');
  }
  function causeView(){
   const {cause,detail}=state.data;
   const previous=recent.filter(a=>a.id!==entry.draft.id);
   return '<div class="pr-eyeline">由你判断 · 仅记录本次复盘</div>'+
    (previous.length?'<label>对应哪次作答<select data-pr-attempt><option value="">当前作答</option>'+
      previous.map(a=>'<option value="'+esc(a.id)+'" '+(a.id===causeAttempt?'selected':'')+'>'+esc(new Date(a.submittedAt).toLocaleString('zh-CN'))+' · '+esc(a.judgment?.result)+'</option>').join('')+
      '</select></label>':'')+
    (targets.size?'<label>问题出在哪一问或哪一处？<select data-pr-part><option value="">整题或暂时不确定</option>'+
      [...targets].map(([id,t])=>'<option value="'+esc(id)+'"'+(state.data.targetKey===id?' selected':'')+'>'+esc(t.label)+'</option>').join('')+
      '</select></label>':'')+
    '<label>卡在哪一步？<select data-pr-cause><option value="">选择最接近的一项</option>'+
    [...reasons.keys()].map(k=>'<option '+(cause===k?'selected':'')+'>'+k+'</option>').join('')+'</select></label>'+
    '<label>写给下次的提醒（可选）<textarea data-pr-detail rows="2" maxlength="4000" placeholder="下次先检查……">'+esc(detail)+'</textarea></label>'+
    '<div class="pr-row">'+button('mark','记录并查看建议','pr-primary')+'</div>'+
    (cause&&state.latest?.action==='mark'?recommendation():'');
  }
  function previousResult(){
   // Revisiting a checked step must not reveal its result before a new attempt.
   const d=selected();
   return '<div class="pr-eyeline">'+(d.revealed?'上次已核对':'上次用过提示')+'</div>'+
    '<div class="pr-row">'+button('retry','重新练习','pr-primary')+button('resume',d.revealed?'查看上次结果':'恢复上次提示')+
     (tab==='steps'&&state.data.index+1<steps.length?button('next','下一步 →'):'')+'</div>';
  }
  function render(){
   if(!live()||!state)return;
   const heading=tabs.length>1?'<div class="pr-tabs" aria-label="练习方式" role="group">'+tabs.map(k=>
    '<button type="button" data-pr-tab="'+k+'" aria-pressed="'+(tab===k)+'">'+names[k]+'</button>').join('')+'</div>':'';
   const hidden=(tab==='steps'||tab==='variant')&&!unmasked.has(selected())&&(selected().revealed||
    selected().hints&&selected().helpAttempt!==entry.draft.id);
   panel.innerHTML=heading+'<section class="pr-part">'+(
    tab==='hint'?original():tab==='steps'?stepsView(hidden):tab==='variant'?variantView(hidden):causeView())+'</section>'+
    '<div class="pr-foot"><small>练习与原题分别记录</small>'+link('history/'+q.id,'训练历史')+'</div>';
   if(errors.has(state))status('本次输入未保存，请先复制输入或导出未保存草稿。',true);
  }
  async function operate(work){
   if(busy||!live())return;
   busy=true;box.dataset.ready='no';panel.inert=true;
   try{await work()}
   catch(e){status('操作未完成。'+e.message,true)}
   finally{
    busy=false;box.dataset.ready='yes';panel.inert=false;
   }
  }
  async function show(name,index,attempt=causeAttempt){
   await flush();
   const previous={tab,variant,causeAttempt,recent};
   causeAttempt=attempt;
   tab=name;if(name==='variant'&&index!=null)variant=index;
   try{
    if(name==='cause'&&D.db){
     const snapshot=DTHMistakes.stable(q);
     recent=(await D.db.list('attempts')).filter(a=>a.questionId===q.id&&DTHMistakes.stable(a.questionSnapshot)===snapshot)
      .sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt));
    }
    await load();
    choosing=false;
    if(name==='steps'&&Number.isInteger(index)&&steps[index]){
     state.data.index=index;state.data.itemId=steps[index].id;
    }
   }catch(error){
    // A failed read must never leave controls bound to a different activity.
    ({tab,variant,causeAttempt,recent}=previous);
    if(state)render();else opened=false;
    throw error;
   }
   status(state.latest?'已恢复训练记录':'');
   render();
  }
  function requestFocus(selector){
   const field=selector==='.pr-hint'?[...panel.querySelectorAll(selector)].at(-1):panel.querySelector(selector);
   if(!field)return;
   if(selector==='.pr-hint'||selector==='.pr-result')field.tabIndex=-1;
   panel.inert=false;
   field.focus({preventScroll:true});
   const b=field.getBoundingClientRect(),top=(document.querySelector('#prep-reading-bar')?.getBoundingClientRect().bottom||0)+10;
   if(b.top<top||b.bottom>innerHeight-10){
    const offset=top+Math.max(0,(innerHeight-top-b.height)/2);
    window.scrollBy(0,b.top-offset);
   }
  }
  mounted={q,live,openAt:(name,pos,back,i)=>operate(async()=>{
   opened=true;box.open=true;
   await show(name,pos);
   if(!live())return;
   box.querySelector('.pr-body').insertAdjacentHTML('afterbegin','<div class="pr-row pr-back">'+
    link(back,'← 返回本轮第 '+(i+1)+' 题')+link('quiz/quick/'+q.id,'无提示复测本题')+'</div>');
   box.scrollIntoView({block:'start'});box.querySelector('summary').focus({preventScroll:true});
  })};
  box.addEventListener('toggle',()=>{
   if(!box.open||opened)return;
   opened=true;operate(()=>show(tab));
  });
  panel.oninput=e=>{
   if(!live()||busy||!state)return;
   if(e.target.matches('[data-pr-input]'))selected().input=e.target.value;
   else if(e.target.matches('[data-pr-detail]'))state.data.detail=e.target.value;
   else if(e.target.matches('[data-pr-part]'))Object.assign(state.data,targetData(e.target.value));
   else if(e.target.matches('[data-pr-cause]'))state.data.cause=e.target.value;
   else return;
   if(tab==='cause')panel.querySelectorAll('.pr-result,[data-pr-other]').forEach(node=>node.remove());
   save('draft');
  };
  panel.onchange=e=>{
   if(!e.target.matches('[data-pr-attempt]'))return;
   operate(()=>show('cause',undefined,e.target.value));
  };
  panel.onclick=e=>{
   const trigger=e.target.closest('button');
   if(!trigger||busy||!live())return;
   const {pr:cmd,prTab,prTarget,index,rating}=trigger.dataset;
   if(cmd==='back'){
    const input=form.querySelector('[data-field]:enabled')||form.querySelector('#retry');
    box.open=false;
    input?.scrollIntoView({block:'center'});input?.focus({preventScroll:true});
    return;
   }
   operate(async()=>{
    if(prTab||prTarget||cmd==='variant'){
     const dest=prTab||prTarget||'variant';
     await show(dest,index==null?undefined:Number(index));
     if(trigger.hasAttribute('data-pr-other')){choosing=true;render()}
     requestFocus('[data-pr-tab="'+dest+'"]');
     return;
    }
    const d=state.data,s=spec(),item=selected();
    let action=cmd,focus='';
    if(cmd==='verify'||cmd==='reveal'){
     const result=cmd==='verify'?grade(s,item.input):{status:'shown'};
     if(result.error){status(result.error,true);return}
     item.status=result.status;item.revealed=true;item.reason=s.reason||'';
     unmasked.add(item);
     action=cmd==='verify'?'submit':'reveal';
     focus='.pr-result';
    }else if(cmd==='hint'){
     if(item.hints>=(tab==='hint'?hints:s.hints).length)return;
     item.hints++;
     unmasked.add(item);focus='.pr-hint';
    }else if(cmd==='resume'){
     unmasked.add(item);
     action=item.revealed?'reveal':'hint';focus=item.revealed?'.pr-result':'.pr-hint';
    }else if(cmd==='rate'){
     item.rating=rating;focus='[data-rating="'+rating+'"]';
    }else if(cmd==='retry'){
     const next=itemState(s);
     if(tab==='steps')d.items[d.index]=next;
     else state.data={...next,questionLabel:label,attempt:entry.draft.id};
     action='reset';focus='[data-pr-input]';
    }else if(cmd==='step'||cmd==='next'){
     d.index=cmd==='next'?d.index+1:Number(index);d.itemId=steps[d.index].id;
     action='draft';focus='[data-pr=step][aria-pressed=true]';
    }else if(cmd==='mark'){
     if(!reasons.has(d.cause)){status('请先选择一个原因，暂不确定也可以。',true);return}
     focus='.pr-result';
    }else return;
    if((tab==='steps'||tab==='variant')&&['hint','submit','reveal'].includes(action))item.helpAttempt=entry.draft.id;
    const saved=await save(action);
    // On write failure keep a copy of the input and the previous persisted record.
    if(!live())return;
    render();
    if(!saved&&cmd==='mark'&&!panel.querySelector('.pr-result'))panel.querySelector('.pr-part').insertAdjacentHTML('beforeend',recommendation());
    if(focus)requestFocus(focus);
   });
  };
 }
 return {mount,revisit,flush,reasons:()=>[...reasons.keys()],guidance:id=>reasons.get(id)?.slice(),validCause:value=>reasons.has(value),dirty:()=>!!pending||!!errors.size,unsaved:()=>structuredClone([...errors.values()])};
})();
