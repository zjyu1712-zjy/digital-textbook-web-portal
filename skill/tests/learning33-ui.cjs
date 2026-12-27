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
const original='question/q-math',quick='quiz/quick/q-math';
async function submit(p){
 await p.click('#answer-form [type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
 await ready(p);
}
async function handIn(p){
 await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p);
}
const route=p=>new URL(p.url()).hash.slice(1);
async function evidence(p){
 return p.evaluate(async()=>{
  const {attempts,events}=await DTH.db.notebookData(),drafts=await DTH.db.list('drafts');
  const facts=DTHQuiz.tags(DTH.course,attempts,events,null,undefined,drafts).get('q-math');
  const ctx={D:DTH,course:DTH.course,store:DTH.activeStore};
  const row=(await DTHMastery.rows(ctx)).find(r=>r.id==='math-area');
  const {stats}=await DTHPlan.collect(ctx);
  return {original:[stats.independent,stats.helped],area:row.dimensions.retained,
   modes:[...facts.tests.values()].map(t=>t.mode),views:events.filter(v=>v.type==='answer-view-v1').sort((a,b)=>a.at.localeCompare(b.at))};
 });
}
async function restore(from,width){
 const copy=await backup(from),other=await page(width);
 await time(other,'04T08:00');
 for(const i of [0,1])assert.equal(!!(await other.evaluate(v=>DTH.db.importBackup(v),copy)).added,!i);
 await other.reload();await ready(other);
 const recovered=await backup(other);
 assert.deepEqual(recovered.tables.attempts,copy.tables.attempts);
 assert.deepEqual(recovered.tables.drafts,copy.tables.drafts);
 assert.deepEqual(recovered.tables.events.filter(e=>e.type!=='study-time-v1'),copy.tables.events.filter(e=>e.type!=='study-time-v1'));
 assert.deepEqual(await evidence(other),await evidence(from));
 return other;
}
async function test(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 const a=await page(320),old=await page(320,a.context());
 report.browser=await a.evaluate(()=>navigator.userAgent);report.browserVersion=b.version();
 await go(old,quick);await answer(old,'-5',true);await handIn(old);
 const prior=route(old);
 await go(old,'home');await time(a,'02T08:00');await go(a,original);await answer(a,'-5',true);
 await time(a,'02T09:00');await go(old,prior);await old.waitForSelector('#qz-review');
 await time(a,'02T11:00');await submit(a);
 const result=await evidence(a);
 assert.deepEqual(result.original,[0,1]);assert.equal(result.area,0);assert.deepEqual(result.modes,['independent']);
 assert.equal(result.views.length,2);assert.ok(result.views.every(v=>v.source==='quiz'));
 const before=(await backup(a)).tables.attempts[0];
 assert.equal(before.judgment.status,'correct');assert.equal(before.viewedAnswerBeforeSubmission,false);
 await go(a,'history/q-math');assert.match(await a.innerText('.history-card'),/别处查看了/);
 await shot(a,'reopened-test');
 pass('reopening yesterday’s finished test in a second tab removes false independent and delayed credit');
 await old.close();await a.reload();await ready(a);
 const recovered=await restore(a,1240);
 const altered=await backup(a);
 altered.tables.events.find(e=>e.type==='answer-view-v1').index=-1;
 assert.equal(await recovered.evaluate(async v=>{try{await DTH.db.importBackup(v);return false}catch{return true}},altered),true);
 assert.deepEqual((await backup(recovered)).tables.attempts[0],before);
 pass('reload, fresh context and duplicate import preserve both views and the original grade; invalid views rejected');

 const c=await page(1240),draft=await page(1240,c.context());
 await go(draft,original);await draft.click('#show-answer');await draft.waitForSelector('.answer-content');await ready(draft);
 const first=(await backup(c)).tables.drafts[0];
 await go(draft,'home');await time(c,'02T08:00');await go(c,quick);await answer(c,'-5',true);
 await time(c,'02T09:00');await go(draft,original);await draft.click('#show-answer');await draft.waitForSelector('.answer-content');await ready(draft);
 await time(c,'02T11:00');await handIn(c);
 const after=await evidence(c);
 assert.deepEqual(after.modes,['assisted']);assert.match(await c.innerText('#qz-review'),/整题待独立复测/);
 const opens=after.views.filter(v=>v.source==='draft');
 assert.deepEqual(opens.map(v=>v.draftId),[first.id,first.id]);assert.ok(opens[0].at<opens[1].at);
 assert.equal((await backup(c)).tables.drafts[0].viewedAt,first.viewedAt);
 await shot(c,'repeat-draft');
 pass('a second viewing of the same draft during an independent test counts without replacing the first timestamp');
 await draft.close();await go(c,'home');
 const u=await restore(c,320);
 await time(u,'05T08:00');await go(u,quick);await answer(u,'-5',true);await handIn(u);
 assert.deepEqual((await evidence(u)).modes,['assisted','independent']);
 pass('a new independent test after migration retains its own grade without inheriting earlier assistance');
 const d=await page(320);
 await go(d,quick);await answer(d,'-5',true);await handIn(d);
 const firstRun=route(d);
 await go(d,'home');await time(d,'02T08:00');await go(d,original);await answer(d,'-5',true);
 const list=await page(320,d.context());
 await time(d,'02T09:00');await go(list,'quiz');assert.equal(await list.locator('#qz-review').count(),0);
 await time(d,'02T11:00');await submit(d);
 const clean=await evidence(d);
 assert.deepEqual(clean.original,[1,0]);assert.equal(clean.area,1);
 await time(d,'02T12:00');await go(list,firstRun);await list.waitForSelector('#qz-review');
 assert.deepEqual((await evidence(d)).original,[1,0]);
 assert.equal((await evidence(d)).area,1);
 pass('a history list alone and a review after the other submission both preserve independent credit');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
test().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
