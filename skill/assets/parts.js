/* Bind the source index to the historical solution, never to a different edition. */
window.DTHParts=(()=>{
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const titles={original:'原资料答案',teacher:'教师提供答案',ai:'AI生成参考答案，非官方答案，请结合教材与课程要求核对。',unconfirmed:'来源未确认参考答案'};
 function valid(q,s){
  if(!s||s.qid!==q.id||s.version!==q.version||s.answer!==q.answer?.version||!Array.isArray(s.rows)||!Array.isArray(q.parts)||s.rows.length!==q.parts.length)return false;
  return s.rows.every((a,i)=>a&&a.part===q.parts[i].id&&['ready','pending','missing'].includes(a.status)&&
   Object.hasOwn(titles,a.provenance)&&Array.isArray(a.blocks)&&a.blocks.every(k=>Number.isInteger(k)&&k>=0&&k<q.answer.blocks.length)&&
   (!Object.hasOwn(a,'conclusion')||validTarget(q,a))&&
   Array.isArray(a.sourceRefs)&&a.sourceRefs.every(r=>r&&typeof r.sourceId==='string'&&typeof r.locator==='string')&&
   (a.status==='ready'?a.blocks.length>0:typeof a.reason==='string'&&a.reason.trim()));
 }
 function validTarget(q,row){
  const c=row.conclusion;
  if(!Number.isInteger(c?.block)||!row.blocks.includes(c.block))return false;
  const block=q.answer.blocks[c.block];
  if(!block)return false;
  const text=block.runs?.map(r=>r.tex||r.text||'').join('')||block.text||block.tex||'';
  return c.quote===undefined?block.type!=='paragraph':typeof c.quote==='string'&&!!c.quote.trim()&&text.includes(c.quote);
 }
 function snapshot(q){
  const course=window.DTH?.course,byPart=course?.partSolutions?.[q.id];
  if(!byPart||!q.answer)return null;
  const data={qid:q.id,version:q.version,answer:q.answer.version,rows:q.parts.map(p=>{
    const r=byPart[p.id];
    return r&&{part:p.id,blocks:r.blocks||[],sourceRefs:r.sourceRefs||[],status:r.status,reason:r.reason||'',provenance:r.provenance,...(r.conclusion?{conclusion:r.conclusion}:{})};
  })};
  return valid(q,data)?structuredClone(data):null;
 }
 function label(q,s=snapshot(q)){
  if(!valid(q,s))return '';
  return new Set(s.rows.map(a=>a.provenance)).size>1?'各小问答案来源不同，请逐问核对':'';
 }
 function render(q,s=snapshot(q)){
  if(!valid(q,s))return '';
  const mixed=label(q,s),issue=s.rows.some(r=>r.status!=='ready');
  if(s.rows.length===1&&!issue&&s.rows[0].provenance===q.answer.provenance)return '';
  return '<details class="part-sources"'+(mixed||issue?' open':'')+'><summary>逐问解析与出处 · '+s.rows.length+' 问</summary>'+
   s.rows.map((r,i)=>'<div class="part-row"><b>'+esc(q.parts[i].label||'第 '+(i+1)+' 问')+'</b> · '+
    (r.status==='ready'?titles[r.provenance]:'<strong>待核对</strong> · '+esc(r.reason))+
    (r.conclusion?'<button type="button" data-solution-block="'+r.conclusion.block+'" data-quote="'+esc(r.conclusion.quote||'')+'" class="solution-jump" data-k-skip>定位结论 ↘</button>':'')+
    (r.blocks.length?'<small>对应下方解析第 '+r.blocks.map(k=>k+1).join('、')+' 块</small>':'')+
    r.sourceRefs.map(t=>'<small>'+esc(t.sourceId)+' · '+esc(t.locator)+'</small>').join('')+'</div>').join('')+'</details>';
 }
 if(typeof document!=='undefined')document.addEventListener('click',e=>{
  const button=e.target.closest?.('[data-solution-block]');
  if(!button)return;
  let el=button.closest('.part-sources')?.nextElementSibling;
  for(let i=Number(button.dataset.solutionBlock);i>0&&el;i--)el=el.nextElementSibling;
  if(!el)return;
  if(el.tagName==='DETAILS')el.open=true;
  const quote=button.dataset.quote;
  if(quote&&window.CSS?.highlights&&window.Highlight&&el.textContent.includes(quote)){
   const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
   const start=el.textContent.indexOf(quote),end=start+quote.length,range=new Range();
   let offset=0;
   while(walker.nextNode()){
    const node=walker.currentNode,n=offset+node.length;
    if(start>=offset&&start<n)range.setStart(node,start-offset);
    if(end>offset&&end<=n){
     range.setEnd(node,end-offset);
     const marker=new Highlight(range);
     CSS.highlights.set('answer-conclusion',marker);
     setTimeout(()=>{if(CSS.highlights.get('answer-conclusion')===marker)CSS.highlights.delete('answer-conclusion')},2600);
     break;
    }
    offset=n;
   }
  }
  el.classList.add('solution-focus');
  el.scrollIntoView({block:'center'});
  setTimeout(()=>el.classList.remove('solution-focus'),2600);
 });
 // Compare major and minor separately. A new minor must retain earlier audit rows.
 function atLeast(profile,major,minor){
  const m=/^(\d+)\.(\d+)$/.exec(profile);
  return !!m&&(+m[1]>major||(+m[1]===major&&+m[2]>=minor));
 }
 function verification(d,r){
  if(!atLeast(r.profile,3,2))return '';
  const g=d.validation.gradeChecks||{};
  const info='<p>高风险排除已复核 '+esc(r.reviewedExclusions)+' / '+esc(r.highRiskExclusions)+
   ' · 排除段落另含 '+esc(r.excludedSentences)+' 句，不计入正文定位。</p>'+
   '<p>候选题已收录 '+esc(r.mappedCandidates)+' · 已排除 '+esc(r.excluded)+
   (r.sourceLeaves?' · 原文编号小问已对照 '+esc(r.mappedLeaves)+' / '+esc(r.sourceLeaves):'')+'</p>';
  if(!Number.isInteger(g.checkedSteps))return info;
  const summary='<p>逐步复算 · 自动核对 '+esc(g.checkedSteps)+' 处 · 逐式复核 '+esc(g.reviewedSteps)+
   ' 处 · 待核 '+esc(g.pendingSteps)+' 处 · 冲突 '+esc(g.failedSteps)+' 处</p>';
  if(!g.stepReview?.length)return info+summary;
  const where=new Map();
  for(const c of d.chapters)for(const s of c.sections)where.set(s.id,[s.title,'focus/'+c.id+'/'+s.id]);
  for(const q of d.questions)where.set(q.id,[q.number||q.title||q.id,'question/'+q.id]);
  const rows=g.stepReview.map(x=>{
   const target=where.get(x.targetId);
   const name=target?'<a href="#'+esc(target[1])+'">'+esc(target[0])+'</a>':esc(x.targetId);
   const source={body:'正文',teaching:'教学图解',answer:'解析',activeQuestion:'题目训练',activeSection:'课内训练',deepReading:'深度讲解',recall:'回忆'}[x.scope]||'补充';
   const path=(x.path||[]).filter(Number.isInteger).map(n=>n+1).join(' / ');
   return '<li>'+name+' · '+source+(path?' '+path:'')+' · 第 '+esc(x.ordinal)+' 处 · '+
    ({reviewed:'已复核',failed:'冲突'}[x.status]||'待核')+'</li>';
  });
  return info+summary+'<details class="check-list"><summary>查看逐式复核位置</summary><ol>'+rows.join('')+'</ol></details>';
 }
 function coverage(d){
  const r=d.validation?.sourceIntegrity;
  if(!r||r.status==='not-configured')return '<p class="note">本版未启用逐页反查，参见原有资料清单与核查范围。</p>';
  return '<details class="part-sources"'+(r.status==='pass'?'':' open')+'><summary>原页反查与小问核对 · '+(r.status==='pass'?'结构匹配':'仍有待核项')+'</summary>'+
   '<p>原始页或文本单元 '+esc(r.pages)+' · 识别题目候选 '+esc(r.candidates)+' · 已绑定解析的小问 '+esc(r.verifiedParts)+' / '+esc(r.parts)+'</p>'+
   (atLeast(d.sourceIntegrity?.profile,2,7)?'<p>各问结论已定位 '+Object.values(d.partSolutions||{}).flatMap(g=>Object.values(g)).filter(x=>x.status==='ready'&&x.conclusion).length+' / '+esc(r.parts)+' · 另查图表、定义等候选 '+esc(r.fragments||0)+' 项</p>':'')+
   (atLeast(r.profile,2,8)?'<p>原段共 '+esc(r.paragraphs)+' 处 · 已关联 '+esc(r.mappedParagraphs)+' 处 · 说明排除理由 '+esc(r.excludedParagraphs)+' 处 · 已核对回答要素 '+esc(r.requirements)+' 项</p>':'')+
   (atLeast(r.profile,2,9)?'<p>已定位原句 '+esc(r.locatedSentences)+' / '+esc(r.sentences)+
    (d.validation.gradeChecks?.status==='pass'?' · 核对客观字段 '+esc(d.validation.gradeChecks.fields)+' 项 · 按题设复算 '+esc(d.validation.gradeChecks.recomputed)+' 项':'')+'</p>':'')+
   (atLeast(r.profile,3,0)&&r.visuals?'<p>原图表核对 '+esc(r.verifiedVisuals)+' / '+esc(r.visuals)+' · 其中视觉复核 '+esc(r.manualVisuals)+'</p>':'')+
   (r.profile==='3.1'&&Number.isInteger(d.validation.gradeChecks?.checkedSteps)?
    '<p>逐步复算 · 已核对 '+esc(d.validation.gradeChecks.checkedSteps)+' 处等式，另有 '+esc(d.validation.gradeChecks.uncheckedSteps)+' 处未自动判定。</p>':'')+
   verification(d,r)+
   '<small>仅反映已核查的材料范围。候选识别可能漏掉图像和非常规编号，解答与原资料仍须逐项对读。</small>'+
   (r.errors||[]).map(e=>'<p>'+esc(e)+'</p>').join('')+'</details>';
 }
 return {valid,snapshot,render,label,coverage};
})();
