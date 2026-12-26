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
 for(const [field,value] of Object.entries({t:'1.5',det,area:'5'}))await p.fill('[data-field="'+field+'"]',value);
 await ready(p);
 if(!quiz){
  await p.click('#answer-form [type=submit]');
  await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
  await ready(p);
 }
}
const point='[data-mastery-id="math-area"]',due='.day-list [href="#quiz/quick/q-math"]';
async function handIn(p){
 await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p);
}
async function stats(p){
 return p.evaluate(async()=>{
  const {attempts,events}=await DTH.db.notebookData();
  const f=DTHQuiz.tags(DTH.course,attempts,events).get('q-math');
  const row=(await DTHMastery.rows({D:DTH,course:DTH.course})).find(r=>r.id==='math-area');
  return [row.attempts,row.dimensions.retained,f.independentCorrection,f.unconfirmed];
 });
}
async function run(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 const p=await page(320);report.browser=await p.evaluate(()=>navigator.userAgent);report.browserVersion=b.version();
 const quick='quiz/quick/q-math';
 await time(p,'03T08:00');await go(p,quick);await answer(p,'-5',true);
 const route=new URL(p.url()).hash.slice(1);
 await time(p,'03T09:00');await go(p,'question/q-math');await answer(p,'0');
 await time(p,'03T11:00');await go(p,route);await p.reload();await ready(p);
 assert.equal(await p.inputValue('[data-field=det]'),'-5');
 await handIn(p);assert.deepEqual(await stats(p),[1,0,false,true]);
 await go(p,'library/mastery');await p.click(point+' summary');
 assert.match(await p.innerText(point),/待独立复测/);
 await shot(p,'overlap');pass('submission from before the error retains grade without claiming correction');
 await time(p,'04T12:00');await go(p,quick);await answer(p,'-5',true);await handIn(p);
 assert.deepEqual(await stats(p),[1,0,true,true]);
 const copy=await backup(p),t=await page(1240);await time(t,'05T12:00');
 for(const i of [0,1])assert.equal(!!(await t.evaluate(v=>DTH.db.importBackup(v),copy)).added,!i);
 await t.reload();await ready(t);assert.deepEqual(await stats(t),[1,0,true,true]);
 await go(t,'quiz');await t.selectOption('#qz-strategy','weak');assert.equal(await t.isDisabled('#qz-start'),false);
 await go(t,'today');await t.click(due);await t.waitForSelector('#qz-fields');
 await answer(t,'-5',true);await handIn(t);assert.deepEqual(await stats(t),[1,1,true,false]);
 pass('after duplicate import only a new delayed attempt earns retention');
 const u=await page(320);await time(u,'04T13:00');await go(u,quick);await answer(u,'-5',true);
 const future=new URL(u.url()).hash.slice(1);
 await time(u,'04T12:00');await go(u,'quiz');
 assert.equal(await u.locator('.qz-resume').count(),0);
 await u.click('.qz-history a');await u.waitForSelector('#qz-fields');
 assert.ok(await u.isDisabled('[data-field=det]'));assert.equal(await u.inputValue('[data-field=det]'),'-5');
 assert.equal(await u.locator('#qz-finish').count(),0);
 await shot(u,'clock');pass('future draft inspectable from history without permitting out-of-order writes');
 await go(u,quick);await u.waitForSelector('#qz-fields');await ready(u);
 const fresh=new URL(u.url()).hash.slice(1);assert.notEqual(fresh,future);assert.equal(await u.inputValue('[data-field=det]'),'');
 await u.fill('[data-field=det]','123');await ready(u);await u.reload();await ready(u);
 await go(u,'today');await u.click(due);await u.waitForSelector('#qz-fields');
 assert.equal(new URL(u.url()).hash.slice(1),fresh);assert.equal(await u.inputValue('[data-field=det]'),'123');
 await time(u,'04T14:00');await go(u,future);assert.equal(await u.inputValue('[data-field=det]'),'-5');
 assert.equal(await u.isDisabled('[data-field=det]'),false);
 assert.equal((await backup(u)).tables.events.filter(r=>r.type==='quiz-v1'&&r.action==='start').length,2);
 pass('quick test starts independently, continued by the daily plan, old draft restored when clock recovers');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
