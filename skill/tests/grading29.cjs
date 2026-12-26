'use strict';
const G=require('../assets/grading.js'),assert=require('node:assert/strict');
const q={id:'length',parts:[{id:'p',fields:[{id:'v',kind:'fill'}]}],answer:{status:'ready'},
 grading:{kind:'numeric',rationale:'题设明确以米为单位',rules:[{fieldId:'v',expected:1,allowFraction:true,units:{'米':1,'厘米':0.01}}]}};
const rule=q.grading.rules[0], status=v=>G.grade(q,{v}).status;
for(const v of ['1','1 米','100厘米','200/2厘米'])assert.equal(status(v),'correct',v);
for(const v of ['1厘米','3 米'])assert.equal(status(v),'incorrect');
for(const v of ['1千克','100%','100%%','alert(1)','100厘米米','1/0米'])assert.equal(status(v),'invalid-input');
delete rule.units;
assert.equal(status('1米'),'invalid-input');assert.equal(status('100%'),'invalid-input');
rule.allowPercent=true;rule.expected=0.25;
for(const v of ['25%','２５％','0.25','1/4','2.5e1%'])assert.equal(status(v),'correct');
assert.equal(status('25'),'incorrect');
for(const invalid of [{cm:-1},{cm:0},{'':1},{'1':1},{'米':Infinity},{'%':1},[]]){
 rule.units=invalid;assert.equal(status('0.25'),'unavailable');
}
console.log('pass grading29: explicit percent and unit conversions, exact ratios, no guesses');
