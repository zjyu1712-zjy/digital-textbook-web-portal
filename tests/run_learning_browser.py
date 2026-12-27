"""Synthetic inputs through real HTTP, Converter, builder and offline Chromium.

Only the model is an explicit test double. Never imported by the product.
Usage: python tests/run_learning_browser.py /absolute/evidence/directory
"""
import base64
from collections import Counter
from dataclasses import replace
import hashlib
import json
import re
from pathlib import Path
import sys
import tempfile
import threading
import time
from urllib.request import Request, urlopen
from wsgiref.simple_server import make_server, WSGIRequestHandler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from portal.config import Config
from portal.runner import Converter, load_pipeline
from portal.server import create_app
from portal.__main__ import ThreadedServer
from test_learning_conversion import review_inputs
from test_teaching import TeachingModel


def verify_part_conclusions(course, count, mapped, excluded, requirements):
    # Inspect the downloaded payload independently of the generator's reported count.
    integrity = course['validation']['sourceIntegrity']
    assert course['sourceIntegrity'] == {'required': True, 'profile': '3.4'}
    assert integrity['profile'] == '3.4' and integrity['parts'] == integrity['verifiedParts'] == count
    assert integrity['paragraphs'] == mapped + excluded
    assert integrity['mappedParagraphs'] == mapped and integrity['excludedParagraphs'] == excluded
    assert integrity['requirements'] == requirements
    assert 'pageEvidence' not in course['sourceInventory']
    assert 'independentReview' not in course and 'gradeProofs' not in course and 'calculationReviews' not in course
    assert integrity['highRiskExclusions'] == integrity['reviewedExclusions'] == excluded
    assert integrity['sourceLeaves'] == integrity['mappedLeaves']
    if mapped != 2:
        assert integrity['sourceLeaves'] == (12 if mapped == 15 else 2)
    assert integrity['sentences']==integrity['locatedSentences']=={2:5,4:12,15:90}[mapped]
    grade=course['validation']['gradeChecks']
    if mapped==15:
        q_math, _, _, q_models, _ = course['questions']
        reviewed = grade['stepReview']
        assert Counter(r['scope'] for r in reviewed) == {
            'answer': 6, 'body': 14, 'deepReading': 14, 'activeQuestion': 4, 'activeSection': 3, 'recall': 1}
        assert [(x['questionId'], x['path'], x['ordinal']) for x in reviewed if x['scope']=='answer'] == [
            (q_math['id'], [1], 1), (q_math['id'], [2], 1),
            (q_math['id'], [2], 2), (q_math['id'], [3], 1),
            (q_models['id'], [1], 1), (q_models['id'], [2], 1)]
        # Full evidence stays in the private workspace. The public index keeps only locations.
        sections = {s['id'] for ch in course['chapters'] for s in ch['sections']}
        questions = {q['id'] for q in course['questions']}
        for x in reviewed:
            assert x['status']=='reviewed' and set(x) <= {'targetId','scope','questionId','path','ordinal','status'}
            if x['scope'] in ('answer','activeQuestion'):
                assert x['targetId']==x['questionId'] and x['targetId'] in questions
            else:
                assert x['targetId'] in sections
            if x['scope']=='recall':
                assert x['path'][0] in {r['id'] for r in course['recallItems'] if r['sectionId']==x['targetId']}
        assert grade==dict(status='pass',fields=10,recomputed=10,errors=[],simulatedInputs=20,
                           checkedSteps=30,uncheckedSteps=42,reviewedSteps=42,pendingSteps=0,
                           failedSteps=0,stepReview=reviewed)
    else:
        assert grade==dict(status='not-applicable',fields=0,recomputed=0,errors=[],
                           checkedSteps=0,uncheckedSteps=0,reviewedSteps=0,pendingSteps=0,failedSteps=0,stepReview=[])
    checker = load_pipeline(ROOT / 'skill').source_integrity
    found = checked = 0
    assert set(course['partSolutions']) == {q['id'] for q in course['questions']}
    for q in course['questions']:
        rows = course['partSolutions'][q['id']]
        assert set(rows) == {p['id'] for p in q['parts']}
        spans = set()
        for i, p in enumerate(q['parts'], 1):
            row = rows[p['id']]
            target = row['conclusion']
            assert row['status'] == 'ready' and target['block'] in row['blocks']
            assert row['requirements']['result'] == target
            assert checker.part_obligations(q, p, i) <= set(row['requirements'])
            assert row['reviewNote'].strip() and row['reviewedDigest'] == checker.part_fingerprint(q, p, row)
            for name, binding in row['requirements'].items():
                assert binding['block'] in row['blocks']
                evidence = q['answer']['blocks'][binding['block']]
                if evidence['type'] == 'paragraph':
                    assert binding['quote'].strip() and evidence['text'].count(binding['quote']) == 1
                if name in ('proof', 'reason'):
                    assert binding != target
                checked += 1
            block = q['answer']['blocks'][target['block']]
            if block['type'] == 'paragraph':
                assert target['quote'].strip() and block['text'].count(target['quote']) == 1
            # None of these synthetic questions have a shared final conclusion.
            key = (target['block'], target.get('quote'))
            assert key not in spans
            spans.add(key)
            found += 1
    assert found == count and checked == requirements


