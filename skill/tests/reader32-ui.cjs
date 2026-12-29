/* Real file navigation. Test the old disclosure, new reasoning and mixed field routing. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,prep,out]=process.argv.slice(2).map(f=>path.resolve(f));
fs.mkdirSync(out,{recursive:true});
const report={opening:'file://',offline:true,checks:[],errors:[],remoteRequests:[],screenshots:[],inputHashes:{},status:'unverified'};
const pass=name=>report.checks.push({name,status:'pass'});
const wait=async(p,r)=>p.waitForFunction(x=>DTH.ready&&!DTH.pending&&location.hash==='#'+x,r);
const go=async(p,r)=>{await p.evaluate(x=>DTH.go(x),r);await wait(p,r)};
let b;
(async()=>{
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 report.browserVersion=b.version();
 for(const [key,file] of Object.entries({book,subjects,prep})){
  report.inputHashes[key]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  for(const width of [360,1280]){
   const ctx=await b.newContext({offline:true,viewport:{width,height:900}});
   const p=await ctx.newPage();p.setDefaultTimeout(7500);
   const userAgent=await p.evaluate(()=>navigator.userAgent);
   if(report.browser)assert.equal(userAgent,report.browser);
   report.browser=userAgent;
   p.on('pageerror',e=>report.errors.push(e.message));
   p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
   await p.goto(pathToFileURL(file).href);await p.waitForFunction(()=>window.DTH?.ready);
   const ids=await p.evaluate(()=>DTH.course.chapters.flatMap(c=>c.sections.filter(
    s=>DTH.course.deepReading[s.id]?.changeCase).map(s=>[c.id,s.id,DTH.course.deepReading[s.id].changeCase.practiceId])));
   assert.equal(ids.length,key==='subjects'?5:2);
   const main={book:'k-mean',subjects:'s-models',prep:'ratio'}[key];
   for(const [cid,sid,qid] of ids){
    const route='focus/'+cid+'/'+sid;
    await go(p,route);
    const box=p.locator('.case-compare');
    assert.equal(await box.count(),1);assert.ok(!await box.isVisible());
    await p.locator('.deep-guide>summary').click();
    assert.ok(await box.isVisible());assert.ok(!await box.locator('dl').isVisible());
    await box.locator('summary').click();assert.ok(await box.locator('dl').isVisible());
    assert.equal(await box.locator('[data-change]').count(),5);
    assert.ok(await box.locator('[data-change]').evaluateAll(nodes=>nodes.every(el=>{
     const a=DTHAnchors.anchor(el);return a&&a.quote===el.textContent&&DTHAnchors.resolve(a).status==='exact';
    })));
    await p.evaluate(()=>document.fonts.ready);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(sid===main){
     await box.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
     assert.ok(await box.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.study-tools').getBoundingClientRect().bottom-1));
     const shot=path.join(out,key+'-'+width+'.png');
     await p.screenshot({path:shot,animations:'disabled'});report.screenshots.push(shot);
     await box.locator('.case-try').click();await wait(p,'question/'+qid);
     assert.equal(await p.locator('#answer-slot').innerText(),'');
     await p.locator('.deep-back').first().click();await wait(p,route);
     assert.ok(await box.locator('dl').isVisible());
    }
   }
   assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
   await go(p,'sources');
   await p.locator('.part-sources>summary').click();
   assert.match(await p.locator('.part-sources').innerText(),/高风险排除已复核/);
   const audit=await p.locator('.part-sources').innerText();
   for(const caption of ['各问结论已定位','原段共','已定位原句','逐步复算','候选题已收录'])assert.ok(audit.includes(caption),caption);
   const future=await p.evaluate(()=>{
    const d=structuredClone(DTH.course),r=d.validation.sourceIntegrity;
    d.sourceIntegrity.profile=r.profile='3.10';
    r.visuals=r.verifiedVisuals=r.manualVisuals=1;
    return DTHParts.coverage(d);
   });
   for(const term of ['各问结论已定位','原段共','已定位原句','原图表核对 1 / 1','高风险排除已复核','逐步复算'])assert.ok(future.includes(term),term);
   const reportRows=await p.evaluate(()=>{
    const c=DTH.course,g=c.validation.gradeChecks;
    return {clean:!c.calculationReviews&&g.stepReview.every(x=>!x.expression&&!x.key&&x.status==='reviewed'),count:g.reviewedSteps,pending:g.pendingSteps};
   });
   assert.ok(reportRows.clean&&reportRows.count&&reportRows.pending===0);
   await p.locator('.check-list summary').click();
   assert.equal(await p.locator('.check-list a').count(),reportRows.count);
   pass(key+'-'+width+'-compare-scoped-anchor-back-no-grade-audit');
   if(key==='book'&&width===1280){
    await go(p,'question/q-mixed');
    for(const n of ['0.75米','75厘米','1米']){
     await p.fill('#field-n',n);await p.check('[data-field=c][value="0"]');
     await p.fill('#field-why','有读数，分母增加。');
     await p.click('#answer-form [type=submit]');
     await p.locator('#question-status').filter({hasText:'已提交'}).waitFor();
     assert.equal(await p.locator('#answer-slot .why-guide').count(),0);
     await p.click('#show-answer');await p.locator('.answer-content').waitFor();
     assert.equal(await p.locator('#answer-slot .why-step').count(),Number(n!=='1米'));
     if(n!=='1米'){
      await p.click('#retry');await p.locator('#answer-form [type=submit]:enabled').waitFor();
     }
    }
    assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),3);
    pass('mixed-numeric-unit-hints-after-submit-preserve-attempts');
   }
   await ctx.close();
  }
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
})().catch(e=>{report.errors.push(e.stack);console.error(e);report.status='fail';process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)); console.log(report.status,report.checks.length);
});
