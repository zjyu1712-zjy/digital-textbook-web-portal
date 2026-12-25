"""Identical image bytes share a payload but never share a caption or location."""
import base64, copy, json, re, sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import pipeline as p


class SharedImageTests(unittest.TestCase):
    def test_two_names_one_payload(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)
            raw=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=')
            d=p.read(ROOT/'tests/fixtures/general.json')
            for i in range(2):
                name='sample%d.png'%i
                (path/name).write_bytes(raw)
                d['chapters'][0]['sections'][0]['blocks'].append({'type':'image','path':name,'alt':name})
            before=copy.deepcopy(d)
            dest=path/'reader.html'
            report=p.build(d,p.read(ROOT/'tests/fixtures/inventory.json'),dest,path)
            self.assertEqual(d,before)
            self.assertEqual(report['resources']['images']['occurrences'],1)
            self.assertEqual(report['resources']['sharedImages'][0]['paths'],['sample0.png','sample1.png'])
            data=json.loads(re.search(r'<script id="course-data" type="application/json">(.*?)</script>',dest.read_text(encoding='utf-8'),re.S)[1])
            self.assertEqual([b['imageRef'] for b in data['chapters'][0]['sections'][0]['blocks'][-2:]],[0,0])
            self.assertEqual(base64.b64decode(data['imagePool'][0]['data'].split(',')[1]),raw)
            self.assertEqual(p.inspect_html(dest),[])
