/* Run against the three self-authored examples, never a reader's own history.
 * Synthetic source revisions are confined to short-lived, offline browser contexts. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const aiNotice='AI生成参考答案，非官方答案，请结合教材与课程要求核对。';
const [book,subjects,prep,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Expected demo-general.html demo-subjects.html demo-preparation.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,checks:[],inputHashes:{},errors:[],remoteRequests:[],screenshots:[]};
for(const [name,file] of Object.entries({book,subjects,prep}))report.inputHashes[name]=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let browser;
async function ready(page,route){
 await page.waitForFunction(route=>DTH.ready&&!DTH.pending&&location.hash==='#'+route,route);
 await page.evaluate(()=>document.fonts.ready);
}
async function run(name,input,route,fn,width=1040){
 const context=await browser.newContext({offline:true,viewport:{width,height:750}});
 const p=await context.newPage();p.setDefaultTimeout(6500);
 p.on('pageerror',error=>report.errors.push(error.message));
 p.on('request',req=>{if(/^https?:/.test(req.url()))report.remoteRequests.push(req.url())});
 const row={name,status:'fail'};report.checks.push(row);
 try{
  await p.goto(pathToFileURL(input).href+'#'+route);
  await ready(p,route);
  assert.ok(await p.evaluate(()=>!!window.DTHRecall),'Missing recall mode');
  report.browser??=await p.evaluate(()=>navigator.userAgent);
  await fn(p);row.status='pass';
 }catch(e){report.errors.push(name+': '+e.stack)}
 finally{await context.close()}
}
async function shot(p,name){
 const file=path.join(out,name+'.png');await p.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
}

async function save(p){
 await p.evaluate(()=>DTHRecall.flush());
 await p.waitForFunction(()=>!DTH.pending&&!DTHRecall.dirty());
}
async function widthOK(p){
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Clipped page');
}
async function go(p,route){await p.evaluate(x=>DTH.go(x,false,{atStart:true}),route);await ready(p,route)}
async function makeNote(p,kind='note'){
 await p.locator('#k1 .lesson-body p').first().click();
 await p.click('[data-lib-create="'+kind+'"]');
 if(['note','doubt'].includes(kind)){
  await p.fill('#lib-text','我的核对逻辑 <img src=x> $x^2$');
 }
 await p.click('#lib-save');await p.waitForSelector('#lib-dialog',{state:'hidden'});
 await go(p,'library/'+kind);
 await p.click('[data-act=recall]');await p.waitForSelector('#rc-create');
}
async function check(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 await run('recall-concealed-before-reveal',book,'recall/ch1/k1',async p=>{
  const conf=await p.evaluate(()=>DTH.course.active.sections.k1.recall);
  const initial=await p.textContent('#main');
  assert.ok(initial.includes(conf.prompt)&&!initial.includes(conf.reason)&&!initial.includes(conf.hints[0]));
  assert.equal(await p.locator('#main .lesson-body,#rc-check').count(),0);
  await shot(p,'recall-first');await p.fill('#rc-input','先核对批次。');await p.click('#rc-hint');await save(p);
  assert.ok((await p.textContent('#main')).includes(conf.hints[0]));
  await p.reload();await ready(p,'recall/ch1/k1');
  assert.equal(await p.inputValue('#rc-input'),'先核对批次。');
  await p.click('#rc-submit');await p.waitForSelector('#rc-check');await save(p);
  assert.ok((await p.textContent('#rc-check')).includes(conf.reason));
  assert.ok((await p.innerText('#rc-check')).includes(aiNotice));
  await p.click('[data-rc-rate="2"]');await save(p);await p.reload();await ready(p,'recall/ch1/k1');
  assert.equal(await p.getAttribute('[data-rc-rate="2"]','aria-pressed'),'true');await shot(p,'recall-check');
  await p.click('#rc-reset');await save(p);assert.equal(await p.inputValue('#rc-input'),'');
  assert.equal(await p.locator('#rc-check').count(),0);
  assert.deepEqual(await p.evaluate(async()=>[(await DTH.db.list('attempts')).length,(await DTH.db.list('drafts')).length]),[0,0]);
 });
 await run('oral-self-compare-without-authored-task',book,'recall/ch1/k-recap',async p=>{
  assert.equal(await p.locator('#main .lesson-body').count(),0);
  await p.click('#rc-oral');await p.waitForSelector('#rc-check .lesson-body');await save(p);
  assert.ok((await p.textContent('#rc-check .lesson-body')).trim().length>0);
  assert.ok(!(await p.innerText('#rc-check')).includes(aiNotice));
  assert.equal(await p.locator('#rc-rating button').count(),4);
 });
 await run('prediction-select-reason-and-correction',subjects,'predict/models/s-models',async p=>{
  const c=await p.evaluate(()=>DTH.course.active.sections['s-models'].predict);
  assert.ok(!(await p.textContent('#main')).includes(c.reason));
  assert.equal(await p.locator('.experiment').count(),0);
  await p.check('[name=rc-choice][value="0"]');await p.fill('#rc-reason','只考虑新增投资');
  await save(p);await p.reload();await ready(p,'predict/models/s-models');
  assert.equal(await p.inputValue('#rc-reason'),'只考虑新增投资');
  assert.ok(await p.isChecked('[name=rc-choice][value="0"]'));await shot(p,'prediction');
  await p.click('#rc-submit');await p.waitForSelector('#rc-check .experiment');await save(p);
  assert.match(await p.textContent('#rc-check'),/再想|不同/);
  assert.ok((await p.innerText('#rc-check')).includes(aiNotice));
  assert.ok((await p.textContent('#rc-check')).includes(c.reason));await widthOK(p);
  await shot(p,'prediction-result');
  assert.ok(await p.evaluate(()=>document.querySelector('#rc-check h2').getBoundingClientRect().top>=document.querySelector('.study-tools').getBoundingClientRect().bottom),'Header covered feedback');
  assert.equal((await p.evaluate(()=>DTH.db.list('attempts'))).length,0);
 },1200);
 await run('all-five-predictions-score-only-reviewed-choices',subjects,'recall',async p=>{
  for(const id of ['math','accounting','theory','models','statistics']){
   await go(p,'predict/'+id+'/s-'+id);
   const correct=await p.evaluate(id=>DTH.course.active.sections['s-'+id].predict.correct,id);
   await p.check('[name=rc-choice][value="'+correct+'"]');
   await p.click('#rc-submit');await p.waitForSelector('#rc-check .experiment');
   assert.match(await p.textContent('#rc-check'),/一致/);await widthOK(p);
  }
 },390);
 await run('skip-and-retry',subjects,'chapter/math',async p=>{
  await p.click('[data-predict-link]');await p.waitForSelector('#rc-skip');
  await p.click('#rc-skip');await p.waitForSelector('#rc-check .experiment');
  assert.match(await p.innerText('#rc-check'),/未提交|跳过/);
  await p.click('#rc-reset');await save(p);assert.equal(await p.locator('.experiment').count(),0);
  await p.click('#rc-source');await p.waitForSelector('.lesson .experiment');
  assert.equal((await p.evaluate(()=>DTH.db.list('attempts'))).length,0);
 });
 await run('prep-narrow-dark-cards',prep,'recall/c1/ratio',async p=>{
  await p.evaluate(()=>{document.documentElement.dataset.theme='dark';document.documentElement.style.setProperty('--read','23px')});
  assert.equal(await p.locator('#nav a[href^="#prep-unit/"] span:visible').count(),0);
  assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('#rc-input')).fontSize),'23px');
  await p.fill('#rc-input','换算基数');await p.click('#rc-submit');await p.waitForSelector('#rc-check');
  await widthOK(p);await shot(p,'prep-review');await p.click('#rc-next');
  await ready(p,'recall/c1/weighted');await widthOK(p);await shot(p,'prep-next');
 },320);
 await run('note-custom-question-xss-and-removal',book,'chapter/ch1',async p=>{
  await makeNote(p);
  await p.fill('#rc-custom','测量时怎么核对？');await p.click('#rc-create');
  await p.waitForSelector('#rc-input');await save(p);
  assert.ok(!(await p.textContent('#main')).includes('我的核对逻辑'));
  await p.fill('#rc-input','核对原始数据');await save(p);
  await p.reload();await p.waitForSelector('#rc-input');
  assert.equal(await p.inputValue('#rc-input'),'核对原始数据');
  await p.click('#rc-submit');await p.waitForSelector('#rc-check .katex');await save(p);
  assert.equal(await p.locator('#rc-check img').count(),0);
  assert.ok((await p.textContent('#rc-check')).includes('我的核对逻辑 <img src=x>'));
  assert.ok(!(await p.innerText('#rc-check')).includes(aiNotice));
  await go(p,'recall/personal');assert.equal(await p.locator('#rc-check').count(),1);
  await p.click('#rc-drop');await save(p);await go(p,'recall/personal');
  assert.equal(await p.locator('#rc-input').count(),0);
  await go(p,'library/note');assert.equal(await p.locator('.lib-entry').count(),1);
 });
 await run('active-and-note-backup-new-profile-repeat-import',book,'chapter/ch1',async p=>{
  await makeNote(p);await p.fill('#rc-custom','备用卡的提问');await p.click('#rc-create');
  await p.fill('#rc-input','我的原回答');await p.click('#rc-submit');await p.click('[data-rc-rate="0"]');await save(p);
  await go(p,'recall/ch1/k1');await p.fill('#rc-input','正在回忆');await p.click('#rc-hint');await save(p);
  const pack=await p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
  const first=await p.evaluate(async()=>(await DTH.activeStore.list()).map(r=>r.id));
  assert.ok(first.length>=5);
  const blank=await browser.newContext({offline:true});
  try{
   const b=await blank.newPage();b.setDefaultTimeout(5000);
   b.on('pageerror',e=>report.errors.push(e.message));
   b.on('request',req=>{if(/^https?:/.test(req.url()))report.remoteRequests.push(req.url())});
   await b.goto(pathToFileURL(book).href+'#recall/ch1/k1');await ready(b,'recall/ch1/k1');
   assert.equal(await b.inputValue('#rc-input'),'');
   const stats=await b.evaluate(async pack=>{
    const x=await DTH.db.importBackup(pack),y=await DTH.db.importBackup(pack);
    return [x.added,y.added,(await DTH.activeStore.list()).map(r=>r.id)];
   },pack);
   assert.ok(stats[0]>0);assert.equal(stats[1],0);assert.deepEqual(stats[2],first);
   await b.reload();await ready(b,'recall/ch1/k1');
   assert.equal(await b.inputValue('#rc-input'),'正在回忆');
   assert.equal(await b.locator('.rc-hint').count(),1);
   await go(b,'recall/personal');
   assert.equal(await b.innerText('#recall-view h1'),'备用卡的提问');
   assert.match(await b.innerText('.rc-mine'),/我的原回答/);
   assert.equal(await b.getAttribute('[data-rc-rate="0"]','aria-pressed'),'true');
  }finally{await blank.close()}
 });
 await run('personal-card-stale-source-needs-review',book,'chapter/ch1',async p=>{
  await makeNote(p);await p.click('#rc-create');await p.fill('#rc-input','此前的回答');await save(p);
  await go(p,'library/note');await p.click('[data-act=edit]');await p.fill('#lib-text','更新核对条件');
  await p.click('#lib-save');await p.waitForSelector('#lib-dialog',{state:'hidden'});
  await go(p,'recall/personal');
  assert.equal(await p.locator('#rc-input').count(),0);assert.match(await p.innerText('#main'),/已更新/);
  await go(p,'library/note');await p.click('[data-act=recall]');await p.waitForSelector('#rc-create');
  assert.match(await p.innerText('#main'),/已修订/);await p.click('#rc-create');await save(p);
  assert.equal(await p.inputValue('#rc-input'),'');
  assert.ok(await p.evaluate(async()=>(await DTH.activeStore.list()).some(r=>r.data.input==='此前的回答')));
 });
 await run('highlight-user-selected-cloze',book,'chapter/ch1',async p=>{
  const para=p.locator('#k1 .lesson-body p').first();
  await para.click();await p.click('[data-lib-color=green]');await p.waitForSelector('mark.k-stroke');
  await go(p,'library/highlight');await p.click('[data-act=recall]');await p.waitForSelector('#rc-cut');
  const word=await p.locator('#rc-quote').evaluate(el=>{el.setSelectionRange(1,6);return el.value.slice(1,6)});
  await p.click('#rc-cut');await p.click('#rc-create');await p.waitForSelector('#rc-input');
  assert.ok(!(await p.innerText('#main')).includes(word));assert.ok(await p.locator('.rc-gap').count()>0);
  await p.click('#rc-oral');await p.waitForSelector('#rc-check');assert.ok((await p.innerText('#rc-check')).includes(word));
  await p.click('#rc-source');await p.waitForSelector('#k1 mark.k-stroke');await widthOK(p);
 },390);
 await run('math-card-hidden-until-reveal',subjects,'chapter/math',async p=>{
  await p.locator('.lesson-body .formula').first().click();await p.click('[data-lib-color=blue]');
  await p.waitForSelector('.formula[data-lib-count]');
  await go(p,'library/highlight');await p.click('[data-act=recall]');await p.click('#rc-create');
  await p.waitForSelector('#rc-input');assert.equal(await p.locator('#main .katex').count(),0);
  await p.click('#rc-oral');await p.waitForSelector('#rc-check .katex');
  assert.equal(await p.locator('#rc-check .katex-error').count(),0);await widthOK(p);
 },390);
 for(const kind of ['doubt','favorite'])await run(kind+'-to-personal-recall',book,'chapter/ch1',async p=>{
  await makeNote(p,kind);await p.click('#rc-create');await p.waitForSelector('#rc-input');
  await p.click('#rc-oral');await p.waitForSelector('#rc-check');await widthOK(p);await save(p);
  await go(p,'recall/personal');assert.equal(await p.locator('#rc-rating').count(),1);
 });
}

check().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 report.status=report.checks.length&&report.checks.every(x=>x.status==='pass')&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
