'use strict';
(() => {
 const stateLabels={unseen:'未看过',seen:'已看过',understood:'看懂了',unclear:'仍不懂'};
 const displayLabels={...stateLabels,conflict:'状态待确认'};
 function create(ctx){
  const {course,main,renderBlocks,renderSource,link,head,escape:esc,getDB,canWrite,go,isCurrent,notice}=ctx;
  const prep=course.preparation;if(!prep)return null;
  const questions=new Map(course.questions.map(q=>[q.id,q]));
  const sections=new Map(course.chapters.flatMap(c=>c.sections).map(s=>[s.id,s]));
  const units=new Map(prep.units.map(u=>[u.id,u]));
  const owner=new Map(prep.units.flatMap(u=>u.questionIds.map(id=>[id,u])));
  let pending=Promise.resolve(),writing=false;
  const minutes=u=>Object.values(u.minutes).reduce((a,b)=>a+b,0);
  async function states(){
   const events=getDB()?await getDB().list('events'):[],latest=new Map();
   for(const event of events){
    const q=questions.get(event.questionId);
    if(event.type!=='prep-reading'||!q||event.questionVersion!==q.version||event.answerVersion!==q.answer.version||!Object.hasOwn(stateLabels,event.value))continue;
    const previous=latest.get(q.id);
    if(!previous||String(event.at).localeCompare(previous.at)>0)latest.set(q.id,{...event,conflict:false});
    else if(event.at===previous.at&&(previous.conflict||previous.value!==event.value))previous.conflict=true;
   }
   return new Map([...latest].map(([id,e])=>[id,e.conflict?'conflict':e.value]));
  }
  const value=(map,id)=>map.get(id)||'unseen';
  function counts(map,ids){const count={seen:0,understood:0,unclear:0,unseen:0,conflict:0,total:ids.length};for(const id of ids){const s=value(map,id);if(s==='conflict')count.conflict++;else if(s==='unseen')count.unseen++;else count.seen++;if(s==='understood'||s==='unclear')count[s]++}return count}
  function progress(map,ids){const n=counts(map,ids);return '<div class="prep-progress" aria-label="阅读进度"><p><strong>'+n.seen+' / '+n.total+'</strong> 题已看过</p><div class="prep-progress-track" role="progressbar" aria-label="已看过题目" aria-valuemin="0" aria-valuemax="'+n.total+'" aria-valuenow="'+n.seen+'"><span style="width:'+(n.total?100*n.seen/n.total:0)+'%"></span></div><p class="prep-muted">未看过 '+n.unseen+' · 看懂 '+n.understood+' · 仍不懂 '+n.unclear+(n.conflict?' · 状态待确认 '+n.conflict:'')+'</p></div>'}
  function list(ids,map){return '<ul class="prep-question-list">'+ids.map(id=>{const q=questions.get(id);return '<li>'+link('question/'+id,q.number+' · '+q.title)+'<span class="prep-reading-label" data-reading="'+value(map,id)+'">'+displayLabels[value(map,id)]+'</span></li>'}).join('')+'</ul>'}
  async function remember(unit,questionId,seq){
   if(!isCurrent(seq)||!canWrite())return;
   try{await getDB().put('settings',{id:'prep-position',unitId:unit.id,questionId:questionId||null,at:new Date().toISOString()})}catch(error){if(isCurrent(seq))notice('学习位置未保存：'+error.message)}
  }
  function storageNotice(){return canWrite()?'':'<p class="warning">当前不能保存阅读状态；已有记录仍可查看与备份。</p>'}
  async function renderHome(seq){
   const map=await states(),saved=getDB()?await getDB().get('settings','prep-position'):null;if(!isCurrent(seq))return;
   const current=units.get(saved?.unitId)||prep.units[0];
   main.innerHTML='<div id="prep-home">'+head('学习准备',course.title,prep.learner)+storageNotice()+progress(map,prep.targetQuestionIds)+'<div class="prep-start"><p>'+(saved?'继续上次的单元':'从第一个单元开始')+'</p><h2>'+esc(current.title)+'</h2><p>'+esc(current.goal)+'</p>'+link('prep-unit/'+current.id,saved?'继续学习':'开始学习','id="prep-continue" class="prep-primary"')+'</div><div class="prep-filter-links">'+link('prep-queue/unseen','查看未看过的题')+link('prep-queue/unclear','复习仍不懂的题')+'</div><h2>学习安排</h2><p class="prep-muted">时间为估算；已看过不等于看懂，看懂也不代替作答判定。</p>'+((prep.schedule||[]).length?prep.schedule.map(day=>{
    const planned=day.unitIds.reduce((sum,id)=>sum+minutes(units.get(id)),day.extraMinutes||0),over=planned>day.availableMinutes;
    return '<section class="prep-day"><h3>'+esc(day.title)+'</h3><p>预计 '+planned+' 分钟 · 可用 '+day.availableMinutes+' 分钟'+(day.extraMinutes?'（另含 '+day.extraMinutes+' 分钟安排）':'')+'</p>'+(over?'<p class="warning" data-budget-overrun="'+esc(day.id)+'">超出预算 '+(planned-day.availableMinutes)+' 分钟。请调整安排；这里保留全部单元和题目。</p>':'')+'<ol>'+day.unitIds.map(id=>{const u=units.get(id);return '<li>'+link('prep-unit/'+id,u.title)+'<span>'+minutes(u)+' 分钟 · '+counts(map,u.questionIds).seen+'/'+u.questionIds.length+' 题已看</span></li>'}).join('')+'</ol></section>';
   }).join(''):'<ol class="prep-unit-list">'+prep.units.map(u=>'<li>'+link('prep-unit/'+u.id,u.title)+'<p>'+esc(u.goal)+' · 预计 '+minutes(u)+' 分钟</p></li>').join('')+'</ol>')+'<details id="prep-materials"><summary>材料信息与使用说明</summary><p>'+esc(course.scope.description)+'</p>'+(window.DTHQuality?.progress(course)||'')+link('sources','查看资料来源与整理情况')+'<p>记录保存在当前浏览器，不会写回 HTML。更换设备或打开入口前，请导出完整备份。</p>'+link('backup','备份与恢复')+'</details></div>';
  }
  async function renderUnit(id,seq){
   const unit=units.get(id);if(!unit)throw Error('学习单元不存在');const map=await states();if(!isCurrent(seq))return;
   const index=prep.units.indexOf(unit),next=prep.units[index+1];
   main.innerHTML='<div id="prep-unit" data-unit="'+esc(id)+'">'+link('home','返回学习安排')+head('单元 '+(index+1),unit.title,unit.goal)+progress(map,unit.questionIds)+'<p class="prep-muted">预计 '+minutes(unit)+' 分钟：讲解 '+unit.minutes.learn+' · 浏览 '+unit.minutes.scan+' · 练习 '+unit.minutes.practice+' · 回顾 '+unit.minutes.review+'</p>'+(unit.prerequisiteIds.length?'<p class="prep-muted">先学：'+unit.prerequisiteIds.map(id=>link('prep-unit/'+id,units.get(id).title)).join('、')+'</p>':'')+'<h2>先理解，再看题</h2>'+unit.sectionIds.map(id=>{const s=sections.get(id);return '<section class="lesson prep-lesson"><h3>'+esc(s.title)+'</h3>'+renderBlocks(s.blocks)+renderSource(s.sourceRefs)+'</section>'}).join('')+'<section class="prep-practice"><h2>代表题</h2><p>先试着解释思路；需要时可在题目页查看解析。</p>'+list(unit.representativeQuestionIds,map)+'<h2>本单元全部题目</h2><label class="prep-filter">显示<select id="prep-unit-filter"><option value="all">全部题目</option><option value="unseen">未看过</option><option value="unclear">仍不懂</option></select></label><div id="prep-unit-questions">'+list(unit.questionIds,map)+'</div></section><section class="prep-recap"><h2>回顾</h2><p>'+esc(unit.goal)+'</p><p>尝试合上讲解说明方法；仍不清楚的题可以直接标记“仍不懂”，无需先提交。</p>'+(next?link('prep-unit/'+next.id,'下一个单元：'+next.title,'class="prep-primary"'):link('home','返回学习安排','class="prep-primary"'))+'</section></div>';
   document.getElementById('prep-unit-filter').onchange=event=>{const filter=event.target.value,ids=unit.questionIds.filter(id=>filter==='all'||value(map,id)===filter);document.getElementById('prep-unit-questions').innerHTML=ids.length?list(ids,map):'<p class="prep-muted">当前筛选没有题目。</p>'};
   await remember(unit,null,seq);
  }
  async function renderQueue(filter,seq){
   if(!['unseen','unclear'].includes(filter))throw Error('阅读筛选不存在');const map=await states();if(!isCurrent(seq))return;
   const ids=prep.targetQuestionIds.filter(id=>value(map,id)===filter);
   main.innerHTML='<div class="prep-queue">'+link('home','返回学习安排')+head('按阅读状态查看',filter==='unseen'?'还没看过的题':'仍不懂的题',ids.length+' 道题')+'<p class="prep-muted">依据你对当前题目和答案版本的显式标记；不会自动把未提交或做错当作不懂。</p>'+(ids.length?list(ids,map):'<p>当前没有这类题目。</p>')+'</div>';
  }
  async function mountQuestion(q,seq){
   const unit=owner.get(q.id);if(!unit)return;let map=await states();if(!isCurrent(seq))return;
   const index=unit.questionIds.indexOf(q.id),previous=unit.questionIds[index-1],next=unit.questionIds[index+1];
   main.insertAdjacentHTML('afterbegin','<section id="prep-question-tools" aria-label="题目阅读状态">'+link('prep-unit/'+unit.id,'返回单元：'+unit.title,'id="prep-unit-return"')+'<p class="prep-muted">本单元第 '+(index+1)+' / '+unit.questionIds.length+' 题</p><div id="prep-question-progress">'+progress(map,unit.questionIds)+'</div><div class="prep-state-buttons" role="group" aria-label="我的阅读状态">'+Object.entries(stateLabels).map(([state,label])=>'<button type="button" class="secondary" data-prep-state="'+state+'" aria-pressed="'+(value(map,q.id)===state)+'">'+label+'</button>').join('')+'</div><p class="prep-muted">可在提交前标记；理解状态与作答对错分别记录。</p><p id="prep-save-status" role="status">'+(canWrite()?'当前：'+displayLabels[value(map,q.id)]:'当前不能保存阅读状态')+'</p><div class="prep-question-navigation">'+(previous?link('question/'+previous,'上一题','id="prep-previous"'):'<span>本单元首题</span>')+(next?link('question/'+next,'下一题','id="prep-next"'):link('prep-unit/'+unit.id,'返回本单元','id="prep-next"'))+'<button type="button" id="prep-seen-next">'+(next?'看过并下一题':'看过并返回单元')+'</button></div></section>');
   const panel=document.getElementById('prep-question-tools');
   function refresh(){if(!isCurrent(seq)||!panel.isConnected)return;panel.querySelectorAll('[data-prep-state]').forEach(el=>el.setAttribute('aria-pressed',String(value(map,q.id)===el.dataset.prepState)));panel.querySelector('#prep-question-progress').innerHTML=progress(map,unit.questionIds);syncStorageMode()}
   async function write(state,onlyIfUnseen=false){
    if(!canWrite())throw Error('当前不能写入，请先备份已有记录');
    const saved=await getDB().event('prep-reading',{questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,value:state},{onlyIfUnseen});map.set(q.id,saved.value);
   }
   async function act(state,advance){
    if(writing)return;writing=true;ctx.setPending(1);panel.querySelectorAll('button').forEach(el=>el.disabled=true);const status=panel.querySelector('#prep-save-status');status.textContent='正在保存…';
    // Track the whole action before navigation can start. A started mark remains an
    // intentional user action even if the user immediately chooses another route.
    pending=(async()=>{
     await ctx.flushDraft();
     // Display the latest state; the storage transaction also guards seen-next
     // against a newer understanding mark written from another page.
     map=await states();
     if(advance&&value(map,q.id)==='conflict')throw Error('同时间的阅读记录不一致，请先明确选择当前状态');
     if(!advance||value(map,q.id)==='unseen')await write(state,advance);
     if(isCurrent(seq)){refresh();status.textContent='已保存：'+displayLabels[value(map,q.id)]}
    })();
    let saved=false;
    try{await pending;saved=true}catch(error){if(isCurrent(seq)){status.textContent='未保存：'+error.message;refresh()}notice('阅读状态未保存：'+error.message)}finally{pending=Promise.resolve();writing=false;ctx.setPending(-1);syncStorageMode()}
    if(saved&&advance&&isCurrent(seq))await go(next?'question/'+next:'prep-unit/'+unit.id);
   }
   panel.querySelectorAll('[data-prep-state]').forEach(el=>el.onclick=()=>act(el.dataset.prepState,false));
   panel.querySelector('#prep-seen-next').onclick=()=>act('seen',true);syncStorageMode();await remember(unit,q.id,seq);
  }
  function syncStorageMode(){main.querySelectorAll('[data-prep-state],#prep-seen-next').forEach(el=>el.disabled=writing||!canWrite())}
  return {renderHome,renderUnit,renderQueue,mountQuestion,syncStorageMode,flush:()=>pending};
 }
 window.DTHPreparation={create};
})();
