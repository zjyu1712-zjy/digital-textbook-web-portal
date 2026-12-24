/* Portal learning-task contract in a real browser. All API responses are local test doubles. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[2] || path.join(root, '..', 'portal-checks-20261206', 'learning-ui'));
fs.mkdirSync(output, {recursive:true});
const report = {status:'running', mode:'local API test doubles; no real model calls', checks:[], screenshots:[], pageErrors:[], realModelCalled:false};
const payloads = [];
const pass = name => report.checks.push({name,status:'pass'});
const files = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]]);
const {version:skillVersion} = require('../skill/RELEASE.json');
const config = {ready:true,providerId:'bailian',provider:'阿里云百炼',skillVersion,retentionHours:24,accessCodeRequired:false,formats:['pdf','txt','md','docx','pptx'],limits:{maxFiles:8,maxFileBytes:1024*1024,maxTotalBytes:8*1024*1024}};
const server = http.createServer(async (request,response) => {
  const json = (status,value) => {response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(value));};
  if(request.url === '/api/config') return json(200,config);
  if(request.url === '/api/jobs' && request.method === 'POST') {
    const chunks=[];for await(const chunk of request) chunks.push(chunk);
    payloads.push(JSON.parse(Buffer.concat(chunks).toString()));
    return json(202,{id:`test-${payloads.length}`,token:'local-test-token'});
  }
  if(/^\/api\/jobs\/test-\d+$/.test(request.url)) {
    const index = Number(request.url.split('-').pop())-1;
    const job = payloads[index];
    return json(200,{title:job.title,status:'failed',stage:'planning',learningTask:job.learningTask,message:'测试响应：版本匹配检查未通过，未调用模型。',events:[],checks:[{name:'学习时间预算',status:'warning',detail:'合成提示：保留全部题目。'},{name:'合成待核验项',status:'unverified'}]});
  }
  const asset = files.get(request.url);
  if(asset) {response.writeHead(200,{'Content-Type':asset[1]});response.end(fs.readFileSync(path.join(root,'static',asset[0])));return;}
  response.writeHead(404);response.end();
});
let browser;
const sample = (name, data='测试资料') => ({name,mimeType:name.endsWith('.json')?'application/json':'text/plain',buffer:Buffer.from(typeof data==='string'?data:JSON.stringify(data))});
const backup = sample('完整学习备份.json',{format:'digital-textbook-backup',formatVersion:1,course:{id:'course',version:'1'},tables:{attempts:[],drafts:[],events:[],attachments:[],settings:[]}});
const course = schemaVersion => sample('原课程.json',{schemaVersion,id:'course',version:'1',chapters:[],questions:[]});
const snapshot = sample('原学习.html','<!doctype html><script>window.__uploadedHTMLExecuted = true</script><script id="course-data" type="application/json">{"schemaVersion":1}</script>');
async function changeTask(page, task) {await page.locator(`input[name="learningTask"][value="${task}"]`).check();}
async function clearFiles(page) {while(await page.locator('.remove-file').count()) await page.locator('.remove-file').first().click();}
async function submit(page) {
  const previous=payloads.length;
  await page.locator('#consent').check();
  assert(await page.locator('#submit-job').isEnabled());
  const response = page.waitForResponse(response=>response.url().endsWith('/api/jobs')&&response.request().method()==='POST');
  await page.locator('#submit-job').click();
  await response;
  await page.locator('#job-panel').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#job-status').textContent==='转换未完成');
  assert.equal(payloads.length,previous+1);
  return payloads.at(-1);
}
async function newTask(page, task) {await page.locator('#new-job').click();await changeTask(page,task);}
async function screenshot(page,name) {
  await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo({top:0,left:0,behavior:'instant'});});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.screenshot({path:path.join(output,name),fullPage:true,animations:'disabled'});
  report.screenshots.push(name);
}
(async()=>{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  report.browser=browser.version();
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const page=await context.newPage();
  page.on('pageerror',error=>report.pageErrors.push(error.message));
  page.on('request',request=>assert.equal(new URL(request.url()).origin,base,'No external requests allowed'));
  await page.goto(base);
  await page.getByText('转换服务已就绪',{exact:true}).waitFor();
  assert.equal(await page.title(),'书页 · 数字教材与备考');
  assert.equal(await page.locator('input[name="learningTask"]').count(),3);
  assert(await page.locator('input[name="learningTask"][value="textbook"]').isChecked());
  assert(await page.locator('#preparation-fields').isHidden());
  assert.equal(await page.locator('#skill-version').innerText(),`转换组件 ${require('../skill-lock.json').version}`);
  pass('三入口、默认数字教材和动态组件版本');
  await page.locator('#file-input').setInputFiles(sample('教材.txt'));
  await page.locator('#consent').check();
  await page.locator('#file-primary-0').uncheck();
  assert(await page.locator('#submit-job').isDisabled());
  assert.match(await page.locator('#file-error').innerText(),/至少标记一份主资料/);
  await page.locator('#file-primary-0').check();
  await page.locator('#material-mode').selectOption('combined');
  const textbook=await submit(page);
  assert.equal(textbook.learningTask,'textbook');
  assert.equal(textbook.mode,'combined');
  assert.equal(textbook.files[0].primary,true);
  assert.equal(textbook.files[0].usage,'primary');
  assert.deepEqual(await page.locator('#check-list .check-label').allTextContents(),['提示','未验证']);
  pass('教材主资料规则与独立组织方式保持');
  await newTask(page,'exam-prep');
  assert(await page.locator('#preparation-fields').isVisible());
  assert.equal(await page.locator('#study-days').inputValue(),'5');
  assert.equal(await page.locator('#minutes-per-day').inputValue(),'150');
  await page.locator('#file-input').setInputFiles(sample('题库.txt'));
  await page.locator('#consent').check();
  assert.equal(await page.locator('#file-role-0').inputValue(),'question_bank');
  await page.locator('#file-role-0').selectOption('textbook');
  assert(await page.locator('#submit-job').isDisabled());
  assert.match(await page.locator('#file-error').innerText(),/至少需要一份题库/);
  await page.locator('#file-role-0').selectOption('question_bank');
  for(const [selector,values] of [['#study-days',['0','61','1.5','']],['#minutes-per-day',['9','1441','10.5','']]]) {
    const original=await page.locator(selector).inputValue();
    for(const value of values) {await page.locator(selector).fill(value);assert(await page.locator('#submit-job').isDisabled());assert(await page.locator('#learning-error').isVisible());}
    await page.locator(selector).fill(original);
  }
  assert.equal(await page.locator('#learner').getAttribute('maxlength'),'1000');
  await page.locator('#learner').fill('已学基础，使用 iPad 和电脑');
  await page.locator('#study-days').fill('7');
  await page.locator('#minutes-per-day').fill('90');
  await page.locator('#material-mode').selectOption('outline');
  await screenshot(page,'exam-prep-desktop.png');
  const exam=await submit(page);
  assert.deepEqual([exam.learningTask,exam.learner,exam.studyDays,exam.minutesPerDay,exam.mode],['exam-prep','已学基础，使用 iPad 和电脑',7,90,'outline']);
  assert.equal(exam.files[0].role,'question_bank');
  assert.equal(exam.files.some(file=>file.role==='textbook'),false);
  pass('仅题库备考、数值范围与扁平请求参数');
  await newTask(page,'textbook');
  await page.locator('#file-input').setInputFiles(sample('教材.txt'));
  await changeTask(page,'targeted-review');
  assert.match(await page.locator('#file-error').innerText(),/暂不支持.*移除/);
  await page.locator('#consent').check();
  assert(await page.locator('#submit-job').isDisabled());
  assert.equal(await page.locator('.file-row').count(),1);
  await clearFiles(page);
  await page.locator('#file-input').setInputFiles([backup,snapshot]);
  await page.waitForFunction(()=>document.querySelector('#file-role-0').value==='learning_record');
  assert.equal(await page.locator('#file-role-1').inputValue(),'course_snapshot');
  assert.equal(await page.locator('#file-primary-0').isChecked(),false);
  assert.equal(await page.locator('#file-primary-1').isChecked(),false);
  assert(await page.locator('#file-primary-0').isDisabled());
  assert.equal(await page.locator('#file-usage-0').inputValue(),'reference');
  assert.equal(await page.evaluate(()=>window.__uploadedHTMLExecuted),undefined);
  assert.match(await page.locator('#review-upload-guide').innerText(),/当前仍不懂的题/);
  assert.match(await page.locator('#review-upload-guide').innerText(),/完整备份.*笔记.*图片/);
  assert.match(await page.locator('#upload-limits').innerText(),/需 2 份/);
  await changeTask(page,'textbook');
  assert.match(await page.locator('#upload-limits').innerText(),/最多 8 份/);
  assert(await page.locator('#submit-job').isDisabled());
  assert.match(await page.locator('#file-error').innerText(),/暂不支持.*移除/);
  await changeTask(page,'targeted-review');
  await page.locator('#file-role-1').selectOption('learning_record');
  assert.match(await page.locator('#file-error').innerText(),/学习记录必须是 JSON/);
  await page.locator('#file-role-1').selectOption('course_snapshot');
  for(const viewport of [{width:1440,height:1000},{width:1024,height:768},{width:820,height:1180},{width:768,height:1024},{width:390,height:844}]) {
    await page.setViewportSize(viewport);
    const width=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth}));
    assert(width.width<=width.viewport+1,`Horizontal overflow: ${JSON.stringify(width)}`);
    await screenshot(page,`review-${viewport.width}.png`);
  }
  const review=await submit(page);
  assert.equal(review.learningTask,'targeted-review');
  assert.deepEqual(review.files.map(file=>[file.role,file.primary,file.usage]),[['learning_record',false,'reference'],['course_snapshot',false,'reference']]);
  assert.match(await page.locator('#review-job-note').innerText(),/版本.*原学习记录保留.*独立专题/);
  pass('复盘 HTML 原样上传、不执行，两个 reference 文件无需主资料，失败保留与版本匹配说明');
  pass('切换任务阻止不兼容文件静默上传；桌面、iPad 与窄屏无横向溢出');
  for (const schemaVersion of [1,2]) {
    await newTask(page,'targeted-review');
    assert.match(await page.locator('#mode-hint').innerText(),/当前仍不懂的题/);
    await page.locator('#file-input').setInputFiles([backup,course(schemaVersion)]);
    await page.waitForFunction(()=>document.querySelector('#file-role-1').value==='course_snapshot');
    const reviewJSON=await submit(page);
    assert.deepEqual(reviewJSON.files.map(file=>file.role),['learning_record','course_snapshot']);
  }
  pass('schema 1 与 2 原课程 JSON 均按内容标识识别并提交');
  await newTask(page,'targeted-review');
  await page.locator('#file-input').setInputFiles([backup,{...snapshot,name:'原学习.htm'}]);
  await page.waitForFunction(()=>document.querySelector('#file-role-0').value==='learning_record');
  const reviewHTM=await submit(page);
  assert.equal(reviewHTM.files[1].role,'course_snapshot');
  assert.equal(reviewHTM.files[1].name,'原学习.htm');
  pass('HTM 课程副本与 HTML 使用相同的复盘提交方式');
  await newTask(page,'targeted-review');
  await page.locator('#file-input').setInputFiles([sample('未知.json',{hello:'world'}),sample('未辨别.json','not JSON')]);
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[id^="file-role-"]')).every(node=>!node.disabled));
  await page.locator('#consent').check();
  assert(await page.locator('#submit-job').isDisabled());
  assert.match(await page.locator('#file-error').innerText(),/选择.*资料类型/);
  await page.locator('#file-role-0').selectOption('learning_record');
  await page.locator('#file-role-1').selectOption('course_snapshot');
  assert(await page.locator('#submit-job').isEnabled());
  await page.locator('#file-input').setInputFiles(sample('多余.json',{hello:'world'}));
  await page.waitForFunction(()=>!document.querySelector('#file-role-2').disabled);
  await page.locator('#file-role-2').selectOption('course_snapshot');
  assert(await page.locator('#submit-job').isDisabled());
  assert.match(await page.locator('#file-error').innerText(),/恰好一份/);
  pass('未知 JSON 要求显式选择角色，多余复盘文件阻止提交；完整内容交由服务校验');
  config.limits.maxFiles=1;
  await page.reload();
  await page.getByText('转换服务已就绪',{exact:true}).waitFor();
  await changeTask(page,'targeted-review');
  assert.match(await page.locator('#upload-limits').innerText(),/复盘暂不可用/);
  await page.locator('#file-input').setInputFiles([backup,snapshot]);
  await page.locator('#consent').check();
  assert.match(await page.locator('#file-error').innerText(),/复盘需要 2 份/);
  assert(await page.locator('#submit-job').isDisabled());
  pass('复盘明确要求两份文件，服务上限不足时说明原因并阻止提交');
  assert.deepEqual(report.pageErrors,[]);
  report.status='pass';
})().catch(error=>{report.status='fail';report.error=error.stack;process.exitCode=1;}).finally(async()=>{
  if(browser) await browser.close();
  await new Promise(resolve=>server.close(resolve));
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({status:report.status,checks:report.checks.length,output,error:report.error||null}));
});
