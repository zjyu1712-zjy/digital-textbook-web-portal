/* Run only on the three authored examples with isolated local storage. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,prep,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Expected demo-general.html demo-subjects.html demo-preparation.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,checks:[],inputHashes:{},errors:[],remoteRequests:[],screenshots:[]};
for(const [name,file] of Object.entries({book,subjects,prep}))report.inputHashes[name]=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let browser;
async function ready(p,id){
 await p.waitForFunction(id=>DTH.ready&&!DTH.pending&&location.hash==='#question/'+id,id);
 await p.evaluate(()=>document.fonts.ready);
}
async function run(name,input,id,fn,width=1024){
 const context=await browser.newContext({offline:true,viewport:{width,height:800}});
 const p=await context.newPage();p.setDefaultTimeout(6000);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 const row={name,status:'fail'};report.checks.push(row);
 try{
  await p.goto(pathToFileURL(input).href+'#question/'+id);
  await ready(p,id);
  assert.ok(await p.evaluate(()=>!!window.DTHPractice),'Missing practice component');
  report.browser??=await p.evaluate(()=>navigator.userAgent);
  await fn(p);row.status='pass';
 }catch(e){report.errors.push(name+': '+e.stack)}
 finally{await context.close()}
}
async function settled(p){
 await p.waitForFunction(()=>!DTH.pending&&!DTHPractice.dirty()&&document.querySelector('#practice')?.dataset.ready==='yes');
}
async function open(p,tab){
 const root=p.locator('#practice');
 if(!await root.evaluate(e=>e.open))await root.locator(':scope>summary').click();
 await settled(p);
 if(tab)await p.click('[data-pr-tab="'+tab+'"]');
 await settled(p);
}
async function click(p,action){
 await p.locator('[data-pr="'+action+'"]').first().click();
 await settled(p);
}
async function snap(p,name){
 const file=path.join(out,name+'.png');
 await p.locator('#practice').evaluate(el=>el.scrollIntoView({block:'center'}));
 await p.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
}
const rows=(p,kind)=>p.evaluate(async kind=>(await DTH.db.list('events')).filter(r=>r.key?.kind===kind),kind);
const input='[data-pr-input]';
async function submit(p,value='1000'){
 await p.fill('[data-field]',value);await settled(p);
 await p.click('#answer-form [type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').textContent.includes('已提交'));
}
async function retry(p){
 await p.click('#retry');
 await p.waitForFunction(()=>document.querySelector('#question-status')?.textContent==='尚未作答');
}
async function step(p,index){
 await p.click('[data-pr=step][data-index="'+index+'"]');await settled(p);
}
async function check(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 await run('single-folded-entry-no-answers-no-switching-side-effects',book,'ex1',async p=>{
  assert.equal(await p.locator('#practice').count(),1);
  assert.equal(await p.locator('#practice').evaluate(e=>e.open),false);
  await open(p,'steps');
  assert.equal(await p.locator('.pr-result').count(),0);
  assert.equal(await p.locator('#answer-slot').textContent(),'');
  assert.equal((await rows(p,'steps')).length,0);
  assert.deepEqual(await p.evaluate(async()=>[(await DTH.db.list('drafts')).length,(await DTH.db.list('attempts')).length]),[0,0]);
 });
 await run('original-hints-one-level-per-click-link-with-draft-and-retry',book,'ex1',async p=>{
  await open(p,'hint');
  const hints=p.locator('.pr-hint');
  assert.equal(await hints.count(),0);
  await click(p,'hint');
  assert.equal(await hints.count(),1);
  const aid=await p.evaluate(async()=>(await DTH.db.list('drafts'))[0].id);
  assert.equal((await rows(p,'hint'))[0].key.attempt,aid);
  await p.reload();await ready(p,'ex1');await open(p,'hint');
  assert.equal(await hints.count(),1);
  await click(p,'hint');
  assert.equal(await hints.count(),2);
  assert.ok((await rows(p,'hint')).some(r=>r.data.hints===2));
  await submit(p,'先核对两个标签。');
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts'))[0].id),aid);
  await retry(p);
  await open(p,'hint');assert.equal(await hints.count(),0);
  assert.equal((await rows(p,'hint')).length,2);
 });
 await run('retry-masks-each-step-and-replay-counts-as-new-help',book,'q-mean',async p=>{
  await open(p,'steps');await click(p,'hint');
  await step(p,1);await p.fill(input,'3000');await click(p,'verify');
  await submit(p);await retry(p);await open(p,'steps');
  assert.equal(await p.locator('.pr-result').count(),0);
  await step(p,2);await step(p,0);
  assert.equal(await p.locator('.pr-hint').count(),0);
  await click(p,'resume');assert.equal(await p.locator('.pr-hint').count(),1);
  await step(p,1);await click(p,'resume');assert.equal(await p.locator('.pr-result').count(),1);
  await submit(p);
  const attempts=await p.evaluate(async()=>(await DTH.db.list('attempts')).sort((a,b)=>a.submittedAt.localeCompare(b.submittedAt)));
  const actions=(await rows(p,'steps')).filter(r=>r.data.attempt===attempts[1].id&&!r.data.afterSubmission).map(r=>r.action);
  assert.ok(actions.includes('hint')&&actions.includes('reveal')&&!actions.includes('submit'));
 });
 await run('post-submit-assistance-and-cause-stay-with-the-correct-attempt',book,'q-mean',async p=>{
  await open(p,'steps');await submit(p);
  const original=await p.evaluate(async()=>(await DTH.db.list('attempts'))[0]);
  await click(p,'reveal');await open(p,'hint');await click(p,'hint');
  for(const kind of ['steps','hint']){
   const [event]=await rows(p,kind);
   assert.equal(event.data.afterSubmission,true);assert.equal(event.data.attempt,original.id);
  }
  await retry(p);await open(p,'cause');
  await p.selectOption('[data-pr-attempt]',original.id);await settled(p);
  await p.selectOption('[data-pr-cause]',{label:'概念混淆'});await click(p,'mark');
  const marked=(await rows(p,'cause')).find(r=>r.action==='mark');
  assert.equal(marked.key.attempt,original.id);assert.equal(marked.data.afterSubmission,true);
  await p.click('.pr-result a[data-knowledge]');
  await p.waitForFunction(()=>DTH.ready&&location.hash.startsWith('#chapter/'));
  assert.deepEqual(await p.evaluate(async()=>await DTH.db.list('attempts')),[original]);
 });
 await run('variant-navigation-and-history-are-independent-of-all-attempts',book,'q-mean',async p=>{
  await open(p,'variant');await p.fill(input,'750');await click(p,'verify');await p.reload();await ready(p,'q-mean');
  await open(p,'variant');assert.equal(await p.locator('.pr-result').count(),0);
  await p.click('[data-pr=variant][data-index="1"]');await settled(p);
  assert.equal(await p.locator('#practice a[href="#question/q-formula"]').count(),1);
  await p.click('.pr-foot a');await p.click('.active-log summary');
  await p.waitForFunction(()=>document.querySelector('.active-items')?.innerText.includes('750'));
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 });
 await run('write-failure-retains-the-current-input-and-never-shows-success',book,'q-mean',async p=>{
  await open(p,'steps');
  await p.evaluate(()=>{DTH.activeStore.save=async()=>{throw new DOMException('空间不足','QuotaExceededError')}});
  await p.fill(input,'先保留这一行');
  await p.waitForFunction(()=>document.querySelector('.pr-state')?.innerText.includes('未保存'));
  assert.ok(!((await p.innerText('.pr-state')).includes('已保存')));
  assert.equal(await p.inputValue(input),'先保留这一行');
  assert.equal(await p.evaluate(()=>DTHPractice.unsaved()[0].data.items[0].input),'先保留这一行');
  assert.equal((await rows(p,'steps')).length,0);
 });
 await run('failed-switch-keeps-the-old-controls-bound-to-the-original-step',book,'q-mean',async p=>{
  await open(p,'steps');
  await p.evaluate(()=>{const read=DTH.activeStore.load;DTH.activeStore.load=k=>k.kind==='variant'?Promise.reject(Error('模拟读取失败')):read(k)});
  await open(p,'variant');
  assert.match(await p.innerText('.pr-state'),/模拟读取失败/);
  assert.equal(await p.locator('[data-pr-tab=steps]').getAttribute('aria-pressed'),'true');
  await p.fill(input,'3');await click(p,'verify');
  assert.equal((await rows(p,'steps')).find(r=>r.action==='submit').data.items[0].input,'3');
  assert.equal((await rows(p,'variant')).length,0);
 });
 await run('steps-preserve-original-draft-numeric-validation-and-progress',book,'q-mean',async p=>{
  await p.fill('[data-field]','911');await ready(p,'q-mean');
  await open(p,'steps');await p.fill(input,'1+2');await click(p,'verify');
  assert.equal(await p.locator('.pr-result').count(),0);
  assert.equal((await rows(p,'steps')).filter(r=>r.action==='submit').length,0);
  await p.fill(input,'3');await click(p,'verify');
  assert.match(await p.innerText('.pr-result'),/符合/);
  await click(p,'next');await p.fill(input,'3000');
  await p.evaluate(()=>DTH.go('home'));await p.evaluate(()=>DTH.go('question/q-mean'));await ready(p,'q-mean');
  await open(p,'steps');
  assert.equal(await p.inputValue(input),'3000');
  assert.equal(await p.inputValue('[data-field]'),'911');
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
  await click(p,'verify');await click(p,'next');await p.fill(input,'1000');await click(p,'verify');
  assert.deepEqual((await rows(p,'steps')).filter(r=>r.action==='submit').map(r=>r.data.items[r.data.index].status),['correct','correct','correct']);
 });
 await run('subjective-check-never-grades-free-text-and-escapes-user-data',subjects,'q-accounting',async p=>{
  await open(p,'steps');await click(p,'hint');
  const value='<img src=x onerror=alert(1)> 贷 银行存款';
  await p.fill(input,value);await click(p,'verify');await click(p,'rate');
  assert.equal(await p.locator('#practice img').count(),0);
  const submit=(await rows(p,'steps')).find(r=>r.action==='submit');
  assert.equal(submit.data.items[0].status,'self');assert.equal(submit.data.items[0].input,value);
  assert.ok((await rows(p,'steps')).some(r=>r.action==='rate'&&r.data.items[0].rating));
  assert.equal(await p.locator('#answer-slot').textContent(),'');
  await snap(p,'journal');
 },390);
 await run('variant-keeps-separate-draft-and-records-three-attempts',book,'q-mean',async p=>{
  await open(p,'variant');
  assert.equal(await p.locator('.pr-result').count(),0);
  await p.fill(input,'750');await settled(p);
  await p.reload();await ready(p,'q-mean');await open(p,'variant');
  assert.equal(await p.inputValue(input),'750');
  await click(p,'verify');
  assert.match(await p.innerText('.pr-result'),/非官方/);
  for(const x of ['1000','750']){await click(p,'retry');await p.fill(input,x);await click(p,'verify')}
  const events=(await rows(p,'variant')).filter(r=>r.action==='submit');
  assert.deepEqual(events.map(r=>r.data.status).sort(),['correct','correct','incorrect']);
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
  await snap(p,'variant');
 });
 await run('linked-practice-uses-unaltered-question-and-real-draft',book,'ex1',async p=>{
  await open(p,'variant');
  await p.click('#practice a[href="#question/q1"]');await ready(p,'q1');
  assert.equal(await p.locator('#answer-form').count(),1);
  assert.equal(await p.locator('#answer-slot').textContent(),'');
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 });
 await run('mark-cause-reopen-and-targeted-practice',subjects,'q-math',async p=>{
  await open(p,'cause');
  await p.selectOption('[data-pr-cause]',{label:'忽略条件'});await p.fill('[data-pr-detail]','共线时要另查');
  await click(p,'mark');
  const reason=(await rows(p,'cause')).find(r=>r.action==='mark');
  assert.equal(reason.data.cause,'忽略条件');assert.equal(reason.data.detail,'共线时要另查');
  await p.reload();await ready(p,'q-math');await open(p,'cause');
  assert.equal(await p.inputValue('[data-pr-detail]'),'共线时要另查');
  await p.click('[data-pr-target="variant"]');await settled(p);
  assert.equal(await p.locator('[data-pr-tab=variant]').getAttribute('aria-pressed'),'true');
 });
 await run('reveal-is-not-a-submission-and-retry-keeps-history',subjects,'q-math',async p=>{
  await open(p,'steps');await click(p,'reveal');await click(p,'retry');
  assert.equal((await rows(p,'steps')).filter(r=>r.action==='submit').length,0);
  const shown=(await rows(p,'steps')).find(r=>r.action==='reveal');assert.equal(shown.data.items[0].status,'shown');
  await p.fill(input,'1.5');await click(p,'verify');await click(p,'next');
  await p.fill(input,'-5');await click(p,'verify');
  await snap(p,'matrix');
  assert.equal(await p.locator('.katex-error').count(),0);
 });
 await run('prep-320-dark-large-text-and-visible-controls',prep,'q1',async p=>{
  await p.evaluate(()=>{document.documentElement.dataset.theme='dark';document.documentElement.style.setProperty('--read','24px')});
  await open(p,'steps');
  for(const t of ['steps','variant','cause']){
   await open(p,t);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.ok(await p.locator('#practice button:visible').evaluateAll(els=>els.every(el=>{
    const r=el.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.height>=42;
   })));
  }
  await open(p,'steps');await click(p,'hint');
  assert.ok(await p.locator('.pr-hint').evaluate(el=>document.activeElement===el&&el.getBoundingClientRect().top>=document.querySelector('#prep-reading-bar').getBoundingClientRect().bottom));
  await snap(p,'prep-320');
 },320);
}
check().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 report.status=report.checks.length&&report.checks.every(x=>x.status==='pass')&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
