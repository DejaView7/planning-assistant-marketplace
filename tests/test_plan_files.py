import tempfile
from pathlib import Path
import unittest
import zipfile
import zlib
import struct
from unittest.mock import patch

import pymupdf
from PIL import Image
from tools.plan_files import inspect, fill
from tools.pdf_figure import extract, place


class PlanTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.src=self.root/'source.hwpx'
        self.out=self.root/'copy.hwpx'
        self.edit={'1/0/1':dict(labelCell='1/0/0',label='제품명',value='샘플')}
        xml='<p:sec xmlns:p="urn:test"><p:tbl><p:tr>'
        for i,text in enumerate(['제품명','','기타']):
            xml+=f'<p:tc><p:subList><p:p><p:run><p:t>{text}</p:t></p:run></p:p></p:subList><p:cellAddr rowAddr="0" colAddr="{i}"/></p:tc>'
        xml+='</p:tr></p:tbl></p:sec>'
        with zipfile.ZipFile(self.src,'w') as z:
            z.writestr('Contents/section0.xml',xml)
            z.writestr('BinData/check.bin',b'keep')

    def test_copy(self):
        original=self.src.read_bytes()
        self.assertEqual(fill(self.src,self.edit,self.out)['compared'],3)
        self.assertEqual(inspect(self.out)['cells'],{'1/0/0':'제품명','1/0/1':'샘플','1/0/2':'기타'})
        self.assertEqual(original,self.src.read_bytes())
        with zipfile.ZipFile(self.out) as z:
            self.assertEqual(z.read('BinData/check.bin'),b'keep')
        with self.assertRaises(FileExistsError):
            fill(self.src,self.edit,self.out)

    def test_above_header(self):
        with zipfile.ZipFile(self.src) as z:
            xml=z.read('Contents/section0.xml').decode()
        row='<p:tr><p:tc><p:subList><p:p><p:run/></p:p></p:subList><p:cellAddr rowAddr="1" colAddr="0"/></p:tc></p:tr>'
        with zipfile.ZipFile(self.src,'w') as z:
            z.writestr('Contents/section0.xml',xml.replace('</p:tbl>',row+'</p:tbl>'))
        item=self.edit['1/0/1']
        for patch in [{},{'labelAxis':'left'},{'labelAxis':'above','label':'다름'},
                      {'labelAxis':'above','labelCell':'1/0/2','label':'기타'}]:
            with self.assertRaises(ValueError):
                fill(self.src,{'1/1/0':{**item,**patch}},self.out)
        fill(self.src,{'1/1/0':dict(item,labelAxis='above')},self.out)
        self.assertEqual(inspect(self.out)['cells']['1/1/0'],'샘플')

    def test_empty_styled_runs(self):
        with zipfile.ZipFile(self.src) as z:
            text=z.read('Contents/section0.xml').decode()
        def fixture(extra):
            xml=text.replace('<p:t></p:t>',extra+'</p:run><p:run charPrIDRef="7"><p:t/>')
            with zipfile.ZipFile(self.src,'w') as z:
                z.writestr('Contents/section0.xml',xml)
        item=self.edit['1/0/1']
        fixture('<p:t/>')
        with self.assertRaises(ValueError):
            fill(self.src,self.edit,self.out)
        for index in (-1,2,True):
            item['runIndex']=index
            with self.assertRaises(ValueError):
                fill(self.src,self.edit,self.out)
        item['runIndex']=1
        fixture('<p:pic/>')
        with self.assertRaises(ValueError):
            fill(self.src,self.edit,self.out)
        fixture('<p:t/>')
        fill(self.src,self.edit,self.out)
        with zipfile.ZipFile(self.out) as z:
            self.assertIn('charPrIDRef="7"><p:t>샘플',z.read('Contents/section0.xml').decode())

    def test_exact_header_replacement(self):
        import hashlib
        with zipfile.ZipFile(self.src) as z:
            text=z.read('Contents/section0.xml').decode()
        row='<p:tr><p:tc><p:subList><p:p><p:run><p:t>예시</p:t></p:run></p:p></p:subList><p:cellAddr rowAddr="2" colAddr="0"/></p:tc></p:tr>'
        with zipfile.ZipFile(self.src,'w') as z:
            z.writestr('Contents/section0.xml',text.replace('</p:tbl>',row+'</p:tbl>'))
        item=dict(self.edit['1/0/1'],labelAxis='header',expected='예시',
                  sourceSha256=hashlib.sha256(self.src.read_bytes()).hexdigest())
        for bad in [dict(sourceSha256=''),dict(expected='다름'),dict(label='다름'),
                    dict(labelCell='1/0/2',label='기타'),dict(labelAxis='above')]:
            with self.assertRaises(ValueError):
                fill(self.src,{'1/2/0':{**item,**bad}},self.out)
        self.assertFalse(self.out.exists())
        fill(self.src,{'1/2/0':item},self.out)
        self.assertEqual(inspect(self.out)['cells']['1/2/0'],'샘플')
        self.assertEqual(inspect(self.src)['cells']['1/2/0'],'예시')

    def test_blocked(self):
        for k in ['1/0/2','1/0/3']:
            with self.assertRaises(ValueError):
                fill(self.src,{k:self.edit['1/0/1']},self.out)
        self.edit['1/0/1']['label']='항목'
        with self.assertRaises(ValueError):
            fill(self.src,self.edit,self.out)
        self.assertFalse(self.out.exists())

    def test_hwp_compressed_text(self):
        data='가상 문서'.encode('utf-16le')
        block=struct.pack('<I',67|(len(data)<<20))+data
        compressed=zlib.compress(block)[2:-4]
        with patch('olefile.OleFileIO') as factory:
            h=factory.return_value.__enter__.return_value
            h.openstream.return_value.read.side_effect=[b'HWP Document File'.ljust(36,b'\0')+struct.pack('<I',1),compressed]
            h.listdir.return_value=[['BodyText','Section0']]
            h.get_size.return_value=len(compressed)
            self.assertEqual(inspect(self.root/'sample.hwp')['paragraphs'],['가상 문서'])

    def test_figure(self):
        a=self.root/'a.pdf'
        b=self.root/'b.pdf'
        image=self.root/'test.png'
        Image.new('RGB',(100,50),'blue').save(image)
        with pymupdf.open() as doc:
            page=doc.new_page()
            page.insert_text((20,30),'Original')
            doc.save(a)
        for box in [[10,10,150,50],[-10,20,70,110]]:
            with self.assertRaises(ValueError):
                place(a,image,1,box,b)
        place(a,image,1,[30,80,250,200],b)
        self.assertEqual(inspect(a)['pages'][0]['figures'],[])
        self.assertTrue(inspect(b)['pages'][0]['figures'][0]['inside'])
        dest=self.root/'extracted.png'
        extract(b,1,1,dest)
        with Image.open(dest) as result:
            self.assertEqual(result.size,(100,50))
        with self.assertRaises(ValueError):
            place(b,image,1,[30,80,250,200],self.root/'overlap.pdf')
