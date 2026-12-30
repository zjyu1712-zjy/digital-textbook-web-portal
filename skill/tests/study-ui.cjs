/* 2.2 reader regression, using the three authored examples and disposable offline profiles. */
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,prep,subjects,out,old]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Usage: node tests/study-ui.cjs demo-general.html demo-preparation.html demo-subjects.html output-directory [2.2.1-demo-general.html]');
fs.mkdirSync(out,{recursive:true});
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,checks:[],errors:[],remoteRequests:[],screenshots:[],
 inputHashes:{book:hash(book),prep:hash(prep),subjects:hash(subjects),old:old?hash(old):null},
 visualReview:{status:'unverified',note:'Inspect the rendered screenshots separately.'}};
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'dth-study-'));
const pass=name=>report.checks.push({name,status:'pass'});
let context;
const frame=p=>p.evaluate(async()=>{
 await document.fonts.ready;
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
});
async function ready(p,route){
 await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),route);
 await frame(p);
}
async function close(){if(context)await context.close();context=null}
async function open(file,width,profile){
 await close();
 context=await chromium.launchPersistentContext(path.join(scratch,profile),{
  headless:true,offline:true,acceptDownloads:true,viewport:{width,height:width<500?740:880},
  ...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})
 });
 await context.route(/^https?:\/\//,r=>r.abort());
 const p=await context.newPage();
 p.setDefaultTimeout(8500);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href);await ready(p);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 assert.equal(await p.innerText('#storage-state'),'本地存储可用');
 return p;
}
async function go(p,r){await p.evaluate(r=>DTH.go(r),r);await ready(p,r)}
async function click(p,selector,route){await p.locator(selector).click();await ready(p,route)}
async function fit(p){
 await frame(p);
 const failures=await p.evaluate(()=>{
  const bad=[];
  if(document.documentElement.scrollWidth>innerWidth+1)bad.push(['page',document.documentElement.scrollWidth,innerWidth]);
  if(document.querySelector('.katex-error'))bad.push(['formula']);
  for(const el of document.querySelectorAll('.study-tools, [data-mode], [data-knowledge] button, .recap-item, #study-home, #reader-preferences, #reader-preferences select')){
   if(el.clientWidth&&el.scrollWidth>el.clientWidth+2)bad.push([el.id||el.className,el.scrollWidth,el.clientWidth]);
  }
  return bad;
 });
 assert.deepEqual(failures,[],p.url()+' at '+p.viewportSize().width+'px '+JSON.stringify(failures));
}
async function shot(p,name){
 await fit(p);
 const file=name+'-'+p.viewportSize().width+'.png';
 await p.screenshot({path:path.join(out,file),animations:'disabled'});
 report.screenshots.push(path.join(out,file));
}
const data=p=>p.evaluate(async()=>({
 attempts:await DTH.db.list('attempts'),drafts:await DTH.db.list('drafts'),events:await DTH.db.list('events')
}));
const saved=p=>p.evaluate(()=>DTH.db.get('settings','reader:preferences'));
const mark=(id,state)=>'[data-knowledge="'+id+'"] '+(state?'[data-mark="'+state+'"]':'[data-star]');
const marked=(p,id,state)=>p.getAttribute(mark(id,state),'aria-pressed');
async function setState(p,id,state){
 await click(p,mark(id,state));
 assert.equal(await marked(p,id,state),'true',id+' '+state);
}
async function choose(p,values){
 for(const [name,value] of Object.entries(values)){
  const el=p.locator('#pref-'+name);
  if(typeof value==='string')await el.selectOption(value);
  else await el.evaluate((input,value)=>{
   input.value=value;
   for(const type of ['input','change'])input.dispatchEvent(new Event(type,{bubbles:true}));
  },value);
  assert.equal(await el.inputValue(),String(value));
 }
 await ready(p);
}
async function openSettings(p){
 await p.click('#read-prefs');
 assert.ok(await p.locator('dialog#reader-preferences').isVisible());
}
async function closeSettings(p){
 await p.click('#pref-close');await ready(p);
 assert.equal(await p.locator('#reader-preferences').isVisible(),false);
}
async function assertSaved(p,values){
 await p.waitForFunction(()=>document.querySelector('#pref-status').textContent.includes('已保存'));
 const actual=(await saved(p)).values;
 for(const key of Object.keys(values))assert.equal(actual[key],values[key],key);
}
// Compare the source blocks, not a renderer-generated reference string.
function content(text,blocks){
 for(const b of blocks){
  const pieces=[b.text,b.tex,b.title,...b.items||[],...b.columns||[],...(b.rows||[]).flat()];
  for(const s of pieces)if(s!=null)assert.ok(text.includes(String(s)),'Missing source content: '+String(s).slice(0,50));
  if(b.blocks)content(text,b.blocks);
 }
}
async function modes(){
 const p=await open(book,1440,'general');
 assert.ok(await p.locator('#study-home').isVisible());
 await shot(p,'home');
 await go(p,'chapter/ch1');
 await click(p,'[data-mode="focus"]','focus/ch1/k1');
 await shot(p,'focus');
 await click(p,'#focus-next','focus/ch1/k-recap');
 await click(p,'#focus-prev','focus/ch1/k1');
 await p.locator('main').focus();
 await p.keyboard.press('ArrowRight');await ready(p,'focus/ch1/k-recap');
 await p.keyboard.press('ArrowLeft');await ready(p,'focus/ch1/k1');
 await click(p,'[data-mode="recap"]','recap/ch1/k1');
 await click(p,'#recap-k1 .recap-original','chapter/ch1/k1');
 assert.equal(await p.locator('section.lesson').count(),3);
 pass('full-focus-next-prev-recap-and-return');
 const chapters=await p.evaluate(()=>DTH.course.chapters);
 for(const ch of chapters)for(const s of ch.sections){
  await go(p,'focus/'+ch.id+'/'+s.id);
  const lesson=p.locator('.lesson-body:visible');
  assert.equal(await lesson.count(),1);
  content(await lesson.textContent(),s.blocks);
  assert.ok(await p.locator('#'+s.id).isVisible());
 }
 assert.equal(await marked(p,'k-mean-recap','unread'),'true');
 await go(p,'chapter/ch1/k1');
 await setState(p,'k1','read');await setState(p,'k1','mastered');
 await click(p,mark('k1'));
 await setState(p,'k1','practice');assert.equal(await marked(p,'k1'),'true');
 await setState(p,'k1','mastered');
 await setState(p,'k-ref','practice');await setState(p,'k-ref','unread');
 await setState(p,'k-recap','unclear');
 assert.equal((await data(p)).attempts.length,0);
 await go(p,'home');
 for(const [key,n] of Object.entries({read:2,mastered:1,practice:0,unclear:1,starred:1})){
  const count=await p.locator('#study-home [data-count="'+key+'"]').innerText();
  assert.equal(parseInt(count,10),n,key);
 }
 await shot(p,'personal-home');
 await p.click('#study-continue');
 await p.waitForFunction(()=>DTH.ready&&location.hash.startsWith('#chapter/ch1'));
 await ready(p);
 assert.equal(await marked(p,'k1','mastered'),'true');
 assert.equal(await marked(p,'k1'),'true');
 pass('full-text-manual-knowledge-state-independent-star-home-counts-and-resume');
 await go(p,'recap');
 for(const [kind,ids] of [['weak',['k-recap']],['starred',['k1']],['all',chapters.flatMap(c=>c.sections.map(s=>s.id))]]){
  await p.selectOption('#recap-filter',kind);await ready(p);
  const visible=await p.locator('.recap-item:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.sectionId));
  assert.deepEqual(visible.sort(),ids.sort(),kind);
 }
 await p.selectOption('#recap-chapter','ch2');await ready(p);
 await click(p,'#recap-k-mean a[href="#question/q-formula"]','question/q-formula');
 const formula='\\bar{x}=\\frac{3000}{3}';
 await p.fill('[data-field="formula"]',formula);
 await click(p,'.question-links a','chapter/ch2/k-mean');
 await click(p,'[data-mode="focus"]','focus/ch2/k-mean');
 await p.reload();await ready(p,'focus/ch2/k-mean');
 await click(p,'#back-question','question/q-formula');
 assert.equal(await p.inputValue('[data-field="formula"]'),formula);
 assert.equal(await p.innerText('#answer-slot'),'');
 assert.equal((await data(p)).drafts.length,1);
 pass('recap-filters-and-knowledge-roundtrip-preserve-formula-draft-and-hidden-answer');
 await openSettings(p);await choose(p,{theme:'paper',size:20});await assertSaved(p,{theme:'paper',size:20});
 await closeSettings(p);
 await go(p,'backup');
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);
 const file=path.join(scratch,'study-backup.json');
 await download.saveAs(file);
 const restored=await open(book,820,'restored');
 await go(restored,'backup');
 for(let i=0;i<2;i++){
  await restored.setInputFiles('#import-file',[]);
  await restored.setInputFiles('#import-file',file);
  await restored.click('#confirm-import');
  await restored.waitForFunction(()=>document.querySelector('#import-result').textContent.includes('导入完成'));
  if(i)assert.match(await restored.innerText('#import-result'),/新增 0/);
 }
 await restored.reload();await ready(restored);
 await go(restored,'chapter/ch1');
 assert.equal(await marked(restored,'k1'),'true');
 assert.equal(await marked(restored,'k1','mastered'),'true');
 assert.equal(await marked(restored,'k-recap','unclear'),'true');
 assert.equal(await restored.getAttribute('html','data-theme'),'paper');
 await go(restored,'question/q-formula');
 assert.equal(await restored.inputValue('[data-field="formula"]'),formula);
 assert.equal((await data(restored)).drafts.length,1);
 pass('ui-export-import-in-fresh-profile-dedup-preserves-marks-preferences-and-drafts');
 await go(restored,'chapter/ch1');
 const before=await restored.evaluate(()=>DTH.db.list('progress'));
 await restored.evaluate(()=>{
  DTH.db.knowledge=async()=>{throw new DOMException('Synthetic quota','QuotaExceededError')};
 });
 await click(restored,mark('k1','unclear'));
 assert.equal(await marked(restored,'k1','mastered'),'true');
 assert.match(await restored.innerText('[data-knowledge="k1"] [role="status"]'),/失败|未保存/);
 assert.deepEqual(await restored.evaluate(()=>DTH.db.list('progress')),before);
 pass('failed-mark-does-not-change-committed-state-or-report-success');
}
async function preferences(){
 const p=await open(subjects,1440,'prefs');
 await go(p,'chapter/math');
 await openSettings(p);
 const style=()=>p.evaluate(()=>{
  const body=getComputedStyle(document.querySelector('.lesson-body p'));
  const math=getComputedStyle(document.querySelector('.lesson-body .formula .katex'));
  const title=getComputedStyle(document.querySelector('main h1'));
  return {size:parseFloat(body.fontSize),lead:parseFloat(body.lineHeight)/parseFloat(body.fontSize),
   font:body.fontFamily,title:parseFloat(title.fontSize),math:parseFloat(math.fontSize),
   width:document.getElementById('main').getBoundingClientRect().width};
 });
 const initial=await style();
 const colors=new Set();
 for(const theme of ['white','paper','mint','mist','dark']){
  await p.click('[data-palette="'+theme+'"]');await ready(p);
  assert.equal(await p.getAttribute('html','data-theme'),theme);
  const palette=await p.evaluate(()=>{
   const luminance=c=>{
    const [r,g,b]=c.match(/\d+/g).slice(0,3).map(n=>Number(n)/255)
     .map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
    return .2126*r+.7152*g+.0722*b;
   };
   const para=document.querySelector('.lesson-body p');
   let page;
   for(let node=para;node;node=node.parentElement){
    page=getComputedStyle(node).backgroundColor;
    if(page!=='rgba(0, 0, 0, 0)')break;
   }
   const ink=getComputedStyle(para).color;
   const a=luminance(page),b=luminance(ink);
   return {page,dark:a<b,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
  });
  assert.equal(palette.dark,theme==='dark',theme+' theme polarity');
  assert.ok(palette.contrast>=4.5,theme+' body contrast '+palette.contrast);
  colors.add(palette.page);
  await fit(p);
 }
 assert.equal(colors.size,5,'Each theme has a different page background');
 pass('five-distinct-themes-and-readable-body-contrast');
 const custom={font:'serif',width:'narrow',emphasis:'strong',size:22,leading:2.2,spacing:24,heading:115,math:125};
 await choose(p,custom);await assertSaved(p,{theme:'dark',...custom});
 await shot(p,'preferences');
 await p.keyboard.press('Escape');
 await p.locator('#reader-preferences').waitFor({state:'hidden'});
 const changed=await style();
 assert.equal(changed.size,22);assert.ok(Math.abs(changed.lead-2.2)<.02);
 assert.notEqual(changed.font,initial.font);
 assert.ok(changed.title>initial.title&&changed.math>initial.math&&changed.width<initial.width,JSON.stringify({initial,changed}));
 await shot(p,'dark-math');
 await p.reload();await ready(p,'chapter/math');
 assert.deepEqual(await style(),changed);
 pass('preference-controls-change-rendering-and-survive-reload');
 const reopened=await open(subjects,1440,'prefs');
 assert.equal(await reopened.getAttribute('html','data-theme'),'dark');
 assert.deepEqual(await styleForReopen(reopened),[22,'narrow','strong']);
 await openSettings(reopened);
 await click(reopened,'#pref-reset');
 await assertSaved(reopened,{theme:'white',size:null,leading:1.9,spacing:16,font:'system',width:'standard',emphasis:'normal',math:100,heading:100});
 // Failed writes must not replace the last committed settings, including if a later reload follows.
 await reopened.evaluate(()=>{
  const put=DTH.db.put.bind(DTH.db);
  DTH.db.put=(table,row)=>{
   if(table==='settings'&&row.id==='reader:preferences')throw new DOMException('Synthetic quota','QuotaExceededError');
   return put(table,row);
  };
 });
 await choose(reopened,{theme:'mint'});
 assert.match(await reopened.innerText('#pref-status'),/未保存/);
 assert.equal((await saved(reopened)).values.theme,'white');
 await reopened.reload();await ready(reopened);
 assert.equal(await reopened.getAttribute('html','data-theme'),'white');
 pass('preference-reopen-reset-and-quota-failure-keeps-last-commit');
}
function styleForReopen(p){
 return p.evaluate(()=>[parseFloat(getComputedStyle(document.querySelector('.lesson-body p')).fontSize),
  document.documentElement.dataset.readWidth,document.documentElement.dataset.emphasis]);
}
async function subjectsFlow(){
 const p=await open(subjects,820,'subject');
 await go(p,'recap');
 const items=p.locator('.recap-item');
 const courses=await p.evaluate(()=>DTH.course.chapters);
 assert.equal(await items.count(),5);
 for(const [i,ch] of courses.entries()){
  const s=ch.sections[0],item=items.nth(i);
  assert.equal(await item.getAttribute('data-discipline'),ch.id);
  assert.equal(await item.getAttribute('data-section-id'),s.id);
  assert.equal(await item.locator('.recap-original').getAttribute('href'),'#chapter/'+ch.id+'/'+s.id);
  assert.equal(await item.locator('.recap-exercise').first().getAttribute('href'),'#question/q-'+ch.id);
  const condition=s.blocks.find(b=>b.tone==='condition').text;
  assert.ok((await item.locator('.recap-point').allTextContents()).join('').includes(condition),ch.id+' omitted condition');
  if(s.blocks.some(b=>b.type==='math'))assert.ok(await item.locator('.recap-point .katex').count()>0,ch.id+' no formula');
  const detail=item.locator('.recap-evidence');
  if(await detail.count()){
   await detail.locator('summary').click();
   await detail.locator('.lesson-body > *').first().waitFor();
   content(await detail.locator('.lesson-body').textContent(),s.blocks);
   await detail.locator('summary').click();
  }else content(await item.locator('.recap-point').textContent(),s.blocks);
  assert.equal(await marked(p,s.id,'unread'),'true');
 }
 assert.equal(await p.locator('.answer-content,#answer-form').count(),0);
 await p.evaluate(()=>scrollTo(0,0));await shot(p,'five-recaps');
 await click(p,'#recap-s-math .recap-original','chapter/math/s-math');
 await click(p,'[data-mode="focus"]','focus/math/s-math');
 assert.ok(await p.locator('.experiment').isVisible());
 await p.click('.experiment .q-preset');
 assert.deepEqual(await p.locator('.experiment strong[data-quant]').allTextContents(),['0','0']);
 await p.locator('.experiment input[type="range"]').first().press('ArrowLeft');await ready(p,'focus/math/s-math');
 assert.deepEqual(await p.locator('.experiment strong[data-quant]').allTextContents(),['−1','1']);
 assert.equal((await data(p)).attempts.length,0);
 pass('five-disciplines-recap-conditions-formulas-evidence-and-focus-interaction');
 await openSettings(p);await choose(p,{theme:'dark',size:26,math:150,heading:125});
 await closeSettings(p);
 for(const width of [820,390,320]){
  await p.setViewportSize({width,height:760});
  await openSettings(p);await shot(p,'settings-max');await closeSettings(p);
  for(const ch of courses){
   await go(p,'focus/'+ch.id+'/'+ch.sections[0].id);
   await fit(p);
  }
  await go(p,'recap');await shot(p,'review-max');
  await go(p,'question/q-accounting');
  assert.ok(await p.locator('[data-field="payment"]').first().isVisible());
  await shot(p,'journal-max');
  pass('max-size-dark-focus-recap-journal-'+width);
 }
}
async function preparation(){
 const p=await open(prep,390,'prep');
 await go(p,'prep-unit/u1');await fit(p);
 await go(p,'focus/c1/ratio');
 assert.ok(await p.locator('.lab-slider').isVisible());
 await p.click('.lab-preset');
 assert.equal(await p.innerText('.lab-result-2'),'25%');
 await setState(p,'ratio','practice');
 await go(p,'question/q1');
 await click(p,'[data-prep-state="understood"]');
 await go(p,'recap');await p.selectOption('#recap-filter','weak');
 assert.ok(await p.locator('#recap-ratio').isVisible());
 assert.equal(await marked(p,'ratio','practice'),'true');
 await go(p,'question/q1');
 assert.equal(await p.getAttribute('[data-prep-state="understood"]','aria-pressed'),'true');
 assert.equal((await data(p)).attempts.length,0);
 pass('preparation-reading-is-independent-of-knowledge-mastery-and-grades');
}
async function position(){
 const p=await open(subjects,390,'position');
 await go(p,'chapter/math');
 const target='#s-math .lesson-body > p:first-child';
 // Set the paragraph directly below the sticky tools. Body content above is deliberately tall.
 await p.locator(target).evaluate(el=>el.scrollIntoView({block:'start'}));await frame(p);
 const offset=page=>page.locator(target).evaluate(el=>el.getBoundingClientRect().top-document.querySelector('.study-tools').getBoundingClientRect().bottom);
 await p.evaluate(n=>scrollBy(0,n),await offset(p)-12);
 await frame(p);
 const y=await p.evaluate(()=>scrollY);
 assert.ok(y>200,'Anchor must be below the initial screen');
 const initial=await offset(p);
 assert.ok(Math.abs(initial-12)<2,'Fixture does not allow a precise starting position');
 async function check(page,label){
  await frame(page);
  const delta=await offset(page);
  assert.ok(Math.abs(delta-initial)<=3,label+' expected '+initial+', got '+delta);
 }
 await openSettings(p);
 await choose(p,{size:23,theme:'mist',leading:2.2,spacing:26});
 await closeSettings(p);
 await check(p,'Change appearance');
 assert.ok(Math.abs((await p.evaluate(()=>scrollY))-y)>4,'Expected a real document reflow');
 await click(p,'[data-mode="focus"]','focus/math/s-math');
 await check(p,'Full to focus');
 await click(p,'[data-mode="full"]','chapter/math/s-math');
 await check(p,'Focus to full');
 const scroll=await p.evaluate(()=>window.scrollY);
 await p.waitForFunction(async n=>Math.abs((await DTH.db.get('settings','position')).y-n)<2,scroll);
 await p.reload();await ready(p);await check(p,'Reload');
 const again=await open(subjects,390,'position');
 await check(again,'Close and reopen');
 pass('paragraph-position-survives-reflow-focus-reload-and-same-file-reopen');
}
// Isolated routing and text-safety fixture. This is not academic validation of 300 lessons.
async function longBook(){
 const file=path.join(scratch,'synthetic-long-book.html');
 const input=fs.readFileSync(book,'utf8'),tag=/<script id="course-data" type="application\/json">([\s\S]*?)<\/script>/;
 const original=JSON.parse(input.match(tag)[1]);
 const probe='<img src=x onerror="window.studyUnsafe=1">';
 const sourceRefs=original.chapters[0].sections[0].sourceRefs;
 const chapters=Array.from({length:30},(_,i)=>({
  id:'c'+i,title:'自编测试章 '+i,
  sections:Array.from({length:10},(_,j)=>({
   id:i===0&&j===0?'k1':'s'+i+'-'+j,title:'单元 '+i+' / '+j,sourceRefs,
   blocks:[{type:'paragraph',tone:'condition',text:i===29&&j===9?'末章独有词 '+probe:'仅用于测试长书跳转。'}]
  }))
 }));
 const sample={id:'synthetic-long-book',version:'test',title:'自编界面测试',disciplines:['general'],chapters,
  scope:{completeness:'excerpt',description:'自编界面测试'},sources:original.sources,questions:[],exams:[],issues:[]};
 fs.writeFileSync(file,input.replace(tag,()=>'<script id="course-data" type="application/json">'+JSON.stringify(sample).replace(/</g,'\\u003c')+'</script>'));
 // Reuse a profile containing a starred, mastered section k1 and a paper theme in a different book.
 const p=await open(file,1280,'restored');
 assert.equal(await p.getAttribute('html','data-theme'),'white');
 await go(p,'chapter/c0');
 assert.equal(await marked(p,'k1','unread'),'true');
 assert.equal(await marked(p,'k1'),'false');
 assert.equal((await data(p)).drafts.length,0);
 pass('same-section-id-isolated-by-book');
 const start=Date.now();
 await p.fill('#search','末章独有词');
 await click(p,'#search-results a','chapter/c29/s29-9');
 assert.equal(await p.locator('section.lesson').count(),10);
 await go(p,'focus/c29/s29-9');
 assert.equal(await p.locator('.lesson-body:visible').count(),1);
 assert.ok((await p.locator('.lesson-body').textContent()).includes(probe));
 await go(p,'recap/c29/s29-9');
 const item=p.locator('#recap-s29-9');
 assert.ok((await item.textContent()).includes(probe));
 assert.equal(await item.locator('img').count(),0);
 assert.equal(await p.evaluate(()=>Boolean(window.studyUnsafe)),false);
 await click(p,'#recap-s29-9 .recap-original','chapter/c29/s29-9');
 report.synthetic={chapters:30,sections:300,routeTimeMs:Date.now()-start};
 pass('synthetic-long-book-last-section-search-focus-recap-and-escaped-text');
}
async function recapState(){
 const p=await open(subjects,390,'recap-state');
 await go(p,'chapter/math');
 await setState(p,'s-math','unclear');
 await click(p,mark('s-math'));
 await go(p,'recap');
 await p.selectOption('#recap-chapter','math');
 await p.selectOption('#recap-filter','weak');
 await click(p,'#recap-s-math .recap-evidence summary');
 await p.locator('#recap-s-math .recap-evidence p').first().waitFor();
 await click(p,'#recap-s-math .recap-original','chapter/math/s-math');
 await click(p,'.study-return','recap');
 const check=async()=>{
  assert.equal(await p.inputValue('#recap-chapter'),'math');
  assert.equal(await p.inputValue('#recap-filter'),'weak');
  assert.equal(await p.locator('.recap-item').count(),1);
  assert.ok(await p.locator('.recap-evidence p').first().isVisible());
 };
 await check(); pass('recap-filter-expansion-original-roundtrip');
 await p.reload();await ready(p,'recap');await check();pass('recap-filter-expansion-reload');
 await click(p,'#recap-s-math .recap-exercise','question/q-math');
 const height=await p.evaluate(()=>document.documentElement.scrollHeight);
 await p.reload();await ready(p,'question/q-math');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollHeight),height);
 assert.match(await p.innerText('.study-return'),/返回复习/);
 pass('reload-restores-origin-and-question-layout-before-scroll');
 await click(p,'.study-return','recap');
 await check();pass('recap-filter-expansion-exercise-roundtrip');
 await setStateRemoved(p);
 async function setStateRemoved(page){
  await click(page,mark('s-math','mastered'));
  assert.equal(await page.locator('.recap-item').count(),0);
  await page.reload();await ready(page,'recap');
  assert.equal(await page.inputValue('#recap-filter'),'weak');
  assert.equal(await page.locator('.recap-item').count(),0);
 }
 pass('empty-query-after-manual-change-remains-selected');
 await p.selectOption('#recap-filter','starred');await ready(p);
 assert.equal(await p.locator('.recap-item').count(),1);
 await click(p,mark('s-math'));
 assert.equal(await p.locator('.recap-item').count(),0);
 await go(p,'chapter/math');
 assert.equal(await marked(p,'s-math'),'false');
 pass('star-and-mastery-independent-in-filtered-mode');
 await go(p,'recap');
 await p.selectOption('#recap-chapter','statistics');await ready(p);
 await click(p,'[data-mode="focus"]','focus/statistics/s-statistics');
 await click(p,'[data-mode="recap"]','recap/statistics/s-statistics');
 assert.equal(await p.inputValue('#recap-chapter'),'statistics');
 pass('recap-chapter-filter-to-focus-and-return');
 const q=await open(prep,390,'prep-path');
 await go(q,'prep-unit/u2');
 await click(q,'[data-mode="focus"]','focus/c1/weighted');
 await q.reload();await ready(q,'focus/c1/weighted');
 await click(q,'[data-mode="full"]','prep-unit/u2');
 pass('same-prep-unit-on-return');
 const m=await open(book,1280,'two-tabs');
 const n=await context.newPage();
 await n.goto(pathToFileURL(book).href);await ready(n);
 await go(m,'chapter/ch1');
 await go(n,'chapter/ch1');
 await Promise.all([click(m,mark('k1')),setState(n,'k1','unclear')]);
 await m.reload();await ready(m);
 assert.equal(await marked(m,'k1'),'true');
 assert.equal(await marked(m,'k1','unclear'),'true');
 const progress=await m.evaluate(()=>DTH.db.list('progress'));
 assert.equal(progress.length,2);
 pass('concurrent-tabs-independent-star-and-state');
 const rejects=await m.evaluate(async()=>{
  const b=await DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version});
  b.tables.progress[0].value='<img src=x onerror="alert()">';
  try{await DTH.db.importBackup(b);return false}catch{return true}
 });
 assert.ok(rejects);
 assert.deepEqual(await m.evaluate(()=>DTH.db.list('progress')),progress);
 pass('invalid-knowledge-import-stopped');

}
async function migration(){
 const entry=path.join(scratch,'教材 迁移.html');
 fs.copyFileSync(old,entry);
 let p=await open(entry,1280,'upgrade');
 const previous=await p.evaluate(()=>DTH.course.version);
 assert.ok(['2.1.1','2.2.0','2.2.1','2.3.0','2.4.0','2.5.0','2.6.0','2.7.0','2.8.0','2.9.0','3.0.0','3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(previous));
 const identity=page=>page.evaluate(()=>[DTH.course.id,DTH.course.questions.map(q=>[q.id,q.version,q.answer.version])]);
 const keys=await identity(p);
 await go(p,'question/q-mean');
 await p.fill('[data-field="mean"]','123');
 await p.click('#answer-form button[type=submit]');
 await p.waitForFunction(()=>document.querySelector('#question-status').textContent.startsWith('已提交'));
 await go(p,'question/q-table');
 await p.locator('[data-field="records"]').first().fill('101');
 await p.fill('[data-field="mean-table"]','204');
 const dot='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 await p.setInputFiles('#attachment',{name:'dot.png',mimeType:'image/png',buffer:Buffer.from(dot,'base64')});
 await p.locator('#attachment-list .attachment-image').waitFor({state:'attached'});
 const picture=page=>page.getAttribute('#attachment-list .attachment-image','src');
 assert.equal(await picture(p),'data:image/png;base64,'+dot);
 await ready(p);
 const before=await data(p);
 assert.equal(before.attempts.length,1);assert.equal(before.drafts.length,2);
 // Also verify import from an actual previous-format export in a clean browser profile.
 const backup=await p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
 await close();
 fs.copyFileSync(book,entry);
 p=await open(entry,1280,'upgrade');
 assert.equal(await p.evaluate(()=>DTH.course.version),'3.7.0');
 const expectedKeys=structuredClone(keys);
 if(['3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(previous)){
  assert.deepEqual(keys[1].filter(([qid])=>qid==='q-mixed'),[['q-mixed','1','2']]);
 }else if(['2.9.0','3.0.0'].includes(previous)){
  assert.deepEqual(keys[1].filter(([qid])=>qid==='q-mixed'),[['q-mixed','1','1']]);
  expectedKeys[1].find(([qid])=>qid==='q-mixed')[2]='2';
 }else expectedKeys[1].push(['q-mixed','1','2']);
 assert.deepEqual(await identity(p),expectedKeys);
 assert.deepEqual(expectedKeys[1].filter(([qid])=>qid==='q-mixed'),[['q-mixed','1','2']]);
 assert.equal(await p.evaluate(()=>DTH.course.questions.at(-1).origin),'ai_supplement');
 assert.deepEqual(await data(p),before);
 assert.equal(await p.evaluate(()=>location.hash),'#question/q-table');
 assert.equal(await p.locator('[data-field="records"]').first().inputValue(),'101');
 assert.equal(await p.inputValue('[data-field="mean-table"]'),'204');
 assert.equal(await picture(p),'data:image/png;base64,'+dot);
 await go(p,'history/q-mean');assert.match(await p.innerText('.history-card'),/123/);
 await go(p,'mistakes');assert.equal(await p.locator('.mistake-card').count(),1);
 await go(p,'chapter/ch2');
 assert.equal(await marked(p,'k-mean','unread'),'true');
 pass(previous+'-general-same-file-upgrade');
 p=await open(book,1280,'old-backup');
 const results=await p.evaluate(async b=>[await DTH.db.importBackup(b),await DTH.db.importBackup(b)],backup);
 assert.ok(results[0].added>0);assert.equal(results[1].added,0);
 assert.deepEqual(await data(p),before);
 await go(p,'question/q-table');
 assert.equal(await p.inputValue('[data-field="mean-table"]'),'204');
 assert.equal(await picture(p),'data:image/png;base64,'+dot);
 pass(previous+'-backup-import-and-dedup-keep-attempt-snapshots-and-table-drafts');
}
(async()=>{
 try{
  if(old)await migration();else report.migration='unverified: previous general HTML not supplied';
  await modes();
  await longBook();
  await preferences();
  await subjectsFlow();
  await preparation();
  await position();
  await recapState();
  await close();
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.remoteRequests,[]);
  pass('offline-file-no-script-or-network-errors');
  report.status='pass';
 }catch(e){
  report.status='fail';report.error=e.stack;process.exitCode=1;
  const p=context?.pages().at(-1);
  if(p&&!p.isClosed()){
   report.failedRoute=await p.evaluate(()=>location.hash).catch(()=>null);
   await p.screenshot({path:path.join(out,'failure.png'),animations:'disabled'}).catch(()=>{});
  }
 }finally{
  await close();
  fs.rmSync(scratch,{recursive:true,force:true});
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:report.status,checks:report.checks.length,error:report.error}));
 }
})();
