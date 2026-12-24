/* Reader appearance belongs to the book's existing settings table. No answer records are changed. */
window.DTHPreferences=(()=>{
 'use strict';
 const root=document.documentElement, get=id=>document.getElementById(id);
 const key='reader:preferences', compact=matchMedia('(max-width:759px)');
 const palettes={white:'经典白',paper:'暖纸',mint:'浅绿',mist:'雾蓝灰',dark:'深色'};
 const choices={
  theme:['阅读主题',palettes],
  font:['字体',{system:'系统字体',sans:'黑体',serif:'宋体'}],
  width:['正文宽度',{narrow:'窄版',standard:'标准',wide:'宽版'}],
  emphasis:['重点提示',{soft:'柔和',normal:'适中',strong:'醒目'}]
 };
 const sliders={
  size:['正文字号',15,26,1,' px'], leading:['行距',1.5,2.4,.1,' 倍'], spacing:['段落间距',8,32,2,' px'],
  heading:['标题大小',85,125,5,'%'], math:['公式大小',85,150,5,'%']
 };
 const defaults={theme:'white',font:'system',width:'standard',emphasis:'normal',size:null,leading:1.9,spacing:16,heading:100,math:100};
 const faces={system:'-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
  sans:'"Heiti SC","SimHei","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif',
  serif:'"Songti SC","STSong","SimSun","Noto Serif CJK SC",serif'};
 const widths={narrow:'760px',standard:'950px',wide:'1180px'};
 let prefs={...defaults},large=false,legacyKey,queue=Promise.resolve(),revision=0,dialog,zoom,trigger;
 function decode(values){
  // Only numeric ranges and known keys may reach CSS or the menu, including after an import.
  const safe={...defaults};
  if(values&&typeof values==='object'&&!Array.isArray(values)){
   for(const [k,[,options]] of Object.entries(choices)){
    if(typeof values[k]==='string'&&Object.hasOwn(options,values[k]))safe[k]=values[k];
   }
   for(const [k,[,min,max,step]] of Object.entries(sliders)){
    const n=values[k];
    if(Number.isFinite(n)&&n>=min&&n<=max)safe[k]=Number((min+Math.round((n-min)/step)*step).toFixed(1));
   }
  }
  return safe;
 }
 function size(){
  const baseline=prefs.size??(compact.matches?16:17);
  return large?Math.min(26,baseline+(compact.matches?3:4)):baseline;
 }
 function select(name){
  const [label,options]=choices[name];
  const items=Object.entries(options).map(([id,text])=>'<option value="'+id+'">'+text+'</option>').join('');
  return '<label class="pref-select" for="pref-'+name+'">'+label+'<select id="pref-'+name+'">'+items+'</select></label>';
 }
 function slider(name){
  const [label,min,max,step]=sliders[name];
  return '<label class="pref-slider" for="pref-'+name+'"><span>'+label+'</span>'+
   '<input type="range" id="pref-'+name+'" min="'+min+'" max="'+max+'" step="'+step+'">'+
   '<output for="pref-'+name+'" id="pref-out-'+name+'"></output></label>';
 }
 function render(){
  for(const k of Object.keys(choices))get('pref-'+k).value=prefs[k];
  for(const [k,[,,,,unit]] of Object.entries(sliders)){
   const v=k==='size'?size():prefs[k],el=get('pref-'+k);
   el.value=v;el.setAttribute('aria-valuetext',v+unit);
   get('pref-out-'+k).textContent=v+unit;
  }
  for(const b of dialog.querySelectorAll('[data-palette]'))b.setAttribute('aria-pressed',String(b.dataset.palette===prefs.theme));
  zoom.setAttribute('aria-pressed',String(large));
  zoom.setAttribute('aria-label',large?'还原阅读字号':'放大阅读字号');
  zoom.disabled=prefs.size===26&&!large;
 }
 function apply(keepPosition=true){
  const anchor=keepPosition&&window.DTHStudy?.capture();
  root.dataset.theme=prefs.theme;
  root.dataset.emphasis=prefs.emphasis;
  root.dataset.readWidth=prefs.width;
  root.classList.toggle('reader-large',large);
  const vars={read:size()+'px','read-width':widths[prefs.width],'read-face':faces[prefs.font],
   'read-leading':prefs.leading,'read-space':prefs.spacing+'px','read-heading':prefs.heading/100,'read-math':prefs.math/100};
  for(const [name,value] of Object.entries(vars))root.style.setProperty('--'+name,value);
  render();
  if(anchor)window.DTHStudy?.restore(anchor);
 }
 function message(text,warning=false){
  const status=get('pref-status');
  status.textContent=text;status.classList.toggle('pref-issue',warning);
  trigger.classList.toggle('pref-issue',warning);
  trigger.title=warning?'阅读设置 · '+text:'阅读设置';
 }
 function save(){
  const D=window.DTH,token=++revision,record={id:key,values:{...prefs},large};
  if(!D.db?.writable){message('设置未保存，当前页面临时生效',true);return}
  D.pending++;message('正在保存设置…');
  queue=queue.then(async()=>{
   // Superseded slider positions need no transaction; never publish stale success.
   if(token!==revision)return;
   await D.db.put('settings',record);
   if(token===revision){
    try{sessionStorage.setItem(legacyKey,record.large?'1':'0')}catch{}
    message('已保存到本书');
   }
  }).catch(()=>{if(token===revision)message('设置未保存，请检查本地存储',true)}).finally(()=>{D.pending--});
 }
 function update(next,expanded){
  prefs=decode(next);large=expanded;
  apply();
  save();
 }
 function setup(courseId,closeMenu){
  legacyKey='dth:reader:zoom:'+courseId;
  // A drawer is an overlay, not a transparent route into the lesson behind it.
  const dismiss=document.createElement('button');
  dismiss.id='reader-dismiss';dismiss.type='button';dismiss.tabIndex=-1;
  dismiss.setAttribute('aria-label','收起目录');
  document.body.append(dismiss);
  dismiss.onclick=()=>{closeMenu();get('reader-menu').focus({preventScroll:true})};
  const drawer=matchMedia('(max-width:930px)');
  drawer.addEventListener('change',closeMenu);
  const syncDrawer=()=>{get('main').inert=document.body.classList.contains('nav-open')};
  new MutationObserver(syncDrawer).observe(document.body,{attributes:true,attributeFilter:['class']});
  zoom=get('read-zoom');
  zoom.disabled=true;
  zoom.insertAdjacentHTML('afterend','<button type="button" id="read-prefs" aria-haspopup="dialog" aria-controls="reader-preferences" aria-label="阅读设置" title="阅读设置" disabled>'+
   '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 7h4m6 0h8M3 17h8m6 0h4"/><circle cx="10" cy="7" r="3"/><circle cx="14" cy="17" r="3"/></svg><span>阅读设置</span></button>');
  trigger=get('read-prefs');
  dialog=document.createElement('dialog');dialog.id='reader-preferences';dialog.setAttribute('aria-labelledby','pref-title');
  const swatches=Object.entries(palettes).map(([id,name])=>'<button type="button" data-palette="'+id+'" aria-label="'+name+'" title="'+name+'"><span aria-hidden="true">文</span></button>').join('');
  dialog.innerHTML='<div class="pref-head"><h2 id="pref-title">阅读设置</h2><button id="pref-close" type="button" aria-label="关闭阅读设置" autofocus>×</button></div>'+
   '<div class="pref-body"><div class="pref-colors">'+select('theme')+'<div role="group" aria-label="快捷换色">'+swatches+'</div></div>'+
   '<p id="pref-preview">先观察，再推理。</p>'+
   '<div class="pref-layout">'+select('font')+select('width')+select('emphasis')+'</div>'+
   '<div class="pref-scales">'+Object.keys(sliders).map(slider).join('')+'</div></div>'+
   '<div class="pref-tail"><span id="pref-status" role="status"></span><button id="pref-reset" type="button" class="secondary">恢复默认</button></div>';
  document.body.append(dialog);
  trigger.onclick=()=>{closeMenu();dialog.showModal();dialog.querySelector('.pref-body').scrollTop=0};
  get('pref-close').onclick=()=>dialog.close();
  dialog.onclose=()=>trigger.focus({preventScroll:true});
  dialog.onclick=e=>{
   if(e.target===dialog){
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
   }
   const swatch=e.target.closest('[data-palette]');
   if(swatch)update({...prefs,theme:swatch.dataset.palette},large);
  };
  dialog.oninput=e=>{
   const el=e.target,k=el.id.slice(5);
   if(Object.hasOwn(defaults,k))update({...prefs,[k]:el.type==='range'?el.valueAsNumber:el.value},k!=='size'&&large);
  };
  get('pref-reset').onclick=()=>update(defaults,false);
  zoom.onclick=()=>update(prefs,!large);
  compact.addEventListener('change',()=>apply(false));
  window.addEventListener('study-storage-readonly',()=>message('本地存储只读，后续设置不会保存',true));
 }
 async function boot(){
  await queue;
  let record,error=false;
  const db=window.DTH.db;
  try{record=await db?.get('settings',key)}catch{error=true}
  prefs=decode(record?.values);
  large=record?.large===true;
  if(!record)try{large=sessionStorage.getItem(legacyKey)==='1'}catch{}
  apply(false);trigger.disabled=false;
  if(!db?.writable||error)message(error?'读取失败，已用默认设置':'设置未保存，当前页面临时生效',true);
  else message(record?'已读取本书设置':'设置将保存在本书中');
 }
 return {setup,boot,flush:()=>queue,value:()=>({...prefs,size:size()})};
})();
