/* Bind the source index to the historical solution, never to a different edition. */
window.DTHParts=(()=>{
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const titles={original:'原资料答案',teacher:'教师提供答案',ai:'AI生成参考答案，非官方答案，请结合教材与课程要求核对。',unconfirmed:'来源未确认参考答案'};
 function valid(q,s){
  if(!s||s.qid!==q.id||s.version!==q.version||s.answer!==q.answer?.version||!Array.isArray(s.rows)||!Array.isArray(q.parts)||s.rows.length!==q.parts.length)return false;
  return s.rows.every((a,i)=>a&&a.part===q.parts[i].id&&['ready','pending','missing'].includes(a.status)&&
   Object.hasOwn(titles,a.provenance)&&Array.isArray(a.blocks)&&a.blocks.every(k=>Number.isInteger(k)&&k>=0&&k<q.answer.blocks.length)&&
   Array.isArray(a.sourceRefs)&&a.sourceRefs.every(r=>r&&typeof r.sourceId==='string'&&typeof r.locator==='string')&&
   (a.status==='ready'?a.blocks.length>0:typeof a.reason==='string'&&a.reason.trim()));
 }
 function snapshot(q){
  const course=window.DTH?.course,byPart=course?.partSolutions?.[q.id];
  if(!byPart||!q.answer)return null;
  const data={qid:q.id,version:q.version,answer:q.answer.version,rows:q.parts.map(p=>{
    const r=byPart[p.id];
    return r&&{part:p.id,blocks:r.blocks||[],sourceRefs:r.sourceRefs||[],status:r.status,reason:r.reason||'',provenance:r.provenance};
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
    (r.blocks.length?'<small>对应下方解析第 '+r.blocks.map(k=>k+1).join('、')+' 块</small>':'')+
    r.sourceRefs.map(t=>'<small>'+esc(t.sourceId)+' · '+esc(t.locator)+'</small>').join('')+'</div>').join('')+'</details>';
 }
 function coverage(d){
  const r=d.validation?.sourceIntegrity;
  if(!r||r.status==='not-configured')return '<p class="note">本版未启用逐页反查，参见原有资料清单与核查范围。</p>';
  return '<details class="part-sources"'+(r.status==='pass'?'':' open')+'><summary>原页反查与小问核对 · '+(r.status==='pass'?'结构匹配':'仍有待核项')+'</summary>'+
   '<p>原始页或文本单元 '+esc(r.pages)+' · 识别题目候选 '+esc(r.candidates)+' · 已绑定解析的小问 '+esc(r.verifiedParts)+' / '+esc(r.parts)+'</p>'+
   '<small>仅反映已核查的材料范围。候选识别可能漏掉图像和非常规编号，解答与原资料仍须逐项对读。</small>'+
   (r.errors||[]).map(e=>'<p>'+esc(e)+'</p>').join('')+'</details>';
 }
 return {valid,snapshot,render,label,coverage};
})();
