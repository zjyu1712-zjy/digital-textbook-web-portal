/* The reader and all its views share one set of personal records. */
window.DTHLibrary=(()=>{
 'use strict';
 const A=DTHAnchors,E=DTHLibraryExports,$=id=>document.getElementById(id);
 const names={bookmark:'书签',highlight:'划线',note:'笔记',doubt:'疑问',favorite:'收藏',folder:'收藏夹',star:'小节收藏',weak:'薄弱点',repeat:'反复错题'};
 const colors={yellow:'重点',green:'方法',blue:'公式',purple:'考点',red:'疑问',underline:'下划线'};
 const stateNames={open:'待解决',review:'待复习',resolved:'已解决',unclear:'没看懂',practice:'还需巩固'};
 const tabs={all:'全部',bookmark:'书签',highlight:'划线',note:'笔记',doubt:'疑问',favorite:'收藏',mastery:'掌握度',review:'复习清单',orphan:'待定位',deleted:'回收站'};
 const units=new Map(),questions=new Map(),sections=new Map(),related=new Map();
 let ctx,course,D,esc,main,go,notice,store,dialog,bar,editor,rebind,tab='all',filter={},page=1,epoch=0,painted=[],catalog;
 const guard=fn=>async(...args)=>{try{await fn(...args)}catch(e){if(dialog.open&&$('lib-error'))$('lib-error').textContent=e.message;else notice(e.message)}};
 const all=()=>store?.all()||[],live=()=>all().filter(r=>!r.deleted);
 const folders=()=>live().filter(r=>r.kind==='folder'),fresh=id=>all().find(x=>x.id===id);
 const prefs=()=>live().find(x=>x.kind==='prefs'&&x.key==='annotations');
 const settings=()=>prefs()?JSON.parse(prefs().body):{labels:{...colors},hidden:false};
 const label=a=>a?.scope==='section'?sections.get(a.id)?.s.title:questions.get(a?.id)?.title;
 function caption(a){
  if(a?.scope==='answer')return '解析 · '+(label(a)||a.id);
  if(a?.type==='math'||a?.type==='matrix')return (a.type==='matrix'||a.quote.includes('matrix}')?'矩阵':'公式')+' · '+(label(a)||a.id);
  return a?.quote||label(a)||a?.id||'';
 }
 const title=a=>({scope:'section',id:a,quote:''});
 const displayDate=d=>d?new Date(d).toLocaleString('zh-CN',{hour12:false}):'';
 const dateKey=d=>d?new Date(d).toLocaleDateString('sv-SE'):'';
 const short=(s,n=90)=>s?.length>n?s.slice(0,n)+'…':s||'';
 const split=s=>[...new Set(s.split(/[,，、\n]/).map(x=>x.trim()).filter(Boolean))];
 const item=(k,v,sel)=>'<option value="'+esc(k)+'"'+(k===sel?' selected':'')+'>'+esc(v)+'</option>';
 const options=(map,sel)=>Object.entries(map).map(([k,v])=>item(k,v,sel)).join('');
 const button=(text,attr='',cls='')=>'<button type="button" class="lib-btn '+cls+'" '+attr+'>'+esc(text)+'</button>';
 const shade=color=>'style="--shade:var(--lib-'+(Object.hasOwn(colors,color)?color:'underline')+')"';
 const locationOf=a=>!a?'':a.scope==='section'?[sections.get(a.id)?.c.title,label(a)||a.id].filter(Boolean).join(' / '):
  (a.scope==='answer'?'解析 · ':'题目 · ')+(questions.get(a.id)?.number||a.id)+' '+(label(a)||'');
 const routeOf=a=>a.scope==='section'?'chapter/'+sections.get(a.id)?.c.id+'/'+a.id:'question/'+a.id;
 const sourceOf=a=>a.scope==='section'?sections.get(a.id)?.s.sourceRefs:questions.get(a.id)?.[a.scope==='answer'?'answer':'question']?.sourceRefs||questions.get(a.id)?.sourceRefs;
 function setup(context){
  ctx=context;({course,D,esc,main,go,notice}=ctx);
  for(const c of course.chapters)for(const s of c.sections)sections.set(s.id,{s,c});
  for(const q of course.questions){
   questions.set(q.id,q);
   for(const id of q.knowledgeIds||[]){if(!related.has(id))related.set(id,[]);related.get(id).push(q.id)}
  }
  for(const u of course.preparation?.units||[])for(const id of u.sectionIds)if(!units.has(id))units.set(id,u.id);
  A.setup({course,main,esc});
  $('nav').querySelector('[href="#library"]').insertAdjacentHTML('afterbegin','<svg class="ri" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 4h14v17l-7-5-7 5ZM9 9h6"/></svg>');
  document.body.insertAdjacentHTML('beforeend','<div id="lib-bar" role="toolbar" aria-label="标注工具" hidden></div><dialog id="lib-dialog" aria-labelledby="lib-title"></dialog><div id="lib-bind" hidden></div>');
  bar=$('lib-bar');dialog=$('lib-dialog');
  dialog.oncancel=e=>{e.preventDefault();guard(finish)()};
  document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!bar.hidden){hide();e.preventDefault()}
   if(e.altKey&&e.key.toLowerCase()==='m'&&!dialog.open){
    const el=[...main.querySelectorAll('[data-k-anchor]')].find(x=>x.getBoundingClientRect().bottom>105&&x.getBoundingClientRect().top<innerHeight);
    if(el)tools(el,A.selection()||A.anchor(el));
   }
  },true);
  main.addEventListener('click',e=>{
   const el=e.target.closest('[data-k-anchor]');
   if(!el||e.target.closest('a,input,textarea,label,select,summary,button,[role="slider"],[contenteditable]'))return;
   if(!getSelection().isCollapsed)return;
   tools(el,A.anchor(el));
  });
  let selectTimer;
  document.addEventListener('selectionchange',()=>{
   clearTimeout(selectTimer);
   if(dialog.open||!main.contains(getSelection()?.anchorNode))return;
   selectTimer=setTimeout(()=>{
    const sel=getSelection();if(!sel?.rangeCount||sel.isCollapsed||dialog.open)return;
    const a=A.selection(),el=sel.getRangeAt(0).startContainer;
    if(a)tools(el.nodeType===1?el:el.parentElement,a,sel.getRangeAt(0).getBoundingClientRect());
    else if(main.contains(el)&&el.parentElement?.closest('[data-k-anchor]'))notice('请在同一段内选字，或点按公式和图表标注整块。');
   },115);
  });
  document.addEventListener('pointerdown',e=>{if(!bar.contains(e.target))hide()});
  addEventListener('resize',hide);addEventListener('scroll',()=>{if(!bar.hidden&&Math.abs(scrollY-bar.origin)>6)hide()},{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&editor)editor.commit()});
  addEventListener('pagehide',()=>editor?.commit());
  setupSearch();
 }
 async function boot(){
  if(D.db)try{store=await DTHNotebookStore.open(D.db,course)}catch(e){notice('知识库暂不可用。'+e.message)}
 }
 async function flush(){if(editor)await editor.flush();await DTHMastery.flush()}
 async function reload(remote=false){
  if(!store)return;
  await store.reload();paint();refreshSearch();
  if(remote&&dialog.open){$('lib-error').textContent='另一页面已更新。保存时将核对版本，发生冲突可另存为新记录。';return}
  if(remote&&ctx.route().startsWith('library'))await render(tab);
 }
 async function write(data,files=[]){
  if(!store||!ctx.canWrite())throw Error('存储不可用，修改未保存。请保留输入或另存副本。');
  D.pending++;
  try{return await store.save(data,files)}finally{D.pending--}
 }
 function paint(){
  painted=live().filter(r=>r.anchor);
  A.paint(painted,settings().hidden);
 }
 function hide(){bar.hidden=true;$('lib-bind').hidden=!rebind}
 // The global navigation handler still saves the current question draft and
 // restores its own return link. A point is an optional one-shot destination.
 let destination=null;
 function flash(el){
  if(!el)return false;
  el.classList.add('lib-flash');setTimeout(()=>el.classList.remove('lib-flash'),1800);
  return true;
 }
 function revealPoint(sid,pid){
  const a=A.point(sid,pid);
  return !!a&&flash(A.reveal(a));
 }
 function followPoint(route){
  const target=destination;destination=null;
  if(target&&target.route===route)revealPoint(target.sid,target.pid);
 }
 function mapped(s){
  return (s.knowledgePoints||course.studyPoints?.[s.id]||[]).filter(p=>course.pointLocations?.[p.id]?.sectionId===s.id);
 }
 function mountPoints(){
  if(!course.pointLocations)return;
  const q=questions.get(ctx.route().split('/')[1]);
  for(const link of main.querySelectorAll('#question-content .question-links a[data-knowledge]:not([data-read-point])')){
   const route=link.getAttribute('href').slice(1),sid=route.split('/')[2],section=sections.get(sid);
   if(!q||!section)continue;
   const points=mapped(section.s).filter(p=>p.questionIds?.includes(q.id)&&A.point(sid,p.id));
   if(!points.length)continue;
   const links=points.map(p=>{
    const item=link.cloneNode(false);item.dataset.readPoint=p.id;
    item.textContent='查看知识点 · '+p.title;
    item.onclick=()=>{destination={route,sid,pid:p.id}};
    return item;
   });
   link.replaceWith(...links);
  }
  for(const box of main.querySelectorAll('.lesson[data-section-id]')){
   if(box.querySelector('.point-practice'))continue;
   const section=sections.get(box.dataset.sectionId);
   if(!section)continue;
   for(const p of mapped(section.s)){
    const a=A.point(section.s.id,p.id),el=a&&A.locate(a);
    if(!el||!p.questionIds?.length)continue;
    const root=el.closest('.deep-layer,.callout,.table-scroll,ul,summary,figure')||el;
    const items=p.questionIds.map(id=>questions.get(id)).filter(Boolean);
    if(!items.length)continue;
    const html=items.map(q=>ctx.link('question/'+q.id,q.number+' · '+q.title)).join('');
    const links=document.createElement('details');links.className='point-practice';links.dataset.point=p.id;
    links.innerHTML='<summary>'+esc(p.title)+' · 相关题目 '+items.length+'</summary><div>'+html+'</div>';
    // Keep the immutable block list and the answer DOM free of controls.
    if(root.matches('.deep-layer'))root.after(links);
    else (box.querySelector('.lesson-body')||box).insertAdjacentElement('afterend',links);
   }
  }
 }
 function mount(){hide();A.mount();paint();mountPoints();if($('search').value)refreshSearch()}
 function guardedTarget(a){
  if(a?.path?.startsWith('deep.bridge.')){
   const el=A.locate(a);
   return !el?.closest('.explain')?.open||!el.closest('.deep-guide')?.open;
  }
  if(!a?.path?.startsWith('deep.coach.')||a.path==='deep.coach.prompt')return false;
  const el=A.locate(a);
  return !el?.closest('.coach-path')?.open||!el.closest('.deep-guide')?.open;
 }
 async function jump(anchor,fromSearch=false){
  const r=A.resolve(anchor);
  if(r.status==='orphan')throw Error('原文位置无法唯一确认，请到知识库重新定位。');
  const a=r.anchor||anchor;
  const unit=!fromSearch&&a.scope==='section'&&units.get(a.id);
  const guarded=fromSearch&&guardedTarget(a);
  const path=unit?'prep-unit/'+unit:routeOf(a);
  await go(path,false,{atStart:true});
  if(ctx.route()!==path)return;
  if(a.scope==='answer')await ctx.showAnswer();
  if(ctx.route()!==path)return;
  if(guarded){
   // Search identifies the destination but opening the reasoning stays voluntary.
   const details=A.locate(a)?.closest('.coach-path,.explain');
   const summary=details?.querySelector('summary');
   if(details&&summary){
    details.closest('.deep-guide').open=true;
    const part=a.path.startsWith('deep.bridge.')?'讲解':a.path.endsWith('boundary')?'适用条件':'第 '+(Number(a.path.split('step').at(-1))+1)+' 步';
    const old=summary.textContent;
    summary.textContent='展开查看匹配的'+part;
    summary.scrollIntoView({block:'center',behavior:'instant'});flash(summary);
    const revealMatch=()=>{
     if(!details.open)return;
     details.removeEventListener('toggle',revealMatch);
     summary.textContent=old;
     if(details.isConnected)flash(A.reveal(a));
    };
    details.addEventListener('toggle',revealMatch);
    return;
   }
   notice('无法定位折叠讲解，请在本节展开推理。');return;
  }
  const el=await A.reveal(a);
  if(!el){notice('当前版本未能显示该位置。请保留原摘录并核对。');return}
  flash(el);
 }
 function tools(element,a,rangeRect){
  if(!a)return;
  hide();
  const rect=rangeRect||element.getBoundingClientRect(),near=element.closest('[data-k-ids]')?.dataset.kIds?.split(/\s+/)||[];
  const base=prefs(),{labels,hidden}=settings(),disabled=!store||!ctx.canWrite()?' disabled':'';
  const tools=['bookmark','note','doubt','favorite'];
  bar.innerHTML='<div class="lib-row">'+
   (disabled?'<small>当前入口无法保存新标注</small>':!a.quote?'':Object.entries(labels).map(([k,v])=>button(v,'data-lib-color="'+k+'" '+shade(k),'pigment')).join(''))+'</div><div class="lib-row">'+
   tools.map(k=>button(k==='note'?'写笔记':names[k],'data-lib-create="'+k+'"'+disabled,k==='note'?'primary':'')).join('')+
   button(hidden?'显示划线':'隐藏划线','data-toggle'+disabled)+button('关闭','data-close')+'</div>'+
   (near.length?'<div class="lib-matches">'+near.map(id=>{const n=fresh(id);return n?button(names[n.kind]+' · '+short(n.title||caption(n.anchor),26),'data-open-id="'+esc(n.id)+'"'):''}).join('')+'</div>':'');
  if(rebind){
   $('lib-bind').hidden=true;
   bar.innerHTML='<div class="lib-source">新位置 · '+esc(short(caption(a),60))+'</div><div class="lib-row">'+button('确认改到这里','data-new-anchor','primary')+button('取消定位','data-stop')+'</div>';
  }
  bar.origin=scrollY;bar.hidden=false;
  const width=bar.offsetWidth,h=bar.offsetHeight;
  bar.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left+(rect.width-width)/2))+'px';
  bar.style.top=Math.max(8,Math.min(innerHeight-h-8,rect.top>h+90?rect.top-h-10:rect.bottom+10))+'px';
  bar.onpointerdown=e=>{if(e.pointerType==='mouse')e.preventDefault()};
  bar.onclick=guard(async e=>{
   const b=e.target.closest('button');if(!b)return;
   hide();getSelection().removeAllRanges();const d=b.dataset;
   if(d.libColor){
    await write({kind:'highlight',anchor:a,color:d.libColor});
    await changed('已保存到划线 · '+labels[d.libColor]);
   }else if(d.libCreate)edit({kind:d.libCreate,anchor:a});
   else if(d.openId)edit(fresh(d.openId));
   else if('toggle' in d)await setPrefs({labels,hidden:!hidden},base);
   else if('newAnchor' in d)await relocate(a);
   else if('stop' in d)stopBind();
  });
 }
 async function changed(message){
  paint();refreshSearch();
  if(ctx.route().startsWith('library'))await render(tab);
  if(message)notice(message);
 }
 async function setPrefs(value,base){await write({...base,kind:'prefs',key:'annotations',body:JSON.stringify(value)});await changed(value.hidden?'已隐藏标注，记录仍可在知识库查看。':'标注设置已保存。')}
 function stopBind(){rebind=null;$('lib-bind').hidden=true}
 async function relocate(a){
  if(!rebind)return;
  if(rebind.kind==='highlight'&&!a.quote)throw Error('请选取正文或图表，不能将划线挂到标题。');
  const old=rebind;
  if(!confirm('将这条记录移到“'+short(caption(a))+'”？旧位置会留在历史版本。'))return;
  await write({...old,anchor:a});stopBind();await changed('已重新定位。旧摘录仍在版本历史中。');
 }
 async function binding(r){
  rebind=r;const panel=$('lib-bind');panel.hidden=false;
  panel.innerHTML='<span>点按新位置后确认 · '+esc(short(r.title||caption(r.anchor),32))+'</span>'+button('取消定位');
  panel.querySelector('button').onclick=stopBind;
  const old=r.anchor;
  if(old.scope==='section'&&sections.has(old.id))await go(routeOf(old));
  else if(old.scope!=='section'&&questions.has(old.id))await go('question/'+old.id);
  else await go('home');
 }
 function modal(title,html){
  dialog.oninput=null;dialog.innerHTML='<div class="lib-row lib-top"><h2 id="lib-title">'+esc(title)+'</h2>'+button('关闭','data-dismiss')+'</div><div id="lib-error" role="alert"></div>'+html;
  dialog.querySelector('[data-dismiss]').onclick=guard(finish);
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
 }
 async function finish(){
  const old=editor;if(old){await old.flush();editor=null}
  dialog.close();if(old)await changed(old.record.id&&old.written?'记录已保存。':'');
 }
