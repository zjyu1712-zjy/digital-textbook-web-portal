/* Shared chapter and preparation reader. The supplied lesson remains visible. */
window.DTHReader=(()=>{
 'use strict';
 const get=id=>document.getElementById(id);
 function teaser(chapter,esc){
  const guide=chapter.sections.find(s=>s.teaching)?.teaching;
  return guide?'<div class="chapter-hook">'+esc(guide.question)+'</div>':'';
 }
 function motif(t){
  const lab=t?.lab;
  if(lab?.kind!=='ratio'||lab.base>lab.current)return '';
  const grid=Array.from({length:100},(_,i)=>'<i class="'+(i<lab.base?'original':i<lab.current?'gain':'empty')+'"></i>');
  return '<div class="reader-motif" aria-hidden="true">'+grid.join('')+'</div>';
 }
 const paths={
  home:'M3 10L12 3L21 10V20H15V13H9V20H3Z',exercises:'M14 5l5 5M3 21l5-1L21 7l-4-4L4 16Z',
  search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0M15 15l6 6',
  history:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  menu:'M3 5h18M3 12h18M3 19h18',exams:'M6 3h9l4 4v14H6ZM9 12h7M9 16h5M14 3v5h5',
  mistakes:'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
  backup:'M3 15v5h18v-5M12 3v12M7 10l5 5 5-5', arrow:'M3 12h17m-6-6 6 6-6 6',
  sources:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1'
 };
 const icon=k=>'<svg class="ri" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>';
 const tones={definition:'定义',method:'方法',condition:'条件',mistake:'易错点',connection:'知识关联'};
 function paragraph(b,html){
  if(!Object.hasOwn(tones,b.tone))return '<p>'+html+'</p>';
  return '<div class="callout note-'+b.tone+'"><b>'+tones[b.tone]+'</b><p>'+html+'</p></div>';
 }
 function lesson(section,esc,math,blocks){
  const t=section.teaching;
  const body='<div class="lesson-body">'+blocks(section.blocks)+'</div>';
  if(!t)return body;
  const origin=t.origin==='ai'?'AI 辅助讲解':'据本节资料改编';
  const question=esc(t.question).replace(/([，。？！])(?=.{4})/g,'$1<wbr>').replace(/\d+(?:\.\d+)?%/g,x=>'<em>'+x+'</em>');
  const terms=(t.terms||[]).map((term,i)=>'<button type="button" class="term" aria-expanded="false" data-index="'+i+'">'+esc(term.label)+'</button>').join('');
  const glossary=terms?'<div class="glossary"><div class="term-bar"><span>点看释义</span>'+terms+'</div>'+
    t.terms.map(term=>'<div class="term-text" hidden><strong>'+esc(term.label)+'</strong>　'+esc(term.meaning)+'</div>').join('')+'</div>':'';
  const check=t.check?'<div class="reflect"><b>想一想</b><p>'+esc(t.check.prompt)+'</p><details><summary>看看思路</summary><p>'+esc(t.check.reason)+'</p></details></div>':'';
  return '<div class="tutorial"><div class="tutorial-origin">'+origin+'</div><h3 class="big-idea">'+question+'</h3>'+
   '<p class="tutorial-lead">'+esc(t.lead)+'</p>'+
   (t.experiment?DTHExperiments.render(t.experiment):'')+(t.lab?DTHLabs.render(t.lab,esc):'')+(t.story?DTHStory.render(t.story,esc,math):'')+glossary+
   '</div>'+body+check;
 }
 function menu(open){
  document.body.classList.toggle('nav-open',open);
  get('reader-menu').setAttribute('aria-expanded',String(open));
 }
 function setup(course,esc){
  const nav=get('nav'),header=document.querySelector('header'),aside=document.querySelector('aside');
  const links=Array.from(nav.querySelectorAll('a'));
  for(const a of links){
   const k=a.hash.slice(1);
   if(paths[k])a.insertAdjacentHTML('afterbegin',icon(k));
   else if(k.startsWith('chapter/')){
    const [number,...rest]=a.textContent.split(/\s+/);
    a.innerHTML='<b>'+esc(number)+'</b><span>'+esc(rest.join(' '))+'</span>';
   }
  }
  const group=title=>'<div class="reader-group">'+title+'</div>';
  let items=links[0].outerHTML;
  if(course.preparation)items+=group('学习单元')+course.preparation.units.map((u,i)=>
   '<a href="#prep-unit/'+esc(u.id)+'"><b>'+String(i+1).padStart(2,'0')+'</b><span>'+esc(u.title)+'</span></a>').join('');
  const chapters=links.filter(a=>a.hash.startsWith('#chapter/'));
  if(chapters.length)items+=group('章节目录')+chapters.map(a=>a.outerHTML).join('');
  nav.innerHTML=items+group('练习与记录')+links.slice(1+chapters.length).map(a=>a.outerHTML).join('');
  const logo='<svg class="reader-mark" width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M2 6Q10 5 15 10V28Q8 23 2 24Z" fill="#3956cf"/><path d="M30 6Q22 5 17 10V28Q24 23 30 24Z" fill="#617ef0"/><path d="M16 7C15 3 18 1 23 1Q22 7 16 7Z" fill="#f39a48"/></svg>';
  header.querySelector('.brand').insertAdjacentHTML('afterbegin',logo);
  aside.id='reader-side';
  header.insertAdjacentHTML('afterbegin','<button type="button" id="reader-menu" aria-controls="reader-side" aria-expanded="false" aria-label="打开或收起目录与搜索">'+icon('menu')+'</button>');
  header.insertAdjacentHTML('beforeend','<button type="button" id="read-zoom" aria-pressed="false" aria-label="放大阅读字号" title="放大或还原阅读字号"><small>A</small>A</button>');
  const status=get('storage-state');
  new MutationObserver(()=>status.classList.toggle('problem',status.textContent!=='本地存储可用')).observe(status,{childList:true,subtree:true,characterData:true});
  aside.querySelector('label[for=search]').insertAdjacentHTML('beforeend',icon('search'));
  get('search').placeholder='搜索知识与题目';
  get('reader-menu').onclick=()=>menu(!document.body.classList.contains('nav-open'));
  document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&document.body.classList.contains('nav-open')){menu(false);get('reader-menu').focus()}
  });
  get('main').addEventListener('click',()=>menu(false));
  const zoom=get('read-zoom'),zoomKey='dth:reader:zoom:'+course.id;
  // A tab-only presentation preference. No study records are written here.
  function size(large){
   document.documentElement.classList.toggle('reader-large',large);
   zoom.setAttribute('aria-pressed',String(large));
  }
  try{size(sessionStorage.getItem(zoomKey)==='1')}catch{}
  zoom.onclick=()=>{
   const large=!document.documentElement.classList.contains('reader-large');
   size(large);try{sessionStorage.setItem(zoomKey,large?'1':'0')}catch{}
  };
 }
 function begin(type,id){
  menu(false);
  document.body.dataset.view=type;
  const current='#'+type+(['chapter','prep-unit'].includes(type)?'/'+id:'');
  for(const a of get('nav').querySelectorAll('a')){
   if(a.hash===current)a.setAttribute('aria-current','page');
   else a.removeAttribute('aria-current');
  }
 }
 function mount(root){
  window.DTHExperiments?.mount(root);DTHLabs.mount(root);DTHStory.mount(root);
  for(const box of root.querySelectorAll('.glossary')){
   const buttons=box.querySelectorAll('.term'),defs=box.querySelectorAll('.term-text');
   buttons.forEach((button,i)=>button.onclick=()=>{
    const open=defs[i].hidden;
    buttons.forEach((b,j)=>{b.setAttribute('aria-expanded',String(j===i&&open));defs[j].hidden=!(j===i&&open)});
   });
  }
  const first=root.querySelector('.lesson .big-idea');
  const grid=root.querySelector('.chapter-grid'),progress=root.querySelector('[data-learning-progress]');
  if(grid&&progress&&grid.querySelector('.chapter-hook')&&DTH.course.scope.completeness!=='incomplete'&&DTH.course.chapters.length<=6)grid.after(progress);
  if(first&&first.closest('.lesson')===root.querySelector('.lesson'))first.closest('.lesson').classList.add('reader-opener');
 }
 return {setup,begin,lesson,paragraph,mount,teaser,motif};
})();
