import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {preflight,evidence,eligibility} from '../tools/preflight.mjs';
const sample=()=>JSON.parse(readFileSync(new URL('../examples/company/preflight.json',import.meta.url),'utf8').replace(/^\uFEFF/u,''));

test('실적과 계획을 분리하고 작성 위치를 대조한다',()=>{
  const x=sample(), r=preflight(x);
  assert.equal(r.facts.candidates.length,1);
  assert.equal(r.facts.held.length,1);
  assert.deepEqual(r.coverage[0].missing,[]);
  Object.assign(x.proposals[0],{section:'기술',change:'구두 안내',decision:''});
  assert.deepEqual(preflight(x).coverage[0].missing,['decision','차별점','실적 근거 미연결']);
});
test('상태 오입력, 단위, 제품, 기간, 권한 검사',()=>{
  for(const patch of [{excerpt:'납품 목표 20건'},{excerpt:'납품 120건'},{value:'20'},{checked:false},
    {kind:'협약'},{date:'2026-05-01'},{date:'2026-02-29'},{until:'2026-01-31'},
    {authorized:false},{company:'B'},{product:'v2'},{period:''},{source:''}]){
    const s=sample();
    Object.assign(s.claims[0],patch);
    assert.equal(evidence(s).candidates.length,0,JSON.stringify(patch));
  }
});
test('인접 지표와 계획 범위를 실적 확정값에서 제외한다',()=>{
  for(const excerpt of ['2025년 납품 10건, 문의 20건','2025년 납품 20건 이상','2025년 납품 약 20건','2025년 납품 20건 검수 전']){
    const s=sample();
    s.claims[0].excerpt=excerpt;
    assert.equal(evidence(s).candidates.length,0,excerpt);
  }
  const s=sample();
  s.claims[0].excerpt='2025년 납품 20건';
  assert.equal(evidence(s).candidates.length,1);
});
test('기간이 같은 상충값은 양측 모두 보류한다',()=>{
  const s=sample();
  s.claims.push({...s.claims[0],field:'납품건수',value:'30건',excerpt:'2025년 납품건수 30건'});
  assert.equal(evidence(s).candidates.length,0);
  s.claims[2].period='2024년';
  s.claims[2].excerpt='2024년 납품건수 30건';
  assert.equal(evidence(s).candidates.length,2);
});
test('대체 요건과 근거 미비를 구분한다',()=>{
  const a=sample().application;
  assert.equal(eligibility(a).status,'추가 확인');
  const other=a.requirements[0].any[1];
  Object.assign(other,{met:true,checked:true});
  assert.equal(eligibility(a).status,'추가 확인');
  other.basis='증명서';
  assert.equal(eligibility(a).status,'입력 조건 충족');
  other.met=false;
  assert.equal(eligibility(a).status,'접수 보류');
});
test('접수 시각 경계, 시차, 무효일, 미확인 목록',()=>{
  const a=sample().application;
  a.requirements[0].any[0].met=true;
  a.at='2026-04-30T09:00:00Z';
  assert.equal(eligibility(a).status,'입력 조건 충족');
  a.at='2026-04-30T09:00:01Z';
  assert.equal(eligibility(a).status,'접수 보류');
  a.at='2026-02-30T09:00:00Z';
  assert.equal(eligibility(a).status,'추가 확인');
  a.at=a.deadline;
  a.complete=false;
  assert.equal(eligibility(a).status,'추가 확인');
});
