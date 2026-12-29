"""Self-authored five-discipline text through the portal's real HTTP and browser path.
Run with the web repository or extracted release as the current working directory.
The synthetic model supplies known responses; no remote providers are called.
"""
import base64
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import threading
import time
from urllib.request import Request, urlopen
from wsgiref.simple_server import make_server

ROOT = Path.cwd().resolve()
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]
from portal.config import Config
from portal.runner import Converter, load_pipeline
from portal.server import create_app
from portal.__main__ import ThreadedServer
from run_learning_browser import QuietHandler, verify_part_conclusions
from test_conversion import FixtureModel

DIR = ROOT / 'skill/examples'
def read(file):
    return json.loads(file.read_text(encoding='utf-8'))

RAW = (DIR/'subjects-source.txt').read_bytes()
INVENTORY = read(DIR/'subjects-inventory.json')
SOURCE = INVENTORY['items']
PARAGRAPHS = INVENTORY['pageEvidence'][0]['paragraphs']
BOOK = read(DIR/'subjects-course.json')
KINDS = ['basis','ledger','evidence','multiplier','sample']
assert len(SOURCE) == 10 and len(BOOK['chapters']) == len(BOOK['questions']) == len(KINDS)
assert hashlib.sha256(RAW).hexdigest() == BOOK['sources'][0]['sha256']

def why_steps(index, qid):
    sid = BOOK['chapters'][index]['sections'][0]['id']
    steps = copy.deepcopy(BOOK['deepReading'][sid]['whySteps'])
    for step in steps:
        if 'match' in step:
            assert step['match']['questionId'] == BOOK['questions'][index]['id']
            step['match']['questionId'] = qid
    return steps


def symbolic_reviews(requests, index, candidate):
    # Resolve each temporary ID to the matching, independently annotated public fixture.
    # Never pass author-supplied stamps to the converter.
    section = BOOK['chapters'][index]['sections'][0]
    qid, sid = candidate['questions'][0]['id'], candidate['sections'][0]['id']
    ids = {BOOK['questions'][index]['id']:qid, section['id']:sid}
    original = load_pipeline(ROOT/'skill').grade_report(BOOK)
    assert (original['checkedSteps'],original['reviewedSteps']) == (30,42)
    positions = {}
    for row in original['stepReview']:
        if row['targetId'] not in ids:
            continue
        path = list(row['path'])
        if row['scope']=='recall':
            path[0] = 'u'+str(index)+'_'+path[0]
        key = row['scope'],ids[row['targetId']],tuple(path),row['ordinal']
        assert key not in positions
        positions[key] = row

    # These six relations need mathematical context. Count them separately from arithmetic.
    explanations = {
        0: {(1,1): '矩阵两列为 (2,1)、(3,t)，主对角积减副对角积得到 2t−3。',
            (2,1): '第一列向量非零，二阶行列式为零恰好表示两列共线。',
            (2,2): '解 2t−3=0 得 t=1.5，此时第二列确为第一列的 1.5 倍。',
            (3,1): '第二问给定 t=−1，代入得行列式 −5，几何面积为其绝对值 5。'},
        3: {(1,1): '由 Y=C+I、C=45+0.8Y 得 0.2Y=45+I，所以乘数为 5。',
            (2,1): '投资从 35 降到 23 亿元，变动 −12 亿元，乘以 5 后产出变动 −60 亿元。代回得 45+272+23=340。'}
    }.get(index, {})
    assert len(requests) == len(positions) == (18,0,0,20,4)[index]
    rows = []
    for i, req in enumerate(requests, 1):
        assert req['id'] == i and req['reason'].strip() and req['status']=='pending'
        ref = positions.pop((req['scope'],req['targetId'],tuple(req['path']),req['ordinal']))
        assert req['expression'] == ref['expression'] and req['key'] != ref['key']
        if req['scope']=='answer':
            assert req['questionId']==qid
            block, = req['path']
            note = explanations.pop((block, req['ordinal']))
        else:
            note = BOOK['calculationReviews'][ref['key']]['result']
        original_review = BOOK['calculationReviews'][ref['key']]
        assert original_review['expression'] == req['expression']
        location = candidate['questions' if req['scope'] in ('answer','activeQuestion') else 'sections'][0]['sourceRefs'][0]
        assert location in req['sources']
        evidence = dict(status='verified', expression=req['expression'], sourceId=location['sourceId'],
                        locator=location['locator'], method=original_review['method'], result=note, issues=[])
        rows.append(dict(id=i, evidence=evidence))
    assert not explanations and not positions
    return rows


