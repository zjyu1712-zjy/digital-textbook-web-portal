"""Offline build helpers; structural validation does not establish semantic correctness."""
from pathlib import Path
import active_learning, point_locations
from source_integrity import report_integrity
import argparse,base64,copy,hashlib,html,json,mimetypes,os,re,shutil,subprocess,sys
from html.parser import HTMLParser
from task_contract import classify,validate_contract
from review_audit import validate_learning_map,review_fingerprint,audit_reviews
from preparation import validate_preparation
from experiments import bundles
from reading import reading_errors, teaching_math, reading_report
from grading import validate_grading
from grade_proofs import grade_report
from incremental import review_checkpoint,review_delta
from independent_audit import create_plan,review_packet,audit_independent
from chapter_status import chapter_binding,chapter_status,validate_chapter_checks,validate_learning_scope
from resource_budget import analyze_html,enforce_budget,ResourceBudgetExceeded
from discipline_checks import report_discipline_checks,validate_discipline_checks
SKILL=Path(__file__).resolve().parents[1]
MODES={'textbook','slides','outline','combined'}
DISCIPLINES={'math','theory','models','accounting','statistics','general'}
FIELDS={'text','fill','number','choice','multiple','formula','matrix','journal','table'}
BLOCKS={'paragraph','heading','list','math','matrix','table','image','details','diagram'}
ORIGINS={'textbook_example','textbook_exercise','teacher_exercise','exam','auxiliary_exercise','ai_supplement'}
def read(p):return json.loads(Path(p).read_text(encoding="utf-8"))
def write(p,d):Path(p).parent.mkdir(parents=True,exist_ok=True);Path(p).write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding="utf-8")
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb') as f:
  for b in iter(lambda:f.read(1048576),b''):h.update(b)
 return h.hexdigest()
def stable(x):return json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'))
def walk_blocks(bs):
 for b in bs:
  yield b
  if b.get('type')=='details':yield from walk_blocks(b.get('blocks',[]))
def all_blocks(d):
 for c in d.get('chapters',[]):
  for s in c.get('sections',[]):yield from walk_blocks(s.get('blocks',[]))
 for q in d.get('questions',[]):
  yield from walk_blocks(q.get('prompt',[]));yield from walk_blocks(q.get('answer',{}).get('blocks',[]))
 for e in d.get('exams',[]):yield from walk_blocks(e.get('instructions',[]))
def substantive(bs):return any(b.get('text','').strip() or any(r.get('text')or r.get('tex')for r in b.get('runs',[])) or b.get('tex') or b.get('rows') or b.get('items') or b.get('path') or b.get('lines') for b in walk_blocks(bs) if b.get('type')!='heading')
def block_shape_error(b):
 t=b.get('type');rows=b.get('rows')
 if t=='matrix'and(not isinstance(rows,list)or not rows or any(not isinstance(r,list)or not r for r in rows)or len({len(r)for r in rows})!=1):return 'ragged matrix'
 if t=='table':
  columns=b.get('columns')
  if not isinstance(columns,list)or not columns or not isinstance(rows,list)or any(not isinstance(r,list)or len(r)!=len(columns)for r in rows):return 'table column count mismatch'
 return None
