import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {normalize} from './values.mjs';

const weights=[30,25,20,15,10];
const fields=['사업명','사업기간','사업지역','사업대상','대상 규모','총사업비','지원금','자부담','주요 제품','참여기관','성과지표'];
const gates=['authorized','read','entity','scope','valid','consistent'];
const filled=v=>typeof v==='string' && !!v.trim();
export function rank(candidates) {
  const eligible=[], held=[];
  for(const c of candidates) {
    const missing=gates.filter(k=>c[k]!==true);
    if(!filled(c.id)||!filled(c.location)) missing.push('출처');
    if(!Array.isArray(c.levels)||c.levels.length!==weights.length||!c.levels.every(v=>[0,1,2].includes(v))) missing.push('평가근거');
    if(missing.length) {held.push({id:c.id,missing});continue;}
    const score=c.levels.reduce((a,v,i)=>a+v*weights[i]/2,0);
    const id=c.id.trim().normalize('NFC');
    if(score===0) {held.push({id,missing:['0점']});continue;}
    eligible.push({id,location:c.location.trim(),score,levels:c.levels});
  }
  eligible.sort((a,b)=>b.score-a.score || b.levels[2]-a.levels[2] || a.id.localeCompare(b.id)
    || a.location.localeCompare(b.location));
  const seen=new Set();
  const unique=eligible.filter(c=>{
    if(seen.has(c.id)) {
      held.push({id:c.id,location:c.location,missing:['중복 자료']});
      return false;
    }
    seen.add(c.id);
    return true;
  });
  return {eligible:unique,held};
}

export function crossCheck({baseline={},sections=[],budgetParts=['지원금','자부담']}) {
  const issues=[];
  const add=(field,reason,where,expected,actual)=>issues.push({field,reason,where,expected,actual});
  for(const key of new Set([...fields,...Object.keys(baseline)])) {
    const item=baseline[key];
    if(!filled(item?.value)||!filled(item?.source)||item.status!=='확정')
      add(key,'기준 확인 필요','기본정보표');
  }
  if(!sections.length) add('본문','대조 자료 없음','전체');
  const seen=new Map();
  for(const {where,values} of sections) {
    if(!filled(where)||!values||!Object.keys(values).length) throw Error('작성 위치와 값을 확인하세요.');
    for(const [key,value] of Object.entries(values)) {
      if(!filled(value)) {add(key,'값 누락',where);continue;}
      const ref=baseline[key];
      if(!ref) add(key,'기준 항목 없음',where);
      const expected=filled(ref?.value)?ref.value:seen.get(key);
      if(expected && normalize(expected)!==normalize(value)) add(key,'값 불일치',where,expected,value);
      if(!seen.has(key)) seen.set(key,value);
    }
  }
  for(const key of Object.keys(baseline)) if(!seen.has(key)) add(key,'본문 대조 미확인','전체');
  if(!Array.isArray(budgetParts)||!budgetParts.length||budgetParts.includes('총사업비')||
     new Set(budgetParts).size!==budgetParts.length) throw Error('재원 항목을 확인하세요.');
  function budget(where,values) {
    const amounts=['총사업비',...budgetParts].map(k=>normalize(values[k]??''));
    if(!amounts.every(s=>/^\d+원$/u.test(s))) {add('총사업비','재원 합계 확인 필요',where);return;}
    const [total,...parts]=amounts.map(s=>BigInt(s.slice(0,-1)));
    const sum=parts.reduce((a,b)=>a+b,0n);
    if(total!==sum) add('총사업비','재원 합계 불일치',where,total+'원',sum+'원');
  }
  budget('기본정보표',Object.fromEntries(Object.entries(baseline).map(([k,v])=>[k,v?.value])));
  for(const {where,values,budgetScope='auto'} of sections) {
    if(!['auto','full','partial'].includes(budgetScope)) throw Error('budgetScope 값을 확인하세요.');
    const complete=['총사업비',...budgetParts].every(k=>Object.hasOwn(values,k));
    // Never skip a contradictory sum if all amounts were actually supplied.
    if(budgetScope==='full' || complete) budget(where,values);
  }
  return issues;
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const input=JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/u,''));
  const result={...rank(input.candidates??[]),issues:crossCheck(input)};
  console.log(JSON.stringify(result,null,2));
}
