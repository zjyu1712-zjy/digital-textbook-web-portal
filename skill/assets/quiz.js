/* A run has a single immutable set of question/answer snapshots. Later events
   contain one edit, one self assessment or one finish, never a second copy of
   the textbook. The deterministic revision key makes concurrent appends conflict. */
window.DTHQuiz=(()=>{
 'use strict';
 const type='quiz-v1',stable=v=>DTHMistakes.stable(v),uuid=()=>crypto.randomUUID();
 const origins={textbook_example:'教材例题',textbook_exercise:'教材习题',exam:'试卷题',teacher_exercise:'教师练习',auxiliary_exercise:'辅助资料题',ai_supplement:'AI 自编辅助题'};
 const provenance={original:'原资料答案',teacher:'教师提供答案',unconfirmed:'来源未确认参考答案',ai:'AI生成参考答案，非官方答案，请结合教材与课程要求核对。'};
 const filters={all:'全部题目',wrong:'曾经答错或标错',help:'用过提示、分步或解析',recovered:'曾错后答对',unconfirmed:'曾错待独立复测',retained:'曾错后跨日间隔复测通过',awaiting:'辅助后待独立验证',weak:'标为薄弱的知识点',unseen:'还没作答'};
 // A short same-version lookback is a conservative display rule, not a
 // prediction of memory. It never changes a recorded grade or the retest gap.
 const recentMinutes=30;
 const ratings=['掌握','部分掌握','需重学'];
 const valid=(ok,detail)=>{if(!ok)throw Error('练习记录异常，'+detail+'。')};
 const obj=x=>!!x&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
 const safe=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,180}$/.test(x);
 const isId=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
 const eid=(run,rev)=>'quiz1:'+run+'/'+rev;
 const fieldKinds=['choice','multiple','fill','text','number','matrix','table','journal','formula'];
 const same=(q,old)=>!!q&&q.version===old.version&&q.answer.version===old.answer.version&&stable(q)===stable(old);
 // A review is a separate event, never a new edit or a change to a grade.
 // Check its source against the exact saved draft or quiz revision on replay.
 function validView(e,courseId){
  const version=v=>typeof v==='string'?!!v.trim():Number.isFinite(v);
  if(!obj(e)||e.type!=='answer-view-v1'||e.courseId!==courseId||!isId(e.id)||!safe(e.questionId)||
     !version(e.questionVersion)||!version(e.answerVersion)||typeof e.at!=='string'||
     !Number.isFinite(Date.parse(e.at))||new Date(e.at).toISOString()!==e.at)return false;
  if(e.source==='draft')return typeof e.draftId==='string'&&!!e.draftId&&!('index' in e||'run' in e||'reveal' in e);
  return e.source==='quiz'&&!('draftId' in e)&&isId(e.run)&&isId(e.reveal)&&Number.isSafeInteger(e.index)&&e.index>=0;
 }
 function validate(r,courseId){
  valid(obj(r)&&r.type===type&&safe(r.courseId)&&r.courseId===courseId&&isId(r.run)&&isId(r.token)&&
   Number.isSafeInteger(r.rev)&&r.rev>=0&&r.id===eid(r.run,r.rev)&&
   (r.rev?isId(r.previous):r.previous===null)&&
   typeof r.at==='string'&&Number.isFinite(Date.parse(r.at))&&new Date(r.at).toISOString()===r.at,'编号、教材或时间不符');
  valid(Array.isArray(r.attachments)&&r.attachments.every(isId)&&new Set(r.attachments).size===r.attachments.length,'附件引用无效');
  valid(['start','edit','check','finish','rate','cause'].includes(r.action)&&(r.rev===0)===(r.action==='start'),'操作无效');
  if(r.action!=='edit')valid(!r.attachments.length,'附件缺少对应作答');
  if(r.action==='start'){
   valid(['test','practice'].includes(r.mode)&&typeof r.edition==='string'&&r.edition.length&&
    Number.isInteger(r.minutes)&&r.minutes>=0&&r.minutes<=720&&Array.isArray(r.questions)&&
    r.questions.length&&new Set(r.questions.map(q=>q?.id)).size===r.questions.length&&
    Array.isArray(r.papers)&&r.papers.every(e=>obj(e)&&Array.isArray(e.instructions)&&Array.isArray(e.questionIds)&&e.questionIds.every(safe)),'试卷设置不完整');
   if('strategy' in r)valid(Object.hasOwn(strategies,r.strategy)&&typeof r.strategy==='string','组题策略无效');
   if('partRecords' in r)valid(Array.isArray(r.partRecords)&&r.partRecords.length===r.questions.length&&
     r.partRecords.every((x,i)=>x===null||window.DTHParts?.valid(r.questions[i],x)===true),'逐问解析快照无效');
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
   if(r.action==='cause')valid(Number.isSafeInteger(r.part)&&r.part>=-1&&typeof r.reason==='string'&&
     (!r.reason||DTHPractice.validCause(r.reason)),'补练原因无效');
   if(r.action==='rate')valid(ratings.includes(r.rating),'自评内容无效');
  }
  return true;
 }
 // Capture each part's first nonblank edit, not the time a queued write completes.
 // Relative timing in committed records keeps the original submission as its sole clock.
 function editTimes(q,prior,old,answers,at){
  return q.parts.map((p,index)=>{
   const prev=prior?.[index];
   const filled=p.fields.some(f=>{
    const v=answers[f.id];
    if(['table','journal','matrix'].includes(f.kind))return Array.isArray(v)&&v.some(r=>Array.isArray(r)&&r.some((x,i)=>f.columns?.[i]?.editable!==false&&String(x??'').trim()));
    return Array.isArray(v)?v.length:typeof v==='string'&&v.trim();
   });
   if(!prev&&!filled)return null;
   if(prev&&p.fields.every(f=>stable(answers[f.id])===stable(old?.[f.id])))return prev;
   return {first:prev?.first||at,last:at,...(prev&&(prev.reversed||prev.last>at)?{reversed:true}:{})};
  });
 }
 function timing(clocks,at){
  const end=Date.parse(at);
  return {v:1,parts:clocks.map(c=>{
   if(!c||c.reversed)return null;
   const firstBeforeMs=end-Date.parse(c.first),lastBeforeMs=end-Date.parse(c.last);
   return firstBeforeMs>=lastBeforeMs&&lastBeforeMs>=0?{firstBeforeMs,lastBeforeMs}:null;
  })};
 }
 function validTiming(t,q){
  return obj(t)&&t.v===1&&Array.isArray(t.parts)&&t.parts.length===q.parts.length&&
    t.parts.every(c=>c===null||obj(c)&&Number.isSafeInteger(c.firstBeforeMs)&&Number.isSafeInteger(c.lastBeforeMs)&&
     c.firstBeforeMs>=c.lastBeforeMs&&c.lastBeforeMs>=0);
 }
 // Exclude records after the device time, even when dated today. Secondary
 // monotonic revision clocks can lead a fixed device clock by a few milliseconds.
 function cutoff(before){
  const wall=Date.now()+1;
  return new Date(before?Math.min(wall,Date.parse(before)):wall).toISOString();
 }
 function inScope(e,before){
  if(!e.at||e.type==='quiz-v1')return true; // replay the entire chain before filtering finished sessions
  return e.at<before||(e.type==='plan-v1'||e.type==='active-v1'||e.type==='mistake-mark')&&
    Date.parse(e.at)-Date.parse(before)<1000&&new Date(e.at).toDateString()===new Date(before).toDateString();
 }
 function grade(q,draft,legacy=false){
  const a=draft?.answers||{};
  const hasInput=q.parts.some(p=>p.fields.some(f=>{
   const value=a[f.id];
   if(['table','journal','matrix'].includes(f.kind))return value?.some(row=>row.some((cell,i)=>
    f.columns[i]?.editable!==false&&String(cell??'').trim()));
   return Array.isArray(value)?value.length:typeof value==='string'&&value.trim();
  }));
  if(!hasInput&&!draft?.attachments?.length)return {status:'uncertain',result:'未填写，未判分'};
  const result=legacy?DTHGrading.legacyGrade(q,a):DTHGrading.grade(q,a);
  if(result.status==='invalid-input'||result.status==='unavailable')return {status:'uncertain',result:'输入或规则待核对，未判分'};
  return result;
 }
 const marks=s=>s.start.questions.map((q,i)=>grade(q,s.drafts[i]));
 function apply(s,r,recheck=false){
  const {action,index}=r;
  valid(r.rev===(s.last?.rev??-1)+1&&r.previous===(s.last?.token??null),'缺少前一版本或存在冲突');
  if(!s.finish&&s.last?.at>r.at)s.reversed=true;
  if(action==='start'){
   s.start=r;s.drafts=[];s.clocks=[];s.checked=new Set();s.reveals=new Map();s.ratings=[];s.ratedAt=[];s.reasons=new Map();s.index=0;
  }else{
   valid(s.start&&(!s.finish||action==='rate'||action==='cause'),'交卷后不能改写原答');
   if(action==='finish'){
    if(recheck){
     // Accept only an exact replay of a complete result under one grader.
     // Keep old U+2212 submissions ungraded in their original snapshots.
     const observed=stable(r.results);
     valid(observed===stable(marks(s))||
      observed===stable(s.start.questions.map((q,i)=>grade(q,s.drafts[i],true))),'核对结果与输入不符');
    }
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
     s.clocks[index]=editTimes(q,s.clocks[index],s.drafts[index]?.answers,r.answers,r.at);
     s.drafts[index]=r;
    }else if(action==='check'){
     valid(s.start.mode==='practice'&&!s.checked.has(index),'核对时机无效');
     s.checked.add(index);s.reveals.set(index,r.token);
    }else if(action==='cause'){
     valid(s.finish&&(r.part===-1?s.finish.results[index].status==='self':
       diagnose({},q,s.drafts[index]?.answers)[r.part]?.status==='incorrect'),'只能标记已交卷的错问或自评题');
     s.reasons.set(index+'/'+r.part,r.reason);
    }else{
     valid((s.finish||s.checked.has(index))&&grade(q,s.drafts[index]).status==='self','无法自评此题');
     s.ratings[index]=r.rating;s.ratedAt[index]=r.at;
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
 // One eligibility check for the daily plan, practice list and quick link.
 // Keep every chain for history. Expired timed tests settle on opening that run.
 function deadlineConflict(s){
  if(!s.finish)return false;
  const deadline=limit(s),settled=Date.parse(s.finish.at);
  return s.drafts.some(d=>d&&Date.parse(d.at)>=deadline)||
   (s.finish.timedOut?!(deadline<=settled):settled>deadline);
 }
 const clockIssue=(s,before)=>s.reversed||s.last.at>=before||deadlineConflict(s);
 function resumable(s,course,current,before,quick=false){
  if(s.finish||clockIssue(s,before)||limit(s)<Date.parse(before))return false;
  if(quick&&(s.start.mode!=='test'||s.start.questions.length!==1))return false;
  return matches(s,course,current);
 }
 function continuations(course,events,answers=null,before=cutoff()){
  const ids=new Set(),current=new Map(course.questions.map(q=>[q.id,q]));
  for(const s of runs(events,course.id)){
   if(!resumable(s,course,current,before,true))continue;
   const id=s.start.questions[0].id;
   if(!ids.has(id))answers?.set(id,s.drafts[0]?.answers||{});
   ids.add(id);
  }
  return ids;
 }
 function results(course,events){
  const current=new Map(course.questions.map(q=>[q.id,q])),out=[];
  for(const s of runs(events,course.id))if(s.finish){
   // Keep the settlement timestamp in history. Only the ability to change
   // an answer ends at the timer. A post-deadline edit cannot prove mastery.
   const deadline=limit(s),settled=Date.parse(s.finish.at);
   const assistanceThrough=Math.min(deadline,settled),clockConflict=deadlineConflict(s);
   // Ordering and spacing use the lock time. Availability is still checked
   // against the actual finish record. Keep edit offsets relative to that record.
   const evidenceAt=s.finish.timedOut&&!clockConflict&&!s.reversed?new Date(deadline).toISOString():s.finish.at;
   s.start.questions.forEach((q,i)=>{
    if(!same(current.get(q.id),q)||stable(papers(course,new Set([q.id])))!==stable(s.start.papers.filter(e=>e.questionIds.includes(q.id))))return;
    const judgment=s.finish.results[i];
    out.push({id:q.id,status:judgment.status,start:s.start.at,at:s.finish.at,evidenceAt,assistanceThrough,
     clockConflict,reversed:s.reversed===true,responseTiming:timing(s.clocks[i]||q.parts.map(()=>null),s.finish.at),
     mode:s.start.mode,rating:s.ratedAt[i]<cutoff()?s.ratings[i]:'',run:s.start.run,
     partialError:judgment.parts?.some(p=>p.status==='incorrect'),judgment,answers:s.drafts[i]?.answers});
   });
  }
  return out;
 }
 const failed=new Map();
 let writing=Promise.resolve(),pending=0;
 function write(ctx,s,changes){
  const at=new Date().toISOString();
  pending++;ctx.D.pending++;
  const job=writing.then(async()=>{
   const r={type,courseId:ctx.course.id,run:s.start?.run||uuid(),token:uuid(),rev:(s.last?.rev??-1)+1,
    previous:s.last?.token??null,at,attachments:[],...changes};
   r.id=eid(r.run,r.rev);validate(r,ctx.course.id);
   // Check the state transition before writing. Commit the UI change only
   // after IndexedDB confirms the transaction including the previous revision.
   const next={...s,clocks:s.clocks?.slice(),drafts:s.drafts?.slice(),ratings:s.ratings?.slice(),ratedAt:s.ratedAt?.slice(),checked:new Set(s.checked),reveals:new Map(s.reveals),reasons:new Map(s.reasons)};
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
 // A date boundary alone is not a delay. Reset on each setback, including
 // an earlier lapse on the same day. Never collapse or rewrite raw results.
 function reviewHours(course,events,before=null){
  before=cutoff(before);
  let cfg=null;
  for(const e of events)if(e.type==='plan-v1'&&e.action==='config'&&e.courseId===course.id&&
   inScope(e,before)&&(!cfg||e.at>cfg.at||e.at===cfg.at&&e.id>cfg.id))cfg=e;
  const n=cfg?.config?.reviewHours;
  return Number.isInteger(n)&&n>=1&&n<=168?n:12;
 }
 function advance(state,time,independent,hours,first=time){
  const tied=state.lastTime===time;
  state.lastTime=time;
  if(!independent||tied||!Number.isFinite(time)){
   state.resetAt=time;state.days=0;state.dates=0;state.anchor=null;state.lastDay=null;state.tied=tied;return;
  }
  const day=new Date(first).toDateString();
  if(!state.lastDay||day!==state.lastDay&&first>=state.anchor)state.dates=(state.dates||0)+1;
  state.lastDay=day;state.tied=false;
  if(state.anchor==null||first>=nextCheck(state.anchor,hours)){
   state.days=(state.days||0)+1;state.anchor=time;
  }
 }
 // A delayed check must satisfy BOTH the elapsed interval and the next local
 // calendar day. Construct midnight in local time to include DST transitions.
 function nextCheck(time,hours){
  const day=new Date(time);
  day.setHours(24,0,0,0);
  return Math.max(day.getTime(),time+hours*3600000);
 }
 function readyLabel(time){
  // Never round a fractional minute down to a time that is still too early.
  const date=new Date(Math.ceil(time/60000)*60000);
  const two=n=>String(n).padStart(2,'0');
  return date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate())+
    ' '+two(date.getHours())+':'+two(date.getMinutes());
 }
 // Reconstruct from immutable snapshots, never write a derived state to a backup.
 // A correct ungraded practice run neither earns nor resets a delayed test.
 function observe(f,o,hours){
  const time=Date.parse(o.at);
  // A previously filled answer is a real grade but says nothing about a
  // later setback. Do not move either the correction or its due date on replay.
  const first=o.first===undefined?time:o.first;
  const independent=!!(o.correct&&o.independent&&!o.help&&!o.wrong);
  const resetAt=f.interval?.resetAt;
  if(independent&&(!Number.isFinite(first)||first<=resetAt&&resetAt<time)){
   f.excludedAt=o.at;
   return;
  }
  // The historical “曾错后答对” filter includes corrections even when
  // they do not qualify as independent or delayed evidence.
  if(o.correct&&f.wrong&&first>Date.parse(f.wrong))f.recovered=true;
  // A successful replay after recent help is a real attempt on this
  // calendar day. Keep an existing delayed anchor and due date unchanged.
  if(independent&&o.recent){
   f.help=true;f.recent=true;
   f.interval??={days:0,dates:0};
   if(!f.interval.days)f.awaiting=true;
   else if(f.interval.lastDay!==new Date(first).toDateString()&&first>=f.interval.anchor){
    f.interval.lastDay=new Date(first).toDateString();
    f.interval.dates++;
   }
   f.last=o.at;
   return;
  }
  if(!o.practice||o.wrong)f.recent=false;
  if(o.wrong){f.wrong=o.at;f.recovered=false}
  if(o.help)f.help=true;
  if(o.practice&&o.correct&&!o.wrong)return;
  f.interval??={};
  advance(f.interval,time,independent,hours,o.first);
  if(o.help&&o.correct)f.awaiting=true;
  if(independent&&!f.interval.tied)f.awaiting=false;
  f.last=o.at;
  if(f.wrong){
   f.independentCorrection=f.interval.days>0;
   f.retained=f.interval.days>=2;
   f.unconfirmed=!f.retained;
  }
  f.readyAt=f.unconfirmed&&f.interval.anchor!=null?nextCheck(f.interval.anchor,hours):null;
 }
 // A disputed snapshot cannot supply a positive sub-grade. Old ordinary
 // questions may lack part rows, but the exact whole result must still replay.
 function scoreParts(q,verified,judgment,answers){
  if(!q.grading||q.grading.kind==='self')return [];
  const mixed=q.grading.kind==='mixed';
  const rows=mixed?verified.parts:q.parts.length===1?[{id:q.parts[0].id,status:verified.status}]:DTHGrading.parts(q,answers||{});
  const recorded=judgment?.parts;
  const usable=Array.isArray(rows)&&judgment?.kind===verified.kind&&judgment?.status===verified.status&&
   (mixed?verified.status==='self'&&stable(rows)===stable(recorded):
    ['incorrect','correct'].includes(verified.status)&&(recorded===undefined||
     Array.isArray(recorded)&&recorded.length===rows.length&&rows.every((p,i)=>p.id===recorded[i]?.id&&p.status===recorded[i]?.status)));
  return q.parts.map((p,i)=>({id:p.id,status:usable?rows[i].status:'uncertain'}));
 }
 function tags(course,attempts,events,before=null,completed=results(course,events),drafts=[]){
  before=cutoff(before);
  const hours=reviewHours(course,events,before);
  const current=new Map(course.questions.map(q=>[q.id,q])),facts=new Map(),manual=new Map(),help=new Map(),observations=[];
  // A hint or full solution may have been opened in another tab, even
  // without a submission there. Replay these times locally, never persist them.
  const aids=new Map(),snapshots=new Map(),checks=new Map(),viewed=[];
  const releases=new Map(),opens=[],liveDrafts=new Map();
  // An old solution is evidence of help only for *another* ongoing attempt
  // with the same question and answer. The source grade is immutable.
  const submissionCounts=new Map();
  function aid(id,at,point=null,owner=null){
   if(!Number.isFinite(Date.parse(at))||at>=before)return;
   observations.push({id,at,point,owner,aid:true,order:-1});
  }
  // A draft belongs to a question revision. The first view and subsequent
  // views may involve different answer revisions, including on an old draft.
  const firstVersion=d=>d.viewedAnswerVersion??d.answerVersion;
  for(const d of drafts){
   const q=current.get(d.questionId);
   if(!d.viewedAnswer||!q||d.courseId!==course.id||d.questionVersion!==q.version||
      !Number.isFinite(Date.parse(d.viewedAt))||d.startedAt>d.viewedAt)continue;
   liveDrafts.set(d.id,d);
   if(!d.submittedAt&&firstVersion(d)===q.answer.version)aid(q.id,d.viewedAt);
  }
  for(const e of [...events].sort((a,b)=>String(a.at).localeCompare(String(b.at)))){
   if(e.courseId&&e.courseId!==course.id||!inScope(e,before))continue;
   if(e.type==='mistake-mark')manual.set(e.attemptId,e.marked);
   if(e.type==='view-answer-after-submit')viewed.push({attemptId:e.attemptId,id:e.questionId,at:e.at});
   if(validView(e,course.id))opens.push(e);
   if(e.type==='quiz-v1'){
    if(e.action==='start')checks.set(e.run,e);
    if(e.action==='check'||e.action==='finish')releases.set(e.token,e);
    continue;
   }
   if(e.type==='active-v1'&&(e.key.kind==='hint'&&e.action==='hint'||e.key.kind==='steps'&&['hint','submit','reveal'].includes(e.action))){
    const id=e.key.attempt||e.data.attempt;
    // A step may be attributed only when both its saved and its current
    // version explicitly name the same point. Otherwise scope it to the parent.
    const spec=e.key.kind==='steps'&&e.key.version&&e.key.version===course.activeVersions?.[e.key.target]&&
     course.active?.questions?.[e.key.target]?.steps?.find(s=>s.id===e.data.itemId);
    const saved=spec&&Array.isArray(e.data.items)&&e.data.items.find(s=>s.id===e.data.itemId);
    const point=spec?.pointId&&spec.pointId===saved?.pointId?spec.pointId:null;
    if(e.data.afterSubmission){
     if(e.key.version&&e.key.version===course.activeVersions?.[e.key.target])viewed.push({attemptId:id,id:e.key.target,at:e.at,point});
     continue;
    }
    if(!help.has(id))help.set(id,new Map());
    help.get(id).set(point,e.key.kind==='hint'?'提示':'分步辅助');
    if(e.key.version&&e.key.version===course.activeVersions?.[e.key.target])aid(e.key.target,e.at,point);
   }
  }
  for(const a of attempts){
   const q=current.get(a.questionId);
   if((before&&a.submittedAt>=before)||a.courseId&&a.courseId!==course.id||!Number.isFinite(Date.parse(a.submittedAt))||
      !q||a.questionVersion!==q.version||a.referenceAnswerVersion!==q.answer.version||!a.questionSnapshot||!same(q,a.questionSnapshot)||stable(q.answer)!==stable(a.referenceAnswer))continue;
   const verified=DTHGrading.grade(q,a.userAnswer);
   snapshots.set(a.id,a);
   const stamp=JSON.stringify([q.id,a.submittedAt]);
   submissionCounts.set(stamp,(submissionCounts.get(stamp)||0)+1);
   const assistance=help.get(a.id);
   // Old submitted records can recover the original view version from
   // the retained source draft. Never relabel an old view on a new hand-in.
   const sourceDraft=liveDrafts.get(a.id);
   const firstAnswer=a.viewedAnswerVersion??(sourceDraft?.questionId===q.id&&sourceDraft.viewedAt===a.viewedAt?
    firstVersion(sourceDraft):undefined)??a.referenceAnswerVersion;
   if(a.viewedAnswerBeforeSubmission&&firstAnswer===q.answer.version&&a.viewedAt<=a.submittedAt&&
      !(a.startedAt>a.viewedAt))aid(q.id,a.viewedAt);
   const parts=scoreParts(q,verified,a.judgment,a.userAnswer);
   const tracked=a.trainingTracking===1&&a.viewedAnswerBeforeSubmission===false&&a.judgment?.kind===verified.kind&&
    a.judgment.status===verified.status&&!parts.some(r=>r.status==='uncertain');
   for(const row of parts){
    const point=course.active?.questions?.[q.id]?.parts?.[row.id];
    row.help=!!a.viewedAnswerBeforeSubmission||!!assistance&&(!point||assistance.has(null)||assistance.has(point));
    row.independent=tracked&&!row.help;
   }
   observations.push({id:q.id,at:a.submittedAt,timing:a.responseTiming,start:a.startedAt,wrong:manual.get(a.id)||DTHMistakes.assessment(a).automatic,
    parts,ordinary:true,attemptId:a.id,stamp,assistance,
    mistake:verified.status==='incorrect'&&a.judgment?.status==='incorrect',correct:verified.status==='correct'&&a.judgment?.status==='correct',help:a.viewedAnswerBeforeSubmission||help.has(a.id),
    independent:tracked&&!assistance});
  }
  for(const e of viewed){
   const prior=snapshots.get(e.attemptId);
   if(prior&&prior.questionId===e.id&&prior.submittedAt<=e.at)aid(e.id,e.at,e.point,'submission:'+e.attemptId);
  }
  for(const e of opens){
   const q=current.get(e.questionId);
   if(!q||e.questionVersion!==q.version||e.answerVersion!==q.answer.version)continue;
   if(e.source==='quiz'){
    const start=checks.get(e.run),r=releases.get(e.reveal),saved=start?.questions[e.index];
    if(!r||r.run!==e.run||!saved||saved.id!==q.id||!same(q,saved)||r.at<start.at||e.at<r.at)continue;
    if(r.action==='check'&&(r.index!==e.index||start.mode!=='practice'))continue;
    aid(q.id,e.at,null,'run:'+e.run);
   }else{
    const a=snapshots.get(e.draftId),d=a||liveDrafts.get(e.draftId);
    if(!d||d.questionId!==q.id||!Number.isFinite(Date.parse(d.startedAt))||
       !Number.isFinite(Date.parse(d.viewedAt))||e.at<d.startedAt||e.at<d.viewedAt)continue;
    if(a?(!a.viewedAnswerBeforeSubmission||a.submittedAt<e.at):d.submittedAt)continue;
    aid(q.id,e.at);
   }
  }
  // A practice answer can be visible even if that practice session has
  // not been handed in yet. Require the question snapshot from its start.
  for(const e of events)if(e.type==='quiz-v1'&&e.action==='check'&&e.courseId===course.id){
   const start=checks.get(e.run),q=start?.questions[e.index];
   if(q&&start.at<=e.at&&start.mode==='practice'&&same(current.get(q.id),q))aid(q.id,e.at);
  }
  for(const e of completed)if(!e.reversed&&!e.clockConflict&&(!before||e.at<before)){
   const q=current.get(e.id);
   if(!q)continue;
   const verified=DTHGrading.grade(q,e.answers||{});
   // A blank can hide a verified error even in the same part. Replay only
   // wrong answers, without turning an incomplete paper into positive evidence.
   const at=e.evidenceAt??e.at;
   if(e.status==='uncertain'){
    if(verified.status!=='invalid-input'||
       stable(grade(q,{answers:e.answers}))!==stable(e.judgment))continue;
    const parts=diagnose(course,q,e.answers).filter(p=>p.status==='incorrect');
    // A mixed paper has no automatic whole-question verdict. Its objective
    // parts govern recovery, otherwise the self-assessed parent can never clear.
    if(parts.length)observations.push({id:e.id,at,parts,wrong:q.grading.kind!=='mixed',mistake:true,partial:true,
     practice:e.mode==='practice',start:e.start,run:e.run,assistanceThrough:e.assistanceThrough});
    continue;
   }
   observations.push({id:e.id,at,recordedAt:e.at,assistanceThrough:e.assistanceThrough,timing:e.responseTiming,start:e.start,run:e.run,wrong:e.status==='incorrect',mistake:e.status==='incorrect',
    parts:scoreParts(q,verified,e.judgment,e.answers),correct:e.status==='correct'&&verified.status==='correct',independent:e.mode==='test',practice:e.mode==='practice',
    selfResolved:e.status==='self'&&e.rating==='掌握',selfWeak:e.status==='self'&&!!e.rating&&e.rating!=='掌握'});
  }
  for(const o of observations.sort((a,b)=>a.at.localeCompare(b.at)||(a.order||0)-(b.order||0))){
   const end=Date.parse(o.at);
   if(o.aid){
    if(!aids.has(o.id))aids.set(o.id,new Map());
    const times=aids.get(o.id);
    // A result displayed at the same millisecond as its own submission
    // can still help a different tab. Keep earlier views for late settlements.
    for(const key of new Set([o.point,'*'])){
     const recent=times.get(key)||[];
     recent.push({end,owner:o.owner});times.set(key,recent);
    }
    continue;
   }
   const f=facts.get(o.id)||{answered:true,parts:new Map(),submissions:new Map(),tests:new Map()};
   if(o.timing!==undefined){
    const valid=validTiming(o.timing,current.get(o.id));
    const times=o.parts.map((p,i)=>{
     const c=valid&&o.timing.parts[i];
     p.first=c?Date.parse(o.recordedAt??o.at)-c.firstBeforeMs:null;
     return p.first;
    });
    o.first=times.length&&times.every(Number.isFinite)?Math.min(...times):null;
   }else if(o.start){
    const start=Date.parse(o.start);
    o.first=start<=end?start:null;
   }
   const times=aids.get(o.id);
   // Assistance may precede the first keystroke. Use the open interval
   // for assistance only. Spacing still uses actual first edits per part.
   const opened=Date.parse(o.start),start=Number.isFinite(opened)&&opened<=end?
    Math.min(opened,o.first??end):(o.first??end);
   if(times&&!o.practice){
    const owner=o.ordinary?'submission:'+o.attemptId:'run:'+o.run;
    // Prefer overlapping help over a prior view. A source never helps itself.
    function exposure(k){
     const rows=times.get(k)||[],through=o.assistanceThrough??end;
     let lo=0,hi=rows.length;
     while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(rows[mid].end<=through)lo=mid+1;else hi=mid;
     }
     for(let i=lo-1;i>=0&&rows[i].end>start-recentMinutes*60000;i--){
      if(rows[i].owner!==owner)return rows[i].end>=start?2:1;
     }
     return 0;
    }
    function applyExposure(entry,level){
     if(level===2)entry.help=true;
     else if(level===1)entry.recent=true;
    }
    const any=exposure('*'),whole=exposure(null);
    applyExposure(o,any);
    for(const row of o.parts){
     const point=course.active?.questions?.[o.id]?.parts?.[row.id];
     applyExposure(row,point?Math.max(whole,exposure(point)):any);
    }
   }
   const tied=o.ordinary&&submissionCounts.get(o.stamp)>1;
   if(tied){
    o.independent=false;
    for(const part of o.parts)part.independent=false;
   }
   // Reuse this exact per-submission decision in the plan, history and library.
   // No new evidence is persisted or merged into a learner's raw grade.
   function evidenceMode(entry,eligible){
    if(tied)return 'unknown';
    if(entry.help)return 'assisted';
    if(!eligible)return 'unknown';
    return entry.recent?'recent':'independent';
   }
   const mode=evidenceMode(o,o.independent&&o.first!==null);
   if(o.ordinary)f.submissions.set(o.attemptId,{mode,correct:o.correct,assistance:[...new Set(o.assistance?.values())]});
   else if(!o.practice&&!o.partial)f.tests.set(o.run,{mode,correct:o.correct});
   observe(f,o,hours);
   for(const row of o.parts){
    if(row.status==='self')continue;
    const sub=f.parts.get(row.id)||{};
    if(o.ordinary)sub.lastMode=evidenceMode(row,row.independent&&row.first!==null);
    observe(sub,{at:o.at,first:row.first===undefined?o.first:row.first,independent:row.independent??o.independent,help:row.help,recent:row.recent,practice:o.practice,
      wrong:row.status==='incorrect',correct:row.status==='correct'},hours);
    f.parts.set(row.id,sub);
   }
   if(o.mistake)f.mistakeCount=(f.mistakeCount||0)+1;
   if(o.selfWeak||o.correct||o.mistake||o.selfResolved)f.selfWeak=!!o.selfWeak;
   facts.set(o.id,f);
  }
  // A mixed parent remains self-assessed. It stays in the weak queue until
  // each previously incorrect objective part has its own delayed confirmation.
  for(const [id,f] of facts)if(current.get(id).grading?.kind==='mixed'){
   const parts=[...f.parts.values()],pending=parts.filter(p=>p.unconfirmed);
   f.partialPending=pending.length>0;
   f.awaiting=parts.some(p=>p.awaiting);
   f.recent=parts.some(p=>p.recent);
   if(pending.length)f.readyAt=Math.min(...pending.map(p=>p.readyAt??nextCheck(Date.parse(p.last),0)));
  }
  return facts;
 }
 // Count current parent questions, never repeated labels on the same question.
 function causeGroups(details,sessions,course){
  const groups=new Map();
  function add(id,cause){
   if(!cause||cause==='暂不确定'||!DTHPractice.validCause(cause))return;
   if(!groups.has(cause))groups.set(cause,new Set());
   groups.get(cause).add(id);
  }
  for(const row of details)for(const c of row.causes)add(row.id,c.cause);
  for(const s of sessions)if(s.finish&&s.last.at<cutoff()&&!s.reversed&&s.reasons.size&&matches(s,course)){
   for(const [key,cause] of s.reasons)add(s.start.questions[Number(key.split('/')[0])].id,cause);
  }
  return [...groups].filter(([,ids])=>ids.size>=2).map(([cause,ids])=>({cause,ids})).sort((a,b)=>b.ids.size-a.ids.size);
 }
 const name=s=>s.start.mode==='test'?'独立检测':'混合练习';
 const when=r=>new Date(r.at).toLocaleString('zh-CN');
 const limit=s=>s.start.minutes?Date.parse(s.start.at)+s.start.minutes*60000:Infinity;
 function matches(s,course,current=new Map(course.questions.map(q=>[q.id,q]))){
  const ids=new Set(s.start.questions.map(q=>q.id));
  return s.start.questions.every(q=>same(current.get(q.id),q))&&stable(s.start.papers)===stable(papers(course,ids));
 }
 const quotas={weak:'薄弱',new:'未答',due:'到期',mixed:'综合'};
 const allocation=x=>Object.keys(quotas).every(k=>Number.isInteger(x[k])&&x[k]>=0&&x[k]<=100);
 const strategies={random:'随机练习',weak:'薄弱点专项',balanced:'均衡覆盖',new:'新题优先',contrast:'易混辨析',exam:'考前检测'};
 const explanations={
  random:'在符合筛选条件的题库中随机抽取。',
  weak:'包含自评薄弱、待巩固、辅助后待独立验证和曾错后仍待间隔复测的题。复测需要跨日，间隔在今日学习中设置。',
  balanced:'尽量覆盖不同章节、小节和知识点。可在范围中自定各类题数。',
  new:'优先尚未作答的题。新题不足时，补入符合条件的旧题。',
  contrast:'只选资料中明确关联的条件或逆向对照题。每对保留两道完整题。',
  exam:'按备考目标题或试卷选题。没有这些资料时请勾选章节。估时不会改动限时。'
 };
 function topics(course){
  const byQuestion=new Map(),bySection=new Map(),all=new Map();
  for(const c of course.chapters)for(const sec of c.sections){
   bySection.set(sec.id,{title:sec.title,section:sec.id,chapter:c.id});
   for(const point of sec.knowledgePoints||course.studyPoints?.[sec.id]||[]){
    const item={...point,chapter:c.id,section:sec.id};
    all.set(point.id,item);
    for(const id of point.questionIds||[]){
     if(!byQuestion.has(id))byQuestion.set(id,[]);
     byQuestion.get(id).push(item);
    }
   }
  }
  return {byQuestion,bySection,all};
 }
 function choose(course,{pool,strategy,size,minutes=0,weak,facts,recent,scoped=false,index=topics(course),quota=null,due=new Set()}){
  const n=Math.max(0,Math.min(100,Math.trunc(size)||0)),qs=[],notes=[];
  const rows=[...new Map(pool.map(q=>[q.id,q])).values()];
  const examIds=new Set(course.preparation?.targetQuestionIds||[]);
  if(!examIds.size)for(const paper of course.exams||[])for(const id of paper.questionIds)examIds.add(id);
  let available=0,total=0;
  for(let i=rows.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]]}
  const fresh=q=>!facts.get(q.id)?.answered;
  const needs=q=>{
   const f=facts.get(q.id);
   return weak.has(q.id)||!!f?.partialPending||!!f?.awaiting||!!(f?.wrong&&(f.unconfirmed??!f.recovered))||!!f?.selfWeak;
  };
  const result=()=>{
   const repeated=qs.filter(q=>recent.has(q.id)).length;
   if(strategy==='new'&&qs.some(q=>!fresh(q)))notes.push('其中 '+qs.filter(fresh).length+' 题尚未作答。');
   if(strategy!=='random'&&repeated)notes.push(repeated+' 题在最近两轮出现过。');
   if(strategy==='exam'&&qs.length)notes.push('按题型粗估约 '+total+' 分钟。');
   if(qs.length<n&&rows.length)notes.push('比上限少 '+(n-qs.length)+' 题。');
   return {questions:qs,notes:notes.join(''),available};
  };
  if(strategy==='random'){
   available=rows.length;qs.push(...rows.slice(0,n));return result();
  }
  if(strategy==='contrast'){
   const byId=new Map(rows.map(q=>[q.id,q])),used=new Set(),pairs=[];
   for(const q of rows)for(const v of course.active?.questions?.[q.id]?.variants||[]){
    if(!['condition','reverse'].includes(v.kind)||!byId.has(v.questionId)||q.id===v.questionId)continue;
    pairs.push([q,byId.get(v.questionId)]);
   }
   const repeats=pair=>pair.filter(q=>recent.has(q.id)).length;
   for(const pair of pairs.sort((a,b)=>repeats(a)-repeats(b))){
    if(qs.length+2>n||pair.some(q=>used.has(q.id)))continue;
    qs.push(...pair);pair.forEach(q=>used.add(q.id));
   }
   available=qs.length;
   if(!qs.length)notes.push(n<2?'至少需要两道题。':'当前筛选范围内没有完整的对照题组。');
   return result();
  }
  if(strategy==='balanced'&&quota){
   const keys=Object.keys(quotas),target=keys.reduce((sum,k)=>sum+quota[k],0);
   if(!allocation(quota)||target>n||!target){
    notes.push('请填写各类整数题数，总数须为 1 到 '+n+'。');return result();
   }
   const tests={weak:needs,new:fresh,due:q=>due.has(q.id),
    mixed:q=>q.chapterIds.length>1||q.knowledgeIds?.length>1||new Set(Object.values(course.active?.questions?.[q.id]?.parts||{})).size>1};
   // One parent per slot. Reassign an overlapping item when another eligible
   // item can fill its place instead. The user's quotas are hard upper bounds.
   rows.sort((a,b)=>Number(recent.has(a.id))-Number(recent.has(b.id)));
   const candidates=new Map(keys.map(k=>[k,rows.filter(tests[k])]));
   const slots=keys.flatMap(k=>Array(quota[k]).fill(k));
   const owner=new Map();
   function assign(i,seen){
    for(const q of candidates.get(slots[i])){
     if(seen.has(q))continue;
     seen.add(q);
     if(!owner.has(q)||assign(owner.get(q),seen)){owner.set(q,i);return true}
    }
    return false;
   }
   slots.forEach((_,i)=>assign(i,new Set()));
   const assigned=[...owner.entries()].sort((a,b)=>a[1]-b[1]);
   qs.push(...assigned.map(([q])=>q));available=qs.length;
   notes.push(keys.map(k=>quotas[k]+' '+assigned.filter(([,i])=>slots[i]===k).length+'/'+quota[k]).join(' · ')+'。');
   return result();
  }
  const options=[];
  for(const q of rows){
   if(strategy==='weak'&&!needs(q))continue;
   if(strategy==='exam'&&(examIds.size?!examIds.has(q.id):!scoped))continue;
   options.push({q,keys:[...q.chapterIds.map(id=>'c:'+id),...(q.knowledgeIds||[]).map(id=>'s:'+id),
     ...(index.byQuestion.get(q.id)||[]).map(p=>'p:'+p.id)],kind:q.kind||q.parts[0]?.fields[0]?.kind,
     cost:strategy==='exam'?(window.DTHPlan?.estimateQuestion?.(q)||5):0});
  }
  available=options.length;
  if(strategy==='exam'&&!available)notes.push(examIds.size?'筛选范围未命中备考或试卷题。':'当前资料没有指定目标题或试卷，请勾选章节。');
  if(strategy==='weak'&&!available)notes.push('当前范围暂无符合条件的薄弱题。');
  const counts=new Map(),kinds=new Set();
  // The screen and the actual start share one sample. Avoid recent material first,
  // then distribute choices across the explicit topic links. Never split a parent.
  while(qs.length<n&&options.length){
   let best=-1,score=-Infinity;
   for(const [i,item] of options.entries()){
    const {q,keys,cost,kind}=item;
    if(minutes&&total+cost>minutes)continue;
    let value=recent.has(q.id)?0:100;
    if(strategy==='new')value+=fresh(q)?200:0;
    if(strategy==='exam')value+=(kinds.has(kind)?0:5)+(needs(q)?2:0);
    const gains=keys.reduce((s,key)=>s+(key[0]==='c'?4:key[0]==='s'?2:1)/(1+(counts.get(key)||0)),0);
    value+=gains/Math.max(keys.length,1);
    if(value>score){best=i;score=value}
   }
   if(best<0){notes.push('剩余时间放不下下一道完整题。请延长限时或设为不限时。');break}
   const {q,cost,keys,kind}=options.splice(best,1)[0];
   qs.push(q);total+=cost;kinds.add(kind);
   for(const key of keys)counts.set(key,(counts.get(key)||0)+1);
  }
  return result();
 }
 // The original grade remains authoritative. Per-field replay is diagnostic.
 function diagnose(course,q,answers){
  const map=course.active?.questions?.[q.id]?.parts;
  return DTHGrading.diagnostics(q,answers||{}).map((row,i)=>{
   const p=q.parts[i],point=map&&Object.hasOwn(map,p.id)?map[p.id]:null;
   const status=['correct','incorrect','self'].includes(row.status)?row.status:'uncertain';
   return {label:p.label||p.id,id:p.id,status,point};
  });
 }
 function followups(ctx,s,prior,index,assisted,recent){
  const {course,esc,link}=ctx,lookup=topics(course),questions=s.start.questions;
  const batch=new Set(questions.map(q=>q.id)),isTest=s.start.mode==='test';
  const clockSafe=!clockIssue(s,cutoff());
  const report=[],helped=[],repeated=[],good=new Set(),unverified=new Set(),tested=new Set(),covered=new Set();
  const qmap=new Map(course.questions.map(q=>[q.id,q]));
  const path=(action,text,point)=>'<button type="button" class="secondary" '+(point?'data-read-point="'+esc(point)+'" ':'')+'data-qz-path="'+esc(action)+'">'+esc(text)+'</button>';
  for(const [i,q] of questions.entries()){
   const mark=s.finish.results[i].status,f=prior.get(q.id);
   const parts=diagnose(course,q,s.drafts[i]?.answers);
   const wrong=parts.filter(p=>p.status==='incorrect');
   const incomplete=mark==='uncertain',review=mark==='self'&&s.ratings[i]!=='掌握';
   const titles=lookup.byQuestion.get(q.id)||[],sections=(q.knowledgeIds||[]).map(id=>lookup.bySection.get(id)).filter(Boolean);
   const topicsForPart=part=>{
    const point=titles.find(p=>p.id===part.point);
    if(point)return [point];
    return q.parts.length===1&&titles.length===1?titles:sections;
   };
   const addTo=(set,items)=>items.forEach(x=>set.add(x));
   if(f?.help)helped.push(i+1);
   if(f?.mistakeCount&&(mark==='incorrect'||incomplete&&wrong.length))repeated.push(i+1);
   addTo(covered,titles.length?titles:sections);
   if(mark==='self'||incomplete)addTo(unverified,titles.length?titles:sections);
   if(mark==='correct'&&clockSafe&&!assisted.has(q.id)&&!recent.has(q.id))addTo(good,titles.length?titles:sections);
   if(wrong.length)addTo(tested,wrong.flatMap(topicsForPart));
   const order=wrong.length?0:review?1:incomplete?2:3;
   const target=wrong[0]||parts.find(p=>p.status==='uncertain')||parts[0];
   const matches=target?topicsForPart(target):sections;
   const title=matches.map(t=>t.title).join('、')||q.title;
   if(order<3)report.push({i,title,order});
  }
  const top=report.sort((a,b)=>a.order-b.order||a.i-b.i).slice(0,3);
  const q=questions[index],cfg=course.active?.questions?.[q.id]||{};
  const parts=diagnose(course,q,s.drafts[index]?.answers);
  const titles=lookup.byQuestion.get(q.id)||[];
  const sections=(q.knowledgeIds||[]).map(id=>lookup.bySection.get(id)).filter(Boolean);
  const mark=s.finish.results[index].status;
  const wrong=parts.filter(p=>p.status==='incorrect');
  const partStatus={correct:'符合规则',incorrect:'与规则不符',self:'对照自评',uncertain:'待核对输入'};
  const labels=items=>esc([...items].slice(0,8).map(item=>item.title).join('、'))+(items.size>8?'等 '+items.size+' 项':'');
  const line=(key,value)=>value?'<p><b>'+key+'</b>　'+value+'</p>':'';
  const untested=new Set([...lookup.all.values()].filter(t=>t.questionIds?.length&&!covered.has(t)));
  const summary='<details id="qz-report"><summary>本轮复盘'+(report.length?' · 建议先看 '+top.length+' 题':'')+'</summary>'+
    line(isTest?'独立检测符合规则的关联内容':'本轮符合规则的关联内容',labels(good))+
    line('本轮用过辅助，保留成绩并另行复测',assisted.size?'第 '+questions.flatMap((x,i)=>assisted.has(x.id)?[i+1]:[]).join('、')+' 题':'')+
    line('开始前不久核对过，另行复测',recent.size?'第 '+questions.flatMap((x,i)=>recent.has(x.id)?[i+1]:[]).join('、')+' 题':'')+
    line('建议核对',labels(tested))+line('自评或尚未判定',labels(unverified))+
    line('答题历史中曾用辅助',helped.length?'第 '+helped.join('、')+' 题':'')+
    line('同题曾经答错',repeated.length?'第 '+repeated.join('、')+' 题':'')+
    line('全书有题但本轮未涉及的知识点',labels(untested))+
    '<small>依据本轮整题结果与当前资料关联。不同题可涉及同一知识点。符合规则一次不代表已经掌握。</small>'+
    (top.length?'<div class="qz-suggestions">'+top.map(r=>
      '<button type="button" data-qz-index="'+r.i+'">第 '+(r.i+1)+' 题 · '+esc(r.title)+'<small>'+
      ['核对失分处','自评与补练','检查输入'][r.order]+'</small></button>').join('')+'</div>':'')+'</details>';
  const drill=(part,pos)=>{
   const point=part?titles.find(t=>t.id===part.point)||(parts.length===1&&titles.length===1?titles[0]:null):null;
   const scope=point?[point]:sections;
   const fits=u=>point?u.pointId===point.id:!part||parts.length===1;
   const steps=(cfg.steps||[]).filter(fits),variants=(cfg.variants||[]).filter(fits);
   const sibling=point?.questionIds?.find(id=>qmap.has(id)&&!batch.has(id)&&!prior.get(id)?.answered);
   const actionable=part&&part.status==='incorrect'||(!part&&mark==='self');
   const stepLinks=steps.map(step=>path('steps/'+step.id,'第 '+(cfg.steps.indexOf(step)+1)+' 步')).join('');
   const key=index+'/'+pos,reason=s.reasons.get(key)||'';
   const reasonField='<label class="qz-cause">我的判断（选填）<select data-qz-cause="'+pos+'">'+
    '<option value="">暂不记录</option>'+DTHPractice.reasons().map(text=>'<option'+(text===reason?' selected':'')+'>'+esc(text)+'</option>').join('')+'</select></label>';
   const guidance=reason?DTHPractice.guidance(reason):null;
   const tip=guidance?'<small class="qz-tip">'+esc(guidance[0])+'</small>':'';
   const specific=['condition','number','context','reverse','combined'].includes(guidance?.[1]);
   const variant=specific?variants.find(v=>v.kind===guidance[1]):variants[0],newLink=sibling?link('quiz/quick/'+sibling,'做一道同点未答题','class="qz-practice"'):'';
   const sourceLinks=scope.map(t=>path('read/'+t.section,'回看 · '+t.title,point?.id)).join('');
   return '<div class="qz-diagnosis" data-part-status="'+(part?.status||'self')+'">'+
    (part?'<b>'+esc(part.label)+'</b> · '+partStatus[part.status]+(point?'　'+esc(point.title):''):'<b>对照解析，选一处想补练的内容</b>')+
    (actionable?reasonField+tip+(specific&&!variant?'<small>没有对应类型的变式，请先对照原题。</small>':'')+'<div class="qz-remedies">'+sourceLinks+stepLinks+newLink+
      (variant?path('variant/'+variant.id,variant.questionId?'对照关联题':'试一道变式'):'')+'</div>'+
      (!point&&part&&parts.length>1?'<small>这一问未单独关联知识点，请对照整题核查。'+
       (cfg.steps?.length?path('steps/'+cfg.steps[0].id,'从整题第 1 步开始'):'')+'</small>':
       !stepLinks&&!newLink&&!variant?'<small>暂无对应步骤或新题，可对照原解后再测。</small>':''):'')+'</div>';
  };
  const detail=(mark==='self'&&q.grading?.kind!=='mixed'?drill(null,-1):parts.map(drill).join('')+(mark==='self'?drill(null,-1):''))+
    (wrong.length||mark==='self'?'<small>先核对依据，补练后可隔日无提示复测。新一轮与本轮分别保存。</small>':'')+
    '<div class="qz-remedies">'+link('quiz/quick/'+q.id,'无提示复测本题')+link('today','查看复习安排')+'</div>';
  return {summary,detail:'<details id="qz-path"><summary>'+(wrong.length?'核对 '+wrong.length+' 个小问并补练':mark==='self'?'对照自评与补练':'查看逐问核对与复测')+'</summary>'+detail+'</details>'};
 }

 async function create(ctx,qs,mode,minutes,strategy){
  const s={};
  const partRecords=qs.map(q=>window.DTHParts?.snapshot(q)||null);
  await write(ctx,s,{action:'start',mode,minutes,...(strategy?{strategy}:{}),
    ...(partRecords.some(Boolean)?{partRecords}:{}),edition:String(ctx.course.version),questions:qs,papers:papers(ctx.course,new Set(qs.map(q=>q.id)))});
  if(ctx.isCurrent(ctx.seq))await ctx.go('quiz/'+s.start.run);
 }
 function selectPage(ctx,root,sessions,facts,weak,groups){
  const {course,link,esc,canWrite}=ctx;
  const index=topics(course),recent=new Set();
  for(const s of sessions.filter(s=>s.finish&&s.finish.at<cutoff()&&!s.reversed&&matches(s,course)).sort((a,b)=>b.finish.at.localeCompare(a.finish.at)).slice(0,2))
   for(const q of s.start.questions)recent.add(q.id);
  const before=cutoff(),current=new Map(course.questions.map(q=>[q.id,q]));
  const resume=sessions.find(s=>resumable(s,course,current,before));
  const history=sessions.map(s=>'<li>'+link('quiz/'+s.start.run,(s.finish?'查看结果':clockIssue(s,before)||!matches(s,course,current)?'查看草稿':limit(s)<Date.parse(before)?'查看到时交卷':'继续作答')+' · '+name(s)+' · '+s.start.questions.length+' 题')+
   '<small>'+esc(when(s.start))+(s.start.strategy?' · '+esc(strategies[s.start.strategy]):'')+(s.start.edition!==String(course.version)?' · 版本 '+esc(s.start.edition):'')+'</small></li>').join('');
  const options=Object.entries(filters).map(([key,text])=>'<option value="'+key+'">'+text+'</option>').join('');
  root.innerHTML='<div class="eyebrow">按需组题</div><h1>混合练习与独立检测</h1>'+
   (resume?'<p class="qz-resume">'+link('quiz/'+resume.start.run,'继续上次未交的练习 →')+'</p>':'')+
   '<form id="qz-new"><div class="qz-grid"><label>练习方式<select id="qz-mode"><option value="test">独立检测 · 交卷后核对</option><option value="practice">混合练习 · 可逐题核对</option></select></label>'+
   '<label>选哪些题<select id="qz-filter">'+options+'</select></label></div>'+
   '<label class="qz-strategy">组题策略<select id="qz-strategy">'+Object.entries(strategies).map(([v,t])=>
    '<option value="'+v+'">'+t+'</option>').join('')+'</select></label><small id="qz-why"></small>'+
   (groups.length?'<label>跨题补练 · 按本人确认的错因筛选<select id="qz-pattern"><option value="">不限错因</option>'+
     groups.map(({cause,ids},i)=>'<option value="'+i+'">'+esc(cause)+' · '+ids.size+' 道不同题</option>').join('')+'</select></label><small id="qz-pattern-tip">仅汇总当前版本，保留过往标记。可选独立检测复测。</small>':'')+
   '<details><summary>范围、题量和时间</summary><p>未勾选章节时使用全书。跨章节题命中任一所选章时保留整题。</p>'+
   '<div class="qz-chapters">'+course.chapters.map(c=>'<label><input type="checkbox" name="qz-scope" value="'+esc(c.id)+'"> '+esc(c.title)+'</label>').join('')+'</div>'+
   '<label><input type="checkbox" id="qz-source"> 仅收录的原例题、原练习或试卷题，排除 AI 自编</label>'+
   '<div id="qz-allocation" hidden><label><input id="qz-custom" type="checkbox"> 自定各类题数</label>'+
   '<fieldset id="qz-limits" hidden disabled><legend>按指定题数抽取</legend><div class="qz-grid">'+
   Object.entries(quotas).map(([k,t],i)=>'<label>'+t+'<input type="number" min="0" max="100" required id="qz-limit-'+k+'" value="'+[4,3,2,1][i]+'"></label>').join('')+
   '</div><small>每道题只占一项。到期按今日计划中有记录的到期练习计算。综合题须关联多个章节、小节或明确对应多个知识点。缺少的类别留空。</small></fieldset></div>'+
   '<div class="qz-grid"><label>最多抽几题<input type="number" id="qz-size" min="1" max="100" value="10" required></label>'+
   '<label>限时分钟，0 为不限时<input type="number" id="qz-time" min="0" max="720" value="0" required></label></div>'+
   '<small>限时按本机时间计算，离开页面继续计时。到时自动交卷，离线关闭后在下次进入本轮时结算。</small></details>'+
   '<p id="qz-count" role="status"></p><button type="submit" id="qz-start">开始本轮</button>　'+link('home','回到首页')+
   '<p class="qz-sub">保留完整题干与全部小问。新一轮单独保存，原题草稿和提交历史保持不变。</p></form>'+
   (sessions.some(s=>clockIssue(s,before))?'<p class="warning">检测记录时间异常。已保留历史，请核对设备日期。</p>':'')+
   '<h2>本书练习记录</h2>'+(history?'<ul class="qz-history">'+history+'</ul>':'<p>完成第一轮后，可在这里查看记录。</p>');
  const el=id=>root.querySelector('#qz-'+id);
  let pool=[],sample=[],due=null,loading=false,selection='';
  const signature=()=>JSON.stringify([...el('new').querySelectorAll('input,select')].map(x=>[x.value,x.checked]));
  const custom=()=>el('strategy').value==='balanced'&&el('custom').checked;
  async function loadDue(){
   if(loading)return;
   loading=true;
   try{
    const data=await DTHPlan.collect(ctx);
    due=new Set(DTHPlan.agenda(data).eligible.filter(t=>t.kind==='practice'&&t.hasEvidence&&t.due<=data.today&&
     t.route.startsWith('quiz/quick/')).map(t=>t.route.slice('quiz/quick/'.length)));
   }catch{due=false}
   if(root.isConnected&&ctx.isCurrent(ctx.seq))update();
  }
  function update(){
   const chapters=new Set([...root.querySelectorAll('[name=qz-scope]:checked')].map(i=>i.value)),filter=el('filter').value;
   const group=groups[el('pattern')?.value];
   if(groups.length)el('pattern-tip').textContent=group?DTHPractice.guidance(group.cause)[0]:'仅汇总当前版本，保留过往标记。可选独立检测复测。';
   pool=course.questions.filter(q=>{
    if(group&&!group.ids.has(q.id))return false;
    if(chapters.size&&!q.chapterIds.some(id=>chapters.has(id)))return false;
    if(el('source').checked&&q.origin==='ai_supplement')return false;
    const f=facts.get(q.id);
    return filter==='all'||(filter==='weak'?weak.has(q.id):filter==='unseen'?!f?.answered:f?.[filter]||filter==='unconfirmed'&&f?.partialPending);
   });
   const strategy=el('strategy').value,minutes=+el('time').value,size=+el('size').value;
   el('allocation').hidden=strategy!=='balanced';
   el('limits').disabled=el('limits').hidden=!custom();
   const quota=custom()?Object.fromEntries(Object.keys(quotas).map(k=>[k,el('limit-'+k).valueAsNumber])):null;
   if(quota?.due&&due===null){
    sample=[];el('start').disabled=true;el('count').textContent='正在核对到期记录…';loadDue();return;
   }
   const result=choose(course,{pool,strategy,size,minutes,weak,facts,recent,index,scoped:!!chapters.size,quota,due:due||new Set()});
   selection=signature();sample=result.questions;
   el('why').textContent=explanations[strategy]+(strategy==='random'?'':' 优先避开最近两轮。');
   el('count').textContent=(pool.length?'符合条件 '+pool.length+' 题，本轮'+(strategy==='random'?'随机':'')+'抽取 '+sample.length+' 题。':
    '没有符合条件的题目，请调整范围或筛选。')+result.notes+(quota?.due&&due===false?'无法核对到期记录，已保留缺口。':'');
   el('start').disabled=!sample.length||!canWrite();
   if(!canWrite())el('count').textContent='本机暂不能保存，无法新建练习。可查看已保存的记录。';
  }
  update();el('new').addEventListener('input',update);
  el('new').onsubmit=async ev=>{
   ev.preventDefault();
   if(selection!==signature())update();
   if(!sample.length||!canWrite()||ev.target.inert)return;
   ev.target.inert=true;
   try{await create(ctx,sample,el('mode').value,+el('time').value,el('strategy').value)}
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
 function runPage(ctx,root,s,prior,submitted){
  const matching=(facts,mode)=>new Set(s.start.questions.filter(q=>facts?.get(q.id)?.tests.get(s.start.run)?.mode===mode).map(q=>q.id));
  let assisted=matching(submitted,'assisted'),recent=matching(submitted,'recent'),visibleReview=null;
  const {course,esc,link,blocks,field,source,canWrite,D}=ctx;
  const {questions,mode}=s.start,current=matches(s,course);
  const invalidClock=clockIssue(s,cutoff()),archive=(!current||invalidClock)&&!s.finish,deadline=limit(s);
  const live=()=>root.isConnected&&ctx.isCurrent(ctx.seq);
  let index=(s.finish||s.checked.has(Number(ctx.target)))&&/^\d+$/.test(ctx.target)&&Number(ctx.target)<questions.length?Number(ctx.target):s.index,locked=false,timer;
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
   job.then(()=>{
    if(!live()||s.finish||s.checked.has(change.index))return;
    // Update only the committed counters. Keep focus, selection and input intact.
    el('progress').textContent='已记录输入 '+s.drafts.filter(Boolean).length+' / '+questions.length;
    el('nav').options[change.index].textContent=(change.index+1)+' 题 · 有记录';
    if(!pending)status('已保存 · 本轮草稿');
   },e=>status('保存失败。请保留页面并导出未保存草稿。'+e.message,true));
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
   // Other tabs can reveal a solution between starting and handing in.
   // Re-read committed evidence, never replace the recorded result.
   let failedRead=false;
   if(mode==='test'&&current)try{
    const [{attempts,events},drafts]=await Promise.all([D.db.notebookData(),D.db.list('drafts')]);
    const replay=tags(course,attempts,events,null,undefined,drafts);
    assisted=matching(replay,'assisted');recent=matching(replay,'recent');
   }catch{failedRead=true}
   index=0;draw(true);
   if(failedRead)status('已交卷。辅助情况暂时无法核对，请重新打开本轮结果。',true);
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
   const report=current&&s.finish?followups(ctx,s,prior,index,assisted,recent):null;
   const snap=s.start.partRecords?.[index]||null;
   const guidance=reviewed&&show.status==='ready'&&current?
    DTHDeepReading.suggested(q,draft?.answers,esc,ctx.math,snap):'';
   // Reveal combined answers only on request. Keep sources together with
   // their original blocks so jumps, math and historical snapshots still work.
   const fold=reviewed&&show.status==='ready'&&(mark.status==='uncertain'||guidance&&q.parts.some(p=>p.fields.length>1));
   const full=reviewed?((snap?window.DTHParts?.render(q,snap)||'':'')+blocks(show.blocks)+source(show.sourceRefs)):'';
   const solution=fold?guidance+'<details data-full-solution><summary>查看完整解析与出处</summary>'+full+'</details>':full+guidance;
   const instructions=s.start.papers.filter(p=>p.questionIds.includes(q.id)).map(p=>'<p class="eyebrow">'+esc(p.title)+'</p>'+blocks(p.instructions)).join('');
   const choices=s.finish?'共 '+questions.length+' 题 · 符合规则 '+s.finish.results.filter(r=>r.status==='correct').length+' · 与规则不符 '+s.finish.results.filter(r=>r.status==='incorrect').length+' · 自评 '+s.finish.results.filter(r=>r.status==='self').length+' · 未判分 '+s.finish.results.filter(r=>r.status==='uncertain').length:
    '已记录输入 '+done+' / '+questions.length;
   root.innerHTML='<div class="qz-row">'+link('quiz','← 练习与检测')+'<small>'+esc(when(s.start))+'</small><b id="qz-time"></b></div>'+
    '<h1>'+name(s)+(s.finish?s.finish.timedOut?' · 到时交卷':' · 本轮结果':'')+'</h1>'+
    (invalidClock?'<p class="warning">记录时间异常，请核对设备日期。'+(archive?'已保留只读草稿，可另开一轮。':'')+'</p>':'')+
    (!current?'<p class="warning">题目、答案或试卷说明已更新。保留当时的快照'+(archive?'和草稿，本轮只读。请新建练习。':'与结果。')+'</p>':'')+
    '<p class="qz-sub" id="qz-progress">'+choices+'</p>'+(report?.summary||'')+
    '<div class="qz-row"><label>跳到第 <select id="qz-nav">'+questions.map((_,i)=>'<option value="'+i+'" '+(index===i?'selected':'')+'>'+(i+1)+' 题 · '+
     (s.finish?esc(s.finish.results[i].result):s.checked.has(i)?'已核对':s.drafts[i]?'有记录':'未填')+'</option>').join('')+'</select></label>'+
    '<span class="badge">'+esc(origins[q.origin])+'</span></div>'+
    '<section class="qz-card" data-qid="'+esc(q.id)+'">'+instructions+'<h2>'+esc(q.number)+' · '+esc(q.title)+'</h2>'+source(q.sourceRefs)+blocks(q.prompt)+
    '<fieldset id="qz-fields" '+(readOnly?'disabled':'')+'><legend>本轮作答</legend>'+
    q.parts.map(p=>'<div class="qz-part"><strong>'+esc(p.label)+'</strong>'+p.fields.map(f=>field(f,draft?.answers[f.id],q)).join('')+'</div>').join('')+
    (readOnly?'':'<label class="upload">手写或作图附件<input id="qz-image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple></label>')+
    '</fieldset><div id="qz-photos" class="history-images"></div><p role="status" id="qz-status"></p>'+
    (reviewed?'<div id="qz-review"><h3>'+esc(mark.result)+'</h3>'+
     (assisted.has(q.id)?'<small>本轮作答时查看过同题解析或提示，成绩已保留，整题待独立复测。</small>':'')+
     (recent.has(q.id)?'<small data-recent-view>开始前不到 '+recentMinutes+' 分钟核对过这道题。成绩已保留，答对只算练习。</small>':'')+
     (mark.parts||[]).map(p=>'<p class="qz-part-feedback">'+esc(p.label)+' · '+esc(p.result)+' · '+esc(p.basis)+'</p>').join('')+
     (mark.basis?'<p>'+esc(mark.basis)+'</p>':'')+'<p class="badge">'+esc((snap&&window.DTHParts?.label(q,snap))||provenance[show.provenance])+'</p>'+
     (show.status==='ready'?'':'<p class="warning">参考答案待核对。</p>')+solution+(report?.detail||'')+
     (mark.status==='self'&&!archive?'<label>对照后自评<select id="qz-rating" '+(canWrite()?'':'disabled')+'><option disabled '+(!s.ratings[index]?'selected':'')+'>请选择</option>'+
     ratings.map(r=>'<option '+(r===s.ratings[index]?'selected':'')+'>'+r+'</option>').join('')+'</select></label>':'')+
     '<small>题目版本 '+esc(q.version)+' · 答案版本 '+esc(show.version)+'</small></div>':
     mode==='practice'&&!readOnly?'<button id="qz-check">锁定本题并核对</button>':'')+
    '</section><div class="qz-row"><button id="qz-prev" class="secondary" '+(index?'':'disabled')+'>上一题</button>'+
    (index+1<questions.length?'<button id="qz-next">下一题</button>':'')+
    (working()?'<button id="qz-finish" class="'+(index+1<questions.length?'secondary':'')+'">交卷核对</button>':'')+
    (s.finish?link('quiz','另开一轮'):'')+'</div>'+
    '<div id="qz-confirm" hidden><p>交卷后本轮答案将锁定。未填或格式不正确的客观题不判错。</p><button id="qz-submit">确认交卷</button> <button class="secondary" id="qz-cancel">继续作答</button></div>';
   // Re-entering a result or switching questions exposes the solution
   // again. Redrawing the same open card to save a cause is not a new view.
   const reveal=s.finish?.token||s.reveals.get(index),marker=reviewed?index+'/'+reveal:null;
   const reviewIndex=index;
   function recordView(){
    if(!live())return;
    if(canWrite()){
     D.pending++;
     D.db.event('answer-view-v1',{source:'quiz',questionId:q.id,questionVersion:q.version,
      answerVersion:show.version,run:s.start.run,index:reviewIndex,reveal})
      .catch(err=>ctx.notice('本次查看未记录，请核对同时进行的作答。'+err.message))
      .finally(()=>{D.pending--});
    }else status('本次查看未记录，请核对同时进行的作答。',true);
   }
   if(marker&&marker!==visibleReview&&show.status==='ready'&&el('review')&&(!fold||guidance))recordView();
   if(fold){
    for(const detail of el('review').querySelectorAll('[data-feedback-field],[data-feedback-check],[data-full-solution]')){
     detail.ontoggle=()=>{if(detail.open&&detail.isConnected)recordView()};
    }
   }
   visibleReview=marker;
   if(scroll)root.scrollIntoView({block:'start'});
   const ids=draft?.attachments?.slice()||[];
   photos(ctx,el('photos'),ids).catch(e=>status(e.message,true));
   if(!s.finish&&!canWrite())status('本机暂不能保存，已暂停输入与交卷。',true);
   if([...failed.values()].some(item=>item.run===s.start.run))status('此轮有未保存的草稿，当前展示已保存内容。请先从备份区导出未保存草稿。',true);
   function move(i){run(async()=>{index=i;draw(true)})}
   function jumpTo(i){
    if(!questions[i]||!s.finish)return;
    run(async()=>{index=i;draw();
     const target=el('path');
     if(target){target.open=true;target.scrollIntoView({block:'center'});target.querySelector('summary').focus({preventScroll:true})}
    });
   }
   function bindReport(){
    root.querySelectorAll('[data-qz-index]').forEach(b=>b.onclick=()=>jumpTo(+b.dataset.qzIndex));
   }
   if(guidance){
    for(const a of root.querySelectorAll('#qz-review .feedback-example'))a.dataset.quizBack='quiz/'+s.start.run+'/'+index;
   }
   bindReport();
   root.querySelectorAll('[data-qz-path]').forEach(b=>b.onclick=()=>run(async()=>{
    const [action,id]=b.dataset.qzPath.split('/'),back='quiz/'+s.start.run+'/'+index;
    if(action==='read'){
     const c=course.chapters.find(c=>c.sections.some(sec=>sec.id===id));
     if(!c||!q.knowledgeIds.includes(id))return;
     const dest='chapter/'+c.id+'/'+id;
     await ctx.go(dest);
     if(location.hash!=='#'+dest)return;
     const section=[...ctx.main.querySelectorAll('[data-section-id]')].find(el=>el.dataset.sectionId===id);
     if(section){
      section.insertAdjacentHTML('beforebegin',link(back,'← 返回本轮第 '+(index+1)+' 题','class="qz-return"'));
      section.previousElementSibling.scrollIntoView({block:'start'});
      if(b.dataset.readPoint)window.DTHLibrary?.revealPoint?.(id,b.dataset.readPoint);
     }
    }else if(action==='steps'||action==='variant'){
     const path={action,id,back,run:s.start.run,index};
     await DTHPractice.revisit(ctx,q,path);
    }
   }));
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
   root.querySelectorAll('[data-qz-cause]').forEach(input=>{
    input.disabled=!canWrite();
    input.onchange=()=>run(async()=>{
     const part=Number(input.dataset.qzCause);
     try{await write(ctx,s,{action:'cause',index,part,reason:input.value})}
     catch(err){input.value=s.reasons.get(index+'/'+part)||'';throw err}
     if(!live())return;
     const open=el('report').open;
     draw();el('report').open=open;el('path').open=true;
     root.querySelector('[data-qz-cause="'+part+'"]')?.focus({preventScroll:true});
     status('已保存本轮判断，原题记录不变');
    });
   });
   if(el('rating'))el('rating').onchange=e=>run(async()=>{
    try{
     await write(ctx,s,{action:'rate',index,rating:e.target.value});status('已保存自评');
     if(report&&live()){
      const open=el('report').open;
      el('report').outerHTML=followups(ctx,s,prior,index,assisted,recent).summary;
      el('report').open=open;bindReport();
     }
    }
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
   const before=cutoff(),current=new Map([[q.id,q]]);
   session=sessions.find(s=>s.start.questions[0].id===q.id&&resumable(s,course,current,before,true));
   if(session)return ctx.go('quiz/'+session.start.run);
   if(!canWrite())throw Error('本机存储只读，无法开始新一轮检测。');
   return create(ctx,[q],'test',0);
  }
  const root=document.createElement('section');root.id='quiz';main.replaceChildren(root);
  const drafts=await D.db.list('drafts');
  if(!isCurrent(seq))return;
  if(session)return runPage(ctx,root,session,tags(course,attempts,events,session.start.at,undefined,drafts),
   session.finish&&session.start.mode==='test'?tags(course,attempts,events,null,undefined,drafts):null);
  const weak=new Set(),rows=await DTHMastery.rows(ctx);
  for(const r of rows)if(r.weak)for(const id of r.questionIds)weak.add(id);
  if(isCurrent(seq))selectPage(ctx,root,sessions,tags(course,attempts,events,null,undefined,drafts),weak,
    causeGroups(rows.filter(r=>r.id===r.sectionId).flatMap(r=>r.details),sessions,course));
 }
 return {recentMinutes,editTimes,timing,validTiming,validView,cutoff,inScope,render,summary,results,continuations,advance,reviewHours,nextCheck,readyLabel,tags,causeGroups,choose,diagnose,validate,checkMerge,flush,dirty:()=>pending>0||!!failed.size,unsaved:()=>[...failed.values()]};
})();
