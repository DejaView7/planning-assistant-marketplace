import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reviewStyle} from '../tools/style.mjs';
const input=()=>JSON.parse(readFileSync(new URL('../examples/company/style.json',import.meta.url),'utf8'));
test('문체와 과거 정보 경고를 구분하고 원문은 출력하지 않음',()=>{
 const x=input(),r=reviewStyle(x);
 assert.deepEqual(r.flags.map(f=>f.field),['ending','bullet']);
 assert.deepEqual(r.numbers,['500가구']);
 assert.deepEqual(r.terms,['가상북부센터']);
 assert.deepEqual(r.sharedWithApproved,['100000000원']);
 assert.equal(JSON.stringify(r).includes('설치를 완료함'),false);
});
test('서로 다른 표본에서 합의되지 않은 문체는 강제하지 않음',()=>{
 const x=input();
 x.references.push('□ 참여기관을 검토합니다.');
 assert.deepEqual(reviewStyle(x).flags,[]);
});
test('중복 원본을 제외하고 표·제목·작성 안내는 문장 통계에서 제외',()=>{
 const ref='# 계획서\n|기대효과|\n※ 작성하세요.\n○ 기획함.';
 const r=reviewStyle({references:[ref,ref],draft:'○ 지원 대상을 모집할 예정임.'});
 assert.equal(r.profiles.length,1);assert.equal(r.profiles[0].sentences,1);
 assert.deepEqual(r.flags,[]);
});
test('일치하는 참조 목차만 순서와 누락을 대조한다',()=>{
 const refs=['# 1. 기존기관\n## 2. 내용\n## 3. 일정','# 기존기관\n## 내용\n## 일정'];
 const result=reviewStyle({references:refs,draft:'# 일정\n## 내용'});
 assert.deepEqual(result.structure,{comparable:true,positions:[0,2,1],missing:[1],reordered:true});
 assert.ok(!JSON.stringify(result).includes('기존기관'));
 assert.equal(reviewStyle({references:[...refs,'# 기타'],draft:'제안'}).structure.comparable,false);
});
test('새 사업의 예정 상태와 자체 수치는 경고에서 제외',()=>{
 const x=input();
 x.draft='○ 새 지역의 30가구에 설치할 예정임.';
 const r=reviewStyle(x);
 assert.deepEqual([r.flags,r.numbers,r.terms],[[],[],[]]);
});
test('연도·부호·단위 및 복합 금액 대조',()=>{
 const r=reviewStyle({references:['2025년 -10% 1억 2천만원 30명'],draft:'2025년 10% 12000만원 30가구'});
 assert.deepEqual(r.numbers,['2025년','120000000원']);
});
test('연도 앞 글머리표와 실제 음수 구분',()=>{
 const x='- 2023년 조사\n증감률 -10%';
 assert.deepEqual(reviewStyle({references:[x],draft:x}).numbers,['2023년','-10%']);
});
test('빈 입력 거부',()=>{
 assert.throws(()=>reviewStyle({references:[],draft:'초안'}));
});
