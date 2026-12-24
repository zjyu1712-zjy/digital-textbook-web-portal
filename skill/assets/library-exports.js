/* Review lists contain chosen material only, never complete answer or attempt snapshots. */
window.DTHLibraryExports=(()=>{
 'use strict';
 function format(value,{esc,math}){
  const inline=s=>s.split(/(\$[^\n$]{1,2400}\$|\*\*[^*\n]+\*\*)/g).map((p,i)=>i%2?
   (p.startsWith('$')?math(p.slice(1,-1),false):'<strong>'+esc(p.slice(2,-2))+'</strong>'):esc(p)).join('');
  return String(value||'').split('\n').map(l=>l.startsWith('## ')?'<strong class="lib-heading">'+inline(l.slice(3))+'</strong>':
    (l.startsWith('- ')?'• '+inline(l.slice(2)):inline(l))).join('<br>');
 }
 function excerpt(a,ctx){
  if(['math','matrix'].includes(a?.type))return ctx.math(a.quote,false);
  let n=0;
  return ctx.esc(a?.quote||'').replace(/〔公式〕/g,t=>a.inlineMath?.[n]?ctx.math(a.inlineMath[n++],false):t);
 }
 async function picture(db,id){
  const a=await db.get('attachments',id);
  if(!a||!/^image\/(png|jpeg|webp|gif)$/.test(a.blob?.type))throw Error('图片未读取，已停止导出。');
  const src=await new Promise((resolve,reject)=>{const r=new FileReader;r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(a.blob)});
  return {id,name:a.name,src};
 }
 async function send(type,rows,ctx){
  const {course,D,esc}=ctx,{download,csvCell}=DTHMistakeExports;
  const title=course.title+' · 我的复习清单',filename='复习清单-'+course.id+'.'+type;
  const data=[];
  for(const row of rows){
   const {kind,title,source,excerpt,body,tags,folders,date,anchor,color,related,state}=row;
   const pictures=type==='csv'?[]:await Promise.all((row.attachments||[]).map(id=>picture(D.db,id)));
   let n=0;const text=excerpt.replace(/〔公式〕/g,t=>anchor.inlineMath?.[n]?anchor.inlineMath[n++]:t);
   data.push({kind,title,source,excerpt:text,body,tags,folders,date,anchor,color,related,state,pictures,images:row.attachments?.length||0});
  }
  const note='本地复习摘录，仅含所选条目。恢复记录和修订历史请使用教材中的完整备份。';
  if(type==='json')return download(JSON.stringify({format:'digital-textbook-study-list',version:1,book:course.id,edition:course.version,title,note,data},null,2),filename,'application/json');
  const fields=['kind','title','source','excerpt','body','tags','folders','date','color','state','related','images'];
  if(type==='csv')return download('\ufeff'+['类别,标题,位置,原文,内容,标签,收藏夹,时间,标色,状态,关联,图片数量',...data.map(r=>fields.map(k=>csvCell(r[k]??'')).join(','))].join('\r\n'),filename,'text/csv;charset=utf-8');
  const info=r=>[r.kind,r.source,r.state,r.color,...r.tags,...r.folders,r.date].filter(Boolean).join(' · ');
  if(type==='md'){
   const md=s=>String(s||'').replace(/[\\[\]\x60*<>!_#|$~()]/g,'\\$&').replace(/\n/g,'  \n');
   return download(['# '+md(title),note,...data.map(r=>['## '+md(r.title),md(info(r)),md(r.excerpt),md(r.body),...r.pictures.map(a=>'![笔记图片]('+a.src+')')].filter(Boolean).join('\n\n'))].join('\n\n'),filename,'text/markdown;charset=utf-8');
  }
  const content='<h1>'+esc(title)+'</h1><p>'+note+'</p>'+data.map(r=>'<article><small>'+esc(info(r))+'</small><h2>'+esc(r.title)+'</h2>'+
   (r.excerpt?'<blockquote>'+(r.anchor?.quote?excerpt(r.anchor,ctx):esc(r.excerpt))+'</blockquote>':'')+'<div>'+format(r.body,ctx)+'</div>'+r.pictures.map(a=>'<img alt="'+esc(a.name)+'" src="'+esc(a.src)+'">').join('')+'</article>').join('');
  if(type==='print'){
   const target=document.createElement('div');target.id='lib-print';target.innerHTML=content;document.body.append(target);
   try{await Promise.all([...target.querySelectorAll('img')].map(i=>i.decode()));await document.fonts.ready;window.print()}finally{target.remove()}
   return;
  }
  const style='body{max-width:48rem;margin:auto;padding:5%;color:#223747;font:17px/1.85 system-ui;overflow-wrap:anywhere}article{border-top:1px solid #bacdde;padding:1rem 0}h2{margin:0}blockquote{margin:1rem 0;padding-left:1em;border-left:3px solid #108579;white-space:pre-wrap}small{color:#385f77}img{display:block;max-width:100%}';
  download('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; base-uri \'none\'"><title>'+esc(title)+'</title><style>'+document.getElementById('math-style').textContent+'\n'+style+'</style><body>'+content+'</body></html>',filename,'text/html;charset=utf-8');
 }
 return {format,picture,excerpt,send};
})();
