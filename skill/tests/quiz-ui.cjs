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
 await test('scoped-practice-lock-and-self-assessment',book,'',async p=>{
  await p.selectOption('#qz-mode','practice');await p.click('#qz-new summary');
  await p.check('[value=ch1]');await p.check('#qz-source');assert.match(await p.innerText('#qz-count'),/符合条件 2 题/);
  await p.click('#qz-start');await p.waitForSelector('#qz-check');
  await p.locator('[data-field]').first().fill('抽查编号与日期');await saved(p);
  await p.click('#qz-check');await p.waitForSelector('#qz-review');await p.selectOption('#qz-rating','部分掌握');await saved(p);
  assert.ok(await p.locator('[data-field]').first().isDisabled());
  await p.click('#qz-next');await p.waitForSelector('#qz-check');
  assert.equal(await p.locator('#qz-review').count(),0);await submit(p);
  assert.equal(await p.inputValue('#qz-rating'),'部分掌握');
  assert.deepEqual((await results(p)).map(r=>r.status),['self','uncertain']);
  await snap(p,'self-review');
 });
 await test('single-independent-retest-immutable-attempts-and-recovery',book,'quick/q-mean',async p=>{
  await p.waitForSelector('[data-field]');assert.equal(await p.locator('#qz-review,#qz-check,#practice,#answer-slot').count(),0);
  await p.fill('[data-field]','0');await saved(p);
  assert.equal(await p.innerText('#qz-progress'),'已记录输入 1 / 1');
  assert.match(await p.locator('#qz-nav option:checked').textContent(),/有记录/);
  const route=new URL(p.url()).hash;
  await go(p,'quick/q-mean');assert.equal(new URL(p.url()).hash,route);assert.equal(await p.inputValue('[data-field]'),'0');
  await submit(p);assert.equal((await results(p))[0].status,'incorrect');await go(p,'quick/q-mean');
  assert.equal(await p.inputValue('[data-field]'),'');await p.fill('[data-field]','1000');await submit(p);
  assert.deepEqual(await summary(p),{completed:2,unfinished:0});
  const badGrade=await p.evaluate(async()=>{
   const backup=await DTH.db.exportBackup({id:DTH.course.id});
   const row=backup.tables.events.find(e=>e.action==='finish');
   row.results[0].status='uncertain';
   const problem=DTHQuiz.checkMerge([],backup.tables.events);
   return problem?.reason;
  });
  assert.match(badGrade,/结果与输入不符/);await go(p,'');
  await p.selectOption('#qz-filter','recovered');assert.match(await p.innerText('#qz-count'),/符合条件 1 题/);
  assert.deepEqual(await p.evaluate(async()=>[(await DTH.db.list('attempts')).length,(await DTH.db.list('drafts')).length]),[0,0]);
 });
 await test('table-picture-restore-duplicate-and-incomplete-backups',book,'quick/q-table',async p=>{
  await p.locator('[data-row="0"]').fill('1000');await saved(p);
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=','base64');
  await p.setInputFiles('#qz-image',{name:'手写.png',mimeType:'image/png',buffer:image});
  await p.waitForSelector('#qz-photos img',{state:'attached'});await saved(p);
  await p.reload();await ready(p);
  assert.equal(await p.inputValue('[data-row="0"]'),'1000');
  assert.equal(await p.locator('#qz-photos img').count(),1);
  const backup=await p.evaluate(async()=>DTH.db.exportBackup({id:DTH.course.id}));
  const c=await browser.newContext({offline:true});
  try{
   const t=await c.newPage();t.setDefaultTimeout(5000);await t.goto(pathToFileURL(book).href+'#quiz');await ready(t);
   const migrated=await t.evaluate(async backup=>{
    const broken=structuredClone(backup);broken.tables.attachments=[];
    const gap=structuredClone(backup);gap.tables.events=gap.tables.events.filter(e=>e.rev!==1);
    const a=await DTH.db.inspectBackup(broken),g=await DTH.db.inspectBackup(gap);
    await DTH.db.importBackup(backup);const b=await DTH.db.importBackup(backup);
    return [!!a.missingAttachments.length,!!g.conflicts.length,b.added];
   },backup);
   assert.deepEqual(migrated,[true,true,0]);await go(t,'quick/q-table');
   assert.equal(await t.inputValue('[data-row="0"]'),'1000');assert.equal(await t.locator('#qz-photos img').count(),1);
  }finally{await c.close()}
 });
 await test('narrow-multi-part-ai-and-source-filter',subjects,'',async p=>{
  await p.click('#qz-new summary');await p.check('#qz-source');assert.equal(await p.isDisabled('#qz-start'),true);
  await p.evaluate(()=>{DTH.course.exams.push({id:'test',title:'额外自编测试材料',questionIds:['q-math'],instructions:[{type:'paragraph',text:'共享题设核对样本'}]})});
  await go(p,'quick/q-math');assert.equal(await p.locator('#qz-fields .qz-part').count(),3);
  assert.match(await p.innerText('#quiz'),/共享题设核对样本/);
  for(const el of await p.locator('#qz-fields [data-field]').all())await el.fill('0');
  await saved(p);assert.equal(await p.locator('#qz-review').count(),0);await snap(p,'narrow-question');await submit(p);
  assert.match(await p.innerText('#qz-review'),/AI生成参考答案，非官方答案/);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.evaluate(()=>{DTH.course.exams[0].instructions[0].text='共享材料内容已更新'});
  assert.equal((await results(p)).length,0);
 },320);
 await test('original-submission-with-hint-weak-filter-and-quiz-isolation',book,'',async p=>{
  await p.evaluate(()=>DTH.go('question/q-mean'));await p.waitForSelector('#answer-form');
  await p.fill('[data-field]','1000');await p.click('#practice>summary');
  await p.click('[data-pr-tab=hint]');await p.click('[data-pr=hint]');await saved(p);
  await p.click('#answer-form [type=submit]');await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
  await p.evaluate(()=>DTH.db.knowledge('k-mean','state','practice'));
  await go(p,'');await p.selectOption('#qz-filter','help');assert.match(await p.innerText('#qz-count'),/符合条件 1 题/);
  await p.selectOption('#qz-filter','weak');assert.match(await p.innerText('#qz-count'),/符合条件 5 题/);
  await p.selectOption('#qz-filter','unseen');assert.match(await p.innerText('#qz-count'),/符合条件 6 题/);
  await p.selectOption('#qz-filter','help');await p.click('#qz-start');await p.waitForSelector('#qz-fields');
  assert.equal(await p.inputValue('[data-field]'),'');await p.fill('[data-field]','1+1');await submit(p);
  assert.equal((await results(p))[0].status,'uncertain');
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts'))[0].userAnswer.mean),'1000');
 });
 await test('quota-failure-does-not-mark-saved-or-finish',book,'quick/q-mean',async p=>{
  await p.evaluate(()=>{DTH.db.transaction=async()=>{throw new DOMException('没有剩余空间','QuotaExceededError')}});
  await p.fill('[data-field]','654');await p.waitForFunction(()=>DTHQuiz.dirty()&&!DTH.pending);
  assert.match(await p.innerText('#qz-status'),/保存失败/);
  assert.equal(await p.innerText('#qz-progress'),'已记录输入 0 / 1');
  assert.match(await p.locator('#qz-nav option:checked').textContent(),/未填/);
  assert.equal(await p.evaluate(()=>DTHQuiz.unsaved()[0].answers.mean),'654');
  await p.click('#qz-finish');await p.click('#qz-submit');
  await p.waitForFunction(()=>document.querySelector('#qz-status').textContent.includes('未保存'));
  assert.deepEqual(await summary(p),{completed:0,unfinished:1});assert.equal(await p.locator('#qz-review').count(),0);
 });
 await test('timed-test-on-reopen-and-unanswered',prep,'',async p=>{
  await p.click('#qz-new summary');await p.fill('#qz-time','1');await p.fill('#qz-size','2');await p.click('#qz-start');
  await p.waitForSelector('#qz-time');await saved(p);
  await p.addInitScript(()=>{const now=Date.now;Date.now=()=>now()+61000});
  await p.reload();await p.waitForSelector('#qz-review');await saved(p);
  assert.match(await p.innerText('h1'),/到时交卷/);assert.ok(await p.locator('#qz-fields').evaluate(el=>el.disabled&&[...el.querySelectorAll('[data-field]')].every(input=>input.matches(':disabled'))));
  assert.deepEqual((await results(p)).map(r=>r.status),['uncertain','uncertain']);
 });
 await test('changed-snapshot-archived-and-no-inferred-progress',prep,'quick/q1',async p=>{
  await p.locator('[data-field]').first().check();await saved(p);
  const id=new URL(p.url()).hash.split('/').pop();await p.evaluate(()=>{DTH.course.questions[0].answer.version+='-v2'});
  await go(p,id);assert.match(await p.innerText('#quiz'),/本轮只读/);assert.ok(await p.locator('#qz-fields').evaluate(el=>el.disabled&&[...el.querySelectorAll('[data-field]')].every(input=>input.matches(':disabled'))));
  assert.equal((await results(p)).length,0);await go(p,'quick/q1');assert.deepEqual(await summary(p),{completed:0,unfinished:2});
 });
 await test('concurrent-edits-dont-overwrite',book,'quick/q-formula',async p=>{
  const t=await p.context().newPage();await t.goto(p.url());await ready(t);
  await p.fill('[data-field]','\\frac{1}{3}');await saved(p);
  await t.fill('[data-field]','x');await t.waitForFunction(()=>DTHQuiz.dirty()&&!DTH.pending);
  assert.match(await t.innerText('#qz-status'),/保存失败/);
  assert.equal(await t.evaluate(()=>DTHQuiz.unsaved()[0].answers.formula),'x');
  await p.reload();await ready(p);assert.equal(await p.inputValue('[data-field]'),'\\frac{1}{3}');
 });
}
run().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 report.status=report.checks.length&&report.checks.every(x=>x.status==='pass')&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
