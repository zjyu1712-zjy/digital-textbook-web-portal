/* A mark belongs to its author. Recalculate evidence separately, from immutable attempts only. */
window.DTHMastery=(()=>{
 'use strict';
 const labels={unread:'未学习',read:'已阅读',unclear:'没看懂',practice:'还需巩固',mastered:'已掌握'};
 const filters={all:'全部',weak:'自评薄弱',errors:'近期答错',mastered:'已掌握',unanswered:'有题未答'};
 const empty=()=>({state:'unread',starred:false});
 function points(course,s){
  const list=s.knowledgePoints||course.studyPoints?.[s.id];
  return Array.isArray(list)?list:[];
 }
 const weak=state=>state==='practice'||state==='unclear';
 const recentLimit=5,perPage=8;
 let queue=Promise.resolve();
 function resolve(id,existing,aliases){
  const seen=new Set();
  while(!existing.has(id)&&Object.hasOwn(aliases,id)&&!seen.has(id)){
   seen.add(id);id=aliases[id];
  }
  return existing.has(id)?id:null;
 }
 function states(course,records){
  const sections=new Set(),ids=new Set(),map=new Map(),aliases=course.migrations?.sectionAliases||{};
  for(const c of course.chapters)for(const s of c.sections){
   sections.add(s.id);
   for(const point of points(course,s))ids.add(point.id);
  }
  // Preserve independent streams and the previous tie-breaker, including legacy stars.
  const ordered=records.filter(r=>r.kind==='knowledge-v1'&&(!r.courseId||r.courseId===course.id))
   .sort((a,b)=>String(a.at).localeCompare(String(b.at))||String(a.id).localeCompare(String(b.id)));
  for(const r of ordered){
   const id=ids.has(r.sectionId)?r.sectionId:resolve(r.sectionId,sections,aliases)||r.sectionId;
   const prop=r.property,v=map.get(id)||empty();
   if(prop==='state'?Object.hasOwn(labels,r.value):prop==='starred'&&typeof r.value==='boolean'){
    v[prop]=r.value;v[prop+'At']=r.at;map.set(id,v);
   }
  }
  return map;
 }
 function check(q,a){
  if(!a)return 'unanswered';
  if((q.grading?.kind||'self')==='self')return 'self';
  // Never turn a legacy label, an invalid field, or a disputed result into a grade.
  try{
   const j=a.judgment,r=DTHGrading.grade(q,a.userAnswer);
   if(j?.kind===r.kind&&['correct','incorrect'].includes(r.status)){
    if(j.status===r.status||(!j.status&&j.result===r.result))return r.status;
   }
  }catch{}
  return 'uncertain';
 }
 function attemptsByQuestion(course,attempts,events){
  const selfMarks=new Map();
  for(const e of events){
   if(e.type!=='self-assessment'||(e.courseId&&e.courseId!==course.id))continue;
   const prev=selfMarks.get(e.attemptId);
   if(!prev||e.at>prev.at||e.at===prev.at&&e.id>prev.id)selfMarks.set(e.attemptId,e);
  }
  const map=new Map(course.questions.map(q=>[q.id,{q,attempts:0,history:0}]));
  const aliases=course.migrations?.questionAliases||{},stable=DTHMistakes.stable;
  // Only the latest submitted snapshot of each question can enter the recent window.
  // Compare full snapshots, including links and rules, even if a version bump was missed.
  for(const a of attempts){
   if(a.courseId&&a.courseId!==course.id)continue;
   const item=map.get(resolve(a.questionId,map,aliases));
   if(!item)continue;
   const q=item.q,time=Date.parse(a.submittedAt);
   if(q.id!==a.questionId||a.questionVersion!==q.version||a.referenceAnswerVersion!==q.answer?.version||
    !Number.isFinite(time)||stable(a.questionSnapshot)!==(item.snapshot??=stable(q))||
    stable(a.referenceAnswer)!==(item.reference??=stable(q.answer))){item.history++;continue}
   item.attempts++;
   if(!item.latest||time>item.time||time===item.time&&a.id>item.latest.id){
    item.latest=a;item.time=time;
   }
  }
  for(const [id,{q,attempts,history,latest:a,time}] of map){
   const rating=a&&selfMarks.get(a.id)?.value;
   map.set(id,{id,number:q.number,title:q.title,attempts,history,status:check(q,a),time:time??null,
    rating:['掌握','部分掌握','需重学'].includes(rating)?rating:'',
    viewed:a?.viewedAnswerBeforeSubmission===true,ai:q.answer?.provenance==='ai'});
  }
  return map;
 }
 function summarize(items){
  const details=items.slice().sort((a,b)=>(b.time??-Infinity)-(a.time??-Infinity));
  const recent=details.filter(d=>d.status==='incorrect'||d.status==='correct').slice(0,recentLimit);
  const errors=recent.filter(d=>d.status==='incorrect').length;
  const count=value=>details.filter(d=>d.status===value).length;
  return {questionIds:items.map(d=>d.id),attempts:items.reduce((n,d)=>n+d.attempts,0),
   history:items.reduce((n,d)=>n+d.history,0),graded:recent.length,errors,correct:recent.length-errors,
   viewed:recent.filter(d=>d.viewed).length,ai:recent.filter(d=>d.ai).length,
   self:count('self'),rated:details.filter(d=>d.status==='self'&&d.rating).length,uncertain:count('uncertain'),unanswered:count('unanswered'),
   details:details.map(d=>({...d,recent:recent.includes(d)}))};
 }
 async function read({course,D}){
  const [records,attempts,events]=D.db?await Promise.all(['progress','attempts','events'].map(table=>D.db.list(table))):[[],[],[]];
  const marks=states(course,records),byQuestion=attemptsByQuestion(course,attempts,events);
  const bySection=new Map(),rows=[];
  for(const q of course.questions)for(const sid of new Set(q.knowledgeIds||[])){
   if(!bySection.has(sid))bySection.set(sid,[]);
   bySection.get(sid).push(byQuestion.get(q.id));
  }
  for(const c of course.chapters)for(const s of c.sections){
   const related=bySection.get(s.id)||[];
   function append({id,title},items){
    const mark=marks.get(id)||empty();
    rows.push({id,sectionId:s.id,chapterId:c.id,title,sectionTitle:s.title,chapterTitle:c.title,
     ...mark,weak:weak(mark.state),...summarize(items)});
    marks.delete(id);
   }
   append(s,related);
   for(const point of points(course,s)){
    const ids=new Set(point.questionIds||[]);
    append(point,related.filter(d=>ids.has(d.id)));
   }
  }
  return {rows,unmapped:marks};
 }
 const rows=async ctx=>(await read(ctx)).rows;
 function evidence(row){
  if(!row.questionIds.length)return '暂无明确关联题，可回到原文自评。';
  const parts=[];
  if(row.graded)parts.push('最近 '+row.graded+' 道可判题中，答对 '+row.correct+' 道，答错 '+row.errors+' 道。');
  if(row.viewed)parts.push('其中 '+row.viewed+' 道提交前看过解析。');
  if(row.ai)parts.push(row.ai+' 道按 AI 答案作非官方参考判定。');
  if(row.rated)parts.push(row.rated+' 道已自评。');
  if(row.self>row.rated)parts.push((row.self-row.rated)+' 道需自评。');
  if(row.uncertain)parts.push(row.uncertain+' 道判定待核对。');
  if(row.unanswered)parts.push(row.unanswered+' 道未提交。');
  if(row.history)parts.push(row.history+' 次历史提交与当前题目或答案不符，另存于学习历史。');
  return parts.join('');
 }
 function card(row,{D,esc,link,canWrite}){
  const sid=row.sectionId,isPoint=sid!==row.id;
  const hint=row.errors&&row.state==='mastered'?'你已标为掌握。建议对照错题，检查是否遗漏了条件。':'';
  const review=row.details.find(d=>d.recent&&d.status==='incorrect');
  const next=row.details.find(d=>d.status==='unanswered')||review||row.details.at(-1);
  const descriptions={unanswered:'未提交',self:'需自评',uncertain:'待核对',incorrect:'答错',correct:'答对'};
  const links=row.details.map(d=>{
   const meta=d.status==='self'&&d.rating?['自评 · '+d.rating]:[descriptions[d.status]];
   if(d.time!==null)meta.push(new Date(d.time).toLocaleDateString('zh-CN'),d.attempts+' 次提交');
   if(d.status==='correct'||d.status==='incorrect'){
    if(!d.recent)meta.push('较早作答');
    if(d.ai)meta.push('非官方参考判定');
   }
   if(d.viewed)meta.push('提交前已看解析');
   return '<li data-result="'+d.status+'">'+link('question/'+d.id,d.number+' · '+d.title)+
    '<span>'+esc(meta.join(' · '))+'</span>'+(d.history||d.attempts?link('history/'+d.id,'历次作答'):'')+'</li>';
  });
  return '<article class="mastery-row" data-mastery-id="'+esc(row.id)+'" data-state="'+row.state+'">'+
   '<div class="mastery-breadcrumb">'+esc(row.chapterTitle)+(isPoint?' / '+esc(row.sectionTitle)+' · 知识点':' · 小节')+'</div>'+
   '<h3>'+esc(row.title)+'</h3><div class="mastery-compare">'+
   '<label>我的自评<select data-mastery-mark="'+esc(row.id)+'" aria-label="'+esc(row.title)+' 的自评"'+(canWrite()?'':' disabled')+'>'+
   Object.entries(labels).map(([value,label])=>'<option value="'+value+'"'+(row.state===value?' selected':'')+'>'+label+'</option>').join('')+
   '</select></label><div><strong>关联练习</strong><p>'+(!D.db?'当前无法读取作答记录。':evidence(row))+'</p>'+
   (hint?'<p class="mastery-cue">'+hint+'</p>':'')+'</div></div>'+
   '<div class="mastery-links">'+link('chapter/'+row.chapterId+'/'+sid,'复习知识点')+
   (review?link('history/'+review.id,'查看错题'):'')+(next?link('question/'+next.id,'继续练习'):'')+'</div>'+
   (links.length&&D.db?'<details><summary>逐题查看（'+links.length+'）</summary><ul>'+links.join('')+'</ul></details>':'')+'</article>';
 }
 async function mount(host,ctx){
  const {course,D,esc,link,canWrite,notice}=ctx;
  const panel=document.createElement('section');
  panel.id='mastery-panel';panel.setAttribute('aria-label','知识点掌握度');
  host.replaceChildren(panel);
  const {rows,unmapped}=await read(ctx);
  if(!host.contains(panel))return;
  let filter=Object.hasOwn(filters,ctx.masteryFilter)?ctx.masteryFilter:'all',page=0;
  const matches=(r,key)=>key==='all'||key==='weak'&&r.weak||key==='errors'&&r.errors>0||
   key==='mastered'&&r.state===key||key==='unanswered'&&r.unanswered>0;
  panel.innerHTML='<div class="mastery-tools"><label>查看章节<select id="mastery-chapter"><option value="">全书</option>'+
   course.chapters.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.title)+'</option>').join('')+'</select></label>'+
   '<div id="mastery-filters" role="group" aria-label="按掌握情况筛选"></div></div>'+
   '<div class="mastery-intro">自评由你决定。每道题只看当前版本的最后一次提交，取最近 '+recentLimit+' 道可判题。小节和细分知识点分别标记，关联题可以重叠。</div>'+
   '<div id="mastery-status" role="status"></div><div id="mastery-list"></div><div id="mastery-pagination"></div>'+
   (unmapped.size?'<details id="mastery-legacy"><summary>旧版标记待核对（'+unmapped.size+'）</summary>'+
    '<p>旧版编号在本版没有对应内容，保留原记录，暂不计入自评。</p><ul>'+
    [...unmapped].map(([id,v])=>'<li>'+esc(id)+' · '+labels[v.state]+(v.starred?' · 已收藏':'')+'</li>').join('')+'</ul></details>':'')+
   '<div class="mastery-links">'+link('mistakes','全部错题')+link('history','学习历史')+link('backup','备份与恢复')+'</div>';
  const el=id=>panel.querySelector('#mastery-'+id),chapter=el('chapter'),list=el('list'),status=el('status');
  if(ctx.masteryChapter&&course.chapters.some(c=>c.id===ctx.masteryChapter))chapter.value=ctx.masteryChapter;
  const draw=()=>{
   const current=rows.filter(r=>!chapter.value||r.chapterId===chapter.value);
   el('filters').innerHTML=Object.entries(filters).map(([key,label])=>
    '<button type="button" data-mastery-filter="'+key+'" aria-pressed="'+(filter===key)+'"'+
     (!D.db&&key!=='all'?' disabled':'')+'>'+label+(D.db?' '+current.filter(r=>matches(r,key)).length:'')+'</button>').join('');
   const chosen=current.filter(r=>matches(r,filter)),last=Math.max(0,Math.ceil(chosen.length/perPage)-1);
   page=Math.min(last,page);
   list.innerHTML=chosen.slice(page*perPage,page*perPage+perPage).map(r=>card(r,ctx)).join('')||
    '<p>当前范围没有符合条件的条目。</p>';
   const button=(label,step,disabled)=>'<button type="button" class="secondary" data-mastery-step="'+step+'"'+(disabled?' disabled':'')+'>'+label+'</button>';
   el('pagination').innerHTML=last?button('上一页',-1,page===0)+'第 '+(page+1)+' / '+(last+1)+' 页'+button('下一页',1,page===last):'';
   status.textContent=canWrite()?'':D.db?'只读模式，无法修改标记。':'本地存储不可用，无法读取和保存个人标记。';
  };
  draw();
  chapter.onchange=()=>{page=0;draw()};
  el('filters').onclick=e=>{
   const choice=e.target.closest('[data-mastery-filter]');
   if(!choice)return;
   filter=choice.dataset.masteryFilter;page=0;draw();
   el('filters').querySelector('[aria-pressed=true]').focus({preventScroll:true});
  };
  el('pagination').onclick=e=>{
   const next=e.target.closest('[data-mastery-step]');
   if(!next)return;
   page+=Number(next.dataset.masteryStep);draw();
   chapter.focus({preventScroll:true});panel.scrollIntoView({block:'start'});
  };
  list.onchange=e=>{
   const select=e.target.closest('[data-mastery-mark]');
   if(!select)return;
   const row=rows.find(r=>r.id===select.dataset.masteryMark),value=select.value;
   if(!row||!Object.hasOwn(labels,value)||!canWrite()){draw();return}
   select.disabled=true;D.pending++;status.textContent='保存中…';
   queue=queue.then(async()=>{
    try{
     const saved=await D.db.knowledge(row.id,'state',value,row.stateAt);
     row.state=saved.value;row.stateAt=saved.at;row.weak=weak(saved.value);
     if(row.id===row.sectionId)await DTHStudy.reload();
     if(!panel.isConnected)return;
     const opened=new Set([...list.querySelectorAll('details[open]')].map(d=>d.closest('[data-mastery-id]').dataset.masteryId));
     draw();
     for(const item of list.children){
      if(opened.has(item.dataset.masteryId))item.querySelector('details').open=true;
      if(item.dataset.masteryId===row.id&&document.activeElement===document.body)item.querySelector('select').focus({preventScroll:true});
     }
     status.textContent='已保存「'+row.title+'」的标记。';
    }catch(error){
     draw();status.textContent='保存或核对标记失败。';notice(status.textContent+error.message);
    }finally{D.pending--}
   });
  };
 }
 return {mount,states,rows,flush:()=>queue};
})();
