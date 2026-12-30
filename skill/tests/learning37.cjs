/* Reconstruct a short-interval replay from public examples only. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
const plan=global.DTHPlan=require('../assets/plan.js');
require('../assets/quiz.js');require('../assets/deep-reading.js');require('../assets/mastery.js');require('../assets/practice.js');
global.DTHRecall={catalog:()=>[]};global.DTHLibrary={recallSources:()=>[]};
const C=require('../examples/subjects-course.json'),q=C.questions.find(x=>x.id==='q-statistics');
const good={before_mean:'10',before_median:'9',after_mean:'7.5',after_median:'7'},bad={...good,after_mean:'10'};
const day=d=>new Date(2026,4,d,8).getTime(),iso=t=>new Date(t).toISOString(),minute=60000;
Date.now=()=>day(10);
function run(t,answers=good,practice=false,test=q){
 const id=crypto.randomUUID(),events=[];
 function add(dt,body){
  const rev=events.length;
  events.push({type:'quiz-v1',courseId:C.id,at:iso(t+dt),attachments:[],rev,run:id,token:crypto.randomUUID(),
   id:'quiz1:'+id+'/'+rev,previous:events.at(-1)?.token??null,...body});
 }
 add(0,{action:'start',edition:'3.6.0',questions:[test],papers:[],mode:practice?'practice':'test',minutes:0});
 add(minute,{action:'edit',index:0,answers});
 add(10*minute,practice?{action:'check',index:0}:{action:'finish',timedOut:false,results:[DTHGrading.grade(test,answers)]});
 assert.equal(DTHQuiz.checkMerge([],events),null);
 return events;
}
function facts(events,attempts=[],drafts=[]){
 const saved=JSON.stringify([events,attempts,drafts]);
 const f=DTHQuiz.tags(C,attempts,events,null,undefined,drafts).get(q.id);
 assert.equal(JSON.stringify([events,attempts,drafts]),saved);
 return f;
}
const first=run(day(1),bad);
const repeat=d=>[...run(day(d),good,true),...run(day(d)+11*minute)];
const history=[...first,...repeat(2),...repeat(3)];
const checkMode=f=>[...f.tests.values()].at(-1).mode;
const failures=[];
async function test(name,fn){try{await fn();console.log('pass',name)}catch(e){failures.push(e);console.error('fail',name,e.stack)}}
(async()=>{
 await test('recent replay is a grade but does not establish retention or clear a mistake',()=>{
  assert.equal(DTHQuiz.checkMerge([],history),null);
  const f=facts(history);
  assert.equal(checkMode(f),'recent');assert.equal(f.retained,false);assert.equal(f.interval.days,0);
  assert.equal(f.parts.get('b').unconfirmed,true);assert.equal(f.awaiting,true);
  assert.equal(DTHQuiz.results(C,history).filter(r=>r.mode==='test'&&r.status==='correct').length,2);
  assert.deepEqual(f,facts(structuredClone(history).reverse()));
  const next=[...history,...run(day(4))];
  assert.equal(facts(next).interval.days,1);
  assert.equal(facts([...next,...run(day(5))]).retained,true);
 });
 await test('recent correction remains searchable while an independent retest stays due',()=>{
  const immediate=[...run(day(1)+11*minute,bad,true),...run(day(1)+22*minute)], f=facts([...first,...immediate]);
  assert.equal(checkMode(f),'recent');
  for(const row of [f,f.parts.get('b')]){
   assert.equal(row.recovered,true);
   assert.equal(row.unconfirmed,true);
   assert.equal(row.retained,false);
   assert.equal(row.independentCorrection,false);
   assert.equal(row.interval.days,0);
  }
  assert.equal(facts([...first,...immediate,...run(day(1)+35*minute,bad)]).recovered,false);
 });
 await test('exact cutoff, across midnight, during review and after lock',()=>{
  const t=new Date(2026,4,2,23,50).getTime();
  for(const [offset,mode] of [[-minute,'assisted'],[0,'assisted'],[minute,'recent'],[30*minute-1,'recent'],[30*minute,'independent'],[31*minute,'independent']]){
   const f=facts([...run(t-10*minute,good,true),...run(t+offset)]);
   assert.equal(checkMode(f),mode,String(offset));
  }
 });
 await test('scoped by question snapshot and version, late and unrelated views do not contaminate',()=>{
  const t=day(2),current=run(t+11*minute),old=structuredClone(q);old.answer.version='old';
  const changed=structuredClone(q);changed.title+='新题';
  for(const test of [old,changed,{...q,id:'another'}]){
   assert.equal(checkMode(facts([...run(t,good,true,test),...current])),'independent');
  }
  const view={id:'D',courseId:C.id,questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,
    viewedAnswer:true,startedAt:iso(t),viewedAt:iso(t+10*minute)};
  assert.equal(checkMode(facts(current,[],[view])),'recent');
  for(const change of [{courseId:'different'},{questionId:'other'},{answerVersion:'other'},{viewedAt:iso(t+22*minute)}])
   assert.equal(checkMode(facts(current,[],[{...view,...change}])),'independent');
 });
 await test('early practice cannot discard a valid anchor, an error can',()=>{
  const rows=[...first,...run(day(2))];
  const baseline=facts(rows),early=facts([...rows,...repeat(2).map(e=>({...e,at:iso(Date.parse(e.at)+3600000)}))]);
  assert.equal(early.interval.days,1);assert.equal(early.readyAt,baseline.readyAt);
  assert.equal(facts([...rows,...run(day(3),good,true),...run(day(3)+11*minute,bad)]).interval.days,0);
 });
 await test('original submission, daily plan and knowledge evidence agree after restoring',async()=>{
  const t=day(3),events=run(t,good,true);
  const a={id:'A',courseId:C.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,referenceAnswer:q.answer,
   referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,good),userAnswer:good,submittedAt:iso(t+12*minute),
   startedAt:iso(t+11*minute),viewedAnswerBeforeSubmission:false,trainingTracking:1};
  const attempts=[a],ctx={course:C,store:{currentKey:k=>k},D:{activeStore:{currentKey:k=>k},db:{
   list:async k=>k==='attempts'?attempts:k==='events'?events:[],notebookData:async()=>({attempts,events})}}};
  const state=await plan.collect(ctx,'2026-05-03');
  assert.equal(state.stats.independent,0);assert.equal(state.stats.recent,1);
  const row=(await DTHMastery.rows(ctx)).find(r=>r.id==='s-statistics');
  assert.equal(row.dimensions.independent,0);assert.equal(row.dimensions.recent,1);
  assert.equal(facts(events,[{...a,trainingTracking:undefined}]).submissions.get('A').mode,'unknown');
  assert.match(state.all.find(r=>r.route==='quiz/quick/q-statistics').why,/刚看/);
 });
 DTHDeepReading.setup(C);
 const reply=id=>C.deepReading['s-statistics'].whySteps.find(s=>s.match?.fieldId===id).feedback;
 const advice=a=>DTHDeepReading.suggested(q,a,String,String);
 await test('the blank sibling is not solved by a matched cue',()=>{
  const hint=advice({...bad,after_median:''});
  assert.match(hint,/更正后.*中位数.*未填/);assert.ok(hint.includes(reply('after_mean').selfCheck));
  assert.ok(hint.includes(reply('after_mean').reason));assert.doesNotMatch(hint,/中位数为|中间两项变成|7\.5/);
  const reverse=advice({...good,after_mean:'',after_median:'9'});
  assert.doesNotMatch(reverse,/均值为|7\.5/);assert.ok(reverse.includes(reply('after_median').reason));
 });
 await test('unknown values only get self-checks and separately matched fields stay distinct',()=>{
  const unknown=advice({...good,after_mean:'12',after_median:''});
  assert.match(unknown,/data-check-field="after_mean"/);
  assert.ok(!unknown.includes(reply('after_mean').reason));assert.doesNotMatch(unknown,/中位数为/);
  const both=advice({...bad,after_median:'9'});
  assert.equal((both.match(/data-feedback-field=/g)||[]).length,2);
  assert.doesNotMatch(both,/中位数为 7|均值为 30/);
  assert.equal(advice(good),'');
 });
 if(failures.length)process.exitCode=1;
})();
