'use strict';
// Real downloads and file:// review, using only an isolated self-authored demo.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [file,output]=process.argv.slice(2).map(p=>path.resolve(p));
if(!file||!output)throw Error('Usage: node tests/mistake-exports-ui.cjs self-authored-demo.html output-dir');
const source=fs.readFileSync(file,'utf8'),scratch=fs.mkdtempSync(path.join(os.tmpdir(),'dth-exports-'));
fs.mkdirSync(output,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,sourceSHA256:crypto.createHash('sha256').update(source).digest('hex'),checks:[],screenshots:[],downloads:[],errors:[],remoteRequests:[],visualReview:{status:'unverified'}};
let context;
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&DTH.pending===0);
const pass=name=>report.checks.push({name,status:'pass'});
const observe=p=>{p.on('pageerror',e=>report.errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())})};
const variant=(course,name)=>{const dest=path.join(scratch,name+'.html');fs.writeFileSync(dest,source.replace(/(<script\b[^>]*id=["']course-data["'][^>]*>)[\s\S]*?(<\/script>)/i,(_,a,b)=>a+JSON.stringify(course).replace(/</g,'\\u003c')+b));return dest};
async function go(p,route){await p.evaluate(route=>DTH.go(route),route);await ready(p)}
async function answer(p,id,field,value){await go(p,'question/'+id);await p.locator('[data-field="'+field+'"]').fill(value);await ready(p);await p.locator('button[type=submit]').click();await p.waitForFunction(()=>document.getElementById('question-status').textContent.startsWith('已提交'))}
async function download(p,selector,name){const wait=p.waitForEvent('download');await p.locator(selector).click();const item=await wait,dest=path.join(output,name);await item.saveAs(dest);report.downloads.push({path:dest,suggestedFilename:item.suggestedFilename(),bytes:fs.statSync(dest).size});return dest}
function csvRows(text){const rows=[],row=[];let cell='',quoted=false;for(let i=1;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(!quoted&&c===','){row.push(cell);cell=''}else if(!quoted&&c==='\r'&&text[i+1]==='\n'){row.push(cell);rows.push([...row]);row.length=0;cell='';i++}else cell+=c}assert.equal(quoted,false);return rows}
async function shot(p,name,width){await p.setViewportSize({width,height:980});await p.evaluate(()=>scrollTo(0,0));await p.evaluate(()=>document.fonts.ready);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow at '+width);const dest=path.join(output,name+'-'+width+'.png'),height=await p.evaluate(()=>document.documentElement.scrollHeight);await p.setViewportSize({width,height});await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await p.screenshot({path:dest,fullPage:false,animations:'disabled'});await p.setViewportSize({width,height:980});report.screenshots.push(dest)}
(async()=>{try{
 context=await chromium.launchPersistentContext(path.join(scratch,'profile'),{headless:true,offline:true,viewport:{width:1440,height:980},...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});await context.route(/^https?:\/\//,r=>r.abort());
 const main=await context.newPage();observe(main);await main.goto(pathToFileURL(file).href);await ready(main);const course=await main.evaluate(()=>DTH.course);
 assert.ok(course.questions.some(q=>q.id==='q-mean')&&course.questions.some(q=>q.id==='q-formula'),'Use the public self-authored demo');assert.ok(await main.evaluate(()=>!!window.DTHMistakeExports&&!!window.DTHMistakeReview),'Exporter modules must be integrated into the actual demo');
 course.id='mistake-exports-'+crypto.randomUUID();course.questions.find(q=>q.id==='q-mean').title='=SUM(1,2)';course.questions.find(q=>q.id==='q-formula').prompt.push({type:'paragraph',text:'安全样例 </script><img src=x onerror="window.exportAttack=1">'});
 const first=variant(course,'first');await main.goto(pathToFileURL(first).href);await ready(main);report.browser=await main.evaluate(()=>navigator.userAgent);
 await go(main,'question/q-mean');await main.locator('[data-field=mean]').fill('999');await ready(main);// Simulate a committed blob whose ID has not yet returned to the draft.
 await main.evaluate(()=>{
  const db=DTH.db,add=db.addAttachment;
  db.addAttachment=async function(...args){
   db.addAttachment=add;
   const row=await add.apply(this,args);
   await new Promise(resolve=>{window.finishAttachment=resolve});
   return row;
  };
 });
 await main.locator('#attachment').setInputFiles({name:'self-authored-dot.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
 await main.waitForFunction(()=>!!window.finishAttachment);
 const during=await main.evaluate(async()=>({
  pending:DTH.pending, blobs:(await DTH.db.list('attachments')).length
 }));
 assert.equal(during.blobs,1);
 await main.locator('[data-field=mean]').fill('999');
 await main.locator('button[type=submit]').click();
 const premature=await main.evaluate(async()=>{
  const n=(await DTH.db.list('attempts')).length;
  window.finishAttachment();return n;
 });
 assert.ok(during.pending>0,'The draft must remain pending until the attachment ID is durably saved');
 assert.equal(premature,0,'Never submit before the chosen image is bound');
 await main.waitForFunction(()=>document.getElementById('question-status').textContent.startsWith('已提交'));
 await ready(main);
 const linked=await main.evaluate(async()=>{
  const [attempt]=await DTH.db.list('attempts'),[file]=await DTH.db.list('attachments');
  const draft=await DTH.db.get('drafts',attempt.id);
  return [attempt.attachments,draft.attachments,[file.id]];
 });
 assert.deepEqual(linked[0],linked[2]);assert.deepEqual(linked[1],linked[2]);
  await go(main,'question/q-mean');
 // Hold the outgoing position write. The previous form must not accept the next answer.
 await main.evaluate(()=>{
  const db=DTH.db,transaction=db.transaction,old=document.querySelector('#answer-form');
  window.retryTest={old};
  db.transaction=async function(names,fn){
   if(names.length===1&&names[0]==='settings'){
    db.transaction=transaction;
    await new Promise(resolve=>{window.retryTest.release=resolve});
   }
   return transaction.call(db,names,fn);
  };
 });
 await main.locator('#retry').click();
 await main.waitForFunction(()=>!!window.retryTest.release);
 const blockedRetry=await main.evaluate(()=>{
  const {old,release}=window.retryTest;
  const state={busy:!DTH.ready||DTH.pending>0,locked:!old.isConnected||old.inert||old.querySelector('[data-field]').disabled};
  release();
  return state;
 });
 assert.deepEqual(blockedRetry,{busy:true,locked:true},'Retry must protect the old form until the fresh draft is ready');
 await ready(main);
 assert.ok(await main.evaluate(()=>!window.retryTest.old.isConnected));
 await main.locator('[data-field=mean]').fill('1000');await ready(main);await main.locator('button[type=submit]').click();await main.waitForFunction(()=>document.getElementById('question-status').textContent.startsWith('已提交'));
 const pair=await main.evaluate(async()=>(await DTH.db.list('attempts')).filter(a=>a.questionId==='q-mean').map(a=>a.userAnswer.mean).sort());
 assert.deepEqual(pair,['1000','999']);
 await answer(main,'q-formula','formula','\\frac{800+1000+1200}{3}');await go(main,'history/q-formula');await main.locator('[data-mistake-mark]').click();await main.waitForFunction(async()=>{const d=await DTH.db.notebookData();return(await DTHMistakes.collect(DTH.course,d.attempts,d.events)).length===2});await ready(main);
 const revised=structuredClone(course),mean=revised.questions.find(q=>q.id==='q-mean');mean.version='2';mean.answer.version='2';mean.title='更新后的自编平均数题';mean.answer.blocks.push({type:'paragraph',text:'第二版说明'});revised.questions=revised.questions.filter(q=>q.id!=='q-formula');const current=variant(revised,'revised');await main.goto(pathToFileURL(current).href);await ready(main);await answer(main,'q-mean','mean','998');await go(main,'mistakes');
// Filter changes save the previous position asynchronously before DTH.ready
// switches to false. Wait for the new controls, not the previous ready state.
 async function changeFilter(id,value){
  const old=await main.locator('#'+id).elementHandle();
  try {
   await old.selectOption(value);
   await main.waitForFunction(({old,id,value})=>!old.isConnected &&
    window.DTH?.ready && DTH.pending===0 && document.getElementById(id)?.value===value,
    {old,id,value});
  } finally {await old.dispose()}
 }
 await changeFilter('mistake-filter','all');
 await changeFilter('mistake-chapter','ch2');
 assert.equal(await main.locator('#mistake-filter').inputValue(),'all');
 assert.equal(await main.locator('[data-mistake-group]').count(),3);pass('isolated-old-new-and-removed-question-groups-created-through-learning-ui');
 const before=await main.evaluate(async()=>{const b=await DTH.db.exportBackup({id:DTH.course.id,title:DTH.course.title,version:DTH.course.version});return b.tables});
 const jsonFile=await download(main,'#export-mistakes','original-mistakes.json'),mdFile=await download(main,'#export-mistakes-md','mistakes.md'),csvFile=await download(main,'#export-mistakes-csv','mistakes.csv'),htmlFile=await download(main,'#export-mistakes-html','mistakes-review.html');
 const original=JSON.parse(fs.readFileSync(jsonFile,'utf8')),md=fs.readFileSync(mdFile,'utf8'),csv=fs.readFileSync(csvFile,'utf8'),html=fs.readFileSync(htmlFile,'utf8');
 const embedded=JSON.parse(html.match(/<script id="review-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 assert.equal(original.entries.length,3);assert.equal(original.tables.attempts.length,4);assert.equal(original.tables.attachments.length,1);assert.deepEqual(embedded.notebook.tables,original.tables);assert.deepEqual(embedded.notebook.entries,original.entries);assert.ok(md.includes('data:image/png;base64,'));assert.ok(md.includes('&lt;/script&gt;'));assert.ok(md.includes('第二版说明'));
 const rows=csvRows(csv);assert.equal(csv.charCodeAt(0),0xfeff);assert.equal(rows.length,4);assert.ok(rows.slice(1).some(r=>r[7]==="'=SUM(1,2)"));assert.ok(rows.slice(1).some(r=>JSON.parse(r[15]).version==='1'));assert.equal(rows.slice(1).flatMap(r=>JSON.parse(r[17])).length,4);assert.ok(rows.slice(1).some(r=>JSON.parse(r[18]).length===1));pass('actual-json-markdown-csv-html-downloads-share-selected-snapshots-and-attachments');
 const review=await context.newPage();observe(review);await review.goto(pathToFileURL(htmlFile).href);await review.waitForFunction(()=>window.DTHMistakeReviewPage?.ready);assert.equal(await review.locator('[data-review-group]').count(),3);assert.equal(await review.locator('[data-answer][open]').count(),0);assert.equal(await review.evaluate(()=>window.exportAttack),undefined);assert.equal(await review.locator('img[src=x]').count(),0);assert.ok(await review.locator('.katex').count()>0);assert.ok((await review.locator('body').innerText()).includes('当前教材已移除此题'));await review.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth>0));assert.ok(!await review.locator('#storage-status').evaluate(e=>e.classList.contains('notice')));pass('standalone-file-renders-old-removed-questions-formulas-and-images-with-answers-collapsed');
 for(const width of[1440,390])await shot(review,'review',width);
 const key=embedded.items.find(i=>i.questionId==='q-mean'&&i.questionVersion==='1').groupKey,card=review.locator('[data-review-group="'+key+'"]');
 await card.locator('[data-review-draft]').fill('本次重做：1000 元');await card.locator('[data-save-practice]').click();await card.locator('[data-answer] > summary').click();await review.waitForFunction(key=>JSON.parse(localStorage.getItem(DTHMistakeReviewPage.storageKey)).entries[key].viewedAnswer,key);await card.locator('[data-review-draft]').fill('看解析后的订正：1000 元');await card.locator('[data-save-practice]').click();await card.locator('[data-review-state]').selectOption('mastered');
 await review.locator('[data-old-history] > summary').first().click();const formulaKey=embedded.items.find(i=>i.questionId==='q-formula').groupKey,formula=review.locator('[data-review-group="'+formulaKey+'"]');await formula.locator('[data-answer] > summary').click();await formula.locator('[data-old-history] > summary').click();await review.evaluate(()=>document.fonts.ready);assert.ok(await review.evaluate(()=>[...document.fonts].filter(f=>f.status==='error').length===0));for(const width of[1440,390])await shot(review,'review-expanded',width);
 await review.reload();await review.waitForFunction(()=>window.DTHMistakeReviewPage?.ready);assert.equal(await card.locator('[data-review-state]').inputValue(),'mastered');assert.equal(await card.locator('[data-review-draft]').inputValue(),'看解析后的订正：1000 元');assert.equal(await card.locator('[data-practice-history] .history-item').count(),2);assert.equal(await review.locator('[data-answer][open]').count(),0);pass('standalone-practice-and-manual-review-state-survive-reload-without-replacing-history');
 const resultFile=await download(review,'#export-review','review-results.json'),originalAgainFile=await download(review,'#export-original','review-original.json'),results=JSON.parse(fs.readFileSync(resultFile,'utf8'));assert.equal(results.format,'digital-textbook-review-results');assert.deepEqual(JSON.parse(fs.readFileSync(originalAgainFile,'utf8')),embedded.notebook);assert.equal(results.entries.find(i=>i.groupKey===key).practices.length,2);assert.deepEqual(results.entries.find(i=>i.groupKey===key).practices.map(p=>p.viewedAnswerBeforeSave),[false,true]);
 const after=await main.evaluate(async()=>{const b=await DTH.db.exportBackup({id:DTH.course.id,title:DTH.course.title,version:DTH.course.version});return b.tables});for(const table of['attempts','attachments','events'])assert.deepEqual(after[table],before[table]);assert.ok(await review.evaluate(()=>DTHMistakeReviewPage.storageKey.startsWith('digital-textbook-mistake-review:')));pass('review-results-and-unchanged-original-json-export-without-writing-main-book');
 const blocked=await context.newPage();observe(blocked);await blocked.addInitScript(()=>{const originalSet=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key.startsWith('digital-textbook-mistake-review:'))throw new DOMException('Injected quota failure','QuotaExceededError');return originalSet.call(this,key,value)}});await blocked.goto(pathToFileURL(htmlFile).href);await blocked.waitForFunction(()=>window.DTHMistakeReviewPage?.ready);assert.match(await blocked.locator('#storage-status').innerText(),/尚未可靠保存/);await blocked.locator('[data-review-draft]').first().fill('存储失败时仍可导出');await blocked.locator('[data-save-practice]').first().click();const memoryFile=await download(blocked,'#export-review','memory-review-results.json');assert.ok(JSON.parse(fs.readFileSync(memoryFile,'utf8')).entries.some(e=>e.practices.some(p=>p.answer==='存储失败时仍可导出')));pass('storage-failure-keeps-memory-practice-export-available-and-shows-warning');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);pass('all-main-and-review-file-pages-work-offline-with-zero-remote-requests-or-page-errors');report.status='pass';
}catch(error){report.status='fail';report.error=error.stack;process.exitCode=1}finally{if(context)await context.close();fs.rmSync(scratch,{recursive:true,force:true});fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,checks:report.checks.length,error:report.error}))}})();
