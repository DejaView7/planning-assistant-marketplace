import {claimKey, normalize, sourceContains} from './values.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync, realpathSync, existsSync, lstatSync } from 'node:fs';
import { resolve, join, dirname, relative, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

function check(ok, message) {
  if (!ok) throw new Error(message);
}
function field(value, key) {
  check(typeof value === 'string' && value.trim() && !/[\x00-\x1f]/u.test(value), key + ' 값을 확인하세요.');
  return value.normalize('NFC').trim();
}
function date(s) {
  check(typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s, '날짜는 YYYY-MM-DD 형식이어야 합니다.');
  return s;
}
function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}
function inside(root, path) {
  const r = relative(root, path);
  return r && r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r);
}
function source(root, name) {
  check(!isAbsolute(name) && !name.includes(':'), '상대 경로가 필요합니다.');
  const file = realpathSync(resolve(root,name));
  check(inside(root,file) && lstatSync(file).isFile(), '자료 폴더 밖의 파일은 사용할 수 없습니다.');
  return file;
}
function database(folder,id,write,fn) {
  check(typeof id === 'string' && /^[a-z][a-z0-9_-]{0,47}$/u.test(id), '기업 ID를 확인하세요.');
  const root=realpathSync(folder);
  const dir=join(root,'.jarvis');
  if (write) mkdirSync(dir,{recursive:true,mode:0o700});
  check(existsSync(dir) && !lstatSync(dir).isSymbolicLink() && inside(root,realpathSync(dir)), '자료 저장 폴더를 확인하세요.');
  const file=join(dir,'company-'+id+'.sqlite');
  check(!existsSync(file) || !lstatSync(file).isSymbolicLink(), '저장 파일 링크는 사용할 수 없습니다.');
  const db=new DatabaseSync(file,{readOnly:!write});
  try {
    db.exec('PRAGMA busy_timeout=3000');
    if (write) db.exec('CREATE TABLE IF NOT EXISTS records(company TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL UNIQUE)');
    return fn(db);
  } finally { db.close(); }
}

function matchesText(r,raw) {
  if (!/\.(txt|md)$/iu.test(r.path)) return true;
  const lines=raw.toString('utf8').normalize('NFC').split(/\r?\n/u);
  const index=Number(/^L([1-9]\d*)$/u.exec(r.location)?.[1])-1;
  return sourceContains(lines[index] ?? '',r.value);
}

// The manifest is a complete snapshot for one company. Validate every row before replacing it.
export function register(folder,id,manifest) {
  const input=realpathSync(manifest);
  const data=JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/u,''));
  check(data.id === id && Array.isArray(data.records) && data.records.length,'기업 ID 또는 자료 목록을 확인하세요.');
  const name=field(data.name,'기업명');
  const root=dirname(input);
  const records=data.records.map(row=>{
    const r={};
    for (const key of ['product','key','value','file','location','status']) r[key]=field(row[key],key);
    check(['verified','planned','pending'].includes(r.status),'자료 상태를 확인하세요.');
    r.asOf=date(row.asOf);
    r.until=row.until == null ? null : date(row.until);
    check(!r.until || r.until>=r.asOf,'만료일이 기준일보다 빠릅니다.');
    r.path=source(root,r.file);
    const raw=readFileSync(r.path);
    check(raw.length>0,'빈 원문은 사용할 수 없습니다.');
    r.hash=digest(raw);
    check(matchesText(r,raw),'텍스트 원문 해당 줄에서 입력값을 찾지 못했습니다.');
    return JSON.stringify(r);
  });
  return database(folder,id,true,db=>{
    db.exec('BEGIN IMMEDIATE');
    try {
      const current=db.prepare('SELECT company,name FROM records LIMIT 1').get();
      check(!current || (current.company===id && current.name===name),'등록된 기업명과 다릅니다.');
      db.exec('DELETE FROM records');
      const add=db.prepare('INSERT INTO records VALUES (?,?,?)');
      for(const body of records) add.run(id,name,body);
      db.exec('COMMIT');
      return {id,name,count:records.length};
    } catch(e) { db.exec('ROLLBACK'); throw e; }
  });
}

export function lookup(folder,id,product,at,keyword='') {
  const target=field(product,'제품');
  date(at);
  const term=keyword.normalize('NFC').trim().toLowerCase();
  return database(folder,id,false,db=>{
    const result={id,product:target,at,evidence:[],review:[]};
    const groups=new Map(), hashes=new Map();
    for (const row of db.prepare('SELECT * FROM records').all()) {
      check(row.company===id && (!result.name || result.name===row.name),'기업 정보가 일치하지 않습니다.');
      result.name=row.name;
      const r=JSON.parse(row.body);
      if (r.product!=='*' && r.product!==target) continue;
      const k=claimKey(r.key);
      if(!groups.has(k)) groups.set(k,[]);
      groups.get(k).push(r);
    }
    for(const group of groups.values()) {
      // Resolve the entire claim before filtering by value, so a query cannot hide a contradiction.
      if(!group.some(r=>[r.key,r.value].some(s=>s.toLowerCase().includes(term) || normalize(s)===normalize(term) || claimKey(s)===claimKey(term)))) continue;
      const active=group.filter(r=>r.status==='verified' && r.asOf<=at && (!r.until || at<=r.until));
      const conflict=new Set(active.map(r=>normalize(r.value))).size>1;
      for(const {path,...r} of group) {
        if(!hashes.has(path)) {
          try { const raw=readFileSync(path); hashes.set(path,{hash:digest(raw),raw}); } catch { hashes.set(path,null); }
        }
        const reason=hashes.get(path)?.hash!==r.hash ? '원문 변경 또는 접근 불가'
          : !matchesText({...r,path},hashes.get(path).raw) ? '원문 수치 재확인'
          : r.asOf>at ? '기준일 이후' : r.until && r.until<at ? '만료'
          : r.status==='planned' ? '계획' : r.status!=='verified' ? '확인 필요'
          : conflict ? '근거 상충' : null;
        if(reason) result.review.push({...r,reason});
        else result.evidence.push(r);
      }
    }
    return result;
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [action,id,...args]=process.argv.slice(2);
    const folder=process.cwd();
    const result=action==='register' && args.length===1 ? register(folder,id,...args)
      : action==='lookup' && [2,3].includes(args.length) ? lookup(folder,id,...args)
      : check(false,'사용법: register ID manifest.json 또는 lookup ID 제품 YYYY-MM-DD [검색어]');
    console.log(JSON.stringify(result,null,2));
  } catch(e) {console.error(e.message);process.exitCode=1;}
}
