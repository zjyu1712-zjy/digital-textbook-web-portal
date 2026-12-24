/* Exercise the same controls as a reader. Run only against the three authored examples. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,prep,subjects,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Usage: node tests/continuity-ui.cjs demo-general.html demo-preparation.html demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',checks:[],errors:[],remoteRequests:[],screenshots:[],
 offline:true,opening:'file://',inputHashes:{},visualReview:{status:'unverified',note:'Inspect the saved screenshots separately.'}};
for(const [n,f] of Object.entries({book,prep,subjects}))report.inputHashes[n]=crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let browser;
const portrait={width:390,height:650},landscape={width:820,height:520};
async function ready(p,route){
 await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),route);
 await p.evaluate(async()=>{
  await document.fonts.ready;
  for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
 });
}
async function click(p,selector,route){
 await p.locator(selector).first().click();await ready(p,route);
}
async function home(p){
 if(!(await p.locator('#nav a[href="#home"]').isVisible()))await p.click('#reader-menu');
 await click(p,'#nav a[href="#home"]','home');
}
async function shot(p,key){
 const file=path.join(out,key+'.png');await p.screenshot({path:file,animations:'disabled'});
 report.screenshots.push(file);
}
async function run(name,file,route,test,viewport=portrait){
 const ctx=await browser.newContext({offline:true,viewport});
 const p=await ctx.newPage();p.setDefaultTimeout(6600);
 p.on('request',r=>{if(/^https?:/i.test(r.url()))report.remoteRequests.push(r.url())});
 p.on('pageerror',e=>report.errors.push(e.message));
 const row={name,status:'fail'};report.checks.push(row);
 try{
  await p.goto(pathToFileURL(file).href+'#'+route);
  await ready(p,route);
  await test(p,row);
  row.status='pass';
 }catch(e){
  row.detail=e.message;row.route=await p.evaluate(()=>location.hash).catch(()=>null);
  await shot(p,'failed-'+name).catch(()=>{});
  console.error(name,row.route,row.detail.slice(0,260));
 }finally{await ctx.close()}
}
const off=(p,sel)=>p.locator(sel).first().evaluate(el=>el.getBoundingClientRect().top-document.querySelector('.study-tools').getBoundingClientRect().bottom);
async function align(p,sel){
 await p.locator(sel).first().evaluate(el=>el.scrollIntoView({block:'start'}));await ready(p);
 await p.evaluate(n=>scrollBy(0,n),(await off(p,sel))-12);
 await ready(p);
 assert.ok(Math.abs((await off(p,sel))-12)<3,'Test requires a position away from document boundaries');
 await p.waitForFunction(async()=>Math.abs((await DTH.db.get('settings','position')).y-scrollY)<1);
}
async function anchored(p,sel,row,key){
 await ready(p);
 const delta=await off(p,sel);
 row[key]=delta;
 assert.ok(Math.abs(delta-12)<=4,key+' moved the reading paragraph, offset is '+delta+'px');
}
async function section(p,sid){
 const box=await p.locator('#'+sid).evaluate(el=>({
  top:el.getBoundingClientRect().top,edge:document.querySelector('.study-tools').getBoundingClientRect().bottom,
  height:innerHeight
 }));
 assert.ok(box.top>=box.edge-2&&box.top<box.height-36,'Selected section heading is outside the reading viewport '+JSON.stringify(box));
}
async function turn(p,viewport){
 await p.setViewportSize(viewport);
 // Allow both the viewport resize and the app's deferred position write to complete.
 await p.waitForTimeout(500);await ready(p);
}
async function reflow(p,row,route,selector){
 await align(p,selector);
 await turn(p,landscape);
 await anchored(p,selector,row,'landscape');
 await p.reload();await ready(p,route);
 await anchored(p,selector,row,'reload');
 await turn(p,portrait);
 await anchored(p,selector,row,'portrait');
}
async function filtered(p){
 await p.selectOption('#recap-chapter','ch2');await ready(p);
 await click(p,'#recap-k-mean [data-star]');
 await p.selectOption('#recap-filter','starred');await ready(p);
 await click(p,'#recap-k-mean .recap-evidence summary');
 await p.locator('#recap-k-mean .recap-evidence p').first().waitFor();
}
async function preserved(p){
 assert.equal(await p.inputValue('#recap-chapter'),'ch2');
 assert.equal(await p.inputValue('#recap-filter'),'starred');
 assert.equal(await p.locator('.recap-item').count(),1);
 assert.ok(await p.locator('#recap-k-mean .recap-evidence p').first().isVisible(),'Expanded original must survive return');
}
async function check(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browser=await (async()=>{const p=await browser.newPage({offline:true});const ua=await p.evaluate(()=>navigator.userAgent);await p.close();return ua})();
 await run('second-section-full-focus-roundtrip',book,'focus/ch1/k1',async(p,row)=>{
  await click(p,'#focus-next','focus/ch1/k-recap');
  assert.equal(await p.locator('.lesson').count(),1);
  await click(p,'[data-mode=full]','chapter/ch1/k-recap');
  row.offset=await off(p,'#k-recap');
  await section(p,'k-recap');
  await click(p,'[data-mode=focus]','focus/ch1/k-recap');
  await click(p,'#focus-prev','focus/ch1/k1');
  await section(p,'k1');
 });
 await run('last-section-full-focus-and-resume',book,'focus/ch1/k-recap',async(p)=>{
  await click(p,'#focus-next','focus/ch1/k-ref');
  await click(p,'[data-mode=full]','chapter/ch1/k-ref');
  await section(p,'k-ref');
  await home(p);await click(p,'#study-continue','chapter/ch1/k-ref');
  await section(p,'k-ref');
  await click(p,'[data-mode=focus]','focus/ch1/k-ref');
  await section(p,'k-ref');
 },{width:1440,height:900});
 await run('deep-link-at-chapter-end-chooses-visible-target',book,'chapter/ch1/k-ref',async(p,row)=>{
  await section(p,'k-ref');
  row.offset=await off(p,'#k-ref');
  await click(p,'[data-mode=focus]');
  assert.equal(await p.locator('main section.lesson').first().getAttribute('data-section-id'),'k-ref');
  await section(p,'k-ref');
 });
 await run('full-recap-full-same-paragraph',subjects,'chapter/math',async(p,row)=>{
  const paragraph='#s-math .lesson-body > p:first-child';
  await align(p,paragraph);
  await click(p,'[data-mode=recap]','recap/math/s-math');
  assert.equal(await p.locator('.recap-item').first().getAttribute('data-section-id'),'s-math');
  await click(p,'[data-mode=full]');
  assert.equal(await p.getAttribute('body','data-view'),'chapter');
  await anchored(p,paragraph,row,'backFromRecap');
 });
 await run('home-continue-resumes-filtered-recap',book,'focus/ch1/k1',async(p)=>{
  await click(p,'[data-mode=recap]','recap/ch1/k1');
  await filtered(p);
  await home(p);await p.reload();await ready(p,'home');
  await click(p,'#study-continue');
  assert.equal(await p.getAttribute('body','data-view'),'recap');
  await preserved(p);
 });
 await run('filtered-review-question-knowledge-reload-return',book,'recap',async(p,row)=>{
  await filtered(p);
  await click(p,'#recap-k-mean a[href="#question/q-formula"]','question/q-formula');
  const equation='\\bar{x}=\\frac{3000}{3}';
  await p.fill('[data-field="formula"]',equation);
  await click(p,'.question-links a','chapter/ch2/k-mean');
  await click(p,'#back-question','question/q-formula');
  await p.reload();await ready(p,'question/q-formula');
  assert.equal(await p.inputValue('[data-field="formula"]'),equation);
  assert.equal((await p.evaluate(()=>DTH.db.list('attempts'))).length,0);
  row.returnLabel=await p.locator('.study-return').innerText();
  assert.match(row.returnLabel,/返回复习/);
  await click(p,'.study-return','recap');await preserved(p);
  await shot(p,'filtered-return');
 });
 await run('prep-unit-focus-question-reload-full',prep,'prep-unit/u2',async(p)=>{
  await click(p,'[data-mode=focus]','focus/c1/weighted');
  await click(p,'.related a[href="#question/q4"]','question/q4');
  await p.reload();await ready(p,'question/q4');
  await click(p,'.study-return','focus/c1/weighted');
  await click(p,'[data-mode=full]','prep-unit/u2');
  assert.ok(await p.locator('[data-section-id="weighted"]').first().isVisible());
 });
 await run('full-reading-rotation-reload',subjects,'chapter/math',async(p,row)=>{
  await reflow(p,row,'chapter/math','#s-math .lesson-body > p:first-child');
  await shot(p,'rotation');
 });
 await run('focused-reading-rotation-reload',subjects,'focus/accounting/s-accounting',async(p,row)=>{
  await reflow(p,row,'focus/accounting/s-accounting','#s-accounting .lesson-body > :first-child');
 });
 await run('focus-resize-font-reload-resume',subjects,'focus/math/s-math',async(p,row)=>{
  const sel='#s-math .lesson-body > p:first-child';
  await align(p,sel);
  await p.click('#read-prefs');await p.locator('#pref-size').press('End');
  await p.waitForFunction(()=>document.querySelector('#pref-status').textContent.includes('已保存'));
  await p.click('#pref-close');await anchored(p,sel,row,'largeFont');
  await home(p);await p.reload();await ready(p,'home');
  await click(p,'#study-continue','focus/math/s-math');
  await anchored(p,sel,row,'resume');
 });
}
check().catch(e=>report.errors.push(e.message)).finally(async()=>{
 if(browser)await browser.close();
 const failures=report.checks.filter(row=>row.status!=='pass').length;
 report.status=!report.errors.length&&!report.remoteRequests.length&&!failures&&report.checks.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,failures}));
 if(report.status!=='pass')process.exitCode=1;
});
