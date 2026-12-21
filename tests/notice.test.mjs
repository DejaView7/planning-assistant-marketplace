import test from 'node:test';
import assert from 'node:assert/strict';
import {noticeCheck} from '../tools/notice.mjs';
import {preflight} from '../tools/preflight.mjs';

const source={channel:'방문',limit:'200만원',recipient:'외주처',tax:'포함',separate:'자문'};
const rules={type:'제작지원',location:'2쪽',source,draft:{...source,request:'1,800천원'}};
test('공고 상한과 신청액을 따로 비교',()=>{
  assert.deepEqual(noticeCheck(rules).review,[]);
  const draft={...rules.draft,limit:'',request:'201만원'};
  const r=noticeCheck({...rules,draft});
  assert.deepEqual(r.review,['공고 지원 상한 확인']);
  assert.deepEqual(r.stop,['신청액 상한 초과']);
});
test('입력 조건을 충족해도 상한이 빠지면 재검토',()=>{
  const application={notice:'1쪽',complete:true,at:'2026-01-01T12:00:00Z',deadline:'2026-01-02T12:00:00Z',
    requirements:[{label:'사업장',location:'1쪽',any:[{name:'본사',met:true,basis:'등록증',checked:true}]}]};
  const data={company:'가',product:'제품',asOf:'2026-01-01',application,noticeRules:rules};
  assert.equal(preflight(data).application.status,'입력 조건 충족');
  const noticeRules={...rules,draft:{...rules.draft,limit:'200'}};
  assert.equal(preflight({...data,noticeRules}).application.status,'추가 확인');
});
test('현물 전시 지원과 참가비 구분',()=>{
  const source={channel:'이메일',covered:'공간',selfPaid:'숙박',duplicate:'금지'};
  const r=noticeCheck({type:'전시참가',source,location:'1쪽',draft:{...source,selfPaid:'없음',request:'10만원'}});
  assert.equal(r.stop.length,1);
  assert.equal(r.review.length,1);
});
test('입찰 기초금액·접수시간·제출 방식 오류를 각각 탐지',()=>{
  const source={channel:'방문',base:'1억원',pricing:'부가세 포함',window:'9~11시',registration:'전일'};
  const r=noticeCheck({type:'용역입찰',location:'1쪽',source,draft:{...source,base:'1천원',channel:'우편',window:'9~12시',limit:'1억원'}});
  assert.equal(r.stop.length,4);
  assert.throws(()=>noticeCheck({type:'기타'}));
});
