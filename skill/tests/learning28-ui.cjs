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
 report.browserVersion=b.version();
 await go(p,'today');await p.click('#day-config > summary');await p.click('#day-overrides summary');
 await p.fill('[name=specialMinutes]','0');await p.fill('[name=reviewHours]','36');
 await p.click('#day-config button');await ready(p);
 assert.match(await p.innerText('.day-banner'),/今天休息/);
 assert.equal(await p.locator('.day-list').count(),0);
 await p.click('#day-week summary');assert.match(await p.innerText('#day-week'),/预计安排 0 \/ 0 分/);
 await shot(p,'rest');await p.reload();await ready(p);
 assert.match(await p.innerText('.day-banner'),/今天休息/);
 const copy=await backup(p),t=await page(subjects);
 assert.ok((await t.evaluate(v=>DTH.db.importBackup(v),copy)).added);
 assert.equal((await t.evaluate(v=>DTH.db.importBackup(v),copy)).added,0);
 await go(t,'today');assert.equal(await t.inputValue('[name=reviewHours]'),'36');
 assert.match(await t.innerText('.day-banner'),/今天休息/);
 pass('rest day and interval survive reload and backup');
 await t.clock.setFixedTime(new Date('2026-04-04T02:00:00Z'));await go(t,'today');
 const first=t.locator('.day-list li').first();
 const title=await first.locator('.day-open').innerText();
 const sum=()=>t.evaluate(()=>[...document.querySelectorAll('#day-week .week-row')].reduce((n,r)=>n+Number(r.textContent.match(/项 · (\d+) 分/)[1]),0));
 const original=await sum();assert.ok(original>0);
 await first.locator('summary').click();await first.getByText('今天跳过',{exact:true}).click();await ready(t);
 assert.equal(await sum(),original);
 assert.ok((await t.textContent('#day-more-undo')).includes(title));
 await shot(t,'skip');pass('skipping today keeps the original workload');
 await t.context().close();await p.context().close();
 p=await page(book);await go(p,'question/q-mean');
 await p.click('#show-answer');await p.waitForSelector('.answer-content');await ready(p);
 await p.fill('[data-field=mean]','1000');await p.click('#answer-form [type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));await ready(p);
 await go(p,'quiz');await p.selectOption('#qz-filter','awaiting');
 assert.match(await p.innerText('#qz-count'),/符合条件 1 题/);
 await p.selectOption('#qz-strategy','weak');assert.match(await p.innerText('#qz-count'),/抽取 1 题/);
 pass('assisted first success is pending without a prior error');
 for(const at of ['2026-04-03T15:59:59Z','2026-04-03T16:00:00Z','2026-04-04T05:00:00Z']){
  await p.clock.setFixedTime(new Date(at));
  await go(p,'quiz/quick/q-mean');await p.fill('[data-field=mean]','1000');await submit(p);
  const dimensions=await p.evaluate(async()=> (await DTHMastery.rows({D:DTH,course:DTH.course})).find(r=>r.id==='k-mean').dimensions);
  assert.equal(dimensions.awaiting,0);
  assert.equal(dimensions.retained,at.endsWith('05:00:00Z')?1:0);
  assert.equal(dimensions.crossDates,at.endsWith('15:59:59Z')?0:1);
 }
 await go(p,'library/mastery');await p.click('[data-mastery-id="k-mean"] summary');
 assert.match(await p.innerText('[data-mastery-id="k-mean"]'),/1 道达到 12 小时间隔/);
 await shot(p,'delayed');pass('calendar boundary distinct from an independent delayed retest');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