function edit(record){
  if(!record)return;
  const {kind,anchor}=record,isNote=kind==='note'||kind==='doubt',old=record.id;
  const sel=(attr,ops,value)=>'<select id="'+attr+'">'+options(ops,value)+'</select>';
  const quote=anchor?'<div class="lib-source">'+esc(locationOf(anchor))+'</div><blockquote>'+E.excerpt(anchor,ctx)+'</blockquote>':'';
  modal((old?'编辑':'添加')+names[kind],quote+'<div class="lib-form">'+
   '<label>标题<input id="lib-name" maxlength="512" placeholder="'+esc(short(label(anchor)||'为这条记录命名',32))+'" value="'+esc(record.title)+'"></label>'+
   (isNote?'<div class="lib-row">'+button('粗体','data-wrap="**"')+button('公式','data-wrap="$"')+button('小标题','data-prefix="## "')+button('列表','data-prefix="- "')+'</div>':'')+
   '<label>'+(isNote?'内容':'备注')+'<textarea id="lib-text" maxlength="200000" rows="'+(isNote?5:2)+'" placeholder="'+(isNote?'写下自己的理解。用 $x^2$ 插入公式。':'可选')+'">'+esc(record.body)+'</textarea></label>'+
   '<div id="lib-preview" aria-label="内容预览"></div>'+
   (kind==='doubt'?'<label>解决进度'+sel('lib-state',{open:'待解决',review:'待复习',resolved:'已解决'},record.state)+'</label>':'')+
   (kind==='highlight'?'<label>划线样式'+sel('lib-shade',settings().labels,record.color)+'</label>':'')+
   '<label>标签<input id="lib-tags" placeholder="用逗号分开" value="'+esc(record.tags?.join('，'))+'"></label>'+
   (isNote?'<label class="lib-image">本地图片<input id="lib-files" type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp"></label><div id="lib-pics"></div>':'')+
   (folders().length?'<fieldset><legend>加入收藏夹</legend>'+folders().map(x=>'<label class="lib-check"><input type="checkbox" name="lib-folder" value="'+x.id+'" '+(record.folders?.includes(x.id)?'checked':'')+'>'+esc(x.title)+'</label>').join('')+'</fieldset>':'')+
   (kind==='favorite'?'<label>新收藏夹<input id="lib-new-folder" maxlength="100" placeholder="可选，点创建后自动选中"></label>'+button('创建并加入','id="lib-create-folder"'):'')+
   (isNote?'<label>关联其他小节或题目<select id="lib-related" multiple size="3">'+[...sections].map(([sid,{s}])=>[routeOf(title(sid)),s.title]).concat(course.questions.map(q=>['question/'+q.id,q.number+' · '+q.title])).map(([path,text])=>item(path,text,record.related?.includes(path)?path:null)).join('')+'</select></label>':'')+
   '</div><div class="lib-row lib-save">'+button('保存并关闭','id="lib-save"','primary')+'<small id="lib-saved" role="status">修改后自动保存</small>'+
   '<div id="lib-rescue" hidden>'+button('另存为新记录','id="lib-fork"')+button('导出未保存文字','id="lib-emergency"')+button('放弃待上传图片','id="lib-drop-files"')+button('放弃未保存修改','id="lib-discard"')+'</div></div>');
  for(const id of record.folders||[])if(!folders().some(f=>f.id===id))dialog.querySelector('.lib-form').insertAdjacentHTML('beforeend','<label class="lib-check"><input type="checkbox" name="lib-folder" value="'+esc(id)+'" checked>原收藏夹待核对</label>');
  const links=$('lib-related');
  if(links)for(const path of record.related||[])if(!Array.from(links.options).some(o=>o.value===path))links.add(new Option('旧关联待核对 · '+path,path,true,true));
  const text=$('lib-text'),msg=$('lib-saved'),pics=$('lib-pics'),added=[],removed=new Set(),extraFolders=new Set();
  const session=editor={record,commit,flush:flushEditor,dirty:false};
  let chain=Promise.resolve(),counter=0,timer,error,processing=false;
  function values(){
   const r={...session.record,title:$('lib-name').value,body:text.value,tags:split($('lib-tags').value),
    folders:[...extraFolders,...Array.from(dialog.querySelectorAll('input[name="lib-folder"]:checked'),i=>i.value)]};
   if(kind==='doubt')r.state=$('lib-state').value;
   if(kind==='highlight')r.color=$('lib-shade').value;
   if(isNote)r.related=Array.from($('lib-related').selectedOptions,i=>i.value);
   return r;
  }
  function showPreview(){$('lib-preview').innerHTML=E.format(text.value,ctx)}
  async function images(){
   if(!pics)return;pics.replaceChildren();
   for(const id of session.record.attachments||[]){
    if(removed.has(id))continue;
    const img=document.createElement('img'),del=document.createElement('button'),row=document.createElement('div');
    row.append(img,del);pics.append(row);del.type='button';del.className='lib-btn';del.textContent='移除此图';
    del.onclick=()=>{removed.add(id);row.remove();modify()};
    try{const data=await E.picture(D.db,id);img.alt=data.name;img.src=data.src}catch(e){img.alt=e.message}
   }
  }
  function modify(){
   session.dirty=true;counter++;error=null;msg.textContent='等待保存…';showPreview();clearTimeout(timer);timer=setTimeout(commit,380);
  }
  function commit(){
   clearTimeout(timer);if(!session.dirty||editor!==session)return chain;
   const form=values(),index=counter;
   chain=chain.then(async()=>{
    if(!session.dirty||editor!==session||index!==counter)return;
    msg.textContent='保存中…';processing=true;
    const files=added.slice();
    try{
     const next={...form,...(session.record.id?{id:session.record.id,revision:session.record.revision,createdAt:session.record.createdAt}:{}),
      attachments:(session.record.attachments||[]).filter(id=>!removed.has(id))};
     session.record=await write(next,files);session.written=true;
     added.splice(0,files.length);
     if(index===counter){
      session.dirty=false;error=null;msg.textContent='已保存到本机';$('lib-error').textContent='';$('lib-rescue').hidden=true;
     }
     if(files.length)await images();
    }catch(e){
     error=e;msg.textContent='未保存';$('lib-error').textContent=e.message;$('lib-rescue').hidden=false;
    }finally{processing=false}
   });
   return chain;
  }
  async function flushEditor(){if(dialog.querySelector('.lib-form').inert&&processing)throw Error('正在另存，请稍候。');await commit();if(error)throw error;if(session.dirty)throw Error('还有修改，保存后再关闭。')}
  dialog.oninput=e=>{if(e.target.type!=='file'&&e.target.id!=='lib-new-folder')modify()};
  for(const b of dialog.querySelectorAll('[data-wrap],[data-prefix]'))b.onclick=()=>{
   const w=b.dataset.wrap||'',p=b.dataset.prefix||'',{selectionStart:i,selectionEnd:j}=text;
   text.setRangeText(p+w+text.value.slice(i,j)+w,i,j,'end');text.setSelectionRange(i+p.length+w.length,j+p.length+w.length);text.focus();modify();
  };
  if(pics)$('lib-files').onchange=e=>{added.push(...e.target.files);e.target.value='';modify();commit()};
  if($('lib-create-folder'))$('lib-create-folder').onclick=guard(async()=>{
   const name=$('lib-new-folder').value.trim();if(!name)throw Error('请填写收藏夹名称。');
   const f=folders().find(f=>f.title===name)||await write({kind:'folder',title:name});
   if(editor!==session)return;
   extraFolders.add(f.id);$('lib-new-folder').value='';$('lib-new-folder').placeholder='已加入 '+name;modify();
  });
  $('lib-save').onclick=guard(async()=>{if(!session.record.id)modify();await finish()});
  $('lib-fork').onclick=guard(async()=>{
   if(processing)return;
   const {id,revision,createdAt,updatedAt,...independent}=values();
   independent.attachments=(independent.attachments||[]).filter(id=>!removed.has(id));
   processing=true;clearTimeout(timer);dialog.querySelector('.lib-form').inert=true;
   try{session.record=await write(independent,added);session.dirty=false;error=null;processing=false;await finish()}
   finally{processing=false;dialog.querySelector('.lib-form').inert=false}
  });
  $('lib-drop-files').onclick=()=>{if(!processing){added.splice(0);modify();commit()}};
  $('lib-emergency').onclick=()=>DTHMistakeExports.download(JSON.stringify({format:'unsaved-text',warning:'仅文本与图片编号，图片请另存。',record:values()},null,2),'未保存笔记.json','application/json');
  $('lib-discard').onclick=()=>{if(!processing&&confirm('放弃尚未保存的修改？')){clearTimeout(timer);editor=null;dialog.close();guard(changed)()}};
  if(!old&&kind==='bookmark')$('lib-name').value=short(caption(anchor),50);
  showPreview();images();(isNote?text:$('lib-name')).focus({preventScroll:true});
 }
 async function historyOf(r){
  const history=await store.history(r.id);
  modal('版本历史',history.map((v,i)=>'<article><small>'+esc(displayDate(v.updatedAt))+(v.deleted?' · 已移至回收站':i?'':' · 当前版本')+'</small><h3>'+esc(v.title||names[v.kind])+'</h3>'+
   (v.anchor?'<small>'+esc(locationOf(v.anchor))+'</small><blockquote>'+E.excerpt(v.anchor,ctx)+'</blockquote>':'')+
   '<div>'+E.format(v.body,ctx)+'</div><p>'+esc([...(v.tags||[]),stateNames[v.state],settings().labels[v.color]].filter(Boolean).join(' · '))+'</p>'+
   '<div data-version-pics="'+i+'"></div>'+(i&&!v.deleted?button('恢复此版本','data-restore="'+i+'"'):'')+'</article>').join(''));
  dialog.oninput=null;
  for(const b of dialog.querySelectorAll('[data-restore]'))b.onclick=guard(async()=>{
   await write({...history[+b.dataset.restore],revision:r.revision,deleted:false});dialog.close();await changed('已将选定版本另存为新修订。');
  });
  for(const box of dialog.querySelectorAll('[data-version-pics]'))for(const id of history[+box.dataset.versionPics].attachments||[]){
   const img=document.createElement('img'),a=await E.picture(D.db,id);img.alt=a.name;img.src=a.src;box.append(img);
  }
 }
 function preferences(){
  const base=prefs(),cfg=settings();modal('标注偏好','<p>修改颜色的含义，已有划线会同步使用新名称。</p><div class="lib-grid">'+Object.entries(cfg.labels).map(([key,v])=>'<label class="pigment" '+shade(key)+'>'+esc(colors[key])+'<input data-shade="'+key+'" value="'+esc(v)+'" maxlength="12"></label>').join('')+
   '</div><label class="lib-check"><input type="checkbox" id="lib-hide" '+(cfg.hidden?'checked':'')+'>阅读时隐藏全部标注</label>'+button('保存设置','id="lib-settings-save"','primary'));
  dialog.oninput=null;
  $('lib-settings-save').onclick=guard(async()=>{
   for(const el of dialog.querySelectorAll('[data-shade]'))cfg.labels[el.dataset.shade]=el.value.trim();
   cfg.hidden=$('lib-hide').checked;await setPrefs(cfg,base);dialog.close();
  });
 }
