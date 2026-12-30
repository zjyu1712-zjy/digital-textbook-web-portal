/* Offline v1 migration, immutable active history and backup checks.
 * node tests/active-store-ui.cjs demo-general.html old-2.4.0/demo-general.html out
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,old,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Expected current general demo, 2.3.0, 2.4.0 or 2.5.0 general demo, output directory.');
fs.mkdirSync(out,{recursive:true});
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={status:'unverified',opening:'file://',offline:true,checks:[],errors:[],remoteRequests:[],
 inputHashes:{book:hash(fs.readFileSync(book)),old:hash(fs.readFileSync(old))}};
const pass=name=>report.checks.push({name,status:'pass'});
let browser;
async function open(file=book,context){
 const c=context||await browser.newContext({offline:true,acceptDownloads:true});
 const p=await c.newPage();
 p.setDefaultTimeout(12000);
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))report.remoteRequests.push(r.url())});
 await p.goto(pathToFileURL(file).href);
 await p.waitForFunction(()=>window.DTH?.ready&&DTH.pending===0);
 report.browser=await p.evaluate(()=>navigator.userAgent);
 assert.ok(await p.evaluate(()=>DTH.db?.writable));
 if(file===book)assert.ok(await p.evaluate(()=>window.DTH?.activeStore),'missing active store');
 return p;
}
const backup=p=>p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
const restore=(p,b)=>p.evaluate(b=>DTH.db.importBackup(b),b);
const list=p=>p.evaluate(()=>DTH.activeStore.list());
const load=(p,key)=>p.evaluate(key=>DTH.activeStore.load(key),key);
const save=(p,key,data,action,previous=null)=>p.evaluate(a=>DTH.activeStore.save(...a),[key,data,action,previous]);
const recall={kind:'recall',id:'recall',version:'v1',target:'k1',scope:'section'};
const row=e=>e.type==='active-v1';

const dot='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const qKey={scope:'question',kind:'steps',id:'steps',target:'q-mean',version:'qv1'};
const item={id:'add',input:'111',prompt:'求和',status:'draft',hints:0,revealed:false,rating:''};
const snapshot={items:[item],index:0,itemId:'add'};
async function seedOld(legacy){
 const original=await legacy.evaluate(async dot=>{
  const db=DTH.db,notebook=await DTHNotebookStore.open(db,DTH.course);
  const anchor={scope:'section',id:'k1',quote:''};
  await notebook.save({kind:'highlight',anchor,color:'yellow'});
  const note=await notebook.save({kind:'note',anchor,title:'本地旧笔记',body:'摘录',tags:[]},
    [new File([Uint8Array.from(atob(dot),c=>c.charCodeAt(0))],'解题.png',{type:'image/png'})]);
  await db.knowledge('k1','starred',true);
  const question=DTH.course.questions.find(q=>q.id==='q-mean');
  const draft=await db.saveDraft({id:'old-submitted',questionId:question.id,questionVersion:question.version,answers:{value:'1000'},attachments:[]});
  await db.submit({draft,question,judgment:{kind:'self'}});
  await db.saveDraft({id:'before',questionId:question.id,questionVersion:question.version,answers:{value:'8'},attachments:[]});
  return note;
 },dot);
 const before=await backup(legacy);
 return {original,before};
}
async function migrate(){
 const legacy=await open(old);
 const older=await legacy.evaluate(()=>DTH.course.version);assert.ok(['2.3.0','2.4.0','2.5.0','2.6.0','2.7.0','2.8.0','2.9.0','3.0.0','3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(older));
 const {original,before}=await seedOld(legacy);
 assert.equal(before.formatVersion,1);
 assert.equal(before.tables.attempts.length,1);
 if(older==='2.3.0')assert.equal('trainingTracking' in before.tables.attempts[0],false);
 else assert.equal(before.tables.attempts[0].trainingTracking,1);
 const p=await open(book,legacy.context());
 assert.equal(await p.evaluate(()=>DTH.db.db.version),1);
 const fresh=await open();
 await restore(fresh,before);
 assert.equal((await restore(fresh,before)).added,0);
 for(const page of [fresh,p]){
  const b=await backup(page);
  for(const t of ['notes','progress','attempts','drafts','attachments'])assert.deepEqual(b.tables[t],before.tables[t]);
  assert.deepEqual(await list(page),[]);
 }
 await legacy.close();await fresh.context().close();
 pass(older+'-v1-preserves-note-highlight-image-submission-and-draft-in-place-and-after-import');
 return {p,original,before,older};
}
async function seedTraining(p,original,before){
 const card={scope:'note',kind:'card',target:original.id,version:original.revision,id:'card'};
 const predict={...recall,kind:'predict',id:'predict'};
 const cause={...qKey,id:'cause',kind:'cause',attempt:'old-submitted'};
 const hint={...qKey,id:'hint',kind:'hint',attempt:'before'};
 const variant={...qKey,id:'change',kind:'variant'};
 await save(p,predict,{choice:'甲',reason:'核对数据',input:'<img onerror="unsafe">',ready:true},'submit');
 const a=await save(p,recall,{input:'先回想'},'draft');
 assert.equal((await save(p,recall,a.data,'draft',a)).id,a.id);
 const b=await save(p,recall,{input:'完成回忆',ready:true},'submit',a);
 const c=await save(p,recall,{...b.data,rating:'完整想起'},'rate',b);
 const d=await save(p,recall,{input:''},'reset',c);
 const e=await save(p,recall,{input:'第二次'},'submit',d);
 assert.notEqual(e.id,b.id);assert.ok(e.at>b.at);
 await save(p,qKey,snapshot,'draft');
 await save(p,variant,{...item,id:'change',input:'124',revealed:true,status:'shown'},'reveal');
 await save(p,hint,{hints:1},'hint');
 await save(p,cause,{cause:'忽略条件',detail:'确认原文'},'mark');
 const enrolled=await save(p,card,{enrolled:true},'mark');
 const deleted=await save(p,card,{enrolled:false},'delete',enrolled);
 assert.deepEqual(await load(p,card),deleted);
 assert.equal(await load(p,{...hint,attempt:'old-submitted'}),null);
 const all=await list(p);
 assert.equal(all.length,12);
 assert.equal(new Set(all.map(r=>r.key.kind)).size,7);
 for(const t of ['progress','notes','attempts','drafts','attachments'])
  assert.deepEqual((await backup(p)).tables[t],before.tables[t]);
 return {all,e};
}
async function training(p,original,before){
 const {all,e}=await seedTraining(p,original,before);
 pass('seven-kinds-eight-actions-versioned-without-changing-any-original-attempt-or-note');
 const context=p.context();await p.close();
 const reopened=await open(book,context);
 assert.deepEqual(await list(reopened),all);
 assert.deepEqual((await load(reopened,qKey)).data,snapshot);
 assert.deepEqual(await load(reopened,recall),e);
 const newest=await backup(reopened);
 const target=await open(),shuffled=structuredClone(newest);
 shuffled.tables.events.push(structuredClone(shuffled.tables.events.find(row)));
 shuffled.tables.events.reverse();
 await restore(target,shuffled);
 assert.equal((await restore(target,newest)).added,0);
 assert.equal((await restore(target,before)).added,0);
 assert.deepEqual(await list(target),all);
 assert.equal((await backup(target)).tables.attachments[0].blob.data,dot);
 pass('close-reopen-out-of-order-complete-backup-exact-repeat-and-old-backup-no-rollback');
 const submit=await target.evaluate(async()=>{
  const db=DTH.db,draft=await db.get('drafts','before'),question=DTH.course.questions.find(q=>q.id===draft.questionId);
  return db.submit({question,draft,judgment:{kind:'self'}});
 });
 assert.equal(submit.trainingTracking,1);
 assert.deepEqual((await backup(target)).tables.attempts.find(r=>r.id==='old-submitted'),before.tables.attempts[0]);
 pass('submitted-attempt-tracking-distinguishes-legacy-records-without-rewriting-them');
 await context.close();await target.context().close();
 return {newest,e};
}
async function rejectMalformed(newest){
 const p=await open();
 const cases=[
  b=>b.tables.events.splice(b.tables.events.findIndex(r=>r.action==='draft'&&r.key.kind==='recall'),1),
  b=>{b.tables.notes=[]},
  b=>{b.tables.events.find(row).at='2026-02-30T12:00:00.000Z'},
  b=>{b.tables.events.find(row).previous='invalid'},
  b=>{b.tables.events.find(row).key.id=''},
  b=>{b.tables.events.find(row).type='prep-reading'},
  b=>{b.tables.events.find(row).key.scope='alien'},
  b=>{b.tables.events.find(row).courseId='wrong-book'},
  b=>{b.tables.events.find(row).action='out-of-spec'},
  b=>{b.tables.events.find(row).data.constructor='unknown'},
  b=>{b.tables.events.find(row).data.hintCount=-1},
  b=>{b.tables.events.find(row).data.afterSubmission='fake'},
  b=>{b.tables.events.find(r=>r.key?.kind==='steps').data.items=[null]},
  b=>{b.tables.events.find(r=>r.key?.kind==='steps').data.index=2},
  b=>{b.tables.events.find(r=>r.key?.kind==='card').key.version=crypto.randomUUID()},
  b=>{b.tables.attempts[0].trainingTracking='1'}
 ];
 for(const edit of cases){
  const changed=structuredClone(newest);edit(changed);
  await assert.rejects(restore(p,changed));
 }
 for(const t of ['events','notes','attachments','attempts','drafts'])assert.equal((await backup(p)).tables[t].length,0);
 pass('malformed-and-disconnected-revisions-rejected-without-partial-import-'+cases.length);
 await restore(p,newest);
 const tampered=structuredClone(newest);tampered.tables.events.find(row).data.input='changed';
 await assert.rejects(restore(p,tampered),/冲突/);
 const partial=structuredClone(newest);
 partial.tables.events=partial.tables.events.filter(e=>e.action!=='draft');
 await assert.rejects(restore(p,partial),/历史/);
 assert.deepEqual((await backup(p)).tables.events,newest.tables.events);
 pass('same-id-different-data-rejected-and-existing-parent-never-conceals-broken-backup');
 await p.context().close();
}
async function forks(newest,e){
 const p=await open(),q=await open();
 for(const page of [p,q])await restore(page,newest);
 const local=await save(p,recall,{input:'电脑'},'draft',e);
 const remote=await save(q,recall,{input:'平板'},'draft',e);
 await save(q,{...recall,id:'extra'},{input:'独立行'},'draft');
 const fork=await backup(q);
 await assert.rejects(restore(p,fork),/冲突/);
 assert.deepEqual(await load(p,recall),local);
 assert.deepEqual(await load(q,recall),remote);
 assert.equal(await load(p,{...recall,id:'extra'}),null);
 pass('divergent-backup-refused-atomically-with-both-branches-intact');
 const next=await open();await restore(next,newest);
 const race=await next.evaluate(async({e,fork})=>{
  const db=DTH.db,inspect=db.inspectBackup.bind(db);
  db.inspectBackup=async data=>{
   const preview=await inspect(data);
   await DTH.activeStore.save(e.key,{input:'预检后编辑'},'draft',e);
   return preview;
  };
  try{await db.importBackup(fork);return 'wrong'}catch(err){return err.name}
 },{e,fork});
 assert.equal(race,'BackupConflictError');
 assert.equal((await load(next,recall)).data.input,'预检后编辑');
 assert.equal(await load(next,{...recall,id:'extra'}),null);
 pass('import-rechecks-branch-in-write-transaction-after-preview');
 for(const page of [p,q,next])await page.context().close();
}

async function aliases(newest){
 const p=await open();await restore(p,newest);
 const result=await p.evaluate(async({recall,qKey})=>{
  const changed=structuredClone(DTH.course);
  changed.migrations={sectionAliases:{k1:'middle',middle:'new-k1'},questionAliases:{'q-mean':'new-mean'}};
  changed.chapters.flatMap(c=>c.sections).find(s=>s.id==='k1').id='new-k1';
  changed.questions.find(q=>q.id==='q-mean').id='new-mean';
  const store=DTHActiveStore.create(changed,DTH);
  const k=store.currentKey(recall),q=store.currentKey(qKey);
  const old=await store.load(k),first=await store.load(q);
  const edited=await store.save(k,{input:'更名后继续'},'draft',old);
  const fresh=await store.load({...k,version:'v2'});
  const stale=await store.load({...q,version:'qv2'});
  const unmapped=DTHActiveStore.create({...changed,migrations:{}},DTH);
  return {k,q,old,first,edited,reloaded:await store.load(k),fresh,stale,unmapped:unmapped.currentKey(recall),
    historical:(await unmapped.list()).find(r=>r.id===old.id)};
 },{recall,qKey});
 assert.equal(result.k.target,'new-k1');assert.equal(result.q.target,'new-mean');
 assert.equal(result.old.data.input,'第二次');assert.deepEqual(result.first.data,snapshot);
 assert.equal(result.edited.previous,result.old.id);assert.deepEqual(result.edited,result.reloaded);
 assert.equal(result.fresh,null);assert.equal(result.stale,null);assert.equal(result.unmapped,null);
 assert.deepEqual(result.historical,result.old);
 pass('explicit-section-and-question-aliases-continue-chains-changed-content-starts-clean-and-removed-history-retained');
 const second=await open();
 await restore(second,await backup(p));
 assert.deepEqual(await list(second),await list(p));
 const detached=await second.evaluate(async()=>{
  const other={...DTH.course,id:'different-book'};
  const db=await StudyStore.open(other.id);
  try{
   const a=DTHActiveStore.create(other,{db}),b=DTHActiveStore.create(other,DTH);
   const isolation=await a.list();
   try{await b.list();return null}catch(e){return [isolation,e.message]}
  }finally{db.close()}
 });
 assert.deepEqual(detached[0],[]);assert.match(detached[1],/其他教材/);
 pass('migrated-backup-restores-original-address-and-isolates-books');
 await p.context().close();await second.context().close();
}
async function concurrency(){
 const p=await open(),q=await open(book,p.context());
 const records=await Promise.allSettled([save(p,recall,{input:'甲'},'draft'),save(q,recall,{input:'乙'},'draft')]);
 const success=records.find(r=>r.status==='fulfilled');
 assert.equal(records.filter(r=>r.status==='rejected').length,1);
 const other=records[0]===success?q:p;
 const state=await other.evaluate(()=>[DTH.activeStore.dirty(),DTH.activeStore.unsaved(),DTH.pending]);
 assert.ok(state[0]);assert.equal(state[1].length,1);assert.equal(state[2],0);
 assert.notEqual(state[1][0].data.input,success.value.data.input);
 const saved=await other.evaluate(async r=>{
  const db=DTH.activeStore,clock=Date.now;Date.now=()=>0;
  try{
   const d={input:'核对后重试'};
   const task=db.save(r.key,d,'draft',r);d.input='后续编辑';
   await db.flush();return [await task,db.dirty(),DTH.pending];
  }finally{Date.now=clock}
 },success.value);
 assert.ok(saved[0].at>success.value.at);
 assert.equal(saved[0].data.input,'核对后重试');
 assert.equal(saved[1],false);assert.equal(saved[2],0);
 assert.deepEqual(await load(p,recall),saved[0]);
 pass('two-tabs-conflict-retains-unsaved-input-and-retry-waits-for-immutable-commit-even-with-clock-rollback');
 await p.context().close();
}
async function quota(){
 const p=await open();
 const a=await save(p,recall,{input:'上次保存'},'draft');
 const error=await p.evaluate(async r=>{
  const method=IDBObjectStore.prototype.add,store=DTH.activeStore;
  IDBObjectStore.prototype.add=function(value,...args){
   if(this.name==='events'&&value.type==='active-v1')throw new DOMException('disk full','QuotaExceededError');
   return method.call(this,value,...args);
  };
  const names=[];
  try{await store.save(r.key,{input:'未保存'},'draft',r)}catch(e){names.push(e.name)}
  finally{IDBObjectStore.prototype.add=method}
  try{await store.save(r.key,{input:'只读重试'},'draft',r)}catch(e){names.push(e.name)}
  await store.flush();
  return [names,store.dirty(),store.unsaved(),DTH.db.writable,DTH.pending];
 },a);
 assert.deepEqual(error[0],['QuotaExceededError','StorageReadOnlyError']);
 assert.ok(error[1]);assert.equal(error[2][0].data.input,'只读重试');
 assert.equal(error[3],false);assert.equal(error[4],0);
 assert.deepEqual(await list(p),[a]);
 const exported=(await backup(p)).tables.events.filter(row);
 assert.deepEqual(exported,[a]);
 pass('quota-rollback-and-readonly-preserve-saved-data-and-most-recent-unsaved-input');
 const missing=await p.evaluate(async k=>{
  const store=DTHActiveStore.create(DTH.course,{db:null});
  try{await store.save(k,{input:'只在内存'},'draft')}catch(e){return [await store.load(k),await store.list(),store.unsaved()[0].data.input]}
 },recall);
 assert.deepEqual(missing,[null,[],'只在内存']);
 pass('disabled-storage-preserves-emergency-snapshot-without-pretending-to-save');
 await p.context().close();
}
async function manyDrafts(){
 const p=await open();
 const r=await p.evaluate(async key=>{
  const db=DTH.db,store=DTH.activeStore;
  const root=await store.save(key,{input:'首个'},'draft',null);
  const backup=await db.exportBackup({id:db.courseId,version:DTH.course.version});
  const count=1000;
  let current=root;
  for(let i=1;i<count;i++){
   const at=new Date(Date.parse(root.at)+i).toISOString();
   const id=root.id.split('#')[0]+'#'+at+'/'+crypto.randomUUID();
   current={...root,id,at,previous:current.id,data:{input:'答题 '+i}};
   backup.tables.events.push(current);
  }
  const first=await db.importBackup(backup);
  const repeat=await db.importBackup(backup);
  const saved=await store.load(key);
  const final=await store.save(key,{input:'提交'},'submit',saved);
  return {count,first:first.added,repeat:repeat.added,last:saved.data.input,continued:final.previous===current.id,rows:(await store.list()).length};
 },recall);
 assert.equal(r.first,r.count-1);assert.equal(r.repeat,0);assert.equal(r.last,'答题 999');
 assert.equal(r.continued,true);assert.equal(r.rows,1001);
 pass('thousand-revision-backup-deduplicates-and-resumes-at-the-latest-saved-draft');
 await p.context().close();
}
// Exercise a real 2.4 writer, including the previous revision links and an image.
// A separate profile keeps this history independent of the empty-store migration.
async function testPreviousTraining(older){
 const p=await open(old);
 const {original,before}=await seedOld(p);
 const {all,e}=await seedTraining(p,original,before);
 assert.ok(all.every(r=>r.edition===older));
 const snapshot24=await backup(p);
 const ctx=p.context();
 await p.close();
 const inplace=await open(book,ctx);
 const imported=await open();
 await restore(imported,snapshot24);
 assert.equal((await restore(imported,snapshot24)).added,0);
 for (const p of [inplace,imported]){
  assert.equal(await p.evaluate(()=>DTH.course.version),'3.7.0');
  assert.deepEqual(await list(p),all);
  assert.deepEqual(await load(p,recall),e);
  assert.deepEqual((await load(p,qKey)).data,snapshot);
  const next=await save(p,recall,{...e.data,rating:'遗漏部分'},'rate',e);
  assert.equal(next.edition,'3.7.0');assert.equal(next.previous,e.id);
  assert.equal((await restore(p,snapshot24)).added,0);
  assert.deepEqual(await load(p,recall),next);
  const after=await backup(p);
  for(const t of ['progress','notes','attempts','drafts','attachments','versions'])
   assert.deepEqual(after.tables[t],before.tables[t]);
  const fresh=await open();
  await restore(fresh,after);
  assert.equal((await restore(fresh,after)).added,0);
  assert.deepEqual(await list(fresh),[...all,next]);
  assert.deepEqual(await load(fresh,recall),next);
  assert.equal((await backup(fresh)).tables.attachments[0].blob.data,dot);
  await fresh.context().close();
  pass(older+'-to-3.7.0-'+(p===inplace?'inplace':'import')+'-new-rate-preserves-parent-and-12-old-snapshots-and-image-without-rollback');
  await p.context().close();
 }
}
async function test(){
 const {p,original,before,older}=await migrate();
 if(['2.4.0','2.5.0','2.6.0','2.7.0','2.8.0','2.9.0','3.0.0','3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(older))await testPreviousTraining(older);
 const {newest,e}=await training(p,original,before);
 await rejectMalformed(newest);await forks(newest,e);await aliases(newest);
 await concurrency();await quota();await manyDrafts();
}
(async()=>{
 try{
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  await test();
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
  pass('no-page-errors-or-remote-requests');report.status='pass';
 }catch(e){report.status='fail';report.checks.push({name:'active-store',status:'fail',detail:e.stack});console.error(e.stack);process.exitCode=1}
 finally{await browser?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,checks:report.checks.length}))}
})();
