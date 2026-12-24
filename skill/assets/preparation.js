'use strict';
(() => {
 const stateLabels={unseen:'未看过',seen:'已看过',understood:'看懂了',unclear:'仍不懂'};
 const displayLabels={...stateLabels,conflict:'状态待确认'};
 function create(ctx){
  const {course,main,readLesson,renderBlocks,renderSource,link,head,escape:esc,getDB,canWrite,go,isCurrent,notice}=ctx;
  const prep=course.preparation;if(!prep)return null;
  const questions=new Map(course.questions.map(q=>[q.id,q]));
  const sections=new Map(course.chapters.flatMap(c=>c.sections).map(s=>[s.id,s]));
  const units=new Map(prep.units.map(u=>[u.id,u]));
  const owner=new Map(prep.units.flatMap(u=>u.questionIds.map(id=>[id,u])));
  let pending=Promise.resolve(),writing=0,stopWatching=()=>{},questionReady=()=>{};
  const minutes=u=>Object.values(u.minutes).reduce((a,b)=>a+b,0);
  async function readingEvents(){
   const events=getDB()?await getDB().list('events'):[],latest=new Map();
   for(const event of events){
    const q=questions.get(event.questionId);
    if(event.type!=='prep-reading'||!q||event.questionVersion!==q.version||event.answerVersion!==q.answer.version||!Object.hasOwn(stateLabels,event.value))continue;
    const previous=latest.get(q.id);
    if(!previous||String(event.at).localeCompare(previous.at)>0)latest.set(q.id,{...event,conflict:false});
    else if(event.at===previous.at&&(previous.conflict||previous.value!==event.value))previous.conflict=true;
   }
   return latest;
  }
  const stateMap=latest=>new Map([...latest].map(([id,e])=>[id,e.conflict?'conflict':e.value]));
  async function states(){return stateMap(await readingEvents())}
  const value=(map,id)=>map.get(id)||'unseen';
  function counts(map,ids){const count={seen:0,understood:0,unclear:0,unseen:0,conflict:0,total:ids.length};for(const id of ids){const s=value(map,id);if(s==='conflict')count.conflict++;else if(s==='unseen')count.unseen++;else count.seen++;if(s==='understood'||s==='unclear')count[s]++}return count}
  function progress(map,ids){const n=counts(map,ids);return '<div class="prep-progress" aria-label="阅读进度"><p><strong>'+n.seen+' / '+n.total+'</strong> 题已看过</p><div class="prep-progress-track" role="progressbar" aria-label="已看过题目" aria-valuemin="0" aria-valuemax="'+n.total+'" aria-valuenow="'+n.seen+'"><span style="width:'+(n.total?100*n.seen/n.total:0)+'%"></span></div><p class="prep-muted">未看过 '+n.unseen+' · 看懂 '+n.understood+' · 仍不懂 '+n.unclear+(n.conflict?' · 状态待确认 '+n.conflict:'')+'</p></div>'}
  function list(ids,map,representatives=[]){return '<ul class="prep-question-list">'+ids.map(id=>{const q=questions.get(id);return '<li>'+link('question/'+id,q.number+' · '+q.title+(representatives.includes(id)?'　· 代表题':''))+'<span class="prep-reading-label" data-reading="'+value(map,id)+'">'+displayLabels[value(map,id)]+'</span></li>'}).join('')+'</ul>'}
  async function remember(unit,questionId,seq){
   if(!isCurrent(seq)||!canWrite())return;
   try{await getDB().put('settings',{id:'prep-position',unitId:unit.id,questionId:questionId||null,at:new Date().toISOString()})}catch(error){if(isCurrent(seq))notice('学习位置未保存：'+error.message)}
  }
  function storageNotice(){return canWrite()?'':'<p class="warning">当前不能保存阅读状态；已有记录仍可查看与备份。</p>'}
  async function renderHome(seq){
   const map=await states(),saved=getDB()?await getDB().get('settings','prep-position'):null;if(!isCurrent(seq))return;
   const current=units.get(saved?.unitId)||prep.units[0];
   const lead=sections.get(current.sectionIds[0])?.teaching;
   main.innerHTML='<div id="prep-home">'+head('学习准备',course.title,prep.learner)+storageNotice()+'<div class="prep-start"><p>'+(saved?'继续学习':'开始学习')+(lead?'　·　'+esc(current.title):'')+'</p><h2>'+esc(lead?.question||current.title)+'</h2><p>'+esc(current.goal)+'</p>'+link('prep-unit/'+current.id,saved?'继续学习':'开始学习','id="prep-continue" class="prep-primary"')+DTHReader.motif(lead)+'</div>'+progress(map,prep.targetQuestionIds)+'<div class="prep-filter-links">'+link('prep-queue/unseen','查看未看过的题')+link('prep-queue/unclear','复习仍不懂的题')+'</div><h2>学习安排</h2><p class="prep-muted">时间为估算；已看过不等于看懂，看懂也不代替作答判定。</p>'+((prep.schedule||[]).length?prep.schedule.map(day=>{
    const planned=day.unitIds.reduce((sum,id)=>sum+minutes(units.get(id)),day.extraMinutes||0),over=planned>day.availableMinutes;
    return '<section class="prep-day"><h3>'+esc(day.title)+'</h3><p>预计 '+planned+' 分钟 · 可用 '+day.availableMinutes+' 分钟'+(day.extraMinutes?'（另含 '+day.extraMinutes+' 分钟安排）':'')+'</p>'+(over?'<p class="warning" data-budget-overrun="'+esc(day.id)+'">超出预算 '+(planned-day.availableMinutes)+' 分钟。请调整安排；这里保留全部单元和题目。</p>':'')+'<ol>'+day.unitIds.map(id=>{const u=units.get(id);return '<li>'+link('prep-unit/'+id,u.title)+'<span>'+minutes(u)+' 分钟 · '+counts(map,u.questionIds).seen+'/'+u.questionIds.length+' 题已看</span></li>'}).join('')+'</ol></section>';
   }).join(''):'<ol class="prep-unit-list">'+prep.units.map(u=>'<li>'+link('prep-unit/'+u.id,u.title)+'<p>'+esc(u.goal)+' · 预计 '+minutes(u)+' 分钟</p></li>').join('')+'</ol>')+'<details id="prep-materials"><summary>材料信息与使用说明</summary><p>'+esc(course.scope.description)+'</p>'+(window.DTHQuality?.progress(course)||'')+link('sources','查看资料来源与整理情况')+'<p>记录保存在当前浏览器，不会写回 HTML。更换设备或打开入口前，请导出完整备份。</p>'+link('backup','备份与恢复')+'</details></div>';
  }
  async function renderUnit(id,seq){
   const unit=units.get(id);if(!unit)throw Error('学习单元不存在');const map=await states();if(!isCurrent(seq))return;
   const index=prep.units.indexOf(unit),next=prep.units[index+1];
   const intro=sections.get(unit.sectionIds[0])?.teaching;
   const n=counts(map,unit.questionIds);
   const timing='<details class="unit-plan"><summary>'+n.seen+' / '+n.total+' 题已看 · 预计 '+minutes(unit)+' 分钟</summary>'+
    progress(map,unit.questionIds)+(intro?'<p>'+esc(sections.get(unit.sectionIds[0]).title)+'</p>':'')+'<p>'+esc(unit.goal)+'</p><p>讲解 '+unit.minutes.learn+' 分钟 · 浏览 '+unit.minutes.scan+' 分钟 · 练习 '+unit.minutes.practice+' 分钟 · 回顾 '+unit.minutes.review+' 分钟</p></details>';
   const top='<div class="unit-heading"><span>'+link('home','学习安排')+'　/　单元 '+String(index+1).padStart(2,'0')+'</span>'+timing+'</div>';
   const prereq=unit.prerequisiteIds.length?'<p class="prep-muted unit-prereq">先学 '+unit.prerequisiteIds.map(id=>link('prep-unit/'+id,units.get(id).title)).join('、')+'</p>':'';
   const lessons=unit.sectionIds.map((sid,i)=>{
    const s=sections.get(sid);
    return '<section class="lesson prep-lesson">'+(i===0&&intro?'':'<h2>'+esc(s.title)+'</h2>')+
     readLesson(s)+renderSource(s.sourceRefs)+'</section>';
   }).join('');
   const practice='<section class="prep-practice"><div class="practice-line"><h2>本单元全部题目</h2><label class="prep-filter">显示<select id="prep-unit-filter"><option value="all">全部题目</option><option value="representative">代表题</option><option value="unseen">未看过</option><option value="unclear">仍不懂</option></select></label></div>'+
    '<p class="prep-muted">先试着解释思路。需要时可在题目页查看解析，也可以只筛选代表题。</p>'+
    '<div id="prep-unit-questions">'+list(unit.questionIds,map,unit.representativeQuestionIds)+'</div></section>';
   main.innerHTML='<div id="prep-unit" data-unit="'+esc(id)+'">'+top+
    '<h1 class="'+(intro?'unit-subject':'')+'">'+esc(unit.title)+'</h1>'+prereq+lessons+practice+
    '<section class="prep-recap"><h2>回顾</h2><p>'+esc(unit.goal)+'</p><p>试着合上讲解说出方法。仍不清楚的题可以直接标记“仍不懂”，无需先提交。</p>'+
    (next?link('prep-unit/'+next.id,'下一单元 · '+next.title,'class="prep-primary"'):link('home','返回学习安排','class="prep-primary"'))+'</section></div>';
   document.getElementById('prep-unit-filter').onchange=event=>{const filter=event.target.value,ids=filter==='representative'?unit.representativeQuestionIds:unit.questionIds.filter(id=>filter==='all'||value(map,id)===filter);document.getElementById('prep-unit-questions').innerHTML=ids.length?list(ids,map,unit.representativeQuestionIds):'<p class="prep-muted">当前筛选没有题目。</p>'};
   await remember(unit,null,seq);
  }
  async function renderQueue(filter,seq){
   if(!['unseen','unclear'].includes(filter))throw Error('阅读筛选不存在');const map=await states();if(!isCurrent(seq))return;
   const ids=prep.targetQuestionIds.filter(id=>value(map,id)===filter);
   main.innerHTML='<div class="prep-queue">'+link('home','返回学习安排')+head('按阅读状态查看',filter==='unseen'?'还没看过的题':'仍不懂的题',ids.length+' 道题')+'<p class="prep-muted">已看过按实际浏览自动记录，也可手动调整；看懂和仍不懂由你标记，与作答对错分别记录。</p>'+(ids.length?list(ids,map):'<p>当前没有这类题目。</p>')+'</div>';
  }
  function leaveQuestion(){stopWatching();stopWatching=()=>{};questionReady=()=>{};main.style.removeProperty('--prep-toolbar-height')}
  async function mountQuestion(q,seq){
   const unit=owner.get(q.id);if(!unit)return;const initial=await readingEvents();let map=stateMap(initial);if(!isCurrent(seq))return;
   const expectedReadingId=initial.get(q.id)?.id||null;
   const index=unit.questionIds.indexOf(q.id),previous=unit.questionIds[index-1],next=unit.questionIds[index+1];
   main.insertAdjacentHTML('afterbegin','<section id="prep-question-tools" aria-label="单元进度">'+link('prep-unit/'+unit.id,'返回单元：'+unit.title,'id="prep-unit-return"')+'<p class="prep-muted">本单元第 '+(index+1)+' / '+unit.questionIds.length+' 题</p><div id="prep-question-progress">'+progress(map,unit.questionIds)+'</div></section><section id="prep-reading-bar" aria-label="题目阅读状态"><div class="prep-state-buttons" role="group" aria-label="我的阅读状态">'+Object.entries(stateLabels).map(([state,label])=>'<button type="button" class="secondary" data-prep-state="'+state+'" aria-pressed="'+(value(map,q.id)===state)+'">'+label+'</button>').join('')+'</div><div class="prep-question-navigation">'+(previous?link('question/'+previous,'上一题','id="prep-previous"'):'')+(next?link('question/'+next,'下一题','id="prep-next"'):link('prep-unit/'+unit.id,'返回单元','id="prep-next"'))+'<button type="button" id="prep-seen-next">'+(next?'看过并继续':'看过并返回')+'</button></div><div class="prep-reading-message"><p id="prep-save-status" role="status">'+(canWrite()?'当前：'+displayLabels[value(map,q.id)]:'当前不能保存阅读状态')+'</p><p class="prep-muted">浏览自动记为已看；理解状态由你选择。</p></div></section>');
   const panel=document.getElementById('prep-reading-bar'),status=panel.querySelector('#prep-save-status');
   let autoAllowed=true,autoQueued=false,frame=0;
   function visible(){const content=document.getElementById('question-content');if(!isCurrent(seq)||!panel.isConnected||document.visibilityState!=='visible'||!content)return false;const box=content.getBoundingClientRect(),bar=panel.getBoundingClientRect();return Math.min(box.bottom,innerHeight)>Math.max(box.top,bar.bottom,0)&&Math.min(box.right,innerWidth)>Math.max(box.left,0)}
   function cancelAuto(){autoAllowed=false;cancelAnimationFrame(frame);frame=0;document.removeEventListener('visibilitychange',schedule);window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule)}
   function refresh(){if(!isCurrent(seq)||!panel.isConnected)return;panel.querySelectorAll('[data-prep-state]').forEach(el=>el.setAttribute('aria-pressed',String(value(map,q.id)===el.dataset.prepState)));document.getElementById('prep-question-progress').innerHTML=progress(map,unit.questionIds);syncStorageMode()}
   function act(state,advance,automatic=false){
    if(!automatic)cancelAuto();
    if(!automatic)writing++;
    ctx.setPending(1);syncStorageMode();
    const action=pending.then(async()=>{
     // Deferred background/old-route reads never count as viewing a question.
     if(automatic&&(!autoAllowed||!visible()))return null;
     if(!canWrite())throw Error('当前不能写入，请先备份已有记录');
     // A background refresh may find a conflict or be cancelled before writing.
     if(!automatic&&isCurrent(seq))status.textContent='正在保存…';
     if(!automatic)await ctx.flushDraft();
     map=await states();
     if(automatic&&(!autoAllowed||!visible()))return null;
     if((advance||automatic)&&value(map,q.id)==='conflict'){
      if(automatic){refresh();status.textContent='当前：状态待确认';return true}
      throw Error('同时间的阅读记录不一致，请先明确选择当前状态');
     }
     if((!advance&&!automatic)||value(map,q.id)==='unseen'){
      const options={onlyIfUnseen:advance||automatic};if(automatic)options.expectedReadingId=expectedReadingId;
      const saved=await getDB().event('prep-reading',{questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,value:state},options);map.set(q.id,saved.value);
     }
     if(isCurrent(seq)){refresh();status.textContent=(automatic?(value(map,q.id)==='seen'?'浏览已记录：':'当前：'):'已保存：')+displayLabels[value(map,q.id)]}
     return true;
    }).catch(error=>{if(isCurrent(seq)){refresh();status.textContent='未保存：'+error.message;notice('阅读状态未保存：'+error.message)}return false}).finally(()=>{if(!automatic)writing--;ctx.setPending(-1);syncStorageMode()});
    // The next action waits for this write, including errors and pending counters.
    // Manual intent is queued even while an automatic write is in progress.
    pending=action.then(()=>{});
    return action.then(saved=>{if(saved&&advance&&isCurrent(seq))return go(next?'question/'+next:'prep-unit/'+unit.id);return saved});
   }
   function schedule(){if(!autoAllowed||frame||autoQueued)return;frame=requestAnimationFrame(()=>{frame=0;if(visible()&&canWrite()){autoQueued=true;act('seen',false,true).then(result=>{autoQueued=false;if(result!==null)cancelAuto();else schedule()})}})}
   const measure=()=>{if(isCurrent(seq)&&panel.isConnected)main.style.setProperty('--prep-toolbar-height',panel.getBoundingClientRect().height+'px')};
   const observer=new ResizeObserver(measure);observer.observe(panel);measure();
   stopWatching=()=>{cancelAuto();observer.disconnect()};
   questionReady=()=>{if(!isCurrent(seq))return;document.addEventListener('visibilitychange',schedule);window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);schedule()};
   panel.querySelectorAll('[data-prep-state]').forEach(el=>el.onclick=()=>act(el.dataset.prepState,false));
   panel.querySelector('#prep-seen-next').onclick=()=>act('seen',true);syncStorageMode();await remember(unit,q.id,seq);
  }
  function syncStorageMode(){main.querySelectorAll('[data-prep-state],#prep-seen-next').forEach(el=>el.disabled=writing||!canWrite())}
  return {renderHome,renderUnit,renderQueue,mountQuestion,syncStorageMode,leaveQuestion,questionReady:()=>questionReady(),flush:()=>pending};
 }
 window.DTHPreparation={create};
})();
