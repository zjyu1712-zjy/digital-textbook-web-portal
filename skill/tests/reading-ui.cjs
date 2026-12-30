/* Exercise the bundled public demos in isolated offline profiles. No user records. */
'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,prep,out,old]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Usage: node tests/reading-ui.cjs demo-general.html demo-preparation.html output-directory [old-demo-preparation.html]');
fs.mkdirSync(out,{recursive:true});
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,checks:[],errors:[],remoteRequests:[],screenshots:[],
 inputHashes:{book:hash(book),prep:hash(prep),old:old?hash(old):null},
 visualReview:{status:'unverified',note:'Rendered viewports only. Inspect screenshots separately.'}};
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'dth-reading-'));
const pass=name=>report.checks.push({name,status:'pass'});
let context;
async function ready(p,route){
 await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),route);
 await p.evaluate(()=>document.fonts.ready);
}
async function open(file,width,profile){
 if(context)await context.close();
 context=await chromium.launchPersistentContext(path.join(scratch,profile),{headless:true,offline:true,
   viewport:{width,height:width<500?844:960},...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 await context.route(/^https?:\/\//,r=>r.abort());
 const p=await context.newPage();
 p.setDefaultTimeout(9000);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href);await ready(p);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 assert.equal(await p.locator('#storage-state').innerText(),'本地存储可用');
 return p;
}
async function fit(p){
 await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.deepEqual(await p.evaluate(()=>[document.documentElement.scrollWidth>innerWidth+1,
   document.querySelectorAll('.katex-error').length,Array.from(document.querySelectorAll('.lab-controls,.lab-results,.term-bar,.story-controls,.big-idea,.lesson-body>p'))
   .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>el.className)]),[false,0,[]]);
}
async function shot(p,name){
 await p.evaluate(()=>scrollTo(0,0));await fit(p);
 const dest=path.join(out,name+'-'+p.viewportSize().width+'.png');
 await p.screenshot({path:dest,fullPage:true,animations:'disabled'});
 report.screenshots.push(dest);
}
async function navigate(p,route){
 const menu=p.locator('#reader-menu');
 if(p.viewportSize().width===390){
   await menu.click();assert.equal(await menu.getAttribute('aria-expanded'),'true');
   await p.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');
   await menu.click();
 }
 const a=p.locator('#nav a[href="#'+route+'"]');
 await a.click();await ready(p,route);
 assert.equal(await a.getAttribute('aria-current'),'page');
 assert.equal(await menu.getAttribute('aria-expanded'),'false');
}
async function go(p,route){await p.evaluate(r=>DTH.go(r),route);await ready(p,route)}
const records=p=>p.evaluate(async()=>({
 attempts:await DTH.db.list('attempts'),drafts:await DTH.db.list('drafts'),events:await DTH.db.list('events')
}));
async function checkBody(p,s){
 const body=p.locator('.lesson-body').first();
 assert.ok(await body.isVisible());
 // Compare with the public input fields, not an HTML string made by the same renderer.
 const text=await body.textContent();
 function check(blocks){
  for(const b of blocks){
   if(b.text)assert.ok(text.includes(b.text),s.id+' missing text '+b.text.slice(0,20));
   if(b.tex)assert.ok(text.includes(b.tex),s.id+' missing formula '+b.tex);
   if(b.type==='table')for(const cell of [...b.columns,...b.rows.flat()])assert.ok(text.includes(String(cell)));
   if(b.type==='details'){assert.ok(text.includes(b.title));check(b.blocks)}
  }
 }
 check(s.blocks);
 assert.equal(await body.locator('p').first().isVisible(),true);
 assert.equal(await p.locator('.big-idea').first().textContent(),s.teaching.question);
 assert.equal(await p.locator('.tutorial-lead').first().textContent(),s.teaching.lead);
}
async function explore(p,id,name){
 const s=await p.evaluate(id=>DTH.course.chapters.flatMap(c=>c.sections).find(s=>s.id===id),id);
 const t=s.teaching;await checkBody(p,s);await shot(p,name);
 const term=p.locator('.glossary').first().locator('.term'),definition=p.locator('.glossary').first().locator('.term-text:visible');
 assert.equal(await term.count(),t.terms.length);assert.equal(await definition.count(),0);
 for(const [i,entry] of t.terms.entries()){
   await term.nth(i).click();assert.equal(await term.nth(i).getAttribute('aria-expanded'),'true');
   assert.equal(await definition.count(),1);assert.ok((await definition.textContent()).includes(entry.meaning));
 }
 await term.last().press('Enter');assert.equal(await definition.count(),0);
 const check=p.locator('.reflect details').first();
 assert.equal(await check.getAttribute('open'),null);assert.ok(!(await check.locator('p').isVisible()));
 await check.locator('summary').click();assert.equal(await check.locator('p').innerText(),t.check.reason);
 await check.locator('summary').click();
 const size=()=>p.locator('.lesson-body p').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
 const initial=await size();assert.ok(initial>=16);
 const zoom=p.locator('#read-zoom');await zoom.click();assert.ok(await size()>initial);await fit(p);
 await zoom.click();assert.equal(await size(),initial);
 pass(name+'-body-glossary-reflection-zoom-'+p.viewportSize().width);
 return s;
}
async function bookFlow(width){
 const p=await open(book,width,'general-'+width),before=await records(p);
 await navigate(p,'chapter/ch1');
 const chain=(await explore(p,'k1','chain')).teaching.story;
 const nodes=p.locator('.story-chain .story-node'),details=p.locator('.story-chain .story-detail:visible');
 assert.equal(await nodes.count(),chain.nodes.length);
 for(const [i,node] of chain.nodes.entries()){
  await nodes.nth(i).click();assert.equal(await nodes.nth(i).getAttribute('aria-pressed'),'true');
  assert.equal(await details.count(),1);assert.equal(await details.locator('.story-text').textContent(),node.text);
 }
 const all=p.locator('.story-chain .story-all');
 await all.click();assert.equal(await details.count(),chain.nodes.length);await fit(p);
 await all.click();assert.equal(await details.count(),1);assert.equal(await nodes.last().getAttribute('aria-pressed'),'true');
 pass('chain-nodes-expand-and-restore-'+width);
 await navigate(p,'chapter/ch2');
 const steps=(await explore(p,'k-mean','steps')).teaching.story.steps;
 const visible=p.locator('.story-steps .story-step:visible');
 assert.equal(await visible.count(),1);assert.ok(await p.isDisabled('.story-prev'));
 for(const [i,step] of steps.entries()){
   if(i)await p.click('.story-next');
   assert.equal(await visible.count(),i+1);
   assert.equal(await visible.last().locator('.story-text').textContent(),step.text);
   assert.ok((await visible.last().locator('.story-why').textContent()).includes(step.why));
   if(step.tex)assert.equal(await visible.last().locator('.katex').count(),1);
 }
 assert.ok(await p.isDisabled('.story-next'));await p.click('.story-prev');
 assert.equal(await visible.count(),steps.length-1);
 await p.click('.story-all');assert.equal(await visible.count(),steps.length);await shot(p,'steps-open');
 await p.click('.story-all');assert.equal(await visible.count(),steps.length-1);
 assert.deepEqual(await records(p),before);pass('derivation-next-prev-full-no-attempt-'+width);
}
async function result(p,a,b){
 assert.equal(await p.locator('.lab-result-1').innerText(),a);
 assert.equal(await p.locator('.lab-result-2').innerText(),b);
}
async function prepFlow(width){
 const p=await open(prep,width,'prep-'+width),before=await records(p);
 await navigate(p,'prep-unit/u1');const s=await explore(p,'ratio','ratio');
 const cell=p.locator('.lesson-body td').filter({hasText:'(25−20)÷20=25%'});
 assert.equal(await cell.evaluate(el=>{
  const end=el.lastChild,r=document.createRange();
  r.setStart(end,end.textContent.length-3);r.setEnd(end,end.textContent.length);
  return r.getClientRects().length;
 }),1,'Keep 25% together at '+width+'px');
 await result(p,'10','50%');assert.equal(await p.locator('.lab-gain').count(),10);
 await p.click('.lab-preset');await result(p,'5','25%');
 await p.press('.lab-slider','ArrowRight');await result(p,'6','30%');
 await p.press('.lab-slider','Home');await result(p,'−20','−100%');assert.equal(await p.locator('.lab-lost').count(),20);
 await p.press('.lab-slider','End');await result(p,'80','400%');await fit(p);
 await p.click('.lab-reset');await result(p,'10','50%');await checkBody(p,s);
 pass('percentage-keyboard-extremes-reset-'+width);
 for(const id of ['u1','u2']){
  if(id==='u2'){await navigate(p,'prep-unit/u2');await explore(p,'weighted','weighted')}
  const unit=await p.evaluate(id=>DTH.course.preparation.units.find(u=>u.id===id),id);
  const links=()=>p.locator('#prep-unit-questions a').evaluateAll(as=>as.map(a=>a.hash.slice('#question/'.length)));
  assert.deepEqual(await links(),unit.questionIds);
  await p.selectOption('#prep-unit-filter','representative');assert.deepEqual(await links(),unit.representativeQuestionIds);
  await p.selectOption('#prep-unit-filter','all');assert.deepEqual(await links(),unit.questionIds);
 }
 pass('complete-and-representative-exercise-links-'+width);
 await result(p,'70','17.5');await p.click('.lab-preset');await result(p,'30','15');
 await p.press('.lab-slider','ArrowRight');await result(p,'50','≈ 16.67');
 await p.press('.lab-slider','End');await result(p,'210','≈ 19.09');await fit(p);
 await p.click('.lab-reset');await result(p,'70','17.5');
 assert.deepEqual(await records(p),before);pass('weighted-mean-rounding-no-attempt-'+width);
 // Memory-only variations are separate from both delivered demos.
 await p.evaluate(()=>{
  const t=DTH.course.chapters[0].sections[0].teaching;
  t.lab={kind:'market',demand:100,supply:10,demandSlope:2,supplySlope:1,shift:0};
  t.question='合成组件测试 · 需求平移后，均衡点如何变化？';
  t.lead='供给保持不变。这里仅检查模型组件。';
 });
 await go(p,'prep-unit/u1');await result(p,'30','40');
 const dot=()=>p.locator('.lab-chart .lab-now').evaluate(e=>[Number(e.getAttribute('cx')),Number(e.getAttribute('cy'))]);
 const [x,y]=await dot();await p.click('.lab-preset');await result(p,'≈ 33.33','≈ 43.33');
 const [x2,y2]=await dot();assert.ok(x2>x&&y2<y);await fit(p);
 await p.press('.lab-slider','Home');await result(p,'≈ 23.33','≈ 33.33');
 const [x3,y3]=await dot();assert.ok(x3<x&&y3>y);
 pass('synthetic-market-equilibrium-and-axes-'+width);
 const probe='<img src=x onerror="window.badMarkup=true">';
 await p.evaluate(value=>{
  const t=DTH.course.chapters[0].sections[0].teaching;
  t.question=value;t.terms[0].meaning=value;t.check.reason=value;t.lab={kind:'ratio',base:0,current:10};
 },probe);
 await go(p,'prep-unit/u1');await result(p,'10','无定义');
 await p.locator('.term').first().click();await p.locator('.reflect summary').first().click();
 for(const sel of ['.big-idea','.term-text:visible','.reflect details p'])
   assert.ok((await p.locator(sel).first().textContent()).includes(probe));
 assert.equal(await p.locator('.tutorial img,.reflect img').count(),0);
 assert.equal(await p.evaluate(()=>Boolean(window.badMarkup)),false);
 assert.deepEqual(await records(p),before);pass('synthetic-escaped-text-zero-base-'+width);
}
async function overlappingWrites(){
 const p=await open(prep,1280,'overlap');
 await go(p,'question/q1');
 await p.evaluate(()=>{
  const commit=DTH.db.saveDraft.bind(DTH.db);
  let count=0;
  DTH.db.saveDraft=async d=>{
   if(++count===2)await new Promise(resolve=>{window.releaseDraft=resolve});
   return commit(d);
  };
  const options=document.querySelectorAll('#answer-form input[type=radio]');
  options[0].click();options[1].click();
  document.querySelector('[data-prep-state="unclear"]').click();
 });
 await p.waitForFunction(()=>typeof window.releaseDraft==='function');
 assert.match(await p.innerText('#question-status'),/正在保存/);
 await p.evaluate(()=>window.releaseDraft());
 await ready(p);
 assert.match(await p.innerText('#question-status'),/已保存/);
 assert.equal(await p.getAttribute('[data-prep-state="unclear"]','aria-pressed'),'true');
 await p.reload();await ready(p,'question/q1');
 assert.ok(await p.locator('#answer-form input[type=radio]').nth(1).isChecked());
 assert.equal(await p.getAttribute('[data-prep-state="unclear"]','aria-pressed'),'true');
 assert.equal((await records(p)).drafts.length,1);
 pass('latest-draft-and-overlapping-reading-write-restore-together');
}
async function migration(){
 const entry=path.join(scratch,'upgrade.html');
 fs.copyFileSync(old,entry);
 let p=await open(entry,1280,'upgrade');
 const previous=await p.evaluate(()=>DTH.course.version);
 assert.ok(['1.6.1','2.0.0','2.1.0','2.1.1','2.2.0','2.2.1','2.3.0','2.4.0','2.5.0','2.6.0','2.7.0','2.8.0','2.9.0','3.0.0','3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(previous));
 await go(p,'question/q1');await p.locator('#answer-form input[type=radio]').first().check();
 await p.click('#answer-form button[type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').textContent.startsWith('已提交'));
 await go(p,'question/q2');await p.locator('#answer-form input[type=radio]').nth(1).check();await ready(p);
 await p.click('[data-prep-state="unclear"]');
 await p.waitForFunction(()=>DTH.pending===0&&document.querySelector('[data-prep-state="unclear"]').getAttribute('aria-pressed')==='true');
 const before=await records(p);assert.equal(before.attempts.length,1);
 const identity=()=>p.evaluate(()=>[DTH.course.id,DTH.course.questions.map(q=>[q.id,q.version,q.answer.version])]);
 const keys=await identity();
 await context.close();context=null;
 fs.copyFileSync(prep,entry);p=await open(entry,1280,'upgrade');
 assert.equal(await p.evaluate(()=>DTH.course.version),'3.7.0');
 assert.deepEqual(await identity(),keys);assert.deepEqual(await records(p),before);
 assert.equal(await p.evaluate(()=>location.hash),'#question/q2');
 assert.ok(await p.locator('#answer-form input[type=radio]').nth(1).isChecked());
 assert.equal(await p.getAttribute('[data-prep-state="unclear"]','aria-pressed'),'true');
 assert.equal(await p.innerText('#answer-slot'),'');
 await go(p,'history/q1');assert.ok(await p.locator('.history-card').count()>0);
 pass(previous+'-same-file-reopen-keeps-position-draft-reading-event-and-submission');
}
(async()=>{try{
 for(const width of [1440,390]){await bookFlow(width);await prepFlow(width)}
 await overlappingWrites();
 if(old)await migration();else report.migration='unverified: previous prep HTML not supplied';
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
 pass('file-offline-no-page-errors-or-remote-requests');report.status='pass';
}catch(e){report.status='fail';report.error=e.stack;process.exitCode=1}
finally{
 if(context)await context.close();
 fs.rmSync(scratch,{recursive:true,force:true});
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,error:report.error}));
}})();
