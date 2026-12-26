/* Exercise released file bytes without network access or an existing browser profile. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,prep,out]=process.argv.slice(2).map(f=>path.resolve(f));
fs.mkdirSync(out,{recursive:true});
const report={opening:'file://',offline:true,checks:[],errors:[],remoteRequests:[],screenshots:[],inputHashes:{},status:'unverified'};
const pass=name=>report.checks.push({name,status:'pass'});
const go=async(p,r)=>{await p.evaluate(x=>DTH.go(x),r);await p.waitForFunction(x=>DTH.ready&&location.hash==='#'+x,r)};
let b;
(async()=>{
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 report.browserVersion=b.version();
 for(const [key,file] of Object.entries({book,subjects,prep})){
  report.inputHashes[key]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  for(const width of [320,1240]){
   const context=await b.newContext({offline:true,viewport:{width,height:940}});
   const p=await context.newPage();p.setDefaultTimeout(7500);
   report.browser=await p.evaluate(()=>navigator.userAgent);
   p.on('pageerror',e=>report.errors.push(e.message));
   p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
   await p.goto(pathToFileURL(file).href);await p.waitForFunction(()=>window.DTH?.ready);
   const lessons=await p.evaluate(()=>DTH.course.chapters.flatMap(c=>c.sections.filter(s=>DTH.course.deepReading[s.id]?.whySteps).map(s=>[c.id,s.id])));
   assert.equal(lessons.length,key==='subjects'?5:2);
   for(const [cid,sid] of lessons){
    await go(p,'focus/'+cid+'/'+sid);
    const box=p.locator('.deep-guide .why-guide');
    assert.ok(!await box.isVisible());
    await p.locator('.deep-guide>summary').click();
    assert.ok(await box.isVisible());
    assert.equal(await box.locator('details[open]').count(),0);
    const steps=box.locator('.why-step');
    assert.ok(await steps.count()>=2);
    for(const step of await steps.all()){
     await step.locator('summary').click();
     assert.ok(await step.locator('.why-check').isVisible());
     assert.ok(await step.locator('[data-why]').evaluateAll(rows=>rows.length===2&&rows.every(el=>{
      const a=DTHAnchors.anchor(el);return a&&DTHAnchors.resolve(a).status==='exact'&&a.quote===el.textContent;
     })));
     assert.equal(await step.locator('.katex-error').count(),0);
     await p.evaluate(()=>document.fonts.ready);
     assert.ok(await step.locator('.katex-display').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+2)),sid);
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    if(['s-models','ratio','k-mean'].includes(sid)){
     assert.ok(await box.locator('.katex').count()>0);
     await p.evaluate(async()=>{await document.fonts.ready;document.querySelector('.why-guide').scrollIntoView({block:'start',behavior:'instant'})});
     assert.ok(await box.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.study-tools').getBoundingClientRect().bottom));
     const shot=path.join(out,sid+'-'+width+'.png');
     await p.screenshot({path:shot,animations:'disabled'});report.screenshots.push(shot);
    }
   }
   assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
   pass(key+'-'+width+'-anchors-steps-layout-no-attempt');
   const [qid,wrong,good,topic]={
    book:['q-mean',{mean:'750'},{mean:'1000'},'分母'],
    subjects:['q-math',{t:'1.5',det:'5',area:'5'},{t:'1.5',det:'-5',area:'5'},'负数'],
    prep:['q5',{choice:'A'},{choice:'B'},'两组平均分']
   }[key];
   await go(p,'question/'+qid);
   for(const values of [wrong,good]){
    assert.equal(await p.locator('#answer-slot').innerText(),'');
    for(const [field,v] of Object.entries(values)){
     const sel='[data-field="'+field+'"]';
     if(field==='choice')await p.check(sel+'[value="'+v+'"]');
     else await p.fill(sel,v);
    }
    await p.click('#answer-form [type=submit]');
    await p.locator('#question-status').filter({hasText:'已提交'}).waitFor();
    assert.equal(await p.locator('#answer-slot .why-guide').count(),0);
    await p.click('#show-answer');await p.locator('.answer-content').waitFor();
    const help=p.locator('#answer-slot .why-step');
    assert.equal(await help.count(),Number(values===wrong));
    if(values===wrong){
     assert.ok((await help.locator('summary').innerText()).includes(topic));
     await help.locator('summary').click();assert.ok(await help.locator('.why-check').isVisible());
     await p.click('#retry');await p.locator('#answer-form [type=submit]:enabled').waitFor();
    }
   }
   assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),2);
   pass(key+'-'+width+'-post-submit-specific-suggestion-retry');
   await context.close();
  }
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
})().catch(e=>{report.errors.push(e.stack);console.error(e);report.status='fail';process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)); console.log(report.status,report.checks.length);
});
