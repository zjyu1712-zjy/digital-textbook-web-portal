/* Synthetic event replay. Keep both submitted grades and old backup rows immutable. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
const P=global.DTHPlan=require('../assets/plan.js');
require('../assets/practice.js');require('../assets/quiz.js');require('../assets/mastery.js');
global.DTHRecall={catalog:()=>[]};global.DTHLibrary={recallSources:()=>[]};
const book=require('../examples/subjects-course.json'),q=book.questions[0],C={...book,activeVersions:{[q.id]:'v'}};
const good={t:'1.5',det:'-5',area:'5'},bad={...good,det:'0'};
const at=(d,h=12,m=0)=>new Date(2026,4,d,h,m).toISOString();
Date.now=()=>Date.parse(at(6,12,1));
function original(date,answer=good,extra={}){
 return {id:'a'+date,courseId:C.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,referenceAnswer:q.answer,
  referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,answer),userAnswer:answer,submittedAt:date,
  viewedAnswerBeforeSubmission:false,trainingTracking:1,...extra};
}
function quiz(first=at(3,8),finish=at(3,11),start=at(3,7),practice=false){
 const run=crypto.randomUUID(),rows=[];
 function add(at,body){
  const rev=rows.length;
  rows.push({type:'quiz-v1',courseId:C.id,at,attachments:[],rev,run,token:crypto.randomUUID(),id:'quiz1:'+run+'/'+rev,
   previous:rows.at(-1)?.token??null,...body});
 }
 add(start,{action:'start',edition:'3.1.0',questions:[q],papers:[],mode:practice?'practice':'test',minutes:0});
 add(first,{action:'edit',index:0,answers:good});
 if(practice)add(finish,{action:'check',index:0});
 else add(finish,{action:'finish',timedOut:false,results:[DTHGrading.grade(q,good)]});
 assert.equal(DTHQuiz.checkMerge([],rows),null);
 return rows;
}
const ctx=(attempts,events,drafts,course)=>({course,store:{currentKey:k=>k},D:{activeStore:{currentKey:k=>k},db:{
 list:async k=>k==='attempts'?attempts:k==='events'?events:k==='drafts'?drafts:[],notebookData:async()=>({attempts,events})}}});
async function state(attempts,events=[],drafts=[],course=C){
 const c=ctx(attempts,events,drafts,course),plan=await P.collect(c,'2026-05-06');
 const all=await DTHMastery.rows(c),row=id=>all.find(r=>r.id===id).dimensions;
 const facts=DTHQuiz.tags(course,attempts,events,null,undefined,drafts);
 const weak=DTHQuiz.choose(course,{pool:[q],strategy:'weak',facts,size:1,weak:new Set(),recent:new Set()}).questions.length;
 return {s:plan.stats,d:row('s-math'),a:row('math-area'),v:row('math-vector'),f:facts.get(q.id),weak,plan};
}
const miss=original(at(2,7),bad),fix=original(at(2,8)),answer=original(at(3,11),good,{startedAt:at(3,7)});
const draft={id:'B',questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,courseId:C.id,viewedAnswer:true,viewedAt:at(3,9)};
const post={id:'v',at:at(3,9),type:'view-answer-after-submit',attemptId:fix.id,questionId:q.id,courseId:C.id};
const failures=[];
async function check(name,fn){try{await fn();console.log('pass',name)}catch(e){failures.push(e);console.error('fail',name,e.stack)}}
(async()=>{
 await check('another draft opens the answer, plan and library agree even after restoring',async()=>{
  const args=[[answer],[],[draft]],snapshot=JSON.stringify(args);
  for(const input of [args,JSON.parse(snapshot)]){
   const {s,d,a,f}=await state(...input);
   assert.deepEqual([d.independent,d.assisted,d.awaiting],[0,1,1]);
   assert.deepEqual([s.independent,s.helped],[d.independent,d.assisted]);
   assert.deepEqual([a.independent,a.assisted],[0,1]);
   assert.equal(f.submissions.get(answer.id).mode,'assisted');
  }
  assert.equal(JSON.stringify(args),snapshot);
 });
 await check('post-submit review blocks an overlapping test both before and after its first input',async()=>{
  for(const first of [at(3,8),at(3,10)]){
   const events=[post,...quiz(first)],attempts=[miss,fix],snapshot=JSON.stringify([attempts,events]);
   for(const args of [[attempts,events],JSON.parse(snapshot).map(rows=>rows.reverse())]){
    const {a,d,f,weak,s}=await state(...args);
    assert.equal(f.retained,false);assert.equal(weak,1);assert.equal(f.unconfirmed,true);
    assert.equal(a.retained,0);assert.equal(a.awaiting,1);assert.equal(d.independent,1);
    assert.equal(s.independent,1);assert.equal(f.submissions.get(fix.id).mode,'independent');
   }
   assert.equal(JSON.stringify([attempts,events]),snapshot);
  }
 });
 await check('wrong time, question, source snapshot, course or attempt cannot erase credit',async()=>{
  const run=quiz();
  for(const change of [{attemptId:'absent'},{courseId:'no'},{questionId:'other'},{at:at(3,6)},{at:at(3,12)},{at:at(2,5)}]){
   const {f}=await state([miss,fix],[{...post,...change},...run]);assert.equal(f.retained,true);
  }
  const old=original(at(2,9),good,{questionSnapshot:{...q,title:'改版'}});
  const {f}=await state([miss,fix,old],[{...post,attemptId:old.id},...run]);assert.equal(f.retained,true);
 });
 await check('reviewing a submission in the very same millisecond does not change its own mode',async()=>{
  const {s,d,f}=await state([miss,fix],[{...post,at:fix.submittedAt}]);
  assert.equal(f.independentCorrection,true);assert.equal(s.independent,1);assert.equal(d.assisted,0);
  const sameEnd=await state([miss,fix],[{...post,at:at(3,11)},...quiz()]);
  assert.equal(sameEnd.a.retained,0);
 });
 await check('original draft opened before help, written later still needs independent retry',async()=>{
  const timing=DTHQuiz.timing(DTHQuiz.editTimes(q,[],{},good,at(3,10)),at(3,11));
  const {s,d,f}=await state([miss,fix,{...answer,responseTiming:timing}],[post]);
  assert.deepEqual([s.independent,s.helped,d.assisted,f.retained],[0,1,1,false]);
 });
 await check('practice answer revealed in another ongoing run cannot certify an independent test',async()=>{
  const {f}=await state([miss,fix],[...quiz(),...quiz(at(3,8),at(3,9),at(3,7),true)]);
  assert.equal(f.retained,false);assert.ok(f.awaiting);
 });
 await check('explicitly scoped hints stay local, later independent corrections and delayed tests work',async()=>{
  const step={id:'h',type:'active-v1',courseId:C.id,at:at(3,9),action:'hint',
   key:{kind:'steps',scope:'question',version:'v',target:q.id},data:{attempt:fix.id,afterSubmission:true,itemId:'signed',items:[{id:'signed',pointId:'math-area'}]}};
  const events=[step,...quiz()];
  const {v,a,weak}=await state([miss,fix],events);
  assert.equal(v.retained,1);assert.equal(a.retained,0);assert.equal(weak,1);
  const records=[miss,fix,original(at(4,9))];
  assert.equal((await state(records,events)).weak,1);
  assert.equal((await state([...records,original(at(5))],events)).weak,0);
 });
 await check('unknown older records, tied submissions and contradictory subgrades receive no independent credit',async()=>{
  const rows=[[{...answer,trainingTracking:undefined}],[answer,{...answer,id:'tied'}],
   [{...answer,judgment:{...answer.judgment,parts:[]}}]];
  for(const input of rows){
   const {s,d,f}=await state(input);
   assert.equal(s.independent,0);assert.equal(d.independent,0);assert.equal(d.unknown,1);
   assert.equal(f.interval.days,0);
  }
 });
 await check('no transfer credit when reference or a second answer is timestamped with the first success',async()=>{
  const id=C.active.questions[q.id].variants[0].id;
  const event=(action,id2)=>({id:id2,at:at(3,7),type:'active-v1',action,courseId:C.id,key:{kind:'variant',scope:'question',version:'v',target:q.id,id},
   data:{id,input:'-7',status:'correct',hints:0}});
  for(const kind of ['hint','reveal','submit']){
   const events=[event('submit','A'),event(kind,'Z')];
   for(const es of [events,events.slice().reverse()])assert.equal((await state([],es)).a.blindTransfer,0);
  }
 });
 if(failures.length)process.exitCode=1;
})();
