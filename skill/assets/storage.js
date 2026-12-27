'use strict';
(() => {
 const TABLES=['drafts','attempts','attachments','progress','notes','events','versions','settings'];
 const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 function validateRecord(table,v,courseId){
  if(!object(v)||typeof v.id!=='string'||!v.id)throw Error('备份记录格式无效');
  if(v.courseId&&v.courseId!==courseId)throw Error('记录属于其他教材');
  if((v.id.startsWith('plan1:')&&v.type!=='plan-v1')||(v.id.startsWith('quiz1:')&&v.type!=='quiz-v1'))throw Error('计划或检测编号与类型不匹配。');
  if(v.type==='answer-view-v1'&&(table!=='events'||!window.DTHQuiz?.validView(v,courseId)))throw Error('查看解析记录无效');
  if(v.type==='reflection-v1'&&(table!=='events'||!window.DTHReflection?.valid(v,courseId)))throw Error('预测或订正记录无效');
  if(v.type==='study-time-v1'&&(table!=='events'||!window.DTHPlan?.validTime(v,courseId)))throw Error('学习用时记录无效');
  if(v.type==='plan-v1'||v.type==='quiz-v1'){
   if(table!=='events')throw Error('复习或检测记录位置无效');
   (v.type==='plan-v1'?window.DTHPlan:window.DTHQuiz).validate(v,courseId);
  }
  if(window.DTHActiveStore?.isRow(v)){
   if(table!=='events')throw Error('训练记录不属于当前表。');
   window.DTHActiveStore.validateRow(v,courseId);
  }
  if(table==='notes'&&window.DTHNotebookStore?.isRow(v))window.DTHNotebookStore.validateRow(v,courseId);
  if(['drafts','attempts'].includes(table)){
   const stamp=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t;
   if(v.viewedAt!==undefined&&!stamp(v.viewedAt))throw Error('查看解析时间无效');
   if(v.viewedAnswerVersion!==undefined&&(!stamp(v.viewedAt)||
      !(typeof v.viewedAnswerVersion==='string'?v.viewedAnswerVersion.trim():Number.isFinite(v.viewedAnswerVersion))))
    throw Error('查看解析版本无效');
   if(v.partEdits!==undefined&&(!Array.isArray(v.partEdits)||!v.partEdits.every(c=>c===null||object(c)&&stamp(c.first)&&stamp(c.last))))throw Error('草稿作答时间无效');
   if(typeof v.questionId!=='string'||!Array.isArray(v.attachments)||v.attachments.some(x=>typeof x!=='string'))throw Error('题目或附件引用格式无效');
  }
  if(table==='drafts'&&(!object(v.answers)||typeof v.questionVersion!=='string'))throw Error('草稿格式无效');
  if(table==='attempts'){
   if(Object.hasOwn(v,'trainingTracking')&&v.trainingTracking!==1)throw Error('训练版本无效');
   const q=v.questionSnapshot,a=v.referenceAnswer;
   if(!object(q)||q.id!==v.questionId||!Array.isArray(q.prompt)||!Array.isArray(q.parts)||!q.parts.length||q.parts.some(p=>!Array.isArray(p.fields)||p.fields.some(f=>typeof f.id!=='string'||typeof f.kind!=='string'))||!object(a)||!Array.isArray(a.blocks)||!object(v.userAnswer)||!object(v.judgment)||typeof v.submittedAt!=='string')throw Error('提交记录缺少有效题目/答案快照');
   if(v.responseTiming!==undefined&&!window.DTHQuiz?.validTiming(v.responseTiming,q))throw Error('逐问作答时点无效');
   if(v.partRecord!=null&&!window.DTHParts?.valid(q,v.partRecord))throw Error("逐问参考记录与题目版本不符");
   if(q.version!==v.questionVersion||a.version!==v.referenceAnswerVersion)throw Error('快照版本与提交版本不一致');
  }
  if(table==='progress'&&v.kind==='knowledge-v1'){
   if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(v.sectionId||'')||typeof v.sectionId!=='string'||v.courseId!==courseId||
      !(v.property==='state'?['unread','read','mastered','practice','unclear'].includes(v.value):v.property==='starred'&&typeof v.value==='boolean')||
      typeof v.at!=='string'||!Number.isFinite(Date.parse(v.at))||new Date(v.at).toISOString()!==v.at)throw Error('知识点标记格式无效');
  }
  if(table==='events'&&v.type==='prep-reading'&&(['questionId','questionVersion','answerVersion'].some(k=>typeof v[k]!=='string'||!v[k].trim())||!['unseen','seen','understood','unclear'].includes(v.value)||typeof v.at!=='string'||!Number.isFinite(Date.parse(v.at))||new Date(v.at).toISOString()!==v.at))throw Error('阅读状态记录格式无效');
  if(table==='events'&&v.type==='mistake-mark'&&(typeof v.attemptId!=='string'||!v.attemptId||typeof v.marked!=='boolean'||(typeof v.at!=='string'||!Number.isFinite(Date.parse(v.at))||new Date(v.at).toISOString()!==v.at)))throw Error('错题标记格式无效');
  if(table==='events'&&v.type==='mistake-review'&&(!/^[0-9a-f]{64}$/.test(v.groupKey||'')||!['review','mastered'].includes(v.state)||!Array.isArray(v.evidenceIds)||!v.evidenceIds.length||v.evidenceIds.some(x=>typeof x!=='string'||!x)||new Set(v.evidenceIds).size!==v.evidenceIds.length||(typeof v.at!=='string'||!Number.isFinite(Date.parse(v.at))||new Date(v.at).toISOString()!==v.at)))throw Error('错题复习状态格式无效');
  if(table==='attachments'&&(!(v.blob instanceof Blob)||!/^image\/(png|jpeg|webp|gif)$/.test(v.blob.type)))throw Error('备份图片格式不支持');
 }
 const uid=()=>crypto.randomUUID();
 const blobHash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
 const normalize=async(table,v)=>{
  const x=structuredClone(v);
  if(table==='attachments'){
   if(!(x.blob instanceof Blob))throw Error('附件缺少图片内容');
   const digest=await blobHash(x.blob);
   // Older v1 backups can lack metadata. Never replace an existing digest with a different one.
   if((x.contentHash!=null&&x.contentHash!==digest)||(x.size!=null&&x.size!==x.blob.size)||
      (x.type!=null&&x.type!==x.blob.type))throw Error('备份图片校验失败，内容、大小或格式与原记录不一致。请核对原备份。');
   x.contentHash=digest;
  }
  return x;
 };
 // Before 2.2 an export could contain only position, or a scroll key and position=backup.
 // Only reconstruct missing settings. Existing local bookmarks and preferences always win.
 function legacyResume(settings){
  const valid=(row,route)=>row&&Number.isFinite(row.y)&&typeof route==='string'&&
    /^(?:(?:chapter|focus|recap)\/[\w.:-]+(?:\/[\w.:-]+)?|(?:question|prep-unit)\/[\w.:-]+|recap)$/.test(route)&&
    window.DTHStudy?.isReadingRoute(route);
  const rows=new Map(settings.map(row=>[row.id,row]));
  const last=rows.get('study:last'),position=rows.get('position');
  let selected=valid(last,last?.route)?last:valid(position,position?.route)?position:null;
  if(!selected&&!last){
   const possible=settings.filter(row=>row.id.startsWith('scroll:')&&(!row.route||row.id==='scroll:'+row.route)&&valid(row,row.id.slice(7)));
   if(possible.length===1)selected={...possible[0],route:possible[0].id.slice(7)};
  }
  if(!selected)return;
  const key='scroll:'+selected.route;
  if(!rows.has(key))settings.push({...selected,id:key});
  if(!last)settings.push({...selected,id:'study:last'});
 }
 const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const done=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error||named('AbortError','保存事务已中止'));t.onerror=()=>{};});
 const named=(name,message)=>Object.assign(new Error(message),{name});
 const syncKey=v=>JSON.stringify(v,(k,x)=>x instanceof Blob?{blobType:x.type,blobSize:x.size}:x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 async function pack(v){if(v instanceof Blob){const b=new Uint8Array(await v.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return {__studyBlob:true,type:v.type,data:btoa(s)}}if(Array.isArray(v))return Promise.all(v.map(pack));if(v&&typeof v==='object'){const o={};for(const k of Object.keys(v).sort())o[k]=await pack(v[k]);return o}return v}
 function unpack(v){if(v?.__studyBlob===true){if(typeof v.data!=='string'||typeof v.type!=='string')throw Error('附件数据格式不正确');return new Blob([Uint8Array.from(atob(v.data),c=>c.charCodeAt(0))],{type:v.type})}if(Array.isArray(v))return v.map(unpack);if(v&&typeof v==='object'){const o=Object.create(null);for(const [k,x] of Object.entries(v)){if(['__proto__','prototype','constructor'].includes(k))throw Error('备份包含不安全字段');o[k]=unpack(x)}return o}return v}
 class StudyStore{
  constructor(db,courseId){this.courseId=courseId;this.db=db;this.name=db.name;this.writable=true;this.writeError=null;this.channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel(db.name):null;db.onversionchange=()=>{db.close();this.readOnly(named('InvalidStateError','数据库已在其他页面升级，请刷新本页后核对记录。'))}}
  readOnly(error){if(!this.writable)return;this.writable=false;this.writeError=error;window.dispatchEvent(new CustomEvent('study-storage-readonly',{detail:{courseId:this.courseId,message:error?.message||'本地写入失败'}}))}
  assertWritable(){if(!this.writable)throw named('StorageReadOnlyError','当前为只读模式，不能保存或导入；可查看已有记录并导出完整备份。')}
  static async open(courseId){if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(courseId))throw Error('教材ID无效');const name='digital-textbook:'+courseId;if(!window.indexedDB)throw Error('此浏览器未提供IndexedDB，不能保存记录。');const r=indexedDB.open(name,1);r.onupgradeneeded=()=>{const d=r.result;for(const n of TABLES){if(!d.objectStoreNames.contains(n))d.createObjectStore(n,{keyPath:'id'})}};const db=await req(r);const s=new StudyStore(db,courseId);try{const id='__storage_probe__:'+uid(),value=uid();await s.transaction(['settings'],async tx=>{const st=tx.objectStore('settings');await req(st.add({id,value}));const read=await req(st.get(id));if(read?.value!==value)throw named('UnknownError','存储写入后未能正确读回');await req(st.delete(id))})}catch(e){s.readOnly(e)}return s}
  async transaction(names,fn){this.assertWritable();let tx,complete;try{tx=this.db.transaction(names,'readwrite');complete=done(tx);const result=await fn(tx);await complete;this.channel?.postMessage({tables:names,at:Date.now()});return result}catch(e){try{tx?.abort()}catch{}await complete?.catch(()=>{});if(['QuotaExceededError','UnknownError','InvalidStateError','SecurityError','NotAllowedError','ReadOnlyError','AbortError'].includes(e.name))this.readOnly(e);throw e}}
  async get(table,id){return req(this.db.transaction(table).objectStore(table).get(id))}
  async list(table){return req(this.db.transaction(table).objectStore(table).getAll())}
  async put(table,value){
   if(['attempts','attachments','events'].includes(table)||table==='notes'&&window.DTHNotebookStore?.isRow(value))
    throw Error('已提交记录、附件、笔记历史与事件不可直接覆盖。');
   return this.transaction([table],async t=>{await req(t.objectStore(table).put(value));return value})}
  async knowledge(sectionId,property,value,previousAt=''){
   // Append only. A stale tab cannot undo another tab's bookmark by marking mastery.
   return this.transaction(['progress'],async tx=>{
    const st=tx.objectStore('progress');
    let time=Math.max(Date.now(),(Date.parse(previousAt)||0)+1);
    for(const r of await req(st.getAll()))if(r.kind==='knowledge-v1'&&r.sectionId===sectionId&&r.property===property){
     const t=Date.parse(r.at);if(Number.isFinite(t))time=Math.max(time,t+1);
    }
    const record={id:uid(),courseId:this.courseId,kind:'knowledge-v1',sectionId,property,value,at:new Date(time).toISOString()};
    validateRecord('progress',record,this.courseId);
    await req(st.add(record));return record;
   });
  }
  async addAttachment(blob,name){if(!(blob instanceof Blob))throw Error('附件不是有效文件');const a={id:uid(),blob,name,type:blob.type,size:blob.size,contentHash:await blobHash(blob),createdAt:new Date().toISOString()};await this.transaction(['attachments'],async t=>req(t.objectStore('attachments').add(a)));return a}
  async saveDraft(d){if(!d.id||!d.questionId)throw Error('草稿缺少身份信息');return this.transaction(['drafts','attempts'],async t=>{if(await req(t.objectStore('attempts').get(d.id)))throw named('DraftSubmittedError','此尝试已提交，请重新作答。');const st=t.objectStore('drafts'),old=await req(st.get(d.id));if(old?.submittedAt)throw named('DraftSubmittedError','这份草稿已提交，请重新作答。');if((old?.rev||0)!==(d.rev||0))throw named('DraftConflictError','另一页面已修改此草稿。你的输入将另存为一份草稿，原内容不会被覆盖。');const v={...d,rev:(d.rev||0)+1,startedAt:d.startedAt||new Date().toISOString(),updatedAt:new Date().toISOString(),saved:true};await req(st.put(v));return v})}
  async submit({draft,question,judgment,examId=null}){return this.transaction(['drafts','attempts','versions'],async t=>{const attempts=t.objectStore('attempts');const existing=await req(attempts.get(draft.id));if(existing){if(syncKey(existing.userAnswer)!==syncKey(draft.answers||{})||syncKey(existing.attachments)!==syncKey(draft.attachments||[])||existing.questionVersion!==question.version||existing.referenceAnswerVersion!==question.answer?.version)throw named('AttemptConflictError','该尝试ID已经对应另一份提交内容，请开始新的尝试；旧记录未改动。');return existing;}const saved=await req(t.objectStore('drafts').get(draft.id));if(!saved||saved.rev!==draft.rev)throw named('DraftConflictError','提交前草稿发生变化，请重新保存后提交。');const at=new Date().toISOString();const answer=structuredClone(question.answer);const a={id:draft.id,courseId:this.courseId,chapterIds:question.chapterIds,examId,questionId:question.id,questionVersion:question.version,questionSnapshot:structuredClone(question),referenceAnswer:answer,referenceAnswerVersion:answer?.version,referenceAnswerProvenance:answer?.provenance,startedAt:draft.startedAt,submittedAt:at,userAnswer:structuredClone(saved.answers||{}),attachments:[...(saved.attachments||[])],judgment:structuredClone(judgment),viewedAnswerBeforeSubmission:!!saved.viewedAnswer,trainingTracking:1,saveStatus:'committed'};if(saved.partEdits&&window.DTHQuiz)a.responseTiming=DTHQuiz.timing(question.parts.map((p,i)=>saved.partEdits[i]),at);
   if(saved.viewedAt){
    a.viewedAt=saved.viewedAt;
    const v=saved.viewedAnswerVersion??saved.answerVersion;
    if(v!==undefined)a.viewedAnswerVersion=v;
   }
   const partRecord=window.DTHParts?.snapshot(question);if(partRecord)a.partRecord=partRecord;await req(attempts.add(a));await req(t.objectStore('versions').put({id:question.id+'::'+answer.version,questionId:question.id,answer}));await req(t.objectStore('drafts').put({...saved,submittedAt:at}));return a})}
  async event(type,payload,options={}){if(type==='active-v1')throw Error('请使用训练记录的版本检查。');const value={...payload,id:uid(),type,courseId:this.courseId,at:new Date().toISOString()};validateRecord('events',value,this.courseId);return this.transaction(type==='mistake-mark'?['events','attempts']:['events'],async tx=>{if(type==='mistake-mark'&&!await req(tx.objectStore('attempts').get(value.attemptId)))throw Error('错题标记必须对应已保存的提交');if(['mistake-mark','mistake-review','prep-reading'].includes(type)){const history=await req(tx.objectStore('events').getAll());if(type==='prep-reading'&&options.onlyIfUnseen){const matching=history.filter(e=>e.type===type&&e.questionId===value.questionId&&e.questionVersion===value.questionVersion&&e.answerVersion===value.answerVersion).sort((a,b)=>b.at.localeCompare(a.at));const latest=matching[0];if(latest&&matching.some(e=>e.at===latest.at&&e.value!==latest.value))throw Error('同时间的阅读记录不一致，请先明确选择当前状态');if(Object.hasOwn(options,'expectedReadingId')&&(latest?.id||null)!==options.expectedReadingId){if(latest)return latest;throw Error('阅读记录已变化，请重新打开题目后核对')}if(latest&&latest.value!=='unseen')return latest}let last=Date.now()-1;for(const e of history)if(e.type===type&&(type==='mistake-mark'?e.attemptId===value.attemptId:type==='prep-reading'?e.questionId===value.questionId&&e.questionVersion===value.questionVersion&&e.answerVersion===value.answerVersion:e.groupKey===value.groupKey)){const at=Date.parse(e.at);if(Number.isFinite(at)&&at<8640000000000000)last=Math.max(last,at)}value.at=new Date(last+1).toISOString()}await req(tx.objectStore('events').add(value));return value})}
  async notebookData(){const tx=this.db.transaction(['attempts','events'],'readonly'),complete=done(tx),reads=['attempts','events'].map(table=>req(tx.objectStore(table).getAll()));const [attempts,events]=await Promise.all(reads);await complete;return {attempts,events}}
  async exportBackup(course){const tx=this.db.transaction(TABLES,'readonly'),complete=done(tx);const reads=TABLES.map(t=>req(tx.objectStore(t).getAll()));const all=await Promise.all(reads);await complete;const tables={};for(let i=0;i<TABLES.length;i++)tables[TABLES[i]]=await pack(all[i]);return {format:'digital-textbook-backup',formatVersion:1,exportedAt:new Date().toISOString(),course,tables}}
  async inspectBackup(data){
   if(!data||data.format!=='digital-textbook-backup'||data.formatVersion!==1||!object(data.tables)||!Object.keys(data.tables).length)throw Error('不是支持的学习系统备份文件。');
   if(data.course?.id!==this.courseId)throw Error('备份属于其他教材，不能导入。');
   const conflicts=[],duplicates=[],counts={},missingAttachments=[];let retainedSettings=0;
   const notebook=window.DTHNotebookStore,active=window.DTHActiveStore;
   const training=[],events=new Map();
   if(Array.isArray(data.tables.events)&&data.tables.events.length){
    for(const r of await this.list('events'))events.set(r.id,r);
   }
   // Fetch the existing history once. Thousands of revisions should not cause thousands
   // of separate IndexedDB transactions during preview.
   const notes=new Map(),existingNotes=new Map(),images=new Map(),incomingImages=new Map();
   const cached=new Map();
   for(const t of ['progress','drafts','attempts','versions','settings'])if(data.tables[t]?.length>32)
    cached.set(t,new Map((await this.list(t)).map(r=>[r.id,r])));
   if(data.tables.notes?.length)for(const row of await this.list('notes'))existingNotes.set(row.id,row);
   for(const a of await this.list('attachments'))images.set(a.id,a);
   for(const [table,records] of Object.entries(data.tables)){
    if(!TABLES.includes(table)||!Array.isArray(records))throw Error('备份数据表无效：'+table);
    const seen=new Map();counts[table]=records.length;
    for(const v of records){
     if(!v||typeof v.id!=='string'||!v.id||v.id.length>500)throw Error('备份记录缺少有效ID');
     const row=unpack(v);
     validateRecord(table,row,this.courseId);
     const normalized=await normalize(table,row),serialized=syncKey(normalized);
     if(seen.has(v.id)){
      if(seen.get(v.id)!==serialized)conflicts.push({table,id:v.id,reason:'备份内部出现同ID不同内容'});
      else duplicates.push({table,id:v.id});
      continue;
     }
     seen.set(v.id,serialized);
     const old=table==='notes'?existingNotes.get(v.id):table==='attachments'?images.get(v.id):table==='events'?events.get(v.id):cached.has(table)?cached.get(table).get(v.id):await this.get(table,v.id);
     if(old){
      if(syncKey(await normalize(table,old))===serialized)duplicates.push({table,id:v.id});
      else if(table==='settings')retainedSettings++;else conflicts.push({table,id:v.id,reason:'本地记录与备份内容不同'});
     }
     if(table==='attachments'){images.set(row.id,normalized);incomingImages.set(row.id,normalized)}
     if(table==='notes'&&notebook?.isRow(row))notes.set(row.id,row);
     if(table==='events'&&active?.isRow(row))training.push(row);
    }
   }
   const quizzes=(data.tables.events||[]).filter(v=>v.type==='quiz-v1');
   if(quizzes.length){
    const issue=window.DTHQuiz.checkMerge([],quizzes)||window.DTHQuiz.checkMerge([...events.values()],quizzes);
    if(issue)conflicts.push(issue);
    for(const q of quizzes)for(const id of q.attachments||[])if(!incomingImages.has(id))missingAttachments.push({recordId:q.id,attachmentId:id});
   }
   if(training.length){
    const problem=active.checkMerge([],training)||active.checkMerge([...events.values()],training);
    if(problem)conflicts.push(problem);
    // A restored card needs the exact source revision, not only today's note text.
    for(const e of training)if(e.key.scope==='note'){
     const card=notes.get('nb1:'+e.key.target+':'+e.key.version)?.record;
     if(!card?.anchor||card.deleted)conflicts.push({table:'events',id:e.id,reason:'回忆卡缺少对应的笔记或划线版本'});
    }
   }
   if(notes.size){
    // A complete notebook must also restore in a clean profile. A local copy
    // must not conceal a missing parent revision or a missing historical image.
    const revisions=[...notes.values()];
    const issue=notebook.checkMerge([],revisions)||notebook.checkMerge([...existingNotes.values()],revisions);
    const verified=new Set();
    if(issue)conflicts.push(issue);
    for(const row of notes.values()){
     for(const [i,id] of row.record.attachments.entries()){
      const image=incomingImages.get(id);
      if(!image)missingAttachments.push({recordId:row.id,attachmentId:id});
      else if(image.contentHash!==row.attachmentHashes[i])conflicts.push({table:'notes',id:row.id,reason:'笔记图片与原版本校验值不同'});
      else if(!verified.has(id)){
       notebook.checkImage(image.blob,new Uint8Array(await image.blob.slice(0,12).arrayBuffer()));
       verified.add(id);
      }
     }
    }
   }
   for(const v of [...data.tables.attempts||[],...data.tables.drafts||[]])for(const a of v.attachments||[])
    if(!images.has(a))missingAttachments.push({recordId:v.id,attachmentId:a});
   const incomingAttempts=new Map((data.tables.attempts||[]).map(a=>[a.id,a]));
   const attemptIds=new Set([...(await this.list('attempts')).map(a=>a.id),...incomingAttempts.keys()]);
   for(const e of data.tables.events||[])if(e.type==='mistake-mark'&&!attemptIds.has(e.attemptId))
    conflicts.push({table:'events',id:e.id,reason:'错题标记缺少对应提交记录'});
   for(const d of data.tables.drafts||[]){
    const a=incomingAttempts.get(d.id);
    if(a&&(!d.submittedAt||syncKey(d.answers||{})!==syncKey(a.userAnswer||{})||syncKey(d.attachments||[])!==syncKey(a.attachments||[])))
     conflicts.push({table:'drafts/attempts',id:d.id,reason:'备份中同一次尝试的草稿与提交状态不一致'});
   }
   return {conflicts,duplicates,counts,missingAttachments,retainedSettings};
  }
  async importBackup(data){
   this.assertWritable();data=structuredClone(data);
   const preflight=await this.inspectBackup(data);
   if(preflight.conflicts.length)throw named('BackupConflictError','发现记录冲突：'+preflight.conflicts[0].reason+'。已停止导入，现有记录未改动。');
   if(preflight.missingAttachments.length)throw Error('备份缺少引用的附件，已停止导入。');
   const packed={};
   for(const t of TABLES)packed[t]=await Promise.all((data.tables[t]||[]).map(v=>normalize(t,unpack(v))));
   legacyResume(packed.settings);
   const legacy=new Map();
   for(const a of await this.list('attachments'))if(!a.contentHash)legacy.set(a.id,await normalize('attachments',a));
   let added=0,skipped=0;
   await this.transaction(TABLES,async tx=>{
    // Preview is not a lock. Recheck the whole branch against the current heads
    // before adding anything, including images and histories of other tables.
    const notes=new Map(),events=new Map();
    if(packed.events.length){
     const rows=await req(tx.objectStore('events').getAll());
     if(packed.events.some(e=>e.type==='quiz-v1')){
      const error=window.DTHQuiz.checkMerge(rows,packed.events);
      if(error)throw named('BackupConflictError','检测导入冲突。'+error.reason);
     }
     if(window.DTHActiveStore&&packed.events.some(window.DTHActiveStore.isRow)){
      const issue=window.DTHActiveStore.checkMerge(rows,packed.events);
      if(issue)throw named('BackupConflictError','导入期间发生冲突。'+issue.reason);
     }
     for(const row of rows)events.set(row.id,row);
    }
    if(packed.notes.length){
     const rows=await req(tx.objectStore('notes').getAll());
     const issue=window.DTHNotebookStore?.checkMerge(rows,packed.notes);
     if(issue)throw named('BackupConflictError','导入期间发生冲突。'+issue.reason);
     for(const row of rows)notes.set(row.id,row);
    }
    for(const table of TABLES){
     const store=tx.objectStore(table);
     const pending=[];
     const records=table==='notes'?notes:table==='events'?events:
      packed[table].length>32?new Map((await req(store.getAll())).map(r=>[r.id,r])):null;
     for(const v of packed[table]){
      const old=records?records.get(v.id):await req(store.get(v.id));
      if(old){
       if(table==='attachments'&&!old.contentHash&&legacy.has(old.id))old.contentHash=legacy.get(old.id).contentHash;
       if(table!=='settings'&&syncKey(old)!==syncKey(v))throw named('BackupConflictError','导入期间本地记录变化，请重新检查。');
       skipped++;continue;
      }
      if(records){records.set(v.id,v);pending.push(req(store.add(v)))}
      else await req(store.add(v));
      added++;
     }
     if(pending.length)await Promise.all(pending);
    }
   });
   return {added,skipped};
  }
  close(){this.channel?.close();this.db.close()}
 }
 window.StudyStore=StudyStore;
})();
