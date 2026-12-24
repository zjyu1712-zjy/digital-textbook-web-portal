/* Run against the three self-authored examples, never a reader's own history.
 * Synthetic source revisions are confined to short-lived, offline browser contexts. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,subjects,prep,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Expected demo-general.html demo-subjects.html demo-preparation.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,checks:[],inputHashes:{},errors:[],remoteRequests:[],screenshots:[]};
for(const [name,file] of Object.entries({book,subjects,prep}))report.inputHashes[name]=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let browser;
async function ready(page,route){
 await page.waitForFunction(route=>DTH.ready&&!DTH.pending&&location.hash==='#'+route,route);
 await page.evaluate(()=>document.fonts.ready);
}
async function run(name,input,route,fn,width=1040){
 const context=await browser.newContext({offline:true,viewport:{width,height:750}});
 const p=await context.newPage();p.setDefaultTimeout(8500);
 p.on('pageerror',error=>report.errors.push(error.message));
 p.on('request',req=>{if(/^https?:/.test(req.url()))report.remoteRequests.push(req.url())});
 const row={name,status:'fail'};report.checks.push(row);
 try{
  await p.goto(pathToFileURL(input).href+'#'+route);
  await ready(p,route);
  assert.ok(await p.evaluate(()=>!!window.DTHAnchors),'Missing anchor engine');
  report.browser??=await p.evaluate(()=>navigator.userAgent);
  await fn(p);row.status='pass';
 }catch(e){report.errors.push(name+': '+e.stack)}
 finally{await context.close()}
}
async function shot(p,name){
 const file=path.join(out,name+'.png');await p.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);
}
async function check(){
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
 report.browserVersion=browser.version();
 await run('selection-overlap-hide-and-repaint',book,'chapter/ch1/k1',async p=>{
  const result=await p.evaluate(()=>{
   const A=DTHAnchors,el=document.querySelector('#k1 .lesson-body>p'),text=el.textContent;
   const sel=getSelection(),r=document.createRange();r.setStart(el.firstChild,2);r.setEnd(el.firstChild,17);
   sel.removeAllRanges();sel.addRange(r);
   const a=A.selection();sel.removeAllRanges();
   const first={id:'one',kind:'highlight',anchor:a,color:'yellow'};
   A.paint([first]);
   // Reselect across the mark's boundaries, using real DOM ranges.
   const s=document.createRange();s.setStart(el.querySelector('mark').firstChild,7);s.setEnd(el.lastChild,6);
   sel.addRange(s);const b=A.selection();sel.removeAllRanges();
   const second={id:'two',kind:'highlight',anchor:b,color:'blue'},note={id:'three',kind:'note',anchor:b};
   const rows=[first,second,note];
   A.paint(rows);
   const segments=[...el.querySelectorAll('mark')].map(m=>[m.textContent,m.dataset.kIds]);
   const ids=el.dataset.kIds,count=el.dataset.libCount,unchanged=el.textContent===text;
   A.paint(rows,true);const hidden=!el.querySelector('mark')&&!el.dataset.libCount;
   A.paint([second]);const kept=el.querySelector('mark')?.textContent;
   A.paint(rows);A.reveal(b);
   return {segments,ids,count,unchanged,hidden,kept,text,first:a.quote,second:b.quote};
  });
  const {text}=result;
  assert.equal(result.first,text.slice(2,17));assert.equal(result.second,text.slice(9,23));
  assert.deepEqual(result.segments,[[text.slice(2,9),'one'],[text.slice(9,17),'one two'],[text.slice(17,23),'two']]);
  assert.equal(result.ids,'one two three');assert.equal(result.count,'3');
  assert.ok(result.unchanged&&result.hidden);assert.equal(result.kept,result.second);
  await shot(p,'overlap');
 });
 await run('chapter-focus-recap-and-list-items',book,'chapter/ch1/k1',async p=>{
  const result=await p.evaluate(async()=>{
   const A=DTHAnchors,a=A.anchor(document.querySelector('#k1 .lesson-body>p'));
   const li=A.anchor(document.querySelector('#k-recap li'));
   const story=document.querySelector('#k1 .story'),s=A.anchor(story),contents=story.innerHTML;
   const item={id:'story',kind:'highlight',anchor:s,color:'green'};
   A.paint([item]);
   const intact=story.innerHTML===contents&&story.dataset.kColor==='green';
   await DTH.go('focus/ch1/k1');
   const focus=A.locate(a)?.textContent===a.quote&&A.locate(s)?.matches('.story');
   await DTH.go('recap/ch1/k1');
   return [intact,focus,A.locate(a)?.textContent===a.quote,A.locate(li)?.textContent===li.quote,
    A.resolve(a).status,A.anchor(A.locate(li)).path===li.path];
  });
  assert.deepEqual(result,[true,true,true,true,'exact',true]);
 },375);
 await run('source-index-excludes-hidden-answers-and-controls',book,'question/ex1',async p=>{
  const result=await p.evaluate(async()=>{
   const A=DTHAnchors,list=A.index(),q=A.anchor(document.querySelector('#question-content>p'));
   const field=document.querySelector('[data-field]');
   field.value='不得写入检索索引';
   const outside=A.anchor(field)===null,secret=A.index().some(r=>r.text.includes(field.value));
   const hidden=!document.querySelector('.answer-content');
   document.getElementById('show-answer').click();
   for(let i=0;i<100&&!document.querySelector('.answer-content');i++)await new Promise(r=>setTimeout(r,10));
   const answer=A.anchor(document.querySelector('.answer-content>p:not(.badge)'));
   return [hidden,outside,secret,q.scope,answer.scope,A.locate(answer)?.textContent===answer.quote,
    list.every(r=>r.anchor.scope!=='answer'),list.some(r=>r.anchor.id===q.id&&r.text===q.quote),
    A.index().every(r=>r.anchor.scope!=='answer'),A.resolve(answer).status];
  });
  assert.deepEqual(result,[true,true,false,'question','answer',true,true,true,true,'exact']);
 });
 await run('formula-experiment-and-table-integrity',subjects,'focus/math/s-math',async p=>{
  const result=await p.evaluate(()=>{
   const A=DTHAnchors,slots=['.lesson-body .formula','.experiment','.lesson-body td'].map(q=>document.querySelector(q));
   const fx=slots[0].innerHTML,xp=slots[1].innerHTML;
   const items=slots.map((el,n)=>({id:'item'+n,kind:'highlight',anchor:A.anchor(el),color:'purple'}));
   A.paint(items);
   const ok=slots[0].innerHTML===fx&&slots[1].innerHTML===xp&&slots[2].querySelector('mark')?.textContent===items[2].anchor.quote;
   const slider=slots[1].querySelector('input[type=range]');
   const prev=slots[1].textContent;slider.value=slider.min;slider.dispatchEvent(new Event('input',{bubbles:true}));
   const changed=prev!==slots[1].textContent;
   document.documentElement.dataset.theme='dark';A.reveal(items[0].anchor);
   return [ok,changed,items.map((row,n)=>A.locate(row.anchor)===slots[n]),items.map(row=>row.anchor.type)];
  });
  assert.deepEqual(result,[true,true,[true,true,true],['math','experiment','table']]);
  await shot(p,'narrow-dark-formula');
 },375);
 await run('saved-math-has-readable-short-label-and-typeset-quote',subjects,'chapter/math/s-math',async p=>{
  const formula=p.locator('#s-math .lesson-body .formula').first();
  await formula.click();await p.click('[data-lib-color=blue]');
  await p.waitForSelector('.formula[data-k-color=blue]');
  await formula.click();
  const label=p.locator('#lib-bar [data-open-id]').first();
  assert.doesNotMatch(await label.innerText(),/pmatrix|\\begin/);
  await label.click();assert.ok(await p.locator('#lib-dialog blockquote .katex').count());
  await p.click('#lib-save');await p.waitForSelector('#lib-dialog',{state:'hidden'});
  await formula.click();await p.click('[data-lib-create=bookmark]');
  assert.doesNotMatch(await p.inputValue('#lib-name'),/pmatrix|\\begin/);
  await p.click('#lib-save');await p.waitForSelector('#lib-dialog',{state:'hidden'});
  await p.evaluate(()=>DTH.go('library/bookmark'));
  assert.ok(await p.locator('#lib-list blockquote .katex').count());
  assert.doesNotMatch(await p.innerText('#lib-list h2'),/pmatrix|\\begin/);
 });
 await run('prep-lab-to-chapter',prep,'prep-unit/u1',async p=>{
  const result=await p.evaluate(async()=>{
   const A=DTHAnchors,lab=document.querySelector('.prep-lesson .lab-root'),text=document.querySelector('.prep-lesson .lesson-body p');
   const a=A.anchor(lab),b=A.anchor(text),source=lab.innerHTML;
   A.paint([{id:'lab',kind:'highlight',color:'red',anchor:a}]);
   const ok=source===lab.innerHTML;
   await DTH.go('chapter/c1/ratio');
   return [ok,a.id,a.type,A.locate(a)?.matches('.lab-root'),A.locate(b)?.textContent===b.quote];
  });
  assert.deepEqual(result,[true,'ratio','lab',true,true]);
 });
 await run('nested-details-inline-math-and-matrix',book,'chapter/ch1/k1',async p=>{
  const result=await p.evaluate(async()=>{
   const A=DTHAnchors,course=DTH.course,main=document.getElementById('main');
   const blocks=[{type:'details',title:'补充',blocks:[
    {type:'paragraph',runs:[{type:'text',text:'先看向量'},{type:'math',tex:'x^2'},{type:'text',text:'再看矩阵'}]},
    {type:'matrix',rows:[['1','0'],['0','1']]},
    {type:'diagram',alt:'折线',lines:[{points:[[0,5],[3,9]]}],labels:[]}
   ]}];
   course.chapters[0].sections[0].blocks=blocks;
   A.setup({course,main});await DTH.go('focus/ch1/k1');
   const details=main.querySelector('.lesson-body details'),el=details.querySelector('p'),fx=el.querySelector('.katex');
   const old=fx.innerHTML;
   const range=document.createRange();range.setStart(el.firstChild,1);range.setEnd(el.lastChild,2);
   const a=A.anchor(el,range),b=A.anchor(details.querySelector('.formula')),c=A.anchor(details.querySelector('svg'));
   A.paint([a,b,c].map((anchor,i)=>({id:'inline'+i,kind:'highlight',color:'green',anchor})));
   const at=A.reveal(b);
   return [a.quote,a.inlineMath,b.type,c.type,at===details.querySelector('.formula'),details.open,
    old===fx.innerHTML&&fx.isConnected,el.querySelectorAll('mark').length,!!fx.dataset.kIds];
  });
  assert.deepEqual(result,['看向量〔公式〕再看',['x^2'],'matrix','diagram',true,true,true,2,true]);
 });

 await run('recap-duplicates-and-lazy-full-text',book,'chapter/ch1/k1',async p=>{
  const result=await p.evaluate(async()=>{
   const A=DTHAnchors,course=DTH.course,main=document.getElementById('main');
   course.chapters[0].sections[0].blocks=[
    {type:'paragraph',text:'相同的句子。'},
    {type:'paragraph',text:'展开可见。'},
    {type:'paragraph',text:'相同的句子。',tone:'mistake'}
   ];
   A.setup({course,main});await DTH.go('recap/ch1/k1');
   const box=main.querySelector('.recap-item[data-section-id=k1]'),el=box.querySelector('.recap-point p'),detail=box.querySelector('.recap-evidence');
   const original=A.anchor(el);
   A.paint([{id:'last',kind:'highlight',anchor:original,color:'yellow'}]);
   detail.open=true;
   for(let i=0;i<80&&!detail.querySelector('mark');i++)await new Promise(r=>setTimeout(r,10));
   const rendered=[...detail.querySelectorAll('p')];
   return [original.path,rendered.map(p=>!!p.querySelector('mark')),rendered.map(p=>A.anchor(p).path)];
  });
  assert.deepEqual(result,['b2',[false,false,true],['b0','b1','b2']]);
 });
 await run('migration-alias-context-orphans-and-control-data',book,'chapter/ch1/k1',async p=>{
  const result=await p.evaluate(()=>{
   const A=DTHAnchors,course=DTH.course,main=document.getElementById('main');
   const s=course.chapters[0].sections[0],el=main.querySelector('#k1 .lesson-body>p');
   const range=document.createRange();range.setStart(el.firstChild,13);range.setEnd(el.firstChild,20);
   const anchor=A.anchor(el,range),frozen=JSON.stringify(anchor);
   const quote=anchor.quote,whole=A.anchor(el),original=structuredClone(s.blocks[0]);
   const q=A.index().find(x=>x.anchor.scope==='question').anchor;
   const originalQ=course.questions.find(x=>x.id===q.id);
   const apply=()=>A.setup({course,main});
   const state=()=>A.resolve(anchor).status;
   const results=[state()];
   course.version='revised';s.blocks.unshift({type:'paragraph',text:'新增一段。'});apply();
   results.push(state(),A.resolve(anchor).anchor.path);
   s.blocks[1].text='新导语。'+original.text;apply();
   results.push(state(),A.resolve(anchor).anchor.start,A.resolve(whole).status);
   s.blocks.push(structuredClone(s.blocks[1]));apply();results.push(state());
   s.blocks=[{type:'paragraph',text:'完全不同，却碰巧写着'+quote+'的另一篇文本。'}];apply();results.push(state());
   s.blocks=[original,structuredClone(original)];apply();results.push(state());
   s.blocks[1].anchorId='keep';apply();
   const tagged=A.index().find(x=>x.anchor.blockId==='keep').anchor;
   s.blocks.reverse();s.id='new-section';originalQ.id='new-question';apply();
   results.push(state(),A.resolve(q).status);
   course.migrations={sectionAliases:{k1:'middle',middle:s.id},questionAliases:{[q.id]:originalQ.id}};
   apply();results.push(A.resolve(tagged).anchor.path,A.resolve(tagged).status,A.resolve(q).anchor.id,
    A.resolve({scope:'section',id:'k1',quote:''}).anchor.id);
   course.migrations.sectionAliases.middle='k1';apply();results.push(A.resolve(tagged).status);
   results.push(frozen===JSON.stringify(anchor),A.valid({...anchor,selector:'script'}),A.valid({...anchor,start:-1}),
    A.resolve({...anchor,id:'__proto__'}).status);
   return results;
  });
  assert.deepEqual(result,['exact','moved','b1','moved',17,'orphan','orphan','orphan','orphan','orphan','orphan',
   'b0','moved','new-question','new-section','orphan',true,false,false,'orphan']);
 });
 await run('do-not-guess-removed-duplicates-changed-figures-or-row-identity',book,'chapter/ch1/k1',async p=>{
  const result=await p.evaluate(()=>{
   const A=DTHAnchors,course=DTH.course,main=document.getElementById('main');
   const section=course.chapters[0].sections[0];
   const table={type:'table',columns:['对象','计数'],rows:[['甲','1'],['乙','1']]};
   const figure={type:'diagram',alt:'同名图',lines:[{points:[[0,1],[1,2]]}],labels:[]};
   const same={type:'paragraph',text:'同文并不代表同义。'};
   section.blocks=[structuredClone(same),structuredClone(same),table,figure];
   A.setup({course,main});
   const rows=A.index().filter(x=>x.anchor.id===section.id);
   const [p1,p2]=rows.filter(x=>x.type==='paragraph').map(x=>x.anchor);
   const values=rows.filter(x=>x.type==='table'&&x.text==='1').map(x=>x.anchor);
   const diagram=rows.find(x=>x.type==='diagram').anchor;
   const before=[p1,p2].map(a=>A.resolve(a).status);
   section.blocks.shift();table.rows.reverse();figure.lines[0].points[0][1]=2;
   A.setup({course,main});
   const after=[p1,p2,diagram].map(a=>A.resolve(a).status);
   const moved=values.map(a=>A.resolve(a).anchor.path);
   table.rows[0][0]='丙';A.setup({course,main});
   const removed=A.resolve(values[1]).status;
   table.anchorId='table-1';table.rows=[['甲','1'],['甲','1']];A.setup({course,main});
   const repeated=A.index().find(x=>x.anchor.blockId==='table-1'&&x.text==='1').anchor;
   table.rows.shift();A.setup({course,main});
   return [before,after,moved,removed,A.resolve(repeated).status];
  });
  assert.deepEqual(result,[['exact','exact'],['orphan','orphan','orphan'],['b1.r2.c1','b1.r1.c1'],'orphan','orphan']);
 });
 await run('precise-reveal-deep-within-long-paragraph',book,'chapter/ch1/k1',async p=>{
  const result=await p.evaluate(async()=>{
   const A=DTHAnchors,course=DTH.course,main=document.getElementById('main');
   const prefix='原文开头。'.repeat(240),suffix='原文结尾。'.repeat(180);
   course.chapters[0].sections[0].blocks=[{type:'paragraph',text:prefix+'精准定位'+suffix}];
   A.setup({course,main});await DTH.go('focus/ch1/k1');
   const el=main.querySelector('#k1 .lesson-body p');
   const range=document.createRange();range.setStart(el.firstChild,prefix.length);range.setEnd(el.firstChild,prefix.length+4);
   const a=A.anchor(el,range);A.paint([{id:'middle',anchor:a,kind:'highlight',color:'underline'}]);
   A.reveal(a);
   const bounds=el.querySelector('mark').getBoundingClientRect();
   return [bounds.top>document.querySelector('.study-tools').getBoundingClientRect().bottom,bounds.bottom<innerHeight,el.getBoundingClientRect().top<-1000];
  });
  assert.deepEqual(result,[true,true,true]);
 },375);
}
check().catch(e=>report.errors.push(e.stack)).finally(async()=>{
 if(browser)await browser.close();
 report.status=report.checks.length&&report.checks.every(x=>x.status==='pass')&&!report.errors.length&&!report.remoteRequests.length?'pass':'fail';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
});