def validate(d,inv,*,strict_integrity=False,require_profile=None):
 e=[];ids={};targets={};questions={};sources={s.get('id'):s for s in d.get('sources',[])}
 def ident(o,kind):
  k=o.get('id')
  if not isinstance(k,str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}',k):e.append(f'{kind}: invalid ID')
  elif k in ids:e.append('duplicate ID '+k)
  else:ids[k]=kind
 def refs(rs,label,required=True):
  if required and not rs:e.append(label+': missing source references')
  for r in rs or []:
   if r.get('sourceId') not in sources or not r.get('locator'):e.append(label+': invalid source locator')
 if d.get('schemaVersion')not in (1,2):e.append('unsupported schemaVersion')
 ident(d,'book')
 if not all(d.get(k)for k in ['title','edition','version']):e.append('book metadata incomplete')
 for s in d.get('sources',[]):
  ident(s,'source')
  if not all(s.get(k)for k in ['title','role','identity','sha256','locator']):e.append('source metadata incomplete')
 org=d.get('organization',{})
 if org.get('mode') not in MODES or not org.get('reason'):e.append('material mode/reason required')
 if not org.get('primarySourceIds') or any(x not in sources for x in org.get('primarySourceIds',[])):e.append('primary sources invalid')
 if not d.get('disciplines') or not set(d['disciplines'])<=DISCIPLINES:e.append('discipline invalid')
 if d.get('scope',{}).get('completeness') not in ('excerpt','complete','incomplete') or not d.get('scope',{}).get('description'):e.append('scope required')
 chids={c.get('id')for c in d.get('chapters',[])};sids={s.get('id')for c in d.get('chapters',[])for s in c.get('sections',[])}
 for c in d.get('chapters',[]):
  ident(c,'chapter')
  if not c.get('sections') and not (isinstance(c.get('pending'),dict) and isinstance(c['pending'].get('reason'),str) and c['pending']['reason'].strip() and d.get('scope',{}).get('completeness') in ('excerpt','incomplete')):e.append('empty chapter')
  for s in c.get('sections',[]):
   ident(s,'section');targets[s.get('id')]=s
   if not substantive(s.get('blocks',[])):e.append(str(s.get('id'))+': title without body')
   refs(s.get('sourceRefs'),str(s.get('id')))
 for q in d.get('questions',[]):
  ident(q,'question');targets[q.get('id')]=q;questions[q.get('id')]=q
  if not substantive(q.get('prompt',[])):e.append('problem statement absent')
  if q.get('origin') not in ORIGINS:e.append('question origin invalid')
  if not q.get('version') or not q.get('number'):e.append('question version/number missing')
  if not q.get('chapterIds') or not set(q['chapterIds'])<=chids:e.append('chapter mapping invalid')
  if not set(q.get('knowledgeIds',[]))<=sids:e.append('knowledge link invalid')
  refs(q.get('sourceRefs'),str(q.get('id')),q.get('origin')!='ai_supplement')
  ps=set();fs=set()
  for part in q.get('parts',[]):
   if not part.get('id') or part['id'] in ps:e.append('subquestion ID missing/duplicated')
   ps.add(part.get('id'))
   if not part.get('fields'):e.append('subquestion not answerable')
   for f in part.get('fields',[]):
    if not f.get('id') or f.get('id')in fs or not f.get('label') or f.get('kind')not in FIELDS:e.append('invalid answer field')
    fs.add(f.get('id'))
    if f.get('kind')in ('choice','multiple')and not f.get('options'):e.append('choice options absent')
    if f.get('kind')in ('matrix','journal','table')and(not f.get('columns')or not f.get('rows')):e.append('table shape absent')
  if not ps:e.append('question has no parts')
  a=q.get('answer',{})
  if a.get('provenance')not in ('original','teacher','unconfirmed','ai')or not a.get('version'):e.append('answer provenance/version required')
  if a.get('status')not in ('ready','pending','missing'):e.append('answer status required')
  if a.get('status')=='ready'and not substantive(a.get('blocks',[])):e.append('ready answer lacks solution')
  refs(a.get('sourceRefs',[]),'answer '+str(q.get('id')),a.get('provenance')in ('original','teacher'))
  e.extend(validate_grading(q, d.get('partSolutions') or {}))
 # Personal-study metadata never counts toward source coverage.
 valid_id=lambda k:isinstance(k,str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}',k)
 remap=d.get('migrations',{})
 if not isinstance(remap,dict):e.append('invalid migrations');remap={}
 aliases=remap.get('sectionAliases',{})
 if not isinstance(aliases,dict):e.append('invalid sectionAliases');aliases={}
 for k in aliases:
  v=k;seen=set()
  while valid_id(v) and v in aliases and v not in seen:seen.add(v);v=aliases[v]
  if k in sids or not valid_id(v) or v not in sids:e.append('invalid sectionAliases target or cycle')
 study=d.get('studyPoints',{})
 if not isinstance(study,dict) or set(study)-sids:e.append('invalid studyPoints sections');study={}
 groups=[]
 for c in d.get('chapters',[]):
  for s in c.get('sections',[]):
   sid=s.get('id');groups.append(s.get('blocks',[]))
   if 'knowledgePoints' in s and sid in study:e.append('conflicting knowledgePoints')
   points=s.get('knowledgePoints',study.get(sid,[]))
   if not isinstance(points,list):e.append('invalid knowledgePoints');continue
   for point in points:
    if not isinstance(point,dict):e.append('invalid knowledge point');continue
    ident(point,'knowledge point')
    if not isinstance(point.get('title'),str) or not point['title'].strip() or isinstance(point.get('id'),str) and point['id'] in aliases:e.append('invalid knowledge point title or reused old ID')
    qs=point.get('questionIds',[])
    if not isinstance(qs,list) or any(not valid_id(i) or i not in questions or sid not in questions[i].get('knowledgeIds',[]) for i in qs) or len(set(qs))!=len(qs):e.append('knowledge point question mapping invalid')
 for q in questions.values():groups.extend([q.get('prompt',[]),q.get('answer',{}).get('blocks',[])])
 for group in groups:
  names=set()
  for b in walk_blocks(group):
   if 'anchorId' in b:
    aid=b['anchorId']
    if not valid_id(aid) or aid in names:e.append('invalid or duplicate anchorId')
    else:names.add(aid)
 for b in all_blocks(d):
  t=b.get('type')
  if t not in BLOCKS:e.append('unsupported block '+str(t))
  if t=='math'and not b.get('tex'):e.append('empty formula')
  if t=='paragraph'and 'runs'in b:
   if not isinstance(b['runs'],list)or any(r.get('type')not in ('text','math')or not r.get('text'if r.get('type')=='text'else'tex')for r in b['runs']):e.append('invalid inline paragraph')
  shape_error=block_shape_error(b)
  if shape_error:e.append(shape_error)
  if t=='image'and(not b.get('alt')or not b.get('path')or re.match(r'^(?:\w+:|//)',b.get('path',''))):e.append('image requires local path and alt')
  if t=='image'and d.get('schemaVersion')==2 and not re.fullmatch(r'[0-9a-f]{64}',str(b.get('sha256',''))):e.append('v2 image requires actual sha256 digest')
 for ex in d.get('exams',[]):
  ident(ex,'exam')
  if not ex.get('questionIds')or any(x not in questions or questions[x]['origin']!='exam'for x in ex['questionIds']):e.append('exam membership invalid')
 cover={};reviewed=set();itemids=set()
 for row in d.get('coverage',[]):
  if row.get('sourceItemId')in cover:e.append('duplicate coverage record')
  cover[row.get('sourceItemId')]=row
 for r in d.get('semanticReviews',[]):
  if r.get('result')=='pass'and all(r.get(k)for k in ('reviewer','method','evidence')):reviewed.update(r.get('targetIds',[]))
 for item in inv.get('items',[]):
  k=item.get('id')
  if k in itemids:e.append('duplicate source item')
  itemids.add(k);refs([{'sourceId':item.get('sourceId'),'locator':item.get('locator')}],str(k))
  row=cover.get(k,{})
  if row.get('status')!='covered'or not row.get('targets'):e.append(str(k)+': not covered');continue
  actual=set()
  for tid in row['targets']:
   if tid not in targets:e.append(str(k)+': nonexistent target '+str(tid));continue
   if tid not in reviewed:e.append(str(tid)+': semantic review not recorded')
   actual.update(p.get('id')for p in targets[tid].get('parts',[]))
  if not set(item.get('expectedParts',[]))<=actual:e.append(str(k)+': omitted subquestions')
 if not itemids:e.append('independent source inventory missing')
 if set(cover)-itemids:e.append('ungrounded inventory entries')
 if d.get('schemaVersion')==2:
  e.extend(validate_contract(d));e.extend(validate_learning_map(d,inv));e.extend(audit_reviews(d,inv)['errors'])
 elif any(r.get('binding')for r in d.get('semanticReviews',[])if isinstance(r,dict)):
  e.extend(audit_reviews(d,inv)['errors'])
 e.extend(active_learning.validate(d))
 e.extend(point_locations.validate_point_locations(d))
 integrity=report_integrity(d,inv)
 e.extend(integrity['errors'])
 grades=grade_report(d)
 e.extend(grades['errors'])
 if integrity.get('profile') in ('3.2','3.3','3.4','3.5','3.6','3.7') and grades.get('pendingSteps'):
  e.append('逐步复核尚有 '+str(grades['pendingSteps'])+' 处未完成，请查看 gradeChecks.stepReview 并回查原资料')
 if require_profile is not None and integrity.get('profile')!=require_profile:
  e.append('sourceIntegrity: 新教材须使用核查规则 '+str(require_profile))
 if (strict_integrity or require_profile is not None) and integrity['status']=='not-configured':e.append('sourceIntegrity: 缺少严格模式原页和逐问核查')
 e.extend(validate_chapter_checks(d,inv))
 e.extend(validate_learning_scope(d))
 e.extend(validate_discipline_checks(d))
 e.extend(validate_preparation(d))
 e.extend(reading_errors(d,all_blocks(d)))
 independent=d.get('independentReview')
 required=isinstance(independent,dict)and independent.get('required')is True
 if isinstance(independent,dict)and 'required'in independent and type(independent['required'])is not bool:e.append('independentReview.required must be boolean')
 sampled=audit_independent(d,inv,required=required)
 e.extend(sampled['errors'])
 if sampled['status']in ('failed','invalid','stale')or(required and sampled['status']!='sampled-pass')or((d.get('sourceIntegrity')or{}).get('profile') in ('3.5','3.6','3.7') and sampled['status']=='pending'):e.append('independent review: '+sampled['status'])
 return list(dict.fromkeys(e))
