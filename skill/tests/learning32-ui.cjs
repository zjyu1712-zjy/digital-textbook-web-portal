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
async function page(width,shared){
 const ctx=shared||await b.newContext({timezoneId:'Asia/Shanghai',offline:true,viewport:{width,height:850}});
 const p=await ctx.newPage();p.setDefaultTimeout(8000);
 p.on('pageerror',e=>report.errors.push(e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 if(!shared)await time(p,'01T09:00');
 await p.goto(pathToFileURL(subjects).href+'#home');await ready(p);return p;
}
async function shot(p,name){
 const f=path.join(out,name+'.png');
 await p.evaluate(async()=>{await document.fonts.ready;scrollTo(0,0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.screenshot({path:f,animations:'disabled',fullPage:true});report.screenshots.push(f);
}
async function answer(p,det,quiz=false){
 for(const [field,value] of Object.entries({t:'1.5',det,area:'5'}))await p.fill('[data-field="'+field+'"]',value);
 await ready(p);
 if(!quiz){
  await p.click('#answer-form [type=submit]');
  await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
  await ready(p);
 }
}
const original='question/q-math',quick='quiz/quick/q-math',point='[data-mastery-id="math-area"]';
async function submit(p){
 await p.click('#answer-form [type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
 await ready(p);
}
async function handIn(p){
 await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p);
}
async function stats(p){
 return p.evaluate(async()=>{
  const {attempts,events}=await DTH.db.notebookData(),drafts=await DTH.db.list('drafts');
  const f=DTHQuiz.tags(DTH.course,attempts,events,null,undefined,drafts).get('q-math');
  const ctx={D:DTH,course:DTH.course,store:DTH.activeStore};
  const row=(await DTHMastery.rows(ctx)).find(r=>r.id==='math-area');
  const {stats}=await DTHPlan.collect(ctx);
  return [row.attempts,row.dimensions.retained,!!f.unconfirmed,row.dimensions.awaiting,
   row.dimensions.independent,row.dimensions.assisted,stats.independent,stats.helped];
 });
}
async function waitView(p,count){
 for(let i=0;i<100;i++){
  const n=await p.evaluate(async()=>(await DTH.db.list('events')).filter(e=>e.type==='view-answer-after-submit').length);
  if(n===count)return ready(p);
  await new Promise(resolve=>setTimeout(resolve,30));
 }
 throw Error('No matching committed answer view in the other tab');
}
async function test(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 const p=await page(320),tab=await page(320,p.context());report.browser=await p.evaluate(()=>navigator.userAgent);report.browserVersion=b.version();
 await time(p,'02T08:00');await go(p,original);await go(tab,original);
 await answer(p,'-5',true);await time(p,'02T09:00');
 await tab.click('#show-answer');await tab.waitForSelector('.answer-content');await ready(tab);
 await time(p,'02T11:00');await submit(p);
 assert.deepEqual(await stats(p),[1,0,false,1,0,1,0,1]);
 await tab.close();await p.reload();await ready(p);
 await go(p,'history/q-math');assert.match(await p.innerText('.history-card'),/别处查看了/);
 await go(p,'today');await p.click('#day-report summary');
 assert.match(await p.innerText('#day-report'),/最近一次独立答对/);
 await shot(p,'draft-help');
 pass('two real draft tabs, recent original assisted in history, library and report after reload');
 const r=await page(1100);
 await go(r,original);await answer(r,'0');await time(r,'01T10:00');
 await r.click('#retry');await ready(r);await answer(r,'-5');
 const originalRows=(await backup(r)).tables.attempts;
 const a=await page(1100,r.context());
 await time(a,'02T07:00');await go(a,quick);await time(a,'02T08:00');await answer(a,'-5',true);
 await time(a,'02T09:00');await r.click('#show-answer');await r.waitForSelector('.answer-content');await waitView(a,1);
 await time(a,'02T11:00');await handIn(a);assert.deepEqual(await stats(a),[2,0,true,1,1,0,1,0]);
 assert.match(await a.innerText('#qz-review'),/整题待独立复测/);
 await a.reload();await ready(a);assert.match(await a.innerText('#qz-review'),/整题待独立复测/);
 assert.deepEqual((await backup(a)).tables.attempts,originalRows);
 await go(a,'quiz');await a.selectOption('#qz-strategy','weak');assert.equal(await a.isDisabled('#qz-start'),false);
 await go(a,'library/mastery');await a.click(point+' summary');assert.match(await a.innerText(point),/辅助完成/);
 await shot(a,'review-overlap');
 pass('submitted original solution opened in a second tab blocks delayed credit without rewriting past scores');
 await time(a,'03T07:00');await go(a,quick);
 await time(a,'03T08:00');await go(r,'history/q-math');
 await r.locator('.history-card [data-review-attempt] summary').first().click();await waitView(a,2);
 await time(a,'03T09:00');await answer(a,'-5',true);await handIn(a);
 assert.deepEqual(await stats(a),[2,0,true,1,1,0,1,0]);
 await time(a,'03T10:00');await go(a,quick);await answer(a,'-5',true);
 await time(a,'03T11:00');await go(r,'mistakes');
 await r.locator('.mistake-card > [data-review-attempt] summary').first().click();await waitView(a,3);
 await time(a,'03T12:00');await handIn(a);assert.deepEqual(await stats(a),[2,0,true,1,1,0,1,0]);
 pass('opening just the history or mistake list is separate from expanding the solution before or after first input');
 const copy=await backup(a),u=await page(320);
 await time(u,'04T08:00');
 for(const i of [0,1])assert.equal(!!(await u.evaluate(v=>DTH.db.importBackup(v),copy)).added,!i);
 await u.reload();await ready(u);assert.deepEqual(await stats(u),[2,0,true,1,1,0,1,0]);
 await go(u,quick);await answer(u,'-5',true);await handIn(u);assert.deepEqual(await stats(u),[2,0,true,0,1,0,1,0]);
 await time(u,'05T09:00');await go(u,quick);await answer(u,'-5',true);await handIn(u);
 assert.deepEqual(await stats(u),[2,1,false,0,1,0,1,0]);
 await go(u,'quiz');await u.selectOption('#qz-strategy','weak');assert.equal(await u.isDisabled('#qz-start'),true);
 assert.deepEqual((await backup(u)).tables.attempts,originalRows);
 pass('duplicate import, reload, actual independent correction then delayed check, no original attempts lost');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
test().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
