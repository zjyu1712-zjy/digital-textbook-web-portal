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
async function verify(p,retained){
 await go(p,'library/mastery');await p.click(point+' summary');
 const data=await p.evaluate(async()=> (await DTHMastery.rows({D:DTH,course:DTH.course})).find(r=>r.id==='math-area').dimensions);
 assert.equal(data.retained,retained?1:0);assert.equal(data.unconfirmed,retained?0:1);
 await go(p,'quiz');await p.selectOption('#qz-strategy','weak');
 assert.equal(await p.isDisabled('#qz-start'),retained);
 await go(p,'today');assert.equal(await p.locator(due).count(),retained?0:1);
}
async function run(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 const p=await page(320);report.browser=await p.evaluate(()=>navigator.userAgent);report.browserVersion=b.version();
 await go(p,'question/q-math');await answer(p,'0');
 await time(p,'02T23:59');await go(p,'quiz/quick/q-math');await answer(p,'-5',true);await handIn(p);
 const base=await backup(p);
 await time(p,'03T08:00');await go(p,'quiz/quick/q-math');await answer(p,'-5',true);
 await p.reload();await ready(p);await time(p,'03T12:00');await handIn(p);
 await verify(p,false);await shot(p,'quiz-pending');pass('early quiz edits survive reload and delayed hand-in remains pending');
 const t=await page(1240);await time(t,'03T07:00');
 assert.ok((await t.evaluate(v=>DTH.db.importBackup(v),base)).added);
 await go(t,'question/q-math');await time(t,'03T08:00');
 await t.fill('[data-field="det"]','-5');await ready(t);
 await t.reload();await ready(t);await time(t,'03T12:00');await answer(t,'-5');
 const copy=await backup(t),timing=copy.tables.attempts.find(a=>a.submittedAt.startsWith('2026-05-03')).responseTiming;
 assert.deepEqual(timing.parts.map(p=>p.firstBeforeMs),[0,14400000,0]);
 await verify(t,false);pass('first ordinary edit is local to a part, including after reload');
 const u=await page(320);await time(u,'03T12:01');
 for(const [i,v] of [copy,copy].entries())assert.equal(!!(await u.evaluate(x=>DTH.db.importBackup(x),v)).added,!i);
 await verify(u,false);
 const broken=structuredClone(copy);broken.tables.attempts.find(a=>a.submittedAt.startsWith('2026-05-03')).responseTiming.parts[0].lastBeforeMs=-1;
 await assert.rejects(u.evaluate(v=>DTH.db.importBackup(v),broken));
 assert.deepEqual((await backup(u)).tables.attempts,copy.tables.attempts);
 pass('timing round trip, duplicate import and rejection of malformed timing');
 await u.click(due);await u.waitForSelector('#qz-fields');await answer(u,'-5',true);await handIn(u);await verify(u,true);
 await time(u,'03T12:00');await verify(u,false);
 assert.match(await u.innerText('#day-plan'),/核对设备日期/);
 await time(u,'03T12:02');await verify(u,true);
 pass('device clock rollback quarantines future quiz without deleting it');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
