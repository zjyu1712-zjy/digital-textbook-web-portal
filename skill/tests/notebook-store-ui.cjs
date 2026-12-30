/* Offline v1 migration, immutable notebook history and backup checks.
 * node tests/notebook-store-ui.cjs demo-general.html old-2.2.1/demo-general.html out
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const [book,old,out]=process.argv.slice(2).map(f=>path.resolve(f));
if(!out)throw Error('Expected current general demo, previous general demo, output directory.');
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
 if(file===book){
  assert.ok(await p.evaluate(()=>typeof window.DTHNotebookStore?.open==='function'),'missing notebook module');
  await p.evaluate(async()=>{window.testBook=await DTHNotebookStore.open(DTH.db,DTH.course)});
 }
 return p;
}
const save=(p,r)=>p.evaluate(r=>testBook.save(r),r);
const history=(p,id)=>p.evaluate(id=>testBook.history(id),id);
const backup=p=>p.evaluate(()=>DTH.db.exportBackup({id:DTH.course.id,version:DTH.course.version}));
const restore=(p,b)=>p.evaluate(async b=>{const result=await DTH.db.importBackup(b);await testBook.reload();return result},b);
const all=p=>p.evaluate(async()=>{await testBook.reload();return testBook.all()});
const note={kind:'note',anchor:{scope:'section',id:'k1',quote:''},title:'第一条',body:'例题推导',tags:['换元']};
const dot='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
async function migrate(){
 const legacy=await open(old);
 report.previous=await legacy.evaluate(()=>DTH.course.version);assert.ok(['2.2.1','2.3.0','2.4.0','2.5.0','2.6.0','2.7.0','2.8.0','2.9.0','3.0.0','3.1.0','3.2.0','3.3.0','3.4.0','3.5.0','3.6.0'].includes(report.previous));
 await legacy.evaluate(async()=>{
  await DTH.db.put('notes',{id:'legacy',text:'保留 2.2.1 未知格式'});
  await DTH.db.knowledge('k1','starred',true);
  await DTH.db.saveDraft({id:'before',questionId:'q-mean',questionVersion:'old',answers:{field:'42'},attachments:[]});
 });
 const v1=await backup(legacy);
 const p=await open(book,legacy.context());
 assert.equal(await p.evaluate(()=>DTH.db.db.version),1);
 assert.deepEqual(await all(p),[]);
 for(const t of ['progress','notes','drafts'])assert.deepEqual((await backup(p)).tables[t],v1.tables[t]);
 await legacy.close();
 const clean=await open();
 await restore(clean,v1);assert.equal((await restore(clean,v1)).added,0);
 for(const t of ['progress','notes','drafts'])assert.deepEqual((await backup(clean)).tables[t],v1.tables[t]);
 await clean.context().close();
 const advanced=await p.evaluate(()=>DTH.db.knowledge('k1','state','read','2040-01-01T00:00:00.000Z'));
 assert.equal(advanced.at,'2040-01-01T00:00:00.001Z');
 pass(report.previous+'-file-db-and-clean-profile-v1-restore-legacy-notes-draft-marks-and-future-clock');
 return p;
}
async function revisions(p){
 const first=await p.evaluate(async({note,dot})=>{
  const file=new File([Uint8Array.from(atob(dot),c=>c.charCodeAt(0))],'演算.png',{type:'image/png'});
  return testBook.save(note,[file]);
 },{note,dot});
 const other=await open(book,p.context());
 const [a,b]=await Promise.allSettled([save(p,{...first,body:'A'}),save(other,{...first,body:'B'})]);
 assert.equal([a,b].filter(x=>x.status==='fulfilled').length,1);
 assert.match((a.reason||b.reason).message,/变化|冲突/);
 const second=a.value||b.value;
 await other.close();
 const removed=await p.evaluate(async r=>{const clock=Date.now;Date.now=()=>1;try{return await testBook.save({...r,deleted:true})}finally{Date.now=clock}},second);
 assert.ok(removed.updatedAt>second.updatedAt);
 assert.deepEqual(await all(p),[removed]);
 const recovered=await save(p,{...first,revision:removed.revision});
 const chain=[recovered,removed,second,first];
 assert.deepEqual(await history(p,first.id),chain);
 const newest=await backup(p);
 assert.equal(newest.tables.attachments[0].blob.data,dot);
 assert.equal(newest.tables.attachments[0].contentHash,hash(Buffer.from(dot,'base64')));
 const row=newest.tables.notes.find(x=>x.record?.revision===first.revision);
 await assert.rejects(p.evaluate(r=>DTH.db.put('notes',{id:r.id,text:'overwrite'}),row));
 assert.deepEqual(await history(p,first.id),chain);
 pass('two-tabs-no-lost-edit-delete-restore-monotonic-clock-immutable-history-and-png');
 await p.close();
 return {newest,recovered,chain};
}
async function restoreAndFork({newest,chain,recovered}){
 const x=await open(),y=await open();
 const extra=structuredClone(newest);
 extra.tables.notes.push({...extra.tables.notes.find(r=>r.record)});
 extra.tables.notes.reverse();
 for(const p of [x,y]){
  await restore(p,extra);assert.equal((await restore(p,newest)).added,0);
  assert.deepEqual(await history(p,recovered.id),chain);
  const b=await backup(p);
  assert.deepEqual(b.tables.attachments,newest.tables.attachments);
  assert.deepEqual(b.tables.notes,newest.tables.notes);
 }
 pass('out-of-order-and-repeated-v1-backup-deduplicates-with-exact-image-and-history');
 const partial=structuredClone(newest);
 partial.tables.attachments=[];
 await assert.rejects(restore(y,partial),/附件/);
 partial.tables.attachments=newest.tables.attachments;
 partial.tables.notes=partial.tables.notes.filter(r=>r.previous!==null);
 await assert.rejects(restore(y,partial),/历史/);
 assert.deepEqual(await history(y,recovered.id),chain);
 pass('local-data-cannot-conceal-a-broken-backup');
 const local=await save(x,{...recovered,body:'本机',attachments:[]});
 const incoming=await save(y,{...recovered,body:'其他设备'});
 await save(y,{kind:'folder',title:'不能部分写入'});
 const fork=await backup(y);
 assert.ok((await x.evaluate(b=>DTH.db.inspectBackup(b),fork)).conflicts.some(c=>/独立修改/.test(c.reason)));
 await assert.rejects(restore(x,fork),/冲突/);
 assert.deepEqual(await all(x),[local]);
 assert.deepEqual(await history(x,recovered.id),[local,...chain]);
 assert.deepEqual(await history(y,recovered.id),[incoming,...chain]);
 assert.equal((await restore(x,newest)).added,0);
 assert.deepEqual(await all(x),[local]);
 pass('two-device-fork-refused-no-partial-write-and-older-backup-cannot-replace-local');
 const changed=structuredClone(newest);
 changed.tables.notes.find(r=>r.record).record.title='擅改';
 await assert.rejects(restore(x,changed),/冲突/);
 assert.deepEqual(await history(x,recovered.id),[local,...chain]);
 pass('same-revision-different-content-stops-import');
 const z=await open();
 await restore(z,newest);
 const race=await z.evaluate(async({recovered,fork})=>{
  const db=DTH.db,inspect=db.inspectBackup.bind(db);
  db.inspectBackup=async data=>{
   const info=await inspect(data);
   if(info.conflicts.length)throw Error('unexpected preflight conflict');
   await testBook.save({...recovered,body:'预检后编辑'});
   return info;
  };
  try{await db.importBackup(fork);return 'wrongly added'}catch(e){return e.name}finally{db.inspectBackup=inspect}
 },{recovered,fork});
 assert.equal(race,'BackupConflictError');
 assert.deepEqual((await all(z)).map(r=>r.body),['预检后编辑']);
 pass('local-edit-during-backup-preview-rechecked-inside-transaction');
 for(const p of [x,y,z])await p.context().close();
}
async function rejectMalformed({newest}){
 const p=await open();
 const broken=[
  ['missing history',(b,r)=>b.tables.notes.splice(b.tables.notes.indexOf(r),1)],
  ['corrupt parent',(b,r)=>r.previous=r.record.revision],
  ['missing image',b=>{b.tables.attachments=[]}],
  ['changed image',b=>{b.tables.attachments[0].blob.data=Buffer.from('not a png').toString('base64')}],
  ['image disconnected',(b,r)=>r.attachmentHashes[0]='1'.repeat(64)],
  ['forged file',b=>{
   const bytes=Buffer.from('not-an-image-123');
   const a=b.tables.attachments[0];
   a.blob.data=bytes.toString('base64');a.size=bytes.length;a.contentHash=hash(bytes);
   for(const row of b.tables.notes)if(row.record)row.attachmentHashes=[a.contentHash];
  }],
  ['changed record kind',(b,r)=>r.kind='legacy'],
  ['bad tags',(b,r)=>r.record.tags=[{}]],
  ['fake scope',(b,r)=>r.record.anchor.scope='script'],
  ['invalid offsets',(b,r)=>r.record.anchor.start=-1],
  ['invalid quote',(b,r)=>r.record.anchor.quote='无法定位'],
  ['bad color',(b,r)=>r.record.color='url(x)'],
  ['bad time',(b,r)=>r.record.createdAt='tomorrow'],
  ['book mismatch',(b,r)=>r.courseId='other'],
  ['deleted flag',(b,r)=>r.record.deleted='not-a-bool'],
  ['prototype',(b,r)=>r.record.constructor='untrusted']
 ];
 for(const [name,mutate] of broken){
  const b=structuredClone(newest);
  mutate(b,b.tables.notes.find(r=>r.previous===null));
  await assert.rejects(restore(p,b),undefined,name);
 }
 for(const t of ['notes','attachments','progress','drafts'])assert.deepEqual((await backup(p)).tables[t],[]);
 pass('invalid-references-attachments-anchors-fields-and-wrong-course-rejected-'+broken.length);
 await p.context().close();
}
async function atomic(){
 const p=await open();
 const failures=await p.evaluate(async({dot,note})=>{
  const file=new File([Uint8Array.from(atob(dot),c=>c.charCodeAt(0))],'写入.png',{type:'image/png'});
  const broken=new File(['arbitrary'],'伪装.png',{type:'image/png'});
  const errors=[];
  for(const f of [()=>testBook.save(note,[file,broken]),()=>testBook.save({...note,attachments:[crypto.randomUUID()]},[file])]){
   try{await f()}catch(e){errors.push(e.message)}
  }
  const original=IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add=function(value,...args){
   if(this.name==='notes')throw new DOMException('mock disk full','QuotaExceededError');
   return original.call(this,value,...args);
  };
  try{await testBook.save(note,[file])}catch(e){errors.push(e.name)}
  finally{IDBObjectStore.prototype.add=original}
  try{await testBook.save(note)}catch(e){errors.push(e.name)}
  return errors;
 },{dot,note});
 assert.match(failures[0],/图片内容/);assert.match(failures[1],/缺失/);
 assert.deepEqual(failures.slice(2),['QuotaExceededError','StorageReadOnlyError']);
 for(const t of ['attachments','notes'])assert.equal((await backup(p)).tables[t].length,0);
 assert.deepEqual(await all(p),[]);
 await p.context().close();
 pass('rejected-bad-image-missing-reference-and-quota-rollback-even-after-image-insert');
}
async function settings(){
 const p=await open(),q=await open(book,p.context());
 const labels={yellow:'重点',green:'说明',blue:'公式',purple:'常考',red:'疑问',underline:'术语'};
 const settings={kind:'prefs',key:'annotations',body:JSON.stringify({labels,hidden:true})};
 const first=await save(p,settings);
 await assert.rejects(save(q,settings),/变化/);
 const second=await save(q,{...first,body:JSON.stringify({labels,hidden:false})});
 await assert.rejects(save(p,{...first,body:settings.body}),/变化/);
 for(const body of ['{}','{','null',JSON.stringify({labels:{...labels,green:''},hidden:false})]){
  await assert.rejects(save(p,{...second,body}),/格式无效/);
 }
 assert.deepEqual(await all(p),[second]);
 assert.deepEqual(await history(q,first.id),[second,first]);
 await p.context().close();
 pass('unique-prefs-and-validated-labels-stale-update-rejected');
}
async function large(){
 const p=await open();
 const count=2000;
 const result=await p.evaluate(async({count,note})=>{
  const db=DTH.db;
  await testBook.save(note);
  const fixture=await db.exportBackup({id:db.courseId,version:DTH.course.version});
  const template=fixture.tables.notes[0];
  for(let i=1;i<count;i++){
   const r=structuredClone(template);
   r.record.id=crypto.randomUUID();r.record.revision=crypto.randomUUID();
   r.id='nb1:'+r.record.id+':'+r.record.revision;r.record.title='记录 '+i;
   fixture.tables.notes.push(r);
  }
  const t=performance.now();
  await db.importBackup(fixture);
  const second=await db.importBackup(fixture);
  await testBook.reload();
  const records=testBook.all();
  const last=await testBook.save({...records.at(-1),title:'批量后继续编辑'});
  return {count:records.length,after:testBook.all().length,history:(await testBook.history(last.id)).length,
   frozen:Object.isFrozen(records)&&Object.isFrozen(records[0])&&Object.isFrozen(records[0].anchor),
   repeated:second.added,ms:Math.round(performance.now()-t)};
 },{count,note});
 report.bulk=result;
 assert.equal(result.count,count);assert.equal(result.after,count);assert.equal(result.history,2);
 assert.equal(result.repeated,0);assert.equal(result.frozen,true);
 await p.context().close();
 pass('2000-notes-v1-import-reimport-and-append-one-revision-no-cross-record-overwrite');
}
async function test(){
 const p=await migrate();
 const {newest,recovered,chain}=await revisions(p);
 const again=await open(book,p.context());
 assert.deepEqual(await history(again,recovered.id),chain);
 await again.context().close();
 pass('file-close-reopen-preserves-history');
 await restoreAndFork({newest,chain,recovered});
 await rejectMalformed({newest});
 await atomic();
 await settings();
 await large();
}
(async()=>{
 try{
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  await test();
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.remoteRequests,[]);
  pass('no-page-errors-or-remote-requests');report.status='pass';
 }catch(e){report.status='fail';report.checks.push({name:'notebook-store',status:'fail',detail:e.stack});console.error(e.stack);process.exitCode=1}
 finally{await browser?.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,checks:report.checks.length}))}
})();
