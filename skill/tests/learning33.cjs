/* Synthetic snapshot replay only. No user data or persistent browser. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
require('../assets/quiz.js');
const C=require('../examples/subjects-course.json'),q=C.questions[0],answers={t:'1.5',det:'-5',area:'5'};
const at=(day,hour)=>new Date(2026,4,day,hour).toISOString();
Date.now=()=>Date.parse(at(6,12));
const viewed=(source,time,details)=>({type:'answer-view-v1',id:crypto.randomUUID(),source,at:time,courseId:C.id,
 questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,...details});
function session(day=1,practice=false){
 const run=crypto.randomUUID(),events=[];
 function add(hour,body){
  const rev=events.length;
  events.push({type:'quiz-v1',courseId:C.id,at:at(day,hour),attachments:[],rev,run,
   token:crypto.randomUUID(),id:'quiz1:'+run+'/'+rev,previous:events.at(-1)?.token??null,...body});
 }
 add(7,{action:'start',edition:'3.2.0',questions:[q],papers:[],mode:practice?'practice':'test',minutes:0});
 add(8,{action:'edit',index:0,answers});
 if(practice)add(11,{action:'check',index:0});
 else add(11,{action:'finish',timedOut:false,results:[DTHGrading.grade(q,answers)]});
 assert.equal(DTHQuiz.checkMerge([],events),null);
 return {events,run,view:time=>viewed('quiz',time,{run,index:0,reveal:events.at(-1).token})};
}
const attempt={id:crypto.randomUUID(),courseId:C.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,
 referenceAnswer:q.answer,referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,answers),userAnswer:answers,
 startedAt:at(2,8),submittedAt:at(2,11),viewedAnswerBeforeSubmission:false,trainingTracking:1};
const draft={id:crypto.randomUUID(),questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,
 courseId:C.id,viewedAnswer:true,startedAt:at(1,7),viewedAt:at(1,8)};
const old=session(),current=session(2),practice=session(1,true);
const check=(events,attempts=[],drafts=[])=>DTHQuiz.tags(C,attempts,events,null,undefined,drafts).get(q.id);
const failures=[];
function test(name,fn){try{fn();console.log('pass',name)}catch(err){failures.push(name);console.error('fail',name,err.message)}}
test('reopening a finished result cannot certify an overlapping original',()=>{
 const events=[...old.events,old.view(at(2,9))],snap=JSON.stringify(events);
 const f=check(events,[attempt]);
 assert.equal(f.submissions.get(attempt.id).mode,'assisted');
 assert.equal(f.tests.get(old.run).mode,'independent');
 assert.equal(f.parts.size,q.parts.length);
 for(const part of f.parts.values())assert.equal(part.lastMode,'assisted');
 assert.equal(JSON.stringify(events),snap);
});
test('draft views survive submission, reverse event order and keep the first timestamp',()=>{
 const views=[at(1,8),at(2,9)].map(time=>viewed('draft',time,{draftId:draft.id}));
 const f=check([...current.events,...views].reverse(),[],[draft]);
 assert.equal(f.tests.get(current.run).mode,'assisted');
 const later={...attempt,id:draft.id,startedAt:draft.startedAt,submittedAt:at(2,12),viewedAt:draft.viewedAt,viewedAnswerBeforeSubmission:true};
 assert.equal(check([...current.events,...views],[later]).tests.get(current.run).mode,'assisted');
 assert.equal(draft.viewedAt,at(1,8));
});
test('a practice check can be revisited during a later test',()=>{
 const f=check([...practice.events,...current.events,practice.view(at(2,9))]);
 assert.equal(f.tests.get(current.run).mode,'assisted');
});
test('first display on finish preserves the source grade but affects another open answer',()=>{
 const view=current.view(at(2,11));
 const f=check([...current.events,view],[attempt]);
 assert.equal(f.tests.get(current.run).mode,'independent');
 assert.equal(f.submissions.get(attempt.id).mode,'assisted');
});
test('unrelated, stale and unbound events cannot remove credit',()=>{
 const original=old.view(at(2,9));
 for(const change of [{courseId:'elsewhere'},{questionId:'elsewhere'},{questionVersion:'old'},{answerVersion:'old'},
  {index:1},{run:crypto.randomUUID()},{reveal:crypto.randomUUID()},{at:at(1,9)},{at:at(2,7)},{at:at(2,12)},{at:at(9,7)}]){
  assert.equal(check([...old.events,{...original,...change}],[attempt]).submissions.get(attempt.id).mode,'independent');
 }
 for(const change of [{draftId:crypto.randomUUID()},{answerVersion:'old'},{at:'invalid'},{at:at(2,12)}]){
  const view=viewed('draft',at(2,9),{draftId:draft.id,...change});
  assert.equal(check([...current.events,view],[],[draft]).tests.get(current.run).mode,'independent');
 }
});
test('malformed time and ambiguous source fields rejected before import',()=>{
 const e=old.view(at(2,9));
 assert.ok(DTHQuiz.validView(e,C.id));
 for(const change of [{at:1},{at:'invalid'},{index:-1},{draftId:draft.id},{source:'x'},{questionId:''},{answerVersion:null},{reveal:1},{at:'2026-02-30T09:00:00.000Z'}])
  assert.equal(DTHQuiz.validView({...e,...change},C.id),false);
});
test('legacy draft records remain readable without synthetic reopen events',()=>{
 assert.equal(check(current.events,[],[draft]).tests.get(current.run).mode,'independent');
 assert.equal(check(current.events,[],[{...draft,viewedAt:at(2,9)}]).tests.get(current.run).mode,'assisted');
});
if(failures.length)process.exitCode=1;