def checkpoint(d):
 shared={k:d.get(k)for k in ['organization','taskContract','preparation','disciplines','disciplineChecks','sources','edition','preferencesVersion']}
 if 'sourceIntegrity' in d:shared['sourceIntegrity']=d['sourceIntegrity']
 out={}
 for c in d['chapters']:
  qs=[q for q in d.get('questions',[])if c['id']in q['chapterIds']]
  payload={'shared':shared,'active':active_learning.for_chapter(d,c),'chapter':c,'questions':qs}
  if (d.get('sourceIntegrity') or {}).get('profile') in ('3.4','3.5','3.6','3.7'):
   from incremental import local_inputs
   targets={t['id'] for t in qs+c.get('sections',[])}
   payload['reviewInputs']=local_inputs(d,targets)
  if 'pointLocations' in d:payload['pointLocations']=point_locations.for_chapter(d,c)
  for key in ('studyPoints','deepReading','partSolutions'):
   if key!='studyPoints' and key not in d:continue
   values=d.get(key,{})
   targets=qs if key=='partSolutions' else c.get('sections',[])
   payload[key]={row['id']:values[row['id']] for row in targets if isinstance(values,dict) and row['id'] in values}
  out[c['id']]=hashlib.sha256(stable(payload).encode()).hexdigest()
 return out
