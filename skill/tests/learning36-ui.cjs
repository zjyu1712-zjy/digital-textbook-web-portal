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
async function paper(p,d,mean,median){
 await time(p,d,'08:00');await go(p,'quiz/quick/q-statistics');await p.waitForSelector('[data-field=after_mean]');
 await time(p,d,'08:02');await answer(p,mean,median);
 assert.equal(await p.locator('[data-feedback-part],[data-feedback-check]').count(),0);
 await time(p,d,'08:03');await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p);
}
async function state(p){
 return p.evaluate(async()=>{
  const {attempts,events}=await DTH.db.notebookData();
  const f=DTHQuiz.tags(DTH.course,attempts,events,null,undefined,await DTH.db.list('drafts')).get('q-statistics');
  const a=f.parts.get('a'),b=f.parts.get('b');
  return {retained:f.retained,pending:b.unconfirmed,other:a.interval.days,tests:f.tests.size,
   wrong:f.mistakeCount,recorded:events.filter(e=>e.type==='quiz-v1'&&e.action==='finish').length};
 });
}
async function shot(p,loc,name){
 await loc.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const target=path.join(out,name+'.png');
 await p.screenshot({path:target,animations:'disabled'});report.screenshots.push(target);
}
async function checks(){
 const p=await page(390);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 await paper(p,1,'10','7');await paper(p,2,'7.5','7');await paper(p,3,'7.5','7');
 const previous=await state(p);assert.equal(previous.retained,true);
 await paper(p,4,'10','');
 const partial=await state(p);
 assert.deepEqual(partial,{retained:false,pending:true,other:previous.other,tests:3,wrong:2,recorded:4});
 assert.match(await p.locator('#qz-review h3').innerText(),/未判分/);
 assert.equal(await p.locator('[data-feedback-field=after_mean]').count(),1);
 assert.equal(await p.locator('[data-feedback-field=after_median]').count(),0);
 assert.match(await p.locator('[data-feedback-incomplete]').innerText(),/中位数.*未填/);
 await p.locator('[data-feedback-field=after_mean]>summary').click();
 await shot(p,p.locator('[data-feedback-field=after_mean]'),'partial-390');
 await p.reload();await ready(p);assert.deepEqual(await state(p),partial);
 pass('a confirmed wrong mean resets only its own part after a blank median, even after reload');
 const backup=await p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
 const restored=await page(1240);await time(restored,5,'08:00');
 for(const first of [true,false])assert.equal(!!(await restored.evaluate(d=>DTH.db.importBackup(d),backup)).added,first);
 assert.deepEqual(await state(restored),partial);
 const task=await restored.evaluate(async()=>{
  const ctx={D:DTH,course:DTH.course,store:DTH.activeStore};
  return DTHPlan.agenda(await DTHPlan.collect(ctx,'2026-05-05')).eligible.find(t=>t.route==='quiz/quick/q-statistics');
 });
 assert.match(task.why,/更正后/);assert.ok(task.due<='2026-05-05');
 await go(restored,'today');assert.match(await restored.locator('main').innerText(),/复测|复习/);
 pass('duplicate import replays one error and restores its next-day review task');
 await paper(p,5,'10','6');
 const check=p.locator('[data-feedback-check]');
 assert.equal(await p.locator('[data-feedback-part=b]').count(),1);
 assert.equal(await check.count(),1);await check.locator('summary').click();
 assert.match(await check.innerText(),/把更正后的四个数重新排序，再找中间两项求平均/);
 assert.doesNotMatch(await check.innerText(),/9 分钟使用了/);
 await shot(p,check,'field-check-390');
 pass('the unmatched median gets its own self-check alongside feedback for a known wrong mean');
 await paper(restored,6,'10','9');
 assert.equal(await restored.locator('[data-feedback-part=b]').count(),2);
 assert.equal(await restored.locator('[data-feedback-check]').count(),0);
 await shot(restored,restored.locator('[data-feedback-field=after_mean]'),'two-fields-1240');
 pass('two matches in the same part each retain their own field cue');
 await time(p,6,'11:00');await go(p,'question/q-statistics');await answer(p,'10','');
 await p.click('#answer-form [type=submit]');await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('未提交'));
 await ready(p);assert.equal(await p.locator('[data-feedback-part]').count(),0);
 await p.reload();await ready(p);assert.equal(await p.inputValue('[data-field=after_mean]'),'10');
 assert.equal(await p.inputValue('[data-field=after_median]'),'');
 assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 pass('an ordinary incomplete submission remains an editable draft after reload');
 await p.fill('[data-field=after_median]','6');await ready(p);
 await p.click('#answer-form [type=submit]');await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
 await p.click('#show-answer');await p.waitForSelector('.answer-content');await ready(p);
 assert.equal(await p.locator('#answer-slot [data-feedback-field=after_mean]').count(),1);
 assert.equal(await p.locator('#answer-slot [data-check-field=after_median]').count(),1);
 for(const [route,root] of [['history/q-statistics','.history-card'],['mistakes','.mistake-card']]){
  // The mistake group also nests every historical attempt. Inspect the
  // group's own solution independently from the already tested history card.
  await go(p,route);
  const panel=p.locator(root+'>details[data-review-attempt]');
  assert.equal(await panel.count(),1);await panel.locator('>summary').click();
  assert.equal(await panel.locator('[data-feedback-field=after_mean]').count(),1);
  assert.equal(await panel.locator('[data-check-field=after_median]').count(),1);
 }
 pass('original solution, history and mistake notebook retain both types of help');
 await p.context().close();await restored.context().close();

 // A timed-out tab can be reopened after newer tests have already settled.
 const timer=await page(390);
 await go(timer,'quiz');await timer.click('#qz-new summary');
 await timer.check('[name=qz-scope][value=statistics]');await timer.fill('#qz-time','10');
 await timer.click('#qz-start');await timer.waitForSelector('[data-field=after_mean]');
 await time(timer,1,'08:02');await answer(timer,'10','7');
 const route=new URL(timer.url()).hash.slice(1),ctx=timer.context();
 await timer.close();
 const later=await page(390,ctx);
 await paper(later,2,'7.5','7');await paper(later,3,'7.5','7');
 await time(later,4,'12:00');await go(later,route);await later.waitForSelector('#qz-review');await ready(later);
 assert.match(await later.locator('#quiz h1').innerText(),/到时交卷/);
 const locked=await state(later);
 assert.equal(locked.tests,3);assert.equal(locked.retained,true);assert.equal(locked.pending,false);
 const times=await later.evaluate(async()=>{
  const events=await DTH.db.list('events');
  const row=DTHQuiz.results(DTH.course,events).find(r=>r.status==='incorrect');
  return [row.at,row.evidenceAt];
 });
 assert.deepEqual(times,['2026-05-04T04:00:00.000Z','2026-05-01T00:10:00.000Z']);
 await later.reload();await ready(later);assert.deepEqual(await state(later),locked);
 pass('a reopened timed error keeps its storage date without erasing subsequent successful retests');
 await ctx.close();
}
(async()=>{
 try{
  b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  report.browserVersion=b.version();await checks();
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
 }catch(e){report.errors.push(e.stack);report.status='fail';process.exitCode=1}
 finally{await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report)}
})();
