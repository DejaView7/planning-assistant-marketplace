import tempfile
import json
import unittest
import zipfile
from pathlib import Path

from lxml import etree as et
from PIL import Image

from tools.hwpx_figure import HP, PACKAGE, place, place_reviewed
from tools.plan_files import fill, hwpx, value


class FigureTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.src, self.png, self.out = [Path(tmp.name)/f for f in ('src.hwpx','pic.png','out.hwpx')]
        Image.new('RGB',(120,60),'blue').save(self.png)
        self.edit = {'1/0/1':dict(labelCell='1/0/0',label='제목',value='시험')}

    def source(self, extra='', protected=0, text='그림', signed=False):
        xml = f"""<sec xmlns="{HP}"><tbl><tr>
        <tc><cellAddr rowAddr="0" colAddr="0"/><subList><p><run><t>제목</t></run></p></subList></tc>
        <tc protect="{protected}"><subList><p>{extra}<run><t>{text}</t></run></p></subList>
        <cellAddr rowAddr="0" colAddr="1"/><cellSz width="10000" height="10000"/>
        <cellMargin left="100" right="100" top="100" bottom="100"/></tc></tr></tbl></sec>"""
        with zipfile.ZipFile(self.src,'w') as z:
            z.writestr('Contents/section0.xml',xml)
            z.writestr(PACKAGE,'<package xmlns="urn:test"><manifest><item id="image1"/></manifest></package>')
            z.writestr('BinData/image2.png',b'old')
            if signed:
                z.writestr('META-INF/signatures.xml','signature')

    def put(self):
        return place(self.src,self.png,self.out,'1/0/1','그림','사용 순서')

    def test_reviewed_photo(self):
        self.source()
        file = self.png.with_suffix('.jpg')
        exif = Image.Exif()
        exif[274] = 6
        exif[315] = 'private'
        Image.new('RGB',(120,60),'blue').save(file,exif=exif)
        manifest = self.src.with_suffix('.json')
        item = dict(file=file.name, product='A', section='개요', kind='제품 사진',
                    required='제품 사진', date='2026-01-01', source='목록', caption='전면',
                    authorized=True, reuse=True, privacy=True, inspected=True)

        def insert(items, kind='제품 사진'):
            manifest.write_text(json.dumps(dict(product='A', images=items)), encoding='utf8')
            return place_reviewed(self.src,manifest,self.out,'개요',kind,'1/0/1','그림')

        with self.assertRaises(ValueError):
            insert([dict(item,reuse=False)])
        with self.assertRaises(ValueError):
            insert([item],'개념도')
        with self.assertRaises(ValueError):
            insert([item,dict(item,file=self.png.name)])
        insert([item])
        with zipfile.ZipFile(self.out) as z, z.open('BinData/image3.png') as stream, Image.open(stream) as im:
            self.assertEqual(im.size,(60,120))
            self.assertFalse(im.getexif())

    def test_roundtrip(self):
        self.source()
        original = self.src.read_bytes()
        self.assertFalse(self.put()['layoutVerified'])
        self.assertEqual(original,self.src.read_bytes())
        archive,_,cells,_ = hwpx(self.out.read_bytes())
        self.assertEqual(value(cells['1/0/0'][1]),'제목')
        pic = cells['1/0/1'][1].find('.//{*}pic')
        self.assertEqual(pic.find('{*}pos').get('treatAsChar'),'1')
        self.assertEqual(pic.find('{*}sz').get('height'),'4000')
        item = et.fromstring(archive.read(PACKAGE)).findall('.//{*}item')[-1]
        self.assertEqual(item.get('id'),pic.find('{*}img').get('binaryItemIDRef'))
        self.assertEqual(archive.read(item.get('href')),self.png.read_bytes())
        self.assertEqual(archive.read('BinData/image2.png'),b'old')
        with self.assertRaises(FileExistsError):
            self.put()

    def test_refuse_unsafe_target(self):
        for opts in [dict(extra='<run><pic/></run>'),dict(protected=1),dict(signed=True),dict(text='다름')]:
            with self.subTest(opts=opts):
                self.source(**opts)
                with self.assertRaises(ValueError):
                    self.put()
                self.assertFalse(self.out.exists())

    def test_column_control_preserved(self):
        self.source(extra='<run><ctrl><colPr colCount="1"/></ctrl></run>',text='')
        fill(self.src,self.edit,self.out)
        cell = hwpx(self.out.read_bytes())[2]['1/0/1'][1]
        self.assertEqual(cell.find('.//{*}colPr').get('colCount'),'1')
        self.assertEqual(value(cell),'시험')

    def test_unrelated_control_rejected(self):
        self.source(extra='<run><ctrl><fieldBegin/></ctrl></run>',text='')
        with self.assertRaises(ValueError):
            fill(self.src,self.edit,self.out)
