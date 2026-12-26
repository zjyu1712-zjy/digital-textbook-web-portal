'use strict';
// Exercise the exact same verifier embedded in the HTML on positive and negative examples.
const grader=require('../assets/grading.js');
const input=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
let checks=0,unitChecks=0;
for(const {q,good,checks:cases} of input){
 for(const c of cases){
  for(const [answer,want] of [[good,'correct'],[{...good,[c.id]:c.wrong},'incorrect']]){
   const actual=grader.parts(q,answer).find(p=>p.id===c.part)?.status;
   if(actual!==want)throw Error(q.id+'/'+c.id+' 判分探针失败 '+actual+' / '+want);
   checks++;
  }
  for(const [value,want] of c.unitProbes||[]){
   const actual=grader.parts(q,{...good,[c.id]:value}).find(p=>p.id===c.part)?.status;
   if(actual!==want)throw Error(q.id+'/'+c.id+' 单位核对失败 '+actual+' / '+want);
   unitChecks++;
  }
 }
}
console.log(JSON.stringify({checks,unitChecks}));
