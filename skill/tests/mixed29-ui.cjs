'use strict';
// Real public sample, no data replacement. Verify the packaged grader with learner actions.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [file,out]=process.argv.slice(2).map(f=>path.resolve(f));
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,errors:[],remoteRequests:[],checks:[],screenshots:[],
 inputHashes:{book:createHash('sha256').update(fs.readFileSync(file)).digest('hex')}};
const pass=name=>report.checks.push({name,status:'pass'});
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending&&!DTHPractice.dirty());
let b;
(async()=>{
 b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 const ctx=await b.newContext({offline:true,viewport:{width:320,height:820}});
 const p=await ctx.newPage();p.setDefaultTimeout(6500);
 p.on('pageerror',e=>report.errors.push(e.stack));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href+'#question/q-mixed');await ready(p);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 await p.locator('#field-n').waitFor();
 assert.equal(await p.locator('#answer-slot>*').count(),0);
 assert.match(await p.locator('#field-n-hint').innerText(),/厘米/);
 assert.equal(await p.evaluate(()=>DTH.course.questions.find(q=>q.id==='q-mixed').origin),'ai_supplement');
 pass('new mixed exercise kept separate and answer initially hidden');
 const attempts=()=>p.evaluate(async()=>(await DTH.db.list('attempts')).sort((a,b)=>a.submittedAt.localeCompare(b.submittedAt)));
 for(const [i,num] of ['10厘米','100厘米','1米'].entries()){
  if(i)await p.click('#retry');
  await p.fill('#field-n',num);await p.check('[data-field=c][value="0"]');
  await p.fill('#field-why','零也算有效读数，分母增加，总和仍是 3000。');
  await ready(p);
  if(i===0){await p.reload();await ready(p);assert.equal(await p.inputValue('#field-n'),num)}
  await p.click('#answer-form button[type=submit]');
  await p.waitForSelector('.part-feedback');assert.equal(await p.locator('.part-feedback').evaluate(e=>e.open),i===0);await ready(p);
  const a=await attempts();
  assert.equal(a.length,i+1);assert.equal(a[i].userAnswer.n,num);
  assert.equal(a[i].judgment.status,'self');
  assert.deepEqual(a[i].judgment.parts.map(x=>x.status),[i?'correct':'incorrect','correct','self']);
  pass('submission '+(i+1)+' retains original input and self assessment');
 }
 const state=await p.evaluate(async()=>{
  const a=await DTH.db.list('attempts'),f=DTHQuiz.tags(DTH.course,a,await DTH.db.list('events')).get('q-mixed');
  return [!!(f.partialPending||f.unconfirmed),f.retained===true,document.documentElement.scrollWidth<=innerWidth+1];
 });
 assert.deepEqual(state,[true,false,true]);pass('three immediate submissions cannot certify delayed recall');
 await p.click('#show-answer');await p.locator('.answer-content').waitFor();
 assert.match(await p.innerText('.answer-content'),/AI生成参考答案/);
 const shot=path.join(out,'feedback.png');await p.screenshot({path:shot,fullPage:true});report.screenshots.push(shot);
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
 report.status='pass';
})().catch(e=>{report.status='fail';report.errors.push(e.stack);console.error(e.stack);process.exitCode=1}).finally(async()=>{
 await b?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length);
});
