/* Only our synthetic measurement book is edited. Each context is offline and isolated. */
'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const [book,out]=process.argv.slice(2).map(s=>path.resolve(s));
if(!out)throw Error('node tests/library-ui.cjs demo-general.html output-folder');
fs.mkdirSync(out,{recursive:true});
const dot='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const report={status:'unverified',opening:'file://',offline:true,checks:[],inputHashes:{book:crypto.createHash('sha256').update(fs.readFileSync(book)).digest('hex')},errors:[],remoteRequests:[],screenshots:[]};
const pass=name=>report.checks.push({name,status:'pass'});
let browser,p;
async function ready(){await p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending)}
async function open(file,width=1280){
 const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width,height:850},hasTouch:width<=390});
 p=await context.newPage();p.setDefaultTimeout(5500);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href);await ready();
 assert.ok(await p.evaluate(()=>DTH.db?.writable));return p;
}
async function shot(name){
 await p.evaluate(()=>document.fonts.ready);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+name);
 const file=path.join(out,name+'.png');await p.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
}
async function go(r){await p.evaluate(r=>DTH.go(r),r);await ready()}
async function click(s){await p.locator(s).first().click()}
async function save(){await click('#lib-save');await p.waitForSelector('#lib-dialog',{state:'hidden'});await ready()}
async function download(selector){const [d]=await Promise.all([p.waitForEvent('download'),click(selector)]);return fs.readFileSync(await d.path(),'utf8')}
const first='.lesson[data-section-id=k1] .lesson-body p';
async function create(kind,s=first){await click(s);await click('[data-lib-create="'+kind+'"]')}
async function run(){
 await open(book);report.browser=await p.evaluate(()=>navigator.userAgent);report.browserVersion=browser.version();
 await go('chapter/ch1');await p.locator(first).first().scrollIntoViewIfNeeded();
 await p.locator(first).first().evaluate(e=>{const r=new Range();r.setStart(e.firstChild,2);r.setEnd(e.firstChild,14);getSelection().removeAllRanges();getSelection().addRange(r)});
 await p.waitForSelector('#lib-bar:visible');await shot('tools');
 await click('[data-lib-color=green]');await p.waitForSelector('mark.k-stroke');
 assert.equal((await p.textContent('mark.k-stroke')).length,12);
 await p.reload();await ready();assert.equal((await p.textContent('mark.k-stroke')).length,12);
 pass('real-selection-palette-and-reload');
 for(const text of ['复查原件','辨别批次']){
  await create('bookmark');await p.fill('#lib-name',text);await save();
 }
 await go('library/bookmark');assert.equal(await p.locator('.lib-entry').count(),2);
 await click('[data-act=jump]');await p.waitForSelector('.lib-flash');assert.ok(await p.isVisible(first));
 pass('multiple-bookmarks-and-return');
 await create('note');
 const malicious='=1+1 <img onerror="alert(1)"> **复查** $x^2$';
 await p.fill('#lib-name','<img src=x> 我的备注');await p.fill('#lib-tags','实验，考试');
 await p.fill('#lib-text',malicious);await p.selectOption('#lib-related',['question/q-mean']);
 await p.setInputFiles('#lib-files',{name:'笔记.png',mimeType:'image/png',buffer:Buffer.from(dot,'base64')});
 await p.waitForSelector('#lib-pics img');await p.waitForSelector('#lib-preview .katex');
 assert.equal(await p.locator('#lib-preview img').count(),0);await shot('editor');
 await p.waitForFunction(()=>document.getElementById('lib-saved').textContent.includes('已保存'));
 await p.reload();await ready();await go('library/note');
 assert.equal(await p.locator('.lib-entry').count(),1);assert.match(await p.innerText('#library'),/我的备注/);
 await click('.lib-images summary');await p.waitForSelector('.lib-images img');
 assert.ok((await p.getAttribute('.lib-images img','src')).endsWith(dot));
 pass('autosave-attachment-math-tags-related-and-safe-rendering');
 await click('[data-act=edit]');await p.fill('#lib-text','再次核查');await save();
 await click('[data-act=history]');await click('[data-restore="1"]');await p.waitForSelector('#lib-dialog',{state:'hidden'});
 await p.waitForSelector('.lib-content .katex');await click('[data-act=delete]');await p.waitForSelector('.lib-empty');
 await go('library/deleted');await click('[data-act=undelete]');await p.waitForSelector('.lib-empty');
 await go('library/note');assert.equal(await p.locator('.lib-entry').count(),1);
 pass('revision-restore-and-recycle');
 await go('chapter/ch1');await create('doubt');await p.fill('#lib-text','为什么要核对？');await save();await go('library/doubt');
 await click('[data-act=resolve]');await p.getByText('重新打开',{exact:true}).first().waitFor();
 await go('chapter/ch1');await create('favorite');await p.fill('#lib-new-folder','重点一');await click('#lib-create-folder');
 await p.waitForFunction(()=>document.querySelector('#lib-new-folder').placeholder.includes('已加入'));await save();
 await go('library/favorite');assert.match(await p.innerText('#lib-list'),/重点一/);
 await click('#lib-settings');await p.fill('[data-shade=green]','计算过程');await p.check('#lib-hide');await click('#lib-settings-save');
 await p.waitForSelector('#lib-dialog',{state:'hidden'});await go('chapter/ch1');
 assert.equal(await p.locator('.k-stroke').count(),0);await click(first);await click('[data-toggle]');await p.waitForSelector('.k-stroke');
 pass('folders-doubt-states-and-custom-palette');
 await go('library/review');await p.selectOption('[data-filter=tag]','实验');assert.equal(await p.locator('.lib-entry').count(),1);
 await p.getByText('组合复习类别',{exact:true}).click();await p.check('[data-include=note]');await p.check('[data-include=bookmark]');await p.selectOption('[data-filter=tag]','');
 assert.equal(await p.locator('.lib-entry').count(),3);await p.selectOption('[data-filter=tag]','实验');
 await shot('review');await click('.lib-actions summary');
 for(const fmt of ['json','html','csv','md']){
  const data=await download('[data-list-export='+fmt+']');
  assert.ok(data.includes('我的备注')&&!data.includes('复查原件')&&!data.includes('referenceAnswer'));
  if(fmt==='html'){assert.ok(data.includes(dot)&&!data.includes('<img onerror')&&!data.includes('<script>')&&data.includes('katex'))}
  if(fmt==='csv')assert.ok(data.includes("'=1+1"));
  if(fmt==='json'){const bundle=JSON.parse(data);assert.equal(bundle.data.length,1);assert.ok(bundle.data[0].pictures[0].src.endsWith(dot))}
 }
 await p.evaluate(()=>window.print=()=>window.printed=document.querySelector('#lib-print').textContent);
 await click('[data-list-export=print]');await p.waitForFunction(()=>window.printed?.includes('我的备注'));
 await click('[data-act=remove]');assert.equal(await p.locator('.lib-entry').count(),0);await go('library/note');
 assert.equal(await p.locator('.lib-entry').count(),1);
 pass('filtered-offline-exports-print-content-and-ephemeral-removal');
 await p.fill('#search','我的备注');await click('#search-results a');await p.waitForSelector('#lib-text');
 assert.equal(await p.inputValue('#lib-text'),malicious);await save();await p.fill('#search','');
 await go('question/q-mean');await p.fill('[data-field=mean]','217');await ready();
 await create('note','#question-content>[data-k-anchor=paragraph]');await p.fill('#lib-text','检查样本量');await save();
 await go('library/note');await click('[data-act=jump]');await p.waitForSelector('[data-field=mean]');
 assert.equal(await p.inputValue('[data-field=mean]'),'217');assert.equal(await p.locator('.answer-content').count(),0);
 pass('note-search-question-draft-and-no-answer-disclosure');
 await go('backup');const backup=await download('#export');const packed=JSON.parse(backup);
 assert.ok(packed.tables.notes.length>=8&&packed.tables.attachments.length);
 const next=path.join(out,'改版-仅供隔离测试.html');
 const html=fs.readFileSync(book,'utf8').replace(/(<script id="course-data" type="application\/json">)(.*?)(<\/script>)/s,(_,before,raw,after)=>{
  const d=JSON.parse(raw);d.version='new-test';const bs=d.chapters[0].sections[0].blocks;
  bs.push(structuredClone(bs[0]));
  for(let i=0;i<70;i++)bs.push({type:'paragraph',text:'合成检索标记 '+i});
  return before+JSON.stringify(d).replace(/</g,'\\u003c')+after;
 });
 assert.notEqual(html,fs.readFileSync(book,'utf8'));fs.writeFileSync(next,html);
 await open(next,360);await go('backup');
 for(let i=0;i<2;i++){
  await p.setInputFiles('#import-file',{name:'记录.json',mimeType:'application/json',buffer:Buffer.from(backup)});
  await click('#confirm-import');await p.waitForFunction(()=>document.querySelector('#import-result').textContent.includes('导入完成'));
 }
 assert.equal(await p.evaluate(async()=>(await DTH.db.list('notes')).length),packed.tables.notes.length);
 await go('library/orphan');await p.waitForSelector('[data-act=bind]');await shot('orphan-mobile');
 const count=await p.locator('.lib-entry').count();
 assert.ok(await p.locator('[data-library-tab=orphan]').evaluate(e=>e.getBoundingClientRect().right<=innerWidth));
 await click('[data-act=bind]');await p.waitForSelector('#lib-bind');await p.locator(first).nth(1).tap();await shot('tools-mobile');
 assert.equal(await p.isVisible('#lib-bind'),false);
 assert.ok(await p.locator('[data-library-tab=orphan]').count()===0);
 p.once('dialog',d=>d.accept());await click('[data-new-anchor]');await p.waitForSelector('#lib-bind',{state:'hidden'});await go('library/orphan');
 assert.equal(await p.locator('.lib-entry').count(),count-1);
 pass('backup-reimport-ambiguous-excerpts-and-manual-reattachment');
 await click('#reader-menu');await p.fill('#search','合成检索标记');await p.waitForSelector('#lib-found a');
 for(let i=0;i<4;i++)await click('[data-step="15"]');
 await p.locator('#lib-found a').last().tap();
 await p.waitForSelector('.lib-flash');assert.match(await p.innerText('.lib-flash'),/69/);
 pass('search-beyond-50-and-mobile-exact-navigation');
 await go('library/note');await click('[data-act=edit]');await shot('editor-mobile');
 await p.setInputFiles('#lib-files',{name:'损坏.png',mimeType:'image/png',buffer:Buffer.from('invalid')});
 await p.waitForSelector('#lib-rescue:visible');await click('#lib-drop-files');await p.fill('#lib-text','已保留文字');await save();
 assert.match(await p.innerText('#lib-list'),/已保留文字/);
 pass('bad-picture-rejected-and-note-recovered');
 assert.deepEqual(report.remoteRequests,[]);assert.deepEqual(report.errors,[]);
}
(async()=>{try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 await run();report.status='pass';
}catch(e){
 report.status='fail';report.checks.push({name:'library',status:'fail',detail:e.stack});process.exitCode=1;console.error(e.stack);
 if(p)await p.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});
}finally{await browser?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length)}})();
