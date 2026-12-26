/* Isolated learner. Explicitly guard against real course files. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,out]=process.argv.slice(2).map(f=>path.resolve(f));
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,inputHashes:{},errors:[],remoteRequests:[],checks:[],screenshots:[]};
for(const [id,f] of Object.entries({book,subjects}))report.inputHashes[id]=crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const pass=name=>report.checks.push({name,status:'pass'});
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending);
const go=async(p,route)=>{await p.evaluate(r=>DTH.go(r),route);await ready(p)};
let b;
async function main(){
 b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 report.browserVersion=b.version();
 const c=await b.newContext({offline:true,viewport:{width:1240,height:840}});
 const p=await c.newPage();p.setDefaultTimeout(9000);
 p.on('pageerror',e=>report.errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 report.browser=await p.evaluate(()=>navigator.userAgent);
 assert.ok(report.browserVersion&&report.browser.includes('Mozilla/'), 'Missing browser and platform evidence');
 const snap=async name=>{const f=path.join(out,name+'.png');await p.screenshot({path:f});report.screenshots.push(f)};
 for(const [file,id] of [[subjects,'dth-subjects-guide'],[book,'digital-textbook-public-demo']]){
  await p.goto(pathToFileURL(file).href);await ready(p);
  assert.equal(await p.evaluate(()=>DTH.course.id),id);
  await snap(id);
  if(file===subjects){
   await go(p,'question/q-math');assert.equal(await p.locator('[data-solution-block]').count(),0);
   await p.click('#show-answer');await p.click('.part-sources summary');
   assert.equal(await p.locator('[data-solution-block]').count(),3);
   await p.locator('[data-solution-block]').nth(1).click();
   assert.match(await p.innerText('.solution-focus'),/−5/);
   assert.ok(await p.evaluate(()=>[...CSS.highlights.get('answer-conclusion')][0].toString().includes('−5')));
   pass('published-part-target-and-signed-determinant');
   await p.locator('[data-solution-block]').nth(2).click();
   assert.match(await p.evaluate(()=>[...CSS.highlights.get('answer-conclusion')][0].toString()),/绝对值/);
   await snap('area-answer');pass('different-quotes-in-one-derivation');
   await go(p,'sources');await p.click('.part-sources summary');assert.match(await p.innerText('.part-sources'),/12 \/ 12/);
   pass('covered-subquestions');
  }
 }
 await p.setViewportSize({width:320,height:760});
 await go(p,'question/q1');await p.click('#show-answer');await p.click('.part-sources summary');
 await p.locator('[data-solution-block]').last().click();
 assert.match(await p.evaluate(()=>[...CSS.highlights.get('answer-conclusion')][0].toString()),/（2）不能/);
 await snap('question-small');pass('answer-narrow');
 await p.evaluate(()=>DTH.course.chapters[0].sections[0].blocks.push({type:'table',columns:['样本','数值'],rows:Array.from({length:31},(_,i)=>['测试',String(i)])}));
 await go(p,'chapter/ch1');
 await p.click('.expand-table');await p.click('.table-dialog button:nth-of-type(2)');
 assert.equal(await p.locator('.table-dialog table tbody tr').count(),31);
 assert.equal(await p.locator('.table-dialog th').first().evaluate(el=>getComputedStyle(el).position),'sticky');
 await snap('table');await p.keyboard.press('Escape');await p.waitForSelector('.table-dialog',{state:'detached'});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 pass('keyboard-zoom-long-table-at-320');
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);report.status='pass';
}
main().catch(e=>{report.status='fail';report.errors.push(e.stack);console.error(e);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length)
});
