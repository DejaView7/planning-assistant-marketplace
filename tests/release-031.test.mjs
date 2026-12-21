import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalize,sourceContains} from '../tools/values.mjs';
import {rank,crossCheck} from '../tools/review.mjs';
const sample=()=>JSON.parse(readFileSync(new URL('../examples/company/review.json',import.meta.url),'utf8'));

test('복합 원화의 앞·뒤 금액 및 한글 단위 일부 발췌 차단',()=>{
  for(const [full,part] of [['1억 2천만원','2천만원'],['1억2천만원','1억'],['1억 2,000만 원','2,000만 원'],
      ['10퍼센트','10'],['10 퍼센트포인트','10 퍼센트'],['1,000세대','1,000'],['-2.5 퍼센트','2.5 퍼센트']]){
    assert.equal(sourceContains('실적 '+full,part),false,full);
    assert.equal(sourceContains('실적 '+full,full),true,full);
  }
  assert.ok(sourceContains('예산 1억 2천만원, 별도 2천만원','2천만원'));
});
test('복합 원화 환산 및 한글 단위 구분',()=>{
  for(const v of ['1억 2천만원','1억2,000만 원','1.2억원','12,000만원'])
    assert.equal(normalize(v),'120000000원');
  assert.equal(normalize('-1조 3억 2만 5원'),'-1000300020005원');
  assert.equal(normalize('10퍼센트'),'10%');
  assert.equal(normalize('10 퍼센트포인트'),'10%p');
  assert.equal(normalize('1,000세대'),'1000세대');
  assert.notEqual(normalize('1,000세대'),normalize('1000명'));
  assert.notEqual(normalize('1억 1억원'),'200000000원');
});
test('같은 ID의 최고 유효 점수 한 건만 남기고 0점은 보류',()=>{
  const [a]=sample().candidates;
  const weak={...a,id:' '+a.id+' ',levels:[1,1,1,1,1]};
  const zero={...a,id:'zero',levels:[0,0,0,0,0]};
  const blocked={...a,read:false,levels:[2,2,2,2,2]};
  for(const list of [[weak,a,a,zero,blocked],[blocked,a,zero,a,weak]]){
    const r=rank(list);
    assert.deepEqual(r.eligible.map(x=>x.score),[95]);
    assert.ok(r.held.some(x=>x.missing.includes('0점')));
    assert.equal(r.held.filter(x=>x.missing.includes('중복 자료')).length,2);
  }
});
function check(values,budgetScope){
  const s=sample();
  s.sections=[s.sections[0],{where:'추가 문단',values,budgetScope}];
  return crossCheck(s).map(x=>x.reason);
}
test('부분 언급에는 합계 경고 없이 해당 값만 검증',()=>{
  assert.deepEqual(check({지원금:'8,000만원'}),[]);
  assert.deepEqual(check({지원금:'7,000만원'},'partial'),['값 불일치']);
  assert.deepEqual(check({총사업비:'1억원',지원금:'8천만원'},'partial'),[]);
});
test('전체 재원표는 누락과 계산 오류를 계속 검출',()=>{
  assert.deepEqual(check({지원금:'8,000만원'},'full'),['재원 합계 확인 필요']);
  assert.ok(check({총사업비:'1억원',지원금:'8천만원',자부담:'1천만원'}).includes('재원 합계 불일치'));
  assert.throws(()=>check({지원금:'8천만원'},'typo'));
});
