import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {inspectPluginContents} from "../scripts/check-plugin-contents.mjs";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url)),plugin=path.join(root,"plugins/planning-assistant");
const skillDir=path.join(plugin,"skills/planning-assistant-workflow"),refDir=path.join(skillDir,"references");
const readJSON=async p=>JSON.parse(await readFile(p,"utf8"));

const skillText=await readFile(path.join(skillDir,'SKILL.md'),'utf8');
assert.doesNotMatch(skillText,/^#+ .*\\n/mu,'제목의 잘못된 줄바꿈');
for(const title of ['기업 근거를 활용한 집필','기업별 자료 활용']){
 assert.ok(skillText.split(/\r?\n/u).includes('## '+title),title);
}
const inventory=await inspectPluginContents(plugin);
assert.deepEqual(inventory.issues,[],"지침 전용 배포 정책 위반");

// 매니페스트: 두 형식의 이름·버전·화면 정보가 같고, MCP·로컬 실행 설정이 없어야 한다.
const manifest=await readJSON(path.join(plugin,"plugin.json")),legacy=await readJSON(path.join(plugin,".codex-plugin/plugin.json"));
assert.equal(manifest.name,legacy.name);assert.equal(manifest.version,legacy.version);
assert.deepEqual(manifest.extensions["com.openai"].interface,legacy.interface);
assert.ok(manifest.extensions["com.openai"].interface.shortDescription.length<=30);
const market=await readJSON(path.join(root,".agents/plugins/marketplace.json"));
assert.equal(path.resolve(root,market.plugins[0].source.path),plugin);

// 지침 수: README와 플러그인 설명에 적힌 숫자가 실제 파일 수와 같아야 한다.
const refs=(await readdir(refDir)).filter(f=>f.endsWith(".md"));
const main=await readFile(path.join(skillDir,"SKILL.md"),"utf8");
const personas=[...main.matchAll(/^- \[.+\]\(references\/[a-z0-9-]+\.md\) — persona\r?$/gm)].length+refs.filter(f=>f.startsWith("persona-")).length;
const skills=refs.filter(f=>f.startsWith("skill-")).length;
const readme=await readFile(path.join(root,"README.md"),"utf8");
const count=(text,re,where)=>{const m=text.match(re);assert.ok(m,where+"에 개수 표기가 없습니다: "+re);return Number(m[1]);};
assert.equal(count(readme,/지침 (\d+)개/,"README"),refs.length,"README 지침 개수");
for(const [where,text] of [["README",readme],["plugin.json",manifest.extensions["com.openai"].interface.longDescription]]){
 assert.equal(count(text,/전문가 관점 (\d+)종/,where),personas,where+" 전문가 관점 개수");
 assert.equal(count(text,/전문 기능 (\d+)종/,where),skills,where+" 전문 기능 개수");}

// 링크: SKILL.md와 지침 안의 링크가 모두 실제 파일을 가리키고, 모든 지침이 SKILL.md에서 연결되어야 한다.
const linked=new Set();
for(const [,p] of main.matchAll(/\]\((references\/[^)]+)\)/g)){await readFile(path.join(skillDir,p));linked.add(path.basename(p));}
let links=0;
for(const f of refs){const s=await readFile(path.join(refDir,f),"utf8");
 assert.doesNotMatch(s,/read_guide|list_guides|지침 ID:/,f);
 for(const [,p] of s.matchAll(/\]\(([a-z0-9-]+\.md)\)/g)){assert.ok(refs.includes(p),f+" → "+p);links++;}}
for(const f of refs)assert.ok(linked.has(f),"SKILL.md에서 연결되지 않은 지침: "+f);

// 회사 정보·개인 경로가 섞이지 않아야 한다.
let inspected=0;
async function scan(dir){for(const item of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,item.name);if(item.isDirectory())await scan(p);else if(/\.(json|md|mjs)$/.test(p)){const s=await readFile(p,"utf8");assert.doesNotMatch(s,/C:[\\/]+Users[\\/]|AppData[\\/]|607-86-05339|제로웹|케어벨|carebell|zeroweb/i,p);inspected++;}}}
await scan(plugin);
console.log(JSON.stringify({passed:true,version:manifest.version,inspectedTextFiles:inspected,guides:refs.length,personas,crossLinks:links,bundledRuntime:inventory.bundledRuntime,mcp:inventory.mcp}));
