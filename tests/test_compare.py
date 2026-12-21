import unittest
from tools.compare_runs import compare, report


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

    def test_identical(self):
        self.assertTrue(compare({'단위':'건'},[{'단위':'건'}]*3)['allCorrect'])
