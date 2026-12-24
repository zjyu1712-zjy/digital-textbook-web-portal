/* The public five-lesson fixture. All calculations below are independent of the renderer. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),hash=require('node:crypto').createHash('sha256');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [file,out]=process.argv.slice(2).map(x=>path.resolve(x));
if(!out)throw Error('Usage: node tests/experiments-ui.cjs demo-subjects.html output-directory');
fs.mkdirSync(out,{recursive:true});
const report={status:'unverified',opening:'file://',offline:true,sha256:hash.update(fs.readFileSync(file)).digest('hex'),
  errors:[],remoteRequests:[],checks:[],screenshots:[]};
const pass=name=>report.checks.push({name,status:'pass'});
const kinds=['basis','ledger','evidence','multiplier','sample'];
async function ready(p,r){
  await p.waitForFunction(r=>window.DTH?.ready&&DTH.pending===0&&(!r||location.hash==='#'+r),r);
  await p.evaluate(()=>document.fonts.ready);
}
async function go(p,r){await p.evaluate(r=>DTH.go(r),r);await ready(p,r)}
async function fit(p){
  assert.equal(await p.locator('.katex-error').count(),0);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const overflow=await p.locator('.experiment').evaluateAll(nodes=>nodes.flatMap(el=>
    [el,...el.querySelectorAll('div,button,strong')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth])));
  assert.deepEqual(overflow,[]);
}
async function shot(target,name){
  const dest=path.join(out,name+'.png');
  if(target.page){
    const p=target.page();
    await p.evaluate(()=>scrollTo(0,0));
    const clip=await target.boundingBox();
    await p.screenshot({path:dest,animations:'disabled',fullPage:true,clip});
  }else await target.screenshot({path:dest,animations:'disabled'});
  report.screenshots.push(dest);
}
async function move(control,n){
  await control.evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input',{bubbles:true}))},n);
  assert.equal(await control.inputValue(),String(n));
}
async function verify(box,e){
  const ctl=box.locator('.xp-control'), first=ctl.first();
  const metric=()=>box.locator('strong[data-quant]').allTextContents();
  const start=await box.innerText();
  if(e.kind==='basis'){
    assert.deepEqual(await metric(),['6','6']);
    await box.locator('.q-preset').click();
    assert.deepEqual(await metric(),['0','0']);assert.equal(await box.locator('.q-face').count(),0);
    await first.press('ArrowLeft');assert.deepEqual(await metric(),['−1','1']);
    await move(first,-6);assert.deepEqual(await metric(),['−6','6']);
    assert.match(await box.locator('.xp-output').innerText(),/顺时针/);
  }else if(e.kind==='sample'){
    assert.deepEqual(await metric(),['6','5']);
    await first.press('End');assert.deepEqual(await metric(),['10','5']);
    await first.press('Home');assert.deepEqual(await metric(),['4','5']);
    await box.locator('.q-preset').click();assert.deepEqual(await metric(),['10','5']);
  }else if(e.kind==='multiplier'){
    assert.equal(await box.locator('.xp-income').textContent(),'480');
    await box.locator('.xp-zero').click();assert.equal(await box.locator('.xp-change').textContent(),'0');
    await first.press('ArrowLeft');assert.equal(await box.locator('.xp-change').textContent(),'−4');
    const rows=await box.evaluate(root=>{
      const list=[],slider=root.querySelector('input'),get=s=>root.querySelector(s);
      for(let d=-60;d<=100;d++){
        slider.value=d;slider.dispatchEvent(new Event('input',{bubbles:true}));
        let point=get('.now'),prior=get('.prior');
        list.push([+slider.value,+get('.xp-factor').innerText,+get('.xp-income').innerText,
          +get('.xp-change').innerText.replace('−','-'),point.cx.baseVal.value,point.cy.baseVal.value,
          prior?Math.sign(point.cx.baseVal.value-prior.cx.baseVal.value):0]);
      }
      return list;
    });
    for(const [i,[d,k,y,dy,xpos,ypos,order]] of rows.entries()){
      assert.deepEqual([d,k,y,dy,order],[i-60,4,400+4*d,4*d,Math.sign(d)]);
      assert.ok(Math.abs(xpos+ypos-280)<0.001);
    }
    await move(first,-20);assert.match(await box.locator('.xp-output').innerText(),/下移.*减少80/);
  }else if(e.kind==='ledger'){
    const num=s=>Number(s.replace(/[,\s，]/g,''));
    assert.equal(await ctl.count(),e.cases.length);
    for(const [i,c] of e.cases.entries()){
      await ctl.nth(i).press('Enter');
      assert.equal(await ctl.nth(i).getAttribute('aria-pressed'),'true');
      assert.equal(await box.locator('.ctx-event').innerText(),c.event);
      assert.equal(await box.locator('.ctx-why div').innerText(),c.why);
      for(const [n,name] of [c.debit,c.credit].entries()){
        const row=box.locator('.ctx-account').nth(n),acc=e.accounts.find(a=>a.name===name);
        let end=(acc.side==='debit'?1:-1)*acc.opening+(n===0?1:-1)*c.amount;
        assert.equal(await row.locator('.ctx-entry strong').innerText(),name);
        assert.equal(await row.locator('.ctx-entry b').innerText(),n===0?'借':'贷');
        assert.equal(num(await row.locator('.ctx-end strong').innerText()),Math.abs(end));
        if(end)assert.ok((await row.locator('.ctx-end span').innerText()).includes(end>0?'借':'贷'));
      }
    }
  }else{
    assert.equal(await ctl.count(),e.fragments.length);
    for(const [i,f] of e.fragments.entries()){
      await ctl.nth(i).press('Space');
      assert.equal(await ctl.nth(i).getAttribute('aria-pressed'),'true');
      assert.equal(await box.locator('[aria-pressed="true"]').count(),1);
      assert.equal(await box.locator('.ctx-principle').innerText(),f.principle);
      assert.equal(await box.locator('.ctx-infer div').innerText(),f.reason);
      assert.equal(await box.locator('.ctx-boundary div').innerText(),f.limit);
    }
  }
  assert.notEqual(await box.innerText(),start);
  return start;
}
async function test(b,w){
  const ctx=await b.newContext({viewport:{width:w,height:930},offline:true});
  const p=await ctx.newPage();p.setDefaultTimeout(6000);
  p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
  p.on('pageerror',e=>report.errors.push(e.message));
  await p.goto(pathToFileURL(file).href);await ready(p);
  report.browser=b.version()+' '+await p.evaluate(()=>navigator.userAgent);
  const course=await p.evaluate(()=>DTH.course);
  assert.deepEqual(course.chapters.map(ch=>ch.sections[0].teaching.experiment.kind),kinds);
  assert.equal(await p.locator('.xp-badge').count(),5);
  if(w===320)await p.locator('#read-zoom').click();
  await fit(p);await shot(p,'home-'+w);
  const state=()=>p.evaluate(async()=>[await DTH.db.list('attempts'),await DTH.db.list('drafts')]);
  const before=await state();
  for(const ch of course.chapters){
    await go(p,'chapter/'+ch.id);
    const e=ch.sections[0].teaching.experiment,box=p.locator('.experiment');
    assert.equal(await box.getAttribute('data-kind'),e.kind);
    await fit(p);
    if(w<=390&&e.kind==='multiplier')assert.ok((await box.locator('input').boundingBox()).width>w*0.65);
    if(w!==320)await shot(box,e.kind+'-'+w);
    const start=await verify(box,e);
    await fit(p);
    await shot(box,e.kind+'-changed-'+w);
    await box.locator('.xp-reset').click();
    assert.equal(await box.innerText(),start);
    assert.deepEqual(await state(),before);
    pass(w+'-'+e.kind+'-change-calculation-reset-isolation');
  }
  assert.deepEqual(await p.evaluate(()=>DTH.course.chapters),course.chapters);
  pass(w+'-source-preserved');
  const clipped=[];
  for(const route of [...course.chapters.map(c=>'chapter/'+c.id),...course.questions.map(q=>'question/'+q.id)]){
    await go(p,route);
    if(route.startsWith('question/')){
      assert.equal(await p.locator('#answer-slot').innerText(),'');
      await p.locator('#show-answer').click();await p.locator('.answer-content').waitFor();
    }
    await fit(p);
    clipped.push(...await p.locator('.formula,.katex-display,.table-scroll').evaluateAll((nodes,r)=>
      nodes.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[r,n.className,n.scrollWidth,n.clientWidth]),route));
  }
  assert.deepEqual(clipped,[]);
  pass(w+'-lesson-answer-formula-table-fit');
  await ctx.close();
}
(async()=>{
  let b;
  try{
    b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
    for(const w of [1440,390,320])await test(b,w);
    assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
    report.status='pass';
  }catch(e){report.status='fail';report.errors.push(e.stack);throw e}
  finally{
    if(b)await b.close();
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
    console.log(report.status,report.checks.length);
  }
})().catch(e=>{console.error(e);process.exitCode=1});
