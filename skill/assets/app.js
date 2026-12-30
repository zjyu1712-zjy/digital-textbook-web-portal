'use strict';
(()=>{
window.history.scrollRestoration='manual';
const course=JSON.parse(document.getElementById('course-data').textContent),main=document.getElementById('main');
// Expand shared URIs by reference before producing historical snapshots. Each book
// retains its original block shape; decoding still happens in the selected view.
if(course.imagePool){
 const fill=bs=>{for(const b of bs||[]){
  if(b.type==='details')fill(b.blocks);
  if(b.type==='image'&&Object.hasOwn(b,'imageRef')){
   const slot=course.imagePool[b.imageRef];
   if(!slot||!Number.isSafeInteger(b.imageRef)||slot.type!=='image')throw Error('教材图片引用无效');
   delete b.imageRef;b.data=slot.data;
  }
 }};
 for(const c of course.chapters)for(const s of c.sections)fill(s.blocks);
 for(const q of course.questions){fill(q.prompt);fill(q.answer?.blocks)}
 for(const paper of course.exams)fill(paper.instructions);
 delete course.imagePool;
}
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID(),clone=x=>structuredClone(x),canon=x=>JSON.stringify(x,Object.keys(x||{}).sort());
const AI='AI生成参考答案，非官方答案，请结合教材与课程要求核对。';
const labels={original:'原资料答案',teacher:'教师提供答案',unconfirmed:'来源未确认参考答案',ai:AI};
const qmap=new Map(course.questions.map(q=>[q.id,q]));
const D=window.DTH={course,ready:false,db:null,pending:0,go,renderBlocks:blocks};
const store=D.activeStore=DTHActiveStore.create(course,D);
D.activeVersion=target=>course.activeVersions?.[target.id]||String(target.version||course.version);
function context(seq,type,id,target){
 const entry=active;
 async function ensureDraft(){
  if(!entry||entry!==active||entry.retrying)throw Error('请返回原题继续。');
  if(!entry.submitted&&!entry.draft.rev){await save();await flushDraft()}
 }
 return {course,D,store,main,route,field,previewFormula,source,answerDisplay,esc,blocks,math,notice,link,go,canWrite,type,id,target,seq,isCurrent:s=>s===sequence,
    q:entry?.q,entry,ensureDraft};
}
function trainingDirty(){return window.DTHReflection?.dirty()||window.DTHQuiz?.dirty()||window.DTHPlan?.dirty()||DTHPractice.dirty()||DTHRecall.dirty()||store.dirty()}
async function trainingFlush(){await Promise.all([DTHPractice.flush(),DTHRecall.flush(),window.DTHQuiz?.flush(),window.DTHPlan?.flush()]);await store.flush()}
let active=null,sequence=0,returnTo=null,route='',memoryDrafts=new Map(),unsavedDraftIds=new Set(),positionTimer=null,notebookUpdate=false,mistakeFilters={chapter:'all',state:'review'};
function notice(t){const n=document.getElementById('notice');n.hidden=false;n.textContent=t;clearTimeout(n.timer);n.timer=setTimeout(()=>n.hidden=true,9000)}
function math(tex,display=true){try{return katex.renderToString(String(tex),{displayMode:display,throwOnError:true,trust:false,strict:'error',maxExpand:1000})}catch(e){return '<span class="katex-error">公式待核对：'+esc(tex)+'</span>'}}
function matrixTex(rows){return '\\begin{pmatrix}'+rows.map(r=>r.join('&')).join('\\\\')+'\\end{pmatrix}'}
function blocks(bs){return(bs||[]).map(b=>{
 switch(b.type){
 case 'paragraph':return DTHReader.paragraph(b,(Array.isArray(b.runs)?b.runs.map(r=>r.type==='math'?math(r.tex,false):esc(r.text)).join(''):esc(b.text)));
 case 'heading':return '<h3>'+esc(b.text)+'</h3>';
 case 'list':return '<ul>'+(b.items||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>';
 case 'math':return '<div class="formula">'+math(b.tex,b.display!==false)+'</div>';
 case 'matrix':return '<div class="formula">'+math(matrixTex(b.rows))+'</div>';
 case 'table':return '<div class="table-scroll'+((b.rows||[]).length>10?' tall-table':'')+'">'+(((b.rows||[]).length>10||(b.columns||[]).length>5)?'<button type="button" class="expand-table" data-k-skip aria-label="放大查看本表">放大表格</button>':'')+'<table><thead><tr>'+(b.columns||[]).map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+(b.rows||[]).map(r=>'<tr>'+r.map(x=>'<td>'+esc(x).replace(/=(?=[+−-]?\d)/g,'<wbr>=')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 case 'image':return /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(b.data||'')?'<figure><img decoding="async" src="'+b.data+'" alt="'+esc(b.alt)+'"><figcaption>'+esc(b.caption||b.alt)+'</figcaption></figure>':'<p class="warning">图片资源缺失，待核对。</p>';
 case 'details':return '<details><summary>'+esc(b.title)+'</summary>'+blocks(b.blocks)+'</details>';
 case 'diagram':return diagram(b);
 default:return '<p class="warning">不支持的内容组件，需修复后交付。</p>';
 }
}).join('')}
function diagram(b){const num=x=>Number.isFinite(Number(x))?Number(x):0;return '<figure><svg viewBox="0 0 640 360" role="img" aria-label="'+esc(b.alt||'模型示意图')+'"><path d="M65 25V310H610" stroke="currentColor" fill="none"/>'+ (b.lines||[]).map((l,i)=>'<polyline fill="none" stroke="'+['#23665d','#ac573b','#5f6d9c'][i%3]+'" stroke-width="3" points="'+(l.points||[]).map(p=>num(p[0])+','+num(p[1])).join(' ')+'"/>').join('')+(b.labels||[]).map(t=>'<text x="'+num(t.x)+'" y="'+num(t.y)+'" font-size="16">'+esc(t.text)+'</text>').join('')+'</svg><figcaption>'+esc(b.caption||b.alt)+'</figcaption></figure>'}
function source(rs){return '<details class="source"><summary>来源定位</summary><ul>'+(rs||[]).map(r=>'<li>'+esc(course.sources.find(s=>s.id===r.sourceId)?.title||r.sourceId)+' · '+esc(r.locator)+'</li>').join('')+'</ul></details>'}
function head(k,t,sub=''){return '<div class="eyebrow">'+esc(k)+'</div><h1>'+esc(t)+'</h1>'+(sub?'<p class="lead">'+esc(sub)+'</p>':'')}
function link(r,t,attr=''){return '<a href="#'+esc(r)+'" '+attr+'>'+esc(t)+'</a>'}
function makeNav(){document.getElementById('book-title').textContent=course.title;document.getElementById('nav').innerHTML=link('home','学习首页')+course.chapters.map((c,i)=>'<a href="#chapter/'+esc(c.id)+'">'+esc(`${String(i+1).padStart(2,'0')}  ${c.title}`)+' · '+esc(window.DTHQuality?.navStatus(course,c.id)||'待核对')+'</a>').join('')+link('exercises','例题与习题')+link('exams','试卷与样卷')+link('mistakes','错题本')+link('library','我的知识库')+link('history','学习历史')+link('backup','备份与恢复')+link('sources','来源与覆盖')}
async function flushDraft(){if(active?.chain)await active.chain;if(active?.error)throw active.error}
async function flush(){await window.DTHReflection?.flush();await trainingFlush();await flushDraft();if(preparation)await preparation.flush();await DTHLibrary.flush();await DTHStudy.flush();await DTHPreferences.flush()}
function status(text,error=false){const el=document.getElementById('question-status');if(el){el.textContent=text;el.classList.toggle('warning',error)}}
const canWrite=()=>!!D.db&&D.db.writable;
const readLesson=s=>DTHReader.lesson(s,esc,math,blocks);
const preparation=course.preparation?window.DTHPreparation.create({course,main,readLesson,renderBlocks:blocks,renderSource:source,link,head,escape:esc,getDB:()=>D.db,canWrite,go,flushDraft,isCurrent:seq=>seq===sequence,notice,setPending:delta=>D.pending+=delta}):null;
function storageMode(){const label=document.getElementById('storage-state');label.textContent=canWrite()?'本地存储可用':D.db?'本地记录只读 · 可查看与备份':'本地存储不可用 · 未保存';preparation?.syncStorageMode();if(!canWrite()){main.querySelectorAll('[data-field],#attachment,#answer-form button[type=submit],#retry,[data-self],[data-mistake-mark],[data-mistake-state],#import-file,#confirm-import').forEach(el=>el.disabled=true);if(active&&!active.error)status(D.db?'只读模式 · 已有记录可查看和备份，暂停保存与提交':'存储不可用 · 暂停保存与提交',true)}}
function gather(){const a={};if(!active)return a;for(const part of active.q.parts)for(const f of part.fields){const els=[...main.querySelectorAll('[data-field]')].filter(el=>el.dataset.field===f.id);
 if(['matrix','table','journal'].includes(f.kind)){a[f.id]=(f.rows||[]).map((r,ri)=>(f.columns||[]).map((c,ci)=>{const el=els.find(el=>+el.dataset.row===ri&&+el.dataset.col===ci);return el?el.value:(r[ci]??'')}));}
 else if(f.kind==='multiple')a[f.id]=els.filter(el=>el.checked).map(el=>el.value);
 else if(f.kind==='choice')a[f.id]=els.find(el=>el.checked)?.value??'';
 else a[f.id]=els[0]?.value??'';
 }return a}
function save(files=[]){const e=active;if(!e||e.submitted)return Promise.resolve();if(!canWrite()){e.error=Error('此入口不能写入，请保持页面并导出已有记录及未保存草稿');status('保存失败 · 当前不能写入，输入未可靠保存',true);return Promise.resolve()}const answers=gather(),at=new Date().toISOString();
 // Keep the input clock separate from the previous async write's result.
 if(!e.edits)e.edits=e.draft.partEdits||DTHQuiz.editTimes(e.q,[],{},e.draft.answers,e.draft.startedAt||e.draft.updatedAt||at);
 const partEdits=e.edits=DTHQuiz.editTimes(e.q,e.edits,e.lastAnswers||e.draft.answers,answers,at);
 e.lastAnswers=answers;
 const viewedAnswerVersion=e.viewedAnswerVersion??e.draft.viewedAnswerVersion;
 const viewedAt=e.viewedAt||e.draft.viewedAt,viewedAnswer=!!viewedAt||!!e.draft.viewedAnswer;
 e.draft.answers=clone(answers);memoryDrafts.set(e.q.id,clone(e.draft));unsavedDraftIds.add(e.q.id);D.pending++;status('正在保存…');
 const job=e.chain=(e.chain||Promise.resolve()).catch(()=>{}).then(async()=>{if(!canWrite())throw Error('此入口无法保存到浏览器，请保持页面并导出未保存草稿');
 // Keep selected files and their draft references on the same write chain.
 // The blob store can finish before the draft is linked. Neither a new text
 // edit, a quick submit nor a route change may overtake that second write.
 if(files.length){
  try{
   if(files.some(f=>!/^image\/(png|jpeg|webp|gif)$/.test(f.type)))throw Error('仅支持 PNG、JPEG、WebP、GIF');
   const added=[];
   for(const f of files)added.push((await D.db.addAttachment(f,f.name)).id);
   e.draft.attachments=[...e.draft.attachments,...added];
   e.attachmentError=null;
  }catch(err){
   e.attachmentError=Error('图片保存失败，请保留原图并重新选择。'+err.message);
   throw e.attachmentError;
  }
 }
 const next={...e.draft,answers,partEdits,viewedAnswer,...(viewedAt?{viewedAt}:{}),...(viewedAnswerVersion!==undefined?{viewedAnswerVersion}:{})};try{e.draft=await D.db.saveDraft(next)}catch(err){if(err.name==='DraftConflictError'){e.draft=await D.db.saveDraft({...next,id:uid(),rev:0,forkOf:next.id});notice('检测到另一页面修改，已另存独立草稿。')}else throw err}e.error=null;
 // Only the newest write owns the cached answers and the draft indicator. Reading events also use D.pending.
 if(e.chain===job){memoryDrafts.set(e.q.id,clone(e.draft));unsavedDraftIds.delete(e.q.id);}
 }).catch(err=>{e.error=err;if(e.chain===job&&active===e){status('保存失败 · 当前输入未可靠保存',true);notice(err.message)}}).finally(()=>{D.pending--;if(e.chain===job&&active===e&&!e.submitted&&!e.error&&canWrite()){
   if(e.attachmentError)status('文字已保存 · 图片未保存，请重新选择图片',true);
   else status('已保存 · 本次草稿');
  }});return e.chain}
function newDraft(q){return {id:uid(),questionId:q.id,questionVersion:q.version,answerVersion:q.answer.version,courseId:course.id,rev:0,answers:{},attachments:[],viewedAnswer:false,startedAt:new Date().toISOString()}}
async function question(q,seq){let d=memoryDrafts.get(q.id),attempts=[];
 if(D.db){const ds=await D.db.list('drafts');attempts=(await D.db.list('attempts')).filter(a=>a.questionId===q.id);if(!d)d=ds.filter(x=>x.questionId===q.id&&x.questionVersion===q.version&&!x.submittedAt).sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||''))[0]}
 if(seq!==sequence)return;
 d=d||newDraft(q);active={q,draft:d,attemptCount:attempts.length,chain:Promise.resolve(),submitted:false,error:null};
 const paperContext=course.exams.filter(exam=>exam.questionIds.includes(q.id)).map(exam=>
  '<section class="paper-context"><p class="eyebrow">'+link('exam/'+exam.id,exam.title)+'</p>'+blocks(exam.instructions)+'</section>').join('');
 main.innerHTML='<div id="question-content">'+head(q.number,q.title)+source(q.sourceRefs)+paperContext+blocks(q.prompt)+'<div class="question-links">'+(q.knowledgeIds||[]).map(k=>{const c=course.chapters.find(c=>c.sections.some(s=>s.id===k));return link('chapter/'+c.id+'/'+k,'查看知识点：'+c.sections.find(s=>s.id===k).title,'data-knowledge="'+esc(q.id)+'"')}).join('')+'</div><form id="answer-form"><div class="parts">'+q.parts.map(p=>'<fieldset><legend>'+esc(p.label)+'</legend>'+p.fields.map(f=>field(f,d.answers[f.id])).join('')+'</fieldset>').join('')+'</div><label class="upload">作图 / 手写图片附件<input type="file" id="attachment" accept="image/png,image/jpeg,image/webp,image/gif" multiple></label><div id="attachment-list"></div><div class="actions"><button type="submit">提交本次作答</button><button type="button" id="show-answer" class="secondary">查看解析</button><button type="button" id="retry" class="secondary">重新作答</button>'+link('history/'+q.id,'历次记录（'+attempts.length+'）','id="attempt-history"')+link('mistakes','错题本')+'</div><p id="question-status" role="status">'+(d.rev?'已保存 · 恢复草稿':'尚未作答')+'</p></form><div id="answer-slot"></div></div>';
 await renderAttachments(d.attachments);if(seq!==sequence)return;
 document.getElementById('answer-form').addEventListener('input',ev=>{if(ev.target.id!=='attachment'){save();if(ev.target.dataset.formula)previewFormula(ev.target)}});
 document.getElementById('answer-form').onsubmit=ev=>{ev.preventDefault();submit()};document.getElementById('retry').onclick=retry;document.getElementById('show-answer').onclick=()=>showAnswer().catch(e=>notice(e.message));document.getElementById('attachment').onchange=attach;if(preparation)await preparation.mountQuestion(q,seq);if(seq===sequence)storageMode();
}
function field(f,value,question=active?.q){const id='field-'+f.id,label='<label for="'+esc(id)+'">'+esc(f.label)+'</label>',at=' data-field="'+esc(f.id)+'"';
 if(f.kind==='choice'||f.kind==='multiple')return '<div class="field"><p>'+esc(f.label)+'</p>'+f.options.map((o,i)=>{const v=typeof o==='object'?o.value:String(i),t=typeof o==='object'?o.label:o;return '<label class="choice"><input type="'+(f.kind==='choice'?'radio':'checkbox')+'" name="'+esc(id)+'"'+at+' value="'+esc(v)+'" '+((Array.isArray(value)?value.includes(v):value===v)?'checked':'')+'>'+esc(t)+'</label>'}).join('')+'</div>';
 if(['matrix','table','journal'].includes(f.kind))return '<div class="field">'+label+'<div class="table-scroll'+(f.kind==='journal'&&f.columns.length===3?' journal-three':'')+'"><table><thead><tr>'+f.columns.map(c=>'<th>'+esc(typeof c==='object'?c.label:c)+'</th>').join('')+'</tr></thead><tbody>'+f.rows.map((r,ri)=>'<tr>'+f.columns.map((c,ci)=>{const fixed=typeof c==='object'&&c.editable===false;return '<td>'+(fixed?esc(r[ci]):'<input'+at+' data-row="'+ri+'" data-col="'+ci+'" aria-label="'+esc(f.label)+' 第'+(ri+1)+'行 '+esc(typeof c==='object'?c.label:c)+'" value="'+esc(value?.[ri]?.[ci]??r[ci]??'')+'">')+'</td>'}).join('')+'</tr>').join('')+'</tbody></table></div></div>';
 if(['fill','number'].includes(f.kind)){const g=question?.grading;
  const numeric=(g?.kind==='mixed'&&Array.isArray(g.parts)?g.parts:[g]).find(z=>z?.kind==='numeric'&&Array.isArray(z.rules)&&z.rules.some(x=>x?.fieldId===f.id));
  const fraction=numeric?.rules.some(r=>r?.fieldId===f.id&&r.allowFraction===true);
  const rule=numeric?.rules.find(r=>r?.fieldId===f.id);
  const forms=[fraction?'整数分数':'',rule?.allowPercent?'百分数':'',...Object.keys(rule?.units||{})].filter(Boolean);
  const hint=(rule?.allowPercent||rule?.units)?'<small id="'+esc(id)+'-hint">可填数字，也接受'+esc(forms.join('、'))+'。</small>':fraction?'<small id="'+esc(id)+'-hint">可填十进制数或整数分数，例如 −2/3。分母不能为零。</small>':numeric?'<small id="'+esc(id)+'-hint">请填数字，不要附带单位或算式；支持规范千分位、科学计数法和全角数字。</small>':'';return '<div class="field">'+label+'<input id="'+esc(id)+'"'+at+' value="'+esc(value)+'" '+(f.kind==='number'&&!fraction&&!rule?.units&&!rule?.allowPercent?'inputmode="decimal"':'')+(numeric?' aria-describedby="'+esc(id)+'-hint"':'')+'>'+hint+'</div>'}
 return '<div class="field">'+label+'<textarea id="'+esc(id)+'"'+at+(f.kind==='formula'?' data-formula="true"':'')+' rows="5">'+esc(value)+'</textarea>'+(f.kind==='formula'?'<div class="formula-preview">'+(value?math(value):'可输入 LaTeX；下方实时预览。')+'</div>':'')+'</div>';
}
function previewFormula(el){el.nextElementSibling.innerHTML=el.value?math(el.value):'可输入 LaTeX；下方实时预览。'}
async function renderAttachments(ids){const el=document.getElementById('attachment-list');if(!el)return;let result='';for(const id of ids||[]){const a=await D.db?.get('attachments',id);if(a){const data=await new Promise((resolve,reject)=>{const r=new FileReader;r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(a.blob)});result+='<figure><img class="attachment-image" src="'+esc(data)+'" alt="'+esc(a.name)+'"><figcaption>'+esc(a.name)+'</figcaption></figure>'}}el.innerHTML=result}
async function attach(ev){
 const e=active,files=Array.from(ev.target.files);
 if(!e||!files.length||e.retrying||e.submitted||e.submitting)return;
 ev.target.value='';
 await save(files);
 if(active!==e)return;
 if(e.error||e.attachmentError){
  status('图片保存失败 · 请保留原图片并重新选择',true);
  notice((e.attachmentError||e.error).message);return;
 }
 try{await renderAttachments(e.draft.attachments)}
 catch(err){if(active===e)notice('图片预览失败。'+err.message)}
}
function grade(q,answers){
 const judgment=DTHGrading.grade(q,answers);
 if(q.parts.length>1&&['numeric','choice'].includes(judgment.kind)&&['correct','incorrect'].includes(judgment.status)){
  const sources=DTHParts.snapshot(q)?.rows;
  judgment.parts=DTHGrading.parts(q,answers).map((m,i)=>{
   const p=sources?.[i]?.provenance;
   return p?{...m,basis:{ai:'AI 非官方参考判定',teacher:'教师提供答案',original:'原资料答案',unconfirmed:'来源未确认，仅供对照'}[p]}:m;
  });
  if(sources?.some(p=>p.provenance==='ai')&&q.answer.provenance!=='ai')judgment.basis='含 AI 非官方参考判定，请逐问核对';
 }
 return judgment;
}
function partFeedback(a,live=false){
 const rows=a?.judgment?.parts,parts=a?.questionSnapshot?.parts;
 if(!Array.isArray(rows)||!Array.isArray(parts)||!rows.length||rows.length!==parts.length||
    rows.some((r,i)=>!r||r.id!==parts[i]?.id||!['correct','incorrect','self'].includes(r.status)))return '';
 const wrong=rows.filter(r=>r.status==='incorrect').length;
 return '<details class="part-feedback"'+(live&&wrong?' open':'')+'><summary>分问反馈 · '+(wrong?wrong+' 问需核对':'逐问查看')+'</summary>'+
  rows.map((r,i)=>'<p><b>'+esc(parts[i].label||'第 '+(i+1)+' 问')+'</b> · '+
   {correct:'符合规则',incorrect:'请核对这一步',self:'对照自评'}[r.status]+' · '+esc(r.basis)+
   (live&&r.status==='incorrect'?'<button type="button" class="secondary" data-recheck-part="'+i+'">回看作答</button>':'')+'</p>').join('')+'</details>';
}
function showPartFeedback(a){
 const el=document.getElementById('question-status'),html=partFeedback(a,true);
 if(!el||!html)return;
 el.insertAdjacentHTML('afterend',html);
 el.nextElementSibling.querySelectorAll('[data-recheck-part]').forEach(btn=>btn.onclick=()=>{
  const target=document.querySelectorAll('#answer-form .parts>fieldset')[Number(btn.dataset.recheckPart)];
  if(target){target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'center'})}
 });
}
async function submit(){const e=active;if(!e||e.submitting||e.submitted||e.retrying)return;e.submitting=true;const upload=document.getElementById('attachment');if(upload)upload.disabled=true;try{if(!canWrite())throw Error('当前不能保存，请先备份已有记录和未保存草稿');await save();await flush();if(active!==e)return;if(e.attachmentError)throw e.attachmentError;const judgment=grade(e.q,e.draft.answers);if(judgment.status==='invalid-input'){status('输入格式需调整 · 草稿已保存，未提交、未判错。'+judgment.errors.map(x=>x.message).join('；'),true);return}if(judgment.status==='unavailable'){status('判分规则待修复 · 草稿已保存，未作正确性判定。'+judgment.errors.join('；'),true);return}const a=await D.db.submit({draft:e.draft,question:e.q,judgment});e.submitted=true;e.draft.submittedAt=a.submittedAt;memoryDrafts.delete(e.q.id);unsavedDraftIds.delete(e.q.id);if(active!==e)return;const historyLink=document.getElementById('attempt-history');if(historyLink)historyLink.textContent='历次记录（'+(e.attemptCount+1)+'）';main.querySelectorAll('[data-field],#attachment').forEach(x=>x.disabled=true);status('已提交 · '+a.judgment.result+' · '+a.judgment.basis+'。本次已单独记录，旧记录保留。');showPartFeedback(a)}catch(err){if(active!==e)return;status(e.attachmentError?'图片未保存 · 未提交，请重新选择图片':'提交失败 · 未记录为成功',true);notice(err.message)}finally{e.submitting=false;if(upload&&!e.submitted&&active===e&&canWrite())upload.disabled=false}}
async function retry(){
 const entry=active,form=document.getElementById('answer-form');
 if(!entry||entry.submitting||entry.retrying||!form||!canWrite())return;
 // The previous draft stays reachable until the position write and route swap finish.
 // Lock its controls immediately, including when this is already a blank attempt.
 const controls=[...form.querySelectorAll('input:enabled,textarea:enabled,button:enabled,select:enabled')];
 entry.retrying=true;D.pending++;form.inert=true;
 for(const el of controls)el.disabled=true;
 try{
  await flush();
  if(active!==entry||!canWrite())return;
  memoryDrafts.set(entry.q.id,newDraft(entry.q));
  await go('question/'+entry.q.id,true);
 }catch(err){notice('请先导出未保存草稿或恢复保存：'+err.message)}
 finally{
  entry.retrying=false;D.pending--;
  if(form.isConnected){
   form.inert=false;
   for(const el of controls)el.disabled=false;
   storageMode();
  }
 }
}
async function showAnswer(){
 const e=active,seq=sequence;if(!e)return;
 const draft=!e.submitted;
 if(canWrite()){
  if(draft){
   // Keep the first time for old backups. Record each new display separately.
   e.viewedAnswerVersion??=e.draft.viewedAt?(e.draft.viewedAnswerVersion??e.draft.answerVersion):e.q.answer.version;
   e.viewedAt??=e.draft.viewedAt||new Date().toISOString();
   e.draft.viewedAnswer=true;
   await save();
  }else await D.db.event('view-answer-after-submit',{attemptId:e.draft.id,questionId:e.q.id});
 }
 if(active!==e||seq!==sequence)return;
 document.getElementById('answer-slot').innerHTML='<section class="answer-content"><h2>答案与解析</h2><p class="badge">'+esc(DTHParts.label(e.q)||labels[e.q.answer.provenance])+'</p>'+DTHParts.render(e.q)+blocks(e.q.answer.blocks)+(e.submitted&&e.q.answer.status==='ready'?DTHDeepReading.suggested(e.q,e.draft.answers,esc,math):'')+(e.q.answer.status!=='ready'?'<p class="warning">答案待核对，不能据此自动判定。</p>':'')+source(e.q.answer.sourceRefs)+'</section>';
 DTHLibrary.mount();
 if(draft&&canWrite()&&e.q.answer.status==='ready'){
  D.pending++;
  try{
   await D.db.event('answer-view-v1',{source:'draft',questionId:e.q.id,questionVersion:e.q.version,
    answerVersion:e.q.answer.version,draftId:e.draft.id});
  }catch(err){notice('本次查看未记录，请核对同时进行的作答。'+err.message)}
  finally{D.pending--}
 }
}
function renderHome(){main.innerHTML=head('学习首页',course.title,course.scope.description)+'<p class="badge">'+({complete:'本次约定范围完整',excerpt:'明确节选范围',incomplete:'存在缺项，请查看覆盖说明'}[course.scope.completeness])+'</p>'+(window.DTHQuality?.progress(course)||'')+'<div class="chapter-grid">'+course.chapters.map((c,i)=>'<a class="chapter-card" href="#chapter/'+esc(c.id)+'"><span>'+String(i+1).padStart(2,'0')+'</span>'+(window.DTHExperiments?.badge(c.sections.find(s=>s.teaching?.experiment)?.teaching.experiment)||'')+'<h2>'+esc(c.title)+'</h2>'+DTHReader.teaser(c,esc,course,math)+'<p>'+c.sections.length+' 个学习小节 · '+course.questions.filter(q=>q.chapterIds.includes(c.id)).length+' 个题目条目</p>'+(window.DTHQuality?.summary(course,c.id)||'')+'</a>').join('')+'</div><section class="help"><h2>学习与记录</h2><p>每次提交单独保存。解析默认折叠；主观题、数学等价表达和分录采用参考对照或自评。记录保存在当前浏览器，不会写回本 HTML。</p><p>请定期导出完整备份。清理浏览器数据、换浏览器、换设备或改变文件使用入口后，不保证自动恢复；可使用备份导入。存储不可用时页面会明确提示。</p>'+link('backup','打开备份与恢复')+'</section>'}
function renderChapter(id){
 const c=course.chapters.find(x=>x.id===id);if(!c)throw Error('章节不存在');
 main.innerHTML=(c.sections.length?DTHStudy.tools('full'):'')+head('章节阅读',c.title)+
  (c.pending?'<p class="warning">待补：'+esc(c.pending.reason)+'</p>':'')+(DTHQuality.chapter(course,id)||'')+
  '<nav class="in-chapter">'+c.sections.map(s=>link('chapter/'+id+'/'+s.id,s.title)).join('')+'</nav>'+c.sections.map(DTHStudy.lesson).join('');
}
function renderPaper(id){const e=course.exams.find(e=>e.id===id);if(!e)throw Error('试卷不存在');main.innerHTML=head('EXAM PAPER',e.title)+blocks(e.instructions)+e.questionIds.map(id=>{const q=qmap.get(id);return '<article class="paper-question lesson"><h2>'+esc(q.number+' · '+q.title)+'</h2>'+blocks(q.prompt)+q.parts.map(p=>'<p>'+esc(p.label)+'</p>').join('')+source(q.sourceRefs)+link('question/'+q.id,'进入此题作答')+'</article>'}).join('')}
function questionList(qs){return '<div class="question-list">'+qs.map(q=>'<a href="#question/'+esc(q.id)+'"><span class="badge">'+esc(q.number)+'</span><strong>'+esc(q.title)+'</strong><small>'+esc({textbook_example:'教材例题',textbook_exercise:'教材原题',exam:'原试卷',teacher_exercise:'课件练习',auxiliary_exercise:'辅助资料题',ai_supplement:'AI自编辅助题'}[q.origin])+'</small></a>').join('')+'</div>'}
function answerDisplay(q,a){return q.parts.map(p=>'<h4>'+esc(p.label)+'</h4>'+p.fields.map(f=>{const v=a?.[f.id];if(Array.isArray(v)&&Array.isArray(v[0]))return blocks([{type:'table',columns:f.columns.map(c=>typeof c==='object'?c.label:c),rows:v}]);if(f.kind==='formula')return '<p>'+esc(f.label)+'</p>'+math(v||'');return '<p><b>'+esc(f.label)+'：</b>'+esc(Array.isArray(v)?v.join('、'):v??'未填写')+'</p>'}).join('')).join('')}
function currentLink(id,label){const x=DTHMistakes.resolveCurrent(course,id);return x.question?link('question/'+x.question.id,label+(x.migrated?'（题目 ID 已更新）':'')):'<span class="mistake-help">当前版本无对应题目，保留历史快照。</span>'}
function latestMark(events,attemptId){return events.filter(e=>e.type==='mistake-mark'&&e.attemptId===attemptId).sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id))[0]?.marked===true}
function reviewPanel(a,title){
 return '<details data-review-attempt="'+esc(a.id)+'" data-review-question="'+esc(a.questionId)+'"><summary>'+esc(title)+'</summary>';
}
function historyGuidance(a){
 const q=qmap.get(a.questionId);
 if(!q||a.questionVersion!==q.version||a.referenceAnswerVersion!==q.answer.version||
    DTHMistakes.stable(a.referenceAnswer)!==DTHMistakes.stable(q.answer))return '';
 return DTHDeepReading.suggested(a.questionSnapshot,a.userAnswer,esc,math,a.partRecord);
}
function historySupport(a,events,facts){
 const decision=facts.get(a.questionId)?.submissions.get(a.id);
 if(decision?.mode==='recent')return '开始前不到 '+DTHQuiz.recentMinutes+' 分钟核对过，答对只算练习';
 if(decision?.mode==='unknown')return '独立性待核对';
 if(decision?.mode==='assisted'&&!decision.assistance.length&&!a.viewedAnswerBeforeSubmission)return '作答期间在别处查看了解析或提示';
 return DTHActive.support(a,events);
}
function historyCard(a,events,facts){const marked=latestMark(events,a.id),checked=DTHMistakes.assessment(a);return '<article class="history-card" data-attempt="'+esc(a.id)+'"><h2>'+esc(a.questionSnapshot.number+' · '+a.questionSnapshot.title)+'</h2><p class="mistake-meta">'+esc(a.submittedAt)+' · 题目 '+esc(a.questionVersion)+' / 答案 '+esc(a.referenceAnswerVersion)+'</p>'+answerDisplay(a.questionSnapshot,a.userAnswer)+'<p>'+esc(a.judgment.result)+' · '+esc(a.judgment.basis)+' · 本次提交前'+(a.viewedAnswerBeforeSubmission?'已看':'未看')+'本页答案 · '+esc(historySupport(a,events,facts))+'</p>'+partFeedback(a)+(checked.reviewNeeded?'<p class="mistake-help">旧判分无法按当前规则确认，未自动收进错题本；请对照当时题设与答案后自行标记。</p>':'')+reviewPanel(a,'当时题设与参考答案')+blocks(a.questionSnapshot.prompt)+source(a.questionSnapshot.sourceRefs)+'<p class="badge">'+esc(DTHParts.label(a.questionSnapshot,a.partRecord||null)||labels[a.referenceAnswerProvenance])+'</p>'+DTHParts.render(a.questionSnapshot,a.partRecord||null)+blocks(a.referenceAnswer.blocks)+historyGuidance(a)+source(a.referenceAnswer.sourceRefs)+'</details><div class="history-images" data-attachments="'+esc(JSON.stringify(a.attachments||[]))+'"></div><label>本次自评<select data-self="'+esc(a.id)+'"><option value="">选择</option><option>掌握</option><option>部分掌握</option><option>需重学</option></select></label><div class="actions"><button class="secondary mistake-mark" data-mistake-mark="'+esc(a.id)+'" data-marked="'+marked+'" aria-pressed="'+marked+'">'+(marked?'取消手动错题标记':'手动标为错题')+'</button>'+currentLink(a.questionId,'打开当前题目')+'</div>'+(checked.automatic?'<p class="mistake-help">本次客观题错答已自动归集；取消手动标记不会移除自动归集。</p>':'')+'</article>'}
async function bindHistory(events,seq){
 main.querySelectorAll('details[data-review-attempt]').forEach(el=>el.ontoggle=async()=>{
  if(!el.open||seq!==sequence||!canWrite())return;
  D.pending++;
  try{
   await D.db.event('view-answer-after-submit',{attemptId:el.dataset.reviewAttempt,questionId:el.dataset.reviewQuestion});
  }catch(err){notice('未能记录本次查看，请核对同时进行的作答。'+err.message)}
  finally{D.pending--}
 });
 main.querySelectorAll('[data-self]').forEach(el=>{let previous=events.filter(e=>e.type==='self-assessment'&&e.attemptId===el.dataset.self).sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id))[0]?.value||'';el.value=previous;el.onchange=async()=>{try{await D.db.event('self-assessment',{attemptId:el.dataset.self,value:el.value});previous=el.value}catch(e){el.value=previous;storageMode();notice(e.message)}}});
 main.querySelectorAll('[data-mistake-mark]').forEach(el=>{el.onclick=async()=>{el.disabled=true;try{await D.db.event('mistake-mark',{attemptId:el.dataset.mistakeMark,marked:el.dataset.marked!=='true'});if(seq===sequence)await go(route,true)}catch(e){el.disabled=!canWrite();notice('标记未保存：'+e.message)}}});
 storageMode();
 for(const el of main.querySelectorAll('[data-attachments]'))for(const id of JSON.parse(el.dataset.attachments)){const a=await D.db?.get('attachments',id);if(seq!==sequence)return;if(a){const u=URL.createObjectURL(a.blob),im=document.createElement('img');im.src=u;im.alt=a.name;im.className='attachment-image';im.onload=()=>URL.revokeObjectURL(u);im.onerror=()=>URL.revokeObjectURL(u);el.append(im)}}
}
async function history(qid,seq){const data=D.db?await D.db.notebookData():{attempts:[],events:[]},drafts=D.db?await D.db.list('drafts'):[];if(seq!==sequence)return;const selected=data.attempts.filter(a=>!qid||a.questionId===qid||DTHMistakes.resolveCurrent(course,a.questionId).question?.id===qid).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt));let page=0;
 const perPage=25,facts=DTHQuiz.tags(course,data.attempts,data.events,null,undefined,drafts);
 const layout=async()=>{
 main.innerHTML=head('LEARNING HISTORY','学习历史','每次尝试保留当时题目与答案版本；更新教材不会改写旧记录。')+link('mistakes','打开错题本')+'　'+link('quiz','混合练习与检测记录')+'　'+link('today','复习安排')+(selected.length>perPage?'<div class="history-pages"><button class="secondary" id="history-prev" '+(page===0?'disabled':'')+'>上一页</button><span aria-live="polite">第 '+(page+1)+' / '+Math.ceil(selected.length/perPage)+' 页 · '+selected.length+' 次</span><button class="secondary" id="history-next" '+((page+1)*perPage>=selected.length?'disabled':'')+'>下一页</button></div>':'')+selected.slice(page*perPage,(page+1)*perPage).map(a=>historyCard(a,data.events,facts)).join('')+(!selected.length?'<p>还没有提交记录。</p>':'')+'<details><summary>未提交草稿与旧版草稿（'+drafts.filter(d=>!d.submittedAt).length+'）</summary>'+drafts.filter(d=>!d.submittedAt).map(d=>'<article><b>'+esc(d.questionId)+' · '+esc(d.questionVersion)+'</b><p>'+esc(Object.values(d.answers||{}).map(v=>Array.isArray(v)?v.map(r=>Array.isArray(r)?r.join(' | '):r).join('\n'):v).join('\n'))+'</p>'+currentLink(d.questionId,'打开当前版本')+'</article>').join('')+'</details>';
 const activity=data.events.filter(e=>e.type==='active-v1').sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
 DTHActive.journal(context(seq,'history',qid),qid,activity);
 await bindHistory(data.events,seq);
 if(seq!==sequence)return;
 for(const [id,delta] of [['history-prev',-1],['history-next',1]]){
  const btn=document.getElementById(id);
  if(btn)btn.onclick=async()=>{page+=delta;await layout();if(seq===sequence)main.querySelector('.history-pages')?.scrollIntoView({block:'center'})};
 }
 };
 await layout();
}
document.addEventListener('click',e=>{
 const btn=e.target.closest?.('button.expand-table');
 if(!btn)return;
 const modal=document.createElement('dialog');
 modal.className='table-dialog';
 modal.setAttribute('aria-label','查看完整表格');
 const bar=document.createElement('div'),pane=document.createElement('div');
 modal.append(bar,pane);bar.className='table-bar';pane.className='table-scroll';
 const grid=btn.parentElement.querySelector('table').cloneNode(true);
 pane.append(grid);pane.tabIndex=0;
 let size=120;
 for(const [label,change] of [['缩小',-20],['放大',20],['关闭',0]]){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  b.onclick=()=>{if(!change){modal.close();return}
   size=Math.max(80,Math.min(220,size+change));grid.style.fontSize=size+'%';
  };bar.append(b);
 }
 grid.style.fontSize=size+'%';
 modal.addEventListener('close',()=>{modal.remove();btn.focus({preventScroll:true})},{once:true});
 document.body.append(modal);modal.showModal();
});
function filteredMistakes(groups){return groups.filter(g=>(mistakeFilters.state==='all'||g.state===mistakeFilters.state)&&(mistakeFilters.chapter==='all'||g.chapterIds.includes(mistakeFilters.chapter)))}
async function mistakes(seq){
 const data=D.db?await D.db.notebookData():{attempts:[],events:[]},groups=await DTHMistakes.collect(course,data.attempts,data.events);if(seq!==sequence)return;
 const facts=DTHQuiz.tags(course,data.attempts,data.events,null,undefined,D.db?await D.db.list('drafts'):[]);
 if(seq!==sequence)return;
 const chapters=new Map(course.chapters.map(c=>[c.id,c.title]));for(const g of groups)for(const id of g.chapterIds)if(!chapters.has(id))chapters.set(id,'旧版章节 · '+id);
 if(mistakeFilters.chapter!=='all'&&!chapters.has(mistakeFilters.chapter))mistakeFilters.chapter='all';const selected=filteredMistakes(groups);
 main.innerHTML=head('REVIEW NOTEBOOK','错题本','按当时题目与答案版本归集。正确重做不会删除过去的错误；主观题由你手动标记。')+'<p class="mistake-help">共 '+groups.length+' 个题目版本，'+groups.filter(g=>g.state==='review').length+' 项待复习。不同版本分开保留；新增错答会恢复为待复习。</p><div class="mistake-filters"><label>章节<select id="mistake-chapter"><option value="all">全部章节</option>'+[...chapters].map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('')+'</select></label><label>复习状态<select id="mistake-filter"><option value="review">待复习</option><option value="mastered">已掌握</option><option value="all">全部状态</option></select></label></div><div class="actions"><button id="export-mistakes" class="secondary" '+(!D.db?'disabled':'')+'>导出记录 JSON</button><button id="export-mistakes-md" class="secondary" '+(!D.db?'disabled':'')+'>Markdown</button><button id="export-mistakes-csv" class="secondary" '+(!D.db?'disabled':'')+'>CSV 表格</button><button id="export-mistakes-html" class="secondary" '+(!D.db?'disabled':'')+'>离线复习页</button>'+link('history','从学习历史手动标记')+link('backup','完整备份与恢复')+'</div><p id="mistake-export-status" role="status" class="mistake-help">错题导出含相关作答、图片和题目版本；恢复全部学习记录请使用完整备份。</p>'+selected.map(g=>{
  const q=g.questionSnapshot,description={same:'当前题目与该版本一致。',changed:'当前题目内容或答案已更新；这里显示当时版本。',renamed:'题目 ID 已迁移；这里保留原 ID 与历史版本。',missing:'当前版本没有对应题目；仍可查看并导出完整快照。'}[g.currentStatus];
  return '<article class="mistake-card" data-mistake-group="'+g.groupKey+'"><span class="mistake-state" data-state="'+g.state+'">'+(g.state==='mastered'?'已掌握':'待复习')+'</span><h2>'+esc(q.number+' · '+q.title)+'</h2><p class="mistake-meta">'+esc(g.chapterIds.map(id=>chapters.get(id)||id).join('、'))+' · 题目 '+esc(g.questionVersion)+' / 答案 '+esc(g.answerVersion)+'</p><p>'+g.wrongAttempts.length+' 次错题记录 · 同版本共 '+g.attempts.length+' 次作答</p><p class="mistake-help">'+esc(description)+'</p><div class="actions"><button class="secondary" data-mistake-state="'+g.groupKey+'" data-next-state="'+(g.state==='mastered'?'review':'mastered')+'">'+(g.state==='mastered'?'改为待复习':'标为已掌握')+'</button>'+(g.currentQuestionId?link('question/'+g.currentQuestionId,g.currentStatus==='same'?'重新作答':'打开当前版本练习'):'')+'</div>'+reviewPanel(g.wrongAttempts[0],'查看当时题设与解析')+blocks(q.prompt)+source(q.sourceRefs)+'<p class="badge">'+esc(labels[g.referenceAnswer.provenance])+'</p>'+blocks(g.referenceAnswer.blocks)+historyGuidance(g.wrongAttempts[0])+source(g.referenceAnswer.sourceRefs)+'</details><details><summary>历次作答（'+g.attempts.length+'）</summary>'+g.attempts.map(a=>historyCard(a,data.events,facts)).join('')+'</details></article>';
 }).join('')+(!selected.length?'<p class="help">'+(!D.db?'本地记录不可用，无法读取错题；请检查浏览器存储。':groups.length?'当前筛选没有错题。':'还没有归集的错题。明确判错的客观题会自动收录；其他题可从学习历史手动标记。')+'</p>':'');
 document.getElementById('mistake-chapter').value=mistakeFilters.chapter;document.getElementById('mistake-filter').value=mistakeFilters.state;
 for(const [id,key]of[['mistake-chapter','chapter'],['mistake-filter','state']])document.getElementById(id).onchange=ev=>{mistakeFilters[key]=ev.target.value;go('mistakes',true)};
 main.querySelectorAll('[data-mistake-state]').forEach(el=>{el.onclick=async()=>{el.disabled=true;try{const group=groups.find(g=>g.groupKey===el.dataset.mistakeState);await D.db.event('mistake-review',{groupKey:group.groupKey,state:el.dataset.nextState,evidenceIds:group.evidenceIds});if(seq===sequence)await go('mistakes',true)}catch(e){el.disabled=!canWrite();notice('复习状态未保存：'+e.message)}}});
 const exportFormats={json:['export-mistakes','application/json'],md:['export-mistakes-md','text/markdown;charset=utf-8'],csv:['export-mistakes-csv','text/csv;charset=utf-8'],html:['export-mistakes-html','text/html;charset=utf-8']};
 for(const [format,[button,mime]] of Object.entries(exportFormats))document.getElementById(button).onclick=async()=>{try{const backup=await D.db.exportBackup({id:course.id,title:course.title,version:course.version}),all=await DTHMistakes.collect(course,backup.tables.attempts,backup.tables.events),chosen=filteredMistakes(all),bundle=DTHMistakeExports.prepare(course,backup,chosen,{...mistakeFilters});
 const text=format==='json'?JSON.stringify(bundle.notebook,null,2):format==='md'?DTHMistakeExports.toMarkdown(bundle):format==='csv'?DTHMistakeExports.toCSV(bundle):DTHMistakeExports.toHTML(bundle,{katexSource:document.getElementById('math-runtime').textContent,katexCSS:document.getElementById('math-style').textContent});
 DTHMistakeExports.download(text,'错题本-'+course.id+'.'+format,mime);document.getElementById('mistake-export-status').textContent='已导出 '+chosen.length+' 个题目版本。'+(format==='html'?'复习页的记录独立保存，不会自动写回教材。':'完整恢复请使用学习备份。');}catch(e){notice('错题未导出：'+e.message)}};
 await bindHistory(data.events,seq);
}
function download(data,name){const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),10000)}
function backupView(){main.innerHTML=head('BACKUP & RESTORE','备份与恢复','换设备、更换文件或清理浏览器前，先导出完整备份。学习记录保存在本机浏览器，不会自动写回教材。')+'<details class="backup-guide"><summary>包含哪些记录？遇到冲突怎么办？</summary><p>同一本书的草稿、每次作答与附件、答案快照、个人标记、笔记、划线、阅读设置、计划、检测、主动训练、预测和订正一起导出。请在本机妥善保管。</p><p>重复记录会跳过，本机的阅读设置与位置优先。发生冲突时停止导入，先保存两端备份。可分开的笔记可预览后另存副本，其他冲突请单独核对。</p></details><div class="actions"><button id="export">导出完整备份</button><button id="emergency" class="secondary">导出未保存草稿</button></div><div id="backup-status"></div><label>选择完整备份<input type="file" id="import-file" accept="application/json,.json"></label><div id="import-result" role="status"></div><button id="confirm-import" disabled>确认导入</button>';
 document.getElementById('export').onclick=async()=>{try{await window.DTHReflection?.flush();await active?.chain?.catch(()=>{});await trainingFlush().catch(()=>{});await DTHLibrary.flush();await DTHStudy.flush();await DTHPreferences.flush();if(!D.db)throw Error('存储不可用，不能声称完整备份；请导出未保存草稿');download(await D.db.exportBackup({id:course.id,version:course.version}),'学习记录-'+course.id+'.json');DTHBackups.status(course,document.getElementById('backup-status'),true);if(unsavedDraftIds.size||trainingDirty())notice('已导出浏览器中保存的记录；当前未保存输入请另点“导出未保存草稿”。')}catch(e){notice(e.message)}};
 document.getElementById('emergency').onclick=()=>download({format:'digital-textbook-unsaved-drafts',courseId:course.id,at:new Date().toISOString(),warning:'仅内存草稿；不是完整备份，供人工恢复',drafts:[...memoryDrafts.values()],training:store.unsaved(),reflections:window.DTHReflection?.unsaved()||[],practice:DTHPractice.unsaved?.()||[],quiz:window.DTHQuiz?.unsaved()||[]},'未保存草稿-'+course.id+'.json');
 DTHBackups.mount({course,db:D.db,canWrite,reload:async()=>{await DTHStudy.reload();await DTHLibrary.reload();await DTHPreferences.boot()}});storageMode();
}
function contractView(){
 const c=course.taskContract;if(!c)return '<p>此版本尚未记录结构化的资料用途约定；原有资料说明保留如下。</p>';
 const name=id=>course.sources.find(s=>s.id===id)?.title||id,chapter=id=>course.chapters.find(c=>c.id===id)?.title||id;
 const uses={primary:'学习主线',explanation:'补充解释',example:'补充例证',practice:'练习与解析',reference:'仅作对照或存档'};
 return '<section aria-label="本次资料安排"><h2>本次资料安排</h2><p>'+esc(c.goal)+'</p><details><summary>安排依据</summary><p>'+esc(c.basis)+'</p></details>'+blocks([{type:'table',columns:['资料','用途','适用章节','具体安排'],rows:(c.sourceUses||[]).map(x=>[name(x.sourceId),uses[x.usage]||x.usage,(x.chapterIds||[]).map(chapter).join('、'),x.purpose])}])+blocks([{type:'table',columns:['章节','主资料','重点依据'],rows:(c.chapterPlans||[]).map(x=>[chapter(x.chapterId),(x.primarySourceIds||[]).map(name).join('、'),x.emphasis])}])+((c.pendingMaterials||[]).length?'<h3>约定待补资料</h3>'+blocks([{type:'list',items:c.pendingMaterials.map(x=>chapter(x.chapterId)+'：'+x.description)}]):'')+'</section>';
}
function assuranceView(){
 const a=course.validation?.assurance||{status:'legacy-unverified',targets:[]};
 const status={pass:'审校记录与当前内容一致','legacy-unverified':'旧版记录尚未与当前内容绑定','needs-review':'部分内容尚待复核',stale:'内容已变化，相关审校需要重做',invalid:'审校记录存在需要处理的问题'};
 const targetStatus={fresh:'当前有效',unreviewed:'尚未核对',stale:'需重新核对',pending:'待核对',failed:'尚未通过',invalid:'记录需处理'};
 return '<section aria-label="当前审校状态"><h2>当前审校状态</h2><p class="'+(a.status==='pass'?'badge':'warning')+'">'+esc(status[a.status]||'尚未完成当前内容核对')+'</p><p>这里检查审查记录是否对应当前内容；知识讲解是否正确仍取决于实际对读。旧记录保留为历史依据，不自动视为本轮已核查。</p>'+((a.targets||[]).length?'<details><summary>查看各项核对状态</summary>'+blocks([{type:'table',columns:['内容','状态'],rows:a.targets.map(x=>{const s=course.chapters.flatMap(c=>c.sections).find(s=>s.id===x.targetId),q=qmap.get(x.targetId);return[s?.title||q?.title||x.targetId,targetStatus[x.status]||x.status]})}])+'</details>':'')+'</section>';
}
function integrationView(){
 if(!course.learningMap)return '';
 const targetLinks=ids=>(ids||[]).map(id=>{const c=course.chapters.find(c=>c.sections.some(s=>s.id===id));if(c)return link('chapter/'+c.id+'/'+id,c.sections.find(s=>s.id===id).title);const q=qmap.get(id);return q?link('question/'+id,q.number+' · '+q.title):esc(id)}).join('<br>');
 const status={integrated:'已融入讲解','reference-only':'按约定保留对照',pending:'待完成'};
 return '<h2>资料如何融入学习</h2><p>融合位置与当前审校状态分别记录；位置已登记不代表内容已经复核通过。</p><div class="table-scroll"><table><thead><tr><th>来源条目</th><th>处理</th><th>讲解或对照位置</th><th>总结处理</th><th>重点处理</th><th>依据</th></tr></thead><tbody>'+course.learningMap.map(x=>'<tr><td>'+esc(x.sourceItemId)+'</td><td>'+esc(status[x.disposition]||x.disposition)+'</td><td>'+targetLinks(x.explanationTargets)+'</td><td>'+targetLinks(x.summaryTargets)+'<p>'+esc(x.summaryNote)+'</p></td><td>'+targetLinks(x.emphasisTargets)+'<p>'+esc(x.emphasisNote)+'</p></td><td>'+esc(x.evidence)+'</td></tr>').join('')+'</tbody></table></div>';
}
function sourcesView(){main.innerHTML=head('SOURCES & COVERAGE','来源与覆盖',course.scope.description)+'<p>资料模式：'+esc(course.organization.mode)+'；'+esc(course.organization.reason)+'。学科策略：'+esc(course.disciplines.join('、'))+'</p>'+contractView()+(window.DTHQuality?.overview(course)||'')+assuranceView()+integrationView()+'<h2>资料</h2>'+course.sources.map(s=>'<article><h3>'+esc(s.title)+'</h3><p>'+esc(s.role)+' · '+esc(s.identity)+' · '+esc(s.locator)+'</p><small>SHA-256 '+esc(s.sha256)+'</small></article>').join('')+'<h2>按类型分别统计</h2>'+blocks([{type:'table',columns:['类别','题目条目数'],rows:Object.entries(course.validation.counts)}])+'<p>'+esc(course.validation.note)+'</p><h2>覆盖清单</h2>'+blocks([{type:'table',columns:['原资料项目','来源定位','状态','对应内容'],rows:course.sourceInventory.items.map(i=>{const c=course.coverage.find(c=>c.sourceItemId===i.id);return[i.id,i.locator,c?.status||'missing',(c?.targets||[]).join('、')]})}])+'<h2>审查记录原文</h2><p>以下保留原审查说明，是否仍适用于当前内容以上方状态为准。</p>'+(course.semanticReviews||[]).map(r=>'<p>'+esc(r.targetIds.join('、'))+'：'+esc(r.method)+'；'+esc(r.result)+'；依据 '+esc(r.evidence)+'</p>').join('')+'<h2>待核对与限制</h2>'+blocks([{type:'list',items:[...(course.issues||[]).map(i=>typeof i==='string'?i:i.description),...(course.validation.structuralErrors||[]),...(course.scope.excluded||[])]}])+(course.acceptance?'<h2>本次验收</h2>'+blocks(course.acceptance):'')}
let layoutWidth=innerWidth,readingPoint=null,resizeFrame=0,lastPositionWrite=-Infinity;
const recentPositions=new Map();
const sessionKey='dth:reading:'+course.id+':'+location.pathname;
function temporaryPosition(value){
 try{
  if(value)sessionStorage.setItem(sessionKey,JSON.stringify(value));
  else{
   const raw=sessionStorage.getItem(sessionKey);
   if(raw){sessionStorage.removeItem(sessionKey);return JSON.parse(raw)}
  }
 }catch{}
}
async function savePosition(event){
 clearTimeout(positionTimer);
 if(!route||!D.ready)return;
 lastPositionWrite=performance.now();
 const anchor=DTHStudy.capture(),record={id:'position',route,y:scrollY,anchor,nav:DTHStudy.navigation(),backQuestion:main.querySelector('#back-question')?returnTo:null,at:new Date().toISOString()};
 readingPoint=anchor;layoutWidth=innerWidth;
 DTHStudy.remember(record);
 // In-memory navigation remains available in read-only browsers; no persistence claim.
 recentPositions.delete(route);recentPositions.set(route,record);
 if(recentPositions.size>16)recentPositions.delete(recentPositions.keys().next().value);
 if(!canWrite())return;
 if(event?.type==='pagehide')temporaryPosition({...record,edition:course.version});
 try{
  await D.db.transaction(['settings'],t=>{
   const st=t.objectStore('settings');
   st.put(record);st.put({...record,id:'scroll:'+route});
   if(DTHStudy.isReadingRoute(route))st.put({...record,id:'study:last'});
  });
 }catch(e){notice('学习位置未保存。'+e.message)}
}
async function go(next,force=false,options={}){
 window.DTHPlan?.stopTime();
 const seq=++sequence;
 await savePosition();
 if(seq!==sequence)return;
 DTHStudy.leaving(next||'home',options);
 cancelAnimationFrame(resizeFrame);resizeFrame=0;readingPoint=null;
 preparation?.leaveQuestion();
 try{await flush()}catch(e){notice('存在未保存内容，请在备份区导出未保存草稿。')}
 if(seq!==sequence)return;D.ready=false;clearTimeout(positionTimer);active=null;route=next||'home';if(location.hash.slice(1)!==route)historyReplace(route);main.innerHTML='<p>正在打开…</p>';const [type,id,target]=route.split('/');DTHReader.begin(type,id);
 try{if(type==='today')await DTHPlan.render(context(seq,type,id,target));else if(type==='quiz')await DTHQuiz.render(context(seq,type,id,target),id);else if(type==='recall'||type==='predict')await DTHRecall.render(context(seq,type,id,target));else if(type==='chapter')renderChapter(id);else if(type==='focus')DTHStudy.focus(id,target);else if(type==='recap')DTHStudy.recap(id,target);else if(type==='prep-unit'&&preparation)await preparation.renderUnit(id,seq);else if(type==='prep-queue'&&preparation)await preparation.renderQueue(id,seq);else if(type==='question'){const q=qmap.get(id);if(!q)throw Error('旧题ID未映射到当前题库，请在学习历史查看快照。');await question(q,seq)}else if(type==='exercises')main.innerHTML=head('PRACTICE','例题与习题')+questionList(course.questions.filter(q=>q.origin!=='exam'));else if(type==='exam')renderPaper(id);else if(type==='exams')main.innerHTML=head('EXAM PAPERS','试卷与样卷')+(course.exams.length?course.exams.map(e=>'<article><h2>'+link('exam/'+e.id,e.title)+'</h2>'+blocks(e.instructions)+'<p>'+e.questionIds.length+' 道父题 · '+link('exam/'+e.id,'打开整卷视图')+'</p></article>').join(''):'<p>本次资料没有提供试卷或样卷。</p>');else if(type==='history')await history(id,seq);else if(type==='mistakes')await mistakes(seq);else if(type==='library')await DTHLibrary.render(id);else if(type==='backup')backupView();else if(type==='sources')sourcesView();else if(preparation)await preparation.renderHome(seq);else renderHome();
 if(seq!==sequence)return;
 if(type==='home'){
  const progress=main.querySelector('[data-learning-progress]');
  if(progress&&!preparation&&course.scope.completeness!=='incomplete'&&!course.validation?.chapterStatus?.learningRange?.blockingItemCount){
   const info=document.createElement('details');info.className='study-info';
   info.innerHTML='<summary>教材信息与质量 · 查看收录范围</summary>';
   main.querySelector('.chapter-grid').after(info);info.append(progress);
  }
  await DTHStudy.home(seq);if(seq===sequence){DTHActive.launch(context(seq,type,id,target));window.DTHPlan?.home(context(seq,type,id,target));await DTHCoach.home(context(seq,type,id,target))}
 }
 if(seq!==sequence)return;
 if(type==='sources')main.insertAdjacentHTML('afterbegin',DTHActive.counts(course)+DTHParts.coverage(course));
 DTHStudy.attach();DTHReader.mount(main);DTHLibrary.mount();
 if(type==='question')await DTHPractice.mount(context(seq,type,id,target));
 if(['chapter','focus','prep-unit'].includes(type))await DTHRecall.mount(context(seq,type,id,target));
 if(seq!==sequence)return;
 const restore=options.resume||(!options.atStart&&!target&&type!=='recap');
 const supplied=options.position;
 let pos;
 if(restore){
  try{pos=supplied?.route===route&&Number.isFinite(supplied.y)?supplied:D.db?await D.db.get('settings','scroll:'+route):null}
  catch(e){notice('未能读取本页上次位置。'+e.message)}
  const recent=recentPositions.get(route);
  if(recent&&(!pos||(!canWrite()&&Date.parse(recent.at)>(Date.parse(pos.at)||0))))pos=recent;
 }
 if(seq!==sequence)return;
 if(options.resume&&pos?.route===route){
  DTHStudy.resumeNavigation(pos.nav);
  const back=pos.backQuestion;
  if(typeof back==='string'&&(back.startsWith('question/')&&qmap.has(back.slice(9))||/^quiz\/[a-f0-9-]{36}\/\d+$/.test(back)))returnTo=back;
 }
 DTHStudy.returnLink();window.DTHPlan?.attach(context(seq,type,id,target));
 if(returnTo&&['chapter','focus','recap','recall','predict'].includes(type)){
  const back=document.createElement('button');back.id='back-question';back.className='secondary';back.textContent=returnTo.startsWith('quiz/')?'返回本轮题目':'返回原题';
  const toolbar=main.querySelector('.study-tools');if(toolbar)toolbar.after(back);else main.prepend(back);
  back.onclick=()=>go(returnTo,false,{resume:true});
 }else if(!['chapter','focus','recap','recall','predict'].includes(type))returnTo=null;
 main.focus({preventScroll:true});
 await Promise.all([document.fonts.ready,...Array.from(main.querySelectorAll('img'),img=>img.decode().catch(()=>{}))]);
 if(seq!==sequence)return;
 if(type==='recall'||type==='predict')scrollTo(0,0);
 else if(options.anchor)DTHStudy.restore(options.anchor);
 else if(pos&&Number.isFinite(pos.y))DTHStudy.restore(pos.anchor&&Number.isFinite(pos.anchor.y)?pos.anchor:{y:pos.y});
 else if(target&&type!=='focus')DTHStudy.aim(target);
 else scrollTo(0,0);
 DTHLibrary.followPoint?.(route);
 if(type==='focus'&&options.feedbackDemo)DTHDeepReading.focusExample(main,target);
 D.ready=true;
 await savePosition();
 if(seq!==sequence)return;
 preparation?.questionReady();
if(notebookUpdate&&/^(mistakes|history)(\/|$)/.test(route)){notebookUpdate=false;queueMicrotask(()=>go(route,true))}
 }catch(e){if(seq!==sequence)return;main.innerHTML='<p class="warning">'+esc(e.message)+'</p>';notice(e.message)}}
