/* Synthetic load benchmark for the bundled self-authored general demo ONLY.
   Keep the reader shell. Replace all course data. No chapter audit is claimed. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,out]=process.argv.slice(2).map(p=>path.resolve(p));
if(!out)throw Error('Usage: node tests/long-book.cjs demo-general.html output-directory');
fs.mkdirSync(out,{recursive:true});
const input=fs.readFileSync(book,'utf8'),hash=s=>createHash('sha256').update(s).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,inputHashes:{book:hash(input)},checks:[],errors:[],remoteRequests:[],screenshots:[],
 scope:'Synthetic reader benchmark only. No source audit. First, middle, last and search paths sampled. Elapsed wall-clock timings include automation.',
 metricsMs:{},chapterCount:32,sectionsPerChapter:12,questionsPerSection:3};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'digital-reader-load-')),file=path.join(temp,'压力样本.html');
const backup=path.join(temp,'backup.json'),count=report.chapterCount*report.sectionsPerChapter*report.questionsPerSection;
const pass=name=>{report.checks.push({name,status:'pass'});console.log('pass',name)};
async function time(name,action){
 const start=performance.now();const value=await action();
 report.metricsMs[name]=Math.round(performance.now()-start);return value;
}
function make(){
 const pattern=/<script id="course-data" type="application\/json">([\s\S]*?)<\/script>/;
 const source=JSON.parse(input.match(pattern)[1]);
 assert.equal(source.id,'digital-textbook-public-demo','Provide the bundled self-authored demo-general.html only');
 const title='合成压力样本 · 未经教材审校',d={id:'synthetic-long-reader-25',title,schemaVersion:2,version:'synthetic',edition:'压力测试',
  scope:{description:'仅检测本机读写和页面切换。无真实教材与审校材料。',completeness:'incomplete'},
  disciplines:['general'],organization:{mode:'textbook',reason:'合成样本'},sources:[],chapters:[],questions:[],exams:[],issues:[],
  coverage:[],migrations:{},activeVersions:{},validation:{structuralErrors:[],counts:{},note:'仅压力测试，未审校'}};
 for(let i=1;i<=report.chapterCount;i++){
  const chapter={id:'c'+i,title:'第 '+i+' 章 · 合成数据校核',sections:[]};d.chapters.push(chapter);
  for(let j=1;j<=report.sectionsPerChapter;j++){
   const id='section-'+i+'-'+j,section={id,title:'模拟单元 '+i+'.'+j,sourceRefs:[],blocks:[]};
   d.activeVersions[id]='fixture';chapter.sections.push(section);
   for(let k=0;k<8;k++)section.blocks.push({type:'paragraph',text:'样本 '+i+'-'+j+'-'+k+'。'+
    '这些文字只用于验证离线页面的段落定位、排版和搜索。请按表格编号检查数据条目，重复内容用于模拟长篇文档。'.repeat(3)});
   section.blocks.push({type:'table',columns:['编号','读数一','读数二'],rows:[[String(j),'10','20']]});
   if(i===27&&j===11)section.blocks.push({type:'paragraph',text:'单一检索目标紫鹭4458'});
   for(let k=1;k<=report.questionsPerSection;k++){
    const number=d.questions.length+1,qid='test-'+number,a=number,b=number+2;
    d.activeVersions[qid]='fixture';
    d.questions.push({id:qid,title:'合成读数 '+number,number:'测试 '+number,kind:'text',version:'1',chapterIds:[chapter.id],knowledgeIds:[id],
     sourceRefs:[],origin:'ai_supplement',prompt:[{type:'paragraph',text:'两个数值为 '+a+' 和 '+b+'。它们的算术平均值为多少？'}],
     parts:[{id:'p',label:'第 1 问',fields:[{id:'mean',label:'平均值',kind:'number'}]}],
     answer:{version:'1',status:'ready',provenance:'ai',blocks:[{type:'paragraph',text:'('+a+' + '+b+') ÷ 2 = '+(a+1)}],sourceRefs:[]},
     grading:{kind:'numeric',rules:[{fieldId:'mean',expected:a+1}],rationale:'两个相邻偶数或奇数取算术平均，合成数值精确核对。'}});
   }
  }
 }
 const html=input.replace(pattern,()=>'<script id="course-data" type="application/json">'+JSON.stringify(d).replaceAll('<','\\u003c')+'</script>');
 fs.writeFileSync(file,html,{flag:'wx'});report.fileBytes=Buffer.byteLength(html);report.syntheticHash=hash(html);
 assert.equal(d.questions.length,count);assert.ok(!d.validation.chapterStatus&&!d.semanticReviews);
 report.sectionCount=d.chapters.reduce((n,c)=>n+c.sections.length,0);report.questionCount=d.questions.length;
}
let browser;
const frame=async p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
const ready=async p=>{await p.waitForFunction(()=>window.DTH?.ready&&!DTH.pending);await frame(p)};
const go=async(p,route)=>{await p.evaluate(r=>DTH.go(r),route);await ready(p);assert.equal(await p.evaluate(()=>location.hash),'#'+route)};
async function open(){
 const c=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}});
 const p=await c.newPage();p.setDefaultTimeout(45000);
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 p.on('pageerror',e=>{console.error(e.message);report.errors.push(e.message)});
 await p.goto(pathToFileURL(file).href);await ready(p);
 assert.equal(await p.evaluate(()=>DTH.db?.writable),true);
 assert.equal(await p.locator('.chapter-grid .chapter-card').count(),report.chapterCount);
 return p;
}
async function verify(){
 make();const p=await time('openHome',open);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 pass('first-paint-plus-interactive-home');
 for(const i of [1,16,32]){
  await time('chapter'+i,()=>go(p,'chapter/c'+i));
  assert.equal(await p.locator('.lesson[data-section-id]').count(),12);
  assert.match(await p.innerText('#section-'+i+'-12'),new RegExp('样本 '+i+'-12-7'));
 }
 pass('first-middle-last-only-current-chapter');
 await time('searchAndJump',async()=>{
  await p.fill('#search','紫鹭4458');await p.click('#search-results [data-hit]');
  await p.waitForSelector('#section-27-11');await ready(p);
 });
 assert.match(await p.innerText('#section-27-11'),/单一检索目标紫鹭4458/);
 pass('deep-body-search');
 await go(p,'question/test-'+count);
 await time('saveDraftAndReload',async()=>{
  await p.fill('[data-field=mean]',String(count+1));
  await p.waitForFunction(async n=>(await DTH.db.list('drafts')).some(d=>d.questionId==='test-'+n&&d.answers.mean===String(n+1)),count);
  await p.reload();await ready(p);
  assert.equal(await p.inputValue('[data-field=mean]'),String(count+1));
 });
 await time('submit',async()=>{
  await p.click('#answer-form [type=submit]');await p.waitForFunction(async()=>!!(await DTH.db.list('attempts')).length);await ready(p);
 });
 assert.equal(await p.evaluate(async()=>(await DTH.db.list('attempts'))[0].judgment.status),'correct');
 pass('last-question-draft-reload-and-submission');
 // Populate 1151 more immutable snapshots with independent IDs. This bypasses typing
 // for load only. The first submission and the backup round trip use the real UI.
 await time('seedHistory',()=>p.evaluate(async()=>{
  const {course,db}=DTH,[first]=await db.list('attempts');
  await db.transaction(['attempts'],async tx=>{
   for(const q of course.questions.slice(0,-1)){
    const ans={mean:String(q.grading.rules[0].expected)};
    const a={...first,id:crypto.randomUUID(),questionId:q.id,chapterIds:q.chapterIds,questionSnapshot:q,referenceAnswer:q.answer,
      judgment:DTHGrading.grade(q,ans),userAnswer:ans};
    tx.objectStore('attempts').add(a);
   }
  });
 }));
 await time('mastery',()=>go(p,'library/mastery'));
 assert.ok(await p.locator('#mastery-list [data-mastery-id]').count());
 await go(p,'backup');
 await time('download',async()=>{
  const [d]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);await d.saveAs(backup);
 });
 const data=JSON.parse(fs.readFileSync(backup));report.backupBytes=fs.statSync(backup).size;
 assert.equal(data.tables.attempts.length,count);
 assert.equal(new Set(data.tables.attempts.map(a=>a.questionId)).size,count);
 assert.equal(data.tables.attempts.filter(a=>a.judgment.status==='correct').length,count);
 await p.context().close();pass('synthetic-history-and-full-download');
 const fresh=await open();await go(fresh,'backup');
 await time('import',async()=>{
  await fresh.setInputFiles('#import-file',backup);await fresh.click('#confirm-import');
  await fresh.locator('#import-result').filter({hasText:'导入完成'}).waitFor();
 });
 const second=await time('duplicate',()=>fresh.evaluate(async()=>DTH.db.importBackup(JSON.parse(await document.querySelector('#import-file').files[0].text()))));
 assert.equal(second.added,0);
 // Reject a conflicting late snapshot even though all earlier rows are duplicates.
 const error=await fresh.evaluate(async()=>{
  const data=JSON.parse(await document.querySelector('#import-file').files[0].text());
  const victim=data.tables.attempts.findLast(a=>!data.tables.drafts.some(d=>a.id===d.id));
  victim.userAnswer.mean='-100';
  try{await DTH.db.importBackup(data);return 'unexpected overwrite'}catch(e){return e.name}
 });
 assert.equal(error,'BackupConflictError');
 await fresh.reload();await ready(fresh);
 const actual=await fresh.evaluate(async()=>(await DTH.db.list('attempts')).map(a=>DTHMistakes.stable(a)).sort());
 const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 assert.deepEqual(actual,data.tables.attempts.map(stable).sort());
 pass('all-attempt-snapshots-preserved-in-fresh-profile-after-repeat-and-conflict');
 await time('todayAfterRestore',()=>go(fresh,'today'));await fresh.waitForSelector('#main a[href="#quiz"]');
 await fresh.context().close();pass('today-after-history-restore');
 assert.deepEqual(report.remoteRequests,[]);assert.deepEqual(report.errors,[]);
}
(async()=>{
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});report.version=browser.version();
  await verify();report.status='pass';
 }catch(e){
  report.status='fail';report.checks.push({name:'synthetic-long-book',status:'fail',detail:e.stack?.slice(0,600)});
  console.error(String(e.stack).slice(0,600));process.exitCode=1;
 }finally{
  await browser?.close();
  fs.rmSync(temp,{recursive:true,force:true});
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:report.status,checks:report.checks.length,metricsMs:report.metricsMs}));
 }
})();
