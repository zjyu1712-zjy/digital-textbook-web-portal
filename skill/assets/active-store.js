/* Immutable training revisions. Reuse events in the per-book v1 database; no upgrade
   or shadow copy of a question, attempt, image or notebook is necessary. */
window.DTHActiveStore=(()=>{
 'use strict';
 const type='active-v1',prefix='al1:';
 const scopes={predict:'section',recall:'section',card:'note',hint:'question',cause:'question',steps:'question',variant:'question'};
 const actions=['draft','hint','reveal','submit','rate','reset','mark','delete'];
 const forbidden=['constructor','__proto__','prototype','__studyBlob'];
 const isRow=r=>r?.type===type||String(r?.id).startsWith(prefix);
 const text=(s,n=512)=>typeof s==='string'&&s.trim()&&s.length<=n;
 const obj=o=>!!o&&typeof o==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(o));
 const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s);
 const check=(v,why)=>{if(!v)throw Error('主动学习记录格式无效。'+why)};
 const conflict=why=>Object.assign(Error(why),{name:'ActiveConflictError'});
 const req=q=>new Promise((yes,no)=>{q.onsuccess=()=>yes(q.result);q.onerror=()=>no(q.error)});
 const keyFor=k=>JSON.stringify([k.kind,k.target,k.id,k.version,k.attempt??null]);
 const start=(kind,target)=>prefix+kind+':'+target+'#';
 function validateKey(k){
  check(obj(k)&&Object.keys(k).every(n=>['kind','scope','target','id','version','attempt'].includes(n))&&
    typeof k.kind==='string'&&Object.hasOwn(scopes,k.kind)&&scopes[k.kind]===k.scope,'活动类型或范围不匹配。');
  check(typeof k.target==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(k.target)&&
    (k.scope!=='note'||uuid(k.target))&&text(k.id)&&text(k.version),'缺少目标、活动编号或内容版本。');
  if(k.scope==='note')check(uuid(k.version),'请核对笔记版本。');
  check(Object.hasOwn(k,'attempt')?text(k.attempt):!['hint','cause'].includes(k.kind),'缺少关联的作答编号。');
 }
 function validateData(key,data){
  // Reject values that cannot round-trip through JSON. Never interpret saved values as code.
  let size=0;
  const visit=(v,depth)=>{
   check(depth<=32&&++size<=200000,'嵌套内容过多。');
   if(typeof v==='string')check(v.length<=500000,'文字过长，请分段保存。');
   else if(Array.isArray(v)){for(const x of v)visit(x,depth+1)}
   else if(obj(v)){
    for(const [k,x] of Object.entries(v)){
     check(!forbidden.includes(k),'包含不允许的字段。');
     visit(x,depth+1);
    }
   }else check(v===null||typeof v==='boolean'||Number.isFinite(v),'只允许可保存的数据。');
  };
  check(obj(data),'缺少训练快照。');
  visit(data,0);
  check(JSON.stringify(data).length<=2097152,'单次记录过大。');
  function fields(r){
   check(obj(r),'步骤内容有误。');
   for(const n of ['input','prompt','reason','solution','choice','round','rating','id','attempt','questionLabel',
                   'pointId','targetLabel','targetKey','partId','sectionId','helpAttempt','hint','cause','detail','itemId','change','method','kind','status']){
    if(Object.hasOwn(r,n))check(typeof r[n]==='string','请核对 '+n+'。');
   }
   for(const n of ['hints','hintCount','gapStart','gapEnd','index']){
    if(Object.hasOwn(r,n))check(Number.isSafeInteger(r[n])&&r[n]>=0,'位置或提示次数无效。');
   }
   for(const n of ['ready','skipped','enrolled','oral','revealed','afterSubmission']){
    if(Object.hasOwn(r,n))check(typeof r[n]==='boolean','状态无效。');
   }
   if(Object.hasOwn(r,'status'))check(['draft','correct','incorrect','self','shown'].includes(r.status),'步骤状态无效。');
   if(Object.hasOwn(r,'rating'))check((key.scope==='question'?['','掌握','部分掌握','需重学']:
    ['','完整想起','遗漏部分','提示后想起','没想起来']).includes(r.rating),'自评选项无效。');
  }
  fields(data);
  if(key.attempt&&Object.hasOwn(data,'attempt'))check(data.attempt===key.attempt,'作答编号不一致。');
  if(key.kind==='steps'||Object.hasOwn(data,'items')){
   check(key.kind==='steps'&&Array.isArray(data.items)&&data.items.length&&Number.isInteger(data.index)&&
    data.index<data.items.length,'步骤列表或位置无效。');
   const seen=new Set();
   for(const item of data.items){
    fields(item);
    check(text(item.id)&&!seen.has(item.id),'步骤编号缺失或重复。');
    seen.add(item.id);
   }
   check(data.itemId===data.items[data.index].id,'步骤位置与编号不符。');
  }
 }
 function validateRow(r,courseId){
  check(obj(r)&&r.type===type&&r.courseId===courseId&&text(r.edition,4096)&&
    Object.keys(r).every(k=>['type','courseId','edition','id','at','key','action','data','previous'].includes(k)),'类型、教材或版本有误。');
  validateKey(r.key);
  const base=start(r.key.kind,r.key.target);
  const validID=s=>typeof s==='string'&&s.startsWith(base)&&s[base.length+24]==='/'&&uuid(s.slice(base.length+25));
  check(validID(r.id)&&r.id.startsWith(base+r.at+'/')&&(r.previous===null||validID(r.previous)&&r.previous!==r.id),'版本链编号有误。');
  check(actions.includes(r.action)&&typeof r.at==='string'&&r.at.length===24&&Number.isFinite(Date.parse(r.at))&&
    new Date(r.at).toISOString()===r.at,'操作或时间无效。');
  validateData(r.key,r.data);
 }
 // A missing parent, fork or cycle must never be resolved by choosing the newest clock.
 function heads(rows){
  const versions=new Map(),roots=new Set(),children=new Set(),latest=new Map();
  for(const r of rows)if(isRow(r))versions.set(r.id,r);
  const fork=()=>conflict('同一训练包含两份独立修改。请保留两份备份，分别核对，当前数据未覆盖。');
  for(const r of versions.values()){
   const token=keyFor(r.key);
   if(r.previous===null){
    if(roots.has(token))throw fork();
    roots.add(token);
   }else{
    const parent=versions.get(r.previous);
    if(!parent||keyFor(parent.key)!==token||parent.at>=r.at)
     throw conflict('训练历史缺少原版本或顺序有误。请使用包含历史的完整备份。');
    if(children.has(r.previous))throw fork();
    children.add(r.previous);
   }
  }
  for(const r of versions.values())if(!children.has(r.id))latest.set(keyFor(r.key),r);
  return latest;
 }
 function checkMerge(local,incoming){
  try{heads([...local,...incoming])}
  catch(e){return {table:'events',id:incoming[0]?.id,reason:e.message}}
  return null;
 }
 const byDate=(a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id);
 const byPrefix=s=>IDBKeyRange.bound(s,s+'\uffff');
 function create(course,D){
  const aliases={question:course.migrations?.questionAliases||{},section:course.migrations?.sectionAliases||{}};
  const targets={section:new Set(course.chapters.flatMap(c=>c.sections.map(s=>s.id))),question:new Set(course.questions.map(q=>q.id))};
  function resolve(scope,id){
   if(scope==='note')return id;
   const table=aliases[scope],seen=new Set();
   while(!targets[scope].has(id)&&Object.hasOwn(table,id)&&!seen.has(id)){
    seen.add(id);id=table[id];
   }
   return targets[scope].has(id)?id:null;
  }
  function currentKey(k){
   validateKey(k);
   const target=resolve(k.scope,k.target);
   return target?{...k,target}:null;
  }
  const redirects=new Map();
  for(const [scope,table] of Object.entries(aliases))for(const id of Object.keys(table)){
   const target=resolve(scope,id);
   if(!target||target===id)continue;
   const bucket=scope+'#'+target;
   if(!redirects.has(bucket))redirects.set(bucket,[]);
   redirects.get(bucket).push(id);
  }
  function verify(db){if(db.courseId!==course.id)throw Error('存储属于其他教材。')}
  function latest(st,id,k){
   // The primary key contains fixed-width UTC time. Normal autosaves need only
   // one cursor hit even after a long sequence of drafts in the same lesson.
   return new Promise((yes,no)=>{
    const cursor=st.openCursor(byPrefix(start(k.kind,id)),'prev');
    cursor.onerror=()=>no(cursor.error);
    cursor.onsuccess=()=>{
     const c=cursor.result;
     if(!c)return yes(null);
     const r=c.value;
     if(r.key?.id===k.id&&r.key.version===k.version&&r.key.attempt===k.attempt)yes(r);
     else c.continue();
    };
   });
  }
  async function head(st,k){
   const ids=[k.target,...redirects.get(k.scope+'#'+k.target)||[]];
   const matches=(await Promise.all(ids.map(id=>latest(st,id,k)))).filter(Boolean);
   if(matches.length>1)throw conflict('多个历史目标都指向当前训练，请在学习历史中核对，未合并或覆盖。');
   return matches[0]||null;
  }
  async function load(key){
   const db=D.db,k=currentKey(key);
   if(!db||!k)return null;
   verify(db);
   return head(db.db.transaction('events').objectStore('events'),k);
  }
  async function list(){
   const db=D.db;
   if(!db)return [];
   verify(db);
   return (await req(db.db.transaction('events').objectStore('events').getAll(byPrefix(prefix)))).sort(byDate);
  }
  const pending=new Set(),failed=new Map();
  let clock=0;
  async function write(db,k,data,action,previous){
   if(!db)throw Error('存储不可用，本次训练未保存，可导出未保存草稿。');
   verify(db);
   validateData(k,data);
   return db.transaction(k.scope==='note'?['events','notes']:['events'],async tx=>{
    if(k.scope==='note'){
     const note=await req(tx.objectStore('notes').get('nb1:'+k.target+':'+k.version));
     check(note?.record?.anchor&&!note.record.deleted,'回忆卡需要已保存的原笔记或划线版本。');
    }
    const st=tx.objectStore('events'),old=await head(st,k);
    if((old?.id??null)!==previous)
     throw conflict('训练记录已在其他页面或设备更改。本次输入未覆盖旧记录，可导出未保存草稿。');
    if(action==='draft'&&old?.action==='draft'&&JSON.stringify(old.data)===JSON.stringify(data))return old;
    // A rename changes lookup, never the chain's original address. This makes old backups
    // mergeable even when imported into a different edition without that alias.
    const original=old?.key||k;
    clock=Math.max(clock+1,Date.now(),old?Date.parse(old.at)+1:0);
    const at=new Date(clock).toISOString();
    const r={id:start(original.kind,original.target)+at+'/'+crypto.randomUUID(),type,courseId:course.id,edition:String(course.version),
     key:original,action,previous,data,at};
    validateRow(r,course.id);
    await req(st.add(r));return r;
   });
  }
  function save(key,data,action,previous=null){
   let k,snapshot;
   try{
    k=currentKey(key);check(k,'当前教材中找不到此目标。');
    check(previous===null||text(previous?.id),'前一版本无效。');
    snapshot=structuredClone(data);
   }catch(e){return Promise.reject(e)}
   const db=D.db,token=keyFor(k),prev=previous?.id??null;
   D.pending=(D.pending||0)+1;
   const task=write(db,k,snapshot,action,prev).then(r=>{failed.delete(token);return r},error=>{
    failed.set(token,{courseId:course.id,key:k,data:snapshot,action,previous:prev,at:new Date().toISOString()});
    throw error;
   }).finally(()=>{D.pending--;pending.delete(task)});
   pending.add(task);
   return task;
  }
  async function flush(){while(pending.size)await Promise.allSettled([...pending])}
  return {load,list,currentKey,save,flush,dirty:()=>failed.size>0,unsaved:()=>structuredClone([...failed.values()])};
 }
 return {create,isRow,validateRow,checkMerge};
})();
