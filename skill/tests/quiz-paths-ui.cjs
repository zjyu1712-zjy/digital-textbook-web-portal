/* Exercise authentic file:// builds only, with isolated synthetic learner data. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,prep,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Expected general.html subjects.html preparation.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,checks:[],errors:[],remoteRequests:[],screenshots:[],inputHashes:{}};
for(const [k,f] of Object.entries({book,subjects,prep}))report.inputHashes[k]=crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let browser;
const saved=p=>p.waitForFunction(()=>DTH.ready&&!DTH.pending&&!DTHQuiz.dirty());
const ready=async p=>{await p.waitForSelector('#quiz');await saved(p)};
async function go(p,r){await p.evaluate(r=>DTH.go('quiz'+(r?'/'+r:'')),r);await ready(p)}
async function submit(p){await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await saved(p)}
async function snap(p,key){
 const f=path.join(out,key+'.png');
 await p.screenshot({path:f,animations:'disabled'});report.screenshots.push(f);
}
async function test(name,file,route,fn,width=1050){
 const c=await browser.newContext({offline:true,viewport:{width,height:800}});
 const p=await c.newPage();p.setDefaultTimeout(5200);
 p.on('pageerror',e=>report.errors.push(name+' '+e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 const check={name,status:'fail'};report.checks.push(check);
 try{
  await p.goto(pathToFileURL(file).href+'#quiz'+(route?'/'+route:''));await ready(p);
  report.browser??=await p.evaluate(()=>navigator.userAgent);
  await fn(p);check.status='pass';
 }catch(e){report.errors.push(name+' '+e.stack+' '+(await p.locator('main').innerText()).slice(-200))}
 finally{await c.close()}
}
const summary=p=>p.evaluate(async()=>DTHQuiz.summary(DTH.course,await DTH.db.list('events')));
const results=p=>p.evaluate(async()=>DTHQuiz.results(DTH.course,await DTH.db.list('events')));
async function run(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 await test('six-strategies-preserve-pairs-budget-and-weak-gap',prep,'',async p=>{
  assert.equal(await p.locator('#qz-strategy option').count(),6);
  await p.selectOption('#qz-strategy','weak');
  assert.equal(await p.isDisabled('#qz-start'),true);assert.match(await p.innerText('#qz-count'),/薄弱题/);
  await p.click('#qz-new summary');await p.fill('#qz-size','3');
  await p.selectOption('#qz-strategy','exam');await p.fill('#qz-time','1');
  assert.match(await p.innerText('#qz-count'),/抽取 1 题/);
  await p.fill('#qz-time','0');await p.selectOption('#qz-strategy','balanced');await p.check('#qz-custom');
  await p.waitForFunction(()=>document.querySelector('#qz-count').textContent.includes('总数须为'));
  assert.equal(await p.isDisabled('#qz-start'),true);
  await p.fill('#qz-size','10');
  assert.match(await p.innerText('#qz-count'),/抽取 3 题.*薄弱 0.4.*未答 3.3.*到期 0.2.*综合 0.1/);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await snap(p,'shortage');
  await p.fill('#qz-size','3');await p.selectOption('#qz-strategy','contrast');
  assert.match(await p.innerText('#qz-count'),/抽取 2 题/);await snap(p,'paired');
  await p.click('#qz-start');await p.waitForSelector('#qz-fields');await saved(p);
  const pair=await p.evaluate(async()=>{
   const e=(await DTH.db.list('events')).find(x=>x.type==='quiz-v1'&&x.action==='start');
   return [e.strategy,e.questions.map(q=>q.id).join(',')];
  });
  assert.equal(pair[0],'contrast');assert.ok(['q2,q3','q4,q5'].includes(pair[1]));
  assert.equal(await p.locator('#qz-report,#qz-path,#qz-review,.part-sources').count(),0);
 },360);
 await test('balanced-coverage-and-recent-exclusion',subjects,'',async p=>{
  const groups=[];
  for(const strategy of ['balanced','new']){
   await p.selectOption('#qz-strategy',strategy);await p.click('#qz-new summary');
   await p.fill('#qz-size','2');await p.click('#qz-start');await p.waitForSelector('#qz-fields');await saved(p);
   groups.push(await p.evaluate(async()=>{
    const e=(await DTH.db.list('events')).find(x=>x.type==='quiz-v1'&&x.action==='start'&&location.hash.includes(x.run));
    return e.questions.flatMap(q=>q.chapterIds);
   }));
   await submit(p);await go(p,'');
  }
  assert.equal(new Set(groups.flat()).size,4);
 });
 await test('incorrect-subpart-to-exact-steps-variant-back-and-independent-retest',subjects,'quick/q-math',async p=>{
  for(const [id,v] of Object.entries({t:'1.5',det:'5',area:'5'}))await p.fill('[data-field="'+id+'"]',v);
  await saved(p);await p.reload();await ready(p);
  assert.equal(await p.locator('#qz-report,#qz-path,.part-sources').count(),0);
  await submit(p);await p.click('#qz-report summary');await p.click('[data-qz-index="0"]');
  await p.waitForSelector('#qz-path[open] .qz-diagnosis');
  assert.equal(await p.locator('[data-part-status=incorrect]').count(),1);
  assert.equal(await p.locator('[data-part-status=correct]').count(),2);
  assert.match(await p.innerText('[data-part-status=incorrect]'),/面积与方向/);
  assert.equal(await p.locator('[data-qz-path="steps/collinear"]').count(),0);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await snap(p,'part-route');
  await p.click('[data-qz-path="steps/signed"]');await p.waitForSelector('#practice[open] [data-pr-input]');await saved(p);
  assert.equal(await p.getAttribute('[data-pr=step][aria-pressed=true]','data-index'),'1');
  await p.fill('[data-pr-input]','复测计算符号');await p.click('.pr-back a:first-child');await p.waitForSelector('#qz-path');
  await p.click('#qz-path summary');await p.click('[data-qz-path^="variant/"]');await p.waitForSelector('#practice[open] [data-pr-input]');
  assert.equal(await p.getAttribute('[data-pr-tab=variant]','aria-pressed'),'true');
  await p.click('.pr-back a:last-child');await p.waitForSelector('#qz-finish');await saved(p);
  assert.equal(await p.inputValue('[data-field=t]'),'');
  assert.equal(await p.locator('#qz-path,#qz-report,.part-sources').count(),0);
  assert.deepEqual(await summary(p),{completed:1,unfinished:1});
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 },340);
 await test('read-lesson-and-return-same-result-then-linked-new-question',book,'quick/q-mean',async p=>{
  await p.fill('[data-field=mean]','750');await saved(p);await submit(p);
  await p.click('#qz-path summary');await p.click('[data-qz-path="read/k-mean"]');
  await p.waitForSelector('.qz-return');assert.match(p.url(),/#chapter\/[^/]+\/k-mean$/);
  await p.click('.qz-return');await p.waitForSelector('#qz-path');
  assert.equal(await p.inputValue('[data-field=mean]'),'750');
  await p.click('#qz-path summary');await p.click('.qz-practice');await p.waitForSelector('[data-field=formula]');await saved(p);
  assert.equal(await p.getAttribute('.qz-card','data-qid'),'q-formula');
  assert.equal(await p.locator('#qz-path,#qz-report').count(),0);
 });
 await test('subjective-automation-forbidden-and-incomplete-distinct',subjects,'quick/q-theory',async p=>{
  await p.locator('#qz-fields textarea').first().fill('根据原资料核对。');await submit(p);
  await p.selectOption('#qz-rating','需重学');await saved(p);
  assert.equal(await p.locator('[data-part-status=incorrect]').count(),0);
  await go(p,'');await p.selectOption('#qz-strategy','weak');assert.match(await p.innerText('#qz-count'),/抽取 1 题/);
  await go(p,'quick/q-math');await p.fill('[data-field=t]','1.5');await saved(p);await submit(p);
  assert.equal(await p.locator('[data-part-status=uncertain]').count(),2);
  assert.equal(await p.locator('[data-part-status=incorrect]').count(),0);
  assert.equal((await results(p)).find(x=>x.id==='q-math').status,'uncertain');
 });
 await test('cause-and-part-source-backup-roundtrip-validation-and-write-failure',subjects,'',async p=>{
  await p.evaluate(()=>{
   const c=DTH.course,q=c.questions.find(x=>x.id==='q-math');
   c.partSolutions={...c.partSolutions,[q.id]:Object.fromEntries(q.parts.map((part,i)=>[part.id,{
    status:'ready',provenance:i?'ai':'original',blocks:[0],sourceRefs:[{sourceId:'src',locator:'保存时的测试出处 <文案>'}]
   }]))};
  });
  await go(p,'quick/q-math');
  for(const [id,v] of Object.entries({t:'1.5',det:'5',area:'5'}))await p.fill('[data-field="'+id+'"]',v);
  await saved(p);await submit(p);
  assert.match(await p.innerText('.part-sources'),/保存时的测试出处 <文案>/);
  assert.match(await p.innerText('#qz-review'),/各小问答案来源不同/);
  await p.click('#qz-path summary');await p.selectOption('[data-qz-cause="1"]','忽略条件');await saved(p);
  await p.waitForSelector('.qz-tip');await p.reload();await ready(p);
  await p.click('#qz-path summary');assert.equal(await p.inputValue('[data-qz-cause="1"]'),'忽略条件');
  assert.match(await p.innerText('.part-sources'),/保存时的测试出处 <文案>/);
  const backup=await p.evaluate(async()=>DTH.db.exportBackup({id:DTH.course.id}));
  const c=await browser.newContext({offline:true});
  try{
   const target=await c.newPage();target.setDefaultTimeout(6000);
   await target.goto(pathToFileURL(subjects).href+'#quiz');await ready(target);
   const checks=await target.evaluate(async backup=>{
    const rows=backup.tables.events.filter(e=>e.type==='quiz-v1');
    const clean=DTHQuiz.checkMerge([],rows);
    const clone=structuredClone(rows);clone.find(e=>e.action==='cause').part=0;
    const incorrect=DTHQuiz.checkMerge([],clone);
    const clone2=structuredClone(rows);clone2.find(e=>e.action==='start').partRecords[0].rows[0].blocks=[9000];
    const damaged=DTHQuiz.checkMerge([],clone2);
    await DTH.db.importBackup(backup);const again=await DTH.db.importBackup(backup);
    return [clean,!!incorrect,!!damaged,again.added];
   },backup);
   assert.deepEqual(checks,[null,true,true,0]);await go(target,new URL(p.url()).hash.split('/')[1]);
   await target.click('#qz-path summary');assert.equal(await target.inputValue('[data-qz-cause="1"]'),'忽略条件');
  }finally{await c.close()}
  await p.evaluate(()=>{DTH.db.transaction=async()=>{throw new DOMException('测试容量不足','QuotaExceededError')}});
  await p.selectOption('[data-qz-cause="1"]','审题偏差');
  await p.waitForFunction(()=>document.querySelector('#qz-status').textContent.includes('操作未完成'));
  assert.equal(await p.inputValue('[data-qz-cause="1"]'),'忽略条件');
 });
 await test('old-run-shape-read-only-new-strategy-metadata-validated',book,'',async p=>{
  await p.selectOption('#qz-strategy','new');await p.click('#qz-start');await p.waitForSelector('#qz-fields');
  await submit(p);const checks=await p.evaluate(async()=>{
   const rows=(await DTH.db.list('events')).filter(e=>e.type==='quiz-v1'),first=rows.find(e=>e.action==='start');
   const metadata=first.strategy;
   delete first.partRecords;delete first.strategy;
   const old=DTHQuiz.checkMerge([],rows);
   first.strategy='invalid';const bad=DTHQuiz.checkMerge([],rows);delete first.strategy;
   first.partRecords=[{payload:'<img>'}];const fake=DTHQuiz.checkMerge([],rows);
   return [metadata,old,!!bad,!!fake];
  });
  assert.deepEqual(checks,['new',null,true,true]);
  await p.evaluate(()=>DTH.course.questions.forEach(q=>q.version+='-changed'));
  await p.evaluate(()=>DTH.go(location.hash.slice(1)));await ready(p);
  assert.equal(await p.locator('#qz-path,#qz-report').count(),0);
  assert.match(await p.innerText('#quiz'),/保留当时的快照/);
 });
}
run().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 report.status=report.checks.length&&report.checks.every(x=>x.status==='pass')&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
