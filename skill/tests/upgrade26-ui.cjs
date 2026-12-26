/* Isolated synthetic fixtures only. Verify the UI, actual storage and backup bytes. */
'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const [book,out]=process.argv.slice(2).map(x=>path.resolve(x));
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],screenshots:[],checks:[],
 inputHashes:{book:crypto.createHash('sha256').update(fs.readFileSync(book)).digest('hex')}};
fs.mkdirSync(out,{recursive:true});
const pass=name=>report.checks.push({name,status:'pass'});
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending&&!DTHPlan.dirty());
const go=async(p,r)=>{await p.evaluate(r=>DTH.go(r),r);await ready(p)};
const backup=p=>p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
const file=data=>({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
let b;
async function page(){
 const p=await (await b.newContext({offline:true,viewport:{width:360,height:830}})).newPage();p.setDefaultTimeout(9000);
 p.on('pageerror',e=>report.errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(book).href+'#home');await ready(p);
 await p.evaluate(async()=>{window.nb=await DTHNotebookStore.open(DTH.db,DTH.course)});return p;
}
async function screen(p,name){
 await p.evaluate(async()=>{await document.fonts.ready;scrollTo(0,0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const f=path.join(out,name+'.png');await p.screenshot({path:f,animations:'disabled',fullPage:true});report.screenshots.push(f);
}
async function run(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 const p=await page();report.browser=await p.evaluate(()=>navigator.userAgent);
 assert.equal(await p.evaluate(()=>DTH.course.version),'3.2.0');
 await go(p,'today');await p.click('#day-week summary');
 assert.equal(await p.locator('.week-row').count(),7);
 await p.click('#day-config summary');await p.fill('[name=minutes]','5');await p.selectOption('[name=focus]','new');await p.check('[name=timing]');await p.click('#day-config button');await ready(p);
 assert.match(await p.innerText('.day-list'),/先读 5 分钟/);
 await p.click('#day-week summary');await screen(p,'week');
 pass('short reading and seven day forecast');
 await p.clock.install();
 await p.click('a.day-start');await p.waitForSelector('.plan-back');
 await p.clock.fastForward(100000);
 await go(p,'today');
 const times=(await backup(p)).tables.events.filter(e=>e.type==='study-time-v1');
 assert.equal(times.length,1);assert.ok(times[0].seconds>=59&&times[0].seconds<65);
 assert.equal((await backup(p)).tables.attempts.length,0);
 pass('opt-in elapsed time ignores idle excess and does not imply mastery');
 await go(p,'sources');
 assert.match(await p.textContent('.part-sources'),/已绑定解析的小问 10 \/ 10/);
 const summary=await p.textContent('.part-sources');
 for(const term of ['各问结论已定位 10 / 10','原段共 24 处','已关联 13 处','已核对回答要素 23 项','已定位原句 45 / 45','按题设复算 2 项'])assert.ok(summary.includes(term),term);
 await go(p,'question/q1');assert.equal(await p.locator('#answer-slot .part-sources').count(),0);
 await p.click('#show-answer');await p.click('#answer-slot .part-sources summary');
 assert.equal(await p.locator('#answer-slot .part-row').count(),2);
 assert.match(await p.innerText('#answer-slot .part-row >> nth=0'),/AI生成参考答案/);
 await screen(p,'parts');
 await p.locator('[data-field]').first().fill('代号、日期、观察者');await p.locator('[data-field]').last().fill('日期缺失，待查证。');
 await p.click('#answer-form [type=submit]');await ready(p);
 const a=(await backup(p)).tables.attempts.at(-1);assert.equal(a.partRecord.rows.length,2);
 await go(p,'history/q1');assert.ok((await p.locator('.history-card .part-row').count())===2);
 pass('answer hidden until revealed and part sources bound to the attempt');
 const q=await page(),r=await page();
 const root=await q.evaluate(()=>nb.save({kind:'note',anchor:{scope:'section',id:'k1',quote:''},title:'独立修改',body:'原始笔记',tags:[]}));
 const shared=await backup(q);await r.evaluate(async d=>{await DTH.db.importBackup(d);await nb.reload()},shared);
 await q.evaluate(x=>nb.save({...x,body:'本机改动'}),root);
 await r.evaluate(async x=>{
  const n=await nb.save({...x,body:'另一端改动<img src=x onerror="window.unexpected=true">'});
  await DTH.activeStore.save({scope:'note',kind:'card',id:'card',target:n.id,version:n.revision},{enrolled:true,prompt:'讲讲理由'},'draft');
 },root);
 const remote=await backup(r);
 await go(q,'backup');await q.setInputFiles('#import-file',file(remote));await q.waitForSelector('#keep-both');
 assert.ok(await q.isDisabled('#confirm-import'));assert.equal((await backup(q)).tables.notes.length,2);
 await q.click('.fork-detail summary');await screen(q,'fork');
 assert.equal(await q.locator('.fork-detail img').count(),0);assert.match(await q.innerText('.fork-detail'),/本机改动/);assert.match(await q.innerText('.fork-detail'),/另一端改动/);
 assert.equal(await q.evaluate(()=>window.unexpected),undefined);
 pass('two-device note fork is blocked and previews inert text');
 async function merge(){
  await q.click('#keep-both');await q.waitForSelector('#confirm-import:enabled');await q.click('#confirm-import');
  await q.locator('#import-result').filter({hasText:'导入完成'}).waitFor();
 }
 await merge();const imported=await backup(q);
 const active=imported.tables.events.find(e=>e.key?.scope==='note');
 assert.ok(active);assert.notEqual(active.key.target,root.id);
 assert.equal(imported.tables.notes.length,4);
 assert.ok(imported.tables.notes.some(e=>e.record.body==='本机改动'&&e.record.id===root.id));
 assert.ok(imported.tables.notes.some(e=>e.record.id===active.key.target&&e.record.revision===active.key.version));
 pass('both note histories survive, card points to separate copy');
 await q.setInputFiles('#import-file',file(remote));await merge();
 assert.match(await q.innerText('#import-result'),/新增 0/);
 assert.deepEqual((await backup(q)).tables.notes,imported.tables.notes);
 const clean=await page();await clean.evaluate(d=>DTH.db.importBackup(d),imported);
 assert.deepEqual((await backup(clean)).tables.notes,imported.tables.notes);
 assert.deepEqual((await backup(clean)).tables.events,imported.tables.events);
 pass('fork import and fresh restore are idempotent');
 await go(clean,'backup');
 const dl=clean.waitForEvent('download');await clean.click('#export');await dl;
 assert.match(await clean.textContent('#backup-status'),/本机上次发起导出/);
 assert.doesNotMatch(await clean.textContent('#backup-status'),/暂无记录/);
 pass('download request is dated and distinguished from saved file');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
run().catch(e=>{report.status='fail';report.errors.push(e.stack);console.error(e);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length)
});
