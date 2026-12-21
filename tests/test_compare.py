import unittest
from tools.compare_runs import compare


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

    def test_identical(self):
        self.assertTrue(compare({'단위':'건'},[{'단위':'건'}]*3)['allCorrect'])
