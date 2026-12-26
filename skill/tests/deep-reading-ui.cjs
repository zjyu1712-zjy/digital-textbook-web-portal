/* Rebuild the bundled examples first. Each test uses a separate offline file origin. */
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
const ready=(p,route)=>p.waitForFunction(r=>DTH.ready&&!DTH.pending&&location.hash==='#'+r,route);
async function shot(p,key){
 const f=path.join(out,key+'.png');
 const size=p.viewportSize();
 const guide=p.locator('.deep-guide');
 const bounds=await guide.boundingBox();
 await p.setViewportSize({width:size.width,height:Math.max(size.height,Math.ceil(bounds.height)+420)});
 try{
  await guide.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await guide.screenshot({path:f,animations:'disabled'});
 }finally{await p.setViewportSize(size)}
 report.screenshots.push(f);
}
async function fit(p){
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'viewport spills');
 assert.equal(await p.locator('.katex-error').count(),0);
 assert.ok(await p.locator('.deep-layers').isVisible());
 assert.equal(await p.locator('.lesson-body').first().isVisible(),true);
 const dims=await p.locator('.deep-content').evaluate(el=>[el.clientWidth,el.scrollWidth]);
 assert.ok(dims[1]<=dims[0]+1,'panel spills '+dims);
}
async function test(name,file,route,width,fn){
 const c=await browser.newContext({offline:true,viewport:{width,height:860}});
 const p=await c.newPage();p.setDefaultTimeout(6500);
 const check={name,status:'fail'};report.checks.push(check);
 p.on('pageerror',e=>report.errors.push(name+' '+e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 try{
  await p.goto(pathToFileURL(file).href+'#'+route);await ready(p,route);
  report.browser??=await p.evaluate(()=>navigator.userAgent);
  assert.equal(await p.locator('.deep-content').isVisible(),false);
  await p.click('.deep-guide>summary');await fit(p);
  await fn(p);
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
  check.status='pass';
 }catch(e){report.errors.push(name+' '+e.stack)}
 finally{await c.close()}
}
const read=p=>p.locator('.deep-result').innerText();
async function run(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 const route='chapter/ch2/k-mean';
 await test('missing-zero-steps-and-mean-line',book,route,320,async p=>{
  assert.match(await read(p),/1000.*3/);
  const bar=()=>p.locator('.deep-meter').first().evaluate(e=>e.style.getPropertyValue('--mean'));
  const original=await bar();
  await p.click('[data-deep-option=zero]');
  assert.match(await read(p),/750.*4/);
  assert.notEqual(await bar(),original);
  assert.match(await p.innerText('.deep-steps'),/3000 ÷ 4/);
  await fit(p);await shot(p,'missing-320');
  await p.click('[data-deep-option=missing]');assert.equal(await bar(),original);
  assert.match(await read(p),/1000.*3/);
 });
 await test('local-prerequisite-and-return-with-previous-state',book,route,390,async p=>{
  await p.click('[data-deep-option=zero]');
  await p.click('[data-deep-sid=k1]');await ready(p,'focus/ch1/k1');
  await p.click('.knowledge [data-mark=practice]');
  await p.waitForSelector('.knowledge [data-mark=practice][aria-pressed=true]');
  await p.click('.deep-back');await ready(p,route);
  assert.equal(await p.locator('.deep-content').isVisible(),true);
  assert.match(await read(p),/750/);
  assert.equal(await p.innerText('[data-deep-state=k1]'),'还需巩固');
  await fit(p);
 });
 await test('read-then-recall-without-answer',book,'focus/ch1/k1',1240,async p=>{
  assert.equal(await p.locator('.deep-test a').count(),2);
  await p.locator('.deep-test a').first().click();
  await ready(p,'recall/ch1/k1/label-check/!new');
  assert.equal(await p.locator('.deep-content').count(),0);
  const reason=await p.evaluate(()=>DTH.course.recallItems.find(r=>r.id==='label-check').reason);
  assert.ok(!(await p.innerText('main')).includes(reason));
 });
 await test('live-basis-sign-degenerate-and-reset',subjects,'chapter/math',1240,async p=>{
  assert.match(await read(p),/行列式 6.*面积 6/);
  await p.click('.q-preset');assert.match(await read(p),/行列式 0.*面积 0/);
  await p.press('input.xp-control','Home');assert.match(await read(p),/行列式 -18.*面积 18/);
  await p.click('.xp-reset');assert.match(await read(p),/行列式 6.*面积 6/);
  await shot(p,'basis-1240');
 });
 await test('live-ledger-balance-and-direction',subjects,'focus/accounting/s-accounting',320,async p=>{
  assert.match(await p.innerText('.deep-steps'),/3800/);
  await p.locator('button.xp-control').last().click();
  assert.match(await read(p),/赊购/);
  assert.match(await p.innerText('.deep-steps'),/应付账款.*1200.*贷方余额/);
  await fit(p);
 });
 await test('live-evidence-and-boundary',subjects,'chapter/theory',390,async p=>{
  await p.locator('button.xp-control').last().click();
  assert.match(await read(p),/第 3 段/);
  assert.match(await p.innerText('.deep-steps'),/二楼.*猜想/s);
  await p.click('.xp-reset');assert.match(await read(p),/第 1 段/);
 });
 await test('live-multiplier-equilibrium',subjects,'chapter/models',320,async p=>{
  assert.match(await read(p),/480/);await p.click('.xp-zero');assert.match(await read(p),/400/);
  assert.match(await p.innerText('.deep-steps'),/0.25Y = 100/);
  await fit(p);
 });
 await test('live-mean-and-median',subjects,'chapter/statistics',390,async p=>{
  assert.match(await read(p),/均值 6.*中位数 5/);
  await p.press('input.xp-control','End');assert.match(await read(p),/均值 10.*中位数 5/);
  await p.evaluate(()=>document.documentElement.dataset.theme='dark');
  await shot(p,'statistics-dark-390');
 });
 await test('live-rate-units-and-reset',prep,'prep-unit/u1',320,async p=>{
  assert.match(await read(p),/10 个百分点.*50%/);
  await p.click('.lab-preset');assert.match(await read(p),/5 个百分点.*25%/);
  await p.click('.lab-reset');assert.match(await read(p),/10 个百分点.*50%/);
  await fit(p);
 });
 await test('live-weight-and-targeted-cards',prep,'prep-unit/u2',390,async p=>{
  assert.match(await read(p),/17.5/);await p.click('.lab-preset');assert.match(await read(p),/15/);
  await p.press('.lab-slider','End');assert.match(await read(p),/≈ 19.09/);
  assert.match(await p.innerText('.deep-steps'),/10\/11/);
  await fit(p);await shot(p,'weighted-390');
 });
 await test('safe-lesson-text-and-expanded-type',book,'chapter/ch1/k1',320,async p=>{
  const probe='<img src=x onerror="window.unsafe=1">';
  await p.evaluate(async text=>{
   const guide=DTH.course.deepReading.k1;
   guide.title=text;guide.layers[0].text=text;
   await DTH.go('focus/ch1/k1');
  },probe);
  await ready(p,'focus/ch1/k1');await p.click('.deep-guide>summary');
  await p.click('#read-zoom');await fit(p);
  assert.ok((await p.innerText('.deep-content')).includes(probe));
  assert.equal(await p.locator('.deep-guide img').count(),0);
  assert.ok(!await p.evaluate(()=>window.unsafe));
 });
}
run().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 report.status=report.checks.length===11&&report.checks.every(x=>x.status==='pass')&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
