"""Read local plans, inspect PDF figures and fill explicitly addressed blank HWPX cells."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import struct
import zipfile
import zlib

LIMIT = 64 * 1024 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def hwpx(raw):
    from lxml import etree as et
    archive = zipfile.ZipFile(io.BytesIO(raw))
    names = archive.namelist()
    require(len(set(names)) == len(names) and sum(i.file_size for i in archive.infolist()) <= LIMIT, "중복 또는 대형 문서")
    names = sorted((n for n in names if re.fullmatch(r'Contents/section\d+\.xml', n)),
                   key=lambda n:int(n[16:-4]))
    require(names, "HWPX 본문 없음")
    roots, cells = {}, {}
    tables = 0
    for name in names:
        root = et.fromstring(archive.read(name), et.XMLParser(resolve_entities=False, no_network=True))
        require(not root.getroottree().docinfo.doctype, "DTD 미지원")
        roots[name] = root
        for table in root.findall('.//{*}tbl'):
            tables += 1
            for c in table.findall('./{*}tr/{*}tc'):
                addr = c.find('{*}cellAddr')
                key = f"{tables}/{int(addr.get('rowAddr'))}/{int(addr.get('colAddr'))}"
                require(key not in cells, "셀 주소 중복")
                cells[key] = (name,c)
    return archive,roots,cells,tables


def value(c):
    return ''.join(t.text or '' for t in c.iterfind('.//{*}t'))


def fill(path, edits, output):
    from lxml import etree as et
    require(path.suffix.lower()==output.suffix.lower()=='.hwpx' and edits, "HWPX 입력과 새 출력 필요")
    raw=path.read_bytes()
    archive,roots,cells,_ = hwpx(raw)
    digest=hashlib.sha256(raw).hexdigest()
    require(not any('signature' in n.lower() for n in archive.namelist()), "서명 문서 수정 불가")
    before={k:value(c) for k,(_,c) in cells.items()}
    changed=set()
    for key, item in edits.items():
        require(key in cells, "주소 없음: "+key)
        name,c=cells[key]
        text=item['value']
        require(isinstance(text,str) and text.strip() and len(text)<=100 and not re.search(r'[\x00-\x1f]',text), "짧은 단일 행만 허용")
        label=item['labelCell']
        axis=item.get('labelAxis','row')
        require(axis in ('row','above','header') and label in cells, "항목명 위치 확인")
        table,row,col=key.split('/')
        valid=(label.split('/')[:2]==[table,row] if axis=='row'
               else label==f"{table}/{int(row)-1}/{col}")
        if axis=='header':
            valid=int(row)>0 and label==f"{table}/0/{col}" and label not in edits
        require(valid and before[label].strip()==item['label'] and item['label'].strip(),
                "지정한 방향의 항목명 불일치")
        require(c.get('protect','0')=='0', "보호 셀")
        if 'expected' in item:
            require(axis=='header' and before[key].strip() and before[key]==item['expected']
                    and item.get('sourceSha256')==digest, "원문·파일·열 제목 확인")
        else:
            require(not before[key].strip(), "기존 값")
        runs=c.findall('./{*}subList/{*}p/{*}run')
        if len(runs)==2:
            # Some forms put column layout in a separate run. Preserve it verbatim.
            ns = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
            ctrl = runs[0].find(ns+'ctrl')
            if (len(runs[0])==1 and ctrl is not None and len(ctrl)==1
                    and ctrl[0].tag==ns+'colPr' and not len(ctrl[0])):
                runs = runs[1:]
        if len(runs)>1 and 'runIndex' in item:
            index=item['runIndex']
            require(type(index) is int and 0<=index<len(runs), "텍스트 구간 번호 확인")
            require(all(len(r)==0 or (len(r)==1 and et.QName(r[0]).localname=='t'
                        and not len(r[0]) and not r[0].text) for r in runs),
                    "완전히 비어 있는 텍스트 구간만 지원")
            runs=[runs[index]]
        elif 'runIndex' in item:
            require(type(item['runIndex']) is int and item['runIndex']==0, "텍스트 구간 번호 확인")
        require(len(runs)==1 and len(c.findall('./{*}subList/{*}p'))==1, "복합 셀")
        run=runs[0]
        require(len(run)==0 or (len(run)==1 and et.QName(run[0]).localname=='t' and not len(run[0])), "개체가 있는 셀")
        target=run[0] if len(run) else et.SubElement(run, et.QName(et.QName(run).namespace, 't'))
        target.text=text
        changed.add(name)
    stream=io.BytesIO()
    with zipfile.ZipFile(stream,'w') as out:
        for info in archive.infolist():
            n=info.filename
            content=et.tostring(roots[n],encoding='UTF-8',xml_declaration=True) if n in changed else archive.read(n)
            out.writestr(info,content)
    expected={**before,**{k:v['value'] for k,v in edits.items()}}
    def verify(raw):
        _,_,result,_=hwpx(raw)
        require(expected=={k:value(c) for k,(_,c) in result.items()}, "입력값 또는 주변 셀 대조 실패")
    verify(stream.getvalue())
    with output.open('xb') as f:
        f.write(stream.getvalue())
    verify(output.read_bytes())
    return dict(verifiedCells=list(edits),compared=len(cells),layoutVerified=False)


def hwp(path):
    import olefile
    with olefile.OleFileIO(str(path)) as doc:
        header=doc.openstream('FileHeader').read()
        require(header.startswith(b'HWP Document File'),"HWP5만 지원")
        flags=struct.unpack_from('<I',header,36)[0]
        require(not flags & 6,"암호화·배포용 미지원")
        parts=sorted((s for s in doc.listdir() if len(s)==2 and s[0]=='BodyText'
                      and re.fullmatch(r'Section\d+',s[1])),key=lambda s:int(s[1][7:]))
        require(parts,'본문 없음')
        paragraphs=[]
        for name in parts:
            require(doc.get_size(name)<=LIMIT,'본문 크기 초과')
            raw=doc.openstream(name).read()
            if flags & 1:
                dec=zlib.decompressobj(-15)
                raw=dec.decompress(raw,LIMIT+1)
                require(dec.eof and len(raw)<=LIMIT,'압축 본문 확인 필요')
            pos=0
            while pos<len(raw):
                tag=struct.unpack_from('<I',raw,pos)[0]
                pos+=4
                size=tag>>20
                if size==4095:
                    size=struct.unpack_from('<I',raw,pos)[0]
                    pos+=4
                require(pos+size<=len(raw),'불완전한 레코드')
                if tag&1023==67:
                    codes=struct.unpack_from('<'+'H'*(size//2),raw,pos)
                    i=0
                    buf=bytearray()
                    while i<len(codes):
                        n=codes[i]
                        if n>=32:
                            buf.extend(struct.pack('<H',n))
                        elif n in (9,10,13):
                            buf.extend(b' \x00')
                        i+=8 if n in (*range(1,10),11,12,*range(14,24)) else 1
                    paragraphs.append(buf.decode('utf-16le','replace'))
                pos+=size
        return dict(sections=len(parts),paragraphs=paragraphs,layoutVerified=False)


def inspect(path):
    ext=path.suffix.lower()
    if ext=='.hwp':
        return hwp(path)
    if ext=='.hwpx':
        _,roots,cells,count=hwpx(path.read_bytes())
        return dict(tables=count,cells={k:value(c) for k,(_,c) in cells.items()},
                    paragraphs=[t.text for r in roots.values() for t in r.findall('.//{*}t') if t.text],
                    pictures=sum(len(r.findall('.//{*}pic')) for r in roots.values()),layoutVerified=False)
    require(ext=='.pdf','PDF, HWP, HWPX만 지원')
    import pymupdf
    with pymupdf.open(path) as doc:
        require(not doc.needs_pass,'잠긴 PDF')
        pages=[]
        for page in doc:
            figures=[]
            for im in page.get_image_info(hashes=True):
                box=pymupdf.Rect(im['bbox'])
                figures.append(dict(box=list(box),inside=page.rect.contains(box),
                                    imageId=im['digest'].hex(),pixels=[im['width'],im['height']]))
            pages.append(dict(page=page.number+1,text=page.get_text(),figures=figures))
        return dict(pages=pages,layoutVerified=False)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('path',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--fill',type=Path)
    args=parser.parse_args()
    if args.fill:
        result=fill(args.path,json.loads(args.fill.read_text(encoding='utf-8-sig')),args.output)
        print(json.dumps(result))
    else:
        require(args.output.suffix.lower()=='.json','새 JSON 경로 필요')
        data=inspect(args.path)
        data['sourceSha256']=hashlib.sha256(args.path.read_bytes()).hexdigest()
        with args.output.open('x',encoding='utf8') as f:
            json.dump(data,f,ensure_ascii=False,indent=2)
