/* Comparisons use demo data, never a real learner's book or browser profile. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,prep,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Expected demo-general.html demo-subjects.html demo-preparation.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,checks:[],screenshots:[],errors:[],remoteRequests:[],inputHashes:{}};
let browser;
const ready=(p,r)=>p.waitForFunction(r=>window.DTH?.ready&&!DTH.pending&&location.hash==='#'+r,r);
const visit=async(p,r)=>{await p.evaluate(r=>DTH.go(r),r);await ready(p,r)};
const pass=(name,other={})=>report.checks.push({name,status:'pass',...other});
async function screenshot(p,name){
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'viewport overflow');
 const f=path.join(out,name+'.png');await p.screenshot({path:f,animations:'disabled'});report.screenshots.push(f);
}
async function page(file,width){
 const ctx=await browser.newContext({offline:true,viewport:{width,height:890}});
 const p=await ctx.newPage();
 p.on('pageerror',e=>report.errors.push(e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 p.setDefaultTimeout(7000);
 await p.goto(pathToFileURL(file).href+'#home');await ready(p,'home');
 report.browser=await p.evaluate(()=>navigator.userAgent);
 return p;
}
async function guides(file,name){
 const p=await page(file,name==='subjects'?1240:320);
 const items=await p.evaluate(()=>{
  const index=[...DTHAnchors.searchIndex()];
  return DTH.course.chapters.flatMap(c=>c.sections.flatMap(s=>{
   const g=DTH.course.deepReading[s.id],q=g?.coach;
   if(!q)return [];
   const values=[q.prompt,...q.steps,q.boundary,...g.layers.map(l=>l.text)];
   return [{sid:s.id,route:'focus/'+c.id+'/'+s.id,value:q.demoValue,content:values.length,
    exact:values.filter(x=>index.some(d=>d.id===s.id&&d.text===x&&DTHAnchors.resolve(d.anchor()).status==='exact')).length}];
  }));
 });
 assert.equal(items.length,name==='subjects'?5:2);
 for(const item of items){
  assert.equal(item.exact,item.content,item.sid);
  if(item.sid==='k1')continue;
  assert.ok(Number.isInteger(item.value),item.sid);
  await visit(p,item.route);
  await p.click('.coach-first');
  const widget='.experiment,.lab-root';
  assert.ok(!await p.isVisible(widget)&&!await p.isVisible('.deep-live'));
  assert.ok(await p.isVisible('.coach-prompt')&&!await p.isVisible('.coach-reason'));
  assert.ok(!await p.isVisible('.coach-path ol'));
  await p.click('.coach-pick button:first-child');
  assert.ok(await p.isVisible('.deep-live')&&await p.isVisible('.coach-reason'));
  assert.match(await p.innerText('.coach-scenario'),/一致/);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(item.sid==='s-statistics'){
   assert.equal(await p.inputValue('input.xp-control'),'30');
   assert.match(await p.innerText('.deep-result'),/均值 10.*中位数 5/);
  }
  if(item.sid==='s-math'){
   assert.equal(await p.inputValue('input.xp-control'),'-6');
   assert.match(await p.innerText('.deep-result'),/行列式 -6.*面积 6/);
  }
 }
 assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 pass(name+' guided indexing and ungraded predictions',{guides:items.length,texts:items.reduce((a,x)=>a+x.exact,0)});
 await p.context().close();
}
async function searchAndNotes(){
 const p=await page(subjects,1240),route='chapter/models/s-models';
 const c=await p.evaluate(()=>DTH.course.deepReading['s-models'].coach);
 await p.fill('#search',c.steps[1]);
 const hit='#lib-found [data-hit]';
 assert.equal(await p.locator(hit).count(),1);
 assert.ok(!(await p.innerText(hit)).includes(c.steps[1]));
 await p.click(hit);await ready(p,route);await p.waitForSelector('.coach-path summary.lib-flash');
 assert.ok(!await p.isVisible('.coach-path li'));
 await p.click('.coach-path summary');
 const step='.coach-path li:nth-child(2)';
 await p.waitForSelector(step+'.lib-flash');
 await p.waitForFunction(t=>document.getElementById('lib-found').innerText.includes(t),c.steps[1]);
 await p.fill('#search','');
 const before=await p.evaluate(()=>DTHAnchors.anchor(document.querySelector('.coach-path li:nth-child(2)')));
 assert.equal(before.quote,c.steps[1]);
 await p.locator(step).evaluate(el=>{
  const r=new Range();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,6);
  getSelection().removeAllRanges();getSelection().addRange(r);
 });
 await p.click('[data-lib-color=green]');await p.waitForSelector(step+' mark');
 await p.click('.coach-limit span');await p.click('[data-lib-create=note]');
 await p.fill('#lib-text','核对模型假设');await p.click('#lib-save');
 await p.waitForSelector('#lib-dialog',{state:'hidden'});await ready(p,route);
 await visit(p,'library/note');await p.reload();await ready(p,'library/note');
 await p.click('[data-act=jump]');await ready(p,route);await p.waitForSelector('.coach-limit span.lib-flash');
 assert.equal((await p.textContent(step+' mark')).length,6);
 const paths=await p.evaluate(async()=>(await DTH.db.exportBackup({id:DTH.course.id})).tables.notes.map(row=>row.record.anchor.path).sort());
 assert.deepEqual(paths,['deep.coach.boundary','deep.coach.step1']);
 await screenshot(p,'annotated-steps-1240');
 const migration=await p.evaluate(old=>{
  const course=structuredClone(DTH.course),a=DTHAnchors,main=document.querySelector('main');
  const check=()=>{a.setup({course,main});return a.resolve(old).status};
  const coach=course.deepReading['s-models'].coach;
  const outcomes=[check()];coach.steps.reverse();outcomes.push(check());
  coach.prompt='新的假设';outcomes.push(check());
  return outcomes;
 },before);
 assert.deepEqual(migration,['exact','moved','orphan']);
 pass('protected search, precise reveal, highlighting, note, backup and migration');
 await p.context().close();
}
async function roundtrip(width){
 const p=await page(subjects,width),route='focus/models/s-models';
 await visit(p,route);
 await p.click('.deep-guide>summary');
 const select=()=>p.locator('input.xp-control').evaluate(e=>{e.value=-20;e.dispatchEvent(new Event('input',{bubbles:true}))});
 await select();
 assert.match(await p.innerText('.deep-result'),/320/);
 assert.match(await p.innerText('.coach-scenario'),/不同/);
 await p.click('.coach-apply');
 assert.equal(await p.inputValue('input.xp-control'),'20');
 assert.match(await p.innerText('.deep-result'),/480/);
 await select();
 await p.click('[data-compare="1"]');await p.click('.coach-path summary');
 await p.locator('.coach-try').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
 const y=await p.evaluate(()=>scrollY);
 const q=await p.evaluate(()=>'question/'+DTH.course.deepReading['s-models'].coach.practiceId);
 await p.click('.coach-try');await ready(p,q);
 assert.equal(await p.innerText('#answer-slot'),'');
 const field=p.locator('input[data-field]').first();await field.fill('123');
 await p.click('.deep-back');await ready(p,route);
 assert.equal(await p.inputValue('input.xp-control'),'-20');
 assert.match(await p.innerText('.deep-result'),/320/);
 assert.equal(await p.getAttribute('[data-compare="1"]','aria-pressed'),'true');
 assert.ok(await p.isVisible('.coach-reason')&&await p.isVisible('.coach-path li'));
 assert.ok(Math.abs(await p.evaluate(()=>scrollY)-y)<4,'reading location drift');
 await p.locator('.coach').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
 await p.evaluate(()=>window.scrollBy(0,-145));
 await screenshot(p,'conditional-study-'+width);
 await p.click('.coach-try');await ready(p,q);assert.equal(await field.inputValue(),'123');
 assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
 pass('live vs fixed data, round trip, reading position and retained draft '+width);
 await p.context().close();
}
async function run(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 for(const [name,file] of Object.entries({book,subjects,prep})){
  report.inputHashes[name]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  await guides(file,name);
 }
 await searchAndNotes();
 for(const width of [320,1240])await roundtrip(width);
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.errors.push(e.stack);report.status='fail';console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await browser?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
