/* Immutable snapshots only, including pre-2.9 submissions and real grading rules. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
const P=global.DTHPlan=require('../assets/plan.js');
require('../assets/practice.js');require('../assets/quiz.js');require('../assets/mastery.js');
global.DTHRecall={catalog:()=>[]};global.DTHLibrary={recallSources:()=>[]};
const C=require('../examples/subjects-course.json'),q=C.questions[0],good={t:'1.5',det:'-5',area:'5'};
const {q:mix,answers}=require('./grading28.cjs');
const M={id:'mixed-book',questions:[{...mix,origin:'teacher_exercise'}],chapters:[{id:'chapter',sections:[{id:'section',
 knowledgePoints:['rate','direction','reason'].map(id=>({id,questionIds:[mix.id]}))}]}],
 active:{questions:{[mix.id]:{parts:{a:'rate',b:'direction',c:'reason'}}}}};
const at=(day,h=12,m=0)=>new Date(2026,4,day,h,m).toISOString();
function attempt(course,date,userAnswer,fields={}){
 const q=course.questions[0];
 return {id:'a'+date,courseId:course.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,referenceAnswer:q.answer,
  referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,userAnswer),userAnswer,submittedAt:date,
  viewedAnswerBeforeSubmission:false,trainingTracking:1,...fields};
}
function quiz(course,date,userAnswer,mode='test'){
 const q=course.questions[0],run=crypto.randomUUID(),rows=[];
 for(const body of [{action:'start',edition:'2.8.0',questions:[q],papers:[],mode,minutes:0},
   {action:'edit',index:0,answers:userAnswer},{action:'finish',timedOut:false,results:[DTHGrading.grade(q,userAnswer)]}]){
  const rev=rows.length;
  rows.push({type:'quiz-v1',courseId:course.id,at:date,attachments:[],rev,run,token:crypto.randomUUID(),id:'quiz1:'+run+'/'+rev,
   previous:rows.at(-1)?.token??null,...body});
 }
 assert.equal(DTHQuiz.checkMerge([],rows),null);
 return rows;
}
const ctx=(course,attempts,events=[])=>({course,D:{db:{list:async k=>k==='attempts'?attempts:k==='events'?events:[],
 notebookData:async()=>({attempts,events})}}});
const rows=async(...params)=>Object.fromEntries((await DTHMastery.rows(ctx(...params))).map(r=>[r.id,r.dimensions]));
const weak=(attempts,events=[])=>DTHQuiz.choose(M,{pool:M.questions,strategy:'weak',facts:DTHQuiz.tags(M,attempts,events),size:1,
 weak:new Set(),recent:new Set()}).questions.length;
const bad=attempt(M,at(1),{...answers,n:'-1/6'}),fix=attempt(M,at(1,12,1),answers);
const wrong=attempt(C,at(1),{...good,det:'0'}),late=attempt(C,at(2,23,59),good);
const errors=[];
async function check(name,fn){try{await fn();console.log('pass '+name)}catch(e){errors.push(e);console.error('fail '+name,e.stack)}}
const config=(reviewHours,dateMinutes={})=>({id:'cfg',type:'plan-v1',action:'config',day:'2026-05-01',at:at(1),courseId:C.id,
 config:{minutes:30,chapters:['math'],exam:'2026-05-07',focus:'practice',dateMinutes,reviewHours}});
const target=tasks=>tasks.find(t=>t.route==='quiz/quick/q-math');
const agenda=async(attempts,events,day,h,m)=>{
 const data=await P.collect(ctx(C,attempts,events),'2026-05-0'+day);
 return P.agenda(data,data.prefs.config,Date.parse(at(day,h,m)));
};
(async()=>{
 await check('one error affects only its own point, including after restoration',async()=>{
  const wrongAgain=attempt(C,at(2),wrong.userAnswer);
  const a=[wrong,wrongAgain],b=JSON.stringify(a);
  const result=await rows(C,a);
  assert.equal(result['math-vector'].retained,1);
  assert.equal(result['math-vector'].unconfirmed,0);
  assert.equal(result['math-area'].retained,0);
  assert.equal(result['math-area'].unconfirmed,1);
  assert.equal(result['s-math'].unconfirmed,1);
  assert.deepEqual(await rows(C,JSON.parse(b).reverse()),result);
  assert.equal(JSON.stringify(a),b);
 });
 await check('a mixed correction stays weak until a delayed, independent retest',async()=>{
  const records=[bad,fix];
  assert.equal(weak([bad]),1);assert.equal(weak(records),1);
  const d=await rows(M,records);
  assert.equal(d.rate.partialPending,1);assert.equal(d.direction.partialPending,0);
  assert.equal(d.reason.partialPending,0);assert.equal(d.reason.independent,0);
  assert.equal(d.section.partialPending,1);
  assert.equal(weak(records,quiz(M,at(2,0),answers)),1);
  const events=quiz(M,at(2,0,1),answers);
  assert.equal(weak(records,events),0);
  const e=await rows(M,records,events);
  assert.equal(e.rate.retained,1);assert.equal(e.rate.partialPending,0);
  assert.equal(e.reason.retained,0);assert.equal(e.section.retained,0);
  assert.equal(weak(records,quiz(M,at(3),answers,'practice')),1);
 });
 await check('legacy, altered, conflicting and assisted answers cannot release a pending part',async()=>{
  for(const change of [{questionVersion:'old'},{trainingTracking:undefined},{viewedAnswerBeforeSubmission:true},
    {judgment:{...fix.judgment,parts:[]}}, {referenceAnswerVersion:'v0'}]){
   assert.equal(weak([bad,fix,attempt(M,at(3),answers,change)]),1);
  }
  assert.equal(weak([bad,fix,attempt(M,at(3),answers),attempt(M,at(3),answers,{id:'other'})]),1);
  assert.equal(weak([bad,fix,attempt(M,at(3),answers),attempt(M,at(4),bad.userAnswer)]),1);
 });
 await check('no false due task at midnight or after an early warm-up',async()=>{
  for(const [arr,events] of [[[wrong,late],[]],[[wrong,late,attempt(C,at(3,8),good)],[]],
    [[wrong,late],quiz(C,at(3,8),good)],[[wrong,late],quiz(C,at(3,8),good,'practice')]]){
   const before=await agenda(arr,events,3,11,58);
   assert.equal(target(before.eligible),undefined);assert.equal(target(before.done),undefined);
   assert.equal(target(before.future)?.readyAt,Date.parse(at(3,11,59)));
   assert.ok(target((await agenda(arr,events,3,11,59)).tasks));
  }
  const after=await agenda([wrong,late],quiz(C,at(3,12),good),3,12,1);
  assert.ok(target(after.done));assert.equal(target(after.tasks),undefined);
 });
 await check('48h and rest day keep the same evidence anchor',async()=>{
  const arr=[wrong,late,attempt(C,at(3),good)];
  const cfg=config(48,{'2026-05-04':0});
  const first=await agenda(arr,[cfg],3,12,1);
  assert.equal(target(first.future)?.readyAt,Date.parse(at(4,23,59)));
  const rest=await agenda(arr,[cfg],4,23,59);
  assert.equal(rest.tasks.length,0);assert.equal(rest.daily,0);
  assert.equal(target((await agenda(arr,[cfg],5,8,0)).tasks)?.readyAt,Date.parse(at(4,23,59)));
 });
 await check('an hour is never sufficient on the same calendar day',async()=>{
  const a=[wrong,attempt(C,at(2,10),good)];
  assert.equal(target((await agenda(a,[config(1)],2,15,0)).future)?.readyAt,Date.parse(at(3,0)));
  assert.ok(target((await agenda(a,[config(1)],3,0,0)).tasks));
 });
 await check('only explicitly scoped assistance is isolated',async()=>{
  const course={...C,activeVersions:{[q.id]:'v'}};
  const help={id:'step',type:'active-v1',courseId:C.id,at:at(2,10),action:'hint',
   key:{kind:'steps',scope:'question',version:'v',target:q.id},data:{attempt:late.id,itemId:'signed',
    items:[{id:'signed',pointId:'math-area'}]}};
  const d=await rows(course,[wrong,late],[help]);
  assert.equal(d['math-vector'].retained,1);
  assert.equal(d['math-vector'].independent,1);
  assert.equal(d['math-area'].retained,0);
  assert.equal(d['math-area'].assisted,1);
  assert.equal(d['s-math'].assisted,1);
  const old=await rows(course,[wrong,late],[{...help,key:{...help.key,version:'old'}}]);
  assert.equal(old['math-vector'].independent,0);assert.equal(old['math-vector'].retained,0);
 });
 await check('a mixed test alone schedules the first retest without a self-rating',async()=>{
  const events=[...quiz(M,at(1),bad.userAnswer),...quiz(M,at(2,23,59),answers)];
  const data=await P.collect(ctx(M,[],events),'2026-05-03');
  const plan=P.agenda(data,data.prefs.config,Date.parse(at(3,9)));
  assert.equal(plan.later.length,1);assert.equal(plan.later[0].readyAt,Date.parse(at(3,11,59)));
  assert.equal(plan.later[0].hasEvidence,true);
  const valid=await P.collect(ctx(M,[],[...events,...quiz(M,at(3,12),answers)]),'2026-05-03');
  assert.equal(P.agenda(valid).done.length,1);assert.equal(P.agenda(valid).tasks.length,0);
 });
 await check('an early lapse cancels old evidence, a skipped or paused check stays off today',async()=>{
  const a=[wrong,late];
  const data=await P.collect(ctx(C,a),'2026-05-03');
  const key=target(data.all).key;
  const event=action=>({id:action,type:'plan-v1',key,day:'2026-05-03',at:at(3,9),courseId:C.id,minutes:9,action});
  const skipped=await agenda(a,[event('skip')],3,12,1);
  assert.equal(target(skipped.tasks),undefined);assert.equal(target(skipped.future).skipped,true);
  assert.equal(target((await agenda(a,[event('pause')],3,8,0)).held).readyAt,Date.parse(at(3,11,59)));
  const tried=[...a,attempt(C,at(3,9),wrong.userAnswer),attempt(C,at(3,10),good)];
  const plan=await agenda(tried,[],3,12,0);
  assert.equal(target(plan.future).readyAt,Date.parse(at(4,0)));
  assert.equal(target(plan.eligible),undefined);
  assert.match(DTHQuiz.readyLabel(Date.parse(at(3,11,58))+1234),/11:59$/);
 });
 await check('a fresh error in one mixed part does not erase its sibling',async()=>{
  const first=[bad,fix,attempt(M,at(3),{...answers,c:'1'})];
  const d=await rows(M,first);
  assert.equal(d.rate.retained,1);assert.equal(d.rate.partialPending,0);
  assert.equal(d.direction.partialPending,1);assert.equal(d.section.partialPending,1);
  assert.equal(weak([...first,attempt(M,at(4),answers)]),1);
  assert.equal(weak([...first,attempt(M,at(4),answers),attempt(M,at(5),answers)]),0);
 });
 if(errors.length)process.exitCode=1;
})();
