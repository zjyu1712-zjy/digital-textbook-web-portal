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
async function subjectNavigation(p,c,width){
 const chapter=c.chapters[0],s=chapter.sections[0],q=c.questions[0];
 const location=c.pointLocations,points=s.knowledgePoints;
 assert.equal(points.length,2);
 assert.deepEqual(Object.keys(location).sort(),points.map(t=>t.id).sort());
 for(const point of points){
  assert.equal(location[point.id].sectionId,s.id);
  assert.deepEqual(point.questionIds,[q.id]);
 }
 const point=points.find(pt=>location[pt.id].layer==='reason'),alias=location[point.id].aliases[0];
 const section='chapter/'+chapter.id+'/'+s.id,question='question/'+q.id;
 assert.equal(alias,'有向面积');
 const target='.deep-layer[data-topic="reason"] .deep-text.lib-flash';
 if(width>600){
  await go(p,'home');await p.fill('#search',alias);await p.locator('#lib-found a').first().click();
  await p.waitForSelector(target);await ready(p);assert.equal(new URL(p.url()).hash,'#'+section);
  assert.match(await p.innerText(target),/逆时针/);
  await p.fill('#search','');
 }
 await go(p,question);
 await p.fill('[data-field="t"]','1.125');
 await p.click('.question-links [data-read-point="'+point.id+'"]');
 await p.waitForSelector(target);await ready(p);
 assert.equal(new URL(p.url()).hash,'#'+section);
 assert.ok(await p.isVisible('.deep-layer[data-topic="reason"] .katex'));
 await checkSize(p);
 await p.click('#back-question');await p.waitForSelector('[data-field="t"]');await ready(p);
 assert.equal(new URL(p.url()).hash,'#'+question);
 assert.equal(await p.inputValue('[data-field="t"]'),'1.125');
 assert.equal(await p.innerText('#answer-slot'),'');
}
async function learningEvidence(p,c){
 // Only the generated synthetic math exercise is submitted in this isolated profile.
 const q=c.questions[0];
 const submit=async(v)=>{
  for(const [key,value] of Object.entries({t:'1.5',det:v,area:'5'}))await p.fill('[data-field="'+key+'"]',value);
  await p.click('#answer-form [type=submit]');
  await p.locator('#question-status').filter({hasText:'已提交'}).waitFor();await ready(p);
 };
 const evidence=()=>p.evaluate(async id=>DTHQuiz.tags(DTH.course,await DTH.db.list('attempts'),await DTH.db.list('events')).get(id),q.id);
 const at=async day=>p.clock.setFixedTime(new Date('2026-04-'+day+'T03:00:00Z'));
 await go(p,'question/'+q.id);await p.click('#retry');await ready(p);
 await at('02');await submit('5');
 assert.ok((await evidence()).wrong);
 assert.equal(await p.locator('#answer-slot .why-guide').count(),0);
 await p.click('#show-answer');await p.waitForSelector('.answer-content');await ready(p);
 const suggestion=p.locator('#answer-slot .why-step');
 assert.equal(await suggestion.count(),1);
 assert.match(await suggestion.locator('summary').innerText(),/行列式可以是负数/);
 await suggestion.locator('summary').click();
 assert.ok(await suggestion.locator('.why-check').isVisible());
 assert.match(await suggestion.innerText(),/2 × \(−1\) − 3 = −5/);
 assert.doesNotMatch(await suggestion.innerText(),/3t/);
 assert.ok(await suggestion.locator('[data-feedback-demo]').isVisible());
 await checkSize(p);
 await at('03');await p.click('#retry');await ready(p);
 await p.click('#show-answer');await p.waitForSelector('.answer-content');
 assert.equal(await suggestion.count(),0);
 await submit('−5');
 const helped=await evidence();
 assert.ok(helped.help&&helped.recovered&&helped.unconfirmed&&!helped.independentCorrection);
 assert.ok(helped.awaiting);assert.equal(helped.interval.days,0);
 // A correct answer one minute after viewing the same question is a
 // correction, not the first of the two delayed tests on following days.
 for(const day of ['03','04','05']){
  if(day==='03')await p.clock.setFixedTime(new Date('2026-04-03T03:01:00Z'));
  else await at(day);
  await p.evaluate(id=>DTH.go('quiz/quick/'+id),q.id);
  await p.waitForSelector('#qz-fields');
  for(const [key,value] of Object.entries({t:'1.5',det:'-5',area:'5'}))await p.fill('#qz-fields [data-field="'+key+'"]',value);
  await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p);
  const f=await evidence();
  if(day==='03'){
   assert.ok(await p.isVisible('#qz-review [data-recent-view]'));
   assert.ok(f.recovered&&f.unconfirmed&&f.recent&&!f.independentCorrection);
   assert.equal(f.interval.days,0);
   continue;
  }
  assert.ok(f.independentCorrection);assert.equal(f.awaiting,false);
  assert.equal(f.interval.days,day==='04'?1:2);
  assert.equal(f.retained,day==='05');assert.equal(f.unconfirmed,day==='04');
 }
 await p.reload();await ready(p);
 assert.equal((await evidence()).retained,true);
 const saved=await p.evaluate(async()=>DTH.db.list('attempts'));
 assert.equal(saved.length,2);
 assert.equal(saved.find(a=>a.judgment.status==='correct').userAnswer.det,'−5');
 assert.deepEqual(saved.map(a=>a.judgment.status).sort(),['correct','incorrect']);
 assert.equal(saved.filter(a=>a.viewedAnswerBeforeSubmission).length,1);
 for(const a of saved){
  assert.equal(a.partRecord.rows.length,3);
  for(const r of a.partRecord.rows)assert.deepEqual(r.conclusion,c.partSolutions[q.id][r.part].conclusion);
 }
}
async function scopedFeedback(p,c){
 // Find the remapped statistics question in the *downloaded* course.
 const rows=c.questions.filter(q=>q.parts.some(part=>part.fields.some(f=>f.id==='after_mean')));
 assert.equal(rows.length,1);
 await p.clock.setFixedTime(new Date('2026-04-06T03:00:00Z'));
 await p.evaluate(id=>DTH.go('quiz/quick/'+id),rows[0].id);
 await p.waitForSelector('#qz-fields');
 assert.equal(await p.innerText('#qz-progress'),'已记录输入 0 / 1');
 for(const [key,value] of Object.entries({before_mean:'10',before_median:'9',after_mean:'10'})){
  await p.fill('#qz-fields [data-field="'+key+'"]',value);
 }
 await p.waitForFunction(()=>!DTH.pending&&!DTHQuiz.dirty());
 assert.equal(await p.innerText('#qz-progress'),'已记录输入 1 / 1');
 assert.equal(await p.inputValue('#qz-fields [data-field="after_median"]'),'');
 await p.click('#qz-finish');await p.click('#qz-submit');await p.waitForSelector('#qz-review');await ready(p);
 const panel=p.locator('#qz-review'),full=panel.locator('[data-full-solution]');
 assert.ok(await panel.locator('[data-first-check=after_mean]').isVisible());
 assert.match(await panel.innerText(),/中位数.*未填/);
 assert.doesNotMatch(await panel.innerText(),/中位数为\s*7|中间两项变成|7\.5|易错点/);
 await panel.locator('[data-feedback-field=after_mean] > summary').click();
 assert.ok(await panel.locator('[data-feedback-field=after_mean] .why-check').isVisible());
 assert.doesNotMatch(await panel.innerText(),/中位数为\s*7|中间两项变成|7\.5|易错点/);
 await checkSize(p);
 await full.locator(':scope > summary').click();
 assert.match(await full.innerText(),/中位数为\s*7/);
 assert.match(await full.innerText(),/7\.5/);
 await checkSize(p);
}
async function runOne(b,html,name,width){
 const ctx=await b.newContext({offline:true,viewport:{width,height:920}});
 try{
  const p=await ctx.newPage();p.setDefaultTimeout(10000);
  p.on('pageerror',e=>report.errors.push(e.stack||e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
  if(name==='subjects')await p.clock.setFixedTime(new Date('2026-04-01T03:00:00Z'));
  await p.goto(pathToFileURL(html).href);await ready(p);
  const c=await p.evaluate(()=>DTH.course);
  assert.equal(c.generator.skillVersion,'3.7.0');
  assert.equal(c.generator.name,'digital-textbook-web-portal');
  assert.equal(c.validation.sourceIntegrity.profile,'3.7');
  assert.equal(c.sourceIntegrity.required,true);
  const n=name==='subjects'?12:3;
  const integrity=c.validation.sourceIntegrity,review=name==='targeted-review',subjects=name==='subjects';
  const mapped=subjects?15:review?2:4,excluded=review?0:6,requirements=subjects?31:6;
  assert.equal(c.gradeProofs,undefined);assert.equal(c.sourceInventory.pageEvidence,undefined);
  assert.equal(integrity.locatedSentences,subjects?90:review?5:12);
  assert.equal(integrity.sentences,integrity.locatedSentences);
  const grade=c.validation.gradeChecks;
  assert.equal(grade.status,subjects?'pass':'not-applicable');
  assert.equal(grade.fields,subjects?10:0);assert.equal(grade.recomputed,grade.fields);
  assert.equal(grade.simulatedInputs??0,2*grade.fields);
  assert.equal(c.calculationReviews,undefined);
  assert.equal(grade.checkedSteps,subjects?30:0);
  assert.equal(grade.uncheckedSteps,subjects?42:0);
  assert.equal(grade.reviewedSteps,grade.uncheckedSteps);
  assert.equal(grade.pendingSteps,0);assert.equal(grade.failedSteps,0);
  assert.equal(grade.stepReview.length,grade.uncheckedSteps);
  assert.equal(grade.stepReview.filter(r=>r.scope==='answer').length,subjects?6:0);
  for(const step of grade.stepReview){
   assert.equal(step.status,'reviewed');
   for(const key of ['reason','expression','key','evidence','sources','method','result','issues'])assert.equal(step[key],undefined);
   if(step.scope==='answer'){
    assert.ok(c.questions.some(q=>q.id===step.questionId&&q.answer.blocks[step.path[0]]));
   }else if(step.scope==='activeQuestion'){
    assert.ok(c.active.questions[step.targetId]);
   }else{
    assert.ok(c.chapters.some(ch=>ch.sections.some(s=>s.id===step.targetId)));
   }
  }
  assert.equal(integrity.highRiskExclusions,excluded);
  assert.equal(integrity.reviewedExclusions,integrity.highRiskExclusions);
  assert.equal(integrity.sourceLeaves,integrity.mappedLeaves);
  if(!review)assert.equal(integrity.sourceLeaves,subjects?12:2);
  assert.equal(integrity.mappedParagraphs,mapped);assert.equal(integrity.excludedParagraphs,excluded);
  assert.equal(integrity.paragraphs,mapped+excluded);assert.equal(integrity.requirements,requirements);
  await go(p,'home');await p.locator('.plan-entry.has-agenda').waitFor();
  assert.match(await p.innerText('.plan-entry.has-agenda'),/建议|自由|完成|休息/);
  const dates=await p.evaluate(()=>['完整想起','遗漏部分'].map(rating=>DTHPlan.spacing([
   {day:'2026-04-01',rating:'完整想起'},{day:'2026-04-03',rating}]).due));
  assert.deepEqual(dates,['2026-04-04','2026-04-04']);
  await go(p,'sources');
  const sources=p.locator('.part-sources');
  await sources.locator(':scope > summary').click();
  assert.ok((await sources.innerText()).includes('已绑定解析的小问 '+n+' / '+n));
  assert.ok((await sources.innerText()).includes('各问结论已定位 '+n+' / '+n));
  assert.ok((await sources.innerText()).includes('已定位原句 '+integrity.locatedSentences+' / '+integrity.sentences));
  if(subjects)assert.ok((await sources.innerText()).includes('按题设复算 10 项'));
  assert.ok((await sources.innerText()).includes('自动核对 '+grade.checkedSteps+' 处 · 逐式复核 '+grade.reviewedSteps+' 处 · 待核 0 处 · 冲突 0 处'));
  assert.ok((await sources.innerText()).includes('高风险排除已复核 '+integrity.reviewedExclusions+' / '+integrity.highRiskExclusions));
  if(subjects){
   const locations=sources.locator('.check-list');
   assert.equal(await locations.locator('ol').isVisible(),false);
   await locations.locator('summary').click();
   const rows=locations.locator('li');
   assert.equal(await rows.count(),grade.reviewedSteps);
   assert.ok((await rows.allInnerTexts()).every(text=>text.endsWith('已复核')));
   const hrefs=await rows.locator('a').evaluateAll(links=>links.map(link=>link.hash));
   assert.deepEqual(hrefs,grade.stepReview.map(step=>{
    if(step.scope==='answer'||step.scope==='activeQuestion')return '#question/'+step.targetId;
    const ch=c.chapters.find(ch=>ch.sections.some(s=>s.id===step.targetId));
    return '#focus/'+ch.id+'/'+step.targetId;
   }));
  }
  assert.ok((await sources.innerText()).includes('原段共 '+(mapped+excluded)+' 处 · 已关联 '+mapped+
   ' 处 · 说明排除理由 '+excluded+' 处 · 已核对回答要素 '+requirements+' 项'));
  await checkSize(p);
  let deep=0,parts=0,multis=0,jumps=0,coaches=0,whySteps=0,whyMatches=0,changeCases=0,supports=0;
  for(const ch of c.chapters){
   await go(p,'chapter/'+ch.id);
   for(const s of ch.sections){
    const g=c.deepReading?.[s.id];
    if(!g)continue;
    const panel=p.locator('.deep-guide[data-deep-id="'+s.id+'"]');
    assert.equal(await panel.locator('.deep-content').isVisible(),false);
    await panel.locator(':scope > summary').click();
    assert.equal(await panel.locator('.deep-layer:visible').count(),g.layers.length);
    assert.equal(await panel.locator('.deep-here [data-deep-state]').getAttribute('data-deep-state'),s.id);
    const compared=panel.locator('.case-compare');
    assert.equal(await compared.count(),1);
    assert.ok((await compared.innerText()).includes('换个条件 · AI 辅助'));
    assert.equal(await compared.locator('dl').isVisible(),false);
    assert.match(c.reflectionVersions[s.id],/^[a-f0-9]{64}$/);
    const predict=panel.locator('[data-reflect=prediction]');
    const correction=panel.locator('[data-reflect=correction]');
    assert.equal(await correction.isVisible(),false);
    await predict.fill('请先核对条件 '+s.id);
    await compared.locator('summary').click();
    assert.ok(await compared.locator('dl').isVisible());
    assert.deepEqual(await compared.locator('[data-change]').allTextContents(),
     ['prompt','fixed','change','reason','boundary'].map(k=>g.changeCase[k]));
    assert.ok(await compared.locator('[data-change]').evaluateAll(nodes=>nodes.every(el=>{
     const a=DTHAnchors.anchor(el);return a&&a.quote===el.textContent&&DTHAnchors.resolve(a).status==='exact';
    })));
    assert.equal(g.changeCase.practiceId,g.coach.practiceId);
    assert.equal(await compared.locator('.case-try').getAttribute('href'),'#question/'+g.changeCase.practiceId);
    await checkSize(p);
    await p.waitForFunction(key=>document.querySelector('.deep-guide[data-deep-id="'+key+'"] [data-reflect=prediction]').readOnly,s.id);
    await correction.fill('订正 '+s.id);
    await compared.locator('summary').click();changeCases++;
    const help=panel.locator('.study-support'),solve=help.locator('.support-solution');
    assert.equal(await solve.isVisible(),false);
    await help.locator(':scope > summary').click();
    assert.deepEqual(await help.locator('[data-support]').allTextContents(),
     ['concept','example','pitfall','task','solution'].map(k=>g.support[k]));
    assert.equal(await help.locator('[data-support=solution]').isVisible(),false);
    await help.locator('[data-reflect=drill]').fill('只答这一步 '+s.id);
    await solve.locator('summary').click();
    assert.ok(await help.locator('[data-support=solution]').isVisible());
    assert.equal(await help.locator('.support-try').getAttribute('href'),'#question/'+g.changeCase.practiceId);
    await p.waitForFunction(key=>document.querySelector('.deep-guide[data-deep-id="'+key+'"] [data-reflect=drill]').readOnly,s.id);
    await p.evaluate(()=>DTHReflection.flush());
    assert.ok(await p.evaluate(async key=>(await DTH.db.list('events')).some(r=>r.type==='reflection-v1'&&
     r.sectionId===key&&r.viewed&&r.checked&&r.prediction==='请先核对条件 '+key&&r.correction==='订正 '+key&&r.drill==='只答这一步 '+key),s.id));
    await checkSize(p);
    await help.locator('.support-step').click();
    assert.ok(await panel.locator('.why-step').nth(g.support.step).evaluate(el=>el.open));
    await panel.locator('.why-step').nth(g.support.step).locator('summary').click();
    await help.locator(':scope > summary').click();supports++;
    const steps=panel.locator('.why-step');
    assert.equal(await steps.count(),g.whySteps.length);
    assert.equal(await panel.locator('.why-step[open]').count(),0);
    for(const [i,step] of g.whySteps.entries()){
     const card=steps.nth(i),toggle=card.locator('summary');
     assert.equal(await toggle.textContent(),step.question);
     await toggle.click();
     assert.ok(await card.locator('.why-check').isVisible());
     assert.deepEqual(await card.locator('[data-why]').allTextContents(),[step.reason,step.check]);
     assert.ok(await card.locator('[data-why]').evaluateAll(nodes=>nodes.every(el=>{
      const anchor=DTHAnchors.anchor(el);
      return anchor&&DTHAnchors.resolve(anchor).status==='exact'&&anchor.quote===el.textContent;
     })));
     if(step.tex){
      assert.ok(await card.locator('.katex').isVisible());
      await p.evaluate(()=>document.fonts.ready);
      assert.ok(await card.locator('.katex-display').evaluate(el=>el.scrollWidth<=el.clientWidth+2));
     }
     if(step.match){
      assert.ok(c.questions.some(q=>q.id===step.match.questionId&&q.knowledgeIds.includes(s.id)&&
       q.parts.some(part=>part.id===step.feedback.partId&&part.fields.some(field=>field.id===step.match.fieldId))));
      assert.ok(step.feedback.reason&&step.feedback.check);
      if(subjects)assert.ok(step.feedback.selfCheck?.trim());
      whyMatches++;
     }
     await toggle.click();whySteps++;
    }
    for(const x of g.layers)assert.ok((await panel.textContent()).includes(x.text),'Teaching text missing');
    if(g.explore)assert.ok((await panel.locator('.deep-result').innerText()).trim());
    const coach=g.coach,feedback=panel.locator('.coach-reason'),options=panel.locator('.coach-pick button');
    assert.ok(coach&&c.questions.some(q=>q.id===coach.practiceId&&q.knowledgeIds.includes(s.id)));
    assert.equal(await options.count(),coach.choices.length);assert.equal(await feedback.isVisible(),false);
    for(const [i,choice] of coach.choices.entries()){
     await options.nth(i).click();
     assert.equal(await feedback.getAttribute('data-fits'),String(choice.fits));
     assert.ok((await feedback.innerText()).endsWith(choice.why));
     assert.equal(await panel.locator('.coach-pick [aria-pressed=true]').count(),1);
    }
    await panel.locator('.coach-path summary').click();
    assert.deepEqual(await panel.locator('.coach-path li').allTextContents(),coach.steps);
    assert.ok((await panel.locator('.coach-limit').innerText()).includes(coach.boundary));
    await checkSize(p);
    if(!deep)await screenshot(p,panel,name+'-'+width+'-guide');
    deep++;
    await panel.locator('.coach-try').click();
    await p.waitForSelector('#answer-form');await ready(p);
    assert.equal(new URL(p.url()).hash,'#question/'+coach.practiceId);
    assert.equal(await p.innerText('#answer-slot'),'');coaches++;
   }
  }
  assert.equal(deep,name==='subjects'?5:1);assert.equal(coaches,deep);assert.equal(changeCases,deep);assert.equal(supports,deep);
  assert.equal(whySteps,subjects?19:2);assert.equal(whyMatches,subjects?10:0);
  if(name==='subjects')await subjectNavigation(p,c,width);
  for(const q of c.questions){
   await go(p,'question/'+q.id);
   assert.equal(await p.locator('#answer-slot').innerText(),'');
   assert.equal(await p.locator('fieldset').count(),q.parts.length);
   await p.click('#show-answer');await p.waitForSelector('#answer-slot .answer-content');
   assert.equal(await p.locator('#answer-slot .why-step').count(),0);
   const rows=await p.evaluate(id=>DTHParts.snapshot(DTH.course.questions.find(q=>q.id===id)).rows,q.id);
   assert.deepEqual(rows.map(x=>x.part),q.parts.map(x=>x.id));
   for(const r of rows){
    const source=c.partSolutions[q.id][r.part];
    assert.equal(r.status,'ready');assert.deepEqual(r.blocks,source.blocks);
    assert.ok(r.conclusion&&r.blocks.includes(r.conclusion.block));
    assert.deepEqual(r.conclusion,source.conclusion);
    assert.deepEqual(source.requirements.result,r.conclusion);
    assert.match(source.reviewedDigest,/^[a-f0-9]{64}$/);assert.ok(source.reviewNote.trim());
    assert.deepEqual(r.sourceRefs,source.sourceRefs||[]);assert.equal(r.provenance,source.provenance);
   }
   if(q.parts.length>1){
    const panel=p.locator('#answer-slot .part-sources');
    if(!await panel.evaluate(el=>el.open))await panel.locator(':scope > summary').click();
    assert.equal(await panel.locator('.part-row:visible').count(),rows.length);
    for(const [i,r] of rows.entries()){
     const text=await panel.locator('.part-row').nth(i).innerText();
     if(r.provenance==='ai')assert.match(text,/AI生成参考答案，非官方答案/);
     const button=panel.locator('.part-row').nth(i).locator('.solution-jump');
     assert.equal(await button.getAttribute('data-solution-block'),String(r.conclusion.block));
     await button.click();
     assert.ok(await panel.evaluate((el,index)=>{
      let block=el.nextElementSibling;
      for(let n=0;n<index;n++)block=block.nextElementSibling;
      return block.classList.contains('solution-focus');
     },r.conclusion.block));
     if(r.conclusion.quote){
      const selected=await p.evaluate(()=>[...CSS.highlights.get('answer-conclusion')][0].toString());
      assert.equal(selected,r.conclusion.quote);
     }
     jumps++;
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
  assert.equal(jumps,name==='subjects'?12:2);
  if(name==='subjects'){await learningEvidence(p,c);await scopedFeedback(p,c)}
  report.checks.push({name,width,deep,parts,multis,jumps,dates,mapped,excluded,requirements,coaches,whySteps,whyMatches,changeCases,supports,
   ...(name==='subjects'?{pointNavigation:true,assistedThenIndependent:true,mathMinusPreserved:true,postSubmitSuggestion:true,recentCorrection:true,scopedFeedback:true}:{}),status:'pass'});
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
