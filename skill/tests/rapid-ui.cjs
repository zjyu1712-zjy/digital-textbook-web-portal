/* Offline durability after a real wheel event. This test only opens the authored
   subjects example, using an isolated profile and no existing browser data.
   The interval is measured up to the reload/close request, not OS process exit. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [file,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Usage: node tests/rapid-ui.cjs demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',offline:true,opening:'file://',errors:[],remoteRequests:[],checks:[],screenshots:[],
 sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
 timing:'ms from first scroll event to the reload or close request. Pixel errors are restored minus requested scrollY.',
 scope:'One 390px viewport, vertical wheel, orderly reload, tab closure and persistent browser restart. No forced termination.'};
const profile=fs.mkdtempSync(path.join(out,'rapid-profile-'));
const url=pathToFileURL(file).href;
let ctx,p;
async function frame(){
 await p.waitForFunction(()=>window.DTH?.ready&&DTH.pending===0);
 await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
}
async function openPage(fragment=''){
 p=ctx.pages()[0]||await ctx.newPage();
 p.setDefaultTimeout(10000);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/i.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(url+fragment);await frame();
}
async function start(fragment=''){
 ctx=await chromium.launchPersistentContext(profile,{offline:true,viewport:{width:390,height:730},headless:true,
  executablePath:process.env.BROWSER_EXECUTABLE});
 await openPage(fragment);
 report.browser=await p.evaluate(()=>navigator.userAgent);
}
async function trial(operation,pause,i){
 const entry={name:operation+'-'+pause+'ms-'+i,operation,requestedMs:pause,status:'fail'};
 report.checks.push(entry);
 if(!p.url().endsWith('#chapter/math')){
  await p.goto(url+'#chapter/math');await frame();
 }
 const target='#s-math .lesson-body > p:first-child';
 await p.locator(target).evaluate(el=>el.scrollIntoView({block:'start'}));await frame();
 // Establish a different, fully persisted starting position for each trial.
 await p.waitForTimeout(260);
 await p.waitForFunction(async()=>Math.abs((await DTH.db.get('settings','position'))?.y-scrollY)<1);
 await p.mouse.move(160,580);
 entry.start=await p.evaluate(()=>{
  window.__rapidScroll=null;
  window.addEventListener('scroll',()=>{window.__rapidScroll={start:performance.now(),wall:Date.now()}},{once:true});
  return scrollY;
 });
 await p.mouse.wheel(0,125+8*i);
 const sample=await p.evaluate(async delay=>{
  const initial=performance.now();
  while(!window.__rapidScroll&&performance.now()-initial<1500)await new Promise(r=>requestAnimationFrame(r));
  if(!window.__rapidScroll)throw Error('No scroll event received');
  const {start,wall}=window.__rapidScroll;
  await new Promise(r=>setTimeout(r,Math.max(0,delay-(performance.now()-start))));
  return {target:scrollY,delayMs:Math.round(performance.now()-start),wall};
 },pause);
 entry.target=sample.target;entry.delayMs=sample.delayMs;
 assert.ok(entry.target-entry.start>100&&entry.start>300,'Page is not in a useful scroll range');
 entry.requestMs=Date.now()-sample.wall;
 if(operation==='reload'){
  await p.reload();await frame();
 }else if(operation==='close-tab'){
  await p.close();await openPage();
 }else{
  await ctx.close();ctx=null;await start();
 }
 await p.waitForTimeout(270);
 Object.assign(entry,await p.evaluate(async()=>({actual:scrollY,persisted:(await DTH.db.get('settings','position'))?.y,hash:location.hash})));
 entry.delta=entry.actual-entry.target;
 entry.persistedDelta=entry.persisted-entry.target;
 // If the runner was so busy that a short trial effectively became a control,
 // keep the result as an explicit timing error instead of counting a false pass.
 const timingOK=pause===340?entry.requestMs>=330:entry.requestMs>=60&&entry.requestMs<200;
 if(!timingOK)entry.detail='Requested interval was outside the test window';
 entry.status=timingOK&&Math.abs(entry.delta)<2&&Math.abs(entry.persistedDelta)<2&&entry.hash==='#chapter/math'?'pass':'fail';
}
async function run(){
 await start('#chapter/math');
 for(const mode of ['reload','close-tab','reopen-process']){
  await trial(mode,340,0);
  for(let i=1;i<=4;i++)await trial(mode,70,i);
 }
}
run().catch(e=>report.errors.push(e.message)).finally(async()=>{
 try{
  if(ctx)await ctx.close();
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:4,retryDelay:150});
 }catch(e){report.errors.push(e.message)}
 const failures=report.checks.filter(c=>c.status!=='pass').length;
 report.status=report.checks.length===15&&!failures&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,failures,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
