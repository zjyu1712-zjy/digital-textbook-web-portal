/* Only use the two named synthetic demo builds in fresh offline profiles. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Pass demo-general.html demo-subjects.html output');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],inputHashes:{}};
for(const [k,f] of Object.entries({book,subjects}))report.inputHashes[k]=createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const pass=name=>report.checks.push({name,status:'pass'});
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending&&!DTHQuiz.dirty()&&!DTHPlan.dirty()&&!DTHPractice.dirty());
const go=async(p,r)=>{await p.evaluate(r=>DTH.go(r),r);await ready(p)};
const submit=async p=>{await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p)};
const backup=p=>p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
let b;
async function page(file){
 const ctx=await b.newContext({timezoneId:'Asia/Shanghai',offline:true,viewport:{width:320,height:830}});
 const p=await ctx.newPage();p.setDefaultTimeout(8000);
 p.on('pageerror',e=>report.errors.push(e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.clock.setFixedTime(new Date('2026-04-03T01:00:00Z'));
 await p.goto(pathToFileURL(file).href+'#home');await ready(p);return p;
}
async function shot(p,name){
 const f=path.join(out,name+'.png');
 await p.evaluate(async()=>{await document.fonts.ready;scrollTo(0,0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.screenshot({path:f,animations:'disabled',fullPage:true});report.screenshots.push(f);
}
async function run(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 let p=await page(subjects);report.browser=await p.evaluate(()=>navigator.userAgent);
 await go(p,'today');
 await p.click('#day-config > summary');await p.fill('[name=minutes]','10');await p.selectOption('[name=focus]','practice');
 await p.check('[name=chapter][value=accounting]');await p.click('#day-overrides summary');
 await p.fill('[name=weekend]','20');await p.fill('[name=special]','2026-04-05');await p.fill('[name=specialMinutes]','40');
 await p.click('#day-config button');await ready(p);
 assert.match(await p.innerText('.day-list'),/本次 10 分钟/);
 await p.click('#day-week summary');assert.match(await p.innerText('#day-week'),/10 \/ 10 分/);
 await shot(p,'short-practice');
 await p.click('a.day-start');await p.waitForSelector('#qz-fields');
 const field=p.locator('#qz-fields input:enabled').first();await field.fill('88');await ready(p);
 const run=new URL(p.url()).hash;
 await go(p,'today');await p.reload();await ready(p);await p.waitForSelector('.day-list');
 await p.click('a.day-start');await p.waitForSelector('#qz-fields');
 assert.equal(new URL(p.url()).hash,run);assert.equal(await field.inputValue(),'88');
 assert.equal((await backup(p)).tables.attempts.length,0);
 assert.equal((await backup(p)).tables.events.filter(e=>e.action==='finish').length,0);
 pass('short session keeps whole question and resumes the same test without submission');
 const data=await backup(p);const t=await page(subjects);await t.evaluate(v=>DTH.db.importBackup(v),data);
 assert.equal((await t.evaluate(v=>DTH.db.importBackup(v),data)).added,0);
 await t.clock.setFixedTime(new Date('2026-04-05T01:00:00Z'));await go(t,'today');
 assert.match(await t.innerText('.day-banner'),/今日预算 40 分钟/);
 await t.clock.setFixedTime(new Date('2026-04-11T01:00:00Z'));await go(t,'today');
 assert.match(await t.innerText('.day-banner'),/今日预算 20 分钟/);
 await t.context().close();await p.context().close();
 pass('weekend and date-specific budget survive backup and duplicate import');
 p=await page(book);
 await go(p,'question/q-mean');
 async function answer(value){
  await p.fill('[data-field=mean]',value);
  await p.click('#answer-form [type=submit]');
  await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));await ready(p);
 }
 await answer('999');await p.clock.setFixedTime(new Date('2026-04-03T02:00:00Z'));
 await p.click('#retry');await ready(p);await p.click('#show-answer');await p.waitForSelector('.answer-content');
 await answer('1000');
 await go(p,'library/mastery');await p.click('[data-mastery-id="k-mean"] summary');
 assert.match(await p.innerText('[data-mastery-id="k-mean"]'),/辅助完成/);
 await go(p,'quiz');await p.selectOption('#qz-strategy','weak');
 assert.match(await p.innerText('#qz-count'),/抽取 1 题/);
 await p.selectOption('#qz-filter','unconfirmed');assert.equal(await p.isDisabled('#qz-start'),false);
 for(const d of ['04','05']){
  await p.clock.setFixedTime(new Date('2026-04-'+d+'T01:00:00Z'));
  await go(p,'quiz/quick/q-mean');await p.fill('[data-field=mean]','1000');await submit(p);
  await go(p,'quiz');await p.selectOption('#qz-strategy','weak');
  assert.equal(await p.isDisabled('#qz-start'),d==='05');
 }
 pass('assisted original remains weak until two distinct independent dates');
 for(const qid of ['q-mean','q-formula']){
  await go(p,'quiz/quick/'+qid);
  await p.locator('#qz-fields [data-field]').first().fill('123');await submit(p);
  await p.click('#qz-path summary');await p.selectOption('[data-qz-cause]','忽略条件');await ready(p);
 }
 await go(p,'quiz');await p.selectOption('#qz-pattern','0');
 assert.match(await p.innerText('#qz-count'),/符合条件 2 题/);
 assert.match(await p.innerText('#qz-pattern-tip'),/条件/);
 await shot(p,'confirmed-pattern');await p.click('#qz-start');await p.waitForSelector('#qz-fields');
 assert.equal(await p.locator('#qz-review').count(),0);
 const starts=(await backup(p)).tables.events.filter(e=>e.action==='start'&&e.type==='quiz-v1');
 assert.ok(starts.some(s=>s.questions.length===2&&s.questions.map(q=>q.id).sort().join(',')==='q-formula,q-mean'));
 pass('explicit repeated causes across different parents create a targeted blind retest');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
