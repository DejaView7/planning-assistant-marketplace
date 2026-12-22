import unittest
from tools.risk import risks


class RiskTests(unittest.TestCase):
    def test_check_proof_and_prioritize(self):
        entry=dict(quote='사용성 검토',risk='표본 미확정',action='모집안 확보')
        rows=risks({'필요성':15,'사용성':20,'기타':5,'일정':10},
                   {'필요성':entry,'사용성':entry,'일정':dict(entry,evidenceChecked=True,source='2쪽')},
                   '사용성\n검토')
        self.assertEqual([x['criterion'] for x in rows],['기타','사용성','필요성','일정'])
        self.assertEqual([x['state'] for x in rows],['본문 위치 확인','증빙 보완','증빙 보완','대조 기록 있음'])

    def test_missing_and_invalid(self):
        for row,state in [({'quote':'없음'},'본문 위치 확인'),
                          ({'quote':'검토'},'검토 미완료'),
                          (dict(quote='검토',risk='근거',action='자료',evidenceChecked=True),'증빙 보완')]:
            self.assertEqual(risks({'A':10},{'A':row},'검토')[0]['state'],state)
        for criteria in ({},{'A':True},{'A':-1},{'A':1.2}):
            with self.assertRaises(ValueError):
                risks(criteria,{},'초안')
        with self.assertRaises(ValueError):
            risks({'A':10},{'B':{}},'초안')
