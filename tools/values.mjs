// Exact decimal shifts avoid floating point rounding and preserve the source spelling in output.
const power = new Map(Object.entries({원:0,천원:3,만원:4,십만원:5,백만원:6,천만원:7,억원:8,조원:12}));
const amount = /^([+−-]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d+))?\s*(십만원|백만원|천만원|천원|만원|억원|조원|원|건|가구|명|개|대|%p|%)$/u;
export function normalize(value) {
  const raw=value.trim().normalize('NFC');
  const m=amount.exec(raw);
  if (!m) return raw;
  const [,sign,whole,fraction='',unit]=m;
  let digits=(whole.replaceAll(',','')+fraction).replace(/^0+/u,'') || '0';
  let places=fraction.length-(power.get(unit)??0);
  if (places<0) { digits+='0'.repeat(-places); places=0; }
  if (places) {
    digits=digits.padStart(places+1,'0');
    digits=(digits.slice(0,-places)+'.'+digits.slice(-places)).replace(/0+$/u,'').replace(/\.$/u,'');
  }
  digits=digits.replace(/^0+(?=\d)/u,'');
  return (digits!=='0' && /[−-]/u.test(sign)?'-':'') + digits + (power.has(unit)?'원':unit);
}

export function claimKey(key) {
  return key.normalize('NFC').replace(/\s+/gu,'').replace(/납품건수$/u,'납품');
}

// Every number touched by the substring must include its complete sign, digits and unit.
const token=/(?:[+−\-△▲▼▽±₩$€]\s*)?\d+(?:[.,]\d+)*(?:\s*(?:십만원|백만원|천만원|천원|만원|억원|조원|원|가구|건|명|개월|개|대|%[pP]?|kg|mg|g|달러|유로|억|만))?/gu;
export function sourceContains(line,value) {
  if (!value) return false;
  const spans=[...line.matchAll(token)].map(m=>[m.index,m.index+m[0].length]);
  for(let i=line.indexOf(value);i>=0;i=line.indexOf(value,i+1)) {
    const end=i+value.length;
    if (!spans.some(([a,b])=>(a<i && i<b)||(a<end && end<b))) return true;
  }
  return false;
}
