/* Reproduce schedule and evidence edge cases in memory with the authored examples. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
const P=global.DTHPlan=require('../assets/plan.js');
require('../assets/practice.js');require('../assets/quiz.js');require('../assets/mastery.js');
const C=require('../examples/subjects-course.json'),q=C.questions[0];
const attempt=(d,h,det='-5',support=false)=>{
 const at=new Date(2026,3,d,h,0,0).toISOString(),userAnswer={t:'1.5',det,area:'5'};
 return {id:'a'+at,courseId:C.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,referenceAnswer:q.answer,
  referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,userAnswer),userAnswer,submittedAt:at,
  viewedAnswerBeforeSubmission:support,trainingTracking:1};
};
const wrong=attempt(1,8,'0'),good=attempt(2,11),assist=attempt(3,8,'-5',true);
const midnight=attempt(3,0),before=attempt(2,23);
before.submittedAt=new Date(Date.parse(midnight.submittedAt)-1000).toISOString();
const cfg={minutes:10,exam:'2026-04-06',chapters:[],focus:'all'};
const today='2026-04-03';
const task={key:'q',title:'一道题',kind:'practice',minutes:8,score:80,due:today};
const plan={all:[task],prefs:{config:cfg,controls:new Map(),pinned:new Map(),done:new Map()},today,complete:new Map()};
const run=async()=>{
 const failures=[];
 const check=async(name,fn)=>{try{await fn();console.log('pass '+name)}catch(e){failures.push(e);console.error('fail '+name,e.message)}};
 const status=async(attempts,events=[])=>{
  const facts=DTHQuiz.tags(C,attempts,events),v=facts.get(q.id);
  const selected=DTHQuiz.choose(C,{pool:[q],strategy:'weak',facts,weak:new Set(),size:1,recent:new Set()}).questions.length;
  const rows=await DTHMastery.rows({course:C,D:{db:{list:async k=>k==='attempts'?attempts:k==='events'?events:[]}}});
  const row=rows.find(r=>r.id===q.knowledgeIds[0]);
  return {v,selected,d:row.dimensions};
 };
 await check('today skip retained in known work and next available day',()=>{
  const v=P.agenda({...plan,prefs:{...plan.prefs,done:new Map([['q',{action:'skip'}]])}});
  assert.equal(v.tasks.length,0);assert.equal(v.examWork,8);
  assert.equal(v.forecast[0].planned,0);assert.equal(v.forecast[1].planned,8);
 });
 await check('zero-day exception and persistent day overrides preserve other capacity',()=>{
  const c={...cfg,dateMinutes:{[today]:0},reviewHours:12};
  const e={type:'plan-v1',courseId:C.id,id:'x',action:'config',at:'2026-04-03T01:00:00.000Z',day:today,config:c};
  P.validate(e,C.id);assert.equal(P.capacity(c,today,'2026-04-05'),20);
  assert.equal(P.agenda(plan,c).forecast[1].planned,8);
  for(const reviewHours of [0,-1,'12',1.5,169])assert.throws(()=>P.validate({...e,config:{...c,reviewHours}},C.id));
 });
 await check('midnight separated by one second cannot certify retention',async()=>{
  const {d,v,selected}=await status([wrong,before,midnight]);
  assert.equal(selected,1);assert.equal(v.retained,false);assert.equal(d.retained,0);assert.equal(d.crossDates,1);
 });
 await check('same-day relapse or assistance breaks the run in both views',async()=>{
  for(const lapse of [attempt(3,8,'0'),assist]){
   const {d,selected}=await status([wrong,good,lapse,attempt(3,10)]);
   assert.equal(selected,1);assert.equal(d.retained,0);
   const later=await status([wrong,good,lapse,attempt(3,10),attempt(4,9)]);
   assert.equal(later.selected,0);assert.equal(later.d.retained,1);
  }
 });
 await check('assisted without error remains awaiting independent check',async()=>{
  const first=await status([assist]);
  assert.equal(first.selected,1);assert.ok(first.v.awaiting);assert.ok(!first.v.wrong);
  assert.equal((await status([assist,attempt(4,10)])).selected,0);
 });
 await check('configured review interval affects quiz and evidence without rewriting',async()=>{
  const original=[wrong,good,attempt(3,11)],copy=JSON.stringify(original);
  const events=[{type:'plan-v1',id:'x',courseId:C.id,action:'config',day:'2026-04-03',at:'2026-04-03T00:00:00.000Z',config:{...cfg,reviewHours:48}}];
  const limited=await status(original,events),normal=await status(original);
  assert.equal(normal.selected,0);assert.equal(normal.d.retained,1);
  assert.equal(limited.selected,1);assert.equal(limited.d.retained,0);
  assert.equal(JSON.stringify(original),copy);
 });
 await check('partial drafts use remaining fields and preserve final review time',()=>{
  const full=P.estimateQuestion(q);
  assert.equal(P.estimateQuestion(q,{t:'1.5',det:'-5'}),3);
  assert.equal(P.estimateQuestion(q,{t:'1.5',det:'-5',area:'5'}),1);
  assert.equal(P.estimateQuestion(q,{t:'  '}),full);
 });
 await check('mixed feedback respects objective parts, snapshots and self limits',async()=>{
  const {q:mix,answers}=require('./grading28.cjs');
  const test={...mix,origin:'teacher_exercise'},c={id:'mixed-course',chapters:[{id:'chapter',sections:[{id:'section',knowledgePoints:[{id:'P',questionIds:[test.id]}]}]}],questions:[test],active:{questions:{[test.id]:{parts:{a:'P'}}}}};
  const submission=(day,ua)=>({id:'abc'+day,questionId:test.id,courseId:c.id,questionSnapshot:test,referenceAnswer:test.answer,
    questionVersion:test.version,referenceAnswerVersion:test.answer.version,judgment:DTHGrading.grade(test,ua),userAnswer:ua,
    submittedAt:new Date(2026,4,day,12).toISOString(),trainingTracking:1,viewedAnswerBeforeSubmission:false});
  const bad=submission(2,{...answers,n:'−1/6'}),ok=submission(3,answers);
  const rows=arr=>DTHMastery.rows({course:c,D:{db:{list:async k=>k==='attempts'?arr:[]}}});
  const first=await rows([bad]);
  assert.equal(first[0].self,1);assert.equal(first[0].dimensions.partialPending,1);assert.equal(first[1].errors,1);
  const second=await rows([bad,ok]);
  assert.equal(second[0].dimensions.independent,0);assert.equal(second[0].dimensions.partialPending,1);
  // 2.9 keeps the mixed error pending through the first correction.
  const confirmed=await rows([bad,ok,submission(4,answers)]);
  assert.equal(confirmed[0].dimensions.partialPending,0);
  assert.equal(confirmed[0].dimensions.independent,0);
  assert.equal(confirmed[1].dimensions.retained,1);
  assert.equal(second[1].dimensions.independent,1);
  assert.deepEqual(DTHQuiz.diagnose(c,test,answers).map(x=>x.status),['correct','correct','self']);
  assert.deepEqual(DTHQuiz.diagnose(c,test,{...answers,n:''}).map(x=>x.status),['uncertain','correct','self']);
  const forged=structuredClone(ok);forged.judgment.parts[0].status='incorrect';
  assert.equal((await rows([forged]))[1].dimensions.independent,0);
 });
 await check('old quiz backup with mathematical minus keeps its ungraded result',async()=>{
  const run=crypto.randomUUID(),r=[];
  const add=body=>{
   const rev=r.length;
   r.push({type:'quiz-v1',courseId:C.id,at:new Date(2026,4,1,10,rev).toISOString(),attachments:[],rev,run,
    token:crypto.randomUUID(),id:'quiz1:'+run+'/'+rev,previous:r.at(-1)?.token??null,...body});
  };
  add({action:'start',edition:'2.7.0',questions:[q],papers:[],mode:'test',minutes:0});
  add({action:'edit',index:0,answers:{t:'1.5',det:'−5',area:'5'}});
  add({action:'finish',timedOut:false,results:[{status:'uncertain',result:'输入或规则待核对，未判分'}]});
  assert.equal(DTHQuiz.checkMerge([],r),null);
  assert.equal(DTHQuiz.results(C,r)[0].status,'uncertain');
  const onlyCurrent=structuredClone(r);
  onlyCurrent[1].answers.det='-5';
  assert.ok(DTHQuiz.checkMerge([],onlyCurrent));
  onlyCurrent[2].results=[DTHGrading.grade(q,onlyCurrent[1].answers)];
  assert.equal(DTHQuiz.checkMerge([],onlyCurrent),null);
  const merged=await DTHMastery.rows({course:C,D:{db:{list:async k=>k==='attempts'?[good]:k==='events'?onlyCurrent:[]}}});
  const point=merged.find(row=>row.id==='math-area');
  assert.equal(point.dimensions.retained,1);
  assert.equal(point.attempts,1);
  const fabricated=structuredClone(r);
  fabricated[2].results[0].result='incorrect';
  assert.ok(DTHQuiz.checkMerge([],fabricated));
 });
 if(failures.length)process.exitCode=1;
};
run().catch(e=>{console.error(e);process.exitCode=1});
