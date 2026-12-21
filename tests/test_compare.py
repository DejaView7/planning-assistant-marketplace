import unittest
import hashlib
import tempfile
from pathlib import Path
from tools.compare_runs import benchmark, compare, report


class CompareTests(unittest.TestCase):
    def test_incorrect_but_consistent(self):
        r=compare({'상태':'예정'},[{'상태':'완료'}]*3)
        self.assertFalse(r['allCorrect'])
        self.assertTrue(r['fields'][0]['consistent'])

    def test_missing_and_different(self):
        r=compare({'단위':'가구'},[{'단위':'가구'},{},{'단위':'명'}])
        self.assertEqual(r['fields'][0]['missing'],[2])
        self.assertEqual(r['fields'][0]['mismatch'],[3])
        self.assertFalse(r['fields'][0]['consistent'])

    def test_runs(self):
        data = dict(expected={'건수':'2'}, runs=[{'건수':'3'},{}],
                    sessions=[dict(session=i, draft=i, reference='공고') for i in ('A','B')])
        result = report(data)
        self.assertEqual(result['perRun'][0]['mismatch'],['건수'])
        self.assertEqual(result['perRun'][1]['missing'],['건수'])
        for k,v in [('session','A'),('draft','A'),('reference','다른 공고')]:
            with self.assertRaises(ValueError):
                report(dict(data,sessions=[data['sessions'][0],dict(data['sessions'][1],**{k:v})]))

    def test_draft_evidence(self):
        with tempfile.TemporaryDirectory() as folder:
            paths=[Path(folder)/f'{i}.md' for i in range(2)]
            data=dict(expected={'값':'가'},runs=[{'값':'가'},{}],sessions=[],
                      rubric={'사용성':[dict(quote='첫 문장',note='근거'),dict(quote='첫 문장',note='오류')]})
            for path,body in zip(paths,['첫문장','다른 문장']):
                path.write_text(body,encoding='utf8')
                data['sessions'].append(dict(session=path.name,reference='동일',
                                             draft=hashlib.sha256(path.read_bytes()).hexdigest()))
            result=report(data,paths)
            self.assertEqual(result['fixedChecks'],dict(matched=1,total=2))
            self.assertEqual([r['documented'] for r in result['reviewEvidence']],[True,False])
            with self.assertRaises(ValueError):
                report(data,paths[::-1])
            paths[1].write_text('첫 문장',encoding='utf8')
            data['sessions'][1]['draft']=hashlib.sha256(paths[1].read_bytes()).hexdigest()
            with self.assertRaises(ValueError):
                report(data,paths)

    def test_versions(self):
        def trial(prefix):
            return dict(expected={'한도':'100','세금':'포함'}, runs=[{'한도':'100','세금':'포함'} for _ in range(2)],
                        sessions=[dict(session=prefix+i,draft=prefix+i,reference='고정') for i in 'AB'])
        a,b=trial('a'),trial('b')
        del a['runs'][0]['한도']
        b['runs'][0]['세금']='별도'
        change=benchmark(a,b)
        self.assertEqual(change['percentagePoints'],0)
        self.assertEqual(len(change['changes']),2)
        with self.assertRaises(ValueError):
            benchmark(a,a)
        for key in ('reference','draft','session'):
            c=trial('c')
            for row in c['sessions']:
                row[key]='다른 자료' if key=='reference' else row[key].replace('c','a')
            with self.assertRaises(ValueError):
                benchmark(a,c)
        b['expected']['한도']='200'
        with self.assertRaises(ValueError):
            benchmark(a,b)

    def test_identical(self):
        self.assertTrue(compare({'단위':'건'},[{'단위':'건'}]*3)['allCorrect'])
