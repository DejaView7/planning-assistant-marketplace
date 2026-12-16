import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rank,crossCheck} from '../tools/review.mjs';
import {normalize} from '../tools/values.mjs';
const sample=()=>JSON.parse(readFileSync(new URL('../examples/company/review.json',import.meta.url),'utf8'));
test('선별 조건은 점수에 우선하고 미확인 상태는 보류',()=>{
 const [a,b]=sample().candidates;
 const r=rank([b,a,{...a,read:undefined},{...a,consistent:false},{...a,scope:false},{...a,entity:false},{...a,authorized:false}]);
 assert.equal(r.held.length,6);
 assert.deepEqual(r.eligible.map(c=>c.score),[95]);
});
test('자료 점수가 같으면 증빙이 더 직접적인 자료 우선',()=>{
 const [a]=sample().candidates;
 const b={...a,id:'b',levels:[2,2,2,2,0]};
 const c={...a,id:'a',levels:[2,2,1,2,2]};
 assert.deepEqual(rank([c,b]).eligible.map(v=>v.id),['b','a']);
});
test('사업 규모, 금액 표기와 재원 불일치 대조',()=>{
 const issues=crossCheck(sample());
 assert.deepEqual(issues.map(x=>[x.field,x.where]),[['대상 규모','추진계획'],['대상 규모','예산표'],['자부담','예산표'],['총사업비','예산표']]);
});
test('수정 후 대조 및 미확정 출처와 본문 누락 표시',()=>{
 const s=sample();s.sections=s.sections.slice(0,1);
 assert.deepEqual(crossCheck(s),[]);
 s.baseline.사업명.source='';delete s.sections[0].values.사업기간;
 assert.deepEqual(crossCheck(s).map(x=>x.field),['사업명','사업기간']);
});
test('공고별 기타 재원과 소수 단위 환산',()=>{
 const s=sample();s.sections=s.sections.slice(0,1);
 s.budgetParts=['지원금','자부담','기타'];
 s.baseline.기타={value:'0.1억원',source:'예시',status:'확정'};
 s.baseline.총사업비.value='1.1억원';
 Object.assign(s.sections[0].values,{기타:'1,000만원',총사업비:'110백만원'});
 assert.deepEqual(crossCheck(s),[]);
 assert.notEqual(normalize('10%'),normalize('10%p'));
 assert.notEqual(normalize('-10%'),normalize('10%'));
 assert.notEqual(normalize('500명'),normalize('500가구'));
});