def changed(a,b):return sorted(k for k in a.keys()|b.keys()if a.get(k)!=b.get(k))
def math_expressions(d):
 yield from teaching_math(d)
 yield from active_learning.formulas(d)
 for b in all_blocks(d):
  if b['type']=='math':yield b['tex']
  elif b['type']=='paragraph':
   for run in b.get('runs',[]):
    if run['type']=='math':yield run['tex']
  elif b['type']=='matrix':
   if block_shape_error(b):raise ValueError('matrix has invalid rows; repair its shape before formula validation')
   yield r'\begin{pmatrix}'+r'\\'.join('&'.join(str(c)for c in row)for row in b['rows'])+r'\end{pmatrix}'
def inspect_html(path):
 class Check(HTMLParser):
  def __init__(self):super().__init__();self.errors=[]
  def handle_starttag(self,tag,attrs):
   a=dict(attrs)
   for k in ('src','href','poster'):
    v=a.get(k,'')
    if v and not v.startswith(('data:','#')):self.errors.append('external resource '+v[:100])
   if any(k.startswith('on')for k in a):self.errors.append('inline event handler')
 p=Check();s=Path(path).read_text(encoding="utf-8");p.feed(s)
 for u in re.findall(r'url\(([^)]+)\)',s):
  if not u.strip('"\' ').startswith(('data:','#')):p.errors.append('external CSS URL '+u[:80])
 return p.errors
def embedded_math_css():
 css=(SKILL/'assets/vendor/katex.min.css').read_text(encoding='utf-8')
 def font_sources(match):
  # All supported browsers read WOFF2; keep one bundled source per face.
  urls=re.findall(r'url\(([^)]+)\)',match.group(1))
  names=[Path(url.strip('"\' ')).name for url in urls]
  names=[name for name in names if name.endswith('.woff2')]
  if len(names)!=1:raise ValueError('font face requires exactly one bundled WOFF2 source')
  p=SKILL/'assets/vendor'/names[0]
  if not p.is_file():raise ValueError('missing font '+names[0])
  encoded=base64.b64encode(p.read_bytes()).decode()
  return 'src:url(data:font/woff2;base64,'+encoded+') format("woff2")'
 return re.sub(r'src:([^;}]+)',font_sources,css)