def reviewed_passages(data):
    """Replay only quotes and explanations. Public IDs, offsets and stamps must be rechecked."""
    coverage=load_pipeline(ROOT/'skill').source_integrity.coverage29
    slots=coverage.slots(BOOK)
    blocks={s['id']:s['blocks'] for c in BOOK['chapters'] for s in c['sections']}
    blocks.update({q['id']:q['prompt']+q['answer']['blocks'] for q in BOOK['questions']})
    replies=[]
    for req in data['passageRequests']:
        para=next(p for p in PARAGRAPHS if p['line']==req['line'] and p['column']==req['column'])
        tid=para['targetId']
        claim=para['passages'][req['sentence']-1]
        row={k:v for k,v in claim.items() if k not in ('refs','audited')}
        row.update(id=req['id'],refs=[])
        for ref in claim['refs']:
            k=ref['block']
            text=coverage.flatten(blocks[tid][k]) if type(k) is int else slots[tid][k]
            quote=text[ref['start']:ref['end']]
            assert hashlib.sha256(quote.encode()).hexdigest()==ref['stamp']
            row['refs'].append(dict(block=k,quote=quote,start=ref['start']))
        replies.append(row)
    return replies


class SubjectsModel(FixtureModel):
    def ask(self, stage, instructions, data, images=()):
        if stage.startswith('inventory:'):
            text = data['page']['text']
            assert text.strip() == RAW.decode('utf-8').strip(), 'Actual uploaded text did not reach inventory'
            assert [(p['line'],p['column']) for p in data['paragraphCandidates']] == [
                (p['line'],p['column']) for p in PARAGRAPHS]
            excluded = [dict(line=p['line'], column=p['column'], classification=p['classification'],
                             reason=p['excludedReason']) for p in PARAGRAPHS if 'excludedReason' in p]
            rows = []
            for n,r in enumerate(SOURCE):
                chapter = BOOK['chapters'][n//2]['title']
                assert chapter in text
                item = {'kind':r['kind'], 'label':r['locator'], 'chapterHint':chapter,
                        'summary':'测试替身，依据公开样本 '+chapter+' '+r['locator'],
                        'expectedParts':r['expectedParts']}
                item['paragraphRefs'] = [dict(line=p['line'], column=p['column']) for p in PARAGRAPHS
                                         if p.get('sourceItemId') == r['id']]
                if r['kind']=='exercise':
                    candidate = data['questionCandidates'][n//2]
                    assert candidate['label']=='练习'+str(1+n//2)
                    item['candidateLine'] = candidate['line']
                    item['candidateColumn'] = candidate['column']
                rows.append(item)
            return {'readability':'clear','pageKind':'teaching','visualCount':0,'reason':'自编五学科节选，逐行核对为纯文本，无原图表',
                    'issues':[],'items':rows,'excludedParagraphs':excluded}
        if stage.startswith('exclusion-review:'):
            positions = {(p['line'],p['column']):p for p in PARAGRAPHS if 'excludedReason' in p and p['risks']}
            assert len(data['exclusions']) == len(positions) == 6
            reviews = []
            for row in data['exclusions']:
                assert row['group']=='paragraphs'
                p = positions.pop((row['line'],row['column']))
                assert row['classification']==p['classification'] and row['reason']==p['excludedReason']
                reviews.append(dict(id=row['id'],review=p['exclusionReview']))
            return dict(issues=[],reviews=reviews)
        if stage == 'plan':
            inv = data['inventory']
            assert len(inv)==10 and len(data['primarySourceIds'])==1
            contract = copy.deepcopy(BOOK['taskContract'])
            contract['sourceUses'][0]['sourceId'] = data['primarySourceIds'][0]
            chapters = []
            for n,ch in enumerate(BOOK['chapters']):
                contract['chapterPlans'][n]['primarySourceIds'] = data['primarySourceIds']
                ids = [item['id'] for item in inv[2*n:2*n+2]]
                chapters.append({'id':ch['id'],'title':ch['title'],'units':[{'id':f'u{n}','itemIds':ids}]})
            return dict(title=BOOK['title'],edition=BOOK['edition'],mode='textbook',
                reason='仅上传自编的五学科片段，不含私人教材',disciplines=BOOK['disciplines'],
                scopeDescription=BOOK['scope']['description'],completeness='excerpt',issues=[],
                chapters=chapters,excluded=[],taskContract=contract)
        if stage.startswith('unit:'):
            assert not data['repairErrors'], data['repairErrors']
            n = int(data['unitId'][1:])
            page = data['pages'][0]
            assert page['text'].strip() == RAW.decode('utf-8').strip()
            ch = BOOK['chapters'][n]
            assert data['chapter']['id']==ch['id']
            section = copy.deepcopy(ch['sections'][0])
            question = copy.deepcopy(BOOK['questions'][n])
            learning,coverage,bindings = [],[],[]
            for i,target in enumerate([section, question]):
                pos = n*2+i
                inv = data['inventory'][i]
                assert inv['label']==SOURCE[pos]['locator']
                ref = {k:page[k] for k in ['sourceId','locator']}
                target['sourceRefs'] = [ref]
                tid = data['unitId']+('_question' if i else '_lesson')
                target['id'] = tid
                coverage.append(dict(sourceItemId=inv['id'],targets=[tid],status='covered'))
                for p in PARAGRAPHS:
                    if p.get('sourceItemId') == SOURCE[pos]['id']:
                        bindings.append(dict(sourceItemId=inv['id'], line=p['line'], column=p['column'],
                                             targetId=tid, blocks=p['blocks'][:]))
                mapped = copy.deepcopy(BOOK['learningMap'][pos])
                mapped.update(sourceItemId=inv['id'],explanationTargets=[tid],emphasisTargets=[tid])
                learning.append(mapped)
            assert {p['sourceItemId'] for p in data['pageParagraphs']} == {b['sourceItemId'] for b in bindings}
            question['knowledgeIds'] = [section['id']]
            points = copy.deepcopy(BOOK['studyPoints'].get(ch['sections'][0]['id'], []))
            for point in points:
                assert point['questionIds'] == [BOOK['questions'][n]['id']]
                point.update(id=data['unitId']+'_'+point['id'], questionIds=[question['id']])
            # Send a real unit with temporary references, without any author-supplied review.
            unit = {}
            for group, original, target in [('sections',ch['sections'][0],section),('questions',BOOK['questions'][n],question)]:
                item = copy.deepcopy(BOOK['active'][group][original['id']])
                del item['review']
                if 'parts' in item:
                    item['parts'] = {k:data['unitId']+'_'+v for k,v in item['parts'].items()}
                for activity in item.get('steps', []) + item.get('variants', []):
                    if 'pointId' in activity:
                        activity['pointId'] = data['unitId']+'_'+activity['pointId']
                unit[group] = {target['id']:item}
            prefix = data['unitId']+'_'
            recalls = []
            for raw in BOOK['recallItems']:
                if raw['sectionId'] != ch['sections'][0]['id']:
                    continue
                row = copy.deepcopy(raw)
                del row['review']
                row.update(id=prefix+raw['id'],sectionId=section['id'],pointId=prefix+raw['pointId'],
                           sourceRefs=section['sourceRefs'])
                if 'prerequisites' in row:
                    row['prerequisites'] = [prefix+key for key in raw['prerequisites']]
                recalls.append(row)
            guide = copy.deepcopy(BOOK['deepReading'][ch['sections'][0]['id']])
            del guide['review']
            guide.pop('links',None)  # This fixture sends only one section in each unit.
            guide['sourceRefs'] = section['sourceRefs']
            assert guide['coach']['practiceId'] == BOOK['questions'][n]['id']
            guide['coach']['practiceId'] = question['id']
            assert guide['changeCase']['practiceId'] == BOOK['questions'][n]['id']
            guide['changeCase']['practiceId'] = question['id']
            guide['whySteps'] = why_steps(n, question['id'])
            parts = copy.deepcopy(BOOK['partSolutions'][BOOK['questions'][n]['id']])
            for row in parts.values():
                del row['reviewNote'], row['reviewedDigest']
            locations = {prefix+pid:dict(copy.deepcopy(loc), sectionId=section['id'])
                         for pid,loc in BOOK['pointLocations'].items() if loc['sectionId']==ch['sections'][0]['id']}
            rules = []
            for original in BOOK['disciplineChecks']:
                if original['target']['targetId'] == BOOK['questions'][n]['id']:
                    rule = copy.deepcopy(original)
                    rule['id'] = prefix + original['id']
                    rule['target']['targetId'] = question['id']
                    rules.append(rule)
            proofs=BOOK['gradeProofs'].get(BOOK['questions'][n]['id'])
            return dict(sections=[section],questions=[question],learningMap=learning,coverage=coverage,active=unit,recallItems=recalls,
                        transferKinds={question['id']:copy.deepcopy(BOOK['transferKinds'][BOOK['questions'][n]['id']])},
                        gradeProofs={question['id']:copy.deepcopy(proofs)} if proofs else {},
                        paragraphBindings=bindings, pointLocations=locations, disciplineChecks=rules,
                        deepReading={section['id']:guide},partSolutions={question['id']:parts},
                        studyPoints={section['id']:points} if points else {},
                        issues=[],exams=[])
        if stage.startswith('review:'):
            n = int(data['context']['unitId'][1:])
            assert data['candidate']['sections'][0]['teaching']['experiment']['kind']==KINDS[n]
            assert data['candidate']['questions'][0]['parts'] == BOOK['questions'][n]['parts']
            checks = {}
            for group, original in [('sections',BOOK['chapters'][n]['sections'][0]),('questions',BOOK['questions'][n])]:
                target = data['candidate'][group][0]['id']
                activity = data['candidate']['active'][group][target]
                expected = BOOK['active'][group][original['id']]
                assert 'review' not in activity
                for field in ['predict','recall','hints']:
                    assert activity.get(field)==expected.get(field)
                checks[target] = '合成核查响应，仅测试传递。'+expected['review']['evidence']
            for row in data['candidate']['recallItems']:
                assert n == 0 and 'review' not in row
                original = next(x for x in BOOK['recallItems'] if row['id']=='u0_'+x['id'])
                assert row['reason']==original['reason']
                checks['@'+row['id']] = '合成核查响应，仅测试传递。'+original['review']['evidence']
            locations = data['candidate'].get('pointLocations', {})
            assert len(locations) == (2 if n==0 else 0)
            if n == 1:
                rule, = data['candidate']['disciplineChecks']
                assert rule['kind'] == 'journal_entries'
                assert rule['target']['targetId'] == data['candidate']['questions'][0]['id']
                assert rule['entries'] == BOOK['disciplineChecks'][0]['entries']
            qid = data['candidate']['questions'][0]['id']
            expected_parts = BOOK['partSolutions'][BOOK['questions'][n]['id']]
            guide, = data['candidate']['deepReading'].values()
            assert guide['changeCase']['practiceId'] == guide['coach']['practiceId'] == qid
            assert guide['support']==BOOK['deepReading'][BOOK['chapters'][n]['sections'][0]['id']]['support']
            assert guide['whySteps'] == why_steps(n, qid)
            return dict(stepReviews=symbolic_reviews(data.get('stepRequests', []), n, data['candidate']),
                        passageReviews=reviewed_passages(data),partReviews={qid:{pid:row['reviewNote'] for pid,row in expected_parts.items()}},
                        pointReviews={pid:'合成样本的知识点映射核查，匹配知识点别名和对应的讲解层。'+loc['aliases'][0]+' '+loc['layer']
                                      for pid,loc in locations.items()},
                        deepReviews={data['candidate']['sections'][0]['id']:'合成核查响应，核对参数关联。'+KINDS[n]},
                        activeReviews=checks,reviewedItemIds=[i['id'] for i in data['context']['inventory']],
                        evidence='模型替身仅核对随包测试稿 '+KINDS[n]+' 的组件与小问传递。', issues=[], **{'pass':True})
        result = super().ask(stage, instructions, data, images)
        if stage.startswith('independent-source:'):
            assert 'targets' not in data['packet']['samples'][0]
            result['observation']['expectedPoints']=['测试替身仅验证独立原页与样本绑定，不代替语义核对']
        return result

def run(dst):
    dst.mkdir(exist_ok=False, parents=True)
    lock=read(ROOT/'skill-lock.json')
    assert lock['version']==BOOK['version']=='3.6.0'
    data = {'learningTask':'textbook','title':BOOK['title'],'scope':'','mode':'auto','learner':'零基础',
            'consent':True,'consentProvider':'openai','files':[{'name':'subjects-source.txt','role':'textbook',
            'primary':True,'usage':'primary','data':base64.b64encode(RAW).decode('ascii')}]}
    with make_server('127.0.0.1',0,None,server_class=ThreadedServer,handler_class=QuietHandler) as server:
        base='http://127.0.0.1:'+str(server.server_port)
        config = Config(data_dir=dst/'test-service', public_origin=base, min_free_bytes=0,
                        api_key='synthetic-test-only',model='explicit-test-double',browser_timeout=240)
        app=create_app(config,converter_factory=lambda cfg: Converter(cfg,SubjectsModel))
        server.set_app(app)
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        def request(path, payload=None, token=None):
            headers={'Origin':base}
            if token:
                headers['Authorization']='Bearer '+token
            if payload:
                headers['Content-Type']='application/json'
            req=Request(base+path,headers=headers,data=json.dumps(payload).encode() if payload else None)
            with urlopen(req,timeout=30) as response:
                assert response.geturl()==base+path
                return response.read()
        try:
            assert json.loads(request('/api/config'))['skillVersion'] == lock['version']
            created=json.loads(request('/api/jobs',data))
            path='/api/jobs/'+created['id']
            last=None
            for _ in range(1200):
                job=json.loads(request(path,token=created['token']))
                if last!=job['stage']:
                    print(job['stage'],flush=True)
                    last=job['stage']
                if job['status'] in ('ready','needs_attention','failed','cancelled'):
                    break
                time.sleep(0.5)
            assert job['status']=='ready' and job['learningTask']=='textbook' and job['downloadAvailable'],job
            html=request(path+'/download',token=created['token'])
            assert job['checks'] and all(check['status']=='pass' for check in job['checks'])
            digest=hashlib.sha256(html).hexdigest()
            course=json.loads(re.search(rb'<script id="course-data"[^>]*>(.*?)</script>',html,re.S)[1])
            assert course['generator']['skillFingerprint']==lock['fingerprint']
            assert course['generator']['skillVersion']==lock['version']
            assert course['sources'][0]['sha256']==hashlib.sha256(RAW).hexdigest()
            assert course['validation']['sourceIntegrity']['status']=='pass'
            assert course['validation']['sourceIntegrity']['verifiedParts']==12
            verify_part_conclusions(course, 12, 15, 6, 31)
            assert len(course['deepReading'])==5
            assert all(t['bridge'] for t in course['deepReading'].values())
            steps = [item for guide in course['deepReading'].values() for item in guide['whySteps']]
            assert len(steps)==19 and sum('match' in item for item in steps)==10
            assert sum('feedback' in item for item in steps)==10
            assert all(item['feedback']['selfCheck'].strip() for item in steps if 'match' in item)
            assert course['transferKinds']=={q['id']:BOOK['transferKinds'][source['id']]
                for q,source in zip(course['questions'],BOOK['questions'])}
            assert course['validation']['disciplineChecks']['status'] == 'pass'
            assert course['validation']['disciplineChecks']['passedCount'] == 1
            rule, = course['disciplineChecks']
            assert rule['kind'] == 'journal_entries' and rule['target']['targetId'] == course['questions'][1]['id']
            assert rule['entries'] == BOOK['disciplineChecks'][0]['entries']
            assert course['validation']['active']=={'predict':5,'recall':5,'steps':13,'hints':10,'aiVariants':6,'recallItems':2}
            assert len(course['active']['sections'])==len(course['active']['questions'])==5
            assert len(course['chapters'])==len(course['questions'])==5
            assert len(course['coverage'])==len(course['learningMap'])==len(course['sourceInventory']['items'])==10
            assert [s['teaching']['experiment']['kind'] for ch in course['chapters'] for s in ch['sections']]==KINDS
            points = course['chapters'][0]['sections'][0]['knowledgePoints']
            first, second = course['recallItems']
            assert second['prerequisites']==[first['id']]
            for point,row in zip(points,course['recallItems']):
                assert row['pointId']==point['id']
                assert row['sectionId']==course['chapters'][0]['sections'][0]['id']
                assert row['version']=='1:'+row['review']['fingerprint'][:32]
            assert any(c['name']=='训练抽检' and c['status']=='pass' for c in job['checks'])
            assert len(points)==2 and [p['title'] for p in points]==[p['title'] for p in BOOK['studyPoints']['s-math']]
            assert set(course['pointLocations']) == {p['id'] for p in points}
            for point, original in zip(points, BOOK['studyPoints']['s-math']):
                expected = dict(BOOK['pointLocations'][original['id']], sectionId=course['chapters'][0]['sections'][0]['id'])
                assert course['pointLocations'][point['id']] == expected
            assert all(p['questionIds']==[course['questions'][0]['id']] for p in points)
            assert len({p['id'] for p in points})==2
            assert all(c['availability']['status']=='ready' for c in course['validation']['chapterStatus']['chapters'])
            records = {r['chapterId']: r for r in course['chapterChecks'] if r['kind']=='offline'}
            assert set(records) == {chapter['id'] for chapter in course['chapters']}
            for n,(chapter,q) in enumerate(zip(course['chapters'],course['questions'])):
                row = records[chapter['id']]
                assert row['result']=='pass' and chapter['sections'][0]['id'] in row['targetIds']
                for width in (1440, 390):
                    assert f"study-modes-{chapter['id']}-{width}" in row['checks']
                    assert f"experiment-{chapter['sections'][0]['id']}-{width}" in row['checks']
                cfg=course['active']['questions'][q['id']]
                assert len(cfg['review']['fingerprint'])==64
                assert course['activeVersions'][q['id']]==cfg['version']
                if n==0:
                    assert cfg['parts']=={'a':points[0]['id'],'b':points[1]['id'],'c':points[1]['id']}
                    assert cfg['steps'][2]['pointId']==points[1]['id']
                    assert cfg['variants'][1]['pointId']==points[0]['id']
                sample=BOOK['questions'][n]
                # New stable question IDs need a fresh digest, verified in verify_part_conclusions.
                actual = course['partSolutions'][q['id']]
                expected = BOOK['partSolutions'][sample['id']]
                assert set(actual) == set(expected)
                for pid, part in actual.items():
                    assert part['reviewedDigest'] != expected[pid]['reviewedDigest']
                    assert part == dict(expected[pid], reviewedDigest=part['reviewedDigest'])
                guide = course['deepReading'][chapter['sections'][0]['id']]
                assert guide['support']==BOOK['deepReading'][BOOK['chapters'][n]['sections'][0]['id']]['support']
                assert guide['whySteps'] == why_steps(n, q['id'])
                expected_case = BOOK['deepReading'][BOOK['chapters'][n]['sections'][0]['id']]['changeCase']
                assert guide['changeCase'] == dict(expected_case,practiceId=q['id'])
                coach = guide['coach']
                assert coach == dict(BOOK['deepReading'][BOOK['chapters'][n]['sections'][0]['id']]['coach'],
                                     practiceId=q['id'])
                assert q['prompt']==sample['prompt'] and q['parts']==sample['parts']
                assert q['answer']['blocks']==sample['answer']['blocks'] and q['answer']['provenance']=='ai'
                assert q['grading']==sample['grading'] and q['origin']=='ai_supplement'
                assert q['knowledgeIds']==[chapter['sections'][0]['id']] and q['chapterIds']==[chapter['id']]
                for field in ['blocks','teaching']:
                    assert chapter['sections'][0][field]==BOOK['chapters'][n]['sections'][0][field]
            (dst/'subjects.html').write_bytes(html)
            report=dict(status='pass',sha256=digest,realModelCalled=False,model='synthetic fixture only',
                        whySteps=len(steps), gradeChecks=course['validation']['gradeChecks'],
                        inputSha256=hashlib.sha256(RAW).hexdigest(),opening='real localhost HTTP',kinds=KINDS,
                        checks=job['checks'],questions=len(course['questions']),
                        sourceIntegrity=course['validation']['sourceIntegrity'], skillVersion=lock['version'],
                        parts=sum(len(q['parts']) for q in course['questions']))
            assert report['parts']==12
        finally:
            server.shutdown()
            thread.join(timeout=5)
            app.close()
        assert not thread.is_alive()
        report['testServerStopped']=True
        (dst/'summary.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print('pass', report['sha256'], flush=True)

if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