class GuidedModel(TeachingModel):
    def ask(self, stage, instructions, data, images=()):
        result = super().ask(stage, instructions, data, images)
        if stage.startswith('unit:'):
            sid = result['sections'][0]['id']
            result['deepReading'] = {sid:dict(origin='ai', title='同名就能认定是同一个标本吗？',
                sourceRefs=result['sections'][0]['sourceRefs'],layers=[
                    dict(kind='condition',text='先核对采集日期和批次，再核对标签代号。'),
                    dict(kind='check',text='缺失日期不能从相邻标本推断，应保留未知状态并查证。')])}
            guide = json.loads((ROOT / 'skill/examples/demo-course.json').read_text(encoding='utf-8'))['deepReading']['k1']
            result['deepReading'][sid]['whySteps'] = guide['whySteps']
            result['deepReading'][sid]['support'] = guide['support']
            coach = guide['coach']
            coach['practiceId'] = next(q['id'] for q in result['questions'] if q['number'] == '练习1')
            result['deepReading'][sid]['coach'] = coach
            result['deepReading'][sid]['changeCase'] = dict(guide['changeCase'], practiceId=coach['practiceId'])
            result['active'] = {'sections': {sid: {'version':'1','recall':{
                'prompt':'遇到标签或记录上的冲突，应保留什么？',
                'hints':['先找出信息来自哪两处。'],
                'reason':'保留两份记录，标出冲突并回查采集笔记。'}}}}
            common = dict(sectionId=sid, version='1', sourceRefs=result['sections'][0]['sourceRefs'])
            first = data['unitId'] + '_fields'
            result['recallItems'] = [
                dict(common, id=first, prompt='核查标签时要找哪三个字段？', reason='代号、采集日期、观察者。'),
                dict(common, id=data['unitId']+'_gap', prerequisites=[first],
                     prompt='记录缺失采集日期，能引用前一条吗？', reason='不能推断日期，需要回查原始记录。')]
        if stage.startswith('review:'):
            sid = data['candidate']['sections'][0]['id']
            assert len(data['candidate']['deepReading'][sid]['whySteps']) == 2
            assert data['candidate']['deepReading'][sid]['support']['step'] == 0
            assert not data.get('stepRequests')
            assert data['candidate']['active']['sections'][sid]['recall']['hints']
            coach = data['candidate']['deepReading'][sid]['coach']
            assert data['candidate']['deepReading'][sid]['changeCase']['practiceId'] == coach['practiceId']
            assert coach['practiceId'] in {q['id'] for q in data['candidate']['questions']}
            result['deepReviews'] = {sid:'合成核查响应，核对同日可能有多个标本的限制及回查路径。'}
            result['activeReviews'] = {sid:'自编样本核查替身，核对标本代号冲突与回查。'}
            for row in data['candidate']['recallItems']:
                assert 'review' not in row
                result['activeReviews']['@'+row['id']] = '合成核查替身，核对标签与来源。' + row['reason']
        return result


class QuietHandler(WSGIRequestHandler):
    def log_message(self, *args):
        pass


