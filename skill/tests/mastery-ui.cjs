/* 2.3 · The reader controls self-assessment. Exercises provide independently verifiable evidence. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Usage: node tests/mastery-ui.cjs demo-general.html demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],
 inputHashes:{book:hash(book),subjects:hash(subjects)},visualReview:'Inspect screenshots separately.'};
const pass=name=>report.checks.push({name,status:'pass'});
const row=id=>'[data-mastery-id="'+id+'"]',mark=id=>'[data-mastery-mark="'+id+'"]',filter=id=>'[data-mastery-filter="'+id+'"]';
let browser;
async function ready(p,route){
 await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),route);
}
async function go(p,route){await p.evaluate(r=>DTH.go(r),route);await ready(p,route)}
async function open(file){
 const context=await browser.newContext({offline:true,viewport:{width:1230,height:890}});
 const p=await context.newPage();p.setDefaultTimeout(8500);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href);await ready(p);
 assert.equal(await p.evaluate(()=>DTH.db?.writable),true);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 return p;
}
async function mastery(p){
 await go(p,'library');
 await p.click('[data-library-tab="mastery"]');
 await p.waitForSelector('#mastery-filters button');await ready(p);
 await p.selectOption('#mastery-chapter','');await p.click(filter('all'));
}
async function setMark(p,id,value){
 await p.selectOption(mark(id),value);await ready(p);
 assert.match(await p.innerText('#mastery-status'),/已保存/);
}
const get=(p,id)=>p.evaluate(async id=>(await DTHMastery.rows({D:DTH,course:DTH.course})).find(r=>r.id===id),id);
async function submit(p,answers,{view=false}={}){
 for(const [field,value] of Object.entries(answers))await p.fill('[data-field="'+field+'"]',value);
 if(view)await p.click('#show-answer');
 await p.click('#answer-form [type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').innerText.includes('已提交'));await ready(p);
}
async function capture(p,name,width){
 await p.setViewportSize({width,height:width<500?790:890});
 await p.evaluate(async()=>{await document.fonts.ready;document.querySelector('#mastery-panel').scrollIntoView({block:'start'});
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))});
 const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#mastery-panel, .mastery-row, .mastery-compare, #mastery-filters, #mastery-panel button')]
  .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.id||e.className||e.nodeName));
 assert.deepEqual(bad,[]);
 const file=path.join(out,name+'-'+width+'.png');await p.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
}
async function journey(){
 const p=await open(book);
 await go(p,'chapter/ch2/k-mean');
 await p.click('[data-knowledge="k-mean"] [data-mark="mastered"]');await ready(p);
 await p.click('[data-knowledge="k-mean"] [data-star]');await ready(p);
 await mastery(p);
 assert.equal(await p.inputValue(mark('k-mean')),'mastered');
 assert.equal(await p.inputValue(mark('mean-calc')),'unread');
 assert.match(await p.innerText(row('k-recap')),/暂无明确关联题/);
 assert.equal(await p.locator(row('k-recap')+' a[href^="#question/"]').count(),0);
 await p.click(filter('unanswered'));assert.equal(await p.locator(row('k-recap')).count(),0);
 await p.click(filter('all'));
 await p.click('[data-mastery-step="1"]');
 assert.equal(await p.locator(row('k-mean-recap')).count(),1);
 await p.click('[data-mastery-step="-1"]');
 pass('section-marks-visible-independent-points-unanswered-no-practice-pagination');
 await setMark(p,'mean-calc','practice');await setMark(p,'mean-count','unclear');
 await p.click(filter('weak'));assert.equal(await p.locator('.mastery-row').count(),2);
 assert.equal((await get(p,'k-mean')).starred,true);
 await p.click(row('mean-calc')+' a[href="#chapter/ch2/k-mean"]');await ready(p,'chapter/ch2/k-mean');
 assert.equal(await p.getAttribute('[data-knowledge="k-mean"] [data-mark="mastered"]','aria-pressed'),'true');
 await mastery(p);await p.selectOption('#mastery-chapter','ch2');await setMark(p,'k-mean','read');
 await go(p,'chapter/ch2/k-mean');
 assert.equal(await p.getAttribute('[data-knowledge="k-mean"] [data-mark="read"]','aria-pressed'),'true');
 assert.equal(await p.getAttribute('[data-knowledge="k-mean"] [data-star]','aria-pressed'),'true');
 await p.click('[data-knowledge="k-mean"] [data-mark="mastered"]');await ready(p);
 pass('fine-and-section-marks-independent-of-stars-and-each-other-across-views');

 await go(p,'question/q-mean');await submit(p,{mean:'888'});
 await go(p,'question/q-mean');await submit(p,{mean:'1000'});
 assert.equal((await get(p,'mean-calc')).errors,0);
 await go(p,'question/q-mean');await submit(p,{mean:'900'},{view:true});
 await go(p,'question/q-formula');await submit(p,{formula:'a+b'});
 await mastery(p);await p.click(filter('errors'));
 const whole=await get(p,'k-mean'),point=await get(p,'mean-calc');
 assert.deepEqual([point.graded,point.correct,point.errors,point.viewed,point.self,point.attempts,point.state],[1,0,1,1,1,4,'practice']);
 assert.deepEqual([whole.state,whole.errors,whole.weak,whole.unanswered],['mastered',1,false,3]);
 assert.equal((await get(p,'mean-count')).attempts,0);
 assert.equal(await p.locator('.mastery-row').count(),2);
 assert.match(await p.innerText(row('k-mean')),/提交前看过解析/);
 assert.match(await p.innerText(row('mean-calc')),/需自评/);
 assert.equal(await p.locator(row('mean-calc')+' a[href="#history/q-mean"]').first().textContent(),'查看错题');
 pass('three-submissions-per-question-deduplicated-latest-with-viewed-and-self-graded');
 await go(p,'history/q-formula');
 await p.selectOption('[data-self]','需重学');
 await p.waitForFunction(async()=>(await DTH.db.list('events')).some(e=>e.type==='self-assessment'&&e.value==='需重学'));
 await mastery(p);await p.click(filter('errors'));await p.click(row('k-mean')+' summary');
 assert.match(await p.innerText(row('k-mean')),/自评 · 需重学/);
 assert.equal((await get(p,'k-mean')).state,'mastered');
 assert.equal((await get(p,'mean-calc')).errors,1);
 pass('attempt-self-assessment-never-becomes-a-grade-or-a-knowledge-mark');
 await capture(p,'evidence',1230);
 await p.click('#read-prefs');await p.click('[data-palette="dark"]');await ready(p);await p.click('#pref-close');
 await capture(p,'evidence-dark',355);
 await p.click(row('k-mean')+' a[href="#history/q-mean"]');
 await ready(p,'history/q-mean');assert.equal(await p.locator('.history-card').count(),3);
 await mastery(p);await p.click(filter('weak'));
 await p.locator(row('mean-calc')+' a').filter({hasText:'继续练习'}).click();
 // The new untouched mixed exercise takes priority over another attempt at q-mean.
 await ready(p,'question/q-mixed');assert.equal(await p.locator('#answer-form').count(),1);
 assert.equal(await p.locator('[data-field="n"]').count(),1);
 await p.reload();await ready(p);
 assert.equal((await get(p,'mean-count')).state,'unclear');
 pass('desktop-and-narrow-screen-no-overflow-history-retry-links-and-reload');

 const wholeRated=await get(p,'k-mean'),pointRated=await get(p,'mean-calc');
 const backup=await p.evaluate(()=>DTH.db.exportBackup(DTH.course));
 await p.context().close();
 const p2=await open(book);
 await go(p2,'backup');
 await p2.locator('#import-file').setInputFiles({name:'完整备份.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
 await p2.click('#confirm-import');await p2.locator('#import-result').filter({hasText:'导入完成'}).waitFor();
 assert.equal((await p2.evaluate(x=>DTH.db.importBackup(x),backup)).added,0);
 await mastery(p2);
 assert.deepEqual(await get(p2,'k-mean'),wholeRated);assert.deepEqual(await get(p2,'mean-calc'),pointRated);
 pass('full-backup-and-repeat-import-preserve-manual-marks-and-evidence');
 const oldAndMissing=await p2.evaluate(async()=>{
  const alias='old-mean',at='2090-01-03T00:00:00.000Z';
  DTH.course.migrations={sectionAliases:{[alias]:'intermediate','intermediate':'k-mean'}};
  const r={sectionId:alias,kind:'knowledge-v1',at,courseId:DTH.course.id,property:'state',value:'unclear'};
  await DTH.db.put('progress',{...r,id:'legacy-1'});
  await DTH.db.put('progress',{...r,id:'legacy-2',sectionId:'gone'});
  await DTHStudy.reload();
  return (await DTHMastery.rows({D:DTH,course:DTH.course})).find(x=>x.id==='k-mean');
 });
 assert.equal(oldAndMissing.state,'unclear');
 await mastery(p2);assert.match(await p2.textContent('#mastery-legacy'),/gone/);
 await setMark(p2,'k-mean','read');assert.equal((await get(p2,'k-mean')).state,'read');
 await go(p2,'chapter/ch2/k-mean');await p2.click('[data-knowledge="k-mean"] [data-mark="mastered"]');await ready(p2);
 assert.equal((await get(p2,'k-mean')).state,'mastered');
 assert.equal(await p2.evaluate(async()=>(await DTH.db.list('progress')).find(r=>r.id==='legacy-1').value),'unclear');
 pass('section-alias-chain-legacy-clock-and-unmapped-ids-preserved');
 await p2.context().close();
}
async function edgeCases(){
 const p=await open(subjects);
 await go(p,'question/q-math');await submit(p,{t:'0',det:'0',area:'0'});
 await mastery(p);await p.click(filter('errors'));
 assert.match(await p.innerText(row('s-math')),/非官方参考判定/);
 assert.equal((await get(p,'s-math')).state,'unread');
 pass('ai-basis-explicit-wrong-attempt-does-not-mark-as-read');
 // Synthetic in-memory variants only. No modifications to the published HTML or stored attempts.
 const evidence=await p.evaluate(async()=>{
  const [base]=await DTH.db.list('attempts'),course=structuredClone(DTH.course);
  const attempts=[];course.questions=[];
  const generate=(i)=>{
   const q=structuredClone(base.questionSnapshot);q.id='q'+i;
   const a={...base,id:'id'+i,questionId:q.id,questionSnapshot:structuredClone(q),submittedAt:new Date(1700000000000+i).toISOString()};
   if(i>0){a.userAnswer={t:'1.5',det:'-5',area:'5'};a.judgment=DTHGrading.grade(q,a.userAnswer)}
   course.questions.push(q);attempts.push(a);return {q,a};
  };
  for(let i=0;i<=5;i++)generate(i);
  generate(6).q.answer.version='changed';
  generate(7).a.questionSnapshot.prompt[0].text='different stem, same version';
  generate(8).a.judgment.status='incorrect';
  generate(9).a.courseId='other-course';
  generate(10).q.knowledgeIds=[];
  const D={db:{list:async t=>t==='attempts'?attempts:[]}};
  return (await DTHMastery.rows({D,course})).find(r=>r.id==='s-math');
 });
 assert.deepEqual([evidence.graded,evidence.errors,evidence.correct,evidence.uncertain,evidence.history,evidence.unanswered],[5,0,5,1,2,3]);
 assert.equal(evidence.questionIds.includes('q10'),false);
 pass('latest-five-current-evidence-only-foreign-mismatched-and-unlinked-not-scored');
 await p.evaluate(()=>{
  DTH.db.knowledge=async()=>{DTH.db.readOnly(new Error('模拟配额不足'));throw Error('配额不足')};
 });
 await p.selectOption(mark('s-math'),'mastered');await ready(p);
 assert.match(await p.innerText('#mastery-status'),/失败/);
 assert.equal(await p.inputValue(mark('s-math')),'unread');
 assert.equal((await get(p,'s-math')).state,'unread');
 pass('write-failure-rolls-back-unsaved-mark');
 await mastery(p);assert.equal(await p.isDisabled(mark('s-math')),true);
 assert.match(await p.innerText('#mastery-status'),/只读/);
 pass('read-only-state-prevents-false-success');
 await p.context().close();
}
(async()=>{
 try{
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  report.version=browser.version();
  await journey();await edgeCases();
  assert.deepEqual(report.remoteRequests,[]);assert.deepEqual(report.errors,[]);
  pass('no-remote-requests-or-page-errors');report.status='pass';
 }catch(e){
  report.status='fail';report.checks.push({name:'mastery',status:'fail',detail:e.stack});console.error(e.stack);process.exitCode=1;
 }finally{
  await browser?.close();
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:report.status,checks:report.checks.length}));
 }
})();
