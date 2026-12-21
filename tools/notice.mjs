import {normalize} from './values.mjs';

const present = v => typeof v==='string' && !!v.trim();
function won(value) {
  if(!present(value)) return null;
  const s=normalize(value);
  return /^[1-9][0-9]*원$/u.test(s) ? BigInt(s.slice(0,-1)) : null;
}

// Only compare fields transcribed from the notice and the draft separately.
export function noticeCheck(rules){
  const {type,source,draft={},location}=rules??{};
  if(!['제작지원','전시참가','용역입찰'].includes(type)||!source||!draft)
    throw Error('공고 유형과 원문·초안 대조값 확인');
  const review=[],stop=[];
  if(!present(location)) review.push('공고 근거 위치');
  const same=(label,k)=>{
    if(!present(source[k])||!present(draft[k])) review.push(label+' 확인');
    else if(source[k].trim()!==draft[k].trim()) stop.push(label+' 불일치');
  };
  const amount=(label,k)=>{
    const ref=won(source[k]),actual=won(draft[k]);
    if(ref===null||actual===null) review.push(label+' 확인');
    else if(ref!==actual) stop.push(label+' 불일치');
    return ref;
  };
  same('제출 방식','channel');
  if(type==='제작지원'){
    const cap=amount('공고 지원 상한','limit');
    const request=won(draft.request);
    if(request===null) review.push('신청액 확인');
    else if(cap!==null&&request>cap) stop.push('신청액 상한 초과');
    same('지급 대상','recipient');
    same('부가세 기준','tax');
    same('별도 지원','separate');
  }else if(type==='전시참가'){
    same('지원 범위','covered');
    same('참가자 부담','selfPaid');
    same('중복 지원 조건','duplicate');
    if(draft.request!=null||draft.limit!=null) review.push('현금 지원 근거 확인');
  }else{
    amount('입찰 기초금액','base');
    same('가격 산정 기준','pricing');
    same('제출 가능 시간','window');
    same('참가 등록 기한','registration');
    if(draft.request!=null||draft.limit!=null) stop.push('용역비와 지원금 혼용');
  }
  return {type,review,stop};
}
