"""Insert one approved PNG into an explicitly matched HWPX placeholder."""
import argparse
import hashlib
import tempfile
from urllib.parse import urlparse
from urllib.request import url2pathname
import io
import zipfile
from pathlib import Path

from lxml import etree as et
from PIL import Image, ImageOps

if __package__:
    from .visuals import evaluate
    from .plan_files import hwpx, value, require, LIMIT
else:
    from visuals import evaluate
    from plan_files import hwpx, value, require, LIMIT

CORE = 'http://www.hancom.co.kr/hwpml/2011/core'
HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph'
PACKAGE = 'Contents/content.hpf'


def picture(run, item, uid, layer, w, h, caption):
    def add(parent, tag, ns=HP, **attrs):
        return et.SubElement(parent, et.QName(ns, tag), {k:str(v) for k,v in attrs.items()})

    pic = add(run, 'pic', id=uid, zOrder=layer, numberingType='PICTURE',
              textWrap='TOP_AND_BOTTOM', textFlow='BOTH_SIDES', lock=0, dropcapstyle='None',
              href='', groupLevel=0, instid=uid-1000000000, reverse=0)
    add(pic, 'offset', x=0, y=0)
    add(pic, 'orgSz', width=w, height=h)
    add(pic, 'curSz', width=0, height=0)
    add(pic, 'flip', horizontal=0, vertical=0)
    add(pic, 'rotationInfo', angle=0, centerX=w//2, centerY=h//2, rotateimage=1)
    transform = add(pic, 'renderingInfo')
    for tag in ('transMatrix','scaMatrix','rotMatrix'):
        add(transform, tag, CORE, e1=1, e2=0, e3=0, e4=0, e5=1, e6=0)
    rect = add(pic, 'imgRect')
    for i,(x,y) in enumerate([(0,0),(w,0),(w,h),(0,h)]):
        add(rect, 'pt'+str(i), CORE, x=x, y=y)
    for tag in ('imgClip','inMargin'):
        add(pic, tag, left=0, right=0, top=0, bottom=0)
    add(pic, 'img', CORE, binaryItemIDRef=item, bright=0, contrast=0, effect='REAL_PIC', alpha=0)
    add(pic, 'effects')
    add(pic, 'sz', width=w, widthRelTo='ABSOLUTE', height=h, heightRelTo='ABSOLUTE', protect=0)
    add(pic, 'pos', treatAsChar=1, affectLSpacing=0, flowWithText=1, allowOverlap=0,
        holdAnchorAndSO=0, vertRelTo='PARA', horzRelTo='COLUMN', vertAlign='TOP',
        horzAlign='CENTER', vertOffset=0, horzOffset=0)
    add(pic, 'outMargin', left=0, right=0, top=0, bottom=0)
    add(pic, 'shapeComment').text = caption


def place(src, image, output, key, expected, caption):
    require(src.suffix.lower()==output.suffix.lower()=='.hwpx', 'HWPX 사본 필요')
    require(image.stat().st_size <= LIMIT and caption.strip(), '그림 크기 또는 설명 확인')
    png = image.read_bytes()
    with Image.open(io.BytesIO(png), formats=['PNG']) as im:
        require(im.width*im.height <= 16000000 and im.n_frames==1, '단일 PNG 크기 확인')
        iw,ih = im.size
        im.verify()
    with Image.open(io.BytesIO(png)) as im:
        im.load()
    archive,roots,cells,_ = hwpx(src.read_bytes())
    paths = {n.lower() for n in archive.namelist()}
    require(not any('signature' in n for n in paths), '서명 문서 수정 불가')
    require(key in cells and expected.strip(), '그림 자리와 원문 필요')
    name,c = cells[key]
    require(c.get('protect','0')=='0' and value(c)==expected, '보호 셀 또는 원문 불일치')
    before = {k:value(v) for k,(_,v) in cells.items()}
    lists = c.findall('{*}subList')
    require(len(lists)==1 and len(lists[0]), '문단 확인 필요')
    sub = lists[0]
    for para in sub:
        require(para.tag==f'{{{HP}}}p' and para.find('{*}run') is not None, '문단 구조 확인')
        for run in para:
            if run.tag==f'{{{HP}}}linesegarray':
                continue
            require(run.tag==f'{{{HP}}}run' and all(t.tag==f'{{{HP}}}t' and not len(t) for t in run),
                    '다른 개체가 있는 셀')
    size,margin = c.find('{*}cellSz'),c.find('{*}cellMargin')
    require(size is not None and margin is not None, '셀 크기 확인 필요')
    def room(axis, a, b):
        return int(size.get(axis))-int(margin.get(a))-int(margin.get(b))-1800
    scale = min(room('width','left','right')/iw, room('height','top','bottom')/ih)
    w,h = int(iw*scale),int(ih*scale)
    require(min(w,h)>0, '그림 공간 부족')

    package = et.fromstring(archive.read(PACKAGE), et.XMLParser(resolve_entities=False,no_network=True))
    require(not package.getroottree().docinfo.doctype, 'DTD 미지원')
    manifest = package.find('{*}manifest')
    require(manifest is not None, 'manifest 없음')
    ids = {x.get('id','').lower() for x in manifest}
    paths.update(x.get('href','').lower() for x in manifest)
    index = 1
    while f'image{index}' in ids or f'bindata/image{index}.png' in paths:
        index += 1
    item = f'image{index}'
    href = f'BinData/{item}.png'
    et.SubElement(manifest, et.QName(et.QName(manifest).namespace,'item'),
                  {'id':item,'href':href,'media-type':'image/png','isEmbeded':'1'})
    used = set()
    layer = 0
    for root in roots.values():
        for node in root.iter():
            used.update((node.get('id'),node.get('instid')))
            layer = max(layer,int(node.get('zOrder','-1'))+1)
    uid = 1250000001
    while str(uid) in used or str(uid-1000000000) in used:
        uid += 1
    para = sub[0]
    run = para.find('{*}run')
    del sub[1:]
    para[:] = [run]
    del run[:]
    picture(run,item,uid,layer,w,h,caption)
    edits = {name:roots[name],PACKAGE:package}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf,'w') as out:
        for info in archive.infolist():
            n = info.filename
            out.writestr(info,et.tostring(edits[n],encoding='UTF-8',xml_declaration=True)
                         if n in edits else archive.read(n))
        out.writestr(href,png)
    check,_,after,_ = hwpx(buf.getvalue())
    before[key] = ''
    require(before=={k:value(v) for k,(_,v) in after.items()}, '다른 셀 변경')
    ref = after[key][1].find('.//{*}img')
    require(ref.get('binaryItemIDRef')==item and check.read(href)==png, '그림 검증 실패')
    with output.open('xb') as stream:
        stream.write(buf.getvalue())
    return dict(cell=key, compared=len(after), layoutVerified=False)


