// Review human-transcribed evidence and notice rules. No network or persistent store.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {noticeCheck} from './notice.mjs';
import {claimKey, normalize, sourceContains} from './values.mjs';

const text = s => typeof s==='string' && !!s.trim();
const day = s => typeof s==='string' && /^\d{4}-\d\d-\d\d$/u.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
const stamp = s => typeof s==='string' && day(s.slice(0,10))
  && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/u.test(s);
const has = (obj,keys) => keys.every(k=>text(obj[k]));
const key = s => s.trim().normalize('NFC');

export function evidence({company,product,asOf,claims=[]}) {
  if(!text(company)||!text(product)||!day(asOf)||!Array.isArray(claims))
    throw Error('기업, 제품 버전, 기준일, 근거 목록 확인');
  const groups=new Map();
  const rows=claims.map((c,index)=>{
    const hold=[];
    const row={number:index+1,field:c.field,location:c.location,hold};
    if(!has(c,['company','product','period','field','value','source','location','excerpt','section']))
      hold.push('근거 항목 누락');
    if(c.company!==company||c.product!==product) hold.push('기업 또는 제품 불일치');
    if(!day(c.date)||c.date>asOf||c.until!=null&&(!day(c.until)||c.until<asOf))
      hold.push('기준일 또는 유효기간');
    if(c.authorized!==true||c.checked!==true) hold.push('접근 권한 또는 원문 대조');
    if(c.status!=='실적'||!['실적증명','검수완료','결산확정','운영기록'].includes(c.kind))
      hold.push('실적 증빙 유형 또는 상태');
    if(text(c.excerpt)&&text(c.value)){
      if(text(c.field)&&text(c.period)&&(!key(c.excerpt).includes(key(c.field))||!key(c.excerpt).includes(key(c.period))))
        hold.push('지표 또는 기간 문맥 확인');
      const excerpt=key(c.excerpt), value=key(c.value);
      if(!sourceContains(excerpt,value)) hold.push('원문 값 또는 단위');
      if(text(c.period)&&text(c.field)&&/\d/u.test(value)){
        // A matching substring may belong to a neighbouring column or another year.
        const body=excerpt.replace(key(c.period),' ').replace(key(c.field),' ');
        if(!sourceContains(body,value)||/\d/u.test(body.replace(value,' ')))
          hold.push('여러 수치 또는 기간 혼재');
        if(/미납품|미검수|검수 전|미확인|반품|불발|이상|이하|미만|초과|약\s*\d|[~∼]/u.test(body))
          hold.push('실적 확정값 재확인');
      }
      if(/예정|계획|목표|예상|전망|추정|미확정|취소|미완료|가정|협의 중|검토 중|잠정|미달/u.test(c.excerpt))
        hold.push('실적 문맥 재확인');
    }
    if(!hold.length){
      const id=JSON.stringify([claimKey(c.field),key(c.period)]);
      if(!groups.has(id)) groups.set(id,new Map());
      const values=groups.get(id);
      const v=normalize(c.value);
      if(!values.has(v)) values.set(v,[]);
      values.get(v).push(row);
    }
    return row;
  });
  for(const values of groups.values()) if(values.size>1)
    for(const rows of values.values()) for(const row of rows) row.hold.push('동일 기간 실적 상충');
  return {candidates:rows.filter(r=>!r.hold.length),held:rows.filter(r=>r.hold.length)};
}

export function eligibility({at,deadline,opens,notice,requirements=[],complete}) {
  const stop=[],review=[];
  if(!text(notice)||!stamp(at)||!stamp(deadline)||opens!=null&&(!stamp(opens)||Date.parse(opens)>Date.parse(deadline)))
    review.push('공고 출처와 접수 시각 확인');
  else if(Date.parse(at)>Date.parse(deadline)) stop.push('마감 경과');
  else if(opens!=null&&Date.parse(at)<Date.parse(opens)) stop.push('접수 시작 전');
  if(!Array.isArray(requirements)||!requirements.length||complete!==true) review.push('필수·제외 조건 목록 확인');
  // All groups are required. Alternatives inside one group are OR conditions.
  for(const g of Array.isArray(requirements)?requirements:[]){
    const label=text(g.label)?g.label:'조건명 미상';
    if(!has(g,['label','location'])||!Array.isArray(g.any)||!g.any.length){review.push(label);continue;}
    const states=g.any.map(x=>has(x,['name','basis'])&&x.checked===true?x.met:null);
    if(states.includes(true)) continue;
    if(states.every(s=>s===false)) stop.push(label);
    else review.push(label);
  }
  return {status:stop.length?'접수 보류':review.length?'추가 확인':'입력 조건 충족',stop,review};
}

export function preflight(data){
  const deadline=data.application?.deadline;
  const cutoff=stamp(deadline)&&day(data.asOf)&&data.asOf>deadline.slice(0,10)?deadline.slice(0,10):data.asOf;
  const facts=evidence({...data,asOf:cutoff});
  const coverage=(data.proposals??[]).map(p=>{
    const missing=['section','problem','baseline','change','metric','method','decision']
      .filter(k=>!text(p[k]));
    if(text(p.baseline)&&text(p.change)&&key(p.baseline)===key(p.change)) missing.push('차별점');
    if(!facts.candidates.some(r=>r.number===p.claim&&r.field&&data.claims[r.number-1].section===p.section))
      missing.push('실적 근거 미연결');
    return {section:p.section,missing};
  });
  const application=eligibility(data.application??{});
  const result={cutoff,facts,application,coverage};
  if(Object.hasOwn(data,'noticeRules')){
    result.notice=noticeCheck(data.noticeRules);
    application.review.push(...result.notice.review);
    application.stop.push(...result.notice.stop);
    if(application.stop.length) application.status='접수 보류';
    else if(application.review.length) application.status='추가 확인';
  }
  return result;
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const input=JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/u,''));
  console.log(JSON.stringify(preflight(input),null,2));
}