def main():
    destination = Path(sys.argv[1]).resolve()
    destination.mkdir(parents=True, exist_ok=True)
    summary = {"realModelCalled": False, "model": "explicit synthetic test double",
               "http": "real localhost", "browser": "real offline file://", "tasks": []}
    with tempfile.TemporaryDirectory(prefix="learning-browser-inputs-") as temp:
        inputs = Path(temp)
        _, _, review = review_inputs(inputs)
        raw = (ROOT / "skill/tests/fixtures/general-source.txt").read_bytes()
        textbook = {"learningTask": "textbook", "files": [
            {"name": "synthetic-textbook.txt", "role": "textbook", "primary": True,
             "usage": "primary", "data": base64.b64encode(raw).decode()}]}
        exam = {"learningTask": "exam-prep", "files": [
            {"name": "synthetic-question-bank.txt", "role": "question_bank", "primary": True,
             "usage": "primary", "data": base64.b64encode(raw).decode()}]}
        review["files"] = [{key: value for key, value in item.items() if key in
                           ("name", "role", "primary", "usage")} |
                          {"data": base64.b64encode((inputs / item["path"]).read_bytes()).decode()}
                          for item in review["files"]]
        # Bind first so concurrent source and archive tests never share an origin.
        with make_server("127.0.0.1", 0, None, server_class=ThreadedServer,
                         handler_class=QuietHandler) as server:
            base = "http://127.0.0.1:" + str(server.server_port)
            config = replace(Config(), data_dir=destination / "jobs", min_free_bytes=0,
                             api_key="synthetic-not-a-key", model="explicit-test-double",
                             public_origin=base, browser_timeout=240)
            app = create_app(config, converter_factory=lambda cfg: Converter(cfg, GuidedModel))
            server.set_app(app)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            def request(path, payload=None, token=None):
                headers = {"Origin": base}
                if token:
                    headers["Authorization"] = "Bearer " + token
                if payload is not None:
                    headers["Content-Type"] = "application/json"
                with urlopen(Request(base + path,
                    data=None if payload is None else json.dumps(payload).encode(),
                    headers=headers), timeout=30) as response:
                    return response.read()
            try:
                lock = json.loads((ROOT / "skill-lock.json").read_text(encoding="utf-8"))
                assert lock['version'] == '3.4.0'
                assert json.loads(request("/api/config"))["skillVersion"] == lock["version"]
                for payload in (textbook, exam, review):
                    payload.update(title="合成流程检查", mode="auto", scope="", learner="零基础",
                                   studyDays=1, minutesPerDay=10, consent=True, consentProvider="openai")
                    created = json.loads(request("/api/jobs", payload))
                    path = "/api/jobs/" + created["id"]
                    last = None
                    for _ in range(600):
                        job = json.loads(request(path, token=created["token"]))
                        if job["stage"] != last:
                            print(payload["learningTask"], job["stage"], flush=True)
                            last = job["stage"]
                        if job["status"] in ("ready", "needs_attention", "failed", "cancelled"):
                            break
                        time.sleep(0.5)
                    assert job["status"] == "ready", job
                    assert job["downloadAvailable"]
                    assert job["learningTask"] == payload["learningTask"]
                    if payload["learningTask"] != "textbook":
                        assert any(c["status"] == "warning" for c in job["checks"]), job["checks"]
                    html = request(path + "/download", token=created["token"])
                    match = re.search(rb'<script id="course-data"[^>]*>(.*?)</script>', html, re.S)
                    assert match, 'Missing course data'
                    course = json.loads(match.group(1))
                    assert course["generator"]["skillVersion"] == lock["version"]
                    assert course["generator"]["skillFingerprint"] == lock["fingerprint"]
                    guides = [s["teaching"] for ch in course["chapters"] for s in ch["sections"] if s.get("teaching")]
                    assert any(g["origin"] == "ai" and g["story"]["kind"] == "chain"
                               and g["terms"] and g["check"] for g in guides), "Missing interactive guide"
                    assert course['validation']['sourceIntegrity']['status']=='pass'
                    assert course['validation']['sourceIntegrity']['verifiedParts']==3
                    review_task = payload['learningTask'] == 'targeted-review'
                    verify_part_conclusions(course, 3, 2 if review_task else 4, 0 if review_task else 6, 6)
                    assert len(course['deepReading'])==1
                    guide, = course['deepReading'].values()
                    assert guide['whySteps'] == json.loads(
                        (ROOT/'skill/examples/demo-course.json').read_text(encoding='utf-8'))['deepReading']['k1']['whySteps']
                    assert guide['coach']['practiceId'] == next(q['id'] for q in course['questions'] if q['number']=='练习1')
                    source_guide = json.loads((ROOT/'skill/examples/demo-course.json').read_text(encoding='utf-8'))['deepReading']['k1']
                    assert guide['support'] == source_guide['support']
                    assert guide['changeCase'] == dict(source_guide['changeCase'],practiceId=guide['coach']['practiceId'])
                    assert course['validation']['active']['recall'] > 0
                    assert course['validation']['active']['recallItems'] == 2
                    first, second = course['recallItems']
                    assert second['prerequisites'] == [first['id']]
                    assert all(row['sectionId'] in course['active']['sections'] and
                               row['version']=='1:'+row['review']['fingerprint'][:32] for row in (first,second))
                    assert any(c['name']=='训练抽检' and c['status']=='pass' for c in job['checks'])
                    assert all(v['review']['evidence'] for v in course['active']['sections'].values())
                    records = {r['chapterId']: r for r in course['chapterChecks'] if r['kind'] == 'offline'}
                    for chapter in course['chapters']:
                        if not chapter['sections']:
                            continue
                        row = records[chapter['id']]
                        assert row['result'] == 'pass'
                        assert all(s['id'] in row['targetIds'] for s in chapter['sections'])
                        for width in (1440, 390):
                            assert f"study-modes-{chapter['id']}-{width}" in row['checks']
                    chapters = course['validation']['chapterStatus']['chapters']
                    assert chapters and all(c['availability']['status'] == 'ready' for c in chapters), [
                        c['availability'] for c in chapters]
                    artifact = destination / (payload["learningTask"] + ".html")
                    artifact.write_bytes(html)
                    summary["tasks"].append({"learningTask": payload["learningTask"],
                        "status": job["status"], "readyChapters": len(chapters),
                        "teachingSections": len(guides), "skillVersion": lock["version"],
                        "checks": job["checks"], "artifact": artifact.name,
                        "sourceIntegrity": course["validation"]["sourceIntegrity"],
                        "sha256": hashlib.sha256(html).hexdigest()})
                    (destination / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2))
            finally:
                server.shutdown()
                thread.join(timeout=5)
                app.close()
    print(json.dumps({"status": "pass", "tasks": len(summary["tasks"]), "realModelCalled": False}))


if __name__ == "__main__":
    main()
