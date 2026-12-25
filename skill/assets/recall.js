/* Voluntary rehearsal in an isolated view. The source and the question snapshots
   are never written to. Render explanations only after an explicit reveal. */
window.DTHRecall=(()=>{
 'use strict';
 const self=['完整想起','遗漏部分','提示后想起','没想起来'];
 const labels={highlight:'划线',note:'笔记',favorite:'收藏',doubt:'疑问',bookmark:'书签'};
 const str=x=>typeof x==='string'?x:'';
 const drafts=new Map();
 let pending=0,tail=Promise.resolve();
 async function flush(){
  let wait;
  do{wait=tail;await wait}while(wait!==tail);
 }
 const action=(id,label,cls='')=>'<button type="button" id="rc-'+id+'" class="rc-btn '+cls+'">'+label+'</button>';
 const svg='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 17h8m-7 4h6M8 14a7 7 0 1 1 8 0M12 14V9m-2 0 2 2 2-2"/></svg>';
 const icon='<span class="rc-icon">'+svg+'</span>';
 const choices=q=>Array.isArray(q.choices)?q.choices:[];
 const hints=q=>Array.isArray(q.hints)?q.hints:[];
 const fresh=prompt=>({prompt,input:'',choice:'',reason:'',rating:'',hintCount:0,ready:false,oral:false,skipped:false,
    enrolled:false,gapStart:0,gapEnd:0,round:crypto.randomUUID()});
 const rich=(text,ctx)=>str(text).split(/(\$[^$\n]+\$)/g).map((v,i)=>i%2?ctx.math(v.slice(1,-1),false):ctx.esc(v)).join('');
 function mount({course,main,link}){
  for(const box of main.querySelectorAll('[data-section-id]')){
   const sid=box.dataset.sectionId;
   if(!course.active?.sections?.[sid]?.predict)continue;
   const origin=box.querySelector('.tutorial-origin');
   if(!origin||origin.querySelector('[data-predict-link]'))continue;
   const chapter=course.chapters.find(c=>c.sections.some(s=>s.id===sid));
   if(chapter)origin.insertAdjacentHTML('beforeend',link('predict/'+chapter.id+'/'+sid,'先预测 →','data-predict-link'));
  }
 }
 function empty(ctx,message,personal=false){
  ctx.main.innerHTML='<section id="recall-view"><h1>主动回忆</h1><p>'+ctx.esc(message)+'</p>'+
   ctx.link(personal?'library':'home',personal?'打开我的知识库':'回到学习首页')+'</section>';
 }
 const route=(item,mode)=>item.note?'recall/personal/'+item.note.id:
  mode+'/'+item.c.id+'/'+item.s.id+(item.point?'/'+item.point.id:'');
 const fallbackPrompt='请回想这一节讲了什么，试着说出一个要点、它的条件和一个例子。';
 function sectionRows(course){
  return course.chapters.flatMap((c,i)=>c.sections.map((s,j)=>({s,c,i,j,unit:course.active?.sections?.[s.id]})));
 }
 function catalog(course){
  const perSection=new Map();
  for(const point of course.recallItems||[]){
   if(!perSection.has(point.sectionId))perSection.set(point.sectionId,[]);
   perSection.get(point.sectionId).push(point);
  }
  const rows=[];
  for(const row of sectionRows(course)){
   const {s,c}=row;
   const titles=new Map((s.knowledgePoints||course.studyPoints?.[s.id]||[]).map(p=>[p.id,p.title]));
   const add=(point,n)=>{
    const key={kind:'recall',scope:'section',target:s.id,id:point?'item:'+point.id:'recall',
     version:point?.version||course.activeVersions?.[s.id]||String(s.version||course.version)};
    rows.push({key,route:route({...row,point},'recall'),sectionId:s.id,chapterId:c.id,pointId:point?.pointId,
     title:point?(titles.get(point.pointId)||s.title)+' · 第 '+(n+1)+' 问':s.title,
     prompt:point?.prompt||row.unit?.recall?.prompt||s.teaching?.check?.prompt||fallbackPrompt});
   };
   add(null,0);
   (perSection.get(s.id)||[]).forEach(add);
  }
  return rows;
 }
 async function render(ctx){
  const {course,D,esc,main,link,store,type,id,target}=ctx;
  const predicting=type==='predict',personal=type==='recall'&&id==='personal'&&(!target||!course.chapters.some(c=>c.id===id&&c.sections.some(s=>s.id===target)));
  const kind=personal?'card':type;
  const sections=sectionRows(course);
  const path=(ctx.route||location.hash.slice(1)).split('/').slice(3);
  const blind=path.at(-1)==='!new';
  if(blind)path.pop();
  const pointId=path.shift();
  const backIds=path[0]==='!from'?path.slice(1):[];
  const items=course.recallItems||[];
  let queue,index;
  if(personal){
   const records=DTHLibrary.recallSources(),latest=new Map();
   for(const r of await store.list())if(r.key?.kind==='card')latest.set(r.key.target,r);
   if(!ctx.isCurrent(ctx.seq))return;
   let unmatched=0;
   queue=[];
   for(const note of records){
    const row=latest.get(note.id);
    const enrolled=row?.data?.enrolled===true&&row.action!=='delete';
    if(target!==note.id&&!enrolled)continue;
    const resolved=DTHAnchors.resolve(note.anchor);
    if(resolved.status==='orphan'||(target!==note.id&&row?.key.version!==note.revision)){unmatched++;continue}
    const a=resolved.anchor;
    const sid=a.scope==='section'?a.id:course.questions.find(q=>q.id===a.id)?.knowledgeIds?.[0];
    queue.push({note,s:sections.find(t=>t.s.id===sid)?.s,changed:enrolled&&row.key.version!==note.revision});
   }
   index=target?queue.findIndex(t=>t.note.id===target):0;
   if(!queue[index])return empty(ctx,target?'记录已移除或原文待定位。请先到知识库核对，旧回忆记录仍在学习历史。':
    unmatched?'笔记已更新或位置待确认。请在知识库核对原文后重新制卡。':'在划线、笔记、疑问或收藏里点“回忆卡”，就能把它加入这里。',true);
  }else{
   queue=predicting?sections.filter(t=>t.unit?.predict):sections;
   index=id?queue.findIndex(t=>t.c.id===id&&(!target||t.s.id===target)):0;
   if(index<0&&target){
    const mapped=store.currentKey({kind,scope:'section',id:kind,target,version:'1'});
    if(mapped&&mapped.target!==target)index=queue.findIndex(t=>t.s.id===mapped.target);
   }
   if(!queue[index])return empty(ctx,predicting?'此处暂无可核对的预测。可以直接打开原文学习。':'当前没有对应的小节，请核对所用教材版本。');
  }
  const siblings=!personal&&!predicting?items.filter(x=>x.sectionId===queue[index].s.id):[];
  if(pointId){
   const base=queue[index];
   queue=siblings.map(point=>({...base,point}));
   index=queue.findIndex(t=>t.point.id===pointId);
   if(index<0)return empty(ctx,'此回忆题已变更，请回到本节查看。旧记录保留在学习历史。');
  }
  const row=queue[index],{s,note,unit,point}=row;
  // Only follow prerequisites explicitly configured and checked at build time.
  const parents=[];
  if(point){
   let child=point;
   for(const prev of backIds){
    const parent=items.find(r=>r.id===prev&&r.prerequisites?.includes(child.id));
    if(!parent)break;
    parents.push(parent);
    child=parent;
   }
  }
  const config=personal?{}:point||unit?.[kind]||s.teaching?.check||{};
  const fallback=!personal&&!config.prompt;
  const prompt=personal?defaultPrompt(note):config.prompt||fallbackPrompt;
  const key={kind,id:point?'item:'+point.id:kind,scope:personal?'note':'section',target:personal?note.id:s.id,
   version:personal?note.revision:point?.version||D.activeVersion(s)};
  const token=JSON.stringify(key),previous=await store.load(key);
  if(!ctx.isCurrent(ctx.seq))return;
  const unsaved=drafts.get(token),raw=unsaved?.data||previous?.data||{};
  const data=fresh(prompt);
  for(const k of ['input','choice','reason','round'])if(typeof raw[k]==='string')data[k]=raw[k];
  for(const k of ['ready','oral','skipped','enrolled'])data[k]=raw[k]===true;
  for(const k of ['gapStart','gapEnd','hintCount'])if(Number.isSafeInteger(raw[k])&&raw[k]>=0)data[k]=raw[k];
  if(personal&&str(raw.prompt).trim())data.prompt=raw.prompt;
  if(!personal&&data.ready)data.solution=config.reason||'';
  if(!choices(config).includes(data.choice))data.choice='';
  if(self.includes(raw.rating))data.rating=raw.rating;
  if(data.hintCount>hints(config).length)data.hintCount=0;
  if(blind&&personal&&!data.enrolled)return empty(ctx,'这张回忆卡已移出或笔记已修订，请先到知识库核对。',true);
  const view={ctx,blind,siblings,parents,personal,predicting,queue,index,row,key,data,config,previous:unsaved?unsaved.previous:previous,
    fallback,token,count:0,serial:0,error:unsaved?.error||''};
  // A fresh round stays in memory until the learner actually interacts.
  // Loading a plan must not write a reset, consume a due date or erase a draft.
  if(blind&&data.ready&&!unsaved){
   view.data={...fresh(data.prompt),gapStart:data.gapStart,gapEnd:data.gapEnd,enrolled:data.enrolled};
   view.masked=true;
  }else if(blind&&!data.ready&&(data.input||data.hintCount)){
   view.resumed=true;
  }
  const modes=personal?'':DTHStudy.tools(predicting?'predict':'recall');
  main.innerHTML=modes+'<section id="recall-view" aria-label="'+(personal?'个人回忆卡':predicting?'预测与验证':'主动回忆')+'"></section>';
  view.el=main.querySelector('#recall-view');
  if(!personal)main.querySelector('.study-tools').dataset.currentSid=s.id;
  view.el.onclick=e=>onClick(view,e);
  view.el.oninput=e=>onInput(view,e);
  draw(view);
 }
 function status(v){
  const el=v.el.querySelector('#rc-status');
  if(!el)return;
  const readonly=!v.ctx.canWrite();
  el.classList.toggle('rc-error',!!v.error||readonly);
  el.textContent=v.error?'未保存。'+v.error+' 请在备份区导出未保存内容。':readonly?'仅供本次练习，存储不可用。':
    v.count?'保存中…':v.masked?'新一轮 · 先独立回忆':v.previous?'已保存到本机':'训练记录与原题提交分开保存';
 }
 function save(v,action){
  v.masked=false;v.resumed=false;v.el.querySelector('.rc-last')?.remove();
  const snapshot=structuredClone(v.data);
  pending++;v.count++;
  status(v);
  // Coalesce queued keystrokes only. Never merge a reveal, reset, rating or hint.
  const serial=++v.serial;
  if(action==='draft')v.lastDraft=serial;else v.lastDraft=null;
  tail=tail.then(async()=>{
   try{
    if(action==='draft'&&v.lastDraft&&v.lastDraft>serial)return;
    v.previous=await v.ctx.store.save(v.key,snapshot,action,v.previous);
    drafts.delete(v.token);v.error='';
   }catch(e){
    v.error=e.message;
    drafts.set(v.token,{previous:v.previous,data:snapshot,error:v.error});
   }finally{pending--;v.count--;status(v)}
  });
  return tail;
 }
 function defaultPrompt(n){
  if(['math','matrix'].includes(n.anchor.type))return '请写出这里的公式或矩阵，再说明符号的含义与适用条件。';
  if(n.kind==='doubt')return '当时的疑问是什么？现在能怎样解释，还缺哪些证据？';
  if(n.kind==='note')return '你当时如何理解这个知识点？请尝试用自己的话复述。';
  return '回想这条'+labels[n.kind]+'的主要内容、条件与用法。';
 }
 function cardEditor(v){
  const {row:{note:n,changed},ctx,data}=v,quote=n.anchor.quote;
  const canCut=Boolean(quote&&quote.length>1&&quote.length<=12000&&!n.anchor.inlineMath?.length&&
     !['math','matrix','image','diagram','lab','experiment','story'].includes(n.anchor.type));
  const excerpt=quote?DTHLibraryExports.excerpt(n.anchor,ctx):'';
  const formatted=n.body?DTHLibraryExports.format(n.body,ctx):'';
  return '<h1>做一张回忆卡</h1>'+
   (changed?'<p class="rc-warn">原记录已修订，请核对后重新制卡。旧版练习保留在学习历史。</p>':'')+
   '<p class="rc-muted">写下你想考自己的问题。练习时，摘录和笔记会先藏起来。</p>'+
   '<label class="rc-field">我的问题<textarea id="rc-custom" maxlength="1200" rows="2">'+ctx.esc(data.prompt)+'</textarea></label>'+
   (canCut?'<label class="rc-field">在下方选中要挖空的字词，也可以遮住整段<textarea readonly rows="3" id="rc-quote">'+ctx.esc(quote)+'</textarea></label>'+
    '<div class="rc-line">'+action('cut','遮住选区')+action('whole','遮住整段','rc-text')+'</div><div id="rc-preview"></div>':
    excerpt?'<div class="rc-quote">'+excerpt+'</div>':'')+
   (formatted?'<div class="rc-quote">'+formatted+'</div>':'')+
   '<div class="rc-line">'+action('create','加入回忆卡','rc-main')+ctx.link('library','取消')+'</div>';
 }
 function gap(v){
  const {data:d,row:{note},ctx:{esc}}=v;
  const quote=note?.anchor.quote;
  if(!quote||d.gapStart>=d.gapEnd||quote.length<d.gapEnd||['math','matrix'].includes(note.anchor.type)||note.anchor.inlineMath?.length)return '';
  return '<div class="rc-cloze">'+esc(quote.slice(0,d.gapStart))+'<span class="rc-gap" aria-label="空白"></span>'+esc(quote.slice(d.gapEnd))+'</div>';
 }
 function question(v){
  const {predicting,config:q,ctx,data:d}=v;
  const choose=choices(q).length>0;
  const buttons=choose?'<fieldset class="rc-pick"><legend>你的判断</legend>'+q.choices.map((option,i)=>
   '<label><input name="rc-choice" value="'+i+'" type="radio"'+(d.choice===option?' checked':'')+'><span>'+rich(option,ctx)+'</span></label>').join('')+'</fieldset>':'';
  const prompt=choose?'判断的理由（可选）':predicting?'写下预测和判断依据':'写下你的回答，也可以直接口述';
  const field='<label class="rc-field">'+prompt+'<textarea rows="'+(choose?2:4)+'" maxlength="20000" id="'+
   (choose?'rc-reason':'rc-input')+'">'+ctx.esc(choose?d.reason:d.input)+'</textarea></label>';
  const h=hints(q);
  const seen=h.slice(0,d.hintCount).map((t,i)=>'<p class="rc-hint"><b>提示 '+(i+1)+'</b> '+rich(t,ctx)+'</p>').join('');
  return buttons+seen+field+'<div class="rc-line">'+action('submit',predicting?'提交预测':'核对回答','rc-main')+
    (!predicting?action('oral','已口述'):'')+
    (d.hintCount<h.length?action('hint',d.hintCount?'下一条提示':'给我提示','rc-text'):'')+
    action('skip',predicting?'直接看结果':'直接核对','rc-text')+'</div>';
 }
 function compare(v){
  const {row:{s,note:n},data:d,ctx,config:q,predicting,personal}=v;
  const experiment=s?.teaching?.experiment;
  const selected=d.choice||d.input;
  const user=selected||d.reason?'<div class="rc-mine"><b>'+(predicting?'我的预测':'我的回答')+'</b><p>'+
   (d.choice?rich(d.choice,ctx):ctx.esc(d.input))+'</p>'+(d.reason?'<p>'+ctx.esc(d.reason)+'</p>':'')+'</div>':'';
  let verdict=d.skipped?'已跳过，未提交回答':d.oral?'已口述，请自行核对':predicting?'对照你的预测':'对照你的回答';
  let result='';
  if(predicting&&choices(q).length){
   if(!d.skipped)verdict=d.choice===q.choices[q.correct]?'预测与参考结果一致':'结果不同，再想想原因';
   result='<p><b>参考结果　'+rich(q.choices[q.correct],ctx)+'</b></p>';
  }
  if(personal){
   result+='<div class="rc-quote">'+DTHLibraryExports.excerpt(n.anchor,ctx)+'</div>'+
    (n.body?'<div class="rc-quote">'+DTHLibraryExports.format(n.body,ctx)+'</div>':'')+
    (n.attachments.length?'<div id="rc-images"></div>':'')+
    (!n.anchor.quote&&!n.body?'<p>请回到原文核对收藏的位置。</p>':'')+
    (n.kind==='doubt'?'<p class="rc-muted">这里是当时的疑问和摘录，请结合原文核对。</p>':'');
  }else if(v.fallback){
   result+='<div class="lesson-body">'+ctx.blocks(s.blocks)+'</div>';
  }else result+='<div class="rc-reason">'+rich(q.reason,ctx)+'</div><small class="rc-disclosure">AI生成参考答案，非官方答案，请结合教材与课程要求核对。</small>';
  const rating=d.skipped||predicting?'':'<div id="rc-rating"><b>这次想起了多少？</b><div class="rc-line">'+
   self.map((t,i)=>'<button class="rc-btn" data-rc-rate="'+i+'" type="button" aria-pressed="'+(t===d.rating)+'">'+t+'</button>').join('')+'</div></div>';
  const demo=predicting&&experiment?'<section class="rc-lab"><h2>动手验证</h2><p>'+ctx.esc(s.teaching.lead)+'</p>'+DTHExperiments.render(experiment)+'</section>':'';
  return user+'<div id="rc-check" tabindex="-1"><h2>'+verdict+'</h2>'+result+demo+'</div>'+
    (d.hintCount?'<p class="rc-muted">核对前使用了 '+d.hintCount+' 条提示。</p>':'')+
    rating+'<div class="rc-line">'+action('reset',predicting?'重新预测':'再想一次')+
    (personal?action('drop','移出回忆卡','rc-text'):'')+'</div>';
 }


 function extras(v){
  const {ctx,row:{s,c,point},parents,siblings,personal,predicting,data:d}=v;
  if(personal||predicting||!siblings.length)return '';
  const {link,course}=ctx;
  if(!point)return '<details class="rc-items"><summary>分知识点练习 · '+siblings.length+' 问</summary><div>'+
   siblings.map((item,i)=>link(route({c,s,point:item},'recall')+'/!new','第 '+(i+1)+' 问','data-rc-item')).join('')+
   '</div></details>';
  const locate=(item,stack,again)=>{
   const ch=course.chapters.find(ch=>ch.sections.some(t=>t.id===item.sectionId));
   return 'recall/'+ch.id+'/'+item.sectionId+'/'+item.id+(stack.length?'/!from/'+stack.join('/'):'')+(again?'/!new':'');
  };
  const chain=parents.map(item=>item.id);
  const back=parents.length?link(locate(parents[0],chain.slice(1),false),'← 返回刚才的问题','id="rc-back"'):'';
  const links=(point.prerequisites||[]).map((dep,i)=>{
   const item=course.recallItems.find(r=>r.id===dep);
   const pointTitle=sid=>(course.studyPoints?.[sid]||course.chapters.flatMap(ch=>ch.sections).find(t=>t.id===sid)?.knowledgePoints||[]);
   const title=d.ready&&pointTitle(item.sectionId).find(p=>p.id===item.pointId)?.title;
   return link(locate(item,[point.id,...chain],true),title||'先练基础题 '+(i+1),'data-rc-pre');
  }).join('');
  const source=d.ready?'<small>依据　'+point.sourceRefs.map(ref=>ctx.esc((course.sources.find(t=>t.id===ref.sourceId)?.title||ref.sourceId)+' · '+ref.locator)).join('、')+'</small>':'';
  return '<div class="rc-items">'+source+'<div>'+back+links+link('recall/'+c.id+'/'+s.id,'本节回忆')+'</div></div>';
 }
 function draw(v){
  const {el,ctx,personal,predicting,row:{s,note,c,i,j},data:d,queue,index}=v;
  const editing=personal&&!d.enrolled;
  const caption=v.row.point?'知识点回忆':personal?'个人回忆卡':predicting?'先预测，再验证':'主动回忆';
  const move=(other,k,label)=>other?ctx.link(route(other,predicting?'predict':'recall')+(v.blind?'/!new':''),label,'id="rc-'+k+'"'):'';
  const top='<div class="rc-head">'+icon+'<b>'+caption+'</b><span>'+ (index+1)+' / '+queue.length+'</span>'+
   (personal?ctx.link('recall','教材回忆'):ctx.link('recall/personal','我的回忆卡'))+'</div>';
  const tag=personal?'我的'+labels[note.kind]:'第 '+(i+1)+' 章 · 第 '+(j+1)+' 节　'+
   (v.fallback?'原文对照':(v.row.point||v.row.unit?.[ctx.type])?'AI 辅助训练':'本节反思');
  el.dataset.hidden=String(!editing&&!d.ready);
  el.innerHTML=top+'<div class="rc-sheet"><small>'+tag+'</small>'+
   (editing?cardEditor(v):'<h1>'+rich(d.prompt,ctx)+'</h1>'+
    (v.resumed?'<small>已接续尚未核对的练习，保留本轮输入与提示。</small>':'')+
    (personal?gap(v):'')+(d.ready?compare(v):question(v)))+
   (v.masked?ctx.link(route(v.row,ctx.type),'查看上次核对','class="rc-last"'):'')+
   extras(v)+
   '<small id="rc-alert" role="alert"></small><small id="rc-status" role="status"></small></div>'+
   (editing?'':'<div class="rc-line rc-jumps">'+move(queue[index-1],'prev','← 上一项')+
    (personal?action('source',note.anchor.scope==='answer'?'查看原解析':'回到原文','rc-text'):
     ctx.link('chapter/'+c.id+'/'+s.id,'回到原文','id="rc-source"'))+
     (personal?ctx.link('library/'+note.kind,'回到知识库'):'')+
     move(queue[index+1],'next','下一项 →')+'</div>');
  status(v);
  if(editing)preview(v);
  if(d.ready&&predicting)window.DTHExperiments?.mount(el);
  const photos=el.querySelector('#rc-images');
  if(photos)showImages(v,photos);
 }
 async function showImages(v,photos){
  for(const id of v.row.note.attachments){
   try{
    const entry=await DTHLibraryExports.picture(v.ctx.D.db,id);
    if(!photos.isConnected)return;
    const img=new Image();img.alt=entry.name;img.src=entry.src;photos.append(img);
   }catch(e){photos.append('有图片未能显示，请回到知识库核对。')}
  }
 }
 function preview(v){
  const preview=v.el.querySelector('#rc-preview');
  if(preview)preview.innerHTML=gap(v)||'<small>整段已遮住</small>';
 }
 function onInput(v,e){
  const el=e.target;
  if(el.name==='rc-choice')v.data.choice=v.config.choices[+el.value];
  else if(el.id==='rc-reason')v.data.reason=el.value;
  else if(el.id==='rc-input')v.data.input=el.value;
  else if(el.id==='rc-custom')v.data.prompt=el.value;
  else return;
  v.el.querySelector('#rc-alert').textContent='';
  save(v,'draft');
 }
 function onClick(v,e){
  const b=e.target.closest('button.rc-btn');
  if(!b||!v.ctx.isCurrent(v.ctx.seq))return;
  const {data:d,el,config:q,personal}=v;
  const warn=text=>{el.querySelector('#rc-alert').textContent=text};
  warn('');
  const id=b.id.slice(3);
  if(id==='source')return DTHLibrary.jump(v.row.note.anchor).catch(e=>warn(e.message));
  if(b.hasAttribute('data-rc-rate')){
   d.rating=self[+b.dataset.rcRate];
   for(const btn of el.querySelectorAll('[data-rc-rate]'))btn.setAttribute('aria-pressed',String(btn===b));
   save(v,'rate');return;
  }
  if(id==='cut'||id==='whole'){
   const field=el.querySelector('#rc-quote');
   if(id==='cut'&&!field.value.slice(field.selectionStart,field.selectionEnd).trim())return warn('请先选中要遮住的字词。');
   d.gapStart=id==='cut'?field.selectionStart:0;
   d.gapEnd=id==='cut'?field.selectionEnd:0;
   preview(v);save(v,'draft');return;
  }
  if(id==='hint'){
   d.hintCount++;
   save(v,'hint');draw(v);
   el.querySelector('.rc-hint:last-of-type')?.scrollIntoView({block:'nearest'});
   el.querySelector('#rc-input')?.focus({preventScroll:true});return;
  }
  if(id==='create'){
   if(!d.prompt.trim())return warn('请写下你的问题。');
   d.enrolled=true;
   save(v,'mark');
  }else if(id==='drop'){
   for(const button of el.querySelectorAll('button'))button.disabled=true;
   d.enrolled=false;
   return save(v,'delete').then(()=>{
    if(!v.ctx.isCurrent(v.ctx.seq))return;
    if(v.error){
     d.enrolled=true;
     for(const button of el.querySelectorAll('button'))button.disabled=false;
     return;
    }
    return v.ctx.go('recall/personal',false,{atStart:true});
   });
  }else if(id==='reset'){
   v.data={...fresh(d.prompt),gapStart:d.gapStart,gapEnd:d.gapEnd,enrolled:d.enrolled};
   save(v,'reset');
  }else if(['skip','oral','submit'].includes(id)){
   if(id==='submit'&&!(choices(q).length?d.choice:d.input.trim()))return warn(choices(q).length?'请先选择一个判断，或直接看结果。':'请先写下想法，或选择直接核对。');
   d.ready=true;d.skipped=id==='skip';d.oral=id==='oral';
   if(!personal)d.solution=q.reason||'';
   save(v,d.skipped?'reveal':'submit');
  }else return;
  draw(v);
  const focus=el.querySelector(d.ready&&id!=='reset'?'#rc-check':'h1');
  focus.tabIndex=-1;focus.focus({preventScroll:true});focus.scrollIntoView({block:focus.id==='rc-check'?'start':'nearest'});
 }
 return {render,mount,flush,catalog,dirty:()=>pending>0};
})();
