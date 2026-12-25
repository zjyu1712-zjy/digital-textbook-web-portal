'use strict';
const assert=require('node:assert/strict');
const P=require('../assets/plan.js');
const grade=(date,rating,hints=0)=>({at:date+'T12:00:00.000Z',day:date,rating,hints});
const win=grade('2026-01-30','完整想起');
assert.equal(P.dateAdd('2024-02-28',1),'2024-02-29');
assert.equal(P.dateAdd('2026-12-31',1),'2027-01-01');
assert.equal(P.dateAdd('2026-03-08',1),'2026-03-09');
for(const [rating,days] of [['没想起来',1],['提示后想起',1],['遗漏部分',2],['完整想起',3]]){
 const x=P.spacing([{...win,rating}]);
 assert.equal(x.due,P.dateAdd(win.day,days));
}
assert.equal(P.spacing([win,{...win}]).interval,3);
assert.equal(P.spacing([{...win,hints:1}]).interval,1);
assert.equal(P.spacing([win,grade('2026-01-31','完整想起')]).interval,3);
const days=['2026-01-30','2026-02-02','2026-02-09','2026-02-23','2026-03-25'].map(d=>grade(d,'完整想起'));
for(let i=1;i<=5;i++)assert.equal(P.spacing(days.slice(0,i)).interval,[3,7,14,30,30][i-1]);
assert.equal(P.spacing([...days,grade('2026-03-26','没想起来')]).interval,1);
assert.equal(P.spacing([grade('2026-04-11','没想起来'),grade('2026-04-11','完整想起')]).interval,1);
assert.equal(P.spacing([]),null);
const cfg={exam:'2026-12-31',minutes:30,chapters:['ch1'],focus:'all'};
const plan={type:'plan-v1',courseId:'course',id:'id1',at:win.at,action:'config',config:cfg,day:win.day};
P.validate(plan,'course');
for(const changes of [{courseId:'other'},{action:'forged'},{at:'invalid'},{day:'2026-02-30'},{config:{...cfg,minutes:-1}},{config:{...cfg,exam:'2026-02-30'}},{config:{...cfg,chapters:['/']}}])
 assert.throws(()=>P.validate({...plan,...changes},'course'));
const many=Array.from({length:300},(_,i)=>({key:'t'+i,minutes:2,score:i,due:'2025-01-01'}));
assert.equal(P.select(many,10).length,5);
assert.ok(P.select(many,180).length<=12);
assert.equal(P.select(many,10)[0].key,'t299');
assert.equal(P.select([...many,many[299]],10)[1].key,'t298');
console.log('pass schedule boundaries, retention, overdue caps, import validation');
