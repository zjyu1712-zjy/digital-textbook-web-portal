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
async function answer(p,det,area='5'){
 for(const [id,v] of Object.entries({t:'1.5',det,area}))if(v)await p.fill('[data-field="'+id+'"]',v);
 await ready(p);
}
async function handIn(p){
 await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p);
}
async function start(p,practice=false,timed=false){
 await go(p,'quiz');
 if(practice)await p.selectOption('#qz-mode','practice');
 await p.click('#qz-new summary');await p.check('[name=qz-scope][value=math]');
 if(timed)await p.fill('#qz-time','10');
 await p.click('#qz-start');await p.waitForSelector('[data-field=det]');await ready(p);
}
async function hint(p,root){
 const el=p.locator(root+' [data-feedback-part=b]').first();
 assert.equal(await el.count(),1);
 if(!await el.evaluate(x=>x.open))await el.locator('summary').click();
 assert.match(await el.innerText(),/2 × \(−1\) − 3 = −5/);
 assert.match(await el.innerText(),/交换两列再算一次/);
 assert.equal(await p.locator('.katex-error').count(),0);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 return el;
}
async function state(p){
 return p.evaluate(async()=>{
  const {attempts,events}=await DTH.db.notebookData();
  const f=DTHQuiz.tags(DTH.course,attempts,events,null,undefined,await DTH.db.list('drafts')).get('q-math');
  return {modes:[...f.tests.values()].map(t=>t.mode),pending:f.unconfirmed,retained:f.retained,count:f.mistakeCount,
   part:f.parts.get('b')?.unconfirmed,other:f.parts.get('c')?.interval?.days};
 });
}
async function checks(){
 const p=await page(390);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 await go(p,'quiz/quick/q-math');await answer(p,'5');
 assert.equal(await p.locator('[data-feedback-part]').count(),0);
 await handIn(p);
 const h=await hint(p,'#qz-review');
 const shot=path.join(out,'quiz-feedback-390.png');
 await h.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
 await p.screenshot({path:shot,animations:'disabled'});report.screenshots.push(shot);
 const run=new URL(p.url()).hash;
 await h.locator('[data-feedback-demo]').click();await p.waitForSelector('#back-question');await ready(p);
 await p.click('#back-question');await p.waitForSelector('#qz-review');await ready(p);
 assert.equal(new URL(p.url()).hash.split('/')[1],run.split('/')[1]);
 await hint(p,'#qz-review');pass('quiz feedback uses the submitted matrix and returns to the same run');
 for(const day of [2,3,4]){
  await time(p,day,'08:00');await go(p,'quiz/quick/q-math');
  await time(p,day,'08:02');await answer(p,day===4?'5':'-5',day===4?'':'5');
  await time(p,day,'08:03');await handIn(p);
  if(day===3)assert.equal((await state(p)).retained,true);
 }
 const result=await state(p);
 assert.equal(result.part,true);assert.equal(result.pending,true);assert.equal(result.count,2);
 assert.equal(result.retained,false);assert.equal(result.other,3);
 await p.reload();await ready(p);assert.deepEqual(await state(p),result);
 pass('confirmed relapse survives reload without resetting the blank sibling');
 const backup=await p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
 const restored=await page(1100);await time(restored,5,'08:00');
 for(const first of [true,false])assert.equal(!!(await restored.evaluate(d=>DTH.db.importBackup(d),backup)).added,first);
 assert.deepEqual(await state(restored),result);
 const review=await restored.evaluate(async()=>{
  const ctx={course:DTH.course,D:DTH,store:DTH.activeStore};
  const rows=await DTHMastery.rows(ctx),plan=await DTHPlan.collect(ctx,'2026-05-05');
  return {area:rows.find(x=>x.id==='math-area').dimensions,vector:rows.find(x=>x.id==='math-vector').dimensions,
   task:plan.all.find(t=>t.route==='quiz/quick/q-math')};
 });
 assert.equal(review.area.retained,0);assert.equal(review.area.unconfirmed,1);
 assert.equal(review.vector.retained,1);assert.equal(review.vector.unconfirmed,0);
 assert.match(review.task.why,/方向与大小/);assert.ok(review.task.due<='2026-05-05');
 await go(restored,'today');assert.match(await restored.locator('main').innerText(),/复测|复习/);
 pass('duplicate import replays the saved failure once and preserves the daily plan');
 await p.context().close();await restored.context().close();
 const practice=await page(1200);await start(practice,true);await answer(practice,'5');
 assert.equal(await practice.locator('[data-feedback-part]').count(),0);
 await practice.click('#qz-check');await practice.waitForSelector('#qz-review');await ready(practice);
 await hint(practice,'#qz-review');pass('practice only shows cues on locked questions');
 await go(practice,'question/q-math');await answer(practice,'5');await practice.click('#answer-form [type=submit]');
 await practice.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
 await practice.click('#show-answer');await practice.waitForSelector('.answer-content');await ready(practice);
 await hint(practice,'#answer-slot');
 for(const [route,root] of [['history/q-math','.history-card'],['mistakes','.mistake-card']]){
  await go(practice,route);await practice.locator(root+' details[data-review-attempt]>summary').first().click();
  await hint(practice,root);
 }
 pass('matching hints in the original question, history and mistake notebook');
 await practice.evaluate(()=>DTH.course.questions.find(q=>q.id==='q-math').answer.version='different');
 await go(practice,'history/q-math');assert.equal(await practice.locator('[data-feedback-part]').count(),0);
 pass('old snapshots never borrow another answer version');
 await practice.context().close();
 const test=await page(390);await start(test,false,true);await time(test,1,'08:02');await answer(test,'-5');
 const link=new URL(test.url()).hash.slice(1);
 const viewer=await page(390,test.context());await test.close();
 await time(viewer,1,'09:30');await go(viewer,'question/q-math');await viewer.click('#show-answer');
 await viewer.waitForSelector('.answer-content');await ready(viewer);
 await time(viewer,1,'12:00');await go(viewer,link);await viewer.waitForSelector('#qz-review');await ready(viewer);
 assert.deepEqual((await state(viewer)).modes,['independent']);
 assert.match(await viewer.locator('#quiz h1').innerText(),/到时交卷/);
 pass('time-limited test reopens after later solution view without late edits');
 await viewer.context().close();
}
(async()=>{
 try{
  b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  report.browserVersion=b.version();await checks();
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
 }catch(e){report.errors.push(e.stack);report.status='fail';process.exitCode=1}
 finally{await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report)}
})();
