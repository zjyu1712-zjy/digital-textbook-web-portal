"""Location metadata is independent of study IDs and answer content."""
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from point_locations import validate_point_locations, for_chapter


class Locations(unittest.TestCase):
    def setUp(self):
        self.record = {"sectionId": "s", "layer": "condition", "aliases": ["适用前提"]}
        self.body = {"type": "math", "tex": "a+b", "anchorId": "sum"}
        self.section = {"id": "s", "blocks": [{"type": "details", "blocks": [self.body]}]}
        self.chapter = {"id": "c", "sections": [self.section]}
        self.book = {"chapters": [self.chapter], "studyPoints": {"s": [{"id": "p", "title": "条件"}]},
                     "pointLocations": {"p": self.record},
                     "deepReading": {"s": {"layers": [{"kind": "condition", "text": "条件"}]}}}

    def test_optional_and_local(self):
        self.assertEqual(validate_point_locations(self.book), [])
        self.assertEqual(for_chapter(self.book, self.chapter), self.book["pointLocations"])
        self.assertEqual(for_chapter(self.book, {"sections": []}), {})
        del self.book["pointLocations"]
        self.assertEqual(validate_point_locations(self.book), [])

    def test_exact_target(self):
        self.section["knowledgePoints"] = self.book.pop("studyPoints")["s"]
        self.record["anchorId"] = "sum"
        self.assertTrue(validate_point_locations(self.book))
        del self.record["layer"]
        self.assertEqual(validate_point_locations(self.book), [])
        self.body["tex"] = ""
        self.assertTrue(validate_point_locations(self.book))

    def test_wrong_chapter_unknown_point_and_unknown_location(self):
        for k, v in (("layer", "other"), ("sectionId", "other"), ("formula", "x")):
            self.book["pointLocations"]["p"] = {**self.record, k: v}
            self.assertTrue(validate_point_locations(self.book))
        self.book["pointLocations"] = {"q": self.record}
        self.assertTrue(validate_point_locations(self.book))

    def test_reject_unsafe_locations(self):
        for k, v in [("aliases", [" "]), ("aliases", ["A", "Ａ"]), ("layer", {}),
                     ("layer", "condition/answer"), ("anchorId", None), ("answer", 0)]:
            self.book["pointLocations"]["p"] = {**self.record, k: v}
            self.assertTrue(validate_point_locations(self.book), (k, v))


if __name__ == "__main__":
    unittest.main()
