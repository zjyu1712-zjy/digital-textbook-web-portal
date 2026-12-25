/* Voluntary practice never increments a submission count. Keep a readable history even
   after a question has moved, changed version or been removed from a later edition. */
window.DTHActive=(()=>{
 'use strict';
 const names={steps:'分步练习',variant:'变式训练',hint:'原题提示',cause:'错因复盘',recall:'主动回忆',predict:'先预测',card:'个人回忆卡'};
 const actions={submit:'已核对',hint:'查看提示',reveal:'查看思路',mark:'记录',rate:'自评',reset:'重新开始',delete:'移除',draft:'草稿'};
 const plain=v=>typeof v==='string'||typeof v==='number'?String(v):'';
 function rich(value,esc,math){
  return plain(value).split(/(\$[^$\n]+\$)/g).map((v,i)=>i%2?math(v.slice(1,-1),false):esc(v)).join('');
 }
 function launch(ctx){
  const {main,course,link,esc}=ctx;
  const items=[];
  for(const c of course.chapters)for(const s of c.sections){
   if(course.active?.sections?.[s.id]?.predict)items.push({s,c});
  }
  const home=main.querySelector('#study-home');
  if(!items.length||!home)return;
  const nav=document.createElement('details');
  nav.className='active-start';
  nav.innerHTML='<summary>先预测，再读讲解 <span>· '+items.length+' 个情境</span></summary><div>'+
   items.map(({s,c},i)=>link('predict/'+c.id+'/'+s.id,(i+1)+'　'+(c.sections.length===1?c.title:'第 '+(course.chapters.indexOf(c)+1)+' 章 · 第 '+(c.sections.indexOf(s)+1)+' 节'))).join('')+'</div>';
  home.append(nav);
 }
 function journal(ctx,qid,all){
  const {store,main,esc,link,math,course}=ctx;
  const rows=all.filter(v=>v.type==='active-v1'&&v.courseId===course.id&&v.key&&v.data);
  const seen=new Set(),entries=[];
  for(const r of rows.slice().reverse()){
   const k=store.currentKey(r.key),id=k?.target||r.key.target;
   if(qid&&(r.key.scope!=='question'||qid!==id))continue;
   const token=JSON.stringify([id,r.key.kind,r.key.version,r.key.id,r.key.attempt]);
   if(r.action==='draft'&&seen.has(token))continue;
   seen.add(token);entries.push({r,k});
  }
  if(!entries.length)return;
  const qs=new Map(course.questions.map(q=>[q.id,q]));
  const ss=new Map(course.chapters.flatMap(c=>c.sections.map(s=>[s.id,{s,c}])));
  const host=document.createElement('details');host.className='active-log';
  host.innerHTML='<summary>主动学习记录 · '+entries.length+'</summary><p>显示每次核对、提示和最新未完成的草稿。与原题提交分开保存。</p><div class="active-items"></div><button type="button" class="secondary">查看更多记录</button>';
  const list=host.querySelector('.active-items'),button=host.querySelector('button');
  function render({r,k}){
   const data=r.data,key=r.key,id=k?.target,q=qs.get(id),section=ss.get(id),personal=key.scope==='note';
   const point=key.kind==='recall'&&key.id.startsWith('item:');
   const match=point&&course.recallItems?.find(i=>i.sectionId===id&&'item:'+i.id===key.id);
   const outdated=!personal&&(!k||(point?match?.version:course.activeVersions?.[id])!==key.version);
   const step=Array.isArray(data.items)?data.items.find(item=>item?.id===data.itemId):null;
   const label=plain(data.questionLabel)||(!outdated&&q?q.number+' · '+q.title:!outdated&&section?section.s.title:'');
   const prompt=plain(step?.prompt)||plain(data.prompt);
   const input=plain(step?.input)||plain(data.input)||plain(data.detail);
   const state=plain(step?.status||data.status),result={correct:'符合参考值 · 非官方参考判定',incorrect:'与参考值不同 · 非官方参考判定',self:'自评对照'};
   const details=[r.action==='submit'&&Object.hasOwn(result,state)&&result[state],input&&'我的回答　'+input,plain(data.choice)&&'预测　'+plain(data.choice),key.kind==='predict'&&plain(data.reason)&&'理由　'+plain(data.reason),
    plain(step?.rating||data.rating),plain(data.cause),plain(data.targetLabel),r.action==='hint'&&'已用提示 '+(plain(step?.hints)||plain(data.hints)||plain(data.hintCount)||1)].filter(Boolean);
   const jump=outdated?'旧版记录 · 未计入当前训练':personal?link('library','回到知识库'):
    q?link('question/'+q.id,'回到题目'):section?link((key.kind==='predict'?'predict/':'recall/')+section.c.id+'/'+id+(match?'/'+match.id:''),'返回训练'):'';
   return '<article><small>'+esc(names[key.kind])+' · '+esc(actions[r.action])+'　'+esc(new Date(r.at).toLocaleString('zh-CN'))+'</small>'+
    '<strong>'+esc(label)+'</strong>'+(prompt?'<div>'+rich(prompt,esc,math)+'</div>':'')+
    details.map(text=>'<p>'+rich(text,esc,math)+'</p>').join('')+'<small>'+jump+'</small></article>';
  }
  let i=0;
  function more(){
   list.insertAdjacentHTML('beforeend',entries.slice(i,i+15).map(render).join(''));
   i+=15;button.hidden=i>=entries.length;
  }
  more();
  button.onclick=more;
  const first=main.querySelector('.history-card');
  if(first)first.before(host);else main.append(host);
 }
 function counts(course){
  const a=course.validation?.active;
  if(!a||!Object.keys(a).length)return '';
  return '<details class="active-start"><summary>主动学习 · 训练范围与来源</summary><p>根据相应小节与原题制作的 AI 辅助训练，使用时无需联网。'+
   '预测 '+(a.predict||0)+' 项，专项回忆 '+(a.recall||0)+' 项，知识点回忆 '+(a.recallItems||0)+' 项，原题提示 '+(a.hints||0)+' 条，分步练习共 '+(a.steps||0)+' 步，关联已有题 '+(a.linked||0)+' 次，AI 自编变式 '+(a.aiVariants||0)+' 道。未配置专项回忆的小节仍可按原文自评。训练不计入原题覆盖和正式提交。</p></details>';
 }
 function support(a,events){
  const usage=new Set();
  for(const r of events){
   if(r.type!=='active-v1'||r.courseId!==a.courseId||r.data?.afterSubmission||(r.key?.attempt||r.data?.attempt)!==a.id)continue;
   if(r.key.kind==='hint'&&r.action==='hint')usage.add('用过原题提示');
   if(r.key.kind==='steps'&&['submit','reveal','hint'].includes(r.action))usage.add('用过分步辅助');
  }
  return usage.size?[...usage].join('、'):a.trainingTracking===1?'本次未用提示或分步辅助':'旧记录未跟踪提示';
 }
 return {launch,journal,counts,rich,support};
})();
