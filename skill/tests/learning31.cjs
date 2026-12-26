/* Replay two overlapping answers in both orders, with the same reducers as the reader. */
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
Date.now=()=>Date.parse(at(5,12,1));
function original(date,answer=good,extra={}){
 return {id:'a'+date,courseId:C.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,referenceAnswer:q.answer,
  referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,answer),userAnswer:answer,submittedAt:date,
  viewedAnswerBeforeSubmission:false,trainingTracking:1,...extra};
}
function run(inputs,finish=at(3,11),start=at(3,7),minutes=0){
 const run=crypto.randomUUID(),rows=[];
 const add=(at,body)=>{
  const rev=rows.length;
  rows.push({type:'quiz-v1',courseId:C.id,at,attachments:[],rev,run,token:crypto.randomUUID(),id:'quiz1:'+run+'/'+rev,
   previous:rows.at(-1)?.token??null,...body});
 };
 add(start,{action:'start',edition:'3.0.0',questions:[q],papers:[],mode:'test',minutes});
 for(const [at,answers] of inputs)add(at,{action:'edit',index:0,answers});
 if(finish)add(finish,{action:'finish',timedOut:false,results:[DTHGrading.grade(q,inputs.at(-1)[1])]});
 assert.equal(DTHQuiz.checkMerge([],rows),null);
 return rows;
}
const ctx=(attempts,events)=>({course:C,store:{currentKey:k=>k},D:{activeStore:{currentKey:k=>k},db:{
 list:async k=>k==='attempts'?attempts:k==='events'?events:[],notebookData:async()=>({attempts,events})}}});
const point=async (attempts,events)=> (await DTHMastery.rows(ctx(attempts,events))).find(r=>r.id==='math-area').dimensions;
const agenda=async (attempts,events)=>P.agenda(await P.collect(ctx(attempts,events),'2026-05-05'));
const find=tasks=>tasks.find(t=>t.route==='quiz/quick/q-math');
const tags=(attempts,events)=>DTHQuiz.tags(C,attempts,events).get(q.id);
const weak=(attempts,events)=>DTHQuiz.choose(C,{pool:[q],strategy:'weak',facts:DTHQuiz.tags(C,attempts,events),
 size:1,weak:new Set(),recent:new Set()}).questions.length;
