"""Synthetic-only request and record-selection regressions; no model calls."""
import base64
import copy
from dataclasses import replace
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from portal.config import Config
from portal.extract import InputProblem
from portal.learning_inputs import (BACKUP_TABLES, normalize_learning_request,
                                    parse_course_snapshot, prepare_review_sources,
                                    strict_json)
from portal.server import create_app


ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skill"


def question(qid="q1"):
    return {"id": qid, "number": qid, "version": "q-v1", "kind": "exercise",
            "origin": "textbook_exercise", "title": "合成原题", "knowledgeIds": ["k1"],
            "prompt": [{"type": "paragraph", "text": "合成原题：解释比例。"}],
            "parts": [{"id": "p1", "fields": [{"id": "f1", "kind": "text"}]}],
            "answer": {"version": "a-v1", "blocks": [{"type": "paragraph", "text": "合成旧答案"}]}}


def reading(qid="q1", value="unclear", eid="event-1", at="2026-01-01T10:00:00Z"):
    return {"id": eid, "courseId": "synthetic-course", "questionId": qid,
            "questionVersion": "q-v1", "answerVersion": "a-v1",
            "type": "prep-reading", "value": value, "at": at}


def records():
    backup = {"format": "digital-textbook-backup", "formatVersion": 1,
              "course": {"id": "synthetic-course", "version": "book-v1"},
              "tables": {name: [] for name in BACKUP_TABLES}}
    backup["tables"]["events"] = [reading()]
    course = {"id": "synthetic-course", "version": "book-v1", "questions": [question()],
              "chapters": [{"id": "ch1", "sections": [{"id": "k1", "title": "比例",
                              "blocks": [{"type": "paragraph", "text": "同版本知识讲解"}]}]}]}
    return backup, course


def submitted(q=None):
    q = copy.deepcopy(q or question())
    return {"id": "attempt-1", "courseId": "synthetic-course", "questionId": q["id"],
            "questionVersion": q["version"], "referenceAnswerVersion": q["answer"]["version"],
            "questionSnapshot": q, "referenceAnswer": copy.deepcopy(q["answer"]),
            "userAnswer": {"f1": "保留用户原始作答"}, "attachments": [],
            "submittedAt": "2026-01-01T09:00:00Z"}


def encoded_files(backup, course, html=False):
    course_raw = json.dumps(course, ensure_ascii=False).encode()
    if html:
        course_raw = b'<!doctype html><!-- <script id="course-data">bad</script> --><script>throw Error("MUST NOT EXECUTE");</script><script id="course-data" type="application/json">' + course_raw + b'</script>'
    return [{"name": "records.json", "role": "learning_record", "primary": False,
             "data": base64.b64encode(json.dumps(backup, ensure_ascii=False).encode()).decode()},
            {"name": "course.html" if html else "course.json", "role": "course_snapshot", "primary": False,
             "data": base64.b64encode(course_raw).decode()}]


class LearningInputsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.backup, self.course = records()

    def manifest(self, html=False):
        folder = self.root / "uploads"
        folder.mkdir(exist_ok=True)
        files = []
        for index, item in enumerate(encoded_files(self.backup, self.course, html), 1):
            raw = base64.b64decode(item.pop("data"))
            path = folder / item["name"]
            path.write_bytes(raw)
            files.append({**item, "id": "s" + str(index), "path": str(path.relative_to(self.root)),
                          "sha256": hashlib.sha256(raw).hexdigest(), "usage": "reference"})
        return {"learningTask": "targeted-review", "files": files}

    def prepare(self, html=False):
        return prepare_review_sources(self.root, self.manifest(html), SKILL)

    def test_default_and_preparation_fields_are_flat_and_do_not_mutate_input(self):
        body = {}
        self.assertEqual(normalize_learning_request(body), {"learningTask": "textbook", "learner": "", "studyDays": None, "minutesPerDay": None})
        self.assertEqual(body, {})
        for task in ("exam-prep", "targeted-review"):
            self.assertEqual(normalize_learning_request({"learningTask": task, "learner": " 初学者 "}),
                             {"learningTask": task, "learner": "初学者", "studyDays": 5, "minutesPerDay": 150})

    def test_request_limits_and_exact_integer_types(self):
        invalid = [{"learningTask": x} for x in (None, [], {}, "unknown")]
        invalid += [{"learner": x} for x in (None, 1, "x" * 1001)]
        invalid += [{"studyDays": x} for x in (0, 61, True, "5", 5.0)]
        invalid += [{"minutesPerDay": x} for x in (9, 1441, True, "150", 150.0)]
        invalid += [{"learningTask": "exam-prep", "studyDays": None}]
        for body in invalid:
            with self.subTest(body=body), self.assertRaises(ValueError):
                normalize_learning_request(body)
        for days, minutes in ((1, 10), (60, 1440)):
            fields = normalize_learning_request({"studyDays": days, "minutesPerDay": minutes})
            self.assertEqual((fields["studyDays"], fields["minutesPerDay"]), (days, minutes))

    def test_strict_json_rejects_ambiguous_or_invalid_text(self):
        for raw in (b'{"a":1,"a":2}', b'{"n":NaN}', b'{"n":Infinity}', b'{"n":1e400}', b'\xff', b'{"s":"\\ud800"}'):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                strict_json(raw, "测试记录")

    def test_unsubmitted_is_selected_and_later_understood_excluded(self):
        self.course["questions"].append(question("q2"))
        self.course["questions"][1]["prompt"][0]["text"] = "EXCLUDED PRIVATE QUESTION"
        self.backup["tables"]["events"] += [reading("q2", eid="q2-first"), reading("q2", "understood", "q2-later", "2026-01-02T00:00:00Z")]
        self.backup["tables"]["notes"] = [{"id": "private-note", "text": "UNRELATED PRIVATE NOTE"}]
        manifest = self.manifest()
        before = {item["path"]: (self.root / item["path"]).read_bytes() for item in manifest["files"]}
        result = prepare_review_sources(self.root, manifest, SKILL)
        self.assertEqual(len(result["sources"]), 1)
        self.assertEqual(result["sources"][0]["role"], "question_bank")
        self.assertTrue(result["sources"][0]["primary"])
        self.assertEqual(result["selection"]["selectedQuestionIds"], ["q1"])
        page = result["pages"][0]
        self.assertIsNone(page["image"])
        self.assertEqual(page["reviewQuestionId"], "q1")
        payload = json.loads(page["text"])
        self.assertFalse(payload["submitted"])
        self.assertIsNone(payload["userAnswer"])
        self.assertEqual(payload["questionSnapshot"], self.course["questions"][0])
        self.assertEqual(len(payload["knowledgeSections"]), 1)
        self.assertNotIn("EXCLUDED PRIVATE", page["text"])
        self.assertNotIn("UNRELATED PRIVATE", page["text"])
        self.assertEqual(json.loads((self.root / "review-selection.json").read_text()), result["selection"])
        for path, content in before.items():
            self.assertEqual((self.root / path).read_bytes(), content)

    def test_notebook_notes_and_unrelated_images_are_not_sent_for_question_review(self):
        self.backup['tables']['notes'] = [{'id': 'nb1:private:revision', 'kind': 'notebook-v1',
            'courseId': self.course['id'], 'record': {'kind': 'note', 'body': 'UNRELATED NOTE',
                'related': ['q1'], 'attachments': ['note-image']}}]
        self.backup['tables']['attachments'] = [{'id': 'note-image', 'name': 'UNRELATED IMAGE',
            'blob': {'type': 'image/png', 'data': 'iVBORw0KGgo='}}]
        self.backup['tables']['attempts'] = [submitted()]
        result = self.prepare(html=True)
        page, = result['pages']
        self.assertEqual(json.loads(page['text'])['userAnswer'], submitted()['userAnswer'])
        self.assertEqual(page['images'], [])
        self.assertEqual(page['userAttachments'], [])
        self.assertNotIn('UNRELATED', json.dumps(result, ensure_ascii=False))

    def test_submitted_old_snapshot_retains_answer_and_excludes_new_course_knowledge(self):
        attempt = submitted()
        self.backup["tables"]["attempts"] = [attempt]
        self.course["version"] = "book-v2"
        self.course["questions"][0]["version"] = "q-v2"
        self.course["questions"][0]["answer"]["version"] = "a-v2"
        self.course["chapters"][0]["sections"][0]["blocks"][0]["text"] = "NEW COURSE PRIVATE KNOWLEDGE"
        payload = json.loads(self.prepare()["pages"][0]["text"])
        self.assertEqual(payload["questionSnapshot"], attempt["questionSnapshot"])
        self.assertEqual(payload["referenceAnswer"], attempt["referenceAnswer"])
        self.assertEqual(payload["userAnswer"], attempt["userAnswer"])
        self.assertEqual(payload["knowledgeSections"], [])

    def test_draft_answers_are_kept_as_unsubmitted(self):
        self.backup["tables"]["drafts"] = [{"id": "draft1", "questionId": "q1", "questionVersion": "q-v1", "answerVersion": "a-v1", "answers": {"f1": "未提交草稿"}, "updatedAt": "2026-01-01T08:00:00Z"}]
        payload = json.loads(self.prepare()["pages"][0]["text"])
        self.assertFalse(payload["submitted"])
        self.assertEqual(payload["userAnswer"], {"f1": "未提交草稿"})

    def test_conflicting_latest_state_stops_with_question_id(self):
        self.backup["tables"]["events"].append(reading(value="understood", eid="conflict"))
        with self.assertRaisesRegex(InputProblem, "题号 q1.*冲突"):
            self.prepare()

    def test_missing_versions_stop_without_inventing_them(self):
        del self.backup["tables"]["events"][0]["questionVersion"]
        with self.assertRaisesRegex(InputProblem, "题号 q1.*缺少.*版本"):
            self.prepare()
        self.assertNotIn("questionVersion", self.backup["tables"]["events"][0])

    def test_course_version_mismatch_stops_unsubmitted(self):
        self.course["version"] = "book-v2"
        with self.assertRaisesRegex(InputProblem, "题号 q1.*原课程版本"):
            self.prepare()

    def test_submitted_draft_conflict_is_not_relabelled_unsubmitted(self):
        self.backup["tables"]["attempts"] = [submitted()]
        self.backup["tables"]["drafts"] = [{"id": "attempt-1", "questionId": "q1", "questionVersion": "q-v1", "answerVersion": "a-v1", "answers": {"f1": "different"}, "attachments": [], "submittedAt": "2026-01-01T09:00:00Z", "updatedAt": "2026-01-01T09:00:00Z"}]
        with self.assertRaisesRegex(InputProblem, "题号 q1.*草稿与提交内容冲突"):
            self.prepare()

    def test_zero_selected_questions_stops_with_clear_reason(self):
        self.backup["tables"]["events"][0]["value"] = "understood"
        with self.assertRaisesRegex(InputProblem, "没有当前仍不懂"):
            self.prepare()

    def test_only_full_backup_v1_is_accepted(self):
        for field, value in (("format", "digital-textbook-learning-selection"), ("formatVersion", True), ("tables", {"events": []})):
            with self.subTest(field=field):
                self.backup, self.course = records()
                self.backup[field] = value
                with self.assertRaisesRegex(InputProblem, "完整"):
                    self.prepare()

    def test_html_snapshot_reads_only_inert_embedded_data(self):
        result = self.prepare(html=True)
        self.assertEqual(result["pages"][0]["reviewQuestionId"], "q1")
        self.assertNotIn("MUST NOT EXECUTE", result["pages"][0]["text"])

    def test_html_rejects_external_duplicate_or_unclosed_data(self):
        valid = '<script id="course-data" type="application/json">{}</script>'
        for html in (valid * 2, valid[:-9], '<script id="course-data" src="https://example.test/course.json"></script>', '<script id="course-data" type="text/javascript">{}</script>', '<script id="course-data" id="other" type="application/json">{}</script>', '<!-- ' + valid + ' -->'):
            with self.subTest(html=html), self.assertRaises(ValueError):
                parse_course_snapshot(html.encode(), "html")

    def test_path_escape_symlink_and_digest_changes_are_rejected(self):
        manifest = self.manifest()
        manifest["files"][0]["path"] = "../outside.json"
        with self.assertRaisesRegex(InputProblem, "位置无效"):
            prepare_review_sources(self.root, manifest, SKILL)
        manifest = self.manifest()
        original = self.root / manifest["files"][0]["path"]
        link = original.with_name("link.json")
        link.symlink_to(original)
        manifest["files"][0]["path"] = str(link.relative_to(self.root))
        with self.assertRaisesRegex(InputProblem, "符号链接"):
            prepare_review_sources(self.root, manifest, SKILL)
        manifest = self.manifest()
        (self.root / manifest["files"][0]["path"]).write_bytes(b"changed")
        with self.assertRaisesRegex(InputProblem, "校验值变化"):
            prepare_review_sources(self.root, manifest, SKILL)

    def test_related_exam_common_material_is_preserved_without_other_question_ids(self):
        self.course["exams"] = [{"id": "exam1", "title": "合成试卷", "questionIds": ["q1", "excluded-q2"], "instructions": [{"type": "paragraph", "text": "共享题设：同一比例。"}]}]
        payload = json.loads(self.prepare()["pages"][0]["text"])
        self.assertEqual(payload["relatedExams"][0]["questionIds"], ["q1"])
        self.assertEqual(payload["relatedExams"][0]["instructions"], self.course["exams"][0]["instructions"])

    def test_old_exam_requires_original_course_common_material(self):
        q = question()
        q["origin"] = "exam"
        self.backup["tables"]["attempts"] = [submitted(q)]
        self.course["version"] = "book-v2"
        with self.assertRaisesRegex(InputProblem, "题号 q1.*试卷共同材料"):
            self.prepare()

    def test_embedded_images_are_restored_with_hash_and_original_report_unchanged(self):
        from PIL import Image
        buffer = io.BytesIO()
        Image.new("RGB", (2, 2), "white").save(buffer, format="PNG")
        raw = buffer.getvalue()
        digest = hashlib.sha256(raw).hexdigest()
        block = {"type": "image", "path": "original.png", "alt": "合成示意图", "sha256": digest,
                 "data": "data:image/png;base64," + base64.b64encode(raw).decode()}
        self.course["questions"][0]["prompt"].append(block)
        result = self.prepare(html=True)
        page = result["pages"][0]
        restored = page["reviewEntry"]["questionSnapshot"]["prompt"][1]
        self.assertEqual((self.root / restored["path"]).read_bytes(), raw)
        self.assertEqual(restored["sha256"], digest)
        self.assertNotIn("data", restored)
        self.assertEqual(page["images"], [restored["path"]])
        self.assertEqual(result["selection"]["entries"][0]["questionSnapshot"]["prompt"][1], block)

    def test_external_or_missing_question_image_blocks_instead_of_fetching(self):
        self.course["questions"][0]["prompt"].append({"type": "image", "path": "https://example.test/image.png", "alt": "原图"})
        with self.assertRaisesRegex(InputProblem, "题号 q1.*图片无法.*还原"):
            self.prepare()

    def test_selected_handwritten_answer_attachment_is_restored_and_unrelated_one_excluded(self):
        from PIL import Image
        buffer = io.BytesIO()
        Image.new("RGB", (2, 2), "blue").save(buffer, format="PNG")
        raw = buffer.getvalue()
        attempt = submitted()
        attempt["attachments"] = ["answer-image"]
        self.backup["tables"]["attempts"] = [attempt]
        attachment = {"id": "answer-image", "name": "合成手写答案.png", "contentHash": hashlib.sha256(raw).hexdigest(),
                      "blob": {"__studyBlob": True, "type": "image/png", "data": base64.b64encode(raw).decode()}}
        self.backup["tables"]["attachments"] = [attachment, {"id": "unrelated-private-attachment", "blob": "DO NOT SEND"}]
        page = self.prepare()["pages"][0]
        self.assertEqual(len(page["userAttachments"]), 1)
        block = page["userAttachments"][0]
        self.assertEqual(block["attachmentId"], "answer-image")
        self.assertEqual((self.root / block["path"]).read_bytes(), raw)
        self.assertIn(block["path"], page["images"])
        self.assertNotIn("DO NOT SEND", page["text"])
        attachment["contentHash"] = "0" * 64
        with self.assertRaisesRegex(InputProblem, "题号 q1.*SHA-256"):
            self.prepare()

    def _handwriting_backup(self):
        from PIL import Image
        image = io.BytesIO()
        Image.new("RGB", (3, 2), "yellow").save(image, format="PNG")
        raw = image.getvalue()
        self.backup["tables"]["attempts"] = [dict(submitted(), attachments=["a1"])]
        attachment = {"id": "a1", "size": len(raw), "type": "image/png",
                      "contentHash": hashlib.sha256(raw).hexdigest(),
                      "blob": {"__studyBlob": True, "type": "image/png", "data": base64.b64encode(raw).decode()}}
        self.backup["tables"]["attachments"] = [attachment]
        return attachment, raw

    def test_review_rejects_attachment_metadata_that_disagrees_with_original_image(self):
        attachment, raw = self._handwriting_backup()
        for field, wrong in [("size", len(raw) + 1), ("size", str(len(raw))), ("type", "image/jpeg")]:
            with self.subTest(field=field, value=wrong):
                original = attachment[field]
                attachment[field] = wrong
                with self.assertRaisesRegex(InputProblem, "题号 q1.*附件 a1.*不一致"):
                    self.prepare()
                self.assertFalse((self.root / "review-selection.json").exists())
                self.assertFalse((self.root / "assets").exists())
                attachment[field] = original

    def test_review_keeps_exact_image_for_current_and_legacy_backups_without_metadata(self):
        attachment, raw = self._handwriting_backup()
        for legacy in (False, True):
            with self.subTest(legacy=legacy):
                if legacy:
                    for field in ("size", "type", "contentHash"):
                        del attachment[field]
                block = self.prepare()["pages"][0]["userAttachments"][0]
                self.assertEqual((self.root / block["path"]).read_bytes(), raw)
                self.assertEqual(block["sha256"], hashlib.sha256(raw).hexdigest())

    def test_missing_original_user_attachment_stops_with_question_id(self):
        attempt = submitted()
        attempt["attachments"] = ["missing-answer-image"]
        self.backup["tables"]["attempts"] = [attempt]
        with self.assertRaisesRegex(InputProblem, "题号 q1.*缺少原始作答附件"):
            self.prepare()

    def test_current_question_image_with_matching_hash_restores_old_attempt_image(self):
        from PIL import Image
        buffer = io.BytesIO()
        Image.new("RGB", (2, 2), "green").save(buffer, format="PNG")
        raw = buffer.getvalue()
        block = {"type": "image", "path": "old.png", "alt": "合成原题图", "sha256": hashlib.sha256(raw).hexdigest()}
        q = question()
        q["prompt"].append(copy.deepcopy(block))
        self.backup["tables"]["attempts"] = [submitted(q)]
        self.course["questions"][0]["prompt"].append({**block, "data": "data:image/png;base64," + base64.b64encode(raw).decode()})
        self.course["version"] = "book-v2"
        page = self.prepare()["pages"][0]
        self.assertEqual((self.root / page["images"][0]).read_bytes(), raw)
        self.assertEqual(page["reviewEntry"]["questionSnapshot"]["prompt"][1]["sha256"], block["sha256"])


class LearningUploadTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.config = replace(Config(), data_dir=Path(self.tmp.name) / "data", skill_dir=SKILL,
                              api_key="test-only", model="synthetic-only", public_origin="http://127.0.0.1:8000")
        self.app = create_app(self.config, start_worker=False)
        self.addCleanup(self.app.close)

    def call(self, body=None):
        raw = b"" if body is None else json.dumps(body).encode()
        captured = {}
        env = {"REQUEST_METHOD": "GET" if body is None else "POST", "PATH_INFO": "/api/config" if body is None else "/api/jobs",
               "CONTENT_TYPE": "application/json", "CONTENT_LENGTH": str(len(raw)), "wsgi.input": io.BytesIO(raw),
               "HTTP_HOST": "127.0.0.1:8000", "HTTP_ORIGIN": "http://127.0.0.1:8000"}
        def start(status, headers):
            captured["status"] = int(status.split()[0])
        data = b"".join(self.app(env, start))
        return captured["status"], json.loads(data)

    def payload(self, review=False):
        body = {"title": "合成学习项目", "scope": "", "mode": "auto", "consent": True, "consentProvider": "openai",
                "files": [{"name": "合成题库.txt", "role": "question_bank", "primary": True, "data": base64.b64encode("合成原题".encode()).decode()}]}
        if review:
            body.update(learningTask="targeted-review", files=encoded_files(*records()))
        return body

    def test_config_preserves_ordinary_formats_and_advertises_separate_review_formats(self):
        status, body = self.call()
        self.assertEqual(status, 200)
        self.assertEqual(body["formats"], ["pdf", "txt", "md", "docx", "pptx"])
        self.assertEqual(body["reviewFormats"], {"learning_record": ["json"], "course_snapshot": ["json", "html", "htm"]})
        self.assertEqual(body["learningTasks"], ["textbook", "exam-prep", "targeted-review"])

    def test_htm_snapshot_is_accepted_and_reused_by_worker(self):
        body = self.payload(True)
        body['files'] = encoded_files(*records(), html=True)
        body['files'][1]['name'] = 'original-course.htm'
        status, result = self.call(body)
        self.assertEqual(status, 202, result)
        manifest = json.loads(self.app.store.get(result['id'])['manifest'])
        extraction = prepare_review_sources(self.app.jobs_dir / result['id'], manifest, SKILL)
        self.assertEqual(extraction['selection']['selectedQuestionIds'], ['q1'])

    def test_legacy_request_keeps_four_value_validation_and_persists_defaults(self):
        body = self.payload()
        self.assertEqual(len(self.app._validate_uploads(body)), 4)
        status, result = self.call(body)
        self.assertEqual(status, 202, result)
        manifest = json.loads(self.app.store.get(result["id"])["manifest"])
        self.assertEqual(manifest["learningTask"], "textbook")
        self.assertIsNone(manifest["studyDays"])
        self.assertEqual(manifest["files"][0]["role"], "question_bank")

    def test_exam_prep_and_review_fields_persist_flat(self):
        for review in (False, True):
            body = self.payload(review)
            if not review:
                body.update(learningTask="exam-prep", studyDays=7, minutesPerDay=90, learner="初学者")
            status, result = self.call(body)
            self.assertEqual(status, 202, result)
            manifest = json.loads(self.app.store.get(result["id"])["manifest"])
            self.assertEqual(manifest["learningTask"], "targeted-review" if review else "exam-prep")
            self.assertEqual(manifest["studyDays"], 5 if review else 7)
            self.assertEqual(manifest["minutesPerDay"], 150 if review else 90)
            self.assertTrue(all(not f["primary"] for f in manifest["files"]) if review else manifest["files"][0]["primary"])
            self.assertEqual(self.app._public_job(self.app.store.get(result["id"]))["learningTask"], manifest["learningTask"])

    def test_review_roles_cannot_be_primary_duplicated_or_mixed(self):
        for change in ("primary", "duplicate-role", "extra-file", "ordinary-role", "wrong-format"):
            body = self.payload(True)
            if change == "primary":
                body["files"][0]["primary"] = True
            elif change == "duplicate-role":
                body["files"][1]["role"] = "learning_record"
            elif change == "extra-file":
                body["files"].append(self.payload()["files"][0])
            elif change == "ordinary-role":
                body["files"][0]["role"] = "textbook"
            else:
                body["files"][0]["name"] = "records.html"
            with self.subTest(change=change):
                self.assertEqual(self.call(body)[0], 400)
        self.assertEqual(list(self.app.jobs_dir.iterdir()), [])

    def test_ordinary_tasks_cannot_upload_json_html_or_review_roles(self):
        for task in ("textbook", "exam-prep"):
            for name, role in (("source.json", "question_bank"), ("source.html", "textbook"), ("source.txt", "learning_record")):
                body = self.payload()
                body["learningTask"] = task
                body["files"][0].update(name=name, role=role)
                with self.subTest(task=task, name=name, role=role):
                    self.assertEqual(self.call(body)[0], 400)

    def test_invalid_request_fields_rejected_before_persistence(self):
        for change in ({"studyDays": True}, {"learner": "x" * 1001}, {"learningTask": "unknown"}, {"minutesPerDay": "150"}):
            body = self.payload()
            body.update(change)
            with self.subTest(change=change):
                self.assertEqual(self.call(body)[0], 400)
        self.assertEqual(list(self.app.jobs_dir.iterdir()), [])

    def test_selection_errors_are_user_visible_before_persistence(self):
        backup, course = records()
        del backup["tables"]["events"][0]["answerVersion"]
        body = self.payload(True)
        body["files"] = encoded_files(backup, course)
        status, result = self.call(body)
        self.assertEqual(status, 400, result)
        self.assertIn("题号 q1", result["error"])
        self.assertEqual(list(self.app.jobs_dir.iterdir()), [])

    def test_duplicate_json_keys_in_uploaded_record_are_rejected(self):
        body = self.payload(True)
        body["files"][0]["data"] = base64.b64encode(b'{"format":1,"format":2}').decode()
        status, result = self.call(body)
        self.assertEqual(status, 400, result)
        self.assertIn("重复 JSON 字段", result["error"])


if __name__ == "__main__":
    unittest.main()
