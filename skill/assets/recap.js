/* Quick review is a view of existing sections, never an additional source or answer key. */
window.DTHRecap=(()=>{
 'use strict';
 const kinds={basis:'math',ledger:'accounting',evidence:'theory',sample:'statistics',multiplier:'models'};
 const guides={
  math:'符号与条件 · 哪一步需要额外假设？',
  theory:'原理与材料 · 哪些事实支撑结论？',
  models:'模型与假设 · 哪个量变了，哪些量保持不变？',
  accounting:'业务与账户 · 交易如何影响科目和余额？',
  statistics:'数据与方法 · 结果能解释到什么范围？',
  general:'概念与应用 · 在什么条件下成立？'
 };
 const origins={textbook_example:'原例题',textbook_exercise:'原书练习',teacher_exercise:'教师习题',
  auxiliary_exercise:'辅助练习',exam:'试题',ai_supplement:'AI 自编'};
 const PAGE=8;
 let active;
 function discipline(course,s){
  const kind=s.teaching?.experiment?.kind;
  if(Object.hasOwn(kinds,kind))return kinds[kind];
  const subjects=(course.disciplines||[]).filter(k=>k!=='general'&&Object.hasOwn(guides,k));
  return subjects.length===1?subjects[0]:'general';
 }
 // Keep all marked paragraphs, complete formula groups with their context, and the actual
 // exhibits for disciplines that rely on them. No keyword search or sentence truncation.
 function points(section,d){
  const bs=section.blocks||[], keep=new Set();
  const formula=b=>b.type==='math'||b.type==='matrix'||b.runs?.some(r=>r.type==='math');
  const exhibit=b=>b.type==='diagram'||b.type==='image'||b.type==='table'&&
   ['math','accounting','models','statistics'].includes(d);
  const cue=b=>b.type==='paragraph'&&b.tone;
  const context=b=>b?.type==='paragraph'||b?.type==='list';
  for(const [i,b] of bs.entries()){
   if(cue(b)||formula(b)||exhibit(b)||b.type==='details')keep.add(i);
   if(formula(b)||exhibit(b)){
    if(context(bs[i-1]))keep.add(i-1);
    if(context(bs[i+1]))keep.add(i+1);
   }
  }
  // A legacy course has no editorial shortcuts. Keep all context with its claims.
  if(!bs.some(cue))return bs;
  // Do not present a definition without its surrounding qualifications or exceptions.
  for(let i=0;i<bs.length;i++)if(cue(bs[i])){
   if(context(bs[i-1])&&['definition','condition','method'].includes(bs[i].tone))keep.add(i-1);
   if(context(bs[i+1])&&bs[i].tone==='definition')keep.add(i+1);
  }
  // Structured solutions in nested disclosure blocks stay collapsed.
  return bs.filter((b,i)=>keep.has(i));
 }
 function index(ctx){
  const {course}=ctx,items=[],byId=new Map(),ref=new Set(),integrated=new Set();
  const featured=new Set((course.preparation?.units||[]).flatMap(u=>u.representativeQuestionIds||[]));
  for(const row of course.learningMap||[]){
   const destination=row.disposition==='reference-only'?ref:integrated;
   for(const k of ['explanationTargets','summaryTargets','emphasisTargets']){
    for(const id of row[k]||[])destination.add(id);
   }
  }
  const onlyReference=id=>ref.has(id)&&!integrated.has(id);
  for(const c of course.chapters)for(const s of c.sections){
   const item={c,s,d:discipline(course,s),reference:onlyReference(s.id),questions:[]};
   items.push(item);byId.set(s.id,item);
  }
  for(const q of course.questions){
   if(onlyReference(q.id))continue;
   for(const id of new Set(q.knowledgeIds||[]))byId.get(id)?.questions.push(q);
  }
  // Preserve source ordering within each group. Never infer an exam frequency.
  const rank=q=>q.origin==='textbook_example'?0:featured.has(q.id)?1:2;
  for(const item of items)item.questions.sort((a,b)=>rank(a)-rank(b));
  const availability=new Map((course.validation?.chapterStatus?.chapters||[]).map(ch=>[ch.chapterId,ch.availability]));
  return {items,byId,featured,availability};
 }
 function sectionHTML(v,item){
  const {esc,blocks,link,source}=v.ctx,{s,c,d,reference,questions}=item;
  const route='chapter/'+c.id+'/'+s.id;
  const original=link(route,reference?'查看对照资料':'回到原文','class="recap-original"');
  const t=s.teaching, recall=t?.check?.prompt||t?.question;
  const start='<article class="recap-item" data-discipline="'+d+'" data-section-id="'+esc(s.id)+
   '" data-chapter-id="'+esc(c.id)+'" id="recap-'+esc(s.id)+'">'+
   '<div class="recap-meta"><span>'+esc(c.title)+'</span>'+original+'</div><h2>'+esc(s.title)+'</h2>';
  const end=source(s.sourceRefs)+window.DTHStudy.marks(s.id)+'</article>';
  if(reference)return start+'<p class="recap-note">仅供对照 · 按资料约定保留原文入口。</p>'+end;
  const prompt=recall?'<div class="recap-prompt"><span>'+(t.origin==='ai'?'AI 辅助提问':'据本节改编')+
   '</span><strong>'+esc(recall)+'</strong></div>':'';
  const selected=points(s,d);
  // Preserve source ordinals even when identical paragraphs have different roles.
  const indices=new Map(s.blocks.map((b,i)=>[b,i]));
  const body='<div class="lesson-body recap-point" data-block-indices="'+selected.map(b=>indices.get(b)).join(',')+'">'+blocks(selected)+'</div>';
  const check=t?.check?'<details class="recap-reflect"><summary>核对思路</summary><p>'+esc(t.check.reason)+'</p></details>':'';
  const terms=t?.terms?.length?'<details class="recap-terms"><summary>辨析术语 · '+
   t.terms.map(x=>esc(x.label)).join('、')+'</summary><dl>'+t.terms.map(x=>'<dt>'+esc(x.label)+'</dt><dd>'+esc(x.meaning)+'</dd>').join('')+
   '</dl></details>':'';
  const more=selected.length<(s.blocks||[]).length?
   '<details class="recap-evidence"><summary>展开本节完整正文</summary><div class="lesson-body"></div></details>':'';
  const exercises=questions.map(q=>{
   const kind=Object.hasOwn(origins,q.origin)?origins[q.origin]:'关联题';
   return link('question/'+q.id,kind+(v.featured.has(q.id)?' · 代表题':'')+'　'+q.number+'　'+q.title,
    'class="recap-exercise"');
  }).join('');
  return start+'<p class="recap-guide">'+guides[d]+'</p>'+prompt+body+check+terms+more+
   (exercises?'<div class="recap-practice"><span>再练一次</span>'+exercises+'</div>':'')+end;
 }
 function selectedItems(v){
  return v.items.filter(({s,c})=>{
   if(v.chapter&&v.chapter!==c.id)return false;
   const mark=v.ctx.states.get(s.id);
   if(v.filter==='starred')return mark?.starred;
   if(v.filter==='weak')return ['practice','unclear'].includes(mark?.state);
   return true;
  });
 }
 function pageItems(v){
  const matches=selectedItems(v);
  v.total=matches.length;
  v.page=Math.max(0,Math.min(v.page,Math.ceil(v.total/PAGE)-1));
  return matches.slice(v.page*PAGE,(v.page+1)*PAGE);
 }
 function count(v){
  const start=PAGE*v.page;
  return (v.total>PAGE?(start+1)+'–'+Math.min(v.total,start+PAGE)+' / ': '共 ')+v.total+' 节';
 }
 function view(v){
  const {course,esc,link}=v.ctx;
  const missing=course.chapters.filter(c=>!v.chapter||v.chapter===c.id).map(c=>{
   const a=v.availability.get(c.id);
   if(!c.pending&&(!a||a.status==='ready'))return '';
   const reason=c.pending?.reason||a?.blockingItems?.[0]?.message||'部分内容待核对';
   return '<p class="warning">'+link('chapter/'+c.id,c.title)+' · '+esc(reason)+'</p>';
  }).join('');
  let html=missing+v.visible.map(item=>sectionHTML(v,item)).join('');
  if(!v.total){
   const note=v.filter==='weak'?'没有标记为“没看懂”或“还需巩固”的小节。':
    v.filter==='starred'?'还没有收藏。学习时点按小节下方的“收藏”，就能在这里找到它。':'当前范围没有可复习的小节。';
   html+='<p class="recap-note">'+note+'</p>';
  }
  if(v.total>PAGE)html+='<div class="recap-pages"><button class="secondary" type="button" data-recap-page="-1"'+
   (v.page?'':' disabled')+'>上一页</button><span>'+count(v)+'</span><button class="secondary" type="button" data-recap-page="1"'+
   ((v.page+1)*PAGE>=v.total?' disabled':'')+'>下一页</button></div>';
  return html;
 }
 function render(ctx){
  const {course,esc,chapterId,sectionId}=ctx;
  const v=active={ctx,...index(ctx),chapter:chapterId||'',filter:'all',page:0};
  const target=v.byId.get(sectionId);
  if((chapterId&&!course.chapters.some(c=>c.id===chapterId))||
     (sectionId&&(!target||target.c.id!==chapterId)))throw Error('复习位置不存在，请从当前教材目录重新选择。');
  if(target)v.page=Math.floor(selectedItems(v).indexOf(target)/PAGE);
  v.visible=pageItems(v);
  return '<section class="recap" aria-label="知识点复习">'+
   '<div class="recap-picker"><label>复习范围<select id="recap-chapter"><option value="">全书</option>'+
   course.chapters.map(c=>'<option value="'+esc(c.id)+'"'+(v.chapter===c.id?' selected':'')+'>'+esc(c.title)+'</option>').join('')+
   '</select></label><label>我的标记<select id="recap-filter"><option value="all">全部</option>'+
   '<option value="weak">没看懂或需巩固</option><option value="starred">已收藏</option></select></label>'+
   '<output id="recap-count" aria-live="polite">'+count(v)+'</output></div>'+
   '<p class="recap-note">先试着回想，再核对要点与适用条件。可回原文查看完整推导、图解和例题。</p>'+
   '<div id="recap-list" tabindex="-1">'+view(v)+'</div></section>';
 }
 function hydrate(v,details){
  if(!details.matches('.recap-evidence')||!details.open)return;
  const slot=details.querySelector('.lesson-body');
  if(!slot.hasChildNodes()){
   const item=v.byId.get(details.closest('.recap-item').dataset.sectionId);
   slot.innerHTML=v.ctx.blocks(item.s.blocks);
  }
 }
 // Save the controls alongside the text anchor. Never persist source text or import selectors.
 function snapshot(){
  const v=active;
  if(!v?.root?.isConnected)return;
  const expanded=[];
  for(const item of v.root.querySelectorAll('.recap-item')){
   for(const detail of item.querySelectorAll(':scope>details[open]')){
    expanded.push([item.dataset.sectionId,detail.className]);
   }
  }
  return {chapter:v.chapter,filter:v.filter,page:v.page,expanded};
 }
 function restore(s){
  const v=active;
  if(!v?.root?.isConnected||!s||!['all','weak','starred'].includes(s.filter)||
     !(s.chapter===''||v.ctx.course.chapters.some(c=>c.id===s.chapter))||!Number.isSafeInteger(s.page)||s.page<0)return;
  v.chapter=s.chapter;v.filter=s.filter;v.page=s.page;
  v.root.querySelector('#recap-chapter').value=v.chapter;
  v.root.querySelector('#recap-filter').value=v.filter;
  refresh();
  if(!Array.isArray(s.expanded))return;
  const expanded=s.expanded.slice(0,PAGE*5);
  for(const item of v.root.querySelectorAll('.recap-item')){
   for(const detail of item.querySelectorAll(':scope>details')){
    if(expanded.some(pair=>Array.isArray(pair)&&pair[0]===item.dataset.sectionId&&pair[1]===detail.className)){
     detail.open=true;hydrate(v,detail);
    }
   }
  }
 }
 function refresh(states,force=false){
  const v=active;
  if(!v?.root?.isConnected)return;
  if(states)v.ctx.states=states;
  const before=v.visible,total=v.total,visible=pageItems(v);
  v.root.querySelector('#recap-count').textContent=count(v);
  if(!force&&total===v.total&&visible.length===before.length&&visible.every((item,i)=>item===before[i]))return;
  v.visible=visible;
  v.root.querySelector('#recap-list').innerHTML=view(v);
 }
 function ensure(id){
  const v=active;
  if(!v?.root?.isConnected||!v.byId.has(id))return;
  if(v.visible.some(item=>item.s.id===id))return;
  const item=v.byId.get(id);
  if(v.chapter&&v.chapter!==item.c.id)v.chapter=item.c.id;
  if(!selectedItems(v).includes(item))v.filter='all';
  v.page=Math.floor(selectedItems(v).indexOf(item)/PAGE);
  v.root.querySelector('#recap-chapter').value=v.chapter;
  v.root.querySelector('#recap-filter').value=v.filter;
  refresh(null,true);
 }
 function current(){
  const root=active?.root;
  if(!root?.isConnected)return null;
  const box=[...root.querySelectorAll('.recap-item')].find(el=>el.getBoundingClientRect().bottom>0);
  return box?{sectionId:box.dataset.sectionId,chapterId:box.dataset.chapterId}:null;
 }
 function mount(main){
  const v=active,root=v.root=main.querySelector('.recap');
  const save=()=>{
   if(root.isConnected&&v.ctx.D?.ready&&v.ctx.savePosition){
    v.ctx.D.pending++;
    v.ctx.savePosition().finally(()=>v.ctx.D.pending--);
   }
  };
  root.querySelector('#recap-chapter').onchange=e=>{v.chapter=e.target.value;v.page=0;refresh(null,true);save()};
  root.querySelector('#recap-filter').onchange=e=>{v.filter=e.target.value;v.page=0;refresh(null,true);save()};
  root.addEventListener('click',e=>{
   const jump=e.target.closest('[data-recap-page]');
   if(!jump)return;
   v.page+=Number(jump.dataset.recapPage);refresh(null,true);
   const list=root.querySelector('#recap-list');
   list.focus({preventScroll:true});list.scrollIntoView({block:'start'});
   save();
  });
  // Only lay out a second copy of long proofs, figures and tables on demand.
  root.addEventListener('toggle',e=>{
   hydrate(v,e.target);
   if(e.target.matches('.recap-item>details'))save();
  },true);
 }
 return {render,mount,refresh,ensure,current,snapshot,restore};
})();