def place_reviewed(src, manifest, output, section, kind, key, expected):
    candidates = [row for row in evaluate(manifest) if not row['hold']
                  and row['section']==section and row['kind']==kind]
    require(len(candidates)==1, '해당 위치와 종류에 승인된 그림 한 개 필요')
    row = candidates[0]
    uri = urlparse(row['uri'])
    require(uri.scheme=='file' and not uri.netloc, '로컬 파일만 지원')
    raw = Path(url2pathname(uri.path)).read_bytes()
    require(hashlib.sha256(raw).hexdigest()==row['digest'], '그림 변경')
    with tempfile.TemporaryDirectory() as folder:
        image = Path(folder)/'copy.png'
        with Image.open(io.BytesIO(raw)) as im:
            require(im.width*im.height<=16000000, '원본 크기 확인')
            clean = ImageOps.exif_transpose(im).convert('RGBA')
            clean.info.clear()
            clean.save(image)
        return place(src, image, output, key, expected, row['caption'])


if __name__=='__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    for arg in ('source','image','output'):
        cli.add_argument(arg,type=Path)
    cli.add_argument('--section')
    cli.add_argument('--kind')
    cli.add_argument('--caption')
    for arg in ('cell','expected'):
        cli.add_argument('--'+arg,required=True)
    a = cli.parse_args()
    if a.section and a.kind and not a.caption:
        print(place_reviewed(a.source,a.image,a.output,a.section,a.kind,a.cell,a.expected))
    elif a.caption and not (a.section or a.kind):
        print(place(a.source,a.image,a.output,a.cell,a.expected,a.caption))
    else:
        cli.error('그림 목록은 --section 및 --kind, 직접 지정은 --caption 사용')
