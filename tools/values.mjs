// Keep exact integer won and reject unordered or repeated currency scales.
const scales = new Map(Object.entries({'':0,십:1,백:2,천:3,만:4,십만:5,백만:6,천만:7,억:8,조:12}));
const piece=/(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(천만|백만|십만|조|억|만|천|백|십)?\s*/uy;
function currency(raw) {
  if (!raw.endsWith('원')) return;
  const body=raw.slice(0,-1).replace(/^[+−-]\s*/u,'').trim();
  let pos=0,previous=Infinity,sum=0n;
  while(pos<body.length) {
    piece.lastIndex=pos;
    const match=piece.exec(body);
    if(!match) return;
    pos=piece.lastIndex;
    const [,whole,fraction='',unit='']=match;
    const decimal=fraction.replace(/0+$/u,'');
    const scale=scales.get(unit);
    if(scale>=previous || (!unit && pos<body.length) || decimal.length>scale) return;
    previous=scale;
    sum+=BigInt(whole.replaceAll(',','')+decimal)*10n**BigInt(scale-decimal.length);
  }
  if(pos) return (/^[−-]/u.test(raw)?-sum:sum)+'원';
}

const amount = /^([+−-]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d+))?\s*(건|가구|세대|명|개|대|개월|퍼센트\s*포인트|퍼센트|%[pP]?)$/u;
export function normalize(value) {
  const raw=value.trim().normalize('NFC');
  const won=currency(raw);
  if(won!==undefined) return won;
  const m=amount.exec(raw);
  if (!m) return raw;
  const [,sign,whole,fraction='',unit]=m;
  let digits=(whole.replaceAll(',','')+fraction).replace(/^0+/u,'') || '0';
  const places=fraction.length;
  if (places) {
    digits=digits.padStart(places+1,'0');
    digits=(digits.slice(0,-places)+'.'+digits.slice(-places)).replace(/0+$/u,'').replace(/\.$/u,'');
  }
  digits=digits.replace(/^0+(?=\d)/u,'');
  return (digits!=='0' && /[−-]/u.test(sign)?'-':'') + digits + unit.replace(/퍼센트\s*포인트|%P/u,'%p').replace('퍼센트','%');
}

export function claimKey(key) {
  return key.normalize('NFC').replace(/\s+/gu,'').replace(/납품건수$/u,'납품');
}

// Every number touched by the substring must include its complete sign, digits and unit.
const token=/(?:[+−\-△▲▼▽±₩$€]\s*)?\d+(?:[.,]\d+)*(?:\s*(?:천만|백만|십만|조|억|만|천|백|십)\s*\d+(?:[.,]\d+)*)*(?:\s*(?:(?:천만|백만|십만|조|억|만|천|백|십)(?:\s*원)?|원|가구|세대|건|명|개월|개|대|%[pP]?|퍼센트(?:\s*포인트)?|kg|mg|g|달러|유로))?/gu;
export function sourceContains(line,value) {
  if (!value) return false;
  const spans=[...line.matchAll(token)].map(m=>[m.index,m.index+m[0].length]);
  for(let i=line.indexOf(value);i>=0;i=line.indexOf(value,i+1)) {
    const end=i+value.length;
    if (!spans.some(([a,b])=>(a<i && i<b)||(a<end && end<b))) return true;
  }
  return false;
}
