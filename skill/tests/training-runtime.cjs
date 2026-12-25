/* Sample the training actually present in a built book.
 * node tests/training-runtime.cjs book.html output-directory [changedChapterId ...]
 * Output is local inspection evidence, not a publishable book or a semantic review. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const [input,dest,...changed]=process.argv.slice(2);
if(!input||!dest)throw Error('Pass an HTML file, an output directory, then optional changed chapter IDs.');
const file=path.resolve(input),out=path.resolve(dest);
fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync(file);
const report={file,sha256:crypto.createHash('sha256').update(source).digest('hex'),opening:'file://',
  offline:true,status:'unverified',checks:[],errors:[],remoteRequests:[],screenshots:[],
  coverage:{changed:[...new Set(changed)],byKind:{},sample:[]},
  scope:'每类选首、中、末个含此类活动的章节及指定变更章，每章每类抽一项。未执行的活动不推定通过。仅核对交互和显示时机，提示泄题和学科语义仍须对读。'};
const output=path.join(out,'report.json');
const write=()=>fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
assert.notEqual(output,file);
write();
let browser;
function select(book){
 const chapters=book.chapters.map(c=>c.id);
 const order=new Map(chapters.map((id,i)=>[id,i]));
 const groups=new Map(),bySection=new Map();
 for(const id of report.coverage.changed)assert.ok(order.has(id),'Unknown changed chapter: '+id);
 function add(kind,ch,id,detail={}){
  if(!groups.has(kind))groups.set(kind,new Map());
  const map=groups.get(kind);
  if(!map.has(ch))map.set(ch,[]);
  map.get(ch).push({kind,ch,id,...detail});
 }
 for(const c of book.chapters)for(const s of c.sections){
  bySection.set(s.id,c.id);
  const cfg=book.active?.sections?.[s.id];
  add(cfg?.recall?'recall':s.teaching?.check?'reflection':'source',c.id,s.id,{mode:'recall'});
  if(cfg?.predict)add('predict',c.id,s.id,{mode:'predict'});
 }
 for(const item of book.recallItems||[]){
  assert.ok(bySection.has(item.sectionId),'Unresolved point recall');
  add('point',bySection.get(item.sectionId),item.sectionId,{mode:'recall',item:item.id,pointId:item.pointId});
 }
 for(const q of book.questions){
  const cfg=book.active?.questions?.[q.id];
  for(const ch of q.chapterIds){
   assert.ok(order.has(ch),'Unresolved question chapter');
   add('cause',ch,q.id);
   if(cfg?.hints?.length)add('hint',ch,q.id);
   for(const [index,step] of (cfg?.steps||[]).entries())add('steps',ch,q.id,{index,item:step.id});
   for(const [index,v] of (cfg?.variants||[]).entries())
    add(v.questionId?'linked':'variant',ch,q.id,{index,item:v.id,ref:v.questionId});
  }
 }
 const coverage=report.coverage;
 for(const [kind,map] of groups){
  const ids=[...map.keys()].sort((a,b)=>order.get(a)-order.get(b));
  const selected=[...new Set([ids[0],ids[Math.floor(ids.length/2)],ids.at(-1),...coverage.changed.filter(c=>map.has(c))])];
  coverage.byKind[kind]={availableChapters:ids,sampledChapters:selected};
  for(const ch of selected){
   const options=map.get(ch);
   const index=ch===ids[0]?0:ch===ids.at(-1)?options.length-1:Math.floor(options.length/2);
   coverage.sample.push(options[index]);
  }
 }
 coverage.chapters=chapters;
 coverage.noTraining=chapters.filter(id=>![...groups.values()].some(g=>g.has(id)));
 return coverage.sample;
}
const settle=p=>p.waitForFunction(()=>{
 const box=document.getElementById('practice');
 return window.DTH?.ready&&!DTH.pending&&!DTHPractice.dirty()&&!DTHRecall.dirty()&&(!box?.open||box.dataset.ready==='yes');
});
async function read(p,route){
 await p.goto(pathToFileURL(file).href+'#'+route);
 await settle(p);
 assert.equal(await p.evaluate(()=>location.hash.slice(1)),route);
}
async function snap(p,index,selector){
 await p.evaluate(()=>document.fonts.ready);
 const el=p.locator(selector);
 await el.evaluate(e=>e.scrollIntoView({block:'center'}));
 assert.equal(await el.locator('.katex-error').count(),0,'formula error');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal scroll');
 const target=path.join(out,'sample-'+index+'.png');
 await p.screenshot({path:target,animations:'disabled'});
 report.screenshots.push(target);
}
const probe='314';
async function recall(p,a,n){
 const route=[a.mode,a.ch,a.id,...(a.item?[a.item]:[])].join('/');
 await read(p,route);
 const choices=await p.locator('[name=rc-choice]').count();
 const field=choices?'#rc-reason':'#rc-input';
 const hidden=async()=>{
  assert.equal(await p.locator('#rc-check,.rc-mine,.rc-reason,.rc-hint,.rc-lab').count(),0);
  assert.equal(await p.getAttribute('#recall-view','data-hidden'),'true');
  assert.ok((await p.innerText('#recall-view h1')).trim());
 };
 await hidden();
 if(choices)await p.locator('[name=rc-choice]').first().check();
 await p.fill(field,probe);
 await settle(p);
 await p.reload();await settle(p);
 await hidden();
 assert.equal(await p.inputValue(field),probe);
 if(choices)assert.ok(await p.locator('[name=rc-choice]').first().isChecked());
 await snap(p,n,'#recall-view h1');
 await p.click('#rc-submit');await settle(p);
 assert.ok(await p.isVisible('#rc-check'));
 assert.equal(await p.locator('#rc-check .katex-error').count(),0);
 if(a.mode==='recall'){
  await p.click('[data-rc-rate="1"]');await settle(p);
  assert.ok(await p.evaluate(async a=>(await DTH.activeStore.list()).some(r=>
    r.key.target===a.id&&r.key.id===(a.item?'item:'+a.item:'recall')&&r.action==='rate'&&r.data.input==='314'),a));
  await read(p,route+'/!new');await hidden();
  assert.equal(await p.inputValue('#rc-input'),'');
 }
}
async function practice(p,a,n){
 const route='question/'+a.id;
 const tab=a.kind==='linked'?'variant':a.kind;
 const open=async()=>{
  assert.equal(await p.locator('#practice').evaluate(el=>el.open),false);
  await p.click('#practice>summary');
  await p.waitForSelector('#practice[data-ready=yes]');
  const option=p.locator('[data-pr-tab="'+tab+'"]');
  if(await option.count())await option.click();
  await settle(p);
  if(a.index){
   const button=a.kind==='steps'?'step':'variant';
   await p.click('[data-pr="'+button+'"][data-index="'+a.index+'"]');
   await settle(p);
  }
  assert.equal(await p.locator('#practice .pr-result').count(),0);
  assert.equal(await p.textContent('#answer-slot'),'');
 };
 await read(p,route);await open();
 if(a.kind==='linked'){
  const link=p.locator('#practice .pr-linked');
  assert.equal(await link.getAttribute('href'),'#question/'+a.ref);
  await snap(p,n,'#practice .pr-part');
  await link.click();
  await p.waitForFunction(id=>location.hash==='#question/'+id,a.ref);
  await settle(p);
  assert.equal(await p.evaluate(()=>location.hash),'#question/'+a.ref);
  assert.ok(await p.isVisible('#answer-form'));
 }else{
  const field=a.kind==='cause'?'[data-pr-detail]':'[data-pr-input]';
  assert.equal(await p.locator('#practice .pr-hint').count(),0);
  if(a.kind==='hint')await p.click('[data-pr=hint]');
  else await p.fill(field,probe);
  await settle(p);
  if(a.kind==='hint')assert.equal(await p.locator('#practice .pr-hint').count(),1,'first hint did not open');
  assert.ok(await p.evaluate(async a=>(await DTH.activeStore.list()).some(r=>{
   if(r.key.kind!==a.kind||r.key.target!==a.id)return false;
   const d=r.data;
   if(a.kind==='hint')return d.hints===1;
   if(a.kind==='cause')return d.detail==='314';
   if(a.kind==='steps')return d.items[a.index].id===a.item&&d.items[a.index].input==='314';
   return d.id===a.item&&d.input==='314';
  }),a),'Stored record mismatch: '+a.kind);
  await p.reload();await settle(p);await open();
  if(a.kind==='hint')assert.equal(await p.locator('#practice .pr-hint').count(),1);
  else assert.equal(await p.inputValue(field),probe);
  await snap(p,n,'#practice .pr-part');
  if(['steps','variant'].includes(tab)){
   await p.click('[data-pr=reveal]');await settle(p);
   assert.ok(await p.isVisible('#practice .pr-result'));
   assert.equal(await p.locator('#practice .katex-error').count(),0);
  }
 }
 assert.equal(await p.textContent('#answer-slot'),'');
}
async function run(){
 const content=source.toString('utf8').match(/<script id="course-data" type="application\/json">([\s\S]*?)<\/script>/);
 assert.ok(content,'Missing course data');
 const samples=select(JSON.parse(content[1]));
 if(!samples.length){report.detail='本书无可执行的训练目标。';return}
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browser=browser.version();
 for(const [i,a] of samples.entries()){
  const width=i%2===0?390:1440;
  const row={name:'training-'+a.kind+'-'+(i+1),status:'fail',sample:a,width};
  report.checks.push(row);
  // Separate profiles also isolate duplicate target IDs shared by several chapter mappings.
  const context=await browser.newContext({offline:true,viewport:{width,height:900}});
  try{
   context.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
   const page=await context.newPage();page.setDefaultTimeout(10000);
   page.on('pageerror',e=>report.errors.push(e.message));
   await (a.mode?recall:practice)(page,a,i+1);
   assert.equal(await page.evaluate(async()=>(await DTH.db.list('attempts')).length),0,'Training changed submissions');
   row.status='pass';
  }catch(err){row.detail=err.message;report.errors.push(row.name+' '+err.message)}
  finally{await context.close()}
  write();
 }
 report.status=report.checks.every(x=>x.status==='pass')&&!report.remoteRequests.length&&!report.errors.length?'pass':'fail';
}
run().catch(e=>{
 report.status=browser||e.name==='AssertionError'?'fail':'unverified';
 report.errors.push(e.message);
}).finally(async()=>{
 if(browser)await browser.close().catch(e=>{report.errors.push(e.message);report.status='fail'});
 write();
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=report.status==='fail'?1:2;
});
