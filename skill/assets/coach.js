/* A comparison inside the current explanation. No assessment, clock or learner writes. */
window.DTHCoach=(()=>{
 'use strict';
 function panel(c,esc){
  if(!c)return '';
  const pick=c.choices.map((x,i)=>'<button type="button" aria-pressed="false" data-compare="'+i+'">'+
   '<span aria-hidden="true">'+String.fromCharCode(65+i)+'</span>'+esc(x.label)+'</button>').join('');
  return '<div class="coach" data-k-skip><b class="coach-flag">换个条件想一想 · AI 辅助</b>'+
   '<p class="coach-prompt">'+esc(c.prompt)+'</p><div role="group" aria-label="'+esc(c.prompt)+'" class="coach-pick">'+pick+
   '</div><p class="coach-reason" role="status" hidden></p><details class="coach-path"><summary>看推理与适用范围</summary>'+
   '<ol>'+c.steps.map(step=>'<li>'+esc(step)+'</li>').join('')+'</ol><div class="coach-limit"><strong>注意条件</strong> '+esc(c.boundary)+'</div>'+
   (c.practiceId?'<a class="coach-try" href="#question/'+esc(c.practiceId)+'">带着方法做一道题 →</a>':'')+
   '</details></div>';
 }
 function mount(box,c){
  if(!c)return;
  const group=box.querySelector('.coach'),output=group.querySelector('.coach-reason');
  const items=group.querySelectorAll('[data-compare]');
  for(const btn of items)btn.onclick=()=>{
   const x=c.choices[Number(btn.dataset.compare)];
   for(const item of items)item.setAttribute('aria-pressed',String(item===btn));
   output.hidden=false;output.dataset.fits=String(x.fits);
   output.textContent=(x.fits?'这个判断成立。':'再想一步。')+x.why;
  };
 }
 async function home(ctx){
  const host=ctx.main.querySelector('#study-home'),panel=host?.querySelector('.plan-entry');
  if(!panel||!ctx.D.db)return;
  // Reuse the exact scope, day and estimates of the planner. A read failure
  // leaves the original navigation intact, including the backup entry.
  try{
   const data=await DTHPlan.collect(ctx);
   if(!ctx.isCurrent(ctx.seq))return;
   const v=DTHPlan.agenda(data),top=v.tasks[0],note=panel.querySelector('span');
   if(!note)return;
   note.textContent=!v.daily?'今天休息 · 仍可自由学习':top?
    '建议 '+v.tasks.length+' 项 · 约 '+v.tasks.reduce((a,t)=>a+t.minutes,0)+' 分钟':
    (v.used>=v.daily?'今日安排已完成':'可自由阅读或检测');
   if(top){
    const hint=document.createElement('small');
    hint.className='coach-next';
    hint.textContent=(top.resume?'接着完成':'建议先学')+'　'+top.title;
    note.append(hint);
   }
   panel.classList.add('has-agenda');
  }catch{const hint=panel.querySelector('span');if(hint)hint.textContent='安排暂时无法读取，请打开今日学习核对。'}
 }
 return {panel,mount,home};
})();
