/* A run has a single immutable set of question/answer snapshots. Later events
   contain one edit, one self assessment or one finish, never a second copy of
   the textbook. The deterministic revision key makes concurrent appends conflict. */
window.DTHQuiz=(()=>{
 'use strict';
 const type='quiz-v1',stable=v=>DTHMistakes.stable(v),uuid=()=>crypto.randomUUID();
 const origins={textbook_example:'教材例题',textbook_exercise:'教材习题',exam:'试卷题',teacher_exercise:'教师练习',auxiliary_exercise:'辅助资料题',ai_supplement:'AI 自编辅助题'};
 const provenance={original:'原资料答案',teacher:'教师提供答案',unconfirmed:'来源未确认参考答案',ai:'AI生成参考答案，非官方答案，请结合教材与课程要求核对。'};
 const filters={all:'全部题目',wrong:'曾经答错或标错',help:'用过提示、分步或解析',recovered:'曾错后答对',weak:'标为薄弱的知识点',unseen:'还没作答'};
 const ratings=['掌握','部分掌握','需重学'];
 const valid=(ok,detail)=>{if(!ok)throw Error('练习记录异常，'+detail+'。')};
 const obj=x=>!!x&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
 const safe=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,180}$/.test(x);
 const isId=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
 const eid=(run,rev)=>'quiz1:'+run+'/'+rev;
 const fieldKinds=['choice','multiple','fill','text','number','matrix','table','journal','formula'];
 const same=(q,old)=>!!q&&q.version===old.version&&q.answer.version===old.answer.version&&stable(q)===stable(old);
 function validate(r,courseId){
  valid(obj(r)&&r.type===type&&safe(r.courseId)&&r.courseId===courseId&&isId(r.run)&&isId(r.token)&&
   Number.isSafeInteger(r.rev)&&r.rev>=0&&r.id===eid(r.run,r.rev)&&
   (r.rev?isId(r.previous):r.previous===null)&&
   typeof r.at==='string'&&Number.isFinite(Date.parse(r.at))&&new Date(r.at).toISOString()===r.at,'编号、教材或时间不符');
  valid(Array.isArray(r.attachments)&&r.attachments.every(isId)&&new Set(r.attachments).size===r.attachments.length,'附件引用无效');
  valid(['start','edit','check','finish','rate'].includes(r.action)&&(r.rev===0)===(r.action==='start'),'操作无效');
  if(r.action!=='edit')valid(!r.attachments.length,'附件缺少对应作答');
  if(r.action==='start'){
   valid(['test','practice'].includes(r.mode)&&typeof r.edition==='string'&&r.edition.length&&
    Number.isInteger(r.minutes)&&r.minutes>=0&&r.minutes<=720&&Array.isArray(r.questions)&&
    r.questions.length&&new Set(r.questions.map(q=>q?.id)).size===r.questions.length&&
    Array.isArray(r.papers)&&r.papers.every(e=>obj(e)&&Array.isArray(e.instructions)&&Array.isArray(e.questionIds)&&e.questionIds.every(safe)),'试卷设置不完整');
   for(const q of r.questions){
    valid(obj(q)&&safe(q.id)&&q.version&&q.answer?.version&&Object.hasOwn(origins,q.origin)&&
     Object.hasOwn(provenance,q.answer.provenance)&&Array.isArray(q.prompt)&&q.prompt.length&&Array.isArray(q.answer.blocks||[])&&
     Array.isArray(q.parts)&&q.parts.length&&q.parts.every(p=>Array.isArray(p?.fields)&&p.fields.length&&p.fields.every(f=>
      typeof f?.id==='string'&&f.id&&!['prototype','constructor','__proto__','__studyBlob'].includes(f.id)&&fieldKinds.includes(f.kind))),'缺少完整的题目或答案快照');
   }
  }else if(r.action==='finish'){
   valid(Array.isArray(r.results)&&typeof r.timedOut==='boolean','交卷记录不完整');
  }else{
   valid(Number.isSafeInteger(r.index)&&r.index>=0,'题号无效');
   if(r.action==='edit')valid(obj(r.answers),'作答格式无效');
   if(r.action==='rate')valid(ratings.includes(r.rating),'自评内容无效');
  }
  return true;
 }
 function grade(q,draft){
  const a=draft?.answers||{};
  const hasInput=q.parts.some(p=>p.fields.some(f=>{
   const value=a[f.id];
   if(['table','journal','matrix'].includes(f.kind))return value?.some(row=>row.some((cell,i)=>
    f.columns[i]?.editable!==false&&String(cell??'').trim()));
   return Array.isArray(value)?value.length:typeof value==='string'&&value.trim();
  }));
  if(!hasInput&&!draft?.attachments?.length)return {status:'uncertain',result:'未填写，未判分'};
  const result=DTHGrading.grade(q,a);
  if(result.status==='invalid-input'||result.status==='unavailable')return {status:'uncertain',result:'输入或规则待核对，未判分'};
  return result;
 }
 const marks=s=>s.start.questions.map((q,i)=>grade(q,s.drafts[i]));
 function apply(s,r,recheck=false){
  const {action,index}=r;
  valid(r.rev===(s.last?.rev??-1)+1&&r.previous===(s.last?.token??null),'缺少前一版本或存在冲突');
  if(action==='start'){
   s.start=r;s.drafts=[];s.checked=new Set();s.ratings=[];s.index=0;
  }else{
   valid(s.start&&(!s.finish||action==='rate'),'交卷后不能改写原答');
   if(action==='finish'){
    if(recheck)valid(stable(r.results)===stable(marks(s)),'核对结果与输入不符');
    s.finish=r;
   }else{
    valid(index<s.start.questions.length,'题号不在本轮中');
    const q=s.start.questions[index];
    if(action==='edit'){
     valid(!s.checked.has(index),'已核对的题不能改写');
     const fields=new Map(q.parts.flatMap(p=>p.fields).map(f=>[f.id,f]));
     for(const [k,v] of Object.entries(r.answers)){
      const f=fields.get(k);
      valid(f&&(f.kind==='multiple'?Array.isArray(v)&&v.every(x=>typeof x==='string'):
       ['matrix','table','journal'].includes(f.kind)?Array.isArray(v)&&v.length===f.rows.length&&v.every(row=>Array.isArray(row)&&row.length===f.columns.length&&row.every(x=>typeof x==='string'||Number.isFinite(x)||x===null)):typeof v==='string'),'作答字段或表格不匹配');
     }
     s.drafts[index]=r;
    }else if(action==='check'){
     valid(s.start.mode==='practice'&&!s.checked.has(index),'核对时机无效');
     s.checked.add(index);
    }else{
     valid((s.finish||s.checked.has(index))&&grade(q,s.drafts[index]).status==='self','无法自评此题');
     s.ratings[index]=r.rating;
    }
    s.index=index;
   }
  }
  s.last=r;
 }
 function runs(events,courseId,recheck=false){
  const map=new Map();
  for(const e of events){
   if(e?.type!==type||courseId&&e.courseId!==courseId)continue;
   if(!map.has(e.run))map.set(e.run,[]);
   map.get(e.run).push(e);
  }
  return [...map.values()].map(rows=>{
   const s={};for(const e of rows.sort((a,b)=>a.rev-b.rev))apply(s,e,recheck);
   return s;
  }).sort((a,b)=>b.last.at.localeCompare(a.last.at));
 }
 function checkMerge(local,incoming){
  const rows=new Map();
  try{
   for(const r of [...local,...incoming]){
    if(r?.type!==type)continue;
    validate(r,r.courseId);
    valid(!rows.has(r.id)||stable(rows.get(r.id))===stable(r),'相同版本有不同内容');
    rows.set(r.id,r);
   }
   runs(rows.values(),null,true);return null;
  }catch(e){return {table:'events',reason:e.message}}
 }
 function summary(course,events){
  const starts=events.filter(e=>e.type===type&&e.courseId===course.id&&e.action==='start');
  const finished=new Set(events.filter(e=>e.type===type&&e.courseId===course.id&&e.action==='finish').map(e=>e.run));
  return {completed:finished.size,unfinished:starts.filter(s=>!finished.has(s.run)).length};
 }
 const papers=(course,ids)=>(course.exams||[]).filter(e=>e.questionIds.some(id=>ids.has(id))).map(e=>({...e,instructions:e.instructions||[]}));
 function results(course,events){
  const current=new Map(course.questions.map(q=>[q.id,q])),out=[];
  for(const s of runs(events,course.id))if(s.finish)s.start.questions.forEach((q,i)=>{
   if(same(current.get(q.id),q)&&stable(papers(course,new Set([q.id])))===stable(s.start.papers.filter(e=>e.questionIds.includes(q.id))))
    out.push({id:q.id,status:s.finish.results[i].status,at:s.finish.at,mode:s.start.mode,rating:s.ratings[i]||'',run:s.start.run});
  });
  return out;
 }
 const failed=new Map();
 let writing=Promise.resolve(),pending=0;
 function write(ctx,s,changes){
  pending++;ctx.D.pending++;
  const job=writing.then(async()=>{
   const r={type,courseId:ctx.course.id,run:s.start?.run||uuid(),token:uuid(),rev:(s.last?.rev??-1)+1,
    previous:s.last?.token??null,at:new Date().toISOString(),attachments:[],...changes};
   r.id=eid(r.run,r.rev);validate(r,ctx.course.id);
   // Check the state transition before writing. Commit the UI change only
   // after IndexedDB confirms the transaction including the previous revision.
   const next={...s,drafts:s.drafts?.slice(),ratings:s.ratings?.slice(),checked:new Set(s.checked)};
   apply(next,r);
   const request=req=>new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)});
   await ctx.D.db.transaction(['events'],async tx=>{
    const st=tx.objectStore('events');
    if(s.last){
     const prior=await request(st.get(s.last.id));
     if(prior?.token!==s.last.token||await request(st.get(r.id)))throw Error('另一页面已更新本轮，请先备份未保存草稿，再重新打开。');
    }
    await request(st.add(r));
   });
   Object.assign(s,next);
   if(changes.action==='edit')failed.delete(r.run+'/'+r.index);
  }).catch(err=>{
   if(changes.action==='edit')failed.set(s.start.run+'/'+changes.index,{run:s.start.run,questionId:s.start.questions[changes.index].id,...changes});
   throw err;
  }).finally(()=>{pending--;ctx.D.pending--});
  writing=job.catch(()=>{});return job;
 }
 const flush=async()=>{await writing;if(failed.size)throw Error('混合练习有尚未保存的作答。')};
 function tags(course,attempts,events){
  const current=new Map(course.questions.map(q=>[q.id,q])),facts=new Map(),manual=new Map(),help=new Set(),observations=[];
  for(const e of [...events].sort((a,b)=>String(a.at).localeCompare(String(b.at)))){
   if(e.type==='mistake-mark')manual.set(e.attemptId,e.marked);
   if(e.type==='active-v1'&&!e.data.afterSubmission&&(e.key.kind==='hint'&&e.action==='hint'||e.key.kind==='steps'&&['hint','submit','reveal'].includes(e.action)))help.add(e.key.attempt||e.data.attempt);
  }
  for(const a of attempts){
   const q=current.get(a.questionId);
   if(!q||!a.questionSnapshot||!same(q,a.questionSnapshot)||stable(q.answer)!==stable(a.referenceAnswer))continue;
   const verified=DTHGrading.grade(q,a.userAnswer);
   observations.push({id:q.id,at:a.submittedAt,wrong:manual.get(a.id)||DTHMistakes.assessment(a).automatic,
    correct:verified.status==='correct'&&a.judgment?.status==='correct',help:a.viewedAnswerBeforeSubmission||help.has(a.id)});
  }
  for(const e of results(course,events))if(e.status!=='uncertain')observations.push({id:e.id,at:e.at,wrong:e.status==='incorrect',correct:e.status==='correct'});
  for(const o of observations.sort((a,b)=>a.at.localeCompare(b.at))){
   const f=facts.get(o.id)||{answered:true};
   if(o.correct&&f.wrong&&o.at>f.wrong)f.recovered=true;
   if(o.wrong){f.wrong=o.at;f.recovered=false}
   if(o.help)f.help=true;facts.set(o.id,f);
  }
  return facts;
 }
 const name=s=>s.start.mode==='test'?'独立检测':'混合练习';
 const when=r=>new Date(r.at).toLocaleString('zh-CN');
 const limit=s=>s.start.minutes?Date.parse(s.start.at)+s.start.minutes*60000:Infinity;
 function matches(s,course){
  const ids=new Set(s.start.questions.map(q=>q.id)),current=new Map(course.questions.map(q=>[q.id,q]));
  return s.start.questions.every(q=>same(current.get(q.id),q))&&stable(s.start.papers)===stable(papers(course,ids));
 }
 async function create(ctx,qs,mode,minutes){
  const s={};
  await write(ctx,s,{action:'start',mode,minutes,edition:String(ctx.course.version),questions:qs,papers:papers(ctx.course,new Set(qs.map(q=>q.id)))});
  if(ctx.isCurrent(ctx.seq))await ctx.go('quiz/'+s.start.run);
 }
 function selectPage(ctx,root,sessions,facts,weak){
  const {course,link,esc,canWrite}=ctx;
  const history=sessions.map(s=>'<li>'+link('quiz/'+s.start.run,(s.finish?'查看结果':'继续作答')+' · '+name(s)+' · '+s.start.questions.length+' 题')+
   '<small>'+esc(when(s.start))+(s.start.edition!==String(course.version)?' · 版本 '+esc(s.start.edition):'')+'</small></li>').join('');
  const options=Object.entries(filters).map(([key,text])=>'<option value="'+key+'">'+text+'</option>').join('');
  root.innerHTML='<div class="eyebrow">按需组题</div><h1>混合练习与独立检测</h1>'+
   (sessions.some(s=>!s.finish)?'<p class="qz-resume">'+link('quiz/'+sessions.find(s=>!s.finish).start.run,'继续上次未交的练习 →')+'</p>':'')+
   '<form id="qz-new"><div class="qz-grid"><label>练习方式<select id="qz-mode"><option value="test">独立检测 · 交卷后核对</option><option value="practice">混合练习 · 可逐题核对</option></select></label>'+
   '<label>选哪些题<select id="qz-filter">'+options+'</select></label></div>'+
   '<details><summary>范围、题量和时间</summary><p>未勾选章节时使用全书。跨章节题命中任一所选章时保留整题。</p>'+
   '<div class="qz-chapters">'+course.chapters.map(c=>'<label><input type="checkbox" name="qz-scope" value="'+esc(c.id)+'"> '+esc(c.title)+'</label>').join('')+'</div>'+
   '<label><input type="checkbox" id="qz-source"> 仅收录的原例题、原练习或试卷题，排除 AI 自编</label>'+
   '<div class="qz-grid"><label>最多抽几题<input type="number" id="qz-size" min="1" max="100" value="10" required></label>'+
   '<label>限时分钟，0 为不限时<input type="number" id="qz-time" min="0" max="720" value="0" required></label></div>'+
   '<small>限时按本机时间计算，离开页面继续计时。到时自动交卷，离线关闭后在下次进入本轮时结算。</small></details>'+
   '<p id="qz-count" role="status"></p><button type="submit" id="qz-start">开始本轮</button>　'+link('home','回到首页')+
   '<p class="qz-sub">保留完整题干与全部小问。新一轮单独保存，原题草稿和提交历史保持不变。</p></form>'+
   '<h2>本书练习记录</h2>'+(history?'<ul class="qz-history">'+history+'</ul>':'<p>完成第一轮后，可在这里查看记录。</p>');
  const el=id=>root.querySelector('#qz-'+id);
  let pool=[];
  function update(){
   const chapters=new Set([...root.querySelectorAll('[name=qz-scope]:checked')].map(i=>i.value)),filter=el('filter').value;
   pool=course.questions.filter(q=>{
    if(chapters.size&&!q.chapterIds.some(id=>chapters.has(id)))return false;
    if(el('source').checked&&q.origin==='ai_supplement')return false;
    const f=facts.get(q.id);
    return filter==='all'||(filter==='weak'?weak.has(q.id):filter==='unseen'?!f?.answered:f?.[filter]);
   });
   const n=Math.min(Math.max(0,+el('size').value),pool.length);
   el('count').textContent=pool.length?'符合条件 '+pool.length+' 题，本轮随机抽取 '+n+' 题。':'没有符合条件的题目，请调整范围或筛选。';
   el('start').disabled=!pool.length||!canWrite();
   if(!canWrite())el('count').textContent='本机暂不能保存，无法新建练习。可查看已保存的记录。';
  }
  update();el('new').addEventListener('input',update);
  el('new').onsubmit=async ev=>{
   ev.preventDefault();update();if(!pool.length||!canWrite()||ev.target.inert)return;
   const qs=pool.slice();
   for(let i=qs.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[qs[i],qs[j]]=[qs[j],qs[i]]}
   ev.target.inert=true;
   try{await create(ctx,qs.slice(0,+el('size').value),el('mode').value,+el('time').value)}
   catch(e){ev.target.inert=false;el('count').textContent='未创建本轮。'+e.message}
  };
 }
 function gather(q,root){
  const answer=Object.create(null);
  const fields=[...root.querySelectorAll('[data-field]')];
  for(const p of q.parts)for(const f of p.fields){
   const inputs=fields.filter(el=>el.dataset.field===f.id);
   if(['matrix','journal','table'].includes(f.kind))answer[f.id]=f.rows.map((row,i)=>f.columns.map((c,j)=>
    inputs.find(el=>+el.dataset.row===i&&+el.dataset.col===j)?.value??row[j]??''));
   else if(f.kind==='multiple')answer[f.id]=inputs.filter(el=>el.checked).map(el=>el.value);
   else if(f.kind==='choice')answer[f.id]=inputs.find(el=>el.checked)?.value??'';
   else answer[f.id]=inputs[0]?.value??'';
  }
  return answer;
 }
 async function photos(ctx,container,ids){
  for(const id of ids){
   const photo=await ctx.D.db.get('attachments',id);
   if(!container.isConnected)return;
   if(!photo){container.append('附件待核对');continue}
   const img=document.createElement('img'),url=URL.createObjectURL(photo.blob);
   img.className='attachment-image';img.alt=photo.name;img.onload=img.onerror=()=>URL.revokeObjectURL(url);
   img.src=url;container.append(img);
  }
 }
 function runPage(ctx,root,s){
  const {course,esc,link,blocks,field,source,canWrite,D}=ctx;
  const {questions,mode}=s.start,current=matches(s,course);
  const archive=!current&&!s.finish,deadline=limit(s);
  const live=()=>root.isConnected&&ctx.isCurrent(ctx.seq);
  let index=s.index,locked=false,timer;
  const el=id=>root.querySelector('#qz-'+id);
  function status(message,warn=false){
   if(!live()||!el('status'))return;
   el('status').textContent=message;el('status').classList.toggle('warning',warn);
  }
  function working(){return !s.finish&&!archive&&canWrite()}
  function blocked(){return !working()||s.checked.has(index)||Date.now()>=deadline}
  function edit(attachments){
   const change={action:'edit',index,answers:gather(questions[index],el('fields')),attachments:attachments.slice()};
   status('保存中…');
   const job=write(ctx,s,change);
   job.then(()=>{if(!pending)status('已保存 · 本轮草稿')},e=>status('保存失败。请保留页面并导出未保存草稿。'+e.message,true));
   return job;
  }
  async function run(task){
   if(locked||!live())return;
   locked=true;root.inert=true;D.pending++;
   try{
    await writing;
    if([...failed.values()].some(r=>r.run===s.start.run))throw Error('当前草稿未保存，请先导出未保存草稿。');
    if(!live())return;
    await task();
   }catch(e){status('操作未完成。'+e.message,true)}
   finally{D.pending--;root.inert=false;locked=false}
  }
  async function finish(timedOut){
   clearInterval(timer);timer=null;
   if(!working())return;
   await write(ctx,s,{action:'finish',timedOut,results:marks(s)});
   index=0;draw(true);
  }
  function tick(){
   if(!live()||s.finish){clearInterval(timer);return}
   const seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
   el('time').textContent=seconds?'剩余 '+Math.floor(seconds/60)+' 分 '+String(seconds%60).padStart(2,'0')+' 秒':'时间已到';
   if(!seconds&&!locked){
    el('fields').disabled=true;clearInterval(timer);
    if(working())run(()=>finish(true));
   }
  }
  function draw(scroll=false){
   if(!live())return;
   clearInterval(timer);
   const q=questions[index],draft=s.drafts[index],reviewed=!!s.finish||s.checked.has(index);
   const show=q.answer,mark=reviewed&&(s.finish?.results[index]||grade(q,draft));
   const readOnly=blocked(),done=s.drafts.filter(Boolean).length;
   const instructions=s.start.papers.filter(p=>p.questionIds.includes(q.id)).map(p=>'<p class="eyebrow">'+esc(p.title)+'</p>'+blocks(p.instructions)).join('');
   const choices=s.finish?'共 '+questions.length+' 题 · 符合规则 '+s.finish.results.filter(r=>r.status==='correct').length+' · 与规则不符 '+s.finish.results.filter(r=>r.status==='incorrect').length+' · 自评 '+s.finish.results.filter(r=>r.status==='self').length+' · 未判分 '+s.finish.results.filter(r=>r.status==='uncertain').length:
    '已记录输入 '+done+' / '+questions.length;
   root.innerHTML='<div class="qz-row">'+link('quiz','← 练习与检测')+'<small>'+esc(when(s.start))+'</small><b id="qz-time"></b></div>'+
    '<h1>'+name(s)+(s.finish?s.finish.timedOut?' · 到时交卷':' · 本轮结果':'')+'</h1>'+
    (!current?'<p class="warning">题目、答案或试卷说明已更新。保留当时的快照'+(archive?'和草稿，本轮只读。请新建练习。':'与结果。')+'</p>':'')+
    '<p class="qz-sub">'+choices+'</p>'+
    '<div class="qz-row"><label>跳到第 <select id="qz-nav">'+questions.map((_,i)=>'<option value="'+i+'" '+(index===i?'selected':'')+'>'+(i+1)+' 题 · '+
     (s.finish?esc(s.finish.results[i].result):s.checked.has(i)?'已核对':s.drafts[i]?'有记录':'未填')+'</option>').join('')+'</select></label>'+
    '<span class="badge">'+esc(origins[q.origin])+'</span></div>'+
    '<section class="qz-card" data-qid="'+esc(q.id)+'">'+instructions+'<h2>'+esc(q.number)+' · '+esc(q.title)+'</h2>'+source(q.sourceRefs)+blocks(q.prompt)+
    '<fieldset id="qz-fields" '+(readOnly?'disabled':'')+'><legend>本轮作答</legend>'+
    q.parts.map(p=>'<div class="qz-part"><strong>'+esc(p.label)+'</strong>'+p.fields.map(f=>field(f,draft?.answers[f.id])).join('')+'</div>').join('')+
    (readOnly?'':'<label class="upload">手写或作图附件<input id="qz-image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple></label>')+
    '</fieldset><div id="qz-photos" class="history-images"></div><p role="status" id="qz-status"></p>'+
    (reviewed?'<div id="qz-review"><h3>'+esc(mark.result)+'</h3>'+
     (mark.basis?'<p>'+esc(mark.basis)+'</p>':'')+'<p class="badge">'+esc(provenance[show.provenance])+'</p>'+
     (show.status==='ready'?'':'<p class="warning">参考答案待核对。</p>')+blocks(show.blocks)+source(show.sourceRefs)+
     (mark.status==='self'?'<label>对照后自评<select id="qz-rating" '+(canWrite()?'':'disabled')+'><option disabled '+(!s.ratings[index]?'selected':'')+'>请选择</option>'+
     ratings.map(r=>'<option '+(r===s.ratings[index]?'selected':'')+'>'+r+'</option>').join('')+'</select></label>':'')+
     '<small>题目版本 '+esc(q.version)+' · 答案版本 '+esc(show.version)+'</small></div>':
     mode==='practice'&&!readOnly?'<button id="qz-check">锁定本题并核对</button>':'')+
    '</section><div class="qz-row"><button id="qz-prev" class="secondary" '+(index?'':'disabled')+'>上一题</button>'+
    (index+1<questions.length?'<button id="qz-next">下一题</button>':'')+
    (working()?'<button id="qz-finish" class="'+(index+1<questions.length?'secondary':'')+'">交卷核对</button>':'')+
    (s.finish?link('quiz','另开一轮'):'')+'</div>'+
    '<div id="qz-confirm" hidden><p>交卷后本轮答案将锁定。未填或格式不正确的客观题不判错。</p><button id="qz-submit">确认交卷</button> <button class="secondary" id="qz-cancel">继续作答</button></div>';
   if(scroll)root.scrollIntoView({block:'start'});
   const ids=draft?.attachments?.slice()||[];
   photos(ctx,el('photos'),ids).catch(e=>status(e.message,true));
   if(!s.finish&&!canWrite())status('本机暂不能保存，已暂停输入与交卷。',true);
   if([...failed.values()].some(item=>item.run===s.start.run))status('此轮有未保存的草稿，当前展示已保存内容。请先从备份区导出未保存草稿。',true);
   function move(i){run(async()=>{index=i;draw(true)})}
   el('nav').onchange=e=>move(+e.target.value);
   el('prev').onclick=()=>move(index-1);
   if(el('next'))el('next').onclick=()=>move(index+1);
   if(el('finish')){
    el('finish').onclick=()=>{el('confirm').hidden=false;el('submit').focus()};
    el('cancel').onclick=()=>{el('confirm').hidden=true;el('finish').focus()};
    el('submit').onclick=()=>run(()=>finish(Date.now()>=deadline));
   }
   if(el('check'))el('check').onclick=()=>run(async()=>{
    if(Date.now()>=deadline)return finish(true);
    await write(ctx,s,{action:'check',index});draw();
    el('review')?.scrollIntoView({block:'nearest'});
   });
   if(el('rating'))el('rating').onchange=e=>run(async()=>{
    try{await write(ctx,s,{action:'rate',index,rating:e.target.value});status('已保存自评')}
    catch(err){e.target.value=s.ratings[index]||'';throw err}
   });
   if(!readOnly){
    el('fields').oninput=ev=>{
     if(!ev.target.dataset.field||locked)return;
     if(blocked()){
      if(Date.now()>=deadline)tick();
      else status('当前无法写入，输入未保存。请先复制本次内容。',true);
      return;
     }
     if(ev.target.dataset.formula)ctx.previewFormula(ev.target);
     edit(ids);
    };
    el('image').onchange=e=>run(async()=>{
     if(Date.now()>=deadline)return finish(true);
     for(const file of e.target.files){
      if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type))throw Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
      const photo=await D.db.addAttachment(file,file.name);ids.push(photo.id);
     }
     await edit(ids);draw();
    });
   }
   if(Number.isFinite(deadline)&&!archive&&!s.finish){
    timer=setInterval(tick,1000);tick();
   }
  }
  draw();
 }
 async function render(ctx,subroute){
  const {course,D,seq,main,isCurrent,canWrite,link}=ctx;
  if(!D.db){main.innerHTML='<p class="warning">本机存储不可用，无法建立练习。原书仍可阅读。</p>'+link('home','回到首页');return}
  const {attempts,events}=await D.db.notebookData();
  if(!isCurrent(seq))return;
  const sessions=runs(events,course.id);
  let session=sessions.find(s=>s.start.run===subroute);
  if(subroute==='quick'){
   const q=course.questions.find(q=>q.id===ctx.target);
   if(!q)throw Error('当前教材未找到此题，请返回练习记录查看。');
   session=sessions.find(s=>!s.finish&&s.start.mode==='test'&&s.start.questions.length===1&&s.start.questions[0].id===q.id&&matches(s,course));
   if(session)return ctx.go('quiz/'+session.start.run);
   if(!canWrite())throw Error('本机存储只读，无法开始新一轮检测。');
   return create(ctx,[q],'test',0);
  }
  const root=document.createElement('section');root.id='quiz';main.replaceChildren(root);
  if(session)return runPage(ctx,root,session);
  const weak=new Set();
  for(const r of await DTHMastery.rows(ctx))if(r.weak)for(const id of r.questionIds)weak.add(id);
  if(isCurrent(seq))selectPage(ctx,root,sessions,tags(course,attempts,events),weak);
 }
 return {render,summary,results,validate,checkMerge,flush,dirty:()=>pending>0||!!failed.size,unsaved:()=>[...failed.values()]};
})();
