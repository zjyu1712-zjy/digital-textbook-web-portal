/* Look at actual downloads; exercise UI without reading private browser data. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
// node tests/download-26.cjs <test-output-root> [learning-flows-directory]
const root=path.resolve(process.argv[2]),dest=path.join(root,'download-26');
const flows=process.argv[3]?path.resolve(process.argv[3]):path.join(root,'flows');
fs.mkdirSync(dest);
const report={status:'unverified',checks:[],offline:true,opening:'file://',errors:[],remoteRequests:[],inputHashes:{},screenshots:[]};
const ready=p=>p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending);
const go=async(p,r)=>{await p.evaluate(route=>DTH.go(route),r);await ready(p);assert.equal(new URL(p.url()).hash,'#'+r)};
async function screenshot(p,locator,key){
 const image=path.join(dest,key+'.png');
 const view=p.viewportSize(),box=await locator.boundingBox();
 await p.setViewportSize({width:view.width,height:Math.ceil(box.height+540)});
 try{
  await locator.evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
  await locator.screenshot({path:image,animations:'disabled'});
  report.screenshots.push(image);
 }finally{await p.setViewportSize(view)}
}
async function checkSize(p){
 await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow');
 assert.equal(await p.locator('.katex-error').count(),0);
}
async function runOne(b,html,name,width){
 const ctx=await b.newContext({offline:true,viewport:{width,height:920}});
 try{
  const p=await ctx.newPage();p.setDefaultTimeout(10000);
  p.on('pageerror',e=>report.errors.push(e.stack||e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
  await p.goto(pathToFileURL(html).href);await ready(p);
  const c=await p.evaluate(()=>DTH.course);
  assert.equal(c.generator.skillVersion,'2.6.0');
  const n=name==='subjects'?12:3;
  const dates=await p.evaluate(()=>['完整想起','遗漏部分'].map(rating=>DTHPlan.spacing([
   {day:'2026-04-01',rating:'完整想起'},{day:'2026-04-03',rating}]).due));
  assert.deepEqual(dates,['2026-04-04','2026-04-04']);
  await go(p,'sources');
  const sources=p.locator('.part-sources');
  await sources.locator('summary').click();
  assert.ok((await sources.innerText()).includes('已绑定解析的小问 '+n+' / '+n));
  await checkSize(p);
  let deep=0,parts=0,multis=0;
  for(const ch of c.chapters){
   await go(p,'chapter/'+ch.id);
   for(const s of ch.sections){
    const g=c.deepReading?.[s.id];
    if(!g)continue;
    const panel=p.locator('.deep-guide[data-deep-id="'+s.id+'"]');
    assert.equal(await panel.locator('.deep-content').isVisible(),false);
    await panel.locator('summary').click();
    assert.equal(await panel.locator('.deep-layer:visible').count(),g.layers.length);
    assert.equal(await panel.locator('.deep-here [data-deep-state]').getAttribute('data-deep-state'),s.id);
    for(const x of g.layers)assert.ok((await panel.textContent()).includes(x.text),'Teaching text missing');
    if(g.explore)assert.ok((await panel.locator('.deep-result').innerText()).trim());
    await checkSize(p);
    if(!deep)await screenshot(p,panel,name+'-'+width+'-guide');
    deep++;
   }
  }
  assert.equal(deep,name==='subjects'?5:1);
  for(const q of c.questions){
   await go(p,'question/'+q.id);
   assert.equal(await p.locator('#answer-slot').innerText(),'');
   assert.equal(await p.locator('fieldset').count(),q.parts.length);
   await p.click('#show-answer');await p.waitForSelector('#answer-slot .answer-content');
   const rows=await p.evaluate(id=>DTHParts.snapshot(DTH.course.questions.find(q=>q.id===id)).rows,q.id);
   assert.deepEqual(rows.map(x=>x.part),q.parts.map(x=>x.id));
   for(const r of rows){
    const source=c.partSolutions[q.id][r.part];
    assert.equal(r.status,'ready');assert.deepEqual(r.blocks,source.blocks);
    assert.deepEqual(r.sourceRefs,source.sourceRefs||[]);assert.equal(r.provenance,source.provenance);
   }
   if(q.parts.length>1){
    const panel=p.locator('#answer-slot .part-sources');
    if(!await panel.evaluate(el=>el.open))await panel.locator('summary').click();
    assert.equal(await panel.locator('.part-row:visible').count(),rows.length);
    for(const [i,r] of rows.entries()){
     const text=await panel.locator('.part-row').nth(i).innerText();
     if(r.provenance==='ai')assert.match(text,/AI生成参考答案，非官方答案/);
     assert.ok(text.includes('对应下方解析第 '+r.blocks.map(k=>k+1).join('、')+' 块'));
    }
    if(!multis)await screenshot(p,panel,name+'-'+width+'-parts');
    multis++;
   }
   await checkSize(p);parts+=q.parts.length;
  }
  assert.equal(parts,n);assert.ok(multis>0);
  await go(p,'today');await p.click('#day-week summary');
  assert.equal(await p.locator('.week-row').count(),7);
  await checkSize(p);
  assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts')).length),0);
  report.checks.push({name,width,deep,parts,multis,dates,status:'pass'});
 }finally{await ctx.close()}
}
async function run(){
 const b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 try{
  report.browser=b.version();
  for(const name of ['textbook','exam-prep','targeted-review','subjects']){
   const file=path.join(name==='subjects'?path.join(root,'subject-flow'):flows,name+'.html');
   report.inputHashes[name]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
   for(const width of [320,1240])await runOne(b,file,name,width);
  }
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
  assert.equal(report.checks.length,8);report.status='pass';
 }finally{await b.close()}
}
run().catch(e=>{report.status='fail';report.errors.push(e.stack||e.message);console.error(e);process.exitCode=1}).finally(()=>{
 fs.writeFileSync(path.join(dest,'report.json'),JSON.stringify(report,null,2));console.log(report.status,report.checks.length)
});
