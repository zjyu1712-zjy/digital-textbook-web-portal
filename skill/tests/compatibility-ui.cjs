/* Exercise real exports and UI imports in separate offline browser contexts.
 * Usage: node tests/compatibility-ui.cjs demo-general.html old-2.2.1/demo-general.html output-dir
 */
'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,old,out]=process.argv.slice(2).map(s=>path.resolve(s));
if(!out)throw Error('Expected current example, previous example, and new output directory');
fs.mkdirSync(out,{recursive:true});
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={opening:'file://',offline:true,status:'unverified',checks:[],errors:[],remoteRequests:[],screenshots:[],
 inputHashes:{book:digest(fs.readFileSync(book)),old:digest(fs.readFileSync(old))}};
const pass=name=>report.checks.push({name,status:'pass'});
let browser;
async function ready(p,route){
 await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),route);
}
async function open(file=book){
 const c=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:900,height:720}});
 const p=await c.newPage();p.setDefaultTimeout(9000);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href);await ready(p);
 assert.ok(await p.evaluate(()=>DTH.db?.writable));
 report.browser=await p.evaluate(()=>navigator.userAgent);
 return p;
}
async function go(p,route){await p.evaluate(r=>DTH.go(r),route);await ready(p,route)}
async function theme(p,id){
 await p.click('#read-prefs');await p.click('[data-palette="'+id+'"]');await ready(p);
 await p.click('#pref-close');assert.equal(await p.getAttribute('html','data-theme'),id);
}
async function importFile(p,backup){
 await go(p,'backup');
 await p.locator('#import-file').setInputFiles({name:'测试备份.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
 await p.click('#confirm-import');
 await p.locator('#import-result').filter({hasText:'导入完成'}).waitFor();
 return p.innerText('#import-result');
}
const table=(p,t)=>p.evaluate(t=>DTH.db.list(t),t);
const setting=(p,key)=>p.evaluate(async key=>(await DTH.db.get('settings',key))||null,key);
async function fixture(){
 const p=await open(old);
 report.previous=await p.evaluate(()=>DTH.course.version);assert.ok(['2.2.1','2.3.0','2.4.0','2.5.0','2.6.0','2.7.0','2.8.0','2.9.0','3.0.0','3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(report.previous));
 await theme(p,'paper');
 await go(p,'question/q-mean');await p.fill('[data-field="mean"]','103');
 await p.click('#answer-form button[type="submit"]');
 await p.locator('#question-status').filter({hasText:'已提交'}).waitFor();
 await go(p,'question/q-table');
 await p.locator('[data-field="records"]').first().fill('215');
 const dot='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 await p.setInputFiles('#attachment',{name:'手写.png',mimeType:'image/png',buffer:Buffer.from(dot,'base64')});
 await p.locator('#attachment-list .attachment-image').waitFor({state:'attached'});await ready(p);
 await go(p,'chapter/ch1');
 await p.click('[data-knowledge="k1"] [data-mark="practice"]');await ready(p);
 await p.click('[data-knowledge="k1"] [data-star]');await ready(p);
 await p.evaluate(()=>scrollTo(0,384));
 await p.waitForFunction(async()=>Math.abs((await DTH.db.get('settings','study:last'))?.y-384)<2);
 await go(p,'backup');
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);
 const data=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
 assert.equal(data.formatVersion,1);
 assert.equal(data.course.version,report.previous);
 assert.equal(data.tables.attempts.length,1);
 assert.equal(data.tables.attachments[0].blob.data,dot);
 assert.equal(data.tables.attachments[0].contentHash,digest(Buffer.from(dot,'base64')));
 assert.equal(data.tables.progress.length,2);
 assert.equal(data.tables.drafts.length,2);
 await p.context().close();
 pass(report.previous+'-original-ui-export-with-attempt-draft-attachment-and-settings');
 return data;
}
async function migration(data){
 const p=await open();
 assert.equal(await p.evaluate(()=>DTH.course.id),data.course.id);
 assert.match(await importFile(p,data),/新增 [1-9]/);
 assert.match(await importFile(p,data),/新增 0/);
 await p.reload();await ready(p);
 for(const key of ['progress','drafts','attempts','events','versions']){
  assert.deepEqual(await table(p,key),data.tables[key]);
 }
 assert.equal(await p.getAttribute('html','data-theme'),'paper');
 await go(p,'home');await p.click('#study-continue');await ready(p,'chapter/ch1');
 assert.ok(Math.abs(await p.evaluate(()=>scrollY)-384)<2);
 for(const key of ['[data-mark="practice"]','[data-star]']){
  assert.equal(await p.getAttribute('[data-knowledge="k1"] '+key,'aria-pressed'),'true');
 }
 await go(p,'question/q-table');
 assert.equal(await p.locator('[data-field="records"]').first().inputValue(),'215');
 assert.equal(await p.getAttribute('.attachment-image','src'),'data:image/png;base64,'+data.tables.attachments[0].blob.data);
 await go(p,'history/q-mean');assert.match(await p.innerText('.history-card'),/103/);
 pass(report.previous+'-ui-import-dedup-reload-resume-old-state-and-history');
 await p.context().close();
}
async function integrity(data){
 const p=await open();
 for(const kind of ['bytes','size','type']){
  const corrupt=structuredClone(data),a=corrupt.tables.attachments[0];
  if(kind==='bytes'){
   const bytes=Buffer.from(a.blob.data,'base64');
   bytes[bytes.length-1]^=1;
   a.blob.data=bytes.toString('base64');
  }else if(kind==='size')a.size+=1;
  else a.type='image/jpeg';
  await assert.rejects(p.evaluate(d=>DTH.db.inspectBackup(d),corrupt),/图片校验失败/);
  await assert.rejects(p.evaluate(d=>DTH.db.importBackup(d),corrupt),/图片校验失败/);
  for(const key of ['drafts','attempts','progress','attachments'])assert.equal((await table(p,key)).length,0);
  assert.equal(await setting(p,'reader:preferences'),null);
 }
 pass('mismatched-image-digest-size-or-type-rejected-before-any-write');
 const legacy=structuredClone(data);
 delete legacy.tables.attachments[0].contentHash;
 await importFile(p,legacy);
 assert.match(await importFile(p,legacy),/新增 0/);
 assert.equal((await table(p,'attachments'))[0].contentHash,data.tables.attachments[0].contentHash);
 await p.context().close();
 pass('legacy-image-without-digest-recovered-and-deduplicated');
}
async function resume(data){
 const single={id:'position',route:'chapter/ch1',y:324};
 const scroll={id:'scroll:chapter/ch1',y:324};
 const oldSettings=settings=>({...data,tables:{settings}});
 for(const [name,rows] of [['position',[single]],['single-scroll',[{id:'position',route:'backup',y:0},scroll]]]){
  const p=await open();
  await importFile(p,oldSettings(rows));
  assert.match(await importFile(p,oldSettings(rows)),/新增 0/);
  assert.equal((await setting(p,'study:last'))?.route,single.route);
  assert.equal((await setting(p,scroll.id))?.y,324);
  await go(p,'home');await p.click('#study-continue');await ready(p,single.route);
  assert.ok(Math.abs(await p.evaluate(()=>scrollY)-324)<2);
  await p.context().close();
  pass('v1-'+name+'-restored-from-older-layout');
 }
 const p=await open();
 await importFile(p,oldSettings([scroll,{id:'scroll:chapter/ch2',y:430}]));
 assert.equal(await setting(p,'study:last'),null);
 assert.equal((await setting(p,scroll.id)).y,324);
 await theme(p,'mint');
 await go(p,'chapter/ch2');await go(p,'backup');
 const before=await setting(p,'study:last');
 assert.equal(before.route,'chapter/ch2');
 await importFile(p,data);
 assert.deepEqual(await setting(p,'study:last'),before);
 assert.equal((await setting(p,scroll.id)).y,324);
 assert.equal(await p.getAttribute('html','data-theme'),'mint');
 await p.context().close();
 pass('ambiguous-scroll-history-never-guessed-and-local-resume-and-settings-retained');
}
async function updatedEdition(){
 // A derivative of the authored example models renamed or removed routes only.
 const source=fs.readFileSync(book,'utf8');
 const tag=/<script id="course-data" type="application\/json">([\s\S]*?)<\/script>/;
 const d=JSON.parse(source.match(tag)[1]);
 d.migrations.questionAliases={'prior-mean':'q-mean'};
 const root=fs.mkdtempSync(path.join(out,'routes-'));
 const file=path.join(root,'renamed.html');
 fs.writeFileSync(file,source.replace(tag,(_,old)=>_.replace(old,()=>JSON.stringify(d).replace(/</g,'\\u003c'))));
 try{
  const p=await open(file);
  async function reenter(route,target){
   await p.goto('about:blank');
   await p.goto(pathToFileURL(file).href+'#'+route);await ready(p,target);
   assert.equal(await p.evaluate(()=>location.hash),'#'+target);
  }
  await reenter('question/prior-mean','question/q-mean');
  assert.ok(await p.locator('[data-field="mean"]').isVisible());
  assert.equal((await table(p,'attempts')).length,0);
  pass('renamed-question-resolves-only-by-declared-alias');
  await reenter('question/no-longer-present','history');
  assert.equal(await p.locator('#answer-form').count(),0);
  pass('removed-question-opens-history-without-inventing-an-answer');
  await reenter('focus/ch2/unknown-section','chapter/ch2');
  assert.ok(await p.locator('#k-mean').isVisible());
  await reenter('focus/unknown-chapter/no-section','home');
  assert.ok(await p.locator('#study-home').isVisible());
  pass('obsolete-section-and-chapter-return-to-valid-views');
  await p.context().close();
 }finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:3})}
}
(async()=>{
 try{
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  const data=await fixture();
  await migration(data);
  await integrity(data);
  await resume(data);
  await updatedEdition();
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
  pass('no-remote-requests-or-page-errors');
  report.status='pass';
 }catch(e){
  report.status='fail';report.checks.push({name:'compatibility',status:'fail',detail:e.stack});
  console.error(e.stack);process.exitCode=1;
 }finally{
  await browser?.close();
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:report.status,checks:report.checks.length}));
 }
})();
