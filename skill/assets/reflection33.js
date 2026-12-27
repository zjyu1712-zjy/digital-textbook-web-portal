// Optional, local-only reasoning journal. Keep branches if two tabs edit the same entry.
window.DTHReflection=(()=>{
 'use strict';
 const fields={prediction:'先写下你的判断和理由',correction:'核对后，你会改哪一步？',drill:'只练这一步'};
 const sessions=new Map();
 const input=k=>'<label class="reflect-input">'+fields[k]+'<textarea disabled rows="2" maxlength="4000" data-reflect="'+k+'" placeholder="可以跳过 · 不计分"></textarea></label>';
 function panel(g,esc){
  const t=g.support;if(!t)return '';
  const text=k=>'<span data-support="'+k+'">'+esc(t[k])+'</span>';
  const practice=g.changeCase?.practiceId;
  return '<div class="reflection"><details class="study-support"><summary>我卡在这里</summary><small>AI 辅助 · 另举一例</small>'+
   '<p>'+text('concept')+'</p><p><b>换个例子　</b>'+text('example')+'</p><p><b>容易错在　</b>'+text('pitfall')+'</p>'+
   '<button class="secondary support-step" type="button">回看推理 · '+esc(g.whySteps[t.step].question)+'</button>'+
   '<p>'+text('task')+'</p>'+input('drill')+'<details class="support-solution"><summary>核对这一步</summary><p>'+text('solution')+'</p>'+
   (practice?'<a class="support-try" href="#question/'+esc(practice)+'">回原题试试 →</a>':'')+'</details></details>'+
   '<div class="reflect-bar" hidden><small role="status"></small><button type="button" class="secondary reflect-new">再想一次</button>'+
   '<button type="button" class="secondary reflect-toggle" aria-expanded="false">看记录</button></div><div class="reflect-log" hidden></div></div>';
 }
 function valid(e,id){
  const str=k=>typeof e[k]==='string';
  return e.type==='reflection-v1'&&e.courseId===id&&str('sectionId')&&!!e.sectionId&&str('edition')&&
    str('version')&&/^[0-9a-f]{64}$/.test(e.version)&&str('prompt')&&str('task')&&!!e.task&&
    str('at')&&Number.isFinite(Date.parse(e.at))&&str('parentId')&&e.parentId!==e.id&&
    ['viewed','checked'].every(k=>typeof e[k]==='boolean')&&(!e.correction||e.viewed)&&
    Object.keys(fields).every(k=>str(k)&&e[k].length<=4000);
 }
 const dirty=()=>[...sessions.values()].some(s=>s.changed||s.writing);
 const unsaved=()=>[...sessions.values()].filter(s=>s.changed||s.writing).map(s=>({...s.data}));
 const flush=async()=>{await Promise.all([...sessions.values()].map(save))};
 // A synchronous per-tab recovery copy bridges a reload before IndexedDB commits.
 const recoveryKey=d=>'dth:reflection:'+JSON.stringify([DTH.course.id,d.sectionId,d.version]);
 function cache(d){try{sessionStorage.setItem(recoveryKey(d),JSON.stringify(d))}catch{}}
 function recover(s){
  try{
   const d=JSON.parse(sessionStorage.getItem(recoveryKey(s.data)));
   if(!d||d.version!==s.data.version||d.sectionId!==s.data.sectionId||d.prompt!==s.data.prompt||d.task!==s.data.task||
    !valid({...d,id:'temporary',courseId:DTH.course.id,type:'reflection-v1',at:new Date().toISOString()},DTH.course.id))return;
   const existing=s.rows.find(row=>Object.keys(s.data).every(k=>row[k]===d[k]));
   if(existing){sessionStorage.removeItem(recoveryKey(s.data));return}
   for(const k of Object.keys(s.data))s.data[k]=d[k];
   s.changed=true;s.rev++;
  }catch{}
 }
 async function save(s){
  clearTimeout(s.timer);
  if(s.writing)return s.writing;
  if(!s.changed)return;
  DTH.pending++;
  s.writing=(async()=>{
   while(s.changed){
    const rev=s.rev;
    if(!DTH.db?.writable||s.failedRead)throw Error('请在备份区导出未保存的预测与订正草稿');
    const entry=await DTH.db.event('reflection-v1',{...s.data});
    s.rows.unshift(entry);
    s.data.parentId=entry.id;
    s.changed=s.rev!==rev;
    if(s.changed)cache(s.data);
    else try{sessionStorage.removeItem(recoveryKey(s.data))}catch{}
   }
  })();
  try{await s.writing}
  catch(err){s.changed=true;throw err}
  finally{s.writing=null;DTH.pending--;s.paint?.()}
 }
 function mount(box,book,sid,g,back){
  const pick=sel=>box.querySelector(sel),panel=pick('.study-support'),solution=pick('.support-solution'),
   compare=pick('.case-compare details'),bar=pick('.reflect-bar'),status=bar.querySelector('small'),again=pick('.reflect-new'),
   toggle=pick('.reflect-toggle'),log=pick('.reflect-log'),inputs=[...box.querySelectorAll('[data-reflect]')];
  const version=book.reflectionVersions[sid],blank=()=>({sectionId:sid,version,edition:String(book.version),
    prompt:g.changeCase?.prompt||'',task:g.support.task,prediction:'',correction:'',drill:'',viewed:false,checked:false,parentId:''});
  pick('.support-step').onclick=()=>{
   const target=box.querySelectorAll('.why-step')[g.support.step];
   if(target){target.open=true;target.querySelector('summary').focus({preventScroll:true});target.scrollIntoView({block:'center'})}
  };
  if(back){panel.open=back.support;solution.open=back.solution}
  let s,opening=false;
  function history(){
   log.replaceChildren();
   const parents=new Set(s.rows.map(e=>e.parentId));
   for(const row of s.rows){
    if(parents.has(row.id))continue;
    const entry=document.createElement('article');
    entry.textContent=[new Date(row.at).toLocaleString()+' · '+row.edition+(row.version!==version?' · 旧讲解':''),
     row.prompt,row.prediction&&'预测　'+row.prediction,row.viewed?'已看推理':'未看推理',row.correction&&'订正　'+row.correction,
     row.task,row.drill&&'练习　'+row.drill,row.checked?'已看局部解答':'未看局部解答'].filter(Boolean).join('\n');
    log.append(entry);
   }
  }
  function paint(){
   if(!s||!box.isConnected)return;
   const locked=s.data.viewed||s.data.checked;
   bar.hidden=!s.changed&&!s.rows.length&&!s.failedRead&&!locked;
   status.textContent=s.failedRead?'读取失败 · 输入仅留在本页':s.changed?
     (s.writing?'正在保存':'尚未保存 · 可在备份区导出草稿'):s.data.parentId?'预测与练习已保存在本机 · 不计分':locked?'已展开讲解 · 可另开一轮练习':'记录保留 · 新一轮不计分';
   toggle.hidden=!s.rows.length;again.hidden=!s.data.parentId&&!locked;again.disabled=s.changed||!!s.writing;
   for(const el of inputs){
    el.disabled=false;const k=el.dataset.reflect;
    el.readOnly=(k==='prediction'&&s.data.viewed)||(k==='drill'&&s.data.checked);
   }
   if(!log.hidden)history();
  }
  function fill(){
   for(const el of inputs)el.value=s.data[el.dataset.reflect];
   paint();
  }
  function write(now){
   cache(s.data);s.changed=true;s.rev++;clearTimeout(s.timer);paint();
   if(now)save(s).catch(()=>paint());
   else s.timer=setTimeout(()=>save(s).catch(()=>paint()),350);
  }
  async function start(){
   if(opening)return;opening=true;
   DTH.pending++;
   try{
    for(const [key,other] of sessions)if(!other.changed&&!other.writing&&!other.box.isConnected)sessions.delete(key);
    let current=sessions.get(sid);
    if(!current?.changed&&!current?.writing){
     current={rows:[],rev:0,data:blank()};
     try{
      if(!DTH.db)throw Error();
      current.rows=(await DTH.db.list('events')).filter(e=>e.type==='reflection-v1'&&e.sectionId===sid&&valid(e,book.id))
       .sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
      const parent=new Set(current.rows.map(e=>e.parentId));
      const last=current.rows.find(e=>e.version===version&&!parent.has(e.id));
      if(last){
       for(const key of [...Object.keys(fields),'viewed','checked'])current.data[key]=last[key];
       current.data.parentId=last.id;
      }
     }catch{current.failedRead=true}
     recover(current);
    }
    if(!box.isConnected)return;
    s=current;s.box=box;s.paint=paint;sessions.set(sid,s);
    fill();if(s.changed)save(s).catch(()=>paint());
    again.onclick=async()=>{
     if(s.changed||s.writing)return;
     s.data=blank();if(compare)compare.open=false;solution.open=false;log.hidden=true;toggle.setAttribute('aria-expanded','false');
     fill();write(true);
    };
    toggle.onclick=()=>{log.hidden=!log.hidden;toggle.setAttribute('aria-expanded',String(!log.hidden));if(!log.hidden)history()};
    for(const el of inputs){
     el.oninput=()=>{if(!el.readOnly){s.data[el.dataset.reflect]=el.value;write(false)}};
     el.onchange=()=>save(s).catch(()=>paint());
    }
    const reveal=(el,k)=>{
     if(!el)return;
     const check=()=>{
      if(!el.open||s.data[k])return;
      s.data[k]=true;paint();
      // Passive reading never creates a study attempt or starts a journal.
      if(s.changed||s.data.parentId||inputs.some(t=>t.value))write(true);
     };
     el.addEventListener('toggle',check);check();
    };
    reveal(compare,'viewed');reveal(solution,'checked');
   }finally{DTH.pending--}
  }
  box.addEventListener('toggle',()=>{if(box.open)start()});
  if(box.open)start();
 }
 window.addEventListener('pagehide',()=>flush().catch(()=>{}));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush().catch(()=>{})});
 return {input,panel,mount,valid,dirty,flush,unsaved};
})();
