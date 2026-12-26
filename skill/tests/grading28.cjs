'use strict';
const G=require('../assets/grading.js'),assert=require('node:assert/strict');
const q={
 id:'mixed28',number:'例1',title:'变化率',version:'v1',chapterIds:['chapter'],knowledgeIds:['section'],
 prompt:[{type:'paragraph',text:'数量从 3 减至 2，求变化率，选择方向并说明理由。'}],
 answer:{status:'ready',version:'v1',provenance:'unconfirmed',blocks:[{type:'paragraph',text:'(2−3)/3 = −1/3。数量减少，三份中少了一份。'}]},
 parts:[
  {id:'a',label:'变化率',fields:[{id:'n',kind:'number',label:'变化率'}]},
  {id:'b',label:'方向',fields:[{id:'c',kind:'choice',label:'方向',options:['减少','增加']}]},
  {id:'c',label:'说明',fields:[{id:'why',kind:'text',label:'依据'}]}
 ],
 grading:{kind:'mixed',rationale:'按原数量计算变化率，方向对照，理由自评。',parts:[
  {partId:'a',kind:'numeric',provenance:'ai',rules:[{fieldId:'n',allowFraction:true,expected:'-1/3'}]},
  {partId:'b',kind:'choice',provenance:'teacher',rules:[{fieldId:'c',expected:'0'}]},
  {partId:'c',kind:'self',provenance:'original'}
 ]}
};
const answers={n:'−2/6',c:'0',why:'每三份减少一份。'};
module.exports={q,answers};
if(require.main===module){
 const math=require('../examples/subjects-course.json').questions[0];
 for(const det of ['−5','-5','－５'])assert.equal(G.grade(math,{t:'1.5',det,area:'5'}).status,'correct');
 assert.deepEqual(G.parts(math,{t:'1.5',det:'5',area:'5'}).map(x=>x.status),['correct','incorrect','correct']);
 assert.deepEqual(G.validate(q),[]);
 const result=G.grade(q,answers);
 assert.equal(result.status,'self');assert.equal(result.kind,'mixed');assert.equal(answers.n,'−2/6');
 assert.deepEqual(result.parts.map(p=>p.status),['correct','correct','self']);
 assert.match(result.parts[0].basis,/非官方/);assert.match(result.parts[1].basis,/教师/);
 assert.deepEqual(G.parts(q,{...answers,c:'1'}).map(p=>p.status),['correct','incorrect','self']);
 for(const n of ['2/-6',' －１ ／ ３ ','−1/3'])assert.equal(G.parts(q,{...answers,n})[0].status,'correct');
 for(const n of ['−0.3333333333333333','1/3','0.1'])assert.equal(G.parts(q,{...answers,n})[0].status,'incorrect');
 for(const n of ['1/0','a/3','1/3+1','1/3/2','5'.repeat(201)+'/3','',{},undefined]){
  assert.equal(G.grade(q,{...answers,n}).status,'invalid-input');
  assert.deepEqual(G.parts(q,{...answers,n}).map(x=>x.status),['invalid-input','correct','self']);
 }
 for(const bad of [p=>p.pop(),p=>p[1].partId='a',p=>p[0].rules[0].fieldId='why',p=>p[0].rules[0].expected='0/0',
   p=>p[2].kind='mixed',p=>p[2].rules=[{}],p=>p[1].provenance='fake',p=>p[0].rules[0].allowFraction=1]){
  const copy=structuredClone(q);bad(copy.grading.parts);assert.equal(G.grade(copy,answers).status,'unavailable');
 }
 const f=structuredClone(q),r=f.grading.parts[0].rules[0];r.expected=0.25;r.tolerance=0.05;
 assert.equal(G.parts(f,{...answers,n:'3/10'})[0].status,'correct');
 assert.equal(G.parts(f,{...answers,n:'301/1000'})[0].status,'incorrect');
 assert.equal(G.grade(math,{t:'3/2',det:'-5',area:'5'}).status,'invalid-input');
 assert.equal(G.parts(math,{t:'3/2',det:'-5',area:'5'})[0].status,'invalid-input');
 console.log('pass grading28: part-level objective feedback, self, provenance, minus, fraction, invalid data and old policy');
}
