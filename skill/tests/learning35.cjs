/* Replay only authored snapshots, with explicit negative and positive controls. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
require('../assets/quiz.js');
require('../assets/deep-reading.js');
const C=require('../examples/subjects-course.json'),q=C.questions.find(x=>x.id==='q-math');
DTHDeepReading.setup(C);
const correct={t:'1.5',det:'-5',area:'5'},wrong={...correct,det:'5'},partial={...wrong,area:''};
const when=(d,h,m=0)=>new Date(2026,4,d,h,m).toISOString();
Date.now=()=>Date.parse(when(8,12));
function session(day,a,{minutes=0,edit=2,finish=12,mode='test'}={}){
 const run=crypto.randomUUID(),events=[];
 function add(at,body){
  const rev=events.length;
  events.push({type:'quiz-v1',courseId:C.id,at,attachments:[],rev,run,token:crypto.randomUUID(),
   id:'quiz1:'+run+'/'+rev,previous:events.at(-1)?.token??null,...body});
 }
 add(when(day,8),{action:'start',edition:C.version,questions:[q],papers:[],mode,minutes});
 add(when(day,8,edit),{action:'edit',index:0,answers:a});
 const mark=DTHGrading.grade(q,a);
 const result=mark.status==='invalid-input'?{status:'uncertain',result:'输入或规则待核对，未判分'}:mark;
 add(when(day,finish),{action:'finish',timedOut:minutes>0,results:[result]});
 assert.equal(DTHQuiz.checkMerge([],events),null);
 return events;
}
const prior=[...session(1,wrong),...session(2,correct),...session(3,correct)];
function facts(events,drafts=[]){
 const saved=JSON.stringify([events,drafts]);
 const f=DTHQuiz.tags(C,[],events,null,undefined,drafts).get(q.id);
 assert.equal(JSON.stringify([events,drafts]),saved);return f;
}
const failures=[];
function test(name,fn){try{fn();console.log('pass',name)}catch(err){failures.push(name);console.error('fail',name,err.message)}}
test('partial relapse resets only a verified wrong part and the parent',()=>{
 const old=facts(prior),next=session(4,partial),all=[...prior,...next];
 assert.equal(old.parts.get('b').retained,true);
 assert.equal(DTHQuiz.results(C,next)[0].status,'uncertain');
 assert.deepEqual(DTHQuiz.diagnose(C,q,partial).map(x=>x.status),['correct','incorrect','uncertain']);
 const f=facts(all);
 assert.equal(f.parts.get('b').retained,false);
 assert.equal(f.parts.get('b').unconfirmed,true);
 assert.equal(f.unconfirmed,true);
 assert.equal(f.mistakeCount,2);
 for(const id of ['a','c'])assert.deepEqual(f.parts.get(id),old.parts.get(id));
 assert.deepEqual(facts([...all].reverse()),f);
 assert.deepEqual(facts([...all,...session(5,correct),...session(6,correct)]).retained,true);
});
test('blanks and invalid inputs neither reset nor earn a pass',()=>{
 for(const a of [{...correct,det:''},{...correct,area:'不确定'},{...correct,det:'1米'}]){
  assert.deepEqual(facts([...prior,...session(4,a)]),facts(prior));
  assert.equal(facts(session(4,a))?.retained,undefined);
 }
});
test('practice and incomplete retests never add positive proof',()=>{
 const f=facts([...prior,...session(4,partial,{mode:'practice'}),...session(5,{...correct,area:''})]);
 assert.equal(f.parts.get('b').retained,false);assert.equal(f.unconfirmed,true);
 assert.equal(f.tests.size,3);
});
function timed(views,options={}){
 const events=session(4,correct,{minutes:10,...options});
 const drafts=views.map(([h,m])=>({id:crypto.randomUUID(),questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,
    courseId:C.id,viewedAnswer:true,startedAt:when(4,7),viewedAt:when(4,h,m)}));
 const f=facts(events,drafts);
 assert.equal(events.at(-1).at,when(4,12));
 return f?.tests.get(events[0].run)?.mode;
}
test('timeout ends the answer window before delayed settlement',()=>{
 assert.equal(timed([[9,30]]),'independent');
 assert.equal(timed([[8,5],[9,30],[9,48],[10,0]]),'assisted');
 assert.equal(timed([[8,5]]),'assisted');
 assert.equal(timed([[8,10]]),'assisted'); // tied timestamps stay conservative
 assert.equal(timed([[12,1]]),'independent');
 assert.equal(timed([[9,30]],{minutes:0}),'assisted');
});
test('late edits in a timed snapshot cannot earn independence',()=>{
 assert.notEqual(timed([],{edit:12}),'independent');
});
test('partial answer cannot be interpreted as proof of a wrong blank',()=>{
 const f=facts(session(4,partial));
 assert.equal(f.parts.get('b').unconfirmed,true);
 assert.ok(!f.parts.get('c')&&!f.parts.get('a'));
 assert.equal(f.mistakeCount,1);
});
test('local advice follows the exact version and safely handles other answers',()=>{
 const show=(p,a)=>DTHDeepReading.suggested(p,a,String,String);
 assert.match(show(q,wrong),/data-feedback-part="b"/);
 assert.match(show(q,{...wrong,det:'-4'}),/data-feedback-check/);
 assert.doesNotMatch(show(q,{...wrong,det:'-4'}),/data-feedback-part/);
 assert.equal(show(q,correct),'');
 assert.equal(show({...q,answer:{...q.answer,version:'older'}},wrong),'');
 assert.equal(show({...q,title:'other'},wrong),'');
});
test('an explicit prerequisite stays behind the same cue, unrelated topics stay out',()=>{
 const data=require('../examples/demo-course.json'),mean=data.questions.find(x=>x.id==='q-mean');
 DTHDeepReading.setup(data);
 const hint=DTHDeepReading.suggested(mean,{mean:'750'},String,String);
 assert.match(hint,/先补基础/);assert.match(hint,/href="#focus\/[^"]+\/k1"/);
 assert.doesNotMatch(hint,/q-math/);
});
if(failures.length)process.exitCode=1;