def build(data,inventory,dest,asset_root,allow_incomplete=False,node=None,*,warning_bytes=60*1024**2,limit_bytes=100*1024**2,size_report=None,strict_integrity=False,require_profile=None):
 if size_report is not None and Path(size_report).resolve()==Path(dest).resolve():raise ValueError('体积报告不能与HTML使用同一路径')
 d=copy.deepcopy(data);errors=validate(d,inventory,strict_integrity=strict_integrity,require_profile=require_profile)
 integrity=report_integrity(d,inventory) if strict_integrity or require_profile is not None else None
 if integrity is not None and (integrity['status']!='pass' or (require_profile is not None and integrity.get('profile')!=require_profile)):
  raise ValueError('strict source integrity check failed: '+'; '.join(errors))
 active_errors=active_learning.validate(d)
 if active_errors:raise ValueError('\n'.join(active_errors))
 ui_errors=reading_errors(d,all_blocks(d))
 if ui_errors:raise ValueError('invalid reading data: '+'; '.join(ui_errors))
 prep_errors=validate_preparation(d)
 if prep_errors:raise ValueError("invalid preparation configuration: " + "; ".join(prep_errors))
 if errors and not allow_incomplete:raise ValueError('\n'.join(errors))
 shape_errors=[block_shape_error(b)for b in all_blocks(d)if block_shape_error(b)]
 if shape_errors:raise ValueError('内容块无法显示，请先修复行列结构：'+', '.join(dict.fromkeys(shape_errors)))
 if errors:d['scope']['completeness']='incomplete'
 d['validation']={'structuralErrors':errors,'sourceItems':len(inventory['items']),'counts':{k:sum(q['origin']==k for q in d['questions'])for k in sorted(ORIGINS)},'assurance':audit_reviews(d,inventory),'independent':audit_independent(d,inventory),'disciplineChecks':report_discipline_checks(d),'chapterStatus':chapter_status(d,inventory),'note':'结构和审校时效验证不证明学术正确；语义核查仍须实际对读。'}
 d['validation']['sourceIntegrity']=report_integrity(d,inventory)
 gr=grade_report(d,probes=True)
 probes=gr.pop('probes',[])
 if gr['errors']:raise ValueError('判分依据存在冲突，修正或明确改为自评后再构建：'+' / '.join(gr['errors']))
 if probes:
  exe=node or os.environ.get('NODE_BINARY') or shutil.which('node')
  if not exe:raise ValueError('需 Node 运行实际判分器复核客观题')
  trial=subprocess.run([exe,str(SKILL/'scripts/check_grading.cjs')],input=json.dumps(probes),text=True,encoding='utf-8',capture_output=True,timeout=90)
  if trial.returncode:raise ValueError('判分器复核失败 '+trial.stderr[:600])
  gr['simulatedInputs']=json.loads(trial.stdout)['checks']
  if gr.get('unitChecks',0)!=json.loads(trial.stdout).get('unitChecks',0):raise ValueError('单位判分探针数目不完整')
  if gr['simulatedInputs']!=2*gr['fields']:raise ValueError('判分探针数目不完整')
 if (require_profile in ('3.2','3.3','3.4','3.5','3.6','3.7') or (d.get('sourceIntegrity') or {}).get('profile') in ('3.3','3.4','3.5','3.6','3.7')) and gr.get('pendingSteps'):
  raise ValueError('严格交付仍有计算步骤待核')
 if (d.get('sourceIntegrity') or {}).get('profile') in ('3.2','3.3','3.4','3.5','3.6','3.7'):
  gr['stepReview']=[{k:v for k,v in row.items() if k in ('targetId','questionId','scope','path','ordinal','status')} for row in gr.get('stepReview',[])]
 d['validation']['gradeChecks']=gr
 # Incorrect sample inputs and proof notes belong only to the build workspace.

 # Physical-page observations stay in the private workspace, never the learning file.
 d['sourceInventory']={k:v for k,v in inventory.items() if k!='pageEvidence'}
 d['validation']['reading']=reading_report(d)
 d['validation']['active']=active_learning.prepare(d)
 expressions=list(math_expressions(d))
 if expressions:
  n=node or os.environ.get('NODE_BINARY')or shutil.which('node')
  if not n:raise ValueError('需Node验证公式；未完成公式核验，停止交付')
  r=subprocess.run([n,str(SKILL/'scripts/check_math.cjs'),str(SKILL/'assets/vendor/katex.min.js')],input=json.dumps(expressions),text=True,encoding="utf-8",capture_output=True)
  if r.returncode:raise ValueError('formula validation failed: '+r.stderr)
 root=Path(asset_root).resolve()
 output_paths={Path(dest).resolve()}
 if size_report is not None:output_paths.add(Path(size_report).resolve())
 # Share bytes while retaining per-occurrence paths, captions, anchors and source checks.
 image_pool={}; d.pop('imagePool',None)
 for b in all_blocks(d):
  if b['type']=='image':
   b.pop('imageRef',None)
   p=(root/b['path']).resolve()
   if not p.is_relative_to(root):raise ValueError('asset outside approved input root')
   if p in output_paths:raise ValueError('输出HTML或体积报告不能覆盖输入图片：'+str(b['path']))
   mime=mimetypes.guess_type(str(p))[0]
   if mime not in ('image/png','image/jpeg','image/webp','image/gif'):raise ValueError('image must be local raster; use structured diagram for SVG')
   if d.get('schemaVersion')==2 and sha(p)!=b.get('sha256'):raise ValueError('image content changed: update image sha256 and re-review '+str(b['path']))
   raw=p.read_bytes()
   uri='data:'+mime+';base64,'+base64.b64encode(raw).decode()
   image_pool.setdefault(uri,[]).append(b)
 for uri,placements in image_pool.items():
  if len(placements)==1:
   placements[0]['data']=uri
   continue
  pool=d.setdefault('imagePool',[])
  index=len(pool)
  pool.append(dict(type='image',path=placements[0]['path'],data=uri,sha256=placements[0].get('sha256')))
  for b in placements:
   b.pop('data',None)
   b['imageRef']=index
 d.pop('gradeProofs',None)
 d.pop('calculationReviews',None)
 d.pop('independentReview',None)  # Keep source-first notes in the review workspace.
 d.pop('reflectionVersions',None)
 if d.get('deepReading'):
  d['reflectionVersions']={sid:hashlib.sha256(json.dumps([g.get(k) for k in ('changeCase','support','whySteps')],sort_keys=True,ensure_ascii=False).encode()).hexdigest() for sid,g in d['deepReading'].items() if g.get('support')}
 payload=json.dumps(d,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
 modules=bundles(d['validation']['reading'])
 values={'TITLE':html.escape(d['title']),'MATH_CSS':embedded_math_css(),'MATH_JS':(SKILL/'assets/vendor/katex.min.js').read_text(encoding='utf-8'),'CSS':'\n'.join((SKILL/'assets'/f).read_text(encoding="utf-8")for f in ['style.css','mistakes.css','quality.css','preparation.css','reading.css','deep-reading.css','story.css','labs.css',*(m+'.css' for m in modules),'preferences.css','study.css','recap.css','anchors.css','mastery.css','library.css','active.css','recall.css','practice.css','plan.css','quiz.css','reader26.css','reader27.css','reader28.css','reflection33.css']),'DATA':payload,'JS':'\n'.join((SKILL/'assets'/f).read_text(encoding="utf-8")for f in ['storage.js','grading.js','mistakes.js','mistake_review.js','mistake_exports.js','quality.js','preparation.js','story.js','labs.js',*(m+'.js' for m in modules),'deep-reading.js','reading.js','preferences.js','study.js','recap.js','anchors.js','notebook-store.js','mastery.js','library-exports.js','library.js','active-store.js','active.js','recall.js','practice.js','quiz.js','plan.js','parts.js','backup-tools.js','coach.js','reflection33.js','app.js'])}
 shell=(SKILL/'assets/shell.html').read_text(encoding="utf-8")
 shell=re.sub(r'@@([A-Z_]+)@@',lambda m:values[m[1]],shell)
 resources=analyze_html(shell,warning_bytes=warning_bytes,limit_bytes=limit_bytes)
 if d.get('imagePool'):
  resources['sharedImages']=[dict(index=i,paths=[b['path'] for b in image_pool[item['data']]],savedURIBytes=(len(image_pool[item['data']])-1)*len(item['data'])) for i,item in enumerate(d['imagePool'])]
 if size_report is not None:write(size_report,resources)
 enforce_budget(resources)
 dest=Path(dest);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(shell.encode("utf-8"))
 issues=inspect_html(dest)
 if issues:raise ValueError('packaging validation: '+str(issues))
 d['validation']['resources']=resources
 return d['validation']
def inventory_files(paths):
 rows=[]
 for name in paths:
  p=Path(name).resolve()
  if not p.is_file():raise ValueError('仅接收明确文件路径，不自动扫描目录：'+str(p))
  if re.search(r'cookie|secret|credential|token|\.env',p.name,re.I):raise ValueError('排除疑似凭证文件')
  rows.append({'path':str(p),'bytes':p.stat().st_size,'sha256':sha(p),'role':'unclassified','identity':'pending content inspection'})
 return rows
def main():
 for stream in (sys.stdout,sys.stderr):
  if hasattr(stream,'reconfigure'):stream.reconfigure(encoding='utf-8')
 ap=argparse.ArgumentParser(description=__doc__);sp=ap.add_subparsers(dest='cmd',required=True)
 a=sp.add_parser('inventory');a.add_argument('files',nargs='+');a.add_argument('--out',required=True)
 a=sp.add_parser('classify');a.add_argument('input');a.add_argument('--chapter');a.add_argument('--out',required=True)
 for cmd in ('review-state','review-binding'):
  a=sp.add_parser(cmd);a.add_argument('course');a.add_argument('--inventory',required=True);a.add_argument('--out',required=True)
  if cmd=='review-binding':a.add_argument('--targets',nargs='+',required=True)
 for cmd in ('independent-plan','independent-packet','independent-state','chapter-state','chapter-binding'):
  a=sp.add_parser(cmd);a.add_argument('course');a.add_argument('--inventory',required=True);a.add_argument('--out',required=True)
  if cmd=='independent-plan':
   a.add_argument('--producer',required=True);a.add_argument('--minimum-per-group',type=int,default=1);a.add_argument('--extra-items',nargs='*')
  if cmd=='independent-packet':
   a.add_argument('--plan',required=True);a.add_argument('--phase',choices=['source','compare'],default='source');a.add_argument('--source-read');a.add_argument('--sample')
  if cmd=='independent-state':a.add_argument('--required',action='store_true')
  if cmd=='chapter-binding':a.add_argument('--chapter',required=True)
 for cmd in ('validate','build'):
  a=sp.add_parser(cmd);a.add_argument('course');a.add_argument('--inventory',required=True);a.add_argument('--out',required=True)
  a.add_argument('--require-profile',choices=['2.7','2.8','2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'],help='Enforce the current strict page scan and per-part conclusion contract')
  a.add_argument('--strict-integrity',action='store_true',help='Require source-page reverse checks and answers for every part, including incomplete builds')
  if cmd=='build':
   a.add_argument('--assets',default='.');a.add_argument('--allow-incomplete',action='store_true');a.add_argument('--node')
   a.add_argument('--warn-mib',type=int,default=60);a.add_argument('--max-mib',type=int,default=100);a.add_argument('--size-report',help='体积分项报告，默认写入HTML路径后加.size.json')
 a=sp.add_parser('inspect');a.add_argument('html')
 a=sp.add_parser('active-binding');a.add_argument('course');a.add_argument('--out',required=True)
 a=sp.add_parser('checkpoint');a.add_argument('course');a.add_argument('--out',required=True);a.add_argument('--previous')
 a=sp.add_parser('review-diff');a.add_argument('course');a.add_argument('--inventory',required=True);a.add_argument('--previous');a.add_argument('--out',required=True)
 args=ap.parse_args()
 try:
  if args.cmd=='inventory':write(args.out,inventory_files(args.files))
  elif args.cmd=='active-binding':write(args.out,{'fingerprints':active_learning.bindings(read(args.course)),'note':'摘要仅用于绑定已实际核查的训练。'})
  elif args.cmd=='classify':
   d=read(args.input);write(args.out,classify(d['sources'],d.get('evidence',[]),organization=d.get('organization'),contract=d.get('taskContract'),chapter_id=args.chapter))
  elif args.cmd=='review-state':
   report=audit_reviews(read(args.course),read(args.inventory));write(args.out,report);print(json.dumps({'status':report['status']},ensure_ascii=False));return 1 if report.get('errors')else(0 if report['status']=='pass'else(2 if report['status']=='legacy-unverified'else 1))
  elif args.cmd=='review-binding':
   fingerprint=review_fingerprint(read(args.course),read(args.inventory),args.targets)
   write(args.out,{'targetIds':args.targets,'binding':{'version':1,'fingerprint':fingerprint},'note':'仅计算当前内容指纹，不创建审查结论；实际核查完成后才可将绑定写入对应审校记录。'})
  elif args.cmd=='independent-plan':
   write(args.out,create_plan(read(args.course),read(args.inventory),args.producer,args.minimum_per_group,args.extra_items))
  elif args.cmd=='independent-packet':
   write(args.out,review_packet(read(args.course),read(args.inventory),read(args.plan),phase=args.phase,source_read=read(args.source_read)if args.source_read else None,sample_id=args.sample))
  elif args.cmd=='independent-state':
   report=audit_independent(read(args.course),read(args.inventory),required=args.required);write(args.out,report);print(json.dumps({'status':report['status'],'selectedCount':report['selectedCount'],'reviewedCount':report['reviewedCount']},ensure_ascii=False));return 0 if report['status']=='sampled-pass'else(2 if report['status']in ('not-reviewed','pending')and not report['required'] else 1)
  elif args.cmd=='chapter-binding':
   write(args.out,{'chapterId':args.chapter,'binding':chapter_binding(read(args.course),read(args.inventory),args.chapter),'note':'仅计算绑定，不生成验收结论。实际测试后记录检查范围、文件摘要与证据。'})
  elif args.cmd=='chapter-state':
   report=chapter_status(read(args.course),read(args.inventory));write(args.out,report);print(json.dumps({'chapters':len(report['chapters']),'errors':report['errors'],'note':report['note']},ensure_ascii=False));return bool(report['errors'])
  elif args.cmd=='validate':
   d=read(args.course);inv=read(args.inventory);e=validate(d,inv,strict_integrity=args.strict_integrity,require_profile=args.require_profile);write(args.out,{'errors':e,'sourceIntegrity':report_integrity(d,inv),'gradeChecks':grade_report(d),'structuralPass':not e,'reading':reading_report(d) if not e else None,'assurance':audit_reviews(d,inv),'independent':audit_independent(d,inv),'disciplineChecks':report_discipline_checks(d),'chapterStatus':chapter_status(d,inv),'semanticMeaning':'结构及审校时效通过不等于学术正确；旧v1自由文本记录不证明本轮审校完成'});print(json.dumps({'errors':e},ensure_ascii=False));return bool(e)
  elif args.cmd=='build':
   report_path=args.size_report or args.out+'.size.json'
   inputs={Path(args.course).resolve(),Path(args.inventory).resolve()}
   if Path(args.out).resolve() in inputs or Path(report_path).resolve() in inputs:raise ValueError('输出HTML或体积报告不能覆盖课程和来源清单输入')
   print(json.dumps(build(read(args.course),read(args.inventory),args.out,args.assets,args.allow_incomplete,args.node,warning_bytes=args.warn_mib*1024**2,limit_bytes=args.max_mib*1024**2,size_report=report_path,strict_integrity=args.strict_integrity,require_profile=args.require_profile),ensure_ascii=False))
  elif args.cmd=='inspect':
   e=inspect_html(args.html);print(json.dumps(e,ensure_ascii=False));return bool(e)
  elif args.cmd=='review-diff':
   if Path(args.out).resolve() in {Path(p).resolve() for p in [args.course,args.inventory,args.previous] if p}:raise ValueError('不能覆盖已有输入或检查点')
   state=review_checkpoint(read(args.course),read(args.inventory))
   delta=review_delta(read(args.previous) if args.previous else {},state)
   write(args.out,state);print(json.dumps(delta,ensure_ascii=False))
  elif args.cmd=='checkpoint':
   a=checkpoint(read(args.course));print(json.dumps({'affected':changed(read(args.previous),a)if args.previous else list(a)},ensure_ascii=False));write(args.out,a)
 except (ValueError,KeyError,OSError,json.JSONDecodeError)as e:print(str(e),file=sys.stderr);return 1
 return 0
if __name__=='__main__':sys.exit(main())
