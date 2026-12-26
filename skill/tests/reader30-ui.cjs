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
   const context=await b.newContext({offline:true,viewport:{width,height:930}});
   const p=await context.newPage();
   const userAgent=await p.evaluate(()=>navigator.userAgent);
   assert.match(userAgent,/Mozilla\/5\.0 .*Chrome\//);
   if(report.browser)assert.equal(report.browser,userAgent);
   report.browser=userAgent;
   p.on('pageerror',e=>report.errors.push(e.message));
   p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
   await p.goto(pathToFileURL(file).href);
   await p.waitForFunction(()=>window.DTH?.ready);
   const lessons=await p.evaluate(()=>DTH.course.chapters.flatMap(c=>c.sections.filter(s=>DTH.course.deepReading[s.id]?.bridge).map(s=>[c.id,s.id])));
   assert.equal(lessons.length,key==='subjects'?5:2);
   for(const [cid,sid] of lessons){
    await go(p,'focus/'+cid+'/'+sid);
    const box=p.locator('.explain');
    assert.ok(!await box.isVisible());
    await p.click('.deep-guide>summary');await box.locator('summary').click();
    assert.equal(await box.locator('[data-explain]').count(),4);
    assert.ok(await box.locator('[data-explain]').evaluateAll(rows=>rows.every(el=>{
     const a=DTHAnchors.anchor(el);return a&&DTHAnchors.resolve(a).status==='exact'&&a.quote===el.textContent;
    })));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(sid==='s-models'){
     const input=box.locator('input'),summary=box.locator('.rounds p');
     assert.match(await summary.innerText(),/80 亿元/);
     assert.match(await box.locator('.round-bars').innerText(),/11.25/);
     await input.fill('0');assert.match(await summary.innerText(),/20 亿元/);
     await input.fill('50');assert.match(await summary.innerText(),/40 亿元/);
     await box.locator('.rounds button').click();assert.equal(await input.inputValue(),'75');
     await p.locator('.experiment input[type=range]').fill('-20');
     assert.match(await summary.innerText(),/-80 亿元/);
     await p.locator('.experiment input[type=range]').fill('20');
     const file=path.join(out,'rounds-'+width+'.png');
     const height=Math.ceil((await box.boundingBox()).height);
     await p.setViewportSize({width,height:height+470});
     await box.evaluate(e=>e.scrollIntoView({behavior:'instant',block:'center'}));
     assert.ok(await box.evaluate(e=>e.getBoundingClientRect().top>document.querySelector('.study-tools').getBoundingClientRect().bottom));
     await box.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
     await p.setViewportSize({width,height:930});
     await p.click('.coach-first');assert.ok(!await box.isVisible());
     await p.click('[data-compare="0"]');assert.ok(await box.isVisible());
     pass('four-round model, alternate assumption, reset, negative delta and hidden hints '+width);
    }
   }
   assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
   pass(key+' closed-by-default explanations, anchors and no fabricated attempts '+width);
   await context.close();
  }
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
})().catch(e=>{report.errors.push(e.stack);console.error(e);report.status='fail';process.exitCode=1}).finally(async()=>{
 await b?.close(); fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)); console.log(report.status,report.checks.length);
});
