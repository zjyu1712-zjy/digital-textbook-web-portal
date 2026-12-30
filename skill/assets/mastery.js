/* A mark belongs to its author. Recalculate evidence separately, from immutable attempts only. */
window.DTHMastery=(()=>{
 'use strict';
 const labels={unread:'未学习',read:'已阅读',unclear:'没看懂',practice:'还需巩固',mastered:'已掌握'};
 const filters={all:'全部',weak:'自评薄弱',errors:'近期答错',mastered:'已掌握',unanswered:'有题未答'};
 const transferLabels={numbers:'同型换数',conditions:'条件辨析',method:'方法选择',combined:'综合应用'};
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
   if(r.kind==='mixed'&&r.status==='self'&&j?.kind===r.kind&&j.status==='self'&&
      DTHMistakes.stable(j.parts)===DTHMistakes.stable(r.parts))return 'self';
   if(j?.kind===r.kind&&['correct','incorrect'].includes(r.status)){
    if(j.status===r.status||(!j.status&&j.result===r.result))return r.status;
   }
  }catch{}
  return 'uncertain';
 }
 // Training snapshots are never counted as submitted questions or manual mastery.
 function training(course,events,store){
  const seen=new Set(),hinted=new Set(),rows=new Map(),causes=new Map(),firstCheck=new Map();
  const sorted=events.filter(e=>e.type==='active-v1'&&e.courseId===course.id&&e.key?.scope==='question'&&e.data)
    .sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
  for(const e of sorted){
   const k=store?.currentKey(e.key),d=e.data;
   if(!k)continue;
   const id=k.target,aid=k.attempt||d.attempt;
   if(course.activeVersions?.[id]!==k.version)continue;
   if(k.kind==='cause'&&e.action==='mark'&&aid&&DTHPractice.validCause(d.cause)){
    if(!causes.has(id))causes.set(id,new Map());
    const point=d.partId?course.active?.questions?.[id]?.parts?.[d.partId]:d.pointId;
    causes.get(id).set(aid,{id:e.id,at:e.at,cause:d.cause,point,section:d.sectionId});
   }
   if(!['steps','variant'].includes(k.kind))continue;
   const steps=k.kind==='steps',cfg=course.active?.questions?.[id],units=steps?cfg?.steps:cfg?.variants;
   const item=steps?(Array.isArray(d.items)&&d.items.find(v=>v?.id===d.itemId)):d;
   const pos=units?.findIndex(s=>s.id===item?.id&&!s.questionId);
   if(!(pos>=0)||(!steps&&k.id!==item.id))continue;
   const spec=units[pos],token=JSON.stringify([id,k.kind,item.id]);
   if(!steps&&['hint','reveal','submit'].includes(e.action)){
    if(!firstCheck.has(token))firstCheck.set(token,e.at);
    else if(firstCheck.get(token)===e.at){
     // A hint and a correct response on the same clock tick have no
     // reliable order. Do not use random event IDs to award transfer.
     const previous=rows.get(id)?.get(token);
     if(previous){previous.firstBlind=false;previous.blind=false;previous.assistance='首次顺序待核对'}
    }
   }
   if(e.action==='hint'){hinted.add(token);continue}
   if(e.action==='reveal'){seen.add(token);continue}
   if(!['submit','rate'].includes(e.action))continue;
   if(!rows.has(id))rows.set(id,new Map());
   const out=rows.get(id);
   if(e.action==='rate'){
    const last=out.get(token);
    if(last&&last.status==='self'&&last.input===item.input&&['掌握','部分掌握','需重学'].includes(item.rating))last.rating=item.rating;
    continue;
   }
   const answer=typeof item.input==='string'?item.input.trim():'';
   if(!answer)continue;
   const status=Number.isFinite(spec.expected)?DTHGrading.parseNumeric(answer.replace(/−/g,'-')):'self';
   const result=status==='self'?'self':!status.ok?'uncertain':status.value===spec.expected?'correct':'incorrect';
   // Attribution belongs to this exact authored variant. A retry after an
   // earlier hint or failed try cannot establish first-pass transfer.
   const transferKind=course.transferKinds?.[id]?.[item.id];
   const blind=!seen.has(token)&&!hinted.has(token)&&item.hints===0;
   const firstBlind=out.get(token)?.firstBlind??(blind&&result==='correct'&&item.status===result);
   out.set(token,{firstBlind,transferKind,status:item.status===result?result:'uncertain',point:spec.pointId,variant:!steps,input:answer,
    name:(steps?'步骤':'变式')+' '+(pos+1),assistance:[seen.has(token)?'曾看参考':'',item.hints||hinted.has(token)?'用过提示':''].filter(Boolean).join('、')||(blind?'首次未用提示':'提示记录不全'),
    blind});
   seen.add(token);
  }
  return {rows,causes};
 }
 function partResults(q,a,status,cfg){
  if(a&&q.grading?.kind==='mixed'&&status==='self'){
   const parts=DTHGrading.parts(q,a.userAnswer||{});
   if(DTHMistakes.stable(parts)!==DTHMistakes.stable(a.judgment?.parts))return [];
   return parts.map(p=>({id:p.id,name:p.label||p.id,point:cfg?.parts?.[p.id],status:
     ['correct','incorrect','self'].includes(p.status)?p.status:'uncertain'}));
  }
  if(!a||!cfg?.parts||!['correct','incorrect'].includes(status))return [];
  return q.parts.filter(p=>Object.hasOwn(cfg.parts,p.id)).map(p=>{
   const rules=q.grading.rules.filter(r=>p.fields.some(f=>f.id===r.fieldId));
   return {id:p.id,name:p.label||p.id,point:cfg.parts[p.id],status:DTHGrading.grade({...q,parts:[p],grading:{...q.grading,rules}},a.userAnswer).status};
  });
 }
 // The latest ordinary submission and the delayed-test timeline have
 // different scopes. A completed quiz may confirm a point, never count as
 // another submission. A sibling's wrong result must not leak into this point.
 function forPoint(detail,id){
  const parts=detail.parts.filter(p=>p.point===id),practice=detail.practice.filter(p=>p.point===id);
  const local={...detail,parts,practice,causes:detail.causes.filter(c=>c.point===id)};
  const mapped=detail.partEvidence.filter(p=>p.point===id);
  if(!mapped.length)return local;
  const pending=mapped.filter(p=>p.unconfirmed);
  const mixed=detail.mixed;
  const status=!parts.length?detail.status:parts.some(p=>p.status==='incorrect')?'incorrect':
   parts.every(p=>p.status==='correct')?'correct':parts.every(p=>p.status==='self')?'self':'uncertain';
  const wrong=pending.length>0;
  const ready=pending.map(p=>p.readyAt).filter(Number.isFinite);
  const localOnly=['assisted','recent'].includes(detail.mode)&&mapped.every(p=>p.lastMode==='independent');
  const recentOnly=detail.mode==='assisted'&&mapped.some(p=>p.lastMode==='recent')&&mapped.every(p=>['independent','recent'].includes(p.lastMode));
  return {...local,status,...(localOnly?{mode:'independent',support:'仅其他知识点用过分步辅助'}:{}),
   ...(recentOnly?{mode:'recent',support:'开始前不久核对过这一知识点'}:{}),
   justViewed:mapped.some(p=>p.recent),partialPending:mixed&&wrong,unconfirmed:!mixed&&wrong,excluded:mapped.some(p=>p.excludedAt&&p.excludedAt>p.last),
   awaiting:mapped.some(p=>p.awaiting),readyAt:ready.length?Math.min(...ready):null,
   retainedDays:Math.min(...mapped.map(p=>p.interval?.days||0)),
   dateCount:Math.min(...mapped.map(p=>p.interval?.dates||0))};
 }
 function recallEvidence(course,events,store){
  const byTarget=new Map(),units=new Map(),last=new Map();
  for(const unit of course.recallItems||[])units.set('item:'+unit.id,unit);
  for(const e of events){
   if(e.type!=='active-v1'||e.courseId!==course.id||e.key?.kind!=='recall'||e.action!=='rate')continue;
   const k=store?.currentKey(e.key),d=e.data;
   if(!k||!d?.round||!d.ready||d.skipped||!['完整想起','遗漏部分','提示后想起','没想起来'].includes(d.rating))continue;
   const unit=units.get(k.id);
   if(unit?unit.sectionId!==k.target||unit.version!==k.version:
      k.id!=='recall'||course.activeVersions?.[k.target]!==k.version)continue;
   const token=JSON.stringify([k.target,k.id,d.round]);
   if(!last.has(token)||last.get(token).at<e.at)last.set(token,{at:e.at,section:k.target,point:unit?.pointId,
    rating:d.rating,hinted:d.hintCount>0});
  }
  for(const r of last.values())for(const id of [r.section,r.point].filter(Boolean)){
   const entry=byTarget.get(id)||{count:0,hinted:0};
   entry.count++;if(r.hinted)entry.hinted++;
   if(!entry.latest||entry.latest.at<r.at)entry.latest=r;
   byTarget.set(id,entry);
  }
  return byTarget;
 }
 function causeCounts(entries,limit=10){
  const ordered=[...new Map(entries.map(c=>[c.id,c])).values()].sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id));
  const totals=new Map();
  for(const {cause} of ordered.slice(0,limit))totals.set(cause,(totals.get(cause)||0)+1);
  return [...totals].sort((a,b)=>b[1]-a[1]);
 }
 function dimensions(items,recall,id){
  const graded=items.filter(d=>['correct','incorrect'].includes(d.status));
  const variants=items.flatMap(d=>d.practice.filter(r=>r.variant));
  const first=variants.filter(v=>v.firstBlind);
  const transferKinds=Object.fromEntries(Object.keys(transferLabels).map(key=>[key,first.filter(v=>v.transferKind===key).length]));
  return {
   lastHinted:!!recall?.latest?.hinted,recallCount:recall?.count||0,lastRecall:recall?.latest.rating||'',hintedRecall:recall?.hinted||0,
   recent:graded.filter(d=>d.mode==='recent'&&d.status==='correct').length,
   justViewed:items.filter(d=>d.justViewed).length,
   independent:graded.filter(d=>d.mode==='independent'&&d.status==='correct').length,
   assisted:graded.filter(d=>d.mode==='assisted').length,unknown:graded.filter(d=>d.mode==='unknown').length,
   retained:items.filter(d=>d.retainedDays>=2).length,
   crossDates:items.filter(d=>d.dateCount>=2).length,reviewHours:items[0]?.hours||12,
   unconfirmed:items.filter(d=>d.unconfirmed).length,partialPending:items.filter(d=>d.partialPending).length,
   awaiting:items.filter(d=>d.awaiting).length,
   tested:variants.length,transfer:variants.filter(v=>v.status==='correct').length,
   blindTransfer:first.length,transferKinds,
   incorrectVariants:variants.filter(v=>v.status==='incorrect').length,
   incorrect:graded.filter(d=>d.status==='incorrect').length,incorrectPending:graded.filter(d=>d.status==='incorrect'&&d.retainedDays<2).length,
   helpedCorrect:graded.filter(d=>d.mode==='assisted'&&d.status==='correct').length,
   variantSelf:variants.filter(v=>v.status==='self').length,
   causes:causeCounts(items.flatMap(d=>d.causes.filter(c=>!c.section||c.section===id||c.point===id)))
  };
 }
 function attemptsByQuestion(course,attempts,events,store,drafts){
  const {rows,causes}=training(course,events,store);
  const selfMarks=new Map();
  const completed=DTHQuiz.results(course,events),hours=DTHQuiz.reviewHours(course,events),facts=DTHQuiz.tags(course,attempts,events,null,completed,drafts);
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
   if(item.time===time)item.tied=true;
   if(!item.latest||time>item.time||time===item.time&&a.id>item.latest.id){
    if(time>item.time)item.tied=false;
    item.latest=a;item.time=time;
   }
  }
  for(const [id,{q,attempts,history,latest:a,time,tied}] of map){
   const rating=a&&selfMarks.get(a.id)?.value,status=check(q,a);
   const fact=facts.get(id),interval=fact?.interval,entry=fact?.submissions.get(a?.id);
   const mode=entry?.mode||'unknown',assistance=[...(entry?.assistance||[])];
   if(a?.viewedAnswerBeforeSubmission)assistance.push('提交前已看解析');
   if(mode==='assisted'&&!assistance.length)assistance.push('作答期间在别处查看了解析或提示');
   const support=!a?'':tied?'同一时刻有多条作答，先后待核对':mode==='assisted'?assistance.join('、'):
    mode==='recent'?'开始前不久核对过本题':mode==='independent'?'本次未用提示或解析':a.trainingTracking===1?'作答证据待核对':'旧记录未跟踪提示';
   const mixed=q.grading?.kind==='mixed',cfg=course.active?.questions?.[id];
   const partEvidence=q.parts.map(p=>({id:p.id,point:cfg?.parts?.[p.id],...fact?.parts.get(p.id)}));
   const parts=partResults(q,a,status,cfg).map(p=>{
    const sub=fact?.parts.get(p.id);
    return {...p,pending:!!sub?.unconfirmed,retainedDays:sub?.interval?.days||0};
   });
   const independentTests=[...(fact?.tests.values()||[])].filter(t=>t.mode==='independent'&&t.correct).length;
   map.set(id,{id,partEvidence,justViewed:!!fact?.recent,independentTests,hours,mixed,mode,excluded:!!(fact?.excludedAt&&fact.excludedAt>fact.last),retainedDays:interval?.days||0,readyAt:fact?.readyAt,
    dateCount:interval?.dates||0,unconfirmed:!!fact?.unconfirmed,partialPending:!!fact?.partialPending,awaiting:!!fact?.awaiting,causes:[...(causes.get(id)?.values()||[])],number:q.number,title:q.title,attempts,history,status,support,parts,practice:[...(rows.get(id)?.values()||[])],time:time??null,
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
   details:details.map(({partEvidence,...d},i)=>({...d,recent:recent.includes(details[i])}))};
 }
 async function read({course,D}){
  const [records,allAttempts,allEvents,drafts]=D.db?await Promise.all(['progress','attempts','events','drafts'].map(table=>D.db.list(table))):[[],[],[],[]];
  const before=DTHQuiz.cutoff(),attempts=allAttempts.filter(a=>a.submittedAt<before);
  const events=allEvents.filter(e=>DTHQuiz.inScope(e,before));
  const marks=states(course,records),byQuestion=attemptsByQuestion(course,attempts,events,D.activeStore,drafts);
  const bySection=new Map(),rows=[],recalls=recallEvidence(course,events,D.activeStore);
  for(const q of course.questions)for(const sid of new Set(q.knowledgeIds||[])){
   if(!bySection.has(sid))bySection.set(sid,[]);
   bySection.get(sid).push(byQuestion.get(q.id));
  }
  for(const c of course.chapters)for(const s of c.sections){
   const related=bySection.get(s.id)||[];
   function append({id,title},items){
    const mark=marks.get(id)||empty();
    rows.push({id,sectionId:s.id,chapterId:c.id,title,sectionTitle:s.title,chapterTitle:c.title,
     ...mark,weak:weak(mark.state),dimensions:dimensions(items,recalls.get(id),id),...summarize(items)});
    marks.delete(id);
   }
   append(s,related);
   for(const point of points(course,s)){
    const ids=new Set(point.questionIds||[]);
    append(point,related.filter(d=>ids.has(d.id)).map(d=>forPoint(d,point.id)));
   }
  }
  const future=attempts.length!==allAttempts.length||events.length!==allEvents.length||allEvents.some(e=>e.type==='quiz-v1'&&e.at>=before);
  return {rows,unmapped:marks,byQuestion,future};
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
  if(row.unanswered){
   parts.push(row.unanswered+' 道原题未单独提交。');
   const tested=row.details.filter(d=>d.status==='unanswered').reduce((n,d)=>n+d.independentTests,0);
   if(tested)parts.push('其中独立检测已答对 '+tested+' 次。');
  }
  if(row.history)parts.push(row.history+' 次历史提交与当前题目或答案不符，另存于学习历史。');
  return parts.join('');
 }
 function causeLine(causes){
  return causes.map(([name,n])=>name+' '+n+' 次').join(' · ');
 }
 // A recommendation explains its evidence. It never edits the learner's marks.
 function suggestion(row){
  const d=row.dimensions;
  if(d.partialPending)return ['客观小问待复测','错问要在不同日期独立答对两次，相隔至少 '+d.reviewHours+' 小时。主观部分仍由你自评。'];
  if(d.justViewed&&d.awaiting)return ['刚看后答对','本次已记成绩，稍后遮住答案再独立试一次。'];
  if(d.awaiting)return ['辅助完成','下次遮住解析独立作答，再确认是否掌握。'];
  if(d.unconfirmed)return ['待独立复测','曾错题需在不同日期独立答对两次，至少间隔 '+d.reviewHours+' 小时。'];
  if(d.incorrectPending||d.incorrectVariants||d.lastRecall==='没想起来'||row.weak)
    return ['需要巩固',d.incorrect?'回看错问，尝试无提示复测。':d.incorrectVariants?'比较变式改变的条件，再独立尝试。':'回看条件，再做一次回忆。'];
  if(d.retained)return ['跨日保持','已有跨日独立答对的原题，仍需核对其他知识点。'];
  if(d.independent&&(d.transferKinds.conditions||d.transferKinds.method||d.transferKinds.combined))return ['独立完成并尝试迁移','原题和首次未用提示的变式均有答对记录。隔日再试。'];
  if(d.independent)return ['独立完成','换个条件试试，隔日再独立复测。'];
  if(d.unknown)return ['独立性待核对','辅助记录或判分依据不完整，建议重新独立作答。'];
  if(d.lastRecall==='完整想起'&&!d.lastHinted)return ['回忆自评完整','用一道原题检验理解。'];
  if(row.self||row.rated)return ['自评题','保留你的自评，对照原文复核。'];
  if(row.state!=='unread'||row.attempts||d.tested||d.recallCount)return ['已接触','先回忆定义和条件，再试一道题。'];
  return ['未见学习证据','可从正文开始。'];
 }
 function panelSummary(row,esc){
  const d=row.dimensions;
  const lines=[
   ['下一步',suggestion(row).join(' · ')],
   ['理解',labels[row.state]+'（我的自评）'],
   ['回忆',d.recallCount?'已自评 '+d.recallCount+' 轮，最近一次「'+d.lastRecall+'」'+(d.hintedRecall?'，其中 '+d.hintedRecall+' 轮用过提示':''):'尚未自评回忆'],
   ['独立作答',d.independent+' 道独立答对，'+d.assisted+' 道使用辅助'+(d.recent?'，'+d.recent+' 道刚看后答对':'')+(d.unknown?'，'+d.unknown+' 道记录不全':'')],
   ['变式应用',d.tested?'练过 '+d.tested+' 道，符合参考值 '+d.transfer+' 道，首次无提示答对 '+d.blindTransfer+' 道'+(d.variantSelf?'，另有 '+d.variantSelf+' 道自评题':'')+'（辅助训练）':'暂无变式作答记录'],
   ['跨日保持',d.crossDates+' 道跨日答对，'+d.retained+' 道达到 '+d.reviewHours+' 小时间隔']
  ];
  const levels=Object.entries(d.transferKinds).filter(([,n])=>n).map(([k,n])=>transferLabels[k]+' '+n+' 道');
  if(levels.length)lines.push(['首次无提示答对',levels.join(' · ')+'。只统计有明确分类的变式，同型换数单独列出。']);
  if(d.causes.length)lines.push(['近期错因',causeLine(d.causes)]);
  return '<dl class="mastery-evidence">'+lines.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+
   '<p class="mastery-caption">独立作答只看每道可判题本版最后一次提交，有完整记录且未用提示、分步辅助或解析。开始前不到 '+DTHQuiz.recentMinutes+' 分钟核对过同题，答对只算练习。间隔复测合并同版原题与独立检测，提前填答再交卷只算练习。遇到错误、辅助或不确定记录重新计算。AI 答案仅供非官方参考。</p>';
 }
 function card(row,{D,esc,link,canWrite}){
  const sid=row.sectionId,isPoint=sid!==row.id;
  const hint=row.errors&&row.state==='mastered'?'你已标为掌握。建议对照错题，检查是否遗漏了条件。':'';
  const review=row.details.find(d=>d.recent&&d.status==='incorrect');
  const retry=row.details.find(d=>d.partialPending||d.unconfirmed||d.awaiting||d.retainedDays<2&&(d.status==='incorrect'||d.status==='correct'&&d.mode==='assisted'));
  const next=row.details.find(d=>d.status==='unanswered')||review||row.details.at(-1);
  const descriptions={unanswered:'未提交',self:'需自评',uncertain:'待核对',incorrect:'答错',correct:'答对'};
  const links=row.details.map(d=>{
   const meta=d.status==='unanswered'&&d.independentTests?['原题未单独提交，独立检测答对 '+d.independentTests+' 次']:d.status==='self'&&d.rating?['自评 · '+d.rating]:[descriptions[d.status]];
   if(d.time!==null)meta.push(new Date(d.time).toLocaleDateString('zh-CN'),d.attempts+' 次提交');
   if(d.status==='correct'||d.status==='incorrect'){
    if(!d.recent)meta.push('较早作答');
    if(d.ai)meta.push('非官方参考判定');
   }
   if(d.support)meta.push(d.support);
   if(d.justViewed)meta.push('刚看后答对，仅记练习');
   if(d.excluded)meta.push('已保留成绩，早填或时间待核对的作答未计入复测');
   if(d.partialPending||d.unconfirmed||d.awaiting)meta.push(d.readyAt>Date.now()?
    DTHQuiz.readyLabel(d.readyAt)+' 起可复测':'待独立复测');
   if(d.retainedDays>1)meta.push('跨日独立答对 '+d.retainedDays+' 天');
   const lines=d.parts.map(p=>[p.status,p.name+' '+descriptions[p.status]+
    (p.pending?' · 待独立复测':p.retainedDays>=2?' · 已通过间隔复测':'')]);
   if(d.practice.length)lines.push(['note','辅助练习 · 非官方参考判定'],...d.practice.map(p=>[p.status,p.name+' '+(p.rating?'自评 '+p.rating:descriptions[p.status])+' · '+p.assistance]));
   return '<li data-result="'+d.status+'">'+link('question/'+d.id,d.number+' · '+d.title)+
    '<span>'+esc(meta.join(' · '))+'</span>'+lines.map(([status,v])=>'<span class="mastery-detail" data-check="'+esc(status)+'">'+esc(v)+'</span>').join('')+(d.history||d.attempts?link('history/'+d.id,'历次作答'):'')+'</li>';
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
   (D.db?'<details><summary>学习证据'+(links.length?' · 逐题查看（'+links.length+'）':'')+'</summary>'+panelSummary(row,esc)+
    (retry?link('quiz/quick/'+retry.id,(retry.readyAt>Date.now()?'提前练习':'无提示复测')+' · '+retry.number):'')+
    (links.length?'<ul>'+links.join('')+'</ul>':'')+'</details>':'')+'</article>';
 }
 async function mount(host,ctx){
  const {course,D,esc,link,canWrite,notice}=ctx;
  const panel=document.createElement('section');
  panel.id='mastery-panel';panel.setAttribute('aria-label','知识点掌握度');
  host.replaceChildren(panel);
  const {rows,unmapped,byQuestion,future}=await read(ctx);
  if(!host.contains(panel))return;
  let filter=Object.hasOwn(filters,ctx.masteryFilter)?ctx.masteryFilter:'all',page=0;
  const matches=(r,key)=>key==='all'||key==='weak'&&r.weak||key==='errors'&&r.errors>0||
   key==='mastered'&&r.state===key||key==='unanswered'&&r.unanswered>0;
  panel.innerHTML='<div class="mastery-tools"><label>查看章节<select id="mastery-chapter"><option value="">全书</option>'+
   course.chapters.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.title)+'</option>').join('')+'</select></label>'+
   '<div id="mastery-filters" role="group" aria-label="按掌握情况筛选"></div></div>'+
   '<div class="mastery-intro">自评由你决定。每道题只看当前版本的最后一次提交，取最近 '+recentLimit+' 道可判题。小节和细分知识点分别标记，已标注的小问按对应知识点核对。辅助练习单列，未使用提示仅指本次提交。</div>'+
   (future?'<p class="warning">已保留晚于当前时间的记录，暂不用于学习建议。请核对设备日期。</p>':'')+
   '<p id="mastery-causes"></p><div id="mastery-status" role="status"></div><div id="mastery-list"></div><div id="mastery-pagination"></div>'+
   (unmapped.size?'<details id="mastery-legacy"><summary>旧版标记待核对（'+unmapped.size+'）</summary>'+
    '<p>旧版编号在本版没有对应内容，保留原记录，暂不计入自评。</p><ul>'+
    [...unmapped].map(([id,v])=>'<li>'+esc(id)+' · '+labels[v.state]+(v.starred?' · 已收藏':'')+'</li>').join('')+'</ul></details>':'')+
   '<div class="mastery-links">'+link('mistakes','全部错题')+link('history','学习历史')+link('backup','备份与恢复')+'</div>';
  const el=id=>panel.querySelector('#mastery-'+id),chapter=el('chapter'),list=el('list'),status=el('status');
  if(ctx.masteryChapter&&course.chapters.some(c=>c.id===ctx.masteryChapter))chapter.value=ctx.masteryChapter;
  const draw=()=>{
   const current=rows.filter(r=>!chapter.value||r.chapterId===chapter.value);
   const ids=new Set(current.flatMap(r=>r.questionIds));
   const sectionIds=new Set(current.map(r=>r.sectionId));
   const causes=causeCounts([...ids].flatMap(id=>byQuestion.get(id).causes.filter(c=>!c.section||sectionIds.has(c.section))));
   el('causes').textContent=causes.length?'最近 '+causes.reduce((n,p)=>n+p[1],0)+' 次标记的错因（同次作答取最后确认）　'+causeLine(causes):'';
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