function historyReplace(r){window.history.replaceState(null,'','#'+r)}
document.addEventListener('click',ev=>{const a=ev.target.closest('a[href^="#"]');if(a){ev.preventDefault();if(a.dataset.knowledge)returnTo=a.dataset.quizBack||'question/'+a.dataset.knowledge;go(a.getAttribute('href').slice(1),false,{feedbackDemo:a.hasAttribute('data-feedback-demo')})}});
// Save the first scroll immediately, then coalesce the rest of a gesture.
window.addEventListener('scroll',()=>{
 if(!D.ready||resizeFrame||innerWidth!==layoutWidth)return;
 const remaining=48-(performance.now()-lastPositionWrite);
 clearTimeout(positionTimer);
 if(remaining<=0)savePosition();
 else positionTimer=setTimeout(()=>{if(D.ready&&!resizeFrame)savePosition()},remaining);
},{passive:true});
// On rotation use the last point captured before reflow, never a point
// sampled from the intermediate layout. Avoid adjusting for the soft keyboard.
window.addEventListener('resize',()=>{
 if(!D.ready||(!resizeFrame&&layoutWidth===innerWidth))return;
 if(!readingPoint?.sid){layoutWidth=innerWidth;return}
 const anchor=readingPoint,seq=sequence;
 clearTimeout(positionTimer);cancelAnimationFrame(resizeFrame);
 resizeFrame=requestAnimationFrame(()=>{resizeFrame=requestAnimationFrame(()=>{
  resizeFrame=0;
  if(!D.ready||seq!==sequence)return;
  DTHStudy.restore(anchor);
  savePosition();
 })});
},{passive:true});
window.addEventListener('pagehide',savePosition);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')savePosition()});
window.addEventListener('hashchange',()=>go(location.hash.slice(1)));window.addEventListener('beforeunload',ev=>{if(D.pending||active?.error||DTHLibrary.dirty()||trainingDirty()){ev.preventDefault();ev.returnValue='尚有未保存内容'}});
window.addEventListener('study-storage-readonly',ev=>{if(ev.detail?.courseId!==course.id)return;storageMode();DTHStudy.updateMarks();notice('本地写入已暂停；已有记录仍可尝试查看和导出。'+ev.detail.message)});
makeNav();DTHReader.setup(course,esc);DTHStudy.setup({main,D,savePosition,course,esc,link,source,readLesson,blocks,go,canWrite,notice,route:()=>route,isCurrent:seq=>sequence===seq});
DTHLibrary.setup({main,D,course,esc,link,head,math,blocks,notice,go,canWrite,showAnswer,route:()=>route});
(async()=>{try{D.db=await StudyStore.open(course.id);if(D.db.channel)D.db.channel.onmessage=ev=>{if(ev.data?.tables?.includes('notes'))DTHLibrary.reload(true).catch(e=>notice(e.message));if(ev.data?.tables?.includes('progress'))DTHStudy.reload().then(()=>{if(route==='home'&&D.ready)go('home',true)}).catch(e=>notice(e.message));if(ev.data?.tables?.some(t=>['events','attempts'].includes(t))&&/^(mistakes|history)(\/|$)/.test(route)){if(D.ready)go(route,true);else notebookUpdate=true}};if(D.db.writeError)notice('本地写入不可用，已有记录可尝试查看和导出。'+D.db.writeError.message)}catch(e){D.db=null;notice(e.message)}storageMode();await DTHPreferences.boot();await DTHLibrary.boot();try{await DTHStudy.reload()}catch(e){notice('学习标记读取失败。'+e.message)}let pos=null;try{pos=D.db?await D.db.get('settings','position'):null}catch(e){notice('读取学习位置失败：'+e.message)}const cached=temporaryPosition();
 const requested=location.hash.slice(1);
 // Only a same-tab reload may use the synchronous handoff. An older tab
 // must not override newer activity, another edition or an explicit link.
 if(cached?.route===requested&&DTHStudy.isReadingRoute(requested)&&Number.isFinite(cached.y)&&
    cached.edition===course.version&&Date.parse(cached.at)>=(Date.parse(pos?.at)||0)&&
    Math.abs(Date.now()-Date.parse(cached.at))<30000)pos=cached;
 let start=requested||(typeof pos?.route==='string'&&pos.route)||'home';
 if(/^(chapter|focus|recap|question|prep-unit)(\/|$)/.test(start)&&!DTHStudy.isReadingRoute(start)){
  const [type,id]=start.split('/');
  const chapter=course.chapters.find(c=>c.id===id);
  const alias=type==='question'&&DTHMistakes.resolveCurrent(course,id)?.question;
  if(type==='question')start=alias?'question/'+alias.id:'history';
  else if(['chapter','focus','recap','recall','predict'].includes(type)&&chapter)start='chapter/'+chapter.id;
  else start='home';
  notice('原学习位置已随教材更新。请核对当前位置，原作答仍可在学习历史查看。');
 }
 await go(start,false,{resume:true,position:pos});
})();
})();
