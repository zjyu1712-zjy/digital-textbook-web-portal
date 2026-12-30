/* Real offline navigation. The authored five-subject sample is opened in clean, isolated contexts. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [subjects,out]=process.argv.slice(2).map(f=>path.resolve(f));
fs.mkdirSync(out,{recursive:true});
const sha256=createHash('sha256').update(fs.readFileSync(subjects)).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],
 inputHashes:{subjects:sha256},sha256};
const pass=name=>report.checks.push({name,status:'pass'});
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending&&!DTHQuiz.dirty()&&!DTHPlan.dirty()&&!DTHPractice.dirty());
const go=async(p,r)=>{await p.evaluate(r=>DTH.go(r),r);await ready(p)};
const time=(p,d,t)=>p.clock.setFixedTime(new Date('2026-05-0'+d+'T'+t+':00+08:00'));
let b;
async function page(width,shared){
 const ctx=shared||await b.newContext({timezoneId:'Asia/Shanghai',offline:true,viewport:{width,height:850}});
 const p=await ctx.newPage();p.setDefaultTimeout(7000);
 p.on('pageerror',e=>report.errors.push(e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await time(p,1,'08:00');
 await p.goto(pathToFileURL(subjects).href+'#home');await ready(p);return p;
}
async function answer(p,mean,median){
 const input={before_mean:'10',before_median:'9',after_mean:mean,after_median:median};
 for(const [id,value] of Object.entries(input))if(value)await p.fill('[data-field="'+id+'"]',value);
 await ready(p);
}
async function runTest(p,day,when,mean,median){
 await time(p,day,when);await go(p,'quiz/quick/q-statistics');
 await p.waitForSelector('[data-field=after_mean]');await answer(p,mean,median);
 assert.equal(await p.locator('[data-first-check],[data-feedback-field],[data-full-solution]').count(),0);
 await p.click('#qz-finish');await p.click('#qz-submit');
 await p.waitForSelector('#qz-review');await ready(p);
}
const backup=p=>p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
async function status(p){
 return p.evaluate(async()=>{
  const {attempts,events}=await DTH.db.notebookData();
  const f=DTHQuiz.tags(DTH.course,attempts,events,null,undefined,await DTH.db.list('drafts')).get('q-statistics');
  const results=DTHQuiz.results(DTH.course,events);
  return {modes:[...f.tests.values()].map(x=>x.mode),retained:!!f.retained,
   days:f.interval.days,recent:f.recent,correct:results.filter(r=>r.status==='correct').length};
 });
}
async function shot(p,key){
 await p.locator('#qz-review').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
 await p.evaluate(()=>scrollBy(0,-80));
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const target=path.join(out,key+'.png');
 await p.screenshot({path:target,animations:'disabled'});report.screenshots.push(target);
}
async function checks(){
 const p=await page(320);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 await runTest(p,1,'08:00','10','');
 const area=p.locator('#qz-review'),full=area.locator('[data-full-solution]');
 const hint=area.locator('[data-first-check=after_mean]');
 const clue=area.locator('[data-feedback-field=after_mean]');
 assert.ok(await hint.isVisible());
 assert.equal(await clue.evaluate(e=>e.open),false);
 assert.match(await area.innerText(),/更正后.*中位数.*未填/);
 const hidden=/中位数为\s*7|中间两项变成|7\.5|易错点/;
 assert.doesNotMatch(await area.innerText(),hidden);
 await clue.locator('summary').click();
 assert.ok(await clue.locator('.why-check').isVisible());
 assert.doesNotMatch(await area.innerText(),hidden);
 await shot(p,'hint-320');pass('mean hint and explanation keep missing median, shared calculations and solution notes hidden');
 await full.locator(':scope > summary').click();
 assert.match(await full.innerText(),/中位数为\s*7/);assert.match(await area.innerText(),/7\.5/);
 await full.locator('.part-sources summary').click();
 await full.locator('[data-solution-block]').nth(1).click();
 assert.equal(await full.locator('.solution-focus').count(),1);
 await ready(p);pass('opening complete analysis restores all results and the exact source jump');
 await go(p,'home');
 const observer=await page(320,p.context());
 for(const d of [2,3]){
  await time(observer,d,'08:10');await go(observer,'question/q-statistics');
  await observer.click('#show-answer');await observer.waitForSelector('.answer-content');await ready(observer);
  await go(observer,'home');await runTest(p,d,'08:11','7.5','7');
  assert.ok(await area.locator('[data-recent-view]').isVisible());
  await go(p,'home');
 }
 await observer.close();
 const expect={modes:['recent','recent'],days:0,recent:true,correct:2,retained:false};
 assert.deepEqual(await status(p),expect);
 await p.reload();await ready(p);assert.deepEqual(await status(p),expect);
 pass('two cross-tab views one minute before a new test keep both grades but grant no delayed credit');
 const copy=await backup(p),u=await page(1240);
 await time(u,4,'08:00');
 for(const first of [true,false])assert.equal(!!(await u.evaluate(d=>DTH.db.importBackup(d),copy)).added,first);
 assert.deepEqual(await status(u),expect);
 await go(u,'library/mastery');
 const row=u.locator('[data-mastery-id="s-statistics"]');
 await row.locator('summary').first().click();assert.match(await row.innerText(),/刚看后答对/);
 pass('duplicate import in a new context preserves recent evidence and mastery display');
 await runTest(u,4,'09:00','7.5','7');
 assert.equal((await status(u)).days,1);
 await runTest(u,5,'09:00','7.5','7');
 assert.equal((await status(u)).retained,true);
 await shot(u,'independent-1240');
 pass('two genuine delayed correct tests restore retention without deleting earlier records');
 await p.context().close();await u.context().close();
}
(async()=>{
 try{
  b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  report.browserVersion=b.version();await checks();
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
 }catch(e){report.errors.push(e.stack);report.status='fail';process.exitCode=1}
 finally{await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report)}
})();
