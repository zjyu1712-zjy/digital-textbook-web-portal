/* Test all optional comparisons on the public synthetic examples, never on learner data. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,prep,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Pass demo-general.html demo-subjects.html demo-preparation.html output');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],inputHashes:{}};
const ready=(p,r)=>p.waitForFunction(r=>window.DTH?.ready&&!DTH.pending&&location.hash==='#'+r,r);
let browser;
async function check(key,file,width) {
 const ctx=await browser.newContext({viewport:{width,height:860},offline:true});
 const p=await ctx.newPage();
 p.on('pageerror',e=>report.errors.push(e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 p.setDefaultTimeout(7000);
 await p.goto(pathToFileURL(file).href+'#home');await ready(p,'home');
 report.browser=await p.evaluate(()=>navigator.userAgent);
 const agenda=p.locator('.plan-entry.has-agenda');
 await agenda.waitFor();
 assert.match(await agenda.innerText(),/建议|自由|完成/);
 const ids=await p.evaluate(()=>DTH.course.chapters.flatMap(c=>c.sections
  .filter(s=>DTH.course.deepReading[s.id]?.coach)
  .map(s=>[s.id,'focus/'+c.id+'/'+s.id,DTH.course.deepReading[s.id].coach])));
 assert.equal(ids.length,key==='subjects'?5:2);
 for(const [id,route,c] of ids){
  await p.evaluate(r=>DTH.go(r),route);await ready(p,route);
  const box=p.locator('[data-deep-id="'+id+'"]');
  assert.ok(!await box.locator('.coach').isVisible());
  await box.locator(':scope > summary').click();
  const note=box.locator('.coach-reason'),buttons=box.locator('.coach-pick button');
  assert.equal(await buttons.count(),c.choices.length);
  assert.ok(!await note.isVisible());
  for(const [i,choice] of c.choices.entries()){
   await buttons.nth(i).click();
   assert.ok((await note.innerText()).endsWith(choice.why));
   assert.equal(await note.getAttribute('data-fits'),String(choice.fits));
   assert.equal(await box.locator('.coach-pick [aria-pressed=true]').count(),1);
  }
  await box.locator('.coach-path summary').click();
  assert.deepEqual(await box.locator('.coach-path li').allTextContents(),c.steps);
  assert.ok((await box.locator('.coach-limit').innerText()).includes(c.boundary));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const f=path.join(out,id+'-'+width+'.png');
  const card=box.locator('.coach'),size=p.viewportSize();
  await p.setViewportSize({width,height:Math.max(size.height,Math.ceil((await card.boundingBox()).height)+390)});
  await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await card.screenshot({path:f,animations:'disabled'});
  await p.setViewportSize(size);
  report.screenshots.push(f);
  await box.locator('.coach-try').click();await ready(p,'question/'+c.practiceId);
  assert.equal(await p.locator('#answer-slot').innerText(),'');
  assert.ok(await p.locator('[data-field]').count()>0);
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 }
 await ctx.close();
 report.checks.push({name:key+' guided comparisons '+width,status:'pass',count:ids.length});
}
async function run(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 for(const [k,f] of Object.entries({book,subjects,prep})){
  report.inputHashes[k]=createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  for(const width of [320,1240])await check(k,f,width);
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await browser?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});