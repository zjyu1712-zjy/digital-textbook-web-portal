/* Immutable revisions in the existing v1 notes table. A logical record has exactly one
 * root and a linear chain of previous revisions. Wall clocks never decide conflicts. */
window.DTHNotebookStore=(()=>{
 'use strict';
 const prefix='nb1:',kind='notebook-v1',prefsId='annotations';
 const colors=['yellow','green','blue','purple','red','underline'];
 const kinds=['bookmark','highlight','favorite','note','doubt','folder','prefs'];
 const fields=['id','revision','createdAt','updatedAt','deleted','kind','anchor','title','body','tags','folders','color','category','state','related','attachments','key'];
 const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)&&!(x instanceof Blob);
 const string=(v,n)=>typeof v==='string'&&v.length<=n;
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
 const instant=v=>string(v,24)&&v.length===24&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
 const key=(id,revision)=>prefix+id+':'+revision;
 const isRow=r=>r?.kind===kind||String(r?.id).startsWith(prefix);
 const req=q=>new Promise((yes,no)=>{q.onsuccess=()=>yes(q.result);q.onerror=()=>no(q.error)});
 const range=id=>IDBKeyRange.bound(key(id,''),key(id,'\uffff'));
 const conflict=message=>Object.assign(Error(message),{name:'NotebookConflictError'});
 const immutable=r=>{
  for(const x of Object.values(r))if(x&&typeof x==='object')Object.freeze(x);
  return Object.freeze(r);
 };
 const check=(x,reason)=>{if(!x)throw Error('学习笔记格式无效。'+reason)};
 function validate(r){
  check(obj(r)&&kinds.includes(r.kind)&&Object.keys(r).every(k=>fields.includes(k)),'请核对记录类型和字段。');
  check((r.kind==='prefs'?r.id===prefsId:uuid(r.id))&&uuid(r.revision)&&typeof r.deleted==='boolean','请核对编号与版本。');
  check(instant(r.createdAt)&&instant(r.updatedAt)&&r.createdAt<=r.updatedAt,'请核对时间。');
  for(const [k,n] of Object.entries({title:512,body:200000,category:128,state:128,key:128})){
   if(Object.hasOwn(r,k))check(string(r[k],n),k+' 应为不超过 '+n+' 字符的文本。');
  }
  if(Object.hasOwn(r,'color')||r.kind==='highlight')check(colors.includes(r.color),'请核对划线颜色。');
  if(r.kind==='prefs')check(!r.deleted,'不能删除划线设置。');
  for(const [k,n] of Object.entries({tags:128,related:512,folders:512,attachments:512})){
   if(Object.hasOwn(r,k))check(Array.isArray(r[k])&&r[k].length<=(k==='attachments'?512:1000)&&
    r[k].every(s=>string(s,n)&&s.trim()),k+' 应为有效的文字列表。');
  }
  check(Array.isArray(r.attachments)&&r.attachments.every(uuid)&&new Set(r.attachments).size===r.attachments.length,'请核对图片编号。');
  if(r.kind==='prefs'||r.kind==='folder')check(!r.anchor,'设置或文件夹不能绑定选段。');
  else check(obj(r.anchor)&&window.DTHAnchors.valid(r.anchor),'请核对正文定位信息。');
  if(r.kind==='prefs'){
   let prefs;
   try{prefs=JSON.parse(r.body)}catch{}
   check(r.key===prefsId&&obj(prefs)&&typeof prefs.hidden==='boolean'&&obj(prefs.labels)&&
    colors.every(k=>string(prefs.labels[k],12)&&prefs.labels[k].trim())&&Object.keys(prefs.labels).length===colors.length,
    '请为六种划线各填写 1 至 12 个字符的名称。');
  }
 }
 function validateRow(row,courseId){
  const r=row.record;
  validate(r);
  check(row.kind===kind&&row.courseId===courseId&&row.id===key(r.id,r.revision)&&(row.previous===null||uuid(row.previous)),
   '请核对所属教材、版本及前一版本。');
  check(Array.isArray(row.attachmentHashes)&&row.attachmentHashes.length===r.attachments.length&&
   row.attachmentHashes.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)),'图片校验值缺失或无效。');
 }
 function snapshot(rows){
  const versions=new Map(),heads=new Map();
  for(const row of rows)if(isRow(row))versions.set(row.id,row);
  const children=new Set();
  for(const {record:r,previous} of versions.values()){
   const parent=key(r.id,previous||'');
   if(children.has(parent))throw conflict('同一笔记存在两份独立修改。请先分别保留两份完整备份，核对内容后再合并。');
   children.add(parent);
   if(previous===null){
    if(r.createdAt!==r.updatedAt||r.deleted)throw conflict('笔记初始版本无效。');
   }else{
    const old=versions.get(parent)?.record;
    if(!old||old.kind!==r.kind||old.createdAt!==r.createdAt||old.updatedAt>=r.updatedAt)
     throw conflict('笔记历史不完整或时间顺序有误。请使用包含历史版本的完整备份。');
   }
  }
  // Strictly increasing parent -> child times rule out cycles even in unordered backups.
  for(const {id,record} of versions.values())if(!children.has(id))heads.set(record.id,record);
  return heads;
 }
 function checkMerge(local,incoming){
  try{snapshot([...local,...incoming])}catch(e){return {table:'notes',id:incoming[0]?.id,reason:e.message}}
  return null;
 }
 function checkImage(file,bytes){
  const ascii=n=>String.fromCharCode(...bytes.subarray(n,n+4));
  const mime=bytes.length<12?'':bytes[0]===137&&ascii(1)==='PNG\r'&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10?'png':
   bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'jpeg':
   ascii(0)==='GIF8'&&(bytes[4]===55||bytes[4]===57)&&bytes[5]===97?'gif':
   ascii(0)==='RIFF'&&ascii(8)==='WEBP'?'webp':'';
  if(!mime||file.type!=='image/'+mime)throw Error('图片内容与文件格式不一致。');
 }
 async function prepare(file){
  if(!(file instanceof Blob)||!file.size||!/^image\/(png|jpeg|webp|gif)$/.test(file.type))
   throw Error('仅支持非空 PNG、JPEG、WebP 或 GIF 图片。');
  const bytes=new Uint8Array(await file.arrayBuffer());
  checkImage(file,bytes);
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return {id:crypto.randomUUID(),blob:file,name:file.name||'笔记图片',type:file.type,size:file.size,
   contentHash:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''),createdAt:new Date().toISOString()};
 }
 class Notebook{
  constructor(db){this.db=db;this.latest=new Map();this.token=0}
  async reload(){
   const token=++this.token,rows=await this.db.list('notes');
   if(token!==this.token)return;
   const heads=snapshot(rows);
   for(const [id,r] of heads){
    const existing=this.latest.get(id);
    if(!existing||existing.updatedAt<r.updatedAt)this.latest.set(id,immutable(r));
   }
   this.cache=null;
  }
  all(){return this.cache??=Object.freeze([...this.latest.values()])}
  async history(id){
   if(!uuid(id)&&id!==prefsId)return [];
   const table=this.db.db.transaction('notes').objectStore('notes');
   const rows=await req(table.getAll(range(id)));
   return rows.map(x=>x.record).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  }
  async save(record,files=[]){
   this.db.assertWritable();
   const draft=structuredClone(record);
   const creating=draft.id===undefined;
   if(creating&&draft.revision!==undefined)throw conflict('新记录不能指定旧版本。');
   const id=creating?(draft.kind==='prefs'?prefsId:crypto.randomUUID()):draft.id;
   check(uuid(id)||id===prefsId,'笔记编号无效。');
   const incoming=Array.from(files);
   check((draft.attachments===undefined||Array.isArray(draft.attachments))&&incoming.length+(draft.attachments?.length||0)<=512,'每条记录最多保留 512 张图片。');
   const images=await Promise.all(incoming.map(prepare));
   const saved=await this.db.transaction(['notes','attachments'],async tx=>{
    const notes=tx.objectStore('notes'),attachments=tx.objectStore('attachments');
    const last=snapshot(await req(notes.getAll(range(id)))).get(id);
    if(creating?last:!last||last.revision!==draft.revision||last.kind!==draft.kind){
     throw conflict('笔记版本已变化，可能在另一页修改过。请保留本次输入，重新打开最新版本后再编辑。');
    }
    const t=new Date(Math.max(Date.now(),last?Date.parse(last.updatedAt)+1:0)).toISOString();
    const r={...draft,id,revision:crypto.randomUUID(),createdAt:last?.createdAt||t,updatedAt:t,
     deleted:draft.deleted??false,attachments:[...(draft.attachments??[]),...images.map(x=>x.id)]};
    validate(r);
    check(last||!r.deleted,'新记录不能直接标为已删除。');
    for(const image of images)await req(attachments.add(image));
    const hashes=[];
    for(const aid of r.attachments){
     const image=await req(attachments.get(aid));
     if(!image?.contentHash)throw Error('笔记引用的本地图片缺失，未保存。');
     hashes.push(image.contentHash);
    }
    const row={id:key(id,r.revision),kind,courseId:this.db.courseId,previous:last?.revision||null,record:r,attachmentHashes:hashes};
    validateRow(row,this.db.courseId);
    await req(notes.add(row));return r;
   });
   // Update only after transaction completion. A newer read must not be rolled back.
   const prior=this.latest.get(id);
   if(!prior||prior.updatedAt<saved.updatedAt){this.latest.set(id,immutable(saved));this.cache=null}
   return structuredClone(saved);
  }
 }
 async function open(db,course){
  if(db.courseId!==course.id)throw Error('笔记属于其他教材。');
  const notebook=new Notebook(db);await notebook.reload();return notebook;
 }
 return {open,isRow,validateRow,checkMerge,checkImage};
})();