const error=original(at(3,9),bad),next=original(at(4)),later=original(at(5)),old=run([[at(3,8),good]]);
const failures=[];
async function check(name,f){try{await f();console.log('pass',name)}catch(e){failures.push(e);console.error('fail',name,e.stack)}}
(async()=>{
 await check('an older answer cannot correct a newer error after delayed hand-in',async()=>{
  const a=[error,next],copy=JSON.stringify([a,old]);
  assert.equal(tags([error],old).independentCorrection,false);
  assert.equal(tags([error],old).recovered,false);
  for(const [arr,events] of [[a,old],JSON.parse(copy).map(rows=>rows.reverse())]){
   assert.equal((await point(arr,events)).retained,0);
   assert.equal(tags(arr,events).unconfirmed,true);
   assert.equal(weak(arr,events),1);
   assert.ok(find((await agenda(arr,events)).eligible));
   assert.equal(weak([...arr,later],events),0);
  }
  assert.equal(JSON.stringify([a,old]),copy);
  assert.equal(DTHQuiz.checkMerge(old,JSON.parse(copy)[1]),null);
  assert.equal(weak(a,run([[at(3,10),good]])),0);
 });
 await check('scope follows first input of each part even after clearing and rewriting',()=>{
  const events=run([[at(3,8),{det:'-5'}],[at(3,9),{}],[at(3,10),good]]);
  const f=tags([error,next],events);
  assert.equal(f.parts.get('b').interval.days,1);
  assert.equal(f.parts.get('a').interval.days,2);
  assert.equal(f.unconfirmed,true);
  assert.equal(weak([error,next],run([[error.submittedAt,good]])),1);
 });
 await check('assistance, including scoped steps, blocks a stale independent quiz',async()=>{
  const assisted=original(at(3,9),good,{viewedAnswerBeforeSubmission:true});
  assert.equal(tags([assisted],old).awaiting,true);
  assert.equal(weak([assisted],old),1);
  const orig=original(at(3,9)),step={id:'step',type:'active-v1',courseId:C.id,at:at(3,8,50),action:'hint',
   key:{kind:'steps',scope:'question',version:'v',target:q.id},data:{attempt:orig.id,itemId:'signed',items:[{id:'signed',pointId:'math-area'}]}};
  const facts=tags([orig],[step,...old]);
  assert.equal(facts.parts.get('b').awaiting,true);
  assert.ok(!facts.parts.get('a').awaiting);
  assert.equal((await point([orig,next],[step,...old])).retained,0);
  assert.equal(weak([orig,next],[step,...old]),0);
 });
 await check('a current hint between editing and submission disqualifies the overlapping answer only',()=>{
  const hint={id:'help',type:'active-v1',courseId:C.id,at:at(3,9),action:'hint',data:{afterSubmission:false},
   key:{kind:'hint',scope:'question',version:'v',target:q.id,attempt:'unfinished'}};
  const first=original(at(2,7),bad),fixed=original(at(2,8));
  assert.equal(weak([first,fixed],[hint,...old]),1);
  assert.equal(weak([first,fixed],[{...hint,key:{...hint.key,version:'prior'}},...old]),0);
  assert.equal(weak([first,fixed],[{...hint,data:{afterSubmission:true}},...old]),0);
  assert.equal(weak([first,fixed],[...old,{...hint,at:at(3,12)}]),0);
 });
 await check('unsent current draft showing a solution during a test counts as assistance',async()=>{
  const d={id:'new',courseId:C.id,questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,viewedAnswer:true,viewedAt:at(3,9)};
  const a=[original(at(2,7),bad),original(at(2,8))];
  const f=DTHQuiz.tags(C,a,old,null,undefined,[d]).get(q.id);
  assert.equal(f.unconfirmed,true);assert.equal(f.parts.get('b').awaiting,true);
  assert.equal(DTHQuiz.tags(C,a,old,null,undefined,[{...d,answerVersion:'old'}]).get(q.id).unconfirmed,false);
  const c=ctx(a,old),read=c.D.db.list;
  c.D.db.list=k=>k==='drafts'?[d]:read(k);
  assert.equal((await DTHMastery.rows(c)).find(v=>v.id==='math-area').dimensions.retained,0);
 });
 await check('stale original drafts with part clocks or old start times keep the first correction pending',async()=>{
  const wrongTest=run([[at(3,8,30),bad]],at(3,9));
  const clocks=DTHQuiz.editTimes(q,[],{},good,at(3,8));
  for(const extra of [{startedAt:at(3,8)},{responseTiming:DTHQuiz.timing(clocks,at(3,11))}]){
   const a=original(at(3,11),good,extra);
   assert.equal(weak([a,next],wrongTest),1);
   assert.equal((await point([a,next],wrongTest)).retained,0);
  }
  assert.equal(weak([original(at(3,11),good,{startedAt:at(3,10)}),next],wrongTest),0);
 });
 await check('a stale submission cannot consume today’s due retest or erase a valid new start',async()=>{
  const stale=run([[at(3,8),good]],at(5,11));
  assert.ok(find((await agenda([error],stale)).eligible));
  assert.equal(tags([error,next],stale).interval.anchor,Date.parse(at(4)));
  assert.equal(weak([error,next,later],stale),0);
 });
 await check('quick, history replay and daily plan select the same valid unfinished test',async()=>{
  const normal=run([[at(5,8),good]],null,at(5,7));
  for(const events of [run([[at(5,13),good]],null,at(5,7)),run([[at(5,10),good]],null,at(5,11)),
                       run([[at(5,9),good]],null,at(5,9),10)]){
   const before=JSON.stringify(events);
   assert.equal(DTHQuiz.continuations(C,events).has(q.id),false);
   assert.ok(!find((await agenda([error,next],events)).eligible)?.resume);
   let route;
   const quick=evs=>DTHQuiz.render({...ctx([error,next],evs),target:q.id,isCurrent:()=>true,
    canWrite:()=>false,go:r=>route=r},'quick');
   await assert.rejects(quick(events),/无法开始新一轮检测/);
   await quick([...events,...normal]);
   assert.equal(route,'quiz/'+normal[0].run);
   assert.equal(JSON.stringify(events),before);
  }
 });
 if(failures.length)process.exitCode=1;
})();
