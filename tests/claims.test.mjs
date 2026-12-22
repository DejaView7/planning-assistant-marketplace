import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectClaims} from '../tools/claims.mjs';
const sample=()=>JSON.parse(readFileSync(new URL('../examples/company/claims.json',import.meta.url),'utf8').replace(/^\uFEFF/u,''));
const doc=sample().claims[0].candidates[0];
const select=(type,rows)=>selectClaims({...sample(),claims:[{...sample().claims[0],
  type,metric:'매출',period:'2025년',candidates:rows}]})[0];
test('같은 요약은 배경에만 남고 등록 증빙에서 제외',()=>{
 const [a,b]=selectClaims(sample());
 assert.equal(a.status,'배경만');
 assert.equal(b.status,'근거 부족');
 assert.equal(a.candidates.length+b.candidates.length,0);
 assert.ok(b.needed.includes('등록원부'));
});
test('협력 발표로 계약을 확정하지 않는다',()=>{
 const row={...doc,kind:'발표문',form:'원문',value:'공동 출시',excerpt:'공동 출시'};
 assert.equal(select('협력 발표',[row]).candidates.length,1);
 assert.equal(select('계약 체결',[row]).candidates.length,0);
});
test('점수가 높아도 권한·기준일·기업·버전·상태·문구부터 대조',()=>{
 const row={...doc,form:'원문',levels:[2,2,2,2,2]};
 for(const change of [{date:'2026-04-02'},{date:'2026-02-29'},{until:'2026-03-01'},
   {authorized:false},{read:false},{company:'타사'},{target:'다른 버전'},{excerpt:'출원 공개 예정'},{excerpt:'무관'}]){
   assert.equal(select('출원 공개',[{...row,...change}]).status,'근거 부족');
 }
 assert.equal(select('출원 공개',[row,row]).candidates.length,1);
});
test('금액 환산, 충돌과 다른 지표 숫자 분리',()=>{
 const sale=(id,value)=>({...doc,id,form:'원문',kind:'결산자료',excerpt:'2025년 매출 '+value,value});
 const a=sale('a','100만원');
 assert.equal(select('매출',[a,sale('b','1,000천원')]).candidates.length,2);
 const conflict=select('매출',[a,sale('b','2억원')]);
 assert.equal(conflict.candidates.length,0);
 assert.equal(conflict.held.length,2);
 for(const patch of [{value:'100'},{excerpt:'2025년 매출 20만원, 원가 100만원'},{excerpt:'2025년 매출 목표 100만원'},{form:'요약'}])
   assert.equal(select('매출',[{...a,...patch}]).status,'근거 부족');
});
test('중복 주장과 미지원 증빙을 거부',()=>{
 const s=sample();
 assert.throws(()=>selectClaims({...s,claims:[s.claims[0],s.claims[0]]}));
 assert.throws(()=>select('임의 항목',[doc]));
});
