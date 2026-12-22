// Offline review of transcribed claims; does not retrieve or persist Drive files.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rank} from './review.mjs';
import {normalize,sourceContains} from './values.mjs';

const sources=new Map([
  ['서비스 설명',['공식 설명','제품 매뉴얼']],
  ['출원 공개',['공개공보']], ['특허 등록',['등록원부','등록증']],
  ['협력 발표',['발표문']], ['계약 체결',['계약서']],
  ['납품 완료',['검수확인서','납품확인서']], ['매출',['결산자료','매출원장']],
  ['시험 결과',['시험성적서']], ['인증',['인증서']]
]);
const clean=s=>typeof s==='string'?s.trim().normalize('NFC'):'';
const date=s=>typeof s==='string' && /^\d{4}-\d\d-\d\d$/u.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;

export function selectClaims({company,asOf,claims}){
  if(!clean(company)||!date(asOf)||!Array.isArray(claims)||!claims.length)
    throw Error('기업, 기준일, 주장 목록 필요');
  const keys=new Set();
  return claims.map(c=>{
    const id=clean(c.id), allowed=sources.get(c.type);
    if(!id||keys.has(id)||!allowed||!clean(c.scope)||!clean(c.section)||!Array.isArray(c.candidates))
      throw Error('주장 ID, 유형, 범위, 작성 위치 및 후보 확인');
    keys.add(id);
    const held=[], rows=[], values=new Set();
    for(const raw of c.candidates){
      const item={...raw,id:clean(raw.id),location:clean(raw.location)};
      const ranked=rank([item]);
      const reasons=[...(ranked.held[0]?.missing??[])];
      if(clean(item.company)!==clean(company)||clean(item.target)!==clean(c.scope)) reasons.push('기업·적용 범위');
      if(!date(item.date)||item.date>asOf||item.until!=null&&(!date(item.until)||item.until<asOf))
        reasons.push('시점');
      if(!allowed.includes(item.kind)) reasons.push('증빙 종류');
      if(!clean(item.excerpt)||!clean(item.value)||!sourceContains(clean(item.excerpt),clean(item.value)))
        reasons.push('발췌 대조');
      if(!['원문','요약'].includes(item.form)) reasons.push('자료 형태');
      if(item.form==='요약'&&!['서비스 설명','출원 공개','협력 발표'].includes(c.type))
        reasons.push('원본 필요');
      if(item.form==='원문'&&/미등록|말소|취소|만료|예정|미체결|미납품|검수 전|계약 해지|실효/u.test(clean(item.excerpt)))
        reasons.push('확정 상태 재확인');
      if(c.type==='매출'&&!/^-?\d+원$/u.test(normalize(clean(item.value)))) reasons.push('금액 단위');
      if(c.type==='납품 완료'&&!/^\d+(건|개|대|세트|가구|명)$/u.test(normalize(clean(item.value)))) reasons.push('수량 단위');
      if(c.type==='매출'||c.type==='납품 완료'||c.type==='시험 결과'){
        const excerpt=clean(item.excerpt);
        const body=excerpt.replace(clean(c.period),' ').replace(clean(c.metric),' ');
        if(!sourceContains(body,clean(item.value))||!clean(c.period)||!clean(c.metric)||!excerpt.includes(clean(c.period))||
           !excerpt.includes(clean(c.metric))||!/\d/u.test(clean(item.value))||
           /\d/u.test(body.replace(clean(item.value),' '))||
           /목표|계획|예상|예정|이상|이하|미만|초과|잠정|미확인|미검수|검수 전|약\s*\d|[~∼]/u.test(excerpt))
          reasons.push('지표·기간·확정값');
      }
      if(reasons.length){held.push({id:item.id,location:item.location,reasons});continue;}
      const value=clean(item.value);
      if(item.form==='원문') values.add(normalize(value));
      rows.push({...ranked.eligible[0],value,form:item.form});
    }
    const candidates=[],background=[],seen=new Set();
    const conflict=values.size>1;
    rows.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
    for(const row of rows){
      const {id,location,form,value}=row;
      const reason=conflict?'원문 상충':values.size&&!values.has(normalize(value))?'원문과 불일치':
        seen.has(JSON.stringify([form,id]))?'중복 자료':null;
      if(reason) held.push({id,location,reasons:[reason]});
      else{
        seen.add(JSON.stringify([form,id]));
        (form==='원문'?candidates:background).push(row);
      }
    }
    return {id,section:c.section,type:c.type,candidates,background,held,
      status:conflict?'상충 확인':candidates.length?'원문 후보':background.length?'배경만':'근거 부족',
      needed:candidates.length?[]:allowed};
  });
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const data=JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/u,''));
  console.log(JSON.stringify(selectClaims(data),null,2));
}
