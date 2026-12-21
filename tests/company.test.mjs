import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {register,lookup} from '../tools/company.mjs';

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'jarvis-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=join(root,'proof.txt'),manifest=join(root,'manifest.json');
  writeFileSync(file,'10개\n20개\n30개');
  const row={product:'제품 1',key:'납품',value:'10개',file:'proof.txt',location:'L1',status:'verified',asOf:'2026-01-01'};
  function save(rows=[{}],id='a',name=id) {
    writeFileSync(manifest,JSON.stringify({id,name,records:rows.map(v=>({...row,...v}))}));
    return register(root,id,manifest);
  }
  const get=(id='a',product='제품 1',at='2026-12-16',term)=>lookup(root,id,product,at,term);
  return {root,file,save,get,manifest};
}
const other={value:'20개',location:'L2'};
test('기업과 제품을 정확히 구분하고 기업 공통 근거만 공유',t=>{
 const {save,get}=setup(t);
 save([{}, {...other,product:'제품 2'},{product:'*',key:'공통'}]);save([other],'b');
 assert.deepEqual(get().evidence.map(r=>r.value),['10개','10개']);
 assert.deepEqual(get('b').evidence.map(r=>r.value),['20개']);
 assert.deepEqual(get('a','제품').evidence.map(r=>r.key),['공통']);
 assert.throws(()=>get('missing'));
});
test('기준일, 만료일 경계, 예정 및 미확인',t=>{
 const {save,get}=setup(t);
 save([{until:'2026-12-16'},{status:'planned'},{status:'pending'},{asOf:'2027-01-01'}]);
 assert.deepEqual(get().review.map(r=>r.reason),['계획','확인 필요','기준일 이후']);
 assert.equal(get().evidence.length,1);
 assert.equal(get('a','제품 1','2026-12-17').evidence.length,0);
 assert.throws(()=>get('a','제품 1','2026-02-30'));
});
test('검색어가 상충 근거를 숨기지 않음',t=>{
 const {save,get}=setup(t);save([{},other]);
 const x=get('a','제품 1','2026-12-16','10개');
 assert.equal(x.evidence.length,0);
 assert.deepEqual(x.review.map(r=>r.reason),['근거 상충','근거 상충']);
 assert.equal(get('a','제품 1','2026-12-16','없음').review.length,0);
});
test('원문 변경과 삭제 감지',t=>{
 const {save,file,get}=setup(t);save();writeFileSync(file,'수정');
 assert.equal(get().evidence.length,0);rmSync(file);
 assert.equal(get().review[0].reason,'원문 변경 또는 접근 불가');
});
test('재등록은 한 기업만 교체하며 중복·오류 발생 시 이전 상태 보존',t=>{
 const {save,get}=setup(t);save();save([other]);assert.throws(()=>save([{},{}]));
 assert.throws(()=>save([{}],'a','동명이사'));assert.throws(()=>save([{location:'L3'}]));
 assert.equal(get().evidence[0].value,'20개');
});
test('기업 ID, 자료 경로, 원문 위치, 상태 검증',t=>{
 const {save,root,manifest}=setup(t);
 assert.throws(()=>save([{}],'../invalid'));assert.throws(()=>save([{file:'../secret.txt'}]));
 assert.throws(()=>save([{status:'unknown'}]));assert.throws(()=>register(root,'b',manifest));
 assert.throws(()=>save([{until:'2025-01-01'}]));
});
test('가상 예시에서 사용할 근거와 검토 자료를 분리',t=>{
 const {root}=setup(t);
 register(root,'haesol',new URL('../examples/company/manifest.json',import.meta.url));
 const result=lookup(root,'haesol','온길 1.0','2026-12-16');
 assert.equal(result.evidence[0].location,'L2');
 assert.deepEqual(result.review.map(r=>r.reason),['계획','만료']);
});
test('기업 공통 근거와 제품별 근거가 상충하면 모두 보류',t=>{
 const {save,get}=setup(t);save([{}, {...other,product:'*'}]);
 assert.equal(get().evidence.length,0);
 assert.equal(get().review.length,2);
});
test('숫자의 일부를 근거로 등록하지 않음',t=>{
 const {save,file}=setup(t);writeFileSync(file,'납품 110개');
 assert.throws(()=>save());
});
test('금액과 부호 일부만 일치하는 등록 거부',t=>{
 const {save,file}=setup(t);
 for(const [text,value] of [['1,200만원','200만원'],['-10%','10%'],['− 10%','10%'],['12.5%','5%'],['10%p','10%'],['10만원','10']]){
   writeFileSync(file,text);
   assert.throws(()=>save([{value}]),/원문/);
   save([{value:text}]);
 }
});
test('동일 금액과 납품 별칭의 상충을 원문을 유지하며 구분',t=>{
 const {save,file,get}=setup(t);
 writeFileSync(file,'1억원 / 10,000만원 / 10건 / 12건');
 save([{key:'매출',value:'1억원'},{key:'매출',value:'10,000만원'},{key:'납품',value:'10건'},{key:'납품 건수',value:'12건'}]);
 assert.deepEqual(get().evidence.map(r=>r.value),['1억원','10,000만원']);
 assert.deepEqual(get().review.map(r=>r.reason),['근거 상충','근거 상충']);
 assert.equal(get('a','제품 1','2026-12-16','100백만원').evidence.length,2);
});
test('복합 금액·한글 단위는 원문 전체로만 등록하고 같은 금액은 상충하지 않음',t=>{
 const {save,file,get}=setup(t);
 writeFileSync(file,'총액 1억 2천만원\n증가율 10퍼센트\n대상 1,000세대\n총액 12,000만원');
 for(const [location,value] of [['L1','2천만원'],['L2','10'],['L3','1,000']]){
   assert.throws(()=>save([{location,value}]),/원문/);
 }
 save([{key:'총액',value:'1억 2천만원'},{key:'총액',location:'L4',value:'12,000만원'},
   {key:'증가율',location:'L2',value:'10퍼센트'},{key:'대상',location:'L3',value:'1,000세대'}]);
 assert.equal(get().review.length,0);
 assert.equal(get('a','제품 1','2026-12-16','120000000원').evidence.length,2);
 assert.equal(get('a','제품 1','2026-12-16','10%').evidence.length,1);
});
