/* A confirmed fork is copied as a separate notebook item. No last-writer-wins. */
window.DTHBackups=(()=>{
 'use strict';
 const tableNames={notes:'笔记与标记',attempts:'作答',drafts:'草稿',events:'训练与事件',attachments:'附件',settings:'设置',progress:'进度',versions:'版本'};
 const el=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e};
 const stamp=course=>'dth:backup-request:'+course.id;
 function last(course){
  try{const s=localStorage.getItem(stamp(course));if(s&&Number.isFinite(Date.parse(s)))return new Date(s).toLocaleString()}catch{}
  return '暂无记录';
 }
 async function status(course,host,requested=false){
  if(!host)return;
  if(requested)try{localStorage.setItem(stamp(course),new Date().toISOString())}catch{}
  host.textContent='本机上次发起导出 · '+last(course)+'。请确认下载已完成。';
  try{
   const info=await navigator.storage?.estimate?.();
   if(!info?.quota||!Number.isFinite(info.usage))return;
   const mb=n=>(n/1048576).toFixed(1);
   host.append(el('small','浏览器为当前来源估计已用 '+mb(info.usage)+' MB / '+mb(info.quota)+' MB，可能包含其他文件的记录。'));
  }catch{}
 }
 function forks(local,remote){
  const index=rows=>{
   const map=new Map();
   for(const v of rows)if(v.kind==='notebook-v1'){
    const r=v.record;
    if(!map.has(r.id))map.set(r.id,{byParent:new Map(),head:r});
    const x=map.get(r.id);x.byParent.set(v.previous,r.revision);
    if(r.updatedAt>x.head.updatedAt)x.head=r;
   }
   return map;
  };
  const here=index(local),pairs=[];
  for(const [id,x] of index(remote)){
   const y=here.get(id);
   if(y&&[...x.byParent].some(([k,r])=>y.byParent.has(k)&&y.byParent.get(k)!==r))
    pairs.push({local:y.head,remote:x.head});
  }
  return pairs;
 }
 async function copiedID(course,id,branch){
  const raw=new TextEncoder().encode(JSON.stringify([course,id,branch]));
  const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-');
 }
 async function separate(data,pairs){
  const copy=structuredClone(data),map=new Map();
  for(const {local,remote} of pairs){
   if(!['note','doubt','highlight','bookmark','favorite'].includes(remote.kind)||local.kind!==remote.kind||local.deleted||remote.deleted)
    throw Error('含删除、设置或文件夹分歧，请保留两份备份分别核对。');
   map.set(remote.id,await copiedID(copy.course.id,remote.id,remote.revision));
  }
  for(const v of copy.tables.notes||[]){
   const r=v.record;
   if(!r||!map.has(r.id))continue;
   r.id=map.get(r.id);v.id='nb1:'+r.id+':'+r.revision;
   if(r.related)r.related=r.related.map(id=>map.get(id)||id);
  }
  for(const e of copy.tables.events||[]){
   if(e.type!=='active-v1'||e.key.scope!=='note'||!map.has(e.key.target))continue;
   const before='al1:card:'+e.key.target+'#';
   e.key.target=map.get(e.key.target);
   const after='al1:card:'+e.key.target+'#';
   e.id=after+e.id.slice(before.length);
   if(e.previous)e.previous=after+e.previous.slice(before.length);
  }
  return copy;
 }
 function mount({course,db,canWrite,reload}){
  const result=document.getElementById('import-result'),button=document.getElementById('confirm-import');
  const file=document.getElementById('import-file');
  status(course,document.getElementById('backup-status'));
  let revision=0,incoming=null;
  async function preview(data,id,separated=false){
   const info=await db.inspectBackup(data);
   if(id!==revision)return;
   const total=Object.values(info.counts).reduce((a,b)=>a+b,0);
   const failed=info.conflicts.length||info.missingAttachments.length;
   result.replaceChildren(el('b',failed?'未导入 · 备份存在冲突或缺失附件，导入停止。':
     (separated?'分开保留两份笔记 · ':'')+'预检查通过 · 预计新增 '+Math.max(0,total-info.duplicates.length-(info.retainedSettings||0))+' 条'));
   const more=el('details');more.append(el('summary','共 '+total+' 条 · 重复项 '+info.duplicates.length+' · 冲突 '+info.conflicts.length+' · 缺失附件 '+info.missingAttachments.length));
   more.append(el('p',Object.entries(info.counts).map(([k,v])=>tableNames[k]+' '+v).join(' · ')));
   if(info.retainedSettings)more.append(el('p','本机将保留 '+info.retainedSettings+' 项不同的阅读设置与位置。'));
   result.append(more);
   if(!failed){incoming=data;button.disabled=!canWrite();return}
   const issues=[...new Set(info.conflicts.map(c=>c.reason))];
   for(const msg of issues.slice(0,6))result.append(el('p',msg));
   if(info.missingAttachments.length||!info.conflicts.some(c=>c.table==='notes'))return;
   const remote=data.tables.notes.filter(r=>r.kind==='notebook-v1');
   if(DTHNotebookStore.checkMerge([],remote))return;
   const pairs=forks(await db.list('notes'),remote);
   if(!pairs.length||id!==revision)return;
   for(const pair of pairs){
    const box=el('details');box.className='fork-detail';box.append(el('summary','对比笔记 · '+(pair.local.title||pair.local.body?.slice(0,20)||'未命名')));
    const sides=el('div');sides.className='fork-sides';
    for(const [key,title] of [['local','本机'],['remote','备份']]){
     const r=pair[key],side=el('section');side.append(el('b',title+' · '+new Date(r.updatedAt).toLocaleString()),
      el('div',r.deleted?'已删除':[r.title,r.body,r.anchor?.quote, r.tags?.join('、')].filter(Boolean).join('\n')),el('small',r.attachments.length+' 张附件'));
     sides.append(side);
    }
    box.append(sides);result.append(box);
   }
   if(separated||issues.some(s=>!s.includes('独立修改')))return;
   const copy=await separate(data,pairs),check=await db.inspectBackup(copy);
   if(id!==revision||check.conflicts.length||check.missingAttachments.length)return;
   const act=el('button','保留双方 · 预览独立副本');act.className='secondary';act.id='keep-both';
   result.append(el('p','保留本机原笔记，将备份中的分支及关联回忆卡另存一份。仍需确认导入。'),act);
   act.onclick=()=>{act.disabled=true;preview(copy,id,true).catch(e=>{if(id===revision)result.append(el('p',e.message))})};
  }
  file.onchange=async()=>{
   const id=++revision;incoming=null;button.disabled=true;result.replaceChildren();
   if(!file.files.length)return;
   try{
    if(!canWrite())throw Error('当前为只读或不可用状态，导入未开始');
    const data=JSON.parse(await file.files[0].text());
    if(id===revision)await preview(data,id);
   }catch(e){if(id===revision){incoming=null;button.disabled=true;result.append(el('p','未导入 · '+e.message))}}
  };
  button.onclick=async()=>{
   if(!incoming)return;
   const use=incoming;incoming=null;button.disabled=true;file.disabled=true;
   try{
    if(!canWrite())throw Error('当前不能写入，导入未开始');
    const x=await db.importBackup(use);
    result.textContent='导入完成：新增 '+x.added+'，跳过 '+x.skipped+'。';
    try{await reload();result.append('知识库有 '+DTHLibrary.unresolved()+' 条待定位，可在“我的知识库”核对。')}
    catch{result.append('记录已保存，请刷新页面重新载入。')}
   }catch(e){result.textContent='导入失败：'+e.message}
   finally{file.disabled=!canWrite()}
  };
 }
 return {mount,status};
})();
