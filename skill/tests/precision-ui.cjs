/* 2.4 · The reader controls self-assessment. Exercises provide independently verifiable evidence. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [subjects,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Usage: node tests/precision-ui.cjs demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],
 inputHashes:{subjects:hash(subjects)},visualReview:'Inspect screenshots separately.'};
const pass=name=>report.checks.push({name,status:'pass'});
const row=id=>'[data-mastery-id="'+id+'"]',mark=id=>'[data-mastery-mark="'+id+'"]',filter=id=>'[data-mastery-filter="'+id+'"]';
let browser;
async function ready(p,route){
 await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),route);
}
async function go(p,route){await p.evaluate(r=>DTH.go(r),route);await ready(p,route)}
async function open(file){
 const context=await browser.newContext({offline:true,viewport:{width:1230,height:890}});
 const p=await context.newPage();p.setDefaultTimeout(8500);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href);await ready(p);
 assert.equal(await p.evaluate(()=>DTH.db?.writable),true);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 return p;
}
async function mastery(p){
 await go(p,'library');
 await p.click('[data-library-tab="mastery"]');
 await p.waitForSelector('#mastery-filters button');await ready(p);
 await p.selectOption('#mastery-chapter','');await p.click(filter('all'));
}
const get=(p,id)=>p.evaluate(async id=>(await DTHMastery.rows({D:DTH,course:DTH.course})).find(r=>r.id===id),id);
async function submit(p,answers,{view=false}={}){
 for(const [field,value] of Object.entries(answers))await p.fill('[data-field="'+field+'"]',value);
 if(view)await p.click('#show-answer');
 await p.click('#answer-form [type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').innerText.includes('已提交'));await ready(p);
}

async function precision(){
 const p=await open(subjects),target='question/q-math',point='math-vector',other='math-area';
 await go(p,target);
 assert.equal(await p.locator('#practice').evaluate(e=>e.open),false);
 await submit(p,{t:'1.5',det:'-5',area:'-5'});
 const a=await get(p,point),b=await get(p,other);
 assert.deepEqual([a.correct,b.errors,a.errors,b.correct],[1,1,0,0]);
 assert.deepEqual(b.details[0].parts.map(x=>x.status),['correct','incorrect']);
 assert.match(a.details[0].support,/未用提示/);
 assert.equal((await get(p,'s-math')).errors,1);
 pass('different-parts-in-one-submission-only-affect-mapped-points');
 await p.click('#practice summary');await p.click('[data-pr-tab=steps]');
 await p.fill('[data-pr-input]','1.5');await p.click('[data-pr=hint]');
 await p.locator('.pr-hint').first().waitFor();await p.click('[data-pr=verify]');
 await p.locator('.pr-result[data-status=correct]').waitFor();await ready(p);
 const check=await get(p,point);
 assert.equal(check.attempts,1);
 assert.equal(check.details[0].practice[0].status,'correct');assert.match(check.details[0].practice[0].assistance,/用过提示/);
 assert.equal((await get(p,other)).details[0].practice.length,0);
 assert.equal(check.details[0].support,a.details[0].support);
 pass('step-after-submission-does-not-rewrite-old-grade-or-inflate-count');
 await p.click('[data-pr=next]');await p.click('[data-pr=reveal]');await p.locator('.pr-result').waitFor();await ready(p);
 assert.equal((await get(p,other)).details[0].practice.length,0);
 pass('looking-at-a-solution-is-not-a-graded-attempt');
 await mastery(p);
 await p.click(row(other)+' summary');
 const line=await p.innerText(row(other));
 assert.match(line,/几何面积 答错/);assert.match(line,/方向与大小 答对/);assert.match(line,/非官方/);
 assert.doesNotMatch(line,/共线条件 答错/);
 await p.setViewportSize({width:360,height:790});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const shot=path.join(out,'parts.png');await p.locator(row(other)).screenshot({path:shot});report.screenshots.push(shot);
 pass('mobile-evidence-label-and-no-overflow');
 await go(p,target);await p.fill('[data-field=area]','5');
 await p.click('#practice summary');await p.click('[data-pr-tab=hint]');await p.click('[data-pr=hint]');
 await p.locator('.pr-hint').first().waitFor();await p.click('#practice summary');
 await submit(p,{t:'1.5',det:'-5',area:'5'});
 const latest=await get(p,other);
 assert.equal(latest.attempts,2);assert.equal(latest.correct,1);
 assert.equal(latest.details[0].support,'提示');
 pass('assisted-second-attempt-distinct-from-first');
 const old=await p.evaluate(async()=>{
  const D=DTH,course=structuredClone(D.course);course.activeVersions['q-math']='revised';
  const events=await D.db.list('events'),attempts=await D.db.list('attempts');
  for(const a of attempts)delete a.trainingTracking;
  const rows=await DTHMastery.rows({course,D:{activeStore:D.activeStore,db:{list:async t=>t==='attempts'?attempts:t==='events'?events.filter(e=>e.key?.kind==='steps'):[]}}});
  return rows.find(x=>x.id==='math-vector').details[0];
 });
 assert.equal(old.practice.length,0);assert.match(old.support,/旧记录/);
 pass('unmatched-version-retained-outside-current-practice-and-no-false-credit-for-legacy');
 const backup=await p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
 const fresh=await open(subjects);
 await fresh.evaluate(async b=>{await DTH.db.importBackup(b);await DTH.db.importBackup(b)},backup);
 await fresh.reload();await ready(fresh);
 assert.deepEqual(await get(fresh,other),latest);
 assert.deepEqual((await get(fresh,point)).details[0].practice,check.details[0].practice);
 await go(fresh,'history/q-math');await fresh.click('.active-log summary');
 assert.match(await fresh.innerText('.active-log'),/分步练习/);
 assert.equal(await fresh.locator('.history-card').count(),2);
 const history=await fresh.locator('.history-card').allInnerTexts();
 assert.match(history[0],/用过原题提示/);
 assert.match(history[1],/本次未用提示或分步辅助/);
 pass('duplicate-backup-restores-training-and-original-history-separately');
 await fresh.context().close();await p.context().close();
}
(async()=>{
 try{
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  report.version=browser.version();
  await precision();
  assert.deepEqual(report.remoteRequests,[]);assert.deepEqual(report.errors,[]);
  pass('no-remote-requests-or-page-errors');report.status='pass';
 }catch(e){
  report.status='fail';report.checks.push({name:'precision',status:'fail',detail:e.stack});console.error(e.stack);process.exitCode=1;
 }finally{
  await browser?.close();
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:report.status,checks:report.checks.length}));
 }
})();
