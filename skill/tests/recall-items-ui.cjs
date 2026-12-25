/* Run against the three self-authored examples, never a reader's own history.
 * Synthetic source revisions are confined to short-lived, offline browser contexts. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const aiNotice='AI生成参考答案，非官方答案，请结合教材与课程要求核对。';
const [book,subjects,prep,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Expected demo-general.html demo-subjects.html demo-preparation.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,checks:[],inputHashes:{},errors:[],remoteRequests:[],screenshots:[]};
for(const [name,file] of Object.entries({book,subjects,prep}))report.inputHashes[name]=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let browser;
async function ready(page,route){
 await page.waitForFunction(route=>DTH.ready&&!DTH.pending&&location.hash==='#'+route,route);
 await page.evaluate(()=>document.fonts.ready);
}
async function run(name,input,route,fn,width=1040){
 const context=await browser.newContext({offline:true,viewport:{width,height:750}});
 const p=await context.newPage();p.setDefaultTimeout(6500);
 p.on('pageerror',error=>report.errors.push(error.message));
 p.on('request',req=>{if(/^https?:/.test(req.url()))report.remoteRequests.push(req.url())});
 const row={name,status:'fail'};report.checks.push(row);
 try{
  await p.goto(pathToFileURL(input).href+'#'+route);
  await ready(p,route);
  assert.ok(await p.evaluate(()=>!!window.DTHRecall),'Missing recall mode');
  report.browser??=await p.evaluate(()=>navigator.userAgent);
  await fn(p);row.status='pass';
 }catch(e){report.errors.push(name+': '+e.stack)}
 finally{await context.close()}
}
async function shot(p,name){
 const file=path.join(out,name+'.png');await p.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
}

async function save(p){
 await p.evaluate(()=>DTHRecall.flush());
 await p.waitForFunction(()=>!DTH.pending&&!DTHRecall.dirty());
}
async function widthOK(p){
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Clipped page');
}
async function go(p,route){await p.evaluate(x=>DTH.go(x,false,{atStart:true}),route);await ready(p,route)}
async function makeNote(p,kind='note'){
 await p.locator('#k1 .lesson-body p').first().click();
 await p.click('[data-lib-create="'+kind+'"]');
 if(['note','doubt'].includes(kind)){
  await p.fill('#lib-text','我的核对逻辑 <img src=x> $x^2$');
 }
 await p.click('#lib-save');await p.waitForSelector('#lib-dialog',{state:'hidden'});
 await go(p,'library/'+kind);
 await p.click('[data-act=recall]');await p.waitForSelector('#rc-create');
}
async function check(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 const one='recall/ch1/k1/label-check',two='recall/ch1/k1/label-identity';
 await run('item-catalog-and-concealment',book,'recall/ch1/k1',async p=>{
  const total=await p.evaluate(()=>DTHRecall.catalog(DTH.course));
  assert.equal(total.length,9);
  assert.deepEqual(await p.evaluate(one=>[one,one+'/!new',one+'/!from/label-identity','recall/ch1/k1/!new',
    one+'/!from/valid-count',one+'/bogus','recall/ch1/k1/not-there'].map(x=>DTHStudy.isReadingRoute(x)),one),
    [true,true,true,true,false,false,false]);
  assert.equal(total.find(t=>t.route===two).pointId,'label-conflict');
  await p.click('.rc-items summary');
  assert.equal(await p.locator('[data-rc-item]').count(),2);
  await p.click('[data-rc-item]:first-child');
  await ready(p,one+'/!new');
  const details=await p.evaluate(()=>DTH.course.recallItems[0]);
  assert.equal(await p.innerText('#recall-view h1'),details.prompt);
  assert.ok(!(await p.textContent('#main')).includes(details.reason));
  await p.click('#rc-oral');await save(p);
  assert.ok((await p.textContent('#rc-check')).includes(details.reason));
  assert.match(await p.innerText('#rc-check'),/非官方答案/);
  assert.match(await p.innerText('.rc-items'),/第1页/);
  await widthOK(p);await shot(p,'point-result');
 });
 await run('independent-drafts-and-history',book,one,async p=>{
  await p.fill('#rc-input','第一项草稿');await save(p);
  await p.click('#rc-next');await ready(p,two);
  assert.equal(await p.inputValue('#rc-input'),'');
  await p.fill('#rc-input','第二项草稿');await save(p);
  await go(p,one+'/!new');assert.equal(await p.inputValue('#rc-input'),'第一项草稿');
  await go(p,'history');await p.click('.active-log summary');
  await p.click('.active-log a[href="#'+two+'"]');await ready(p,two);
  assert.equal(await p.inputValue('#rc-input'),'第二项草稿');
  await go(p,'recall/ch1/k1');assert.equal(await p.inputValue('#rc-input'),'');
  const ids=await p.evaluate(async()=>(await DTH.activeStore.list()).map(r=>r.key.id));
  assert.deepEqual(ids,['item:label-check','item:label-identity']);
 });
 await run('new-round-preserves-old-result',book,'recall/ch1/k1',async p=>{
  const src='recall/ch1/k1';
  await p.fill('#rc-input','第一轮作答');await p.click('#rc-hint');
  await p.click('#rc-submit');await p.click('[data-rc-rate="2"]');await save(p);
  const before=await p.evaluate(()=>DTH.activeStore.list());
  await go(p,src+'/!new');
  assert.equal(await p.inputValue('#rc-input'),'');
  assert.equal(await p.locator('#rc-check,.rc-hint,.rc-mine').count(),0);
  assert.deepEqual(await p.evaluate(()=>DTH.activeStore.list()),before);
  await p.click('.rc-last');await ready(p,src);
  assert.match(await p.innerText('#recall-view'),/第一轮作答/);
  await go(p,src+'/!new');await p.fill('#rc-input','第二轮');await save(p);
  await p.reload();await ready(p,src+'/!new');
  assert.equal(await p.inputValue('#rc-input'),'第二轮');
  const after=await p.evaluate(()=>DTH.activeStore.list());
  assert.notEqual(after.at(-1).data.round,before.at(-1).data.round);
  assert.deepEqual(after.slice(0,before.length),before);
 });
 await run('new-round-personal-card',book,'chapter/ch1',async p=>{
  await makeNote(p);await p.fill('#rc-custom','怎样登记标本？');await p.click('#rc-create');
  await p.fill('#rc-input','旧卡回答');await p.click('#rc-submit');await save(p);
  const src=await p.evaluate(()=>location.hash.slice(1));
  await go(p,src+'/!new');
  assert.equal(await p.inputValue('#rc-input'),'');
  assert.equal(await p.innerText('#recall-view h1'),'怎样登记标本？');
  assert.doesNotMatch(await p.innerText('#main'),/旧卡回答|我的核对逻辑/);
  await p.fill('#rc-input','未完成');await save(p);await go(p,src+'/!new');
  assert.equal(await p.inputValue('#rc-input'),'未完成');
 });
 await run('prerequisite-return-across-sections',prep,'recall/c1/weighted/weight-even',async p=>{
  await p.fill('#rc-input','保留草稿');await save(p);
  await p.click('[data-rc-pre]');await p.waitForSelector('#rc-back');
  await p.click('[data-rc-pre]');await p.waitForFunction(()=>location.hash.includes('/ratio/ratio-unit/'));
  await p.click('#rc-oral');await save(p);await widthOK(p);await shot(p,'prerequisite');
  await p.click('#rc-back');await p.waitForFunction(()=>location.hash.includes('/weight-uneven/'));
  await p.click('#rc-back');await ready(p,'recall/c1/weighted/weight-even');
  assert.equal(await p.inputValue('#rc-input'),'保留草稿');
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 },360);
 await run('math-and-small-screen',subjects,'recall/math/s-math/vector-area/!new',async p=>{
  await p.evaluate(()=>{document.documentElement.dataset.theme='dark';document.documentElement.style.setProperty('--read','23px')});
  assert.equal(await p.locator('#rc-check').count(),0);
  await p.click('#rc-oral');await save(p);
  assert.ok(await p.locator('#rc-check .katex').count());
  assert.equal(await p.locator('.katex-error').count(),0);
  await widthOK(p);await shot(p,'point-math');
 },320);
 await run('old-version-does-not-restore-over-current',book,one,async p=>{
  await p.fill('#rc-input','旧依据');await save(p);
  await p.evaluate(()=>DTH.course.recallItems[0].version='revision2');
  await go(p,one);assert.equal(await p.inputValue('#rc-input'),'');
  await go(p,'history');await p.click('.active-log summary');
  assert.match(await p.innerText('.active-log'),/旧版记录/);
  assert.equal(await p.locator('.active-log a[href="#'+one+'"]').count(),0);
 });
 await run('point-backup-deduplication',book,two,async p=>{
  await p.fill('#rc-input','核对日期');await p.click('#rc-submit');
  await p.click('[data-rc-rate="1"]');await save(p);
  await go(p,one);await p.fill('#rc-input','需回查记录');await save(p);
  const pack=await p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
  const blank=await browser.newContext({offline:true});
  try{
   const page=await blank.newPage();page.setDefaultTimeout(5000);
   await page.goto(pathToFileURL(book).href+'#'+one);await ready(page,one);
   const counts=await page.evaluate(async data=>[(await DTH.db.importBackup(data)).added,(await DTH.db.importBackup(data)).added],pack);
   assert.ok(counts[0]>0);assert.equal(counts[1],0);
   await page.reload();await ready(page,one);
   assert.equal(await page.inputValue('#rc-input'),'需回查记录');
   await go(page,two);assert.equal(await page.getAttribute('[data-rc-rate="1"]','aria-pressed'),'true');
  }finally{await blank.close()}
 });
}
check().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 report.status=report.checks.length&&report.checks.every(x=>x.status==='pass')&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
