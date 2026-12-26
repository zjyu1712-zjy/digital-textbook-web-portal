/* Use an isolated copy of the authored five-subject demo, never a learner profile. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [subjects,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Pass demo-subjects.html output');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],
 inputHashes:{subjects:createHash('sha256').update(fs.readFileSync(subjects)).digest('hex')}};
report.sha256=report.inputHashes.subjects;
const pass=name=>report.checks.push({name,status:'pass'});
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending&&!DTHQuiz.dirty()&&!DTHPlan.dirty()&&!DTHPractice.dirty());
const go=async(p,r)=>{await p.evaluate(r=>DTH.go(r),r);await ready(p)};
const time=(p,date)=>p.clock.setFixedTime(new Date('2026-05-'+date+':00+08:00'));
const backup=p=>p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
let b;
async function page(width){
 const ctx=await b.newContext({timezoneId:'Asia/Shanghai',offline:true,viewport:{width,height:850}});
 const p=await ctx.newPage();p.setDefaultTimeout(8000);
 p.on('pageerror',e=>report.errors.push(e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await time(p,'01T09:00');
 await p.goto(pathToFileURL(subjects).href+'#home');await ready(p);return p;
}
async function shot(p,name){
 const f=path.join(out,name+'.png');
 await p.evaluate(async()=>{await document.fonts.ready;scrollTo(0,0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.screenshot({path:f,animations:'disabled',fullPage:true});report.screenshots.push(f);
}
async function answer(p,det,quiz=false){
 for(const [key,value] of Object.entries({'t':'1.5',det,area:'5'}))await p.fill('[data-field="'+key+'"]',value);
 if(quiz){
  await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');
 }else{
  await p.click('#answer-form [type=submit]');
  await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
 }
 await ready(p);
}
const due='.day-list [href="#quiz/quick/q-math"]';
async function run(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 const p=await page(320);report.browser=await p.evaluate(()=>navigator.userAgent);report.browserVersion=b.version();
 await go(p,'question/q-math');await answer(p,'0');
 await time(p,'02T10:00');await go(p,'quiz/quick/q-math');await answer(p,'0',true);
 await go(p,'library/mastery');
 for(const id of ['math-vector','math-area'])await p.click('[data-mastery-id="'+id+'"] summary');
 const vector=await p.innerText('[data-mastery-id="math-vector"]');
 assert.match(vector,/跨日保持/);assert.doesNotMatch(vector,/待独立复测/);
 assert.match(await p.innerText('[data-mastery-id="math-area"]'),/待独立复测/);
 await shot(p,'split-points');pass('separate point evidence across original and test snapshots');
 await time(p,'02T23:59');await go(p,'quiz/quick/q-math');await answer(p,'-5',true);
 await time(p,'03T08:00');await go(p,'today');
 assert.equal(await p.locator(due).count(),0);assert.match(await p.innerText('#day-later'),/11:59/);
 await p.click('#day-later a');await p.waitForSelector('#qz-fields');await answer(p,'-5',true);
 await go(p,'today');await p.reload();await ready(p);
 assert.equal(await p.locator(due).count(),0);assert.match(await p.innerText('#day-later'),/11:59/);
 assert.doesNotMatch((await p.locator('#day-more-completed').allTextContents()).join(''),/倾斜的底边/);
 await shot(p,'later');pass('an early correct warm-up preserves 11:59 after file reload');
 const copy=await backup(p),t=await page(1240);
 await time(t,'03T11:58');
 assert.ok((await t.evaluate(v=>DTH.db.importBackup(v),copy)).added);
 assert.equal((await t.evaluate(v=>DTH.db.importBackup(v),copy)).added,0);
 await go(t,'today');assert.equal(await t.locator(due).count(),0);
 assert.match(await t.innerText('#day-later'),/11:59/);
 await time(t,'03T11:59');await go(t,'home');await go(t,'today');
 assert.equal(await t.locator(due).count(),1);
 assert.match(await t.innerText('.day-list'),/优先核对（2）方向与大小/);
 await shot(t,'available');pass('due at exact threshold after duplicate import');
 await t.click(due);await t.waitForSelector('#qz-fields');await answer(t,'-5',true);
 await go(t,'today');assert.equal(await t.locator(due).count(),0);
 assert.match(await t.textContent('#day-more-completed'),/倾斜的底边/);
 const rows=await t.evaluate(()=>DTHMastery.rows({D:DTH,course:DTH.course}));
 const row=rows.find(r=>r.id==='math-area');
 assert.equal(row.attempts,1);assert.equal(row.dimensions.retained,1);assert.equal(row.dimensions.unconfirmed,0);
 pass('interval confirmation never inflates original attempts');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
