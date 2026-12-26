/* Real Chromium rendering with touch emulation. No assertion implies a physical handset test. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Usage: node tests/mobile-ui.cjs demo-general.html demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const digest=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,device:'Chromium mobile viewport with touch emulation',
 inputHashes:{book:digest(book),subjects:digest(subjects)},checks:[],errors:[],remoteRequests:[],screenshots:[],
 visualReview:{status:'unverified',note:'Review the screenshots separately.'}};
const frame=p=>p.evaluate(async()=>{
 await document.fonts.ready;
 for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
});
async function ready(p,route){
 await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),route);
 await frame(p);
}
async function go(p,r){await p.evaluate(r=>DTH.go(r),r);await ready(p,r)}
async function fit(p){
 await frame(p);
 const errors=await p.evaluate(()=>{
  const bad=[];
  if(document.documentElement.scrollWidth>innerWidth+1)bad.push('page');
  for(const el of document.querySelectorAll('header,#reader-side,.study-tools,.pref-body,#reader-preferences,.pref-slider,.pref-select select')){
   if(el.clientWidth&&el.scrollWidth>el.clientWidth+2)bad.push(el.id||el.className||el.tagName);
  }
  return bad;
 });
 assert.deepEqual(errors,[],'horizontal overflow in '+errors);
}
async function shot(p,name){
 const file=path.join(out,name+'.png');
 await frame(p);await p.screenshot({path:file,animations:'disabled'});
 report.screenshots.push(file);
}
async function target(p,selector){
 const b=await p.locator(selector).boundingBox();
 assert.ok(b&&b.width>=43.9&&b.height>=43.9,selector+' has a small touch area '+JSON.stringify(b));
}
async function gesture(p,x,y,dy){
 const cdp=await p.context().newCDPSession(p);
 try{
  const touch=(type,offset)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y+offset}]});
  await touch('touchStart',0);
  for(let i=1;i<=8;i++){await touch('touchMove',Math.round(dy*i/8));await p.waitForTimeout(18)}
  await p.waitForTimeout(90);await touch('touchEnd');await p.waitForTimeout(180);
 }finally{await cdp.detach()}
 await frame(p);
}
let browser;
async function check(name,src,width,height,fn,blocked=false){
 const ctx=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true,offline:true,deviceScaleFactor:1});
 let p;
 try{
  if(blocked)await ctx.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:undefined}));
  p=await ctx.newPage();p.setDefaultTimeout(4800);
  p.on('pageerror',e=>report.errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
  await p.goto(pathToFileURL(src).href);await ready(p);
  if(!report.browser)report.browser=await p.evaluate(()=>navigator.userAgent);
  assert.ok(await p.evaluate(()=>navigator.maxTouchPoints>0));
  await fn(p);await fit(p);
  report.checks.push({name,status:'pass'});
 }catch(e){
  report.checks.push({name,status:'fail',detail:String(e.message)});
  if(p)await shot(p,'failure-'+name).catch(()=>{});
 }finally{await ctx.close()}
}
(async()=>{
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
 await check('touch-targets-320',book,320,568,async p=>{
  await go(p,'chapter/ch1');await shot(p,'chapter-320');
  for(const s of ['#reader-menu','#read-zoom','#read-prefs','[data-mode="focus"]'])await target(p,s);
  const b=await p.locator('header').boundingBox();assert.ok(b.height<72,'controls wrap to two rows');
  await p.tap('#read-prefs');await shot(p,'preferences-320');
  for(const s of ['#pref-close','#pref-reset','#pref-font','#pref-theme','[data-palette="paper"]','#pref-size'])await target(p,s);
  await p.tap('[data-palette="paper"]');await ready(p);await p.tap('#pref-close');
  await p.reload();await ready(p,'chapter/ch1');assert.equal(await p.getAttribute('html','data-theme'),'paper');
 });
 await check('menu-after-viewport-change',book,390,844,async p=>{
  await go(p,'chapter/ch1');await p.tap('#reader-menu');await frame(p);
  assert.equal(await p.getAttribute('#reader-menu','aria-expanded'),'true');
  await p.setViewportSize({width:1024,height:500});await frame(p);
  assert.equal(await p.getAttribute('#reader-menu','aria-expanded'),'false');
  assert.ok(await p.isVisible('#reader-side'));
  await p.setViewportSize({width:390,height:844});await frame(p);
  assert.equal(await p.isVisible('#reader-side'),false);
  await p.tap('[data-mode="focus"]');await ready(p);
  assert.ok((await p.evaluate(()=>location.hash)).startsWith('#focus/'));
 });
 await check('storage-warning-menu-geometry',book,320,568,async p=>{
  await go(p,'chapter/ch1');await p.tap('#reader-menu');await shot(p,'menu-no-storage-320');
  assert.match(await p.innerText('#storage-state'),/不可用/);
  const h=await p.locator('header').boundingBox(),m=await p.locator('#reader-side').boundingBox();
  assert.ok(m.y>=h.y+h.height-1&&m.y+m.height<=569,'menu overlaps the storage warning');
  await p.tap('#search');assert.equal(await p.evaluate(()=>document.activeElement.id),'search');
  await p.fill('#search','平均');await p.locator('#search-results a').first().waitFor();
  await p.locator('#search-results a').first().tap();await ready(p);
  assert.equal(await p.getAttribute('#reader-menu','aria-expanded'),'false');
 },true);
 // With four tabs the 390 px exposed strip now sits above the recall button.
 // Keep testing recap at a width where the dimmed part actually covers it, too.
 await check('menu-tap-outside-does-not-activate-underlying-recap',book,568,740,async p=>{
  await go(p,'chapter/ch1');await p.tap('#reader-menu');await frame(p);
  const t=await p.locator('[data-mode="recap"]').boundingBox(),m=await p.locator('#reader-side').boundingBox();
  assert.ok(t.x+t.width>m.x+m.width+8);
  await p.touchscreen.tap(Math.round(t.x+t.width-8),Math.round(t.y+t.height/2));await ready(p);
  assert.equal(await p.getAttribute('#reader-menu','aria-expanded'),'false');
  assert.equal(await p.evaluate(()=>location.hash),'#chapter/ch1');
  await p.tap('[data-mode="recap"]');await ready(p);
  assert.ok((await p.evaluate(()=>location.hash)).startsWith('#recap'));
 });
 await check('menu-tap-outside-does-not-activate-underlying-mode',book,390,844,async p=>{
  await go(p,'chapter/ch1');await p.tap('#reader-menu');await frame(p);
  const t=await p.locator('[data-mode="recall"]').boundingBox(),m=await p.locator('#reader-side').boundingBox();
  assert.ok(t.x+t.width>m.x+m.width+8);
  await p.touchscreen.tap(Math.round(t.x+t.width-8),Math.round(t.y+t.height/2));await ready(p);
  assert.equal(await p.getAttribute('#reader-menu','aria-expanded'),'false');
  assert.equal(await p.evaluate(()=>location.hash),'#chapter/ch1');
  await p.tap('[data-mode="recall"]');await ready(p);
  assert.ok((await p.evaluate(()=>location.hash)).startsWith('#recall'));
 });
 await check('modal-background-locked-while-swipe',subjects,740,360,async p=>{
  await go(p,'focus/math/s-math');
  await p.evaluate(()=>scrollTo(0,220));await frame(p);
  await p.tap('#read-prefs');await shot(p,'preferences-740');
  const initial=await p.evaluate(()=>scrollY);
  assert.ok(initial>100);
  await gesture(p,8,268,-155);
  assert.ok(await p.isVisible('#reader-preferences'));
  assert.ok(Math.abs(await p.evaluate(()=>scrollY)-initial)<2,'outside gesture scrolled the textbook');
  await p.tap('#pref-close');await frame(p);
  await gesture(p,10,270,-120);
  assert.ok((await p.evaluate(()=>scrollY))>initial+55,'textbook did not unlock');
 });
 await check('short-landscape-settings-and-portrait-return',subjects,568,320,async p=>{
  await go(p,'focus/math/s-math');await p.tap('#read-prefs');await frame(p);
  await shot(p,'preferences-568');await fit(p);
  const box=await p.locator('.pref-body').boundingBox();
  const first=await p.locator('#pref-size').boundingBox();
  assert.ok(first.y+first.height<=box.y+box.height+1,'font size hidden in landscape');
  const before=await p.inputValue('#pref-size');
  await p.touchscreen.tap(Math.round(first.x+first.width*.78),Math.round(first.y+first.height/2));
  await ready(p);
  const after=await p.inputValue('#pref-size');assert.notEqual(after,before);
  await p.setViewportSize({width:320,height:568});await frame(p);await fit(p);
  assert.equal(await p.inputValue('#pref-size'),after);
  await p.locator('#pref-math').scrollIntoViewIfNeeded();await shot(p,'sliders-320');
  await p.tap('#pref-close');await frame(p);
  assert.equal(await p.evaluate(()=>location.hash),'#focus/math/s-math');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'read-prefs');
  await p.reload();await ready(p,'focus/math/s-math');await p.tap('#read-prefs');
  assert.equal(await p.inputValue('#pref-size'),after);
  await p.tap('#pref-reset');await ready(p);assert.equal(await p.inputValue('#pref-size'),'16');
 });
 await check('menu-keyboard-and-internal-scroll',subjects,568,320,async p=>{
  await go(p,'focus/math/s-math');await p.tap('#reader-menu');await frame(p);
  await shot(p,'menu-568');
  // Wait for the drawer to own the touch point. A compositor scroll can
  // update the main-thread offset after the gesture has ended under load.
  await p.waitForFunction(()=>{
   const menu=document.getElementById('reader-side');
   return document.getElementById('reader-menu').getAttribute('aria-expanded')==='true'&&
     menu.contains(document.elementFromPoint(180,280))&&menu.scrollHeight-menu.clientHeight>50;
  });
  const initial=await p.evaluate(()=>scrollY);
  assert.equal(await p.evaluate(()=>document.getElementById('reader-side').scrollTop),0);
  await gesture(p,180,280,-145);
  await p.waitForFunction(()=>document.querySelector('#reader-side').scrollTop>50);
  assert.ok(await p.evaluate(()=>document.querySelector('#reader-side').scrollTop>50));
  report.menuScroll=await p.evaluate(y=>({pixels:document.querySelector('#reader-side').scrollTop,background:scrollY-y}),initial);
  assert.ok(Math.abs(await p.evaluate(()=>scrollY)-initial)<2);
  await p.keyboard.press('Escape');await ready(p,'focus/math/s-math');
  assert.equal(await p.getAttribute('#reader-menu','aria-expanded'),'false');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'reader-menu');
  await p.tap('#reader-menu');await p.tap('#nav a[href="#chapter/accounting"]');await ready(p,'chapter/accounting');
  assert.equal(await p.getAttribute('#reader-menu','aria-expanded'),'false');
 });
 report.status=report.errors.length||report.remoteRequests.length||report.checks.some(c=>c.status!=='pass')?'fail':'pass';
})().catch(e=>{report.status='fail';report.errors.push(String(e.stack||e))}).finally(async()=>{
 if(browser)await browser.close();
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,failed:report.checks.filter(c=>c.status==='fail'),errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
