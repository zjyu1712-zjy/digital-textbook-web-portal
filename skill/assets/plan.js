/* Derive a day's suggestions from this book. Only explicit planning choices are
   stored. A change of clock, opening a page or changing a plan never assigns a grade. */
((root)=>{
 'use strict';
 const datestr=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const dateAdd=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
 const validDay=s=>typeof s==='string'&&/^[1-9]\d{3}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&dateAdd(s,0)===s;
 const local=s=>datestr(new Date(s));
 const order=(a,b)=>a.at.localeCompare(b.at)||String(a.id).localeCompare(String(b.id));
 const defaults=()=>({minutes:30,exam:'',chapters:[],focus:'all'});
 const validBudget=m=>Number.isInteger(m)&&m>=5&&m<=240;
 const weekend=d=>[0,6].includes(new Date(d+'T00:00:00Z').getUTCDay());
 const baseBudget=(c,d)=>weekend(d)?c.weekendMinutes??c.minutes:c.minutes;
 const budgetFor=(c,d)=>c.dateMinutes?.[d]??baseBudget(c,d);
 // Compute inclusive capacity without walking a potentially huge date interval.
 function capacity(c,first,last){
  if(!last||last<first)return 0;
  const n=days(first,last)+1;
  let total=Math.floor(n/7)*(5*c.minutes+2*(c.weekendMinutes??c.minutes));
  for(let i=0;i<n%7;i++)total+=baseBudget(c,dateAdd(first,i));
  for(const [d,m] of Object.entries(c.dateMinutes||{}))if(d>=first&&d<=last)total+=m-baseBudget(c,d);
  return total;
 }
 const settings=['all','review','practice','new'];
 const keys=['config','pause','defer','resume','done','skip','pin','undo'];
 const token=k=>JSON.stringify([k.kind,k.target,k.id,k.version]);
 const validId=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(s);
 function validate(v,book){
  const fail=()=>{throw Error('今日学习记录无效，请检查日期、教材和任务范围。')};
  if(v.type!=='plan-v1'||!book||v.courseId!==book||!v.id||typeof v.id!=='string'||!keys.includes(v.action)||
   typeof v.at!=='string'||!Number.isFinite(Date.parse(v.at))||new Date(v.at).toISOString()!==v.at||!validDay(v.day))fail();
  if(v.reviews!==undefined&&(v.action!=='undo'||!Number.isSafeInteger(v.reviews)||v.reviews<0))fail();
  if(v.action==='config'){
   const c=v.config;
   if(!c||!validBudget(c.minutes)||
    c.weekendMinutes!==undefined&&!validBudget(c.weekendMinutes)||
    c.dateMinutes!==undefined&&(!c.dateMinutes||typeof c.dateMinutes!=='object'||Array.isArray(c.dateMinutes)||
     Object.entries(c.dateMinutes).some(([d,m])=>!validDay(d)||m!==0&&!validBudget(m)))||
    !(c.exam===''||validDay(c.exam))||
    (c.reviewHours!==undefined&&(!Number.isInteger(c.reviewHours)||c.reviewHours<1||c.reviewHours>168))||
    (c.timeStudy!==undefined&&typeof c.timeStudy!=='boolean')||!settings.includes(c.focus)||!Array.isArray(c.chapters)||!c.chapters.every(validId)||new Set(c.chapters).size!==c.chapters.length)fail();
  }else if(typeof v.key!=='string'||v.key.length>4096||!v.key||!Number.isInteger(v.minutes)||v.minutes<1||v.minutes>240||
   (v.action==='defer'&&(!validDay(v.until)||v.until<=v.day)))fail();
 }
 // Each calendar day supplies at most one interval. Same-day retries cannot erase
 // an earlier lapse. Early practice does not earn another step in the ladder.
 function spacing(input){
  const byDay=new Map();
  for(const r of input){
   const d=r.day||local(r.at),level=r.hints||['没想起来','提示后想起'].includes(r.rating)?1:r.rating==='遗漏部分'?2:r.original?3:4;
   byDay.set(d,Math.min(byDay.get(d)||4,level));
  }
  let step=0,x=null;
  for(const d of [...byDay.keys()].sort()){
   const level=byDay.get(d);
   if(level<3)step=0;
   else if(x&&x.due>d){x={...x,day:d};continue}
   // An ordinary submission may prompt a retest but never establishes retention.
   else if(level===3)step=0;
   else step=Math.min(4,step+1);
   const suggested=level<4?level:[0,3,7,14,30][step];
   const interval=x&&d<x.due?Math.min(suggested,days(d,x.due)):suggested;
   const due=dateAdd(d,interval);
   x={day:d,step,interval,due};
  }
  return x;
 }
 // Times are estimates. Never treat reading time as evidence of mastery.
 // Count partially filled tables conservatively. Preprinted cells never count
 // towards progress. One minute remains for review even with a filled draft.
 function estimateQuestion(q,answers){
  const costs={choice:1,multiple:2,blank:2,number:3,text:5,formula:5,journal:7,table:6,matrix:6};
  const nonempty=v=>v!=null&&String(v).trim()!=='';
  let remaining=0;
  for(const part of q.parts||[])for(const field of part.fields||[]){
   const v=answers?.[field.id],base=costs[field.kind]||3;
   if(['matrix','journal','table'].includes(field.kind)&&Array.isArray(v)){
    let cells=0,filled=0;
    for(let r=0;r<field.rows.length;r++)field.columns.forEach((col,i)=>{
     if(col.editable!==false){cells++;if(nonempty(v[r]?.[i]))filled++}
    });
    remaining+=cells?base*(cells-filled)/cells:base;
   }else if(!nonempty(v))remaining+=base;
  }
  return Math.max(1,Math.min(90,Math.ceil(remaining)));
 }
 function adjust(base,kind,times){
  const a=times.filter(x=>Number.isInteger(x)&&x>=15&&x<=7200).slice(-15).sort((a,b)=>a-b);
  if(a.length<3)return base;
  const middle=(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/120;
  return Math.max(1,Math.round(Math.min(1.6*base,Math.max(.6*base,.35*base+.65*middle))));
 }
 // Prioritize explicit dependencies only when both tasks are available now.
 // Iterative traversal avoids stack exhaustion in long dependency chains.
 function ordered(list){
  const pool=new Map(list.map(t=>[t.key,t])),seen=new Set(),out=[];
  for(const task of [...list].sort((a,b)=>b.score-a.score||(a.due||'').localeCompare(b.due||''))){
   const stack=[[task,false]];
   while(stack.length){
    const [item,output]=stack.pop();
    if(output){out.push(item);continue}
    if(!item||seen.has(item.key))continue;
    seen.add(item.key);stack.push([item,true]);
    for(const k of [...(item.requires||[])].reverse())stack.push([pool.get(k),false]);
   }
  }
  return out;
 }
 function select(list,budget,daily=budget){
  const result=[],waiting=new Set();
  for(const r of ordered(list)){
   if(result.length===12||budget<=0)break;
   if(r.requires?.some(k=>waiting.has(k))){waiting.add(r.key);continue}
   if(r.minutes>budget){
    waiting.add(r.key);
    if(r.minutes>daily&&['new','practice'].includes(r.kind)){
     const why=r.kind==='new'?'先读 '+budget+' 分钟，停在段落末。读完本节再标记。':
      (r.resume?'接着上次草稿':'先读共同材料，按小问推进')+' · 本次 '+budget+' 分钟，整题约 '+r.minutes+' 分钟。中途返回可续做，完成整题再提交。';
     result.push({...r,minutes:budget,partial:true,why});break;
    }
    continue;
   }
   result.push(r);budget-=r.minutes;
  }
  return result;
 }
 function choices(events,course,today){
  const controls=new Map(),pinned=new Map(),done=new Map();
  let config=defaults(),future=false;
  for(const e of events.filter(e=>e.type==='plan-v1'&&e.courseId===course.id).sort(order)){
   validate(e,course.id);
   if(e.day>today){future=true;continue}
   if(e.action==='config')config=e.config;
   else if(e.day===today&&e.action==='pin')pinned.set(e.key,e.at);
   else if(['done','undo','skip'].includes(e.action)){
    if(e.day===today)done.set(e.key,e);
   }else if(['pause','defer','resume'].includes(e.action))controls.set(e.key,e);
  }
  return {config,controls,done,pinned,future};
 }
 async function collect(ctx,today=datestr(new Date())){
  const {D,course,store}=ctx,db=D.db;
  const [{events:historyEvents,attempts:historyAttempts},progress,drafts]=db?await Promise.all([db.notebookData(),db.list('progress'),db.list('drafts')]):
    [{events:[],attempts:[]},[],[]];
  const before=DTHQuiz.cutoff(new Date(dateAdd(today,1)+'T00:00:00').toISOString());
  const attempts=historyAttempts.filter(a=>a.submittedAt<before);
  const events=historyEvents.filter(e=>DTHQuiz.inScope(e,before));
  const prefs=choices(events,course,today),marks=DTHMastery.states(course,progress.filter(r=>local(r.at)<=today));
  if(attempts.length<historyAttempts.length||events.length<historyEvents.length||events.some(e=>e.type==='quiz-v1'&&e.at>=before))prefs.future=true;
  const primary=new Set(course.chapters.flatMap(c=>c.sections.filter(s=>s.teaching||course.active?.sections?.[s.id]).map(s=>s.id)));
  const attemptedToday=new Set();
  const catalog=DTHRecall.catalog(course),sections=new Map(catalog.filter(t=>t.key.id==='recall').map(r=>[r.sectionId,r]));
  const intervals=new Map(),last=new Map(),assisted=new Set(),liveNotes=DTHLibrary.recallSources();
  const readings=new Map(),help=new Map(),rounds=new Map();
  const sorted=events.filter(e=>e.type==='active-v1'&&e.courseId===course.id).sort(order);
  for(const e of sorted){
   const k=store.currentKey(e.key);if(!k)continue;
   if(local(e.at)>today){prefs.future=true;continue}
   const d=e.data,id=token(k);
   if(!d.afterSubmission&&(k.kind==='hint'&&e.action==='hint'||k.kind==='steps'&&['submit','reveal','hint'].includes(e.action)))
    assisted.add(k.attempt||d.attempt);
   if(!['recall','card'].includes(k.kind))continue;
   last.set(id,e);
   if(e.action==='rate'&&d.ready&&!d.skipped&&d.rating){
    if(!rounds.has(id))rounds.set(id,new Map());
    const roundsById=rounds.get(id),round=d.round||e.id,first=roundsById.get(round);
    roundsById.set(round,{at:first?.at||e.at,rating:d.rating,hints:d.hintCount});
   }
  }
  for(const [key,r] of rounds)intervals.set(key,spacing([...r.values()]));
  const qmap=new Map(course.questions.map(q=>[q.id,q]));
  for(const e of events.filter(x=>x.type==='prep-reading'&&x.courseId===course.id).sort(order)){
   const q=qmap.get(e.questionId);
   if(q&&q.version===e.questionVersion&&q.answer?.version===e.answerVersion)readings.set(q.id,e.value);
  }
  const records=attempts.filter(a=>!a.courseId||a.courseId===course.id);
  const groups=await DTHMistakes.collect(course,records,events);
  const wrong=new Set(groups.filter(g=>g.currentStatus==='same'&&g.state==='review').map(g=>g.questionId));
  const original=new Map();
  const stable=DTHMistakes.stable,current=new Map(),seen=new Set(),independent=new Set();
  for(const a of records){
   const q=qmap.get(a.questionId);
   if(!q||a.questionVersion!==q.version||a.referenceAnswerVersion!==q.answer?.version||
    stable(q)!==stable(a.questionSnapshot)||stable(q.answer)!==stable(a.referenceAnswer))continue;
   if(local(a.submittedAt)>today){prefs.future=true;continue}
   if(local(a.submittedAt)===today)attemptedToday.add(q.id);
   const prior=current.get(q.id);if(!prior||prior.submittedAt<a.submittedAt)current.set(q.id,a);
   if(a.viewedAnswerBeforeSubmission||assisted.has(a.id))help.set(a.id,true);
   else if(a.trainingTracking===1&&a.viewedAnswerBeforeSubmission===false)independent.add(q.id);
   if(!original.has(q.id))original.set(q.id,[]);
   original.get(q.id).push({at:a.submittedAt,original:true,hints:help.has(a.id)||a.judgment?.status==='incorrect'});
   seen.add(q.id);
  }
  const unfinished=new Map();
  for(const d of drafts){
   const q=qmap.get(d.questionId);
   if(!d.submittedAt&&q&&q.version===d.questionVersion&&(!d.answerVersion||q.answer.version===d.answerVersion)&&
      (!unfinished.has(q.id)||(d.updatedAt||'')>(unfinished.get(q.id).updatedAt||'')))unfinished.set(q.id,d);
  }
  const unfinishedTests=new Map();
  const completed=DTHQuiz.results(course,events).filter(r=>{
   if(!r.reversed&&r.at<before)return true;
   prefs.future=true;return false;
  });
  const facts=DTHQuiz.tags(course,records,events,before,completed,drafts);
  const tests=new Map(),ongoing=window.DTHQuiz?.continuations?.(course,events,unfinishedTests,before)||new Set();
  for(const r of completed){
   if(r.mode!=='test')continue;
   if(local(r.at)>today){prefs.future=true;continue}
   if(!tests.has(r.id))tests.set(r.id,[]);
   tests.get(r.id).push(r);
  }
  const all=[],complete=new Map(),stats={read:0,unverified:0,wrong:wrong.size,attempted:seen.size,independent:independent.size,
    helped:[...current.values()].filter(a=>help.has(a.id)).length,retained:0,reviewed:0,quiz:DTHQuiz.summary(course,events)};
  const noteLookup=new Map();
  for(const n of liveNotes){
   const key={kind:'card',target:n.id,id:'card',version:n.revision},e=last.get(token(key));
   if(!e?.data.enrolled||e.action==='delete'||DTHAnchors.resolve(n.anchor).status==='orphan')continue;
   const section=sections.get(n.anchor.id),q=qmap.get(n.anchor.id);
   noteLookup.set(n.id,{key,route:'recall/personal/'+n.id,title:'个人卡 · '+(e.data.prompt||'回想摘录').slice(0,54),
     chapterId:section?.chapterId||q?.chapterIds?.[0],sectionId:section?.sectionId});
  }
  const recallKeys=new Map(catalog.map(r=>[r.key.id,token(r.key)]));
  const prereqs=new Map((course.recallItems||[]).map(t=>['item:'+t.id,
    (t.prerequisites||[]).map(id=>recallKeys.get('item:'+id)).filter(Boolean)]));
  for(const item of [...catalog,...noteLookup.values()]){
   const k=item.key,key=token(k),e=last.get(key),s=intervals.get(key),mark=marks.get(item.pointId||item.sectionId);
   const weak=['practice','unclear'].includes(mark?.state),card=k.kind==='card';
   const t={key,requires:card?[]:prereqs.get(k.id),title:item.title,chapter:item.chapterId,route:item.route+'/!new',kind:'recall',minutes:2};
   const draft=e&&!e.data.ready&&!!e.data.input;
   if(s){
    stats.reviewed++;if(s.step>1)stats.retained++;else stats.unverified++;
    if(s.day===today&&!draft)complete.set(key,t);
    const rating=[...rounds.get(key).values()].at(-1);
    const reason=rating.hints?'上次用过提示':('上次'+rating.rating);
    all.push({...t,reviews:rounds.get(key).size,score:draft?104:95,due:draft?today:s.due,why:draft?'继续未完成的回忆':reason+' · 间隔 '+s.interval+' 天'});
   }else if(e||weak||card||mark?.state==='read'||k.id!=='recall'&&['read','practice','unclear','mastered'].includes(marks.get(item.sectionId)?.state)){
    all.push({...t,score:draft?104:weak?92:card?78:57,due:today,why:draft?'接着写上次的草稿':weak?'你标记了需要巩固':card?'已加入个人回忆卡':e?'还没有回忆自评':'读过后试着独立回想'});
   }
  }
  for(const q of course.questions){
   const a=current.get(q.id),bad=wrong.has(q.id)&&!facts.get(q.id)?.retained,used=a&&help.has(a.id),unclear=readings.get(q.id)==='unclear';
   const submissions=original.get(q.id)||[];
   const history=(tests.get(q.id)||[]).filter(r=>['correct','incorrect'].includes(r.status)||r.status==='self'&&(r.rating||r.partialError!==undefined))
    .map(r=>({at:r.at,original:r.status==='self'&&!r.rating,
      hints:r.partialError===true,rating:r.status==='correct'||r.status==='self'&&!r.partialError&&(!r.rating||r.rating==='掌握')?'完整想起':'没想起来'}));
   const schedule=spacing([...submissions,...history]);
   const grades=history.filter(r=>!a||r.at>=a.submittedAt).sort(order);
   const s=grades.length?schedule:null;
   const key=JSON.stringify(['question',q.id,q.version,q.answer?.version,course.activeVersions?.[q.id]]);
   const t={key,kind:'practice',hasEvidence:!!(a||s),title:q.number+' · '+q.title,minutes:estimateQuestion(q,unfinished.get(q.id)?.answers||unfinishedTests.get(q.id)),chapter:q.chapterIds?.[0],chapters:q.chapterIds,
    route:'quiz/quick/'+q.id};
   if(unfinished.has(q.id)){
    all.push({...t,resume:true,score:106,due:today,why:'原题有未提交草稿，按剩余输入估时',route:'question/'+q.id});continue;
   }
   if(ongoing.has(q.id)){
    all.push({...t,resume:true,hasEvidence:false,score:105,due:today,why:'继续未交的单题检测，按剩余输入估时'});continue;
   }
   const practiced=(s&&s.day===today)||attemptedToday.has(q.id);
   const fact=facts.get(q.id),needsCheck=fact?.unconfirmed||fact?.awaiting||fact?.partialPending;
   const pendingLabels=q.parts.filter(p=>fact?.parts.get(p.id)?.unconfirmed).map(p=>p.label||p.id);
   const focus=pendingLabels.length&&q.parts.length>1?' · 优先核对'+pendingLabels.slice(0,2).join('、')+
      (pendingLabels.length>2?'等 '+pendingLabels.length+' 问':''):'';
   const cause=fact?.partialPending?'客观小问待独立验证':fact?.awaiting?'辅助后待独立验证':fact?.unconfirmed?'曾错题，待间隔复测':s?'上次独立检测'+(grades.at(-1).rating==='完整想起'?'已核对':'仍需巩固'):
     unclear?'你标记了仍不懂':bad?'错题本待复习':used?'上次使用过辅助':a?'隔日再独立试一次':'尚未作答';
   // Old submissions without tracking can motivate review but never prove independence.
   let due=s?s.due:bad||unclear?today:schedule?.due||today;
   if(needsCheck){
    // Schedule at the first valid instant, not midnight of its calendar day.
    // Today's early success is saved, but cannot consume the delayed offer.
    if(fact.readyAt!=null){
     t.readyAt=fact.readyAt;
     due=local(t.readyAt);
    }else if(fact.last){
     const target=dateAdd(local(fact.last),1);
     if(target<due)due=target;
    }
   }
   const beganToday=practiced&&t.readyAt&&due>today&&[fact,...(fact?.parts.values()||[])].some(v=>{
    const anchor=v?.interval?.anchor;
    return anchor!=null&&local(anchor)===today;
   });
   // An old answer handed in today cannot consume an outstanding correction.
   const staleOnly=needsCheck&&fact.excludedAt&&local(fact.excludedAt)===today&&fact.last&&local(fact.last)<today;
   if(practiced&&!staleOnly&&(!t.readyAt||beganToday))complete.set(key,t);
   all.push({...t,prerequisiteFor:needsCheck||bad||unclear?q.id:null,reviews:history.length+submissions.length,why:cause+focus,score:bad||unclear||needsCheck?100:used?86:s||a?77:42,due});
  }
  for(const [sid,r] of sections){
   const state=marks.get(sid)?.state;
   const requires=(course.deepReading?.[sid]?.links||[]).filter(x=>x.kind==='requires'&&sections.has(x.sectionId))
     .map(x=>'read:'+token(sections.get(x.sectionId).key));
   const lesson={requires,key:'read:'+token(r.key),title:r.title,chapter:r.chapterId,kind:'new',score:primary.size&&!primary.has(sid)?28:50,due:today,
    why:'尚未标记阅读',minutes:8,route:'focus/'+r.chapterId+'/'+sid};
   if(state&&state!=='unread'){
    stats.read++;
    if(state==='read'&&local(marks.get(sid).stateAt)===today){
     complete.set(lesson.key,lesson);all.push(lesson);
    }
   }else if(!last.has(token(r.key)))all.push(lesson);
  }
  const times={practice:[],recall:[],new:[]};
  if(prefs.config.timeStudy)for(const e of events.filter(e=>e.type==='study-time-v1'&&e.courseId===course.id&&local(e.at)<=today).sort(order)){
   if(Object.hasOwn(times,e.kind)&&validTime(e,course.id))times[e.kind].push(e.seconds);
  }
  for(const row of all){
   row.minutes=adjust(row.minutes,row.kind,times[row.kind]);
   if(complete.has(row.key))complete.set(row.key,row);
  }
  return {all,complete,prefs,stats,today,sections:sections.size};
 }
 function agenda(data,config=data.prefs.config,now=Date.now()){
  const {all,prefs,today,complete}=data,eligible=[],held=[],future=[],done=[];
  const remaining=config.exam?days(today,config.exam):null;
  const pin=[...prefs.pinned.entries()].sort((a,b)=>a[1].localeCompare(b[1]));
  const rank=new Map(pin.map(([k],i)=>[k,i+1]));
  const scope=new Set(config.chapters);
  for(const task of all){
   if(scope.size&&!(task.chapters||[task.chapter]).some(id=>scope.has(id)))continue;
   const control=prefs.controls.get(task.key),saved=prefs.done.get(task.key);
   // “今天练” is consumed by the next review, including offline same-second events.
   const mark=saved?.action==='undo'&&task.reviews>saved.reviews?null:saved;
   const due=task.due||today;
   if(control?.action==='pause'||control?.action==='defer'&&control.until>today){
    held.push({...task,until:control.until});continue;
   }
   if(task.readyAt>now&&due===today&&mark?.action!=='skip'){
    future.push(task);continue;
   }
   if(mark?.action==='done'||complete.has(task.key)&&mark?.action!=='undo'){
    done.push(task);
    if(due<=today)continue;
   }
   if(mark?.action==='skip'){
    // Skip suppresses only today's offer. Keep the original due date in
    // the workload. Do not set a synthetic deferral or a completion.
    future.push({...task,skipped:true});continue;
   }
   if(mark?.action==='done')continue;
   if(due>today&&(task.readyAt||mark?.action!=='undo')){
    future.push(task);continue;
   }
   let score=task.score;
   if(config.focus===task.kind||config.focus==='review'&&task.kind==='recall')score+=55;
   if(remaining!==null&&remaining>=0&&remaining<=3)score+=task.kind==='new'?-30:task.kind==='practice'?24:12;
   score+=Math.min(14,Math.max(0,days(due,today)))+(rank.get(task.key)||0)*1000;
   eligible.push({...task,score});
  }
  const used=done.reduce((n,t)=>n+(prefs.done.get(t.key)?.minutes||t.minutes),0);
  const daily=budgetFor(config,today);
  const budget=Math.max(0,daily-used),tasks=select(eligible,budget,daily);
  if(budget>0&&!tasks.length){
   const first=ordered(eligible).find(t=>t.kind==='new');
   if(first)tasks.push({...first,minutes:budget,partial:true,why:'先读 '+budget+' 分钟，停在段落末。读完本节再标记。'});
  }
  const forecast=Array.from({length:7},(_,i)=>{
   const date=dateAdd(today,i);
   return {date,minutes:0,count:0,capacity:i?budgetFor(config,date):budget,planned:0,finished:0};
  });
  let examWork=0,afterExam=0;
  for(const t of [...eligible,...future,...held.filter(t=>t.until)]){
   const d=t.until&&t.until>t.due?t.until:t.due||today;
   const f=forecast[Math.max(0,days(today,d))];
   if(f){f.minutes+=t.minutes;f.count++}
   if(!config.exam||d<=config.exam)examWork+=t.minutes;
   if(config.exam&&t.until>config.exam&&t.due<=config.exam)afterExam++;
  }
  // Forecast the known queue without writing synthetic completions or moving due dates.
  const open=new Map(eligible.map(t=>[t.key,t]));
  // Later checks are included in the forecast even though they cannot
  // occupy a current task or an overdue quota before the due instant.
  const later=future.filter(t=>!t.skipped&&t.readyAt>now&&t.due===today).sort((a,b)=>a.readyAt-b.readyAt);
  for(const t of [...future,...held.filter(t=>t.until)])open.set(t.key,{...t,due:t.until&&t.until>t.due?t.until:t.due});
  for(const [i,f] of forecast.entries()){
   const scheduled=i?select([...open.values()].filter(t=>!t.due||t.due<=f.date),f.capacity):[...tasks,
    ...select(later,Math.max(0,budget-tasks.reduce((n,t)=>n+t.minutes,0)),daily).slice(0,12-tasks.length)];
   for(const t of scheduled){
    const old=open.get(t.key);if(!old)continue;
    f.planned+=t.minutes;
    if(old.minutes<=t.minutes){f.finished++;open.delete(t.key)}
    else open.set(t.key,{...old,minutes:old.minutes-t.minutes,score:Math.max(105,old.score)});
   }
  }
  return {daily,tasks,eligible,held,later,future:future.sort((a,b)=>a.due.localeCompare(b.due)||(a.readyAt||0)-(b.readyAt||0)),done,used,remaining,forecast,examWork,afterExam};

 }

 const label={practice:'练习',recall:'回忆',new:'阅读'};
 let pending=0,queue=Promise.resolve(),visit=null;
 function home({main,link}){
  const host=main.querySelector('#study-home')||main;
  const wrap=document.createElement('div');wrap.className='plan-entry';
  wrap.innerHTML=link('today','今日学习　→','class="plan-main"')+
   '<span>按时间安排复习与新课</span>'+link('quiz','混合练习与检测');
  const lead=host.querySelector('.study-lead,.prep-study-links');
  if(lead)lead.after(wrap);else host.prepend(wrap);
 }
 function validTime(e,book){
  return e.type==='study-time-v1'&&e.courseId===book&&['recall','new','practice'].includes(e.kind)&&Number.isInteger(e.seconds)&&
   e.seconds>=15&&e.seconds<=7200&&typeof e.at==='string'&&Number.isFinite(Date.parse(e.at))&&new Date(e.at).toISOString()===e.at;
 }
 let finishTime=null,dayTimer;
 function stopTime(){clearTimeout(dayTimer);if(finishTime){const f=finishTime;finishTime=null;f()}}
 function startTime({D,notice,canWrite},kind){
  const ctl=new AbortController(),options={signal:ctl.signal,passive:true,capture:true};
  let start=performance.now(),ms=0,visible=!document.hidden;
  const activity=()=>{
   const t=performance.now();
   if(visible)ms+=Math.min(60000,Math.max(0,t-start));
   start=t;visible=!document.hidden;
  };
  for(const k of ['pointerdown','keydown','scroll','visibilitychange','input'])document.addEventListener(k,activity,options);
  finishTime=()=>{
   ctl.abort();activity();
   const seconds=Math.min(7200,Math.floor(ms/1000));
   if(seconds<15||!canWrite())return;
   pending++;
   queue=queue.then(()=>D.db.event('study-time-v1',{kind,seconds})).catch(()=>notice('本次用时未能记录，请检查本地存储。')).finally(()=>pending--);
  };
 }
 function attach(ctx){
  const {type,main,route,link,course}=ctx;
  const key='day-entry:'+course.id;
  if(type==='today'||type==='home'){
   visit=null;try{sessionStorage.removeItem(key)}catch{}return;
  }
  if(!visit)try{
   const saved=JSON.parse(sessionStorage.getItem(key));
   if(saved?.route===route&&Number.isInteger(saved.i)&&saved.i>=1&&saved.i<=12)visit=saved;
  }catch{}
  if(!visit||!['quiz','recall','focus','question','chapter'].includes(type))return;
  if(!route.startsWith(visit.route.split('/')[0]+'/')&&type!=='quiz')return;
  const same=visit.route===route||visit.route.startsWith('quiz/quick/')&&type==='quiz';
  if(same&&visit.opt&&['practice','new','recall'].includes(visit.kind))startTime(ctx,visit.kind);
  try{sessionStorage.setItem(key,JSON.stringify({route,i:visit.i}))}catch{}
  const back=document.createElement('div');
  back.className='plan-back';
  back.innerHTML=link('today','← 今日学习')+'<span>'+'本轮第 '+visit.i+' 项'+'</span>';
  main.prepend(back);
 }
 async function render(ctx){
  const {course,main,link,esc,seq,isCurrent,notice,canWrite,D}=ctx;
  let data=await collect(ctx);
  if(!isCurrent(seq))return;
  let cfg=structuredClone(data.prefs.config),message='',busy=false;
  const wrap=document.createElement('section');
  wrap.id='day-plan';main.replaceChildren(wrap);
  const save=(body)=>{
   if(!canWrite()||busy||!isCurrent(seq))return;
   const day=datestr(new Date());
   if(day!==data.today){notice('日期已改变，已重新安排，请确认后再操作。');ctx.go('today');return}
   busy=true;pending++;D.pending++;
   wrap.setAttribute('aria-busy','true');
   queue=queue.then(async()=>{
    try{
     const db=D.db;
     await db.transaction(['events'],async tx=>{
      const st=tx.objectStore('events');
      const req=q=>new Promise((yes,no)=>{q.onsuccess=()=>yes(q.result);q.onerror=()=>no(q.error)});
      const recent=await req(st.getAll(IDBKeyRange.bound('plan1:','plan1:\uffff')));
      let now=Date.now();
      for(const r of recent)if(r.type==='plan-v1'&&r.day<=day&&DTHQuiz.inScope(r,DTHQuiz.cutoff()))now=Math.max(now,Date.parse(r.at)+1);
      const v={...body,day,courseId:course.id,type:'plan-v1',id:'plan1:'+crypto.randomUUID(),at:new Date(now).toISOString()};
      validate(v,course.id);await req(st.add(v));
     });
     if(!isCurrent(seq))return;
     data=await collect(ctx);
     if(!isCurrent(seq))return;
     cfg=structuredClone(data.prefs.config);message=body.action==='config'?'安排已保存。':'已更新本书的复习安排。';
     draw();
    }catch(err){notice('更新失败，请重新打开核对。'+err.message)}
    finally{busy=false;pending--;D.pending--;wrap.removeAttribute('aria-busy')}
   });
  };
  function draw(){
   const view=agenda(data,cfg);
   const {tasks,done,future,held,remaining,used,eligible}=view;
   const {today,stats,sections,prefs}=data;
   const next=view.later[0];
   clearTimeout(dayTimer);
   if(next){
    // Do not interrupt an edit or change focus during a keyboard action.
    const refresh=()=>{
     if(!isCurrent(seq)||!wrap.isConnected||datestr(new Date())!==today)return;
     if(busy||wrap.querySelector('details[open]')||wrap.contains(document.activeElement)){
      dayTimer=setTimeout(refresh,15000);return;
     }
     draw();
    };
    dayTimer=setTimeout(refresh,Math.max(100,next.readyAt-Date.now()+5));
   }
   const muted=canWrite()?'':' disabled';
   const button=(key,text,extra='')=>'<button type="button" data-day="'+key+'" '+extra+muted+'>'+text+'</button>';
   const actions=[],choice=(act,text,task)=>{
    const i=actions.push({action:act,key:task.key,minutes:task.minutes,...(act==='undo'&&task.reviews!==undefined?{reviews:task.reviews}:{})})-1;
    return button('edit',text,'data-edit="'+i+'"');
   };
   const top=tasks[0],estimated=tasks.reduce((n,x)=>n+x.minutes,0);
   const info=remaining===null?'':remaining<0?'考试日期已过，请在计划中调整。':remaining===0?'今天考试':'距考试 '+remaining+' 天';
   const expired=cfg.chapters.filter(id=>!course.chapters.some(c=>c.id===id)).length;
   const allChapters=course.chapters.map(c=>'<label><input type="checkbox" name="chapter" value="'+esc(c.id)+'"'+
    (cfg.chapters.includes(c.id)?' checked':'')+'>'+esc(c.title)+'</label>').join('');
   const statsLine=(n,text)=>'<div><strong>'+n+'</strong><span>'+text+'</span></div>';
   function row(t,i){
    const open='<a class="day-open" data-task="'+i+'" href="#'+esc(t.route)+'">'+esc(t.title)+'</a>';
    const prior= t.prerequisiteFor&&course.questions.find(q=>q.id===t.prerequisiteFor);
    const candidates=prior?(prior.knowledgeIds||[]).flatMap(id=>(course.deepReading?.[id]?.links||[]).filter(x=>x.kind==='requires')):[];
    const prerequisite=candidates.length?course.chapters.filter(c=>!cfg.chapters.length||cfg.chapters.includes(c.id))
     .flatMap(c=>c.sections.map(s=>({c,s,source:candidates.find(x=>x.sectionId===s.id)}))).find(x=>x.source):null;
    const cue=prerequisite?'<small>'+link('chapter/'+prerequisite.c.id+'/'+prerequisite.s.id,'先修可选 · '+prerequisite.s.title)+' · '+esc(prerequisite.source.why)+'</small>':'';
    return '<li><span class="day-index">'+String(i+1).padStart(2,'0')+'</span><div class="day-copy"><small>'+label[t.kind]+' · 约 '+t.minutes+' 分钟</small>'+open+
     '<span>'+esc(t.why)+'</span>'+cue+'</div><details><summary aria-label="调整第 '+(i+1)+' 项">调整</summary><div class="day-actions">'+
     (t.partial?'':choice('done','今日完成',t))+choice('defer',t.partial?'明天继续':'明天再学',t)+choice('pause','暂停',t)+choice('skip','今天跳过',t)+
     (i?choice('pin','先学这项',t):'')+'</div></details></li>';
   }
   const mini=(items,title,line,act,text)=>{
    if(!items.length)return '';
    const id='day-more-'+(items===done?'completed':act);
    return '<details class="day-panel" id="'+id+'"><summary>'+title+' · '+items.length+'</summary><div class="day-mini">'+
     items.slice(0,30).map(t=>'<div><span>'+esc(line(t))+'</span>'+
      (items===future&&t.readyAt>Date.now()&&!t.skipped?link(t.route,'提前练习'):choice(act,text,t))+'</div>').join('')+
     (items.length>30?'<small>先列前 30 项，调整后顺次递补。</small>':'')+'</div></details>';
   };
   const plan=remaining===null||remaining<0?'':(()=>{
    const available=capacity(cfg,today,cfg.exam)-Math.min(used,view.daily),work=view.examWork;
    return '<p class="day-note">按当前范围，今天到考试日还可安排约 '+available+' 分钟。考前已知待办约 '+work+' 分钟。'+(view.afterExam?view.afterExam+' 项已延期至考后。':'')+
     (work>available?'时间可能不足，可调整每日时长或范围。':'')+
     (remaining<=3?'临考优先安排独立检测和回忆。':'')+'后续新到期的内容会在打开时重新计算。</p>';
   })();
   const week='<details class="day-panel" id="day-week"><summary>未来七天 · 已知任务</summary>'+
    view.forecast.map((x,i)=>'<div class="week-row"><span>'+(i?x.date.slice(5):'今天')+'</span><span class="week-track" aria-hidden="true"><span style="width:'+(100*x.minutes/Math.max(1,view.daily,...view.forecast.map(item=>item.minutes)))+'%"></span></span><span>'+x.count+' 项 · '+x.minutes+' 分'+(x.minutes>x.capacity?'<small>超出预算</small>':'')+'<small class="week-forecast">预计安排 '+x.planned+' / '+x.capacity+' 分 · 完成 '+x.finished+' 项</small></span></div>').join('')+
    '<small>按到期日列出已知任务量。预计安排含积压和分次任务，仅作预算参考，不改变到期日。已暂停的任务暂不计，后续新任务随学习记录更新。</small></details>';
   wrap.innerHTML='<div class="day-links">'+link('home','← 学习首页')+link('quiz','混合练习与检测 →')+'</div>'+
    '<div class="day-head"><div><small>'+today+'　'+info+'</small><h1>今日学习</h1></div>'+
    '<div class="day-mins" role="group" aria-label="今天有多少时间">'+[10,30,60].map(n=>button('time',n+' 分钟','data-min="'+n+'" aria-pressed="'+(view.daily===n)+'"')).join('')+'</div></div>'+
    (!canWrite()?'<p class="warning">存储不可写，无法保存调整。已有记录可在备份区导出。</p>':'')+
    (prefs.future?'<p class="warning">发现时间异常的记录。请核对设备日期，未来记录保留，暂不用于排期或判断掌握度。</p>':'')+
    (expired?'<p class="warning">有 '+expired+' 个范围内的旧章节已变动，请重新选择考试范围。</p>':'')+
    '<div class="day-banner"><div><b>'+(view.daily===0?'今天休息 · 未完成任务保留':top?'本轮 '+tasks.length+' 项 · 约 '+estimated+' 分钟':used>=view.daily?'今天的安排已完成':'暂时没有合适的任务')+
    '</b><span>今日预算 '+view.daily+' 分钟'+(done.length?' · 已完成 '+done.length+' 项，约 '+used+' 分钟':'')+(top?' · 随时可以调整顺序':' · 也可自由阅读或检测')+'</span></div>'+
    (top?link(top.route,'开始学习 →','class="day-start" data-task="0"'):link('home','自由学习 →','class="day-start"'))+'</div>'+
    '<div role="status" class="day-status">'+esc(message)+'</div>'+
    (next&&view.daily?'<p class="day-note" id="day-later">稍后复测 · '+esc(DTHQuiz.readyLabel(next.readyAt).replace(today+' ',''))+
     ' 起　'+esc(next.title)+'　'+link(next.route,'提前练习')+'<small>提前答对会保留记录，到时仍可正式复测。</small></p>':'')+
    (tasks.length?'<ol class="day-list">'+tasks.map(row).join('')+'</ol>':'')+
    '<p class="day-note">按日估算，每轮最多 12 项。'+(eligible.length>tasks.length?'其余 '+(eligible.length-tasks.length)+' 项会在后续安排中重新考虑。':'')+
    '完成阅读可在“调整”中标记，不改变知识点自评。</p>'+
    week+mini(done,'今天已完成',t=>t.title,'undo','再练一次')+
    mini(held,'暂停和延期',t=>(t.until?t.until:'暂停')+' · '+t.title,'resume','恢复')+
    mini(future,'后续复习',t=>(t.skipped?'今天已跳过，后续继续':t.readyAt?DTHQuiz.readyLabel(t.readyAt)+' 起可复测':t.due)+' · '+t.title,'undo','今天练')+
    '<details class="day-panel" id="day-config"><summary>学习计划与考试范围</summary><form><div class="day-inputs">'+
    '<label>每日分钟<input name="minutes" type="number" min="5" max="240" required value="'+cfg.minutes+'"></label>'+
    '<label>考试日期（选填）<input type="date" name="exam" value="'+cfg.exam+'"></label>'+
    '<label>优先安排<select name="focus">'+settings.map((k,i)=>'<option value="'+k+'"'+(cfg.focus===k?' selected':'')+'>'+['综合','回忆','练题','新课'][i]+'</option>').join('')+'</select></label></div>'+
    '<details id="day-overrides"><summary>周末与指定日期（选填）</summary><div class="day-inputs">'+
    '<label>周末分钟<input type="number" min="5" max="240" name="weekend" placeholder="跟随每日" value="'+(cfg.weekendMinutes??'')+'"></label>'+
    '<label>指定日期<input type="date" name="special" value="'+today+'"></label>'+
    '<label>当日分钟<input type="number" min="0" max="240" name="specialMinutes"  placeholder="空白恢复常规" value="'+(cfg.dateMinutes?.[today]??'')+'"></label></div>'+
    '<label>独立复测间隔（小时）<input type="number" min="1" max="168" name="reviewHours" value="'+(cfg.reviewHours??12)+'" required></label>'+
    '<small>指定日期优先，填 0 设休息日，或填 5 至 240 分钟。留空取消。原题和独立检测须跨日且达到设定间隔，才确认间隔复测。'+
     Object.entries(cfg.dateMinutes||{}).filter(([d])=>d>=today).sort().slice(0,7).map(([d,m])=>' '+d+' · '+m+' 分').join('')+'</small></details>'+
    '<fieldset><legend>章节范围 · 不选即全书</legend>'+allChapters+'</fieldset>'+
    '<label class="time-opt"><input type="checkbox" name="timing" '+(cfg.timeStudy?'checked':'')+'> 按我的用时调整估时</label><small>仅记录从计划进入的任务。离开任务时在本书保存活跃秒数，不记具体操作。切到后台或 60 秒无操作即暂停。同类积累 3 次后按最近样本校准，关闭后恢复默认估时。</small>'+
    '<button class="day-start"'+muted+'>保存并重新安排</button></form></details>'+plan+
    '<details class="day-panel" id="day-report"><summary>本书学习报告</summary><div class="day-stats">'+
    statsLine(stats.read+' / '+sections,'已标记阅读')+statsLine(stats.attempted,'当前题目已作答')+statsLine(stats.independent,'曾独立提交')+
    statsLine(stats.helped,'最近一次用过辅助')+statsLine(stats.wrong,'错题本待复习')+statsLine(stats.reviewed,'已自评回忆')+
    statsLine(stats.retained,'跨日按期完整想起')+statsLine(stats.unverified,'尚待跨日确认')+
    statsLine(stats.quiz.completed,'完成的组练与检测')+statsLine(stats.quiz.unfinished,'未交检测与练习')+
    '</div><p class="day-note">题目按当前版本去重，旧记录未追踪辅助情况时不计入独立提交。回忆和独立检测单独统计。间隔按自评估算，未想起或用提示后次日复习，遗漏部分隔两天，提前练习不会推迟到期日。完整想起从三天起逐次延长至 7、14、30 天。自评与系统建议分开保存。</p></details>';
   wrap.onclick=e=>{
    const open=e.target.closest('[data-task]');
    if(open){visit={route:tasks[+open.dataset.task].route,i:+open.dataset.task+1,kind:tasks[+open.dataset.task].kind,opt:!!cfg.timeStudy};return}
    const b=e.target.closest('button[data-day]');if(!b||busy)return;
    if(b.dataset.day==='time'){
     const minutes=+b.dataset.min;
     const next=cfg.weekendMinutes||cfg.dateMinutes?{...cfg,dateMinutes:{...cfg.dateMinutes,[today]:minutes}}:{...cfg,minutes};
     save({action:'config',config:next});
    }
    if(b.dataset.day==='edit'){
     const item=actions[+b.dataset.edit];
     if(item.action==='defer')item.until=dateAdd(today,1);
     save(item);
    }
   };
   const date=wrap.querySelector('[name=special]'),override=wrap.querySelector('[name=specialMinutes]');
   date.onchange=()=>{override.value=cfg.dateMinutes?.[date.value]??''};
   wrap.querySelector('form').onsubmit=e=>{
    e.preventDefault();const fd=new FormData(e.target);
    const next={reviewHours:Number(fd.get('reviewHours')),timeStudy:fd.has('timing'),minutes:Number(fd.get('minutes')),exam:fd.get('exam'),focus:fd.get('focus'),chapters:fd.getAll('chapter')};
    if(fd.get('weekend'))next.weekendMinutes=Number(fd.get('weekend'));
    const dates={...cfg.dateMinutes};
    if(override.value&&!date.value){notice('请先选择需要调整的日期。');return}
    if(override.value&&Number(override.value)!==0&&!validBudget(Number(override.value))){notice('休息日填 0，其他日期可填 5 至 240 分钟。');return}
    if(override.value)dates[date.value]=Number(override.value);
    else delete dates[date.value];
    if(Object.keys(dates).length)next.dateMinutes=dates;
    save({action:'config',config:next});
   };
  }
  draw();
 }
 const api={capacity,budgetFor,select,spacing,estimateQuestion,adjust,validTime,stopTime,dateAdd,choices,validate,agenda,collect,home,render,attach,dirty:()=>!!pending,flush:()=>queue};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.DTHPlan=api;
})(typeof window==='object'?window:globalThis);
