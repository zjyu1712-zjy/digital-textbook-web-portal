/* Real file:// migration from the released 2.4 general sample. No shared browser profile. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,old,out]=process.argv.slice(2).map(x=>path.resolve(x));
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,checks:[],errors:[],remoteRequests:[],screenshots:[],inputHashes:{}};
for(const [k,f] of Object.entries({book,old}))report.inputHashes[k]=crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const pass=name=>report.checks.push({name,status:'pass'});
const saved=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending&&!DTHRecall.dirty()&&!DTH.activeStore.dirty()&&!window.DTHPlan?.dirty());
async function go(p,r){await p.evaluate(r=>DTH.go(r),r);await saved(p)}
async function shot(p,n){
 await p.evaluate(()=>scrollTo(0,0));
 const file=path.join(out,n+'.png');await p.screenshot({path:file,animations:'disabled',fullPage:true});report.screenshots.push(file);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),n);
}
const backup=p=>p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
let browser;
async function page(file,date,width=1250){
 const c=await browser.newContext({offline:true,timezoneId:'Asia/Shanghai',viewport:{width,height:870}});
 const p=await c.newPage();p.setDefaultTimeout(6000);
 p.on('pageerror',e=>report.errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.clock.setFixedTime(new Date(date+'T02:00:00Z'));
 await p.goto(pathToFileURL(file).href+'#home');await saved(p);return p;
}
const day=(p,date)=>p.clock.setFixedTime(new Date(date+'T02:00:00Z'));
async function click(p,sel){await p.click(sel);await saved(p)}
async function rate(p,index){
 await p.fill('#rc-input','要核对批次和标本代号');await click(p,'#rc-submit');
 await click(p,'[data-rc-rate="'+index+'"]');
}
const link='.day-list a[href="#recall/ch1/k1/!new"]';
async function run(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});report.browserVersion=browser.version();
 const f=path.join(out,'same-book.html');fs.copyFileSync(old,f);
 let p=await page(f,'2026-03-01');
 report.browser=await p.evaluate(()=>navigator.userAgent);
 assert.match(report.browser,/Mozilla\/.*(?:Chrome|Chromium)\//);
 const previous=await p.evaluate(()=>DTH.course.version);assert.ok(['2.4.0','2.5.0','2.6.0','2.7.0','2.8.0','2.9.0','3.0.0','3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(previous));
 await go(p,'recall/ch1/k1');await rate(p,0);
 await go(p,'question/q-mean');await p.fill('[data-field]','777');await saved(p);
 const legacy=await backup(p);assert.ok(legacy.tables.events.some(r=>r.action==='rate'));
 const oldContext=p.context();await p.close();fs.copyFileSync(book,f);p=await oldContext.newPage();p.setDefaultTimeout(6500);
 p.on('pageerror',e=>report.errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await day(p,'2026-03-02');await p.goto(pathToFileURL(f).href+'#home');await saved(p);
 assert.equal(await p.evaluate(()=>DTH.course.version),'3.7.0');
 await p.click('.plan-entry a[href="#today"]');await p.waitForSelector('#day-plan');
 assert.match(await p.textContent('#day-more-undo'),/2026-03-04/);
 assert.equal(await p.locator(link).count(),0);
 assert.match(await p.innerText('.day-list'),/未提交草稿/);
 pass(previous+'-same-path-recall-and-question-draft-without-synthetic-submission');
 await p.click('#day-more-undo summary');await click(p,'#day-more-undo button');
 await p.click(link);await p.waitForSelector('#rc-input');await rate(p,0);await go(p,'today');
 assert.equal(await p.locator(link).count(),0);
 assert.match(await p.textContent('#day-more-undo'),/2026-03-04/);
 await p.reload();await saved(p);await p.waitForSelector('#day-plan');
 assert.match(await p.textContent('#day-more-undo'),/2026-03-04/);
 pass('early-today-action-keeps-original-due-and-stops-after-review');
 await day(p,'2026-03-04');await go(p,'today');assert.equal(await p.locator(link).count(),1);
 await p.click(link);await p.waitForSelector('#rc-input');
 assert.equal(await p.inputValue('#rc-input'),'');assert.equal(await p.locator('#rc-check').count(),0);
 await p.fill('#rc-input','未提交回忆');await saved(p);await go(p,'home');await go(p,'today');
 await p.click(link);await p.waitForSelector('#rc-input');assert.equal(await p.inputValue('#rc-input'),'未提交回忆');
 await rate(p,0);await p.click('.plan-back a');await p.waitForSelector('#day-plan');
 assert.match(await p.textContent('#day-more-undo'),/2026-03-11/);assert.equal(await p.locator(link).count(),0);
 pass('cross-day-blind-retest-and-return-with-unfinished-draft');
 await click(p,'[data-min="10"]');assert.equal(await p.getAttribute('[data-min="10"]','aria-pressed'),'true');
 await day(p,'2026-03-11');await go(p,'today');await p.click(link);await p.waitForSelector('#rc-input');
 await click(p,'#rc-hint');await rate(p,0);await go(p,'today');
 assert.match(await p.textContent('#day-more-undo'),/2026-03-12/);
 pass('actual-hint-overrides-full-rating');
 await day(p,'2026-03-12');await go(p,'today');await shot(p,'desktop');
 const item=p.locator('.day-list li:has(a[href="#recall/ch1/k1/!new"])');
 await item.locator('summary').click();await item.getByText('明天再学',{exact:true}).click();await saved(p);
 assert.equal(await p.locator(link).count(),0);
 await p.reload();await saved(p);assert.match(await p.textContent('#day-more-resume'),/2026-03-13/);
 await day(p,'2026-03-13');await go(p,'today');
 await item.locator('summary').click();await item.getByText('暂停',{exact:true}).click();await saved(p);
 await day(p,'2026-04-27');await go(p,'today');assert.equal(await p.locator(link).count(),0);
 await p.click('#day-more-resume summary');await click(p,'#day-more-resume button');
 assert.equal(await p.locator(link).count(),1);
 pass('postpone-reload-pause-resume-after-long-absence');
 await p.click('#day-config summary');await p.fill('[name=minutes]','25');await p.fill('[name=exam]','2026-04-29');
 await p.selectOption('[name=focus]','practice');await p.check('[name=chapter][value=ch1]');
 await click(p,'#day-config button');assert.match(await p.innerText('.day-head'),/距考试 2 天/);
 assert.doesNotMatch(await p.innerText('.day-list'),/求平均值/);
 await p.setViewportSize({width:320,height:800});await p.click('#day-report summary');await shot(p,'narrow');
 pass('exam-study-scope-budget-and-320px-report');
 const v=await backup(p);
 assert.equal(v.tables.attempts.length,0);
 assert.equal(v.tables.drafts.find(d=>d.questionId==='q-mean').answers.mean,'777');
 for(const r of legacy.tables.events)assert.deepEqual(v.tables.events.find(e=>r.id===e.id),r);
 const q=await page(book,'2026-04-27');
 const initial=await q.evaluate(v=>DTH.db.importBackup(v),v);assert.ok(initial.added>0);
 const duplicate=await q.evaluate(v=>DTH.db.importBackup(v),v);assert.equal(duplicate.added,0);
 const before=(await backup(q)).tables.events;
 assert.deepEqual(before,v.tables.events);
 await go(q,'today');assert.match(await q.innerText('.day-head'),/距考试 2 天/);
 pass('fresh-profile-complete-backup-duplicate-identical-plan-and-training');
 for(const mode of ['id','scope','prefix']){
  const bad=structuredClone(v),row=bad.tables.events.find(e=>e.type==='plan-v1'&&e.action==='config');
  if(mode==='id')row.config.minutes=19;else if(mode==='scope')row.courseId='other';else row.type='unrelated';
  await assert.rejects(q.evaluate(v=>DTH.db.importBackup(v),bad));
 }
 assert.deepEqual((await backup(q)).tables.events,before);
 pass('backup-conflicts-blocked-without-loss');
 await day(q,'2026-02-01');await go(q,'today');assert.match(await q.innerText('#day-plan'),/核对设备日期/);
 assert.deepEqual((await backup(q)).tables.events,before);
 pass('rewound-clock-never-removes-history');
 await day(q,'2026-04-28');await go(q,'today');await q.evaluate(()=>{DTH.db.transaction=async()=>{throw new DOMException('容量不足','QuotaExceededError')}});
 await click(q,'[data-min="60"]');assert.match(await q.innerText('#notice'),/更新失败/);
 assert.deepEqual((await backup(q)).tables.events,before);
 pass('quota-does-not-announce-save');
 await p.context().close();await q.context().close();
 const clean=await page(book,'2026-05-01');
 await go(clean,'today');await click(clean,'[data-min="10"]');
 assert.equal(await clean.getAttribute('.day-open','href'),'#focus/ch1/k1');
 await clean.click('a.day-start');await clean.waitForSelector('[data-mark="read"]');
 await clean.reload();await saved(clean);await clean.waitForSelector('.plan-back');
 await click(clean,'[data-mark="read"]');await clean.click('.plan-back a');await clean.waitForSelector('#day-plan');
 assert.match(await clean.innerText('.day-banner'),/已完成 1 项，约 8 分钟/);
 assert.equal(await clean.locator('.day-open').count(),1);
 pass('day-reading-budget-survives-reload-and-explicit-read');
 await click(clean,'[data-min="60"]');
 await go(clean,'quiz/quick/q-mean');await clean.fill('[data-field]','1000');await saved(clean);
 await clean.click('#qz-finish');await clean.click('#qz-submit');await clean.waitForSelector('#qz-review');
 await go(clean,'today');assert.equal(await clean.locator('a[href="#quiz/quick/q-mean"]').count(),0);
 assert.match(await clean.textContent('#day-more-undo'),/2026-05-04/);
 await day(clean,'2026-05-04');await go(clean,'today');
 assert.ok(await clean.locator('.day-list a[href="#quiz/quick/q-mean"]').count());
 pass('independent-test-feeds-due-queue-without-original-attempt');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.status='fail';report.errors.push(e.stack);console.error(e.stack);process.exitCode=1})
 .finally(async()=>{await browser?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length)});
