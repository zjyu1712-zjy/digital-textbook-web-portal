/* Views on the same book. A reading position or a correct answer is not a mastery mark. */
window.DTHStudy=(()=>{
 'use strict';
 const labels={unread:'未学习',read:'已阅读',mastered:'已掌握',practice:'还需巩固',unclear:'没看懂'};
 const modes={full:'完整学习',focus:'专注学习',recap:'快速复习',recall:'主动回忆'};
 const states=new Map(),sections=new Map(),questions=new Map(),order=[];
 const defaults=()=>({state:'unread',starred:false});
 let ctx,main,D,esc,link,course,markerQueue=Promise.resolve(),resume,returnRoute,modeOrigin,reviewOrigin,refreshToken=0;
 const view=()=>document.body.dataset.view;
 const current=()=>ctx.route();
 const routeFor=(sid,mode='chapter')=>mode+'/'+sections.get(sid).c.id+'/'+sid;
 const selector='.lesson[data-section-id],.recap-item[data-section-id]';
 const visible=el=>el.getClientRects().length>0;
 function setup(context){
  ctx=context;({main,D,esc,link,course}=ctx);
  for(const c of course.chapters)for(const s of c.sections){
   sections.set(s.id,{c,s,index:order.length});order.push(s.id);questions.set(s.id,[]);
  }
  for(const q of course.questions)for(const id of q.knowledgeIds||[])questions.get(id)?.push(q);
  if(order.length){
   const nav=document.getElementById('nav');
   nav.firstElementChild.insertAdjacentHTML('afterend','<a href="#recap"><svg class="ri" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 5h8l1 2 1-2h8v14h-8l-1 1-1-1H3zM12 7v13M6 10h3m-3 4h3m6-4h3m-3 4h3"/></svg>快速复习</a>');
  }
  if(order.length)document.querySelector('#nav a[href="#recap"]').insertAdjacentHTML('afterend','<a href="#recall"><svg class="ri" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 10a8 8 0 1 1 12 7v2H8v-2a8 8 0 0 1-4-7ZM9 22h6M9 10l2 2 4-5"/></svg>主动回忆</a>');
  const measure=()=>document.documentElement.style.setProperty('--reading-top',Math.ceil(document.querySelector('header').getBoundingClientRect().height)+'px');
  measure();new ResizeObserver(measure).observe(document.querySelector('header'));
  main.addEventListener('click',onClick);
  document.addEventListener('keydown',e=>{
   if(view()!=='focus'||e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.repeat||
    document.body.classList.contains('nav-open')||document.querySelector('dialog[open]')||
    e.target.closest('textarea,input,select,button,summary,a,[role=slider],[contenteditable=true]'))return;
   const target=({'ArrowRight':'#focus-next','ArrowLeft':'#focus-prev',Escape:'[data-mode="full"]'})[e.key];
   if(target){e.preventDefault();main.querySelector(target)?.click()}
  });
 }
 async function reload(){
  const token=++refreshToken;
  if(!D.db)return;
  const [records,last,position]=await Promise.all([D.db.list('progress'),D.db.get('settings','study:last'),D.db.get('settings','position')]);
  if(token!==refreshToken)return;
  states.clear();
  resume=[last,position].find(r=>isReadingRoute(r?.route)&&Number.isFinite(r.y));
  for(const [id,v] of DTHMastery.states(course,records))if(sections.has(id))states.set(id,v);
  updateMarks();
 }
 function marks(id){
  if(!sections.has(id))return '';
  const v=states.get(id)||defaults();
  const button=(attrs,label,pressed)=>'<button type="button" '+attrs+' aria-pressed="'+pressed+'"'+(ctx.canWrite()?'':' disabled')+'>'+label+'</button>';
  return '<div class="knowledge" data-knowledge="'+esc(id)+'" role="group" aria-label="标记 '+esc(sections.get(id).s.title)+'">'+
   '<span class="knowledge-label">我的标记</span><div class="mark-options">'+Object.entries(labels).map(([key,label])=>button('data-mark="'+key+'"',label,v.state===key)).join('')+'</div>'+
   button('data-star',v.starred?'★ 已收藏':'☆ 收藏',v.starred)+'<small role="status">'+(ctx.canWrite()?'':'只读 · 标记不会保存')+'</small></div>';
 }
 function updateMarks(){
  window.DTHDeepReading?.syncMarks(states);
  for(const box of main.querySelectorAll('.knowledge[data-knowledge]')){
   const v=states.get(box.dataset.knowledge)||defaults();
   for(const el of box.querySelectorAll('button')){
    el.disabled=!ctx.canWrite();
    el.setAttribute('aria-pressed',String(el.hasAttribute('data-star')?v.starred:v.state===el.dataset.mark));
    if(el.hasAttribute('data-star'))el.textContent=v.starred?'★ 已收藏':'☆ 收藏';
   }
   if(!ctx.canWrite())box.querySelector('small').textContent='只读 · 标记不会保存';
  }
  if(view()==='recap')DTHRecap.refresh(states);
 }
 function change(button){
  const box=button.closest('.knowledge'),id=box?.dataset.knowledge;
  if(!sections.has(id)||!ctx.canWrite())return;
  const prop=button.hasAttribute('data-star')?'starred':'state';
  const status=box.querySelector('small');
  status.textContent='保存中…';D.pending++;
  markerQueue=markerQueue.then(async()=>{
   try{
    const v=states.get(id)||defaults();
    const value=prop==='state'?button.dataset.mark:!v.starred;
    const row=await D.db.knowledge(id,prop,value,v[prop+'At']);
    const next=states.get(id)||defaults();next[prop]=row.value;next[prop+'At']=row.at;states.set(id,next);
    updateMarks();status.textContent='已保存';
    if(view()==='recap')await ctx.savePosition();
   }catch(e){status.textContent='保存失败';ctx.notice('标记未保存。'+e.message)}
   finally{D.pending--}
  });
 }
 function tools(mode){
  return '<div class="study-tools" role="group" aria-label="学习方式">'+Object.entries(modes).map(([key,name])=>
   '<button type="button" aria-pressed="'+(mode===key)+'" data-mode="'+key+'">'+name+'</button>').join('')+'</div>';
 }
 function lesson(s){
  const qs=questions.get(s.id)||[];
  return '<section class="lesson" id="'+esc(s.id)+'" data-section-id="'+esc(s.id)+'"><h2>'+esc(s.title)+'</h2>'+
   ctx.readLesson(s)+ctx.source(s.sourceRefs)+marks(s.id)+'<div class="related">'+qs.map(q=>link('question/'+q.id,q.number+' · '+q.title)).join('')+'</div></section>';
 }
 function focus(cid,sid){
  const item=sections.get(sid);
  if(!item||item.c.id!==cid)throw Error('当前教材没有这一节。请从目录选择其他内容。');
  const {c,s,index}=item,i=c.sections.indexOf(s)+1;
  const next=(n,id,label)=>order[n]?link(routeFor(order[n],'focus'),label,'id="focus-'+id+'" title="'+esc(sections.get(order[n]).s.title)+'"'):'<span></span>';
  const warning=c.pending?'<p class="warning">待补材料 · '+esc(c.pending.reason)+'</p>':'';
  const unit=course.preparation?.units.find(u=>u.sectionIds.includes(sid));
  main.innerHTML=tools('focus')+'<div class="focus-heading"><h1>'+esc(c.title)+'</h1><span>第 '+i+' / '+c.sections.length+' 节</span></div>'+
   '<progress class="focus-progress" aria-label="本章所在小节" value="'+i+'" max="'+c.sections.length+'"></progress>'+warning+
   (window.DTHQuality?.navStatus(course,c.id)==='可学习'?'':window.DTHQuality?.chapter(course,c.id)||'')+lesson(s)+
   '<div class="focus-pager">'+next(index-1,'prev','← 上一节')+(unit?link('prep-unit/'+unit.id,'返回学习单元'):link('chapter/'+c.id,'本章目录'))+next(index+1,'next','下一节 →')+'</div>'+
   '<p class="focus-hint">← → 切换小节　·　Esc 返回完整学习</p>';
 }
 function recap(cid,sid){
  main.innerHTML=tools('recap')+'<h1 class="recap-heading">快速复习</h1>'+DTHRecap.render({...ctx,states,chapterId:cid,sectionId:sid});
  DTHRecap.mount(main);
 }
 function attach(){
  if(view()==='prep-unit'){
   const unit=course.preparation.units.find(u=>u.id===current().split('/')[1]);
   if(unit?.sectionIds.length){
    main.insertAdjacentHTML('afterbegin',tools('full'));
    main.querySelectorAll('.prep-lesson').forEach((box,i)=>{
     const sid=unit.sectionIds[i];box.dataset.sectionId=sid;box.insertAdjacentHTML('beforeend',marks(sid));
    });
   }
  }
  if(view()==='focus'||view()==='recap'){
   const hash=view()==='recap'?'#recap':'#chapter/'+current().split('/')[1];
   for(const a of document.querySelectorAll('#nav a'))if(a.hash===hash)a.setAttribute('aria-current','page');
  }
 }
 function onClick(e){
  const el=e.target.closest('button');
  if(!el)return;
  if(el.closest('.knowledge'))return change(el);
  if(el.id==='study-continue'){
   if(isReadingRoute(resume?.route))ctx.go(resume.route,false,{resume:true,position:resume});
   else if(order.length)ctx.go(routeFor(order[0],'focus'));
   return;
  }
  const mode=el.dataset.mode;if(!mode||el.getAttribute('aria-pressed')==='true')return;
  const a=capture(),sid=main.querySelector('.study-tools')?.dataset.currentSid||a.sid||a.recap?.chapter&&course.chapters.find(c=>c.id===a.recap.chapter)?.sections[0]?.id||
    reviewOrigin?.sid||current().split('/')[2]||order[0];
  if(!sections.has(sid))return;
  if(mode==='recall'){ctx.go(routeFor(sid,'recall'),false,{atStart:true});return}
  if(['recall','predict'].includes(view())){ctx.go(routeFor(sid,mode==='full'?'chapter':mode),false,{atStart:true});return}
  if(view()==='prep-unit')modeOrigin=current();
  const unit=modeOrigin?.startsWith('prep-unit/')&&course.preparation?.units.find(u=>u.id===modeOrigin.split('/')[1]&&u.sectionIds.includes(sid));
  const next=mode==='full'&&unit?modeOrigin:routeFor(sid,mode==='full'?'chapter':mode);
  const anchor=view()==='recap'?(reviewOrigin?.sid===sid?reviewOrigin:null):mode==='recap'?null:a;
  ctx.go(next,false,{anchor,atStart:true,reviewOrigin:mode==='recap'?a:null});
 }
 function isReadingRoute(route){
  if(typeof route!=='string')return false;
  const [type,id,target,...extra]=route.split('/');
  if(type==='recall'&&extra.length){
   if(!id||!target)return false;
   if(extra.at(-1)==='!new')extra.pop();
   if(!extra.length)return id==='personal'?/^[a-f\d-]{36}$/.test(target):sections.get(target)?.c.id===id;
   if(sections.get(target)?.c.id!==id)return false;
   const items=course.recallItems||[],point=extra.shift();
   let child=items.find(item=>item.sectionId===target&&item.id===point);
   if(!child||extra.length&&(extra.shift()!=='!from'||!extra.length))return false;
   for(const ancestor of extra){
    child=items.find(item=>item.id===ancestor&&item.prerequisites?.includes(child.id));
    if(!child)return false;
   }
   return true;
  }
  if(extra.length||id===''||target==='')return false;
  if(type==='question')return !target&&course.questions.some(q=>q.id===id);
  if(type==='prep-unit')return !target&&!!course.preparation?.units.some(u=>u.id===id);
  if(type==='recall'&&!id)return !!order.length;
  if(type==='recall'&&id==='personal')return true;
  if(type==='recall'||type==='predict')return !!target&&sections.get(target)?.c.id===id;
  if(type==='recap'&&!id)return !!order.length;
  return ['chapter','focus','recap'].includes(type)&&course.chapters.some(c=>c.id===id&&c.sections.length&&
    (!target?type!=='focus':c.sections.some(s=>s.id===target)));
 }
 function remember(record){if(isReadingRoute(record.route))resume=record}
 function humanTitle(){
  if(!isReadingRoute(resume?.route))return sections.get(order[0])?.s.title||'';
  const [type,id,sid]=resume.route.split('/');
  if(type==='recall'||type==='predict')return type==='predict'?'预测与验证':'主动回忆';
  if(type==='recap'){
   const title=sections.get(resume.anchor?.sid)?.s.title||course.chapters.find(c=>c.id===resume.anchor?.recap?.chapter)?.title;
   return title?'快速复习 · '+title:'快速复习';
  }
  if(type==='question')return course.questions.find(q=>q.id===id)?.title;
  if(type==='prep-unit')return course.preparation.units.find(u=>u.id===id)?.title;
  return sections.get(resume.anchor?.sid||sid)?.s.title||course.chapters.find(c=>c.id===id)?.title;
 }
 function reviewList(list){
  return list.map(id=>link(routeFor(id),sections.get(id).s.title)).join('');
 }
 async function home(seq){
  if(!order.length)return;
  const ids=state=>order.filter(id=>states.get(id)?.state===state);
  const mastered=ids('mastered'),weak=ids('unclear'),practice=ids('practice'),stars=order.filter(id=>states.get(id)?.starred);
  const read=mastered.length+weak.length+practice.length+ids('read').length;
  const data=D.db?await D.db.notebookData():{attempts:[],events:[]};
  const [groups,drafts]=await Promise.all([DTHMistakes.collect(course,data.attempts,data.events),D.db?D.db.list('drafts'):[]]);
  if(!ctx.isCurrent(seq))return;
  const wrong=groups.filter(g=>g.state==='review').length;
  const unsubmitted=new Set(drafts.filter(x=>!x.submittedAt).map(x=>x.questionId));
  const pending=course.questions.filter(q=>unsubmitted.has(q.id));
  const number=(k,n)=>'<b data-count="'+k+'"'+(n===0?' data-zero':'')+'>'+n+'</b>';
  const more=(k,n,title,items)=>n?'<details><summary>'+title+' '+number(k,n)+'</summary>'+items+'</details>':
   '<span>'+title+' '+number(k,0)+'</span>';
  const started=isReadingRoute(resume?.route);
  const first=sections.get(order[0]);
  const intro=started?'上次学到':first.c.title;
  const hero='<div class="study-lead"><div><div class="study-kicker">'+esc(intro)+'</div><h2>'+esc(humanTitle())+'</h2>'+
   '<div class="study-actions"><button id="study-continue">'+(started?'继续学习':'开始专注学习')+' <span aria-hidden="true">→</span></button>'+link('recap','快速复习')+link('recall','主动回忆')+'</div></div>'+
   '<svg class="study-illustration" aria-hidden="true" viewBox="0 0 190 133" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round">'+
   '<circle cx="117" cy="42" r="28" fill="var(--warm)" stroke="none" opacity=".84"/><path d="M22 49Q50 25 91 45M105 48Q145 30 174 45L173 98" stroke-dasharray="2 5"/>'+
   '<path d="M13 54Q57 48 93 70Q130 46 176 51L180 110Q139 103 93 123Q58 102 11 109Z" fill="currentColor" stroke-width="3"/>'+
   '<path d="M18 48Q55 43 93 65Q137 40 172 45L174 103Q129 100 93 117Q60 100 16 103Z" fill="var(--paper)" stroke-width="2"/>'+
   '<path d="M27 33Q69 34 93 61Q120 34 162 29V92Q118 97 93 115Q67 92 27 94Z" fill="var(--card)" stroke-width="2"/>'+
   '<path d="M93 61V115M40 50Q57 51 77 64M40 61Q60 63 77 75M40 72Q56 74 65 80M110 63Q127 49 148 47M110 74Q127 60 148 58M110 85Q120 77 133 74" stroke-width="2"/>'+
   '<path d="M134 37V69L141 60L149 63V32Z" fill="var(--warm)" stroke="none"/><path d="M44 12v10M39 17h10m121 0v10m-5-5h10M8 28v5m-2.5-2.5h5" stroke-width="2"/></svg></div>';
  const prep=main.querySelector('#prep-home');
  const html='<section id="study-home" aria-label="个人学习进度">'+(prep?'<div class="prep-study-links">'+link('recap','快速复习')+link('recall','主动回忆')+(started?'<button id="study-continue">回到上次位置</button>':'')+'</div>':hero)+
   '<div class="study-read"><span>已阅读 '+number('read',read)+' / '+order.length+' 节</span><progress aria-label="已标记阅读的小节数" max="'+order.length+'" value="'+read+'"></progress><span>已掌握 '+number('mastered',mastered.length)+'</span></div>'+
   '<div class="study-lists">'+more('practice',practice.length,'需巩固',reviewList(practice))+more('unclear',weak.length,'没看懂',reviewList(weak))+
   more('starred',stars.length,'收藏',reviewList(stars))+more('drafts',pending.length,'未提交',pending.map(q=>link('question/'+q.id,q.title)).join(''))+
   link('mistakes','待复习错题 '+wrong)+'</div><small>阅读和掌握由你标记，浏览和答题不会自动计入。</small></section>';
  if(prep)prep.querySelector('.prep-start').insertAdjacentHTML('afterend',html);
  else{
   const grid=main.querySelector('.chapter-grid');
   grid.insertAdjacentHTML('beforebegin',html+'<h2 class="study-directory">章节目录</h2>');
   for(const [i,card] of Array.from(grid.querySelectorAll('.chapter-card')).entries()){
    const ch=course.chapters[i];
    if(ch.sections.length)card.insertAdjacentHTML('beforeend','<span class="study-chapter-mark">已阅读 '+ch.sections.filter(s=>states.has(s.id)&&states.get(s.id).state!=='unread').length+' / '+ch.sections.length+' 节</span>');
   }
  }
 }

 // A stable section, its block and the block's position relative to the reading edge.
 // Never persist DOM text or accept selectors from an imported backup.
 const nodes=el=>[...el.querySelectorAll(':scope>h2,:scope>.tutorial>*:not(.coach-first), :scope>.lesson-body>*, :scope>.reflect,:scope>.source,:scope>.knowledge,:scope>.related')];
 const edge=()=>Math.ceil(document.querySelector('header').getBoundingClientRect().height+(main.querySelector('.study-tools')?.getBoundingClientRect().height||0))+12;
 function capture(){
  const recap=view()==='recap'?DTHRecap.snapshot?.():undefined;
  const y=scrollY,top=edge(),items=[...main.querySelectorAll(selector)].filter(visible);
  // A short last section cannot always be scrolled to the top. At the
  // document boundary keep its explicit heading as the active destination.
  const target=current().split('/')[2];
  const nearEnd=y+innerHeight>=document.documentElement.scrollHeight-2;
  const pinned=nearEnd&&items.find(el=>el.dataset.sectionId===target&&
   el.getBoundingClientRect().top>=top-14&&el.getBoundingClientRect().top<innerHeight-36);
  const box=pinned||items.find(el=>el.getBoundingClientRect().bottom>top)||items.at(-1);
  const sid=box?.dataset.sectionId;
  if(!box)return {y,recap};
  const blocks=nodes(box);
  const index=blocks.findIndex(el=>visible(el)&&el.getBoundingClientRect().bottom>top+.5);
  const el=blocks[index]||box;
  const rect=el.getBoundingClientRect();
  return {y,recap,sid,index,offset:rect.top-top,start:y<2,view:view(),height:rect.height,
   part:el.parentElement?.classList.contains('lesson-body')?'body':'other',
   block:[...(el.parentElement?.children||[])].indexOf(el)};
 }
 function restore(a){
  if(!a||!Number.isFinite(a.y))return false;
  if(view()==='recap'&&a.recap)DTHRecap.restore?.(a.recap);
  if(a.start){
   if(a.sid&&a.view==='focus'&&['chapter','prep-unit'].includes(view()))aim(a.sid);
   else scrollTo(0,0);
   return true;
  }
  const sid=a.sid;
  if(sid&&view()==='recap'&&!a.recap)DTHRecap.ensure?.(sid);
  const box=sid&&[...main.querySelectorAll(selector)].find(el=>el.dataset.sectionId===sid&&visible(el));
  if(!box||!Number.isFinite(a.offset)){scrollTo(0,Math.max(0,a.y));return true}
  const item=a.part==='body'&&Number.isInteger(a.block)?box.querySelector('.lesson-body')?.children[a.block]:Number.isInteger(a.index)&&a.index>=0?nodes(box)[a.index]:null;
  const el=item&&item.nodeType===1&&visible(item)?item:box;
  const rect=el.getBoundingClientRect();
  // Within a long block, preserve relative progress when line wrapping changes.
  let offset=a.offset;
  if(offset<0&&a.height>0&&Number.isFinite(a.height)&&Math.abs(rect.height-a.height)>1)
   offset=Math.max(-1,offset/a.height)*rect.height;
  scrollBy(0,rect.top-edge()-offset);return true;
 }
 function aim(id){
  if(!id)return;
  if(view()==='recap')DTHRecap.ensure?.(id);
  const box=[...main.querySelectorAll(selector)].find(el=>el.dataset.sectionId===id&&visible(el));
  if(box)scrollBy(0,box.getBoundingClientRect().top-edge());
 }
 // Only restore destinations in this book. A backup must never supply arbitrary links.
 function navigation(){
  return {back:main.querySelector('.study-return')?returnRoute:null,unit:modeOrigin,
   reviewOrigin:view()==='recap'?reviewOrigin:null};
 }
 function resumeNavigation(nav){
  const back=nav?.back,unit=nav?.unit,original=nav?.reviewOrigin;
  if(view()==='recap'&&sections.has(original?.sid)&&Number.isFinite(original.y)&&
     ['chapter','focus','prep-unit'].includes(original.view))reviewOrigin=original;
  if(typeof unit==='string'&&unit.startsWith('prep-unit/')&&unit.split('/').length===2&&isReadingRoute(unit))modeOrigin=unit;
  if(!isReadingRoute(back)||back===current())return;
  const type=back.split('/')[0];
  if((view()==='question'&&type!=='question')||(view()==='chapter'&&type==='recap'))returnRoute=back;
 }
 function leaving(next,options){
  const type=next.split('/')[0];
  reviewOrigin=options.reviewOrigin||null;
  if(view()==='prep-unit'&&['focus','recap'].includes(type))modeOrigin=current();
  if(!['focus','recap'].includes(type))modeOrigin=null;
  if(options.resume)returnRoute=null;
  else if(['chapter','recap','focus','prep-unit'].includes(view())&&type==='question')returnRoute=current();
  else if(view()==='recap'&&type==='chapter')returnRoute=current();
  else if(type!=='question'||view()!=='question')returnRoute=null;
 }
 function returnLink(){
  if(!returnRoute||returnRoute===current())return;
  const label=returnRoute.startsWith('recap')?'返回复习':returnRoute.startsWith('focus')?'返回专注学习':'返回学习位置';
  const button=document.createElement('button');
  button.type='button';button.className='study-return';button.textContent='← '+label;
  button.onclick=()=>ctx.go(returnRoute,false,{resume:true});
  if(view()==='question')main.querySelector('#question-content')?.prepend(button);
  else if(view()==='chapter'&&returnRoute.startsWith('recap'))main.querySelector('.study-tools')?.after(button);
 }
 return {setup,marks,tools,lesson,focus,recap,home,attach,remember,leaving,returnLink,isReadingRoute,
  reload,updateMarks,capture,restore,aim,navigation,resumeNavigation,flush:()=>markerQueue};
})();

