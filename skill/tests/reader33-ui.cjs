/* Prediction, correction and backup. */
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
   const sid={book:'k-mean',subjects:'s-models',prep:'ratio'}[key];
   const cid=await p.evaluate(id=>DTH.course.chapters.find(c=>c.sections.some(s=>s.id===id)).id,sid);
   const route='focus/'+cid+'/'+sid;
   const open=async page=>{
    await page.waitForFunction(()=>window.DTH?.ready);
    await go(page,route);
    const box=page.locator('.deep-guide');
    if(!await box.evaluate(e=>e.open))await box.locator(':scope>summary').click();
    await page.locator('[data-reflect=prediction]:enabled').waitFor();
   };
   await open(p);
   const f=k=>p.locator('[data-reflect='+k+']');
   const snapshot=page=>page.evaluate(async()=>{await DTHReflection.flush();return (await DTH.db.list('events')).filter(e=>e.type==='reflection-v1')});
   assert.equal(await p.locator('.case-compare dl').isVisible(),false);
   await f('prediction').fill('先看条件 <em>重算</em>');
   await p.reload({waitUntil:'domcontentloaded'});
   await open(p);
   assert.equal(await f('prediction').inputValue(),'先看条件 <em>重算</em>');
   await p.locator('.case-compare summary').click();
   await p.waitForFunction(()=>document.querySelector('[data-reflect=prediction]').readOnly);
   await f('correction').fill('我忽略了题目里的前提');
   const help=p.locator('.study-support');
   await help.locator(':scope>summary').click();
   await help.locator('.support-step').click();
   assert.ok(await p.evaluate(()=>document.querySelectorAll('.why-step')[DTH.course.deepReading[document.querySelector('.deep-guide').dataset.deepId].support.step].open));
   assert.equal(await p.locator('[data-support=solution]').isVisible(),false);
   await f('drill').fill('先核对数据，再写这一项');
   await help.locator('.support-solution summary').click();
   await p.waitForFunction(()=>document.querySelector('[data-reflect=drill]').readOnly);
   assert.ok(await help.locator('[data-support]').evaluateAll(e=>e.length===5&&e.every(el=>{
    const a=DTHAnchors.anchor(el);return a&&a.quote===el.textContent&&DTHAnchors.resolve(a).status==='exact'})));
   const all=await snapshot(p);
   assert.ok(all.some(e=>e.viewed&&e.checked&&e.correction&&e.prediction&&e.drill));
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await help.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
   const shot=path.join(out,key+'-'+width+'.png');
   await p.screenshot({path:shot,animations:'disabled'});report.screenshots.push(shot);
   const second=await ctx.newPage();
   second.setDefaultTimeout(7500);
   await p.close();
   await second.goto(pathToFileURL(file).href);
   await open(second);
   const get=k=>second.locator('[data-reflect='+k+']');
   assert.equal(await get('drill').inputValue(),'先核对数据，再写这一项');
   assert.equal(await get('correction').inputValue(),'我忽略了题目里的前提');
   await second.locator('.reflect-new').click();
   await snapshot(second);
   assert.equal(await get('prediction').inputValue(),'');
   await second.locator('.reflect-toggle').click();
   assert.match(await second.locator('.reflect-log').innerText(),/先看条件 <em>重算/);
   assert.equal(await second.locator('.reflect-log em').count(),0);
   assert.equal(await second.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
   pass(key+'-'+width+'-draft-reload-reveal-step-anchor-reopen-retry-history-no-grade');
   if(width===360){
    const data=await second.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
    const other=await b.newContext({offline:true}),q=await other.newPage();
    await q.goto(pathToFileURL(file).href);await q.waitForFunction(()=>window.DTH?.ready);
    await q.evaluate(async feed=>{await DTH.db.importBackup(feed);await DTH.db.importBackup(feed)},data);
    const saved=await snapshot(q);
    assert.equal(saved.length,data.tables.events.filter(e=>e.type==='reflection-v1').length);
    const bad=structuredClone(data);
    bad.tables.events.find(e=>e.type==='reflection-v1').prediction={invalid:true};
    assert.ok(await q.evaluate(async obj=>{try{const report=await DTH.db.inspectBackup(obj);return !!report.errors?.length}catch{return true}},bad));
    await q.evaluate(id=>DTH.course.reflectionVersions[id]='0'.repeat(64),sid);
    await open(q);
    assert.equal(await q.locator('[data-reflect=prediction]').inputValue(),'');
    await q.locator('.reflect-toggle').click();
    assert.match(await q.locator('.reflect-log').innerText(),/旧讲解/);
    assert.equal(await q.locator('.reflect-new').isVisible(),false);
    await q.evaluate(()=>{DTH.db.event=async type=>{if(type==='reflection-v1')throw Error('QuotaExceededError')}});
    await q.locator('[data-reflect=prediction]').fill('未写入');
    assert.equal(await q.evaluate(async()=>{try{await DTHReflection.flush()}catch{return DTHReflection.unsaved()[0].prediction}}),'未写入');
    assert.match(await q.locator('.reflect-bar').innerText(),/尚未保存/);
    await other.close();
    pass(key+'-backup-repeat-invalid-version-quota');
   }
   await ctx.close();
  }
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
})().catch(e=>{report.errors.push(e.stack);console.error(e);report.status='fail';process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)); console.log(report.status,report.checks.length);
});
