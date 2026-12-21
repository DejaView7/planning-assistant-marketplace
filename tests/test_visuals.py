import json
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from tools.visuals import evaluate, render


class VisualReview(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.file = self.root / 'list.json'
        self.data = json.loads((Path(__file__).resolve().parents[1] / 'examples/company/visuals.json').read_text(encoding='utf-8-sig'))
        self.item = self.data['images'][0]
        self.item.update(authorized=True, reuse=True, privacy=True, inspected=True)
        Image.new('RGB',(80,40)).save(self.root/'product.png')

    def run_check(self):
        self.file.write_text(json.dumps(self.data),encoding='utf-8')
        return evaluate(self.file)

    def test_local_preview(self):
        self.item['caption']='<script>untrusted</script>'
        rows=self.run_check()
        self.assertEqual((rows[0]['width'],rows[0]['height']),(80,40))
        self.assertIn('<img ',render(rows))
        self.assertNotIn('<script>',render(rows))

    def test_permission_and_version(self):
        for field in ('authorized','reuse','privacy','inspected','product','date'):
            with self.subTest(field=field):
                prev=self.item.pop(field)
                report=render(self.run_check())
                self.assertNotIn('<img ',report)
                self.assertNotIn('product.png',report)
                self.item[field]=prev

    def test_illustration_not_photo(self):
        self.item['kind']='개념도'
        self.assertIn('요구 이미지 유형',self.run_check()[0]['hold'])

    def test_duplicate(self):
        (self.root/'copy.png').write_bytes((self.root/'product.png').read_bytes())
        self.data['images'].append(dict(self.item,file='copy.png'))
        self.assertIn('동일 파일 중복',self.run_check()[1]['hold'])

    def test_bad_file(self):
        (self.root/'bad.png').write_bytes(b'bad')
        for name in ('bad.png','missing.png','../x.png',str(self.root/'product.png')):
            self.item['file']=name
            self.assertTrue(self.run_check()[0]['hold'])
