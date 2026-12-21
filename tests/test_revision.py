import unittest
from tools.revision import review, quality


def example():
    return dict(before={"개요":"납품 완료"},after={"개요":"납품 예정"},issues=[
        dict(id="R1",where="개요",old="납품 완료",new="납품 예정",basis="계약서 1쪽",verified=True)])


class RevisionTests(unittest.TestCase):
    def test_unknown_excluded(self):
        x=quality({"공고 대응":{"state":"일부","basis":"3쪽"},"양식":{"state":"충족"}})
        self.assertEqual((x["earned"],x["covered"]),(7.5,15))
        self.assertIsNone(quality({})["earned"])

    def test_critical(self):
        x=example()
        x["critical"]=["예산 오류"]
        self.assertEqual(review(x)["critical"],["예산 오류"])

    def test_confirmed(self):
        self.assertEqual(review(example())["issues"][0]["state"],"수정 대조 완료")

    def test_residual(self):
        x=example()
        x["after"]["요약"]="납품 완료"
        self.assertEqual(review(x)["issues"][0]["state"],"이전 표현 잔존")

    def test_unverified(self):
        x=example()
        x["issues"][0]["verified"]=False
        self.assertEqual(review(x)["issues"][0]["state"],"근거 재확인")
        x["after"]={}
        self.assertEqual(review(x)["issues"][0]["state"],"수정문 확인")
        x["before"]={}
        self.assertEqual(review(x)["issues"][0]["state"],"원문 위치 확인")
