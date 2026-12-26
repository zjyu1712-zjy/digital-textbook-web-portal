/* Reproduce a delayed submit and a future-dated backup against the real reader modules. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
const P=global.DTHPlan=require('../assets/plan.js');
require('../assets/practice.js');require('../assets/quiz.js');require('../assets/mastery.js');
global.DTHRecall={catalog:()=>[]};global.DTHLibrary={recallSources:()=>[]};
const C=require('../examples/subjects-course.json'),q=C.questions[0],good={t:'1.5',det:'-5',area:'5'};
const at=(day,h=12,m=0)=>new Date(2026,4,day,h,m).toISOString();
const now=at(3,12,1);Date.now=()=>Date.parse(now);
function attempt(date,userAnswer,more={}){
 return {id:'a'+date,courseId:C.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,referenceAnswer:q.answer,
  referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,userAnswer),userAnswer,submittedAt:date,
  viewedAnswerBeforeSubmission:false,trainingTracking:1,...more};
}
function quiz(inputs,finish=at(3)){
 const run=crypto.randomUUID(),rows=[];
 const add=(at,body)=>{
  const rev=rows.length;
  rows.push({type:'quiz-v1',courseId:C.id,at,attachments:[],rev,run,token:crypto.randomUUID(),id:'quiz1:'+run+'/'+rev,
   previous:rows.at(-1)?.token??null,...body});
 };
 add(at(3,7),{action:'start',edition:'2.9.0',questions:[q],papers:[],mode:'test',minutes:0});
 for(const [at,answers] of inputs)add(at,{action:'edit',index:0,answers});
 add(finish,{action:'finish',timedOut:false,results:[DTHGrading.grade(q,inputs.at(-1)[1])]});
 assert.equal(DTHQuiz.checkMerge([],rows),null);
 return rows;
}
const wrong=attempt(at(1),{...good,det:'0'}),fix=attempt(at(2,23,59),good);
const ctx=(attempts,events=[])=>({course:C,D:{activeStore:{currentKey:k=>k},db:{list:async k=>k==='attempts'?attempts:k==='events'?events:[],
 notebookData:async()=>({attempts,events})}}});
const target=tasks=>tasks.find(t=>t.route==='quiz/quick/q-math');
const dimensions=async c=>Object.fromEntries((await DTHMastery.rows(c)).map(r=>[r.id,r.dimensions]));
async function pending(extra=[],events=[]){
 const records=[wrong,fix,...extra],c=ctx(records,events),copy=JSON.stringify([records,events]);
 const facts=DTHQuiz.tags(C,records,events);
 assert.equal((await dimensions(c))['math-area'].retained,0,'incorrectly certified the area point');
 assert.equal(facts.get(q.id).unconfirmed,true);
 assert.equal(DTHQuiz.choose(C,{pool:[q],strategy:'weak',facts,size:1,weak:new Set(),recent:new Set()}).questions.length,1);
 const data=await P.collect(c,'2026-05-03'),agenda=P.agenda(data);
 assert.equal(target(agenda.done),undefined);
 assert.equal(target(agenda.eligible)?.readyAt,Date.parse(at(3,11,59)));
 assert.equal(JSON.stringify([records,events]),copy);
 return data;
}
const errors=[];
async function check(name,fn){try{await fn();console.log('pass',name)}catch(error){errors.push(error);console.error('fail',name,error.message)}}
(async()=>{
 await check('submitting a completed early quiz later cannot certify a delayed test',async()=>{
  await pending([],quiz([[at(3,8),good]]));
  await pending([],quiz([[at(3,8),good],[at(3),{...good,t:'1.50'}]]).reverse());
 });
 await check('first nonblank input is scoped to a part, even after retyping',async()=>{
  const rows=quiz([[at(3,8),{...good,t:''}],[at(3,10),{}],[at(3,11,59),good]]);
  const f=DTHQuiz.tags(C,[wrong,fix],rows).get(q.id);
  assert.equal(f.parts.get('b').interval.days,1);
  assert.equal(f.parts.get('a').interval.days,3);
  await pending([],rows);
  const ok=quiz([[at(3,8),{t:' '}],[at(3,11,59),good]]);
  assert.equal((await dimensions(ctx([wrong,fix],ok)))['math-area'].retained,1);
 });
 await check('future attempts, quiz finishes and same-day clock drift excluded everywhere',async()=>{
  for(const date of [at(8),at(3,13)]){
   assert.ok((await pending([attempt(date,good)])).prefs.future);
   assert.ok((await pending([],quiz([[at(3,12),good]],date))).prefs.future);
  }
 });
 await check('ordinary draft and legacy start spanning the threshold remain pending',async()=>{
  const a=attempt(at(3),good,{startedAt:at(3,7)});
  await pending([a]);
  const clocks=DTHQuiz.editTimes(q,[],{},good,at(3,8));
  const later=DTHQuiz.editTimes(q,clocks,good,{...good,det:'-5.0'},at(3));
  const timing=DTHQuiz.timing(later,at(3));
  assert.equal(timing.parts[1].firstBeforeMs,14400000);
  assert.equal(timing.parts[1].lastBeforeMs,0);
  await pending([{...a,responseTiming:timing}]);
  assert.equal((await dimensions(ctx([wrong,fix,{...a,responseTiming:DTHQuiz.timing(DTHQuiz.editTimes(q,[],{},good,at(3)),at(3))}])))['math-area'].retained,1);
 });
 await check('transfer separates first blind success from hints and later correction',async()=>{
  const v=q.id,variant=C.active.questions[v].variants[0],id=variant.id;
  const course={...C,activeVersions:{[v]:'v'},transferKinds:{[v]:{[id]:'numbers'}}};
  const ev=(i,action,value)=>({id:'r'+i,type:'active-v1',courseId:C.id,at:at(3,8,i),action,
   key:{kind:'variant',scope:'question',version:'v',target:v,id},data:{id,input:String(value),status:value===-7?'correct':'incorrect',hints:0}});
  const score=async evs=>(await dimensions({...ctx([],evs),course}))['math-area'];
  assert.equal((await score([ev(1,'submit',-7)])).transferKinds.numbers,1);
  for(const action of ['hint','reveal','submit']){
   const s=await score([ev(1,action,0),ev(2,'submit',-7)]);
   assert.equal(s.blindTransfer,0);assert.equal(s.transferKinds.numbers,0);
  }
  const repeat=await score([ev(1,'submit',-7),ev(2,'submit',-7)]);
  assert.equal(repeat.transferKinds.numbers,1);
 });
 if(errors.length)process.exitCode=1;
})();
