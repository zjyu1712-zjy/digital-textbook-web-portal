/* Content addresses are made from supplied data, never from HTML, page positions
 * or answer form values. Resolving an old address never modifies the record. */
window.DTHAnchors=(()=>{
 'use strict';
 const scopes=['section','question','answer'],colours=['yellow','green','blue','purple','red','underline'];
 const types=['paragraph','heading','list','table','math','matrix','image','diagram','details',
  'lead','question','prompt','reason','experiment','lab','story','term'];
 const idOK=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(s);
 const fingerprintOK=s=>typeof s==='string'&&/^[0-9a-f]{16}$/.test(s);
 const text=s=>String(s??'').replace(/\r\n?/g,'\n').replace(/\0/g,'\uFFFD');
 const fields=['scope','id','quote','version','sourceVersion','path','digest','group','start','end',
  'before','after','type','whole','blockId','repeated','inlineMath'];
 function valid(a){
  if(!a||typeof a!=='object'||Array.isArray(a)||!scopes.includes(a.scope)||!idOK(a.id)||
    typeof a.quote!=='string'||Object.keys(a).some(k=>!fields.includes(k)))return false;
  if(a.quote==='')return Object.keys(a).length===3;
  return a.quote.length<=1000000&&a.quote.trim()!==''&&typeof a.version==='string'&&a.version.length>0&&a.version.length<=500&&
   (a.scope==='section'?!Object.hasOwn(a,'sourceVersion'):typeof a.sourceVersion==='string'&&a.sourceVersion.length>0&&a.sourceVersion.length<=500)&&
   (!Object.hasOwn(a,'blockId')||idOK(a.blockId))&&typeof a.path==='string'&&/^[a-z0-9.]{1,512}$/.test(a.path)&&
   (!Object.hasOwn(a,'repeated')||a.repeated===true)&&
   (!Object.hasOwn(a,'inlineMath')||a.type==='paragraph'&&Array.isArray(a.inlineMath)&&a.inlineMath.length>0&&
    a.inlineMath.length===a.quote.split(inline).length-1&&a.inlineMath.every(tex=>typeof tex==='string'&&tex.length>0&&tex.length<=100000))&&
   types.includes(a.type)&&fingerprintOK(a.digest)&&fingerprintOK(a.group)&&
   Number.isSafeInteger(a.start)&&a.start>=0&&Number.isSafeInteger(a.end)&&a.end-a.start===a.quote.length&&
   typeof a.whole==='boolean'&&typeof a.before==='string'&&a.before.length<=36&&
   typeof a.after==='string'&&a.after.length<=36&&
   (!a.whole||a.start===0&&!a.before&&!a.after);
 }
 // A local content change detector, not an integrity or authenticity check. Confirm
 // the literal quote and its context too, including after explicit ID migrations.
 function signature(s){
  let x=2166136261,y=5381;
  for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);x=Math.imul(x^c,16777619);y=Math.imul(y,33)^c}
  return [x,y].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
 }
 function stable(v){
  if(Array.isArray(v))return '['+v.map(stable).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
  return JSON.stringify(v);
 }
 let course,main,observer,groups,bindings,visible,decorated,records=[],hidden=false;
 function setup(ctx){
  observer?.disconnect();
  ({course,main}=ctx);
  groups=new Map();bindings=new WeakMap();visible=new Map();decorated=new Set();records=[];hidden=false;
  const add=(scope,id,obj)=>groups.set(scope+'/'+id,{scope,id,obj});
  for(const c of course.chapters)for(const s of c.sections)add('section',s.id,s);
  for(const q of course.questions){add('question',q.id,q);add('answer',q.id,q.answer)}
  // Only these slots receive new source blocks without a full route change.
  observer=new MutationObserver(changes=>{
   if(changes.some(c=>c.target.matches?.('#answer-slot,#recap-list,.recap-evidence>.lesson-body')))mount();
  });
  observer.observe(main,{childList:true,subtree:true});
 }
 const inline='〔公式〕';
 function catalogue(g){
  if(!g||g.entries)return g;
  const entries=g.entries=new Map(),obj=g.obj;
  function add(path,type,value,source,context='',atomic=false){
   const s=text(value);
   if(!s.trim())return;
   const blockId=source?.anchorId,digest=signature(stable([type,s,context]));
   entries.set(path,{g,path,type,text:s,digest,atomic,blockId});
  }
  function walk(blocks,prefix){
   (blocks||[]).forEach((b,i)=>{
    const path=prefix+i;
    switch(b.type){
     case 'paragraph': {
      let words='';const formulas=[];
      for(const run of b.runs||[]){
       if(run.type==='math'){formulas.push({offset:words.length,tex:run.tex});words+=inline}
       else words+=text(run.text);
      }
      add(path,b.type,b.runs?words:b.text,b,formulas);
      if(formulas.length)entries.get(path).formulas=formulas;
      break;
     }
     case 'heading':add(path,b.type,b.text,b);break;
     case 'list':b.items.forEach((item,n)=>add(path+'.i'+n,b.type,item,b));break;
     case 'table': {
      const header=signature(stable(b.columns));
      [b.columns,...b.rows].forEach((row,r)=>{
       const rowKey=signature(stable(row));
       row.forEach((value,c)=>add(path+'.r'+r+'.c'+c,b.type,value,b,[header,rowKey,c,r===0]));
      });
      break;
     }
     case 'math':add(path,b.type,b.tex,b,'',true);break;
     case 'matrix':add(path,b.type,'\\begin{pmatrix}'+b.rows.map(row=>row.join('&')).join('\\\\')+'\\end{pmatrix}',b,b.rows,true);break;
     case 'image':add(path,b.type,b.caption||b.alt,b,[b.alt,b.sha256||signature(b.data||'')],true);break;
     case 'diagram':add(path,b.type,b.caption||b.alt,b,[b.alt,b.lines,b.labels],true);break;
     case 'details':add(path,b.type,b.title,b);walk(b.blocks,path+'.');break;
    }
   });
  }
  const t=obj.teaching;
  if(g.scope==='section'&&t){
   add('ask','question',t.question);add('lead','lead',t.lead);
   for(const kind of ['experiment','story','lab'])if(t[kind])add(kind,kind,t[kind].title||t.question,null,t[kind],true);
   t.terms?.forEach((term,i)=>add('term'+i,'term',term.label+'　'+term.meaning));
  }
  walk(g.scope==='question'?obj.prompt:obj.blocks,'b');
  if(t?.check){add('check','prompt',t.check.prompt);add('reason','reason',t.check.reason)}
  g.digest=signature(stable([...entries.values()].map(d=>[d.path,d.blockId,d.digest])));
  // A single remaining copy after a revision may be the *other* occurrence.
  const counts=new Map();
  const identity=d=>(d.blockId||'')+'/'+d.digest;
  for(const d of entries.values()){
   const key=identity(d);counts.set(key,(counts.get(key)||0)+1);
   counts.set(d.digest,(counts.get(d.digest)||0)+1);
  }
  for(const d of entries.values())if(counts.get(d.blockId?identity(d):d.digest)>1)d.repeated=true;
  // Keep the previous group fingerprint intact for saved 2.3–2.6 notes,
  // including identical paragraphs. Layer kind is unique within its lesson.
  const guide=g.scope==='section'&&course.deepReading?.[g.id];
  if(guide){
   for(const layer of guide.layers){
    const path='deep.'+layer.kind;
    add(path,'paragraph',layer.text,null,path);
    if(layer.tex)add(path+'.math','math',layer.tex,null,path,true);
   }
   g.guideDigest=signature(stable(guide.layers));
   // Keep both legacy hashes untouched. Store only static teaching text, never
   // the chosen option, generated result or current graph coordinates.
   if(guide.bridge){
    for(const [key,t] of Object.entries(guide.bridge))if(key!=='question')
     add('deep.bridge.'+key,'paragraph',t,null,['deep.bridge',key,guide.bridge.question]);
    g.bridgeDigest=signature(stable(guide.bridge));
   }
   if(guide.support){
    for(const k of ['concept','example','pitfall','task','solution'])
     add('deep.support.'+k,'paragraph',guide.support[k],null,['support',guide.support.task,k]);
    g.supportDigest=signature(stable(guide.support));
   }
   if(guide.changeCase){
    for(const k of ['prompt','fixed','change','reason','boundary'])
     add('deep.change.'+k,'paragraph',guide.changeCase[k],null,['change',guide.changeCase.prompt,k]);
    g.changeDigest=signature(stable(guide.changeCase));
   }
   if(guide.whySteps){
    guide.whySteps.forEach((s,i)=>{
     for(const key of ['reason','check'])add('deep.why.'+i+'.'+key,'paragraph',s[key],null,['why',s.question,key]);
    });
    g.whyDigest=signature(stable(guide.whySteps));
   }
   const c=guide.coach;
   if(c){
    add('deep.coach.prompt','paragraph',c.prompt,null,'coach.prompt');
    c.steps.forEach((step,i)=>add('deep.coach.step'+i,'paragraph',step,null,['coach.step',c.prompt]));
    add('deep.coach.boundary','paragraph',c.boundary,null,['coach.boundary',c.prompt]);
    g.coachDigest=signature(stable([c.prompt,c.steps,c.boundary]));
   }
  }
  return g;
 }
 const isGuide=path=>path?.startsWith('deep.');
 const isCoach=path=>path?.startsWith('deep.coach.');
 const isStep=path=>path?.startsWith('deep.coach.step');
 const groupHash=(g,path)=>path?.startsWith('deep.support.')?g.supportDigest:path?.startsWith('deep.change.')?g.changeDigest:path?.startsWith('deep.why.')?g.whyDigest:path?.startsWith('deep.bridge.')?g.bridgeDigest:isCoach(path)?g.coachDigest:isGuide(path)?g.guideDigest:g.digest;
 const title=g=>({scope:g.scope,id:g.id,quote:''});
 function make(d,start=0,end=d.text.length){
  const {g,path,type,digest,blockId}=d;
  const a={scope:g.scope,id:g.id,quote:d.text.slice(start,end),version:String(course.version),
   path,type,digest,group:groupHash(g,path),start,end,whole:start===0&&end===d.text.length,
   before:d.text.slice(Math.max(0,start-36),start),after:d.text.slice(end,end+36)};
  if(g.scope!=='section')a.sourceVersion=String(g.obj.version);
  if(blockId)a.blockId=blockId;
  if(d.repeated)a.repeated=true;
  if(d.formulas){
   const formulas=d.formulas.filter(f=>f.offset>=start&&f.offset+inline.length<=end).map(f=>f.tex);
   if(formulas.length&&formulas.length===a.quote.split(inline).length-1)a.inlineMath=formulas;
  }
  return a;
 }
 function* searchIndex(){
  for(const g of groups.values())if(g.scope!=='answer'){
   for(const d of catalogue(g).entries.values()){
    yield {scope:g.scope,id:g.id,path:d.path,type:d.type,text:d.text,formulas:d.formulas,anchor:()=>make(d)};
   }
  }
 }
 function index(){
  return Array.from(searchIndex(),d=>({anchor:d.anchor(),text:d.text,type:d.type}));
 }
 function point(sid,pid){
  const ref=course.pointLocations?.[pid],g=groups.get('section/'+sid);
  if(!g||!ref||ref.sectionId!==sid)return null;
  const entries=catalogue(g).entries;
  const d=ref.layer?entries.get('deep.'+ref.layer):ref.anchorId&&[...entries.values()].find(d=>d.blockId===ref.anchorId);
  return d?make(d):null;
 }
 function current(scope,id){
  const aliases=course.migrations?.[scope==='section'?'sectionAliases':'questionAliases']||{},seen=new Set();
  while(idOK(id)&&!seen.has(id)){
   const group=groups.get(scope+'/'+id);
   if(group)return group;
   if(!Object.hasOwn(aliases,id))break;
   seen.add(id);id=aliases[id];
  }
 }
 const orphan=()=>({status:'orphan'});
 // An ordinal is a shortcut only inside the very same content. Changed sources
 // require a unique exact block or a uniquely corroborated text range.
 function resolve(a){
  if(!valid(a))return orphan();
  const g=current(a.scope,a.id);if(!g)return orphan();
  const status=g.id===a.id?'exact':'moved';
  if(!a.quote)return {status,anchor:title(g)};
  const entries=catalogue(g).entries;
  const matches=d=>d&&d.type===a.type&&(!a.blockId||d.blockId===a.blockId)&&
    (isStep(a.path)?isStep(d.path):isGuide(a.path)?a.path===d.path:!isGuide(d.path));
  const same=d=>{
   if(!matches(d)||d.digest!==a.digest||d.atomic&&!a.whole)return false;
   const b=make(d,a.start,a.end);
   return b.quote===a.quote&&b.before===a.before&&b.after===a.after&&b.whole===a.whole&&
    JSON.stringify(b.inlineMath)===JSON.stringify(a.inlineMath);
  };
  if(groupHash(g,a.path)===a.group){
   const d=entries.get(a.path);
   return same(d)?{status,anchor:make(d,a.start,a.end)}:orphan();
  }
  if(a.repeated)return orphan();
  const candidates=[...entries.values()].filter(matches),exact=candidates.filter(same);
  if(exact.length===1)return {status:'moved',anchor:make(exact[0],a.start,a.end)};
  // Never migrate a changed graph, table cell, entire block, or formula by caption.
  if(exact.length||isCoach(a.path)||a.whole||a.type==='table'||a.quote.includes(inline))return orphan();
  let hit;
  for(const d of candidates){
   if(d.atomic||d.text.includes(inline))continue;
   let offset=-1;
   while((offset=d.text.indexOf(a.quote,offset+1))!==-1){
    const end=offset+a.quote.length;
    const left=a.before.slice(-12),right=a.after.slice(0,12);
    const l=left&&d.text.slice(Math.max(0,offset-left.length),offset)===left?left.length:0;
    const r=right&&d.text.slice(end,end+right.length)===right?right.length:0;
    if(l+r<Math.min(8,left.length+right.length)||l+r===0)continue;
    if(hit)return orphan();
    hit=make(d,offset,end);
   }
  }
  return hit?{status:'moved',anchor:hit}:orphan();
 }

 const key=(scope,id,path)=>scope+'/'+id+'/'+(path||'');
 function bind(g,el,path){
  if(!el)return;
  const d=path?g.entries.get(path):{g,type:'title',path:''};if(!d)return;
  bindings.set(el,d);el.dataset.kAnchor=d.type;
  const k=key(g.scope,g.id,path);
  if(!visible.has(k))visible.set(k,[]);
  visible.get(k).push(el);
 }
 function bindBlocks(g,blocks,elements,prefix='b',indices=null){
  elements.forEach((el,n)=>{
   const i=indices?indices[n]:n,b=blocks[i],path=prefix+i;
   if(!b)return;
   if(b.type==='table'){
    el.querySelectorAll('tr').forEach((row,r)=>[...row.cells].forEach((cell,c)=>bind(g,cell,path+'.r'+r+'.c'+c)));
   }else if(b.type==='list'){
    el.querySelectorAll(':scope>li').forEach((li,j)=>bind(g,li,path+'.i'+j));
   }else if(b.type==='details'){
    bind(g,el.querySelector(':scope>summary'),path);
    bindBlocks(g,b.blocks,[...el.children].slice(1),path+'.');
   }else bind(g,el.matches('.callout')?el.querySelector(':scope>p'):el,path);
  });
 }
 function lesson(box){
  const g=catalogue(groups.get('section/'+box.dataset.sectionId));if(!g)return;
  const get=s=>box.querySelector(s);
  const heading=get(':scope>h2');
  if(heading)bind(g,heading);
  else if(box.matches('.prep-lesson'))bind(g,get('.tutorial .tutorial-origin')||box);
  for(const slot of box.querySelectorAll('.lesson-body')){
   const indices=slot.dataset.blockIndices?.split(',').map(Number);
   bindBlocks(g,g.obj.blocks,[...slot.children],'b',indices);
  }
  for(const layer of box.querySelectorAll('.deep-guide .deep-layer')){
   const path='deep.'+layer.dataset.topic;
   bind(g,layer.querySelector('.deep-text'),path);
   bind(g,layer.querySelector('.deep-math'),path+'.math');
  }
  for(const el of box.querySelectorAll('.deep-guide [data-explain]'))bind(g,el,'deep.bridge.'+el.dataset.explain);
  for(const el of box.querySelectorAll('.deep-guide [data-support]'))bind(g,el,'deep.support.'+el.dataset.support);
  for(const el of box.querySelectorAll('.deep-guide [data-change]'))bind(g,el,'deep.change.'+el.dataset.change);
  for(const el of box.querySelectorAll('.deep-guide [data-why]'))bind(g,el,'deep.why.'+el.dataset.why);
  bind(g,get('.deep-guide .coach-prompt'),'deep.coach.prompt');
  bind(g,get('.deep-guide .coach-limit span'),'deep.coach.boundary');
  box.querySelectorAll('.deep-guide .coach-path li').forEach((el,i)=>bind(g,el,'deep.coach.step'+i));
  if(!g.obj.teaching)return;
  for(const [path,selector] of Object.entries({
   ask:'.tutorial>.big-idea',lead:'.tutorial>.tutorial-lead',experiment:'.tutorial>.experiment',
   story:'.tutorial>.story',lab:'.tutorial>.lab-root',check:'.reflect>p',reason:'.reflect details>p,.recap-reflect p'
  }))bind(g,get(selector),path);
  bind(g,get('.recap-prompt>strong'),g.obj.teaching.check?'check':'ask');
  box.querySelectorAll('.glossary>.term-text').forEach((el,i)=>bind(g,el,'term'+i));
 }
 function mount(){
  bindings=new WeakMap();visible=new Map();
  for(const el of main.querySelectorAll('.lesson[data-section-id],.recap-item[data-section-id]'))lesson(el);
  const q=main.querySelector('#question-content');
  if(q){
   const id=location.hash.split('/')[1],g=catalogue(groups.get('question/'+id));
   if(g){
    bind(g,q.querySelector(':scope>h1'));
    const children=[...q.children],start=children.findIndex(el=>el.matches('.source'))+1;
    bindBlocks(g,g.obj.prompt,children.slice(start,start+g.obj.prompt.length));
    const answer=q.querySelector('#answer-slot>.answer-content');
    if(answer){
     const h=catalogue(groups.get('answer/'+id));
     bind(h,answer.querySelector(':scope>h2'));
     bindBlocks(h,h.obj.blocks,[...answer.children].filter(child=>!child.matches(".part-sources")).slice(2,2+h.obj.blocks.length));
    }
   }
  }
  paint(records,hidden);
 }
 // Measure offsets in the source string (UTF-16). Each KaTeX tree is a
 // single immutable token. Input fields, toolbars and SVG text are not source.
 const ignore='button,textarea,input,select,svg,script,style,[data-k-skip]';
 function spans(el,d){
  const parts=[];let value='';
  function walk(node){
   const atomic=node.nodeType===1&&node.matches('.katex,.katex-error');
   if(atomic||node.nodeType===3){
    const start=value.length;
    value+=atomic?inline:node.data;
    parts.push({node,start,end:value.length,atomic});
   }else if(node.nodeType===1&&!node.matches(ignore))node.childNodes.forEach(walk);
  }
  walk(el);
  return value===d.text?parts:[];
 }
 const nearest=node=>(node?.nodeType===1?node:node?.parentElement)?.closest('[data-k-anchor]');
 function anchor(node,range){
  const el=nearest(node),d=bindings.get(el);
  if(!d||!main.contains(el))return null;
  if(d.type==='title')return range?null:title(d.g);
  if(!range)return make(d);
  if(range.collapsed||nearest(range.startContainer)!==el||nearest(range.endContainer)!==el)return null;
  if(d.atomic)return make(d);
  let from=null,to=null;
  for(const part of spans(el,d)){
   const {node,start,end,atomic}=part;
   if(!range.intersectsNode(node))continue;
   const left=!atomic&&range.startContainer===node?start+range.startOffset:start;
   const right=!atomic&&range.endContainer===node?start+range.endOffset:end;
   if(right>left){from??=left;to=right}
  }
  if(from===null||!d.text.slice(from,to).trim())return null;
  const selected=make(d,from,to);
  return valid(selected)?selected:null;
 }
 function selection(){
  const s=window.getSelection();
  if(!s||s.rangeCount!==1||s.isCollapsed)return null;
  const range=s.getRangeAt(0);
  return anchor(range.startContainer,range);
 }
 function locate(a){
  const b=resolve(a).anchor;if(!b)return null;
  const targets=visible.get(key(b.scope,b.id,b.path))||[];
  return targets.find(el=>el.isConnected&&el.getClientRects().length)||targets.find(el=>el.isConnected)||null;
 }
 function reveal(a){
  const b=resolve(a).anchor;
  const el=b&&locate(b);if(!el)return null;
  for(let p=el.parentElement;p&&p!==main;p=p.parentElement)if(p.matches('details'))p.open=true;
  if(el.matches('.term-text[hidden]')){
   const box=el.closest('.glossary'),i=[...box.querySelectorAll('.term-text')].indexOf(el);
   box.querySelectorAll('.term')[i]?.click();
  }
  const d=bindings.get(el);
  if(!el.getClientRects().length)return null;
  el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  let rect=el.getBoundingClientRect();
  if(!d.atomic&&b.quote){
   const part=spans(el,d).find(p=>p.start<=b.start&&p.end>b.start);
   if(part){
    if(part.atomic)rect=part.node.getBoundingClientRect();
    else{
     const r=document.createRange();r.setStart(part.node,b.start-part.start);r.setEnd(part.node,b.start-part.start+1);
     rect=r.getBoundingClientRect();
    }
   }
  }
  const edge=Math.max(0,...[...document.querySelectorAll('header,.study-tools,#prep-reading-bar')].filter(e=>
   ['fixed','sticky'].includes(getComputedStyle(e).position)).map(e=>e.getBoundingClientRect().bottom));
  const y=edge+Math.max(30,(innerHeight-edge)*.3);
  window.scrollBy({top:rect.top-y,behavior:'instant'});
  return el;
 }

 function reset(el){
  delete el.dataset.kIds;
  delete el.dataset.libCount;
  delete el.dataset.kColor;
  delete el.dataset.kOverlap;
  if(!el.querySelector('mark.k-stroke,[data-k-inline]'))return;
  for(const token of el.querySelectorAll('[data-k-inline]')){
   delete token.dataset.kInline;delete token.dataset.kColor;delete token.dataset.kIds;delete token.dataset.kOverlap;
  }
  const parents=new Set();
  for(const mark of el.querySelectorAll('mark.k-stroke')){
   parents.add(mark.parentNode);
   mark.replaceWith(document.createTextNode(mark.textContent));
  }
  for(const p of parents)p.normalize();
 }
 function colour(el,items){
  const c=items.at(-1).color;
  el.dataset.kColor=colours.includes(c)?c:'yellow';
  if(items.length>1)el.dataset.kOverlap=String(items.length);
 }
 function strokes(el,d,items){
  if(d.atomic){colour(el,items);return}
  for(const part of spans(el,d)){
   const {node,start,end}=part;
   const lines=items.filter(({anchor:a})=>a.start<end&&a.end>start);
   if(!lines.length)continue;
   if(part.atomic){
    node.dataset.kInline='';node.dataset.kIds=lines.map(x=>x.id).join(' ');colour(node,lines);continue;
   }
   // Split at all boundaries once. Adjacent and overlapping highlights do
   // not nest, and removing one never erases the text or another annotation.
   const edges=[...new Set([start,end,...lines.flatMap(({anchor:a})=>[Math.max(start,a.start),Math.min(end,a.end)])])].sort((a,b)=>a-b);
   const fragment=document.createDocumentFragment();
   for(let i=1;i<edges.length;i++){
    const from=edges[i-1],to=edges[i],value=d.text.slice(from,to);
    const active=lines.filter(({anchor:a})=>a.start<=from&&a.end>=to);
    if(!active.length){fragment.append(value);continue}
    const mark=document.createElement('mark');
    mark.className='k-stroke';mark.dataset.kIds=active.map(x=>x.id).join(' ');colour(mark,active);
    mark.textContent=value;fragment.append(mark);
   }
   node.replaceWith(fragment);
  }
 }
 function paint(items,hide=false){
  records=items;hidden=hide;
  for(const el of decorated)if(el.isConnected)reset(el);
  decorated.clear();
  const byElement=new Map();
  for(const row of items){
   const a=resolve(row.anchor).anchor;if(!a)continue;
   for(const el of visible.get(key(a.scope,a.id,a.path))||[]){
    if(!el.isConnected)continue;
    if(!byElement.has(el))byElement.set(el,[]);
    byElement.get(el).push({...row,anchor:a});
   }
  }
  for(const [el,group] of byElement){
   decorated.add(el);el.dataset.kIds=group.map(row=>row.id).join(' ');
   if(!hidden)el.dataset.libCount=String(group.length);
   const lines=group.filter(row=>row.kind==='highlight'&&row.anchor.quote);
   if(!hidden&&lines.length)strokes(el,bindings.get(el),lines);
  }
 }
 return {setup,mount,valid,anchor,selection,resolve,locate,reveal,paint,index,searchIndex,point};
})();
