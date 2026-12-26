/* Pass the generated five-subject demo, never a real user's history. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [subjects,out]=process.argv.slice(2).map(arg=>path.resolve(arg));
if(!out)throw Error('Usage: node tests/location27-ui.cjs demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={opening:'file://',offline:true,status:'unverified',errors:[],checks:[],screenshots:[],remoteRequests:[],
 inputHashes:{subjects:crypto.createHash('sha256').update(fs.readFileSync(subjects)).digest('hex')}};
const section='chapter/math/s-math',key='question/q-math';
const layer='.deep-layer[data-topic=reason]',paragraph=layer+' .deep-text',math=layer+' .deep-math';
let browser,p;
const pass=name=>report.checks.push({name,status:'pass'});
const ready=r=>p.waitForFunction(r=>DTH.ready&&!DTH.pending&&location.hash==='#'+r,r);
async function go(r){await p.evaluate(r=>DTH.go(r),r);await ready(r)}
async function click(s,r){await p.locator(s).first().click();await ready(r)}
async function capture(name){
 await p.evaluate(()=>document.fonts.ready);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const file=path.join(out,name+'.png');await p.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
}
async function run(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 const ctx=await browser.newContext({offline:true,viewport:{width:1240,height:830}});
 p=await ctx.newPage();p.setDefaultTimeout(8000);
 p.on('pageerror',err=>report.errors.push(String(err)));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(subjects).href+'#home');await ready('home');
 report.browser=await p.evaluate(()=>navigator.userAgent);report.browserVersion=browser.version();
 const mappings=await p.evaluate(()=>DTH.course.pointLocations);
 assert.equal(mappings['math-area'].layer,'reason');
 assert.equal(mappings['math-vector'].layer,'intuition');
 await p.fill('#search',mappings['math-area'].aliases[0]);
 await click('#lib-found a',section);await p.waitForSelector(paragraph+'.lib-flash');
 assert.match(await p.innerText(paragraph),/逆时针/);
 await capture('point-target');pass('alias-opens-specific-static-layer');
 await go('home');
 await p.fill('#search','（－ｃ，ａ） · （ｂ，ｄ）');
 await click('#lib-found a',section);await p.waitForSelector(math+'.lib-flash');
 assert.ok(await p.isVisible(math+' .katex'));
 assert.equal(await p.locator('.katex-error').count(),0);
 assert.equal(await p.evaluate(()=>DTHAnchors.index().some(x=>x.anchor.scope==='answer')),false);
 pass('normalized-formula-search-does-not-index-answers');
 await p.fill('#search','');
 await p.locator(paragraph).evaluate(el=>{
  const r=new Range();r.setStart(el.firstChild,1);r.setEnd(el.firstChild,8);
  getSelection().removeAllRanges();getSelection().addRange(r);
 });
 await p.click('[data-lib-color=green]');await p.waitForSelector(paragraph+' .k-stroke');
 await p.click(math);await p.click('[data-lib-create=note]');await p.fill('#lib-text','核对底边与方向');
 await p.click('#lib-save');await p.waitForSelector('#lib-dialog',{state:'hidden'});await ready(section);
 await go('library/note');await p.reload();await ready('library/note');
 await click('[data-act=jump]',section);await p.waitForSelector(math+'.lib-flash');
 assert.equal((await p.textContent(paragraph+' mark')).length,7);
 const saved=await p.evaluate(async()=>{
  const rows=(await DTH.db.exportBackup({id:DTH.course.id})).tables.notes;
  return rows.map(row=>row.record.anchor.path).sort();
 });
 assert.deepEqual(saved,['deep.reason','deep.reason.math']);
 pass('deep-highlight-and-math-note-restore-and-backup');
 const practice='details[data-point=math-area]';
 await p.click(practice+'>summary');await click(practice+' a[href="#question/q-math"]',key);
 assert.equal(await p.locator('#answer-slot>*').count(),0);
 await p.fill('[data-field="t"]','1.375');
 await click('.question-links [data-read-point="math-area"]',section);await p.waitForSelector(paragraph+'.lib-flash');
 await click('#back-question',key);assert.equal(await p.inputValue('[data-field="t"]'),'1.375');
 pass('mapped-question-bidirectional-navigation-and-draft');
 await p.click('#show-answer');await p.waitForSelector('.answer-content>.part-sources');
 const after=await p.evaluate(()=>{
  const container=document.querySelector('.answer-content');
  const rows=[...container.children].filter(el=>!el.matches('h2,.badge,.part-sources,.source'));
  const q=DTH.course.questions.find(q=>q.id==='q-math');
  return rows.length===q.answer.blocks.length&&rows.every((el,n)=>{
   const a=DTHAnchors.anchor(el.querySelector(':scope>p')||el),b=q.answer.blocks[n];
   return a?.path==='b'+n&&a.scope==='answer'&&a.quote===(b.tex||b.text);
  })&&!DTHAnchors.anchor(container.querySelector('.part-sources'));
 });
 assert.ok(after);pass('answer-anchor-excludes-part-sources');
 await p.setViewportSize({width:320,height:790});await go(section);
 assert.equal(await p.evaluate(()=>DTHLibrary.revealPoint('s-math','math-vector')),true);
 assert.ok(await p.isVisible('.deep-layer[data-topic=intuition] .deep-text'));
 await capture('narrow-location');pass('narrow-reveal-without-overflow');
 const states=await p.evaluate(async()=>{
  const course=structuredClone(DTH.course),A=DTHAnchors,main=document.querySelector('main');
  const original=A.point('s-math','math-area'),fx=A.anchor(document.querySelector('.deep-layer[data-topic=reason] .deep-math'));
  const layers=course.deepReading['s-math'].layers;
  const current=()=>{A.setup({course,main});return [A.resolve(original).status,A.resolve(fx).status]};
  const outcomes=[current()];layers.reverse();outcomes.push(current());
  const layer=layers.find(l=>l.kind==='reason');layer.tex='\\alpha';outcomes.push(current());
  layer.text='另一个结论';outcomes.push(current());
  return outcomes;
 });
 assert.deepEqual(states,[['exact','exact'],['moved','moved'],['moved','orphan'],['orphan','orphan']]);
 assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 pass('static-kind-survives-reorder-and-changed-quote-stays-unresolved');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
 await ctx.close();report.status='pass';
}
run().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
