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
 const source=await page(1240);
 report.browser=await source.evaluate(()=>navigator.userAgent);report.browserVersion=b.version();
 await go(source,original);await answer(source,'-5',true);
 const raw=await backup(source);assert.equal(raw.tables.drafts.length,1);
 for(const old of [true,false]){
  // Only the answer revision changed. The synthetic older draft has no view
  // history. The explicit view below belongs to the *displayed* revision.
  const copy=structuredClone(raw), seed=copy.tables.drafts[0];
  if(old)seed.answerVersion='older-synthetic';
  const c=await page(1240);
  await c.evaluate(v=>DTH.db.importBackup(v),copy);
  const draft=await page(1240,c.context());
  await time(c,'02T08:00');await go(c,quick);await answer(c,'-5',true);
  await time(c,'02T09:00');await go(draft,original);await draft.click('#show-answer');
  await draft.waitForSelector('.answer-content');await ready(draft);
  await time(c,'02T11:00');await handIn(c);
  const one=await evidence(c),d=(await backup(c)).tables.drafts.find(x=>x.id===seed.id);
  const v=one.views.find(x=>x.source==='draft'&&x.draftId===seed.id);
  assert.ok(v&&d.viewedAnswer);assert.equal(v.answerVersion,raw.tables.drafts[0].answerVersion);
  assert.deepEqual(one.modes,['assisted']);assert.equal(one.area,0);
  assert.equal(d.answerVersion,seed.answerVersion);assert.equal(d.viewedAnswerVersion,v.answerVersion);
  if(old){
   await shot(c,'resumed-draft');
   await c.reload();await ready(c);assert.deepEqual((await evidence(c)).modes,['assisted']);
   const restored=await restore(c,320);await restored.context().close();
   pass('old draft view survives reload and repeated import prior to draft submission');
  }
  await time(c,'02T12:00');await submit(draft);
  const two=await evidence(c);
  assert.deepEqual(two.modes,one.modes);assert.equal(two.area,0);
  const final=await backup(c);
  assert.equal(final.tables.attempts[0].viewedAnswerVersion,v.answerVersion);
  assert.equal(final.tables.attempts[0].judgment.status,'correct');
  if(old){
   const restored=await restore(c,320);
   const bad=structuredClone(final);
   bad.tables.attempts[0].viewedAnswerVersion={};
   assert.equal(await restored.evaluate(async v=>{try{await DTH.db.importBackup(v);return false}catch{return true}},bad),true);
   assert.deepEqual((await evidence(restored)).modes,one.modes);
   await restored.context().close();
  }
  pass((old?'resumed older':'same-version')+' draft does not change the overlapping test on later submission');
  await c.context().close();
 }
 await source.setViewportSize({width:320,height:850});
 await source.fill('[data-field="t"]','-1.5');
 await source.fill('[data-field="det"]','5');await ready(source);
 await submit(source);assert.equal(await source.locator('#answer-slot .why-guide').count(),0);
 await source.click('#show-answer');await source.waitForSelector('.answer-content');await ready(source);
 const hints=source.locator('#answer-slot .why-step');
 assert.equal(await hints.count(),2);
 assert.deepEqual(await hints.evaluateAll(l=>l.map(d=>[d.dataset.feedbackPart,d.open])),[['a',true],['b',false]]);
 const hint=hints.nth(1);await hint.locator('summary').click();
 assert.match(await hint.innerText(),/2 × \(−1\) − 3 = −5/);
 assert.doesNotMatch(await hint.innerText(),/3t|从 2 拖到/);
 assert.equal(await source.locator('#answer-slot .katex-error').count(),0);
 await shot(source,'two-local-cues');
 pass('two incorrect parts are sorted and the determinant cue uses the actual matrix before another example');
 await hint.locator('a[data-feedback-demo]').click();await source.waitForSelector('#back-question');await ready(source);
 assert.equal(route(source),'focus/math/s-math');
 assert.ok(await source.evaluate(()=>{
  const el=document.activeElement,b=el.getBoundingClientRect();
  return el.matches('.experiment input[type=range]')&&b.top>=0&&b.bottom<innerHeight;
 }));
 await source.keyboard.press('ArrowRight');
 await source.click('#back-question');await source.waitForSelector('#answer-form');await ready(source);
 assert.equal(route(source),original);
 const records=await backup(source);
 assert.equal(records.tables.attempts.length,1);
 assert.deepEqual(records.tables.attempts[0].userAnswer,{t:'-1.5',det:'5',area:'5'});
 pass('another example opens an operable control and returns to the original without regrading');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
test().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
