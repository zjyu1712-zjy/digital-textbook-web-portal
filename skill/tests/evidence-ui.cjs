/* 2.5 · An exact follow-up cannot be replaced silently by an unrelated exercise. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [subjects,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Usage: node tests/evidence-ui.cjs demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],
 inputHashes:{subjects:createHash('sha256').update(fs.readFileSync(subjects)).digest('hex')}};
const pass=name=>report.checks.push({name,status:'pass'});
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending&&!DTHPractice.dirty()&&!DTHRecall.dirty());
const go=async(p,r)=>{await p.evaluate(r=>DTH.go(r),r);await ready(p)};
const settled=p=>p.waitForFunction(()=>!DTH.pending&&!DTHPractice.dirty()&&document.querySelector('#practice')?.dataset.ready==='yes');
const rows=p=>p.evaluate(()=>DTHMastery.rows({D:DTH,course:DTH.course}));
const press=async(p,s)=>{await p.click(s);await settled(p)};
const open=async p=>{
 if(!await p.locator('#practice').evaluate(el=>el.open))await press(p,'#practice summary');
 await press(p,'[data-pr-tab=cause]');
};
async function record(p,cause,part){
 if(part!==undefined)await p.selectOption('[data-pr-part]',part);
 await p.selectOption('[data-pr-cause]',cause);
 await press(p,'[data-pr=mark]');
}
async function shot(p,target,file){
 const dest=path.join(out,file+'.png');
 // Keep the actual width under test. Fit the whole open panel below the sticky header.
 const size=p.viewportSize();
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const need=Math.ceil(await p.locator(target).evaluate(el=>el.getBoundingClientRect().height))+220;
 if(need>size.height)await p.setViewportSize({width:size.width,height:need});
 await p.locator(target).evaluate(el=>el.scrollIntoView({block:'center'}));
 await p.locator(target).screenshot({path:dest});report.screenshots.push(dest);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 if(need>size.height)await p.setViewportSize(size);
}
async function readPage(b){
 const ctx=await b.newContext({offline:true,viewport:{width:390,height:850}});
 const p=await ctx.newPage();p.setDefaultTimeout(7000);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(subjects).href+'#question/q-math');await ready(p);
 return p;
}
async function verify(b){
 const p=await readPage(b);report.browser=await p.evaluate(()=>navigator.userAgent);
 await open(p);await record(p,'忽略条件');
 assert.match(await p.innerText('.pr-result'),/没有匹配的条件变式/);
 assert.equal(await p.locator('.pr-result [data-pr-target=variant]').count(),0);
 await press(p,'[data-pr-target=variant]');
 assert.equal(await p.locator('.pr-prompt').count(),0);
 await press(p,'[data-pr=variant][data-index="1"]');assert.match(await p.innerText('.pr-diff'),/反求/);
 pass('missing-kind-offers-manual-selection-without-defaulting-to-first-variant');
 await open(p);await record(p,'计算出错','a');
 assert.match(await p.innerText('.pr-result'),/没有匹配的数值变式/);
 await press(p,'.pr-result [data-pr-target=steps]');
 assert.match(await p.innerText('.pr-prompt'),/共线/);
 await open(p);await record(p,'方法选择','a');await press(p,'.pr-result [data-pr-target=variant]');
 assert.match(await p.innerText('.pr-diff'),/反求/);
 await open(p);await record(p,'计算出错','b');await p.reload();await ready(p);await open(p);
 assert.equal(await p.inputValue('[data-pr-part]'),'b');
 assert.match(await p.innerText('.pr-result'),/面积与方向/);
 await shot(p,'#practice','review-narrow');
 await press(p,'.pr-result [data-pr-target=variant]');assert.match(await p.innerText('.pr-diff'),/仅改变参数/);
 await p.fill('[data-pr-input]','-7');await press(p,'[data-pr=verify]');
 pass('user-selected-part-and-point-must-match-variant-or-fallback-step');
 const row=(list,id)=>list.find(r=>r.id===id);
 const math='s-math',area='math-area',vector='math-vector';
 let list=await rows(p);
 assert.equal(row(list,math).attempts,0);
 assert.equal(row(list,area).dimensions.transfer,1);assert.equal(row(list,vector).dimensions.transfer,0);
 assert.deepEqual(row(list,math).dimensions.causes,[['计算出错',1]]);
 assert.deepEqual(row(list,vector).dimensions.causes,[]);
 pass('one-latest-explicit-cause-per-attempt-and-variant-kept-separate-from-original-submissions');
 await go(p,'recall/math/s-math');
 await p.click('#rc-hint');await p.fill('#rc-input','两列共线时面积为零。');await p.click('#rc-submit');
 await p.click('[data-rc-rate="1"]');await ready(p);await p.click('[data-rc-rate="2"]');await ready(p);
 list=await rows(p);
 assert.equal(row(list,math).dimensions.recallCount,1);assert.equal(row(list,math).dimensions.lastRecall,'提示后想起');
 assert.equal(row(list,vector).dimensions.recallCount,0);
 {
  const item=await p.evaluate(()=>DTH.course.recallItems.find(i=>i.sectionId==='s-math'&&i.pointId));
  assert.ok(item?.pointId,'The 2.5 demonstration requires a knowledge point recall');
  await go(p,'recall/math/s-math/'+item.id);await p.click('#rc-oral');await p.click('[data-rc-rate="0"]');await ready(p);
  list=await rows(p);assert.equal(row(list,item.pointId).dimensions.recallCount,1);assert.equal(row(list,math).dimensions.recallCount,2);
  pass('distinct-recall-evidence-for-a-specific-point');
 }
 pass('one-rating-per-round-and-section-not-counted-as-point');
 await go(p,'question/q-math');
 for(const [k,v] of Object.entries({t:'1.5',det:'-5',area:'5'}))await p.fill('[data-field="'+k+'"]',v);
 await p.click('#answer-form [type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').innerText.includes('已提交'));await ready(p);
 list=await rows(p);assert.equal(row(list,math).dimensions.independent,1);assert.equal(row(list,math).dimensions.retained,0);
 const simulated=await p.evaluate(async()=>{
  const [a]=await DTH.db.list('attempts'),events=await DTH.db.list('events');
  const item=(day,overrides)=>({...a,id:crypto.randomUUID(),submittedAt:new Date(2026,3,day,12).toISOString(),...overrides});
  const first=item(1),same=item(1,{submittedAt:new Date(2026,3,1,16).toISOString()}),later=item(4);
  async function calc(attempts,more=[]){
   const D={activeStore:DTH.activeStore,db:{list:async table=>table==='events'?[...events,...more]:table==='attempts'?attempts:[]}};
   const rows=await DTHMastery.rows({D,course:DTH.course});
   return rows.find(x=>x.id==='s-math').dimensions;
  }
  const assisted={type:'active-v1',courseId:a.courseId,at:a.submittedAt,id:'test',action:'hint',data:{afterSubmission:false},
   key:{id:'hint',kind:'hint',target:'q-math',scope:'question',version:DTH.course.activeVersions['q-math'],attempt:later.id}};
  const wrong=item(5,{userAnswer:{...later.userAnswer,area:'0'}});
  wrong.judgment=DTHGrading.grade(wrong.questionSnapshot,wrong.userAnswer);
  return Promise.all([calc([first,same]),calc([first,later]),calc([first,later],[assisted]),calc([first,item(4,{trainingTracking:undefined})]),
    calc([first,item(4,{viewedAnswerBeforeSubmission:true})]),calc([first,item(4,{questionVersion:'old'})]),calc([first,later,wrong]),calc([first,item(4,{viewedAnswerBeforeSubmission:undefined})])]);
 });
 assert.deepEqual(simulated.slice(0,6).map(d=>d.retained),[0,1,0,0,0,0]);assert.equal(simulated[3].unknown,1);
 assert.equal(simulated[6].retained,0);assert.equal(simulated[7].unknown,1);assert.equal(simulated[7].retained,0);
 pass('synthetic-local-date-repeat-only-current-correct-unassisted-days-count');
 await go(p,'library/mastery');await p.waitForSelector('#mastery-list');
 await p.click('[data-mastery-id="s-math"] summary');
 assert.match(await p.innerText('[data-mastery-id="s-math"]'),/跨日/);
 assert.match(await p.innerText('#mastery-causes'),/计算出错/);
 await shot(p,'[data-mastery-id="s-math"]','evidence-narrow');
 await p.setViewportSize({width:1240,height:820});await shot(p,'[data-mastery-id="s-math"]','evidence-desktop');
 pass('summary-is-available-in-standard-mastery-panel-on-phone-and-desktop');
 const backup=await p.evaluate(()=>DTH.db.exportBackup(DTH.course));
 const fresh=await readPage(b);
 await fresh.evaluate(async x=>{await DTH.db.importBackup(x);await DTH.db.importBackup(x)},backup);
 assert.deepEqual((await rows(fresh)).map(r=>r.dimensions),list.map(r=>r.dimensions));
 assert.equal(row(list,math).state,'unread');assert.equal(row(list,math).attempts,1);
 pass('reload-and-double-restore-reconstruct-evidence-without-overwriting-manual-marks');
 await fresh.context().close();await p.context().close();
}
(async()=>{
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});report.version=browser.version();
  await verify(browser);assert.deepEqual(report.remoteRequests,[]);assert.deepEqual(report.errors,[]);report.status='pass';
 }catch(e){
  report.status='fail';report.checks.push({name:'evidence-ui',status:'fail',detail:e.stack});console.error(e.stack);process.exitCode=1;
 }finally{
  await browser?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:report.status,checks:report.checks.length}));
 }
})();
