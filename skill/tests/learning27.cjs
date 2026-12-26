/* No imported HTML or browser data. Exercise the same calculations used by the offline UI. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.DTHGrading=require('../assets/grading.js');
global.DTHMistakes=require('../assets/mistakes.js');
const P=global.DTHPlan=require('../assets/plan.js');
require('../assets/practice.js');
require('../assets/quiz.js');
const C=require('../examples/subjects-course.json'),q=C.questions[0];
const attempt=(day,det='-5',overrides={})=>{
 const ua={t:'1.5',det,area:'5'};
 return {id:'a'+day,courseId:C.id,questionId:q.id,questionVersion:q.version,questionSnapshot:q,referenceAnswer:q.answer,
   referenceAnswerVersion:q.answer.version,judgment:DTHGrading.grade(q,ua),userAnswer:ua,submittedAt:'2026-04-0'+day+'T12:00:00.000Z',
   viewedAnswerBeforeSubmission:false,trainingTracking:1,...overrides};
};
const wrong=attempt(1,'5'),help=attempt(2,'-5',{viewedAnswerBeforeSubmission:true});
const needs=(attempts,events=[])=>DTHQuiz.choose(C,{pool:[q],size:1,strategy:'weak',weak:new Set(),recent:new Set(),
 facts:DTHQuiz.tags(C,attempts,events)}).questions.length;
const cfg={minutes:10,exam:'2026-04-05',weekendMinutes:20,dateMinutes:{'2026-04-05':40},chapters:[],focus:'all'};
const day='2026-04-03';
const task={key:'practice-q',title:'综合题',kind:'practice',minutes:14,score:100,route:'quiz/quick/q1',due:day};
const plan={all:[task],prefs:{config:cfg,controls:new Map(),pinned:new Map(),done:new Map()},today:day,complete:new Map()};
const errors=[];
function check(name,f){try{f();console.log('pass '+name)}catch(e){errors.push(name+' '+e.stack);console.error('fail '+name,e.message)}}
check('partial practice without false completion',()=>{
 const v=P.agenda(plan);
 assert.equal(v.tasks.length,1);
 assert.equal(v.tasks[0].partial,true);assert.equal(v.tasks[0].minutes,10);
 assert.equal(v.tasks[0].route,task.route);assert.equal(v.done.length,0);
 assert.equal(v.forecast[0].minutes,14);assert.equal(v.forecast[0].planned,10);
 assert.equal(v.forecast[0].finished,0);assert.equal(v.forecast[1].planned,4);
 assert.equal(v.forecast[1].finished,1);assert.equal(task.minutes,14);
});
check('assisted success stays in weak strategy',()=>{
 assert.equal(needs([wrong,help]),1);
 assert.equal(needs([wrong,attempt(2,'-5',{trainingTracking:undefined})]),1);
 assert.equal(needs([wrong,attempt(2)],[{type:'active-v1',courseId:C.id,key:{target:q.id,kind:'hint',attempt:'a2'},action:'hint',data:{}}]),1);
 const f=DTHQuiz.tags(C,[wrong,help],[]).get(q.id);assert.equal(f.recovered,true);
 assert.equal(f.independentCorrection,false);
});
check('distinct local days and same version required for retention',()=>{
 const ok=attempt(3),same=attempt(3,'-5',{submittedAt:ok.submittedAt.replace('00:00.000','01:00.000')});
 assert.equal(needs([wrong,ok,same]),1);
 assert.equal(needs([wrong,ok,attempt(4)]),0);
 assert.equal(needs([wrong,ok,attempt(4,'-5',{questionVersion:'outdated'})]),1);
 assert.equal(needs([wrong,ok,attempt(4),attempt(5,'5')]),1);
 assert.equal(needs([wrong,ok,attempt(4),attempt(5,'-5',{viewedAnswerBeforeSubmission:true})]),1);
});
check('weekends, day overrides and invalid backups',()=>{
 const evt={type:'plan-v1',id:'plan1:x',day,action:'config',at:day+'T12:00:00.000Z',courseId:C.id,config:cfg};
 P.validate(evt,C.id);
 assert.equal(P.capacity(cfg,day,cfg.exam),70);
 assert.equal(P.capacity(cfg,day,'2026-04-12'),160);
 assert.equal(P.capacity({minutes:5},day,cfg.exam),15);
 for(const k of [{weekendMinutes:0},{dateMinutes:{'2026-02-29':10}},{dateMinutes:{'2026-01-01':'12'}},{dateMinutes:[]}]){
  assert.throws(()=>P.validate({...evt,config:{...cfg,...k}},C.id));
 }
});
check('same-scope prerequisites and preserved complete material',()=>{
 const a={...task,key:'a',requires:['b'],title:'应用',kind:'new',minutes:4};
 const b={...a,key:'b',title:'前置',score:22,requires:[]};
 const sorted=P.agenda({...plan,all:[a,b]});
 assert.deepEqual(sorted.tasks.map(t=>t.key),['b','a']);
 assert.deepEqual(P.agenda({...plan,all:[a]}).tasks.map(t=>t.key),['a']);
 assert.equal(P.agenda({...plan,prefs:{...plan.prefs,controls:new Map([[task.key,{action:'pause'}]])}}).forecast[0].planned,0);
});
check('confirmed causes only, one vote per parent question',()=>{
 const row=(id,cause)=>({id,causes:[{cause}]});
 const data=[row('a','忽略条件'),row('a','忽略条件'),row('b','忽略条件'),row('c','暂不确定'),row('d','暂不确定')];
 const groups=DTHQuiz.causeGroups(data,[],C);
 assert.equal(groups.length,1);assert.equal(groups[0].cause,'忽略条件');assert.deepEqual([...groups[0].ids],['a','b']);
});
if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
