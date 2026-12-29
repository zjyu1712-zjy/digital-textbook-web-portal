/* Authored examples and synthetic event histories. No browser database required. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
global.DTHPlan=require('../assets/plan.js');
require('../assets/quiz.js');require('../assets/deep-reading.js');require('../assets/mastery.js');require('../assets/practice.js');
global.DTHRecall={catalog:()=>[]};global.DTHLibrary={recallSources:()=>[]};
const C=require('../examples/subjects-course.json');
const q=C.questions.find(x=>x.id==='q-statistics'),math=C.questions.find(x=>x.id==='q-math');
DTHDeepReading.setup(C);
const correct={before_mean:'10',before_median:'9',after_mean:'7.5',after_median:'7'};
const wrong={...correct,after_mean:'10'},partial={...wrong,after_median:''};
const at=(d,h=8,m=0)=>new Date(2026,4,d,h,m).toISOString();
Date.now=()=>Date.parse(at(8,12));
function session(day,answers,{test=q,mode='test',timed=false,edit=2}={}){
 const run=crypto.randomUUID(),events=[];
 function add(at,body){
  const rev=events.length;
  events.push({type:'quiz-v1',courseId:C.id,at,attachments:[],rev,run,token:crypto.randomUUID(),
   id:'quiz1:'+run+'/'+rev,previous:events.at(-1)?.token??null,...body});
 }
 add(at(day),{action:'start',edition:'3.5.0',questions:[test],papers:[],mode,minutes:timed?10:0});
 add(at(day,8,edit),{action:'edit',index:0,answers});
 const mark=DTHGrading.grade(test,answers);
 const result=mark.status==='invalid-input'?{status:'uncertain',result:'输入或规则待核对，未判分'}:mark;
 add(at(day,8,10),{action:'finish',timedOut:timed,results:[result]});
 assert.equal(DTHQuiz.checkMerge([],events),null);
 return events;
}
const prior=[...session(1,wrong),...session(2,correct),...session(3,correct)];
function facts(events,test=q,drafts=[]){
 const saved=JSON.stringify(events);
 const f=DTHQuiz.tags(C,[],events,null,undefined,drafts).get(test.id);
 assert.equal(JSON.stringify(events),saved);
 return f;
}
const feedback=(a,p=q)=>DTHDeepReading.suggested(p,a,String,String);
const failures=[];
async function test(name,fn){try{await fn();console.log('pass',name)}catch(err){failures.push(name);console.error('fail',name,err.stack)}}
(async()=>{
 await test('one wrong field resets its own part despite a blank or invalid sibling',()=>{
  const prev=facts(prior);
  assert.equal(prev.retained,true);
  for(const median of ['', 'bad','8分']){
   const events=session(4,{...partial,after_median:median});
   const f=facts([...prior,...events]);
   assert.equal(f.retained,false);assert.equal(f.parts.get('b').unconfirmed,true);
   assert.equal(f.mistakeCount,2);assert.equal(f.tests.size,3);
   assert.equal(DTHQuiz.results(C,events)[0].status,'uncertain');
   assert.deepEqual(f.parts.get('a'),prev.parts.get('a'));
   assert.deepEqual(facts([...events,...prior].reverse()),f);
  }
 });
 await test('partial practice never adds positive evidence and purely blank siblings do not reset',()=>{
  const f=facts([...prior,...session(4,partial,{mode:'practice'}),...session(5,{...correct,after_mean:''})]);
  assert.equal(f.unconfirmed,true);assert.equal(f.tests.size,3);
  assert.deepEqual(facts([...prior,...session(4,{...correct,after_median:''})]),facts(prior));
  assert.equal(facts([...prior,...session(4,partial),...session(5,correct),...session(6,correct)]).retained,true);
 });
 await test('complete scalar rules are required even if there is just one part',()=>{
  const one={...q,parts:q.parts.slice(1),grading:{...q.grading,rules:q.grading.rules.slice(2)}};
  const input={after_mean:'10',after_median:''};
  const events=session(1,input,{test:one});
  const f=DTHQuiz.tags({...C,questions:[one]},[],events).get(q.id);
  assert.equal(f.unconfirmed,true);
  assert.equal(facts(events),undefined);
  const malformed={...one,grading:{...one.grading,rules:one.grading.rules.slice(0,1)}};
  assert.equal(DTHQuiz.diagnose(C,malformed,input)[0].status,'uncertain');
  assert.equal(DTHQuiz.diagnose(C,{...one,grading:{kind:'self'}},input)[0].status,'self');
 });
 await test('a multi-select stays intact, self assessment and ambiguous input stay ungraded',()=>{
  const opt=[{value:'a'},{value:'b'}],part={id:'p',fields:[{id:'x',kind:'multiple',options:opt},{id:'y',kind:'choice',options:opt}]};
  const test={...q,parts:[part,{id:'essay',fields:[{id:'why',kind:'text'}]}],
   grading:{kind:'mixed',rationale:'test',parts:[{partId:'p',kind:'choice',provenance:'teacher',
   rules:[{fieldId:'x',expected:['a','b']},{fieldId:'y',expected:'b'}]},{partId:'essay',kind:'self',provenance:'ai'}]}};
  for(const [x,status] of [[['b','a'],'uncertain'],[['b'],'incorrect'],[['b','b'],'uncertain'],[[],'uncertain']]){
   assert.deepEqual(DTHQuiz.diagnose(C,test,{x,y:'',why:'自由陈述'}).map(p=>p.status),[status,'self']);
  }
 });
 await test('mixed incomplete error clears only after independent retests of the objective part',()=>{
  const mixed={...q,parts:[q.parts[1],{id:'c',label:'说明',fields:[{id:'reason',kind:'text'}]}],
   grading:{kind:'mixed',rationale:'test',parts:[
    {partId:'b',kind:'numeric',provenance:'ai',rules:q.grading.rules.slice(2)},
    {partId:'c',kind:'self',provenance:'ai'}]}};
  const c={...C,questions:[mixed]},one=day=>session(day,{reason:'简述',after_mean:day===1?'10':'7.5',after_median:day===1?'':'7'},{test:mixed});
  const all=[...one(1),...one(2)],state=rows=>DTHQuiz.tags(c,[],rows).get(q.id);
  assert.equal(state(all).partialPending,true);
  const recovered=state([...all,...one(3)]);
  assert.equal(recovered.partialPending,false);assert.ok(!recovered.unconfirmed);
  assert.equal(recovered.parts.get('b').retained,true);assert.ok(!recovered.retained);
  assert.equal(recovered.parts.has('c'),false);
 });
 await test('specific cues and unrecognized wrong values have independent destinations',()=>{
  assert.match(feedback(partial),/data-feedback-part="b"/);
  assert.match(feedback(partial),/未填/);
  assert.doesNotMatch(feedback(partial),/data-feedback-check/);
  const both=feedback({...wrong,after_median:'6'});
  assert.equal((both.match(/data-feedback-part=/g)||[]).length,1);
  assert.match(both,/data-feedback-check/);assert.match(both,/中位数/);
  assert.doesNotMatch(both,/9 分钟使用了/);
  assert.equal((feedback({...wrong,after_median:'9'}).match(/data-feedback-part=/g)||[]).length,2);
  assert.equal(feedback(correct),'');assert.equal(feedback(partial,{...q,version:'old'}),'');
 });
 const good={t:'1.5',det:'-5',area:'5'},bad={...good,det:'5'};
 const source=[...session(1,bad,{test:math,timed:true}),...session(2,good,{test:math}),...session(3,good,{test:math})];
 const late=structuredClone(source);late[2].at=at(4,12);
 await test('delayed storage of a locked paper cannot erase newer corrections or rewrite history',()=>{
  assert.equal(DTHQuiz.checkMerge([],late),null);
  assert.deepEqual(facts(late,math),facts(source,math));
  const r=DTHQuiz.results(C,late).find(r=>r.run===late[0].run);
  assert.equal(r.at,at(4,12));assert.equal(r.evidenceAt,at(1,8,10));
  assert.equal(facts(late,math).retained,true);
  assert.equal(DTHQuiz.tags(C,[],late,at(3,12)).get(math.id).mistakeCount,undefined);
 });
 await test('daily plan and knowledge evidence follow the deadline rather than storage order',async()=>{
  async function collect(events){
   const ctx={course:C,store:{currentKey:k=>k},D:{db:{list:async k=>k==='events'?events:[],notebookData:async()=>({events,attempts:[]})}}};
   const task=(await DTHPlan.collect(ctx,'2026-05-05')).all.find(t=>t.route==='quiz/quick/q-math');
   const point=(await DTHMastery.rows(ctx)).find(r=>r.id==='math-area').dimensions;
   return {due:task.due,why:task.why,retained:point.retained};
  }
  const normal=await collect(source);
  assert.equal(normal.retained,1);
  assert.deepEqual(await collect(late),normal);
 });
 await test('a delayed correct result does not fix a later error and post-lock edits remain excluded',()=>{
  const first=session(1,good,{test:math,timed:true});first[2].at=at(5);
  const f=facts([...first,...session(2,bad,{test:math})],math);
  assert.equal(f.unconfirmed,true);assert.equal(f.interval.days,0);
  assert.equal(facts(session(1,good,{test:math,timed:true,edit:10}),math),undefined);
  const updated=structuredClone(first);updated[2].timedOut=false;
  assert.equal(facts(updated,math),undefined);
 });
 if(failures.length)process.exitCode=1;
})();