function dataRows(marks,errors){
  const records=all(),folderMap=new Map(records.filter(r=>!r.deleted&&r.kind==='folder').map(r=>[r.id,r.title]));
  const cfg=settings(),rows=[];
  for(const r of records){
   if(!r.anchor||r.deleted!==(tab==='deleted'))continue;
   const match=A.resolve(r.anchor),a=match.anchor||r.anchor;
   const q=a.scope!=='section'?questions.get(a.id):null;
   const section=a.scope==='section'?sections.get(a.id):null;
   rows.push({id:r.id,type:r.kind,kind:names[r.kind],record:r,title:r.title||label(a)||names[r.kind],source:locationOf(a),
    chapterIds:q?.chapterIds||[section?.c.id],status:match.status,anchor:r.anchor,target:a,excerpt:r.anchor.quote,
    tags:r.tags||[],body:r.body||'',color:cfg.labels[r.color]||'',state:stateNames[r.state]||'',date:r.updatedAt,
    folders:(r.folders||[]).map(id=>folderMap.get(id)||'原收藏夹'),attachments:r.attachments,related:r.related||[],
    practice:q?[a.id]:related.get(a.id)||[]});
  }
  if(tab!=='deleted')for(const m of marks)for(const type of ['star','weak']){
   if(type==='star'?!m.starred:!m.weak)continue;
   const a=A.point(m.sectionId,m.id)||title(m.sectionId);
   rows.push({id:type+'-'+m.id,type,kind:names[type],title:m.title,anchor:a,target:a,source:locationOf(a),chapterIds:[m.chapterId],
    excerpt:'',body:type==='weak'?'相关练习 '+m.questionIds.length+' 题。'+(m.graded?'近期可判题中答错 '+m.errors+' 题。':m.questionIds.length?'暂无可判提交。':'暂无明确关联题。'):'',state:stateNames[m.state]||'',
    tags:[],folders:[],date:type==='star'?m.starredAt:m.stateAt,practice:m.questionIds});
  }
  if(tab==='review')for(const g of errors)if(g.wrongAttempts.length>=2){
   const q=g.questionSnapshot,a={scope:'question',id:g.currentQuestionId||q.id,quote:''};
   rows.push({id:'repeat-'+g.groupKey,type:'repeat',kind:names.repeat,title:q.title,source:q.number+' · '+g.questionVersion,anchor:a,target:a,
    chapterIds:g.chapterIds,excerpt:DTHMistakeExports.blockText(q.prompt),body:g.wrongAttempts.length+' 次错题记录'+(g.currentStatus!=='same'?'，请核对题目版本。':'。'),state:g.state==='review'?'待复习':'已掌握',
    date:g.lastWrongAt,tags:[],folders:[],practice:g.currentQuestionId?[g.currentQuestionId]:[],status:g.currentQuestionId?'exact':'missing'});
  }
  return rows;
 }
 function matches(r){
  const f=filter;
  if(tab==='orphan'?r.status!=='orphan':tab==='favorite'?!['favorite','star'].includes(r.type)&&!r.folders.length:
   !['all','review','deleted'].includes(tab)&&tab!==r.type)return false;
  if(f.types?.length&&!f.types.includes(r.type))return false;
  if(f.chapter&&!r.chapterIds.includes(f.chapter)||f.color&&r.record?.color!==f.color||f.folder&&!r.record?.folders?.includes(f.folder)||
   f.tag&&!r.tags.includes(f.tag)||f.start&&dateKey(r.date)<f.start||f.end&&dateKey(r.date)>f.end)return false;
  if(f.kind&&(f.kind==='open'?r.type!=='doubt'||r.record?.state==='resolved':r.type!==f.kind))return false;
  return !f.query||[r.title,r.source,r.body,r.excerpt,r.state,r.color,...r.tags,...r.folders].join('\n').toLowerCase().includes(f.query.toLowerCase());
 }
 function sorted(items){
  const order=new Map([...sections.keys()].map((k,i)=>[k,i]));
  const pos=r=>order.get(r.target.scope==='section'?r.target.id:questions.get(r.target.id)?.knowledgeIds?.[0]);
  return items.filter(matches).sort((a,b)=>filter.sort==='source'?pos(a)-pos(b)||String(a.target.path).localeCompare(String(b.target.path),'en',{numeric:true}):
   (filter.sort==='old'?1:-1)*String(a.date||'').localeCompare(String(b.date||'')));
 }
 function card(r){
  const {record:v,target:a}=r,del=v?.deleted,answer=a.scope==='answer';
  const badges=[r.color,r.state,...r.folders,...r.tags.map(t=>'#'+t)].filter(Boolean);
  const relatedLinks=(r.related||[]).map(route=>{
   const [type,id,s]=route.split('/');
   if(type==='question'&&questions.has(id))return ctx.link('question/'+id,questions.get(id).title);
   if(type==='chapter'&&sections.has(s))return ctx.link(routeOf(title(s)),label(title(s)));
   return '<small>旧关联待核对 · '+esc(route)+'</small>';
  }).join(' ');
  const quote=r.excerpt?'<blockquote>'+(r.anchor.quote?E.excerpt(r.anchor,ctx):esc(r.excerpt))+'</blockquote>':'';
  const where=(sourceOf(a)||[]).map(ref=>ref.locator).join(' · ');
  return '<article class="lib-entry" data-entry="'+esc(r.id)+'" '+shade(v?.color)+'><div class="lib-row"><b>'+esc(r.kind)+'</b><small>'+esc(r.source)+'</small><time>'+esc(displayDate(r.date))+'</time></div><h2>'+esc(r.title)+'</h2>'+
   (r.status==='orphan'?'<strong class="lib-alert">待定位 · 保留原摘录，未自动挂到新正文</strong>':r.status==='moved'?'<small>已匹配新位置 · 请核对原文</small>':'')+
   (answer&&quote?'<details><summary>显示解析摘录</summary>'+quote+'</details>':quote)+
   (r.body?'<div class="lib-content">'+E.format(r.body,ctx)+'</div>':'')+
   (v?.attachments?.length?'<details class="lib-images"><summary>'+v.attachments.length+' 张笔记图片</summary></details>':'')+
   (badges.length?'<div class="lib-badges">'+badges.map(b=>'<span>'+esc(b)+'</span>').join('')+'</div>':'')+
   '<div class="lib-row">'+(del?button('恢复','data-act="undelete"','primary'):
    (r.status==='orphan'?'':r.status==='missing'?ctx.link('mistakes','查看旧题'):button(answer?'查看解析原文':'回到原文','data-act="jump"','primary'))+
    (v&&r.status!=='orphan'?button('回忆卡','data-act="recall"'):'')+
    (!v&&['star','weak'].includes(r.type)&&r.status!=='orphan'?ctx.link('recall/'+sections.get(a.id).c.id+'/'+a.id,'主动回忆'):'')+
    (v?button('编辑','data-act="edit"'):'')+(r.type==='doubt'?button(v.state==='resolved'?'重新打开':'标为已解决','data-act="resolve"'):'')+
    (v&&['moved','orphan'].includes(r.status)?button('重新定位','data-act="bind"'):'')+
    (r.practice.length&&r.status!=='orphan'?ctx.link('question/'+r.practice[0],'做关联题'):'') )+
   (v?button('历史版本','data-act="history"'):'')+
   (v&&!del?button('移入回收站','data-act="delete"'):'')+'</div>'+
   (where||relatedLinks||r.practice.length>1||v?'<details><summary>位置与关联</summary><small>'+esc([v?.anchor?.version?'摘录版本 '+v.anchor.version:'',where].filter(Boolean).join(' · '))+'</small><div class="lib-row">'+relatedLinks+
   r.practice.map(id=>ctx.link('question/'+id,questions.get(id)?.title||id)).join('')+(v&&!del&&r.status!=='orphan'?button('手动改位置','data-act="bind"'):'')+'</div></details>':'')+'</article>';
 }
 async function render(next){
  const token=++epoch;
  next=Object.hasOwn(tabs,next)?next:tab;
  if(tab!==next){filter={};page=1}tab=next;
  main.innerHTML='<div id="library"><div class="lib-top lib-row"><h1>我的知识库</h1>'+button('标注偏好','id="lib-settings"')+ctx.link('backup','完整备份')+'</div>'+
   '<p class="lib-help">选中一段文字或点按正文、公式和图表即可标注。记录留在此浏览器，换入口前请备份。</p>'+
   '<div class="lib-row lib-tabs">'+Object.entries(tabs).map(([k,v])=>button(v,'data-library-tab="'+k+'" aria-pressed="'+(tab===k)+'"')).join('')+'</div><div id="lib-panel"></div></div>';
  const host=$('lib-panel'),strip=main.querySelector('.lib-tabs'),selected=strip.querySelector('[aria-pressed=true]');
  strip.scrollLeft=Math.max(0,selected.offsetLeft-strip.offsetLeft-strip.clientWidth/2+selected.clientWidth/2);
  $('lib-settings').onclick=guard(preferences);
  for(const b of main.querySelectorAll('[data-library-tab]'))b.onclick=()=>go('library/'+b.dataset.libraryTab,false,{atStart:true});
  if(next==='mastery')return DTHMastery.mount(host,ctx);
  const marks=await DTHMastery.rows(ctx);
  const errors=next==='review'&&D.db?await DTHMistakes.collect(course,await D.db.list('attempts'),await D.db.list('events')):[];
  if(!host.isConnected||token!==epoch)return;
  const rows=dataRows(marks,errors);
  const count=rows.filter(r=>r.status==='orphan').length;
  main.querySelector('[data-library-tab="orphan"]').textContent='待定位'+(count?' '+count:'');
  const select=(k,l,ops)=>'<select aria-label="'+l+'" data-filter="'+k+'">'+item('',l,filter[k])+options(ops,filter[k])+'</select>';
  const tags=[...new Set(rows.flatMap(r=>r.tags))],folderItems=folders();
  const formats={html:'离线 HTML',md:'Markdown',json:'清单 JSON',csv:'CSV 表格',print:'打印'};
  const mode=next==='review',kindOpts={...names,open:'未解决疑问'};delete kindOpts.folder;if(!mode)delete kindOpts.repeat;
  host.innerHTML=(!store?'<p class="lib-alert">当前无法读取个人知识库，请检查本地存储。</p>':'')+
   (mode?'<p>按条件生成临时清单。反复错题指同一题目版本至少两次错题记录，含手动标记。筛选和移出清单不会改动原记录。</p>':'')+
   (next==='favorite'?'<div class="lib-row">'+button('新建收藏夹','data-folder=""')+folderItems.map(f=>button('重命名 · '+f.title,'data-folder="'+f.id+'"')).join('')+'</div>':'')+
   '<div class="lib-row lib-filter"><input type="search" id="lib-query" aria-label="搜索知识库" placeholder="搜索摘录、笔记或标签" data-filter="query" value="'+esc(filter.query)+'">'+
   select('chapter','全部章节',Object.fromEntries(course.chapters.map(c=>[c.id,c.title])))+
   (mode||next==='all'?select('kind','全部类别',kindOpts):next==='doubt'?select('kind','所有疑问',{open:'未解决疑问'}):'')+
   select('sort','最近更新',{old:'最早更新',source:'教材顺序'})+button('重置','id="lib-reset"')+'</div>'+
   '<details '+(mode||filter.folder||filter.tag||filter.color||filter.start||filter.end?'open':'')+'><summary>颜色、标签、收藏夹与时间</summary><div class="lib-row lib-filter">'+
   select('color','全部颜色',settings().labels)+select('tag','全部标签',Object.fromEntries(tags.map(t=>[t,t])))+select('folder','全部收藏夹',Object.fromEntries(folderItems.map(f=>[f.id,f.title])))+
   '<label>从<input type="date" data-filter="start" value="'+esc(filter.start)+'"></label><label>至<input type="date" data-filter="end" value="'+esc(filter.end)+'"></label></div></details>'+
   (mode?'<details><summary>组合复习类别</summary><div class="lib-row">'+Object.entries(names).filter(([k])=>k!=='folder').map(([k,t])=>'<label class="lib-check"><input type="checkbox" data-include="'+k+'" '+(filter.types?.includes(k)?'checked':'')+'>'+t+'</label>').join('')+'<small>勾选多项取并集，其他筛选条件仍然生效。</small></div></details>':'')+
   '<div class="lib-row lib-actions"><strong id="lib-count" role="status"></strong><details><summary>导出当前清单</summary><small>仅导出筛选结果，含已标注的解析原文、个人摘录与笔记图片。CSV 仅记录图片数量。请妥善保管。</small><div class="lib-row">'+Object.entries(formats).map(([k,v])=>button(v,'data-list-export="'+k+'"')).join('')+'</div></details></div><div id="lib-list"></div>';
  let shown=[],removed=new Set();
  function draw(){
   shown=sorted(rows).filter(r=>!removed.has(r.id));const pages=Math.ceil(shown.length/12)||1;
   page=Math.min(page,pages);
   $('lib-count').textContent=shown.length+' 条记录'+(removed.size?' · 已移出 '+removed.size+' 条':'');
   $('lib-list').innerHTML=shown.length?shown.slice((page-1)*12,page*12).map(card).join('')+(pages>1?'<div class="lib-row">'+button('上一页','data-page="-1" '+(page===1?'disabled':''))+'第 '+page+' / '+pages+' 页'+button('下一页','data-page="1" '+(page===pages?'disabled':''))+'</div>':''):
    '<div class="lib-empty"><h2>'+(rows.length?'当前筛选下没有记录':'从读到的一句话开始')+'</h2><p>阅读时选中文字，点“写笔记”或选一个颜色。'+(sections.size?ctx.link(routeOf(title(sections.keys().next().value)),'打开第一节'):'')+'</p></div>';
   for(const el of host.querySelectorAll('.lib-entry')){
    if(mode)el.querySelector('.lib-row').insertAdjacentHTML('beforeend',button('移出清单','data-act="remove"'));
    const images=el.querySelector('.lib-images');if(images)images.ontoggle=guard(async()=>{
     if(!images.open||images.dataset.loaded)return;images.dataset.loaded='1';
     for(const id of fresh(el.dataset.entry).attachments){const a=await E.picture(D.db,id),im=document.createElement('img');im.src=a.src;im.alt=a.name;images.append(im)}
    });
   }
  }
  host.oninput=e=>{
   const k=e.target.dataset.filter;
   if(e.target.dataset.include){
    filter.types=Array.from(host.querySelectorAll('[data-include]:checked'),b=>b.dataset.include);
    host.querySelector('[data-filter=kind]').value=filter.kind='';page=1;draw();
   }else if(k){
    if(k==='kind'){filter.types=[];for(const box of host.querySelectorAll('[data-include]'))box.checked=false}
    filter[k]=e.target.value;page=1;draw();
   }
  };
  host.onclick=guard(async e=>{
   const b=e.target.closest('button');if(!b)return;
   const d=b.dataset;
   if(b.id==='lib-reset'){filter={};page=1;return render(tab)}
   if('folder'in d){
    const f=d.folder?fresh(d.folder):null,name=prompt('收藏夹名称',f?.title||'')?.trim();
    if(name){if(folders().some(x=>x.title===name&&x.id!==f?.id))throw Error('已有同名收藏夹。');await write({...f,kind:'folder',title:name});await changed()}return;
   }
   if(d.listExport){
    if(!shown.length)throw Error('当前清单为空。');
    await E.send(d.listExport,shown,ctx);return;
   }
   if(d.page){page+=+d.page;draw();$('lib-count').scrollIntoView({block:'center'});return}
   if(!d.act)return;
   const r=shown.find(x=>x.id===b.closest('[data-entry]').dataset.entry),v=r.record;
   switch(d.act){
    case 'recall':return go('recall/personal/'+v.id,false,{atStart:true});
    case 'edit':return edit(v);
    case 'jump':return jump(r.anchor);
    case 'history':return historyOf(v);
    case 'bind':return binding(v);
    case 'remove':removed.add(r.id);return draw();
    case 'resolve':await write({...v,state:v.state==='resolved'?'open':'resolved'});break;
    case 'delete':case 'undelete':await write({...v,deleted:d.act==='delete'});break;
   }
   await changed();
  });
  draw();
 }
 // Normalize for lookup only. Preserve displayed TeX, case and source
 // offsets. Search never evaluates expressions or infers equivalence.
 const notation={cdot:'·',times:'×',le:'≤',leq:'≤',ge:'≥',geq:'≥',ne:'≠',neq:'≠',pm:'±',infty:'∞',
  alpha:'α',beta:'β',gamma:'γ',theta:'θ',mu:'μ',pi:'π',lambda:'λ',sigma:'σ',rho:'ρ',Delta:'Δ',sum:'∑'};
 function lookup(s){
  return s.normalize('NFKC').replace(/\\([a-zA-Z]+)/g,(m,k)=>Object.hasOwn(notation,k)?notation[k]:m)
   .replace(/[−﹣]/g,'-').replace(/⋅/g,'·').replace(/\s+/gu,'').toLowerCase();
 }
 let searchRun=0;
 function setupSearch(){
  const input=$('search');input.placeholder='搜索正文、题目和笔记';
  input.oninput=()=>refreshSearch();
  main.addEventListener('toggle',e=>{
   if(input.value&&e.target.matches?.('.coach-path,.explain,.deep-guide'))refreshSearch();
  },true);
 }
 function refreshSearch(){
  const input=$('search'),out=$('search-results'),term=input.value.trim().toLowerCase(),n=++searchRun;
  out.replaceChildren();if(!term)return;
  const needle=lookup(input.value.trim());if(!needle)return;
  if(!catalog){
   function visibleText(value){
    if(typeof value==='string')return value;
    if(!value||typeof value!=='object')return '';
    return Object.entries(value).filter(([k])=>!['id','kind','type','origin','data','sha256','path','answer','grading','correct','solution'].includes(k)).map(([,v])=>visibleText(v)).filter(Boolean).join(' ');
   }
   catalog=[];
   for(const [sid,{s}] of sections){
    catalog.push({type:'小节',text:s.title,anchor:title(sid)});
    for(const p of s.knowledgePoints||course.studyPoints?.[sid]||[]){
     const aliases=course.pointLocations?.[p.id]?.aliases;
     catalog.push({type:'知识点',text:[p.title,...(Array.isArray(aliases)?aliases:[])].join(' · '),anchor:()=>A.point(sid,p.id)||title(sid)});
    }
   }
   for(const q of course.questions)catalog.push({type:'题目',text:[q.number,q.title,...q.parts.flatMap(p=>[p.label,...p.fields.map(f=>f.label)])].join(' '),anchor:{scope:'question',id:q.id,quote:''}});
   for(const r of A.searchIndex()){
    const t=sections.get(r.id)?.s.teaching;
    if(t&&['story','lab','experiment'].includes(r.type))r.text=visibleText(t[r.type])||r.text;
    const type=r.scope==='question'?'题目':['math','matrix'].includes(r.type)?'公式':r.path.startsWith('deep.coach.')?'条件对比':r.path.startsWith('deep.')?'分层讲解':
      r.type==='table'?'表格':['story','experiment','lab','image','diagram'].includes(r.type)?'图解':'正文';
    catalog.push({type,text:r.text,anchor:r.anchor,extra:r.formulas?.map(f=>f.tex).join(' ')});
   }
  }
  const matches=[];
  function hit(item){
   const key=item.normalized??=lookup(item.text);
   if(key.includes(needle)||item.extra&&(item.normalizedMath??=lookup(item.extra)).includes(needle))matches.push(item);
  }
  function anchorOf(r){return typeof r.anchor==='function'?r.anchor():r.anchor}
  function snippet(r,a){
   const {type,text}=r,i=text.toLowerCase().indexOf(term);
   if(guardedTarget(a))return '推理与适用范围 · 前往本节后展开';
   if(type==='公式')return E.excerpt(a,ctx);
   if(i<0){
    // A normalized match or inline formula may not have a literal offset.
    if(a.inlineMath&&r.extra&&r.normalizedMath?.includes(needle))return E.excerpt(a,ctx);
    return esc(short(text,64));
   }
   return (i>16?'…':'')+esc(text.slice(Math.max(i-16,0),i))+'<mark>'+esc(text.slice(i,i+term.length))+'</mark>'+esc(text.slice(i+term.length,i+term.length+30))+(text.length>i+term.length+30?'…':'');
  }
  for(const r of catalog)hit(r);
  for(const r of live())if(r.anchor)hit({type:names[r.kind],text:[r.title,r.body,...(r.tags||[]),r.anchor.scope==='answer'?'':r.anchor.quote].join(' '),anchor:r.anchor,row:r});
  out.innerHTML='<div class="lib-row"><select aria-label="搜索范围">'+options({'':'全部结果',...Object.fromEntries([...new Set(matches.map(x=>x.type))].map(t=>[t,t]))})+'</select><small role="status"></small></div><div id="lib-found"></div>';
  const select=out.querySelector('select');let start=0,shown=[];
  function show(){
   shown=matches.filter(x=>!select.value||x.type===select.value);
   out.querySelector('small').textContent=shown.length+' 项';
   $('lib-found').innerHTML=shown.slice(start,start+15).map((r,i)=>{
    const a=anchorOf(r);
    return '<a data-hit="'+(start+i)+'" href="#'+esc(r.row?'library/'+r.row.kind:routeOf(a))+'"><small>'+esc(r.type+' · '+short(label(a),22))+'</small><span>'+snippet(r,a)+'</span></a>';
   }).join('')+
    (start?button('上一页','data-step="-15"'):'')+(shown.length>start+15?button('下一页','data-step="15"'):'');
  }
  select.onchange=()=>{start=0;show()};show();
  out.onclick=e=>{
   const b=e.target.closest('[data-hit],[data-step]');if(!b||n!==searchRun)return;
   e.preventDefault();e.stopPropagation();
   if(b.dataset.step){start+=+b.dataset.step;show();select.scrollIntoView({block:'center'});return}
   const hit=shown[+b.dataset.hit];
   if(hit.row){
    const r=hit.row;guard(async()=>{await go('library/'+r.kind);const v=fresh(r.id);if(v&&!v.deleted)edit(v)})();
   }else guard(jump)(anchorOf(hit),true);
  };
 }
 return {setup,boot,mount,render,reload,flush,revealPoint,followPoint,recallSources:()=>live().filter(r=>r.anchor),unresolved:()=>live().filter(r=>r.anchor&&A.resolve(r.anchor).status==='orphan').length,dirty:()=>!!editor?.dirty,jump};
})();
