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
const current=session(2);
const previous={...draft,answerVersion:'old',viewedAt:at(2,9)};
const unsubmitted=()=>viewed('draft',at(2,9),{draftId:previous.id});
const event=unsubmitted(),oldEvent={...event,answerVersion:'old'};
const submitted={...attempt,id:previous.id,startedAt:previous.startedAt,submittedAt:at(2,12),
 viewedAnswerBeforeSubmission:true,viewedAt:previous.viewedAt};
const saved={...previous,submittedAt:submitted.submittedAt};
function state(rows,more,submissions=[]){
 const all=[...more,...current.events].reverse();
 const before=JSON.stringify([rows,all,submissions]);
 const f=DTHQuiz.tags(C,submissions,all,null,undefined,rows).get(q.id);
 assert.equal(JSON.stringify([rows,all,submissions]),before);
 return f.tests.get(current.run).mode;
}
const failures=[];
function test(name,fn){try{fn();console.log('pass',name)}catch(err){failures.push(name);console.error('fail',name,err.message)}}
test('current view in resumed old draft counts before and after later submission',()=>{
 for(const [d,a] of [[previous,[]],[saved,[submitted]]])assert.equal(state([d],[event],a),'assisted');
});
test('historical view alone cannot contaminate current independent test',()=>{
 for(const [d,a] of [[previous,[]],[saved,[submitted]]])assert.equal(state([d],[oldEvent],a),'independent');
 assert.equal(state([],[oldEvent],[{...submitted,viewedAnswerVersion:'old'}]),'independent');
});
test('first-view version tracks the displayed answer even without an event',()=>{
 assert.equal(state([{...previous,viewedAnswerVersion:q.answer.version}],[]),'assisted');
 assert.equal(state([{...draft,viewedAt:at(2,9),viewedAnswerVersion:'old'}],[]),'independent');
});
test('later view binding requires correct book, question, window and draft',()=>{
 const earlier={...previous,viewedAt:at(1,8)};
 for(const change of [{questionVersion:'old'},{courseId:'another'},{questionId:'another'},{viewedAnswer:false},
  {startedAt:at(2,10)},{id:crypto.randomUUID()},{viewedAt:at(2,10)}]){
  assert.equal(state([{...earlier,...change}],[event]),'independent',JSON.stringify(change));
 }
 for(const change of [{at:at(2,6)},{at:at(2,12)},{answerVersion:'old'},{questionVersion:'old'}]){
  assert.equal(state([earlier],[{...event,...change}]),'independent');
 }
 assert.equal(state([earlier],[oldEvent,event]),'assisted');
});
test('multi-part advice uses original values before showing an explicitly different example',()=>{
 require('../assets/deep-reading.js');
 DTHDeepReading.setup(C);
 const hint=(values)=>DTHDeepReading.suggested(q,values,x=>String(x),x=>x);
 const wrong=hint({...answers,det:'5',t:'-1.5'});
 assert.equal((wrong.match(/class="why-step"/g)||[]).length,2);
 assert.ok(wrong.indexOf('data-feedback-part="a"')<wrong.indexOf('data-feedback-part="b"'));
 assert.match(wrong,/2 × \(−1\) − 3 = −5/);
 assert.doesNotMatch(wrong,/3t|从 2 拖到/);
 assert.match(wrong,/换个矩阵/);
 assert.equal(hint(answers),'');
 assert.equal(hint({...answers,det:'1米'}),'');
});
if(failures.length)process.exitCode=1;
