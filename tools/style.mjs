import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {normalize} from './values.mjs';

const clean=s=>s.normalize('NFC').trim();
const bullet=/^([○◦●□■▪▶※•-]|\d+[.)])\s+/u;
function describe(text) {
  const endings=[],markers=[],lengths=[];
  for(const line of text.split(/\r?\n/u).map(clean)) {
    if(!line || /^(?:#|\||https?:|※|출처\s|자료\s)/u.test(line)) continue;
    const marker=bullet.exec(line)?.[1];
    if(marker) markers.push(marker.replace(/\d+/u,'1'));
    const body=line.replace(bullet,'');
    for(const chunk of body.split(/(?<=[.!?])\s+/u)) {
      const s=chunk.replace(/[.!?]+$/u,'');
      if(!s) continue;
      const tone=/(?:니다|세요)$/u.test(s)?'합니다체':/다$/u.test(s)?'한다체'
        :/(?:함|됨|임|있음|없음|예정|추진|계획|검토|완료|필요)$/u.test(s)?'개조식':null;
      if(tone) { endings.push(tone); lengths.push(Array.from(s).length); }
    }
  }
  function majority(items){
    const counts=new Map();
    for(const v of items) counts.set(v,(counts.get(v)??0)+1);
    return [...counts].find(([,count])=>count>items.length/2)?.[0]??null;
  }
  lengths.sort((a,b)=>a-b);
  return {sentences:lengths.length,ending:majority(endings),bullet:majority(markers),
    medianLength:lengths.length?Math.round((lengths[(lengths.length-1)>>1]+lengths[lengths.length>>1])/2):null};
}
function metrics(text) {
  const values=new Set();
  // A list hyphen immediately before a calendar year is not a numeric sign.
  text=text.replace(/^[ \t]*-[ \t]+(?=(?:19|20)\d{2}\s*년)/gmu,'');
  for(const m of text.matchAll(/[+−-]?\s*\d+(?:[.,]\d+)*(?:\s*(?:조|억|천만|백만|십만|만|천|백|십)\s*\d+(?:[.,]\d+)*)*\s*(?:(?:천만|백만|십만|조|억|만|천|백|십)?\s*원|퍼센트(?:\s*포인트)?|%[pP]?|개월|세대|가구|건|개|명|대|년)/gu))
    values.add(normalize(m[0]));
  return values;
}
export function reviewStyle({references,draft,approved='',legacyTerms=[]}) {
  if(!Array.isArray(references)||!references.length||references.some(s=>typeof s!=='string'||!s.trim())
    ||typeof draft!=='string'||!draft.trim()||typeof approved!=='string'||!Array.isArray(legacyTerms)
    ||legacyTerms.some(s=>typeof s!=='string'||!s.trim())) throw Error('문체 비교 입력을 확인하세요.');
  const docs=[...new Set(references.map(clean))];
  const profiles=docs.map(describe);
  const current=describe(clean(draft));
  // Report positions, not heading text that may include previous customers.
  const headings=text=>text.split(/\r?\n/u).flatMap(line=>{
    const m=/^#{1,6}\s+(.+)$/u.exec(line.trim());
    return m?[m[1].replace(/^\d+(?:\.\d+)*[.)]?\s+/u,'').trim()]:[];
  });
  const outlines=docs.map(headings), actual=headings(clean(draft));
  const shared=outlines[0].length>1 &&
    outlines.every(o=>o.length===outlines[0].length&&o.every((v,i)=>v===outlines[0][i])) &&
    new Set(outlines[0]).size===outlines[0].length;
  const positions=shared?outlines[0].map(h=>actual.indexOf(h)+1):[];
  const present=positions.filter(Boolean);
  const structure={comparable:shared,positions,
    missing:positions.flatMap((pos,i)=>pos?[]:[i+1]),
    reordered:present.some((p,i)=>i>0&&p<present[i-1])};
  const prior=docs.join('\n');
  const flags=[];
  for(const field of ['ending','bullet']) {
    const expected=profiles[0][field];
    if(expected && profiles.every(p=>p[field]===expected) && expected!==current[field])
      flags.push({field,expected,actual:current[field]});
  }
  const before=metrics(prior),allowed=metrics(clean(approved));
  const numbers=[...metrics(clean(draft))].filter(v=>before.has(v)&&!allowed.has(v));
  const terms=[...new Set(legacyTerms.map(clean))].filter(v=>prior.includes(v)&&clean(draft).includes(v));
  const sharedWithApproved=[...metrics(clean(draft))].filter(v=>before.has(v)&&allowed.has(v));
  return {profiles,current,structure,flags,numbers,terms,sharedWithApproved};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const data=JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/u,''));
  console.log(JSON.stringify(reviewStyle(data),null,2));
}
