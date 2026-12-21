"""Explicitly selected PDF raster figures only. No automatic disclosure or upload."""
import argparse
from pathlib import Path
import pymupdf as pdf


def extract(source, page_number, ordinal, output):
    with pdf.open(source) as doc:
        if not 1 <= page_number <= len(doc):
            raise ValueError('쪽 번호 확인')
        pics=doc[page_number-1].get_image_info(xrefs=True)
        if not 1 <= ordinal <= len(pics):
            raise ValueError('그림 번호 확인')
        item=pics[ordinal-1]
        ref=item['xref']
        if not ref:
            raise ValueError('인라인 또는 미식별 그림')
        image=doc.extract_image(ref)
        if not image or image.get('smask') or image['ext'] not in ('jpeg','png'):
            raise ValueError('원본 레이어와 형식 확인 필요')
        if output.suffix.lower().lstrip('.').replace('jpg','jpeg')!=image['ext']:
            raise ValueError('원본 확장자 사용: '+image['ext'])
        with output.open('xb') as f:
            f.write(image['image'])
        return list(item['bbox'])


def place(template, image, page_number, coords, output):
    if not all(p.suffix.lower()=='.pdf' for p in (template,output)):
        raise ValueError('PDF 사본만 지원')
    if image.suffix.lower() not in ('.png','.jpg','.jpeg'):
        raise ValueError('PNG/JPEG만 지원')
    with pdf.open(template) as doc:
        if not 1 <= page_number <= len(doc) or doc.get_sigflags()>0:
            raise ValueError('페이지 또는 서명 확인')
        page=doc[page_number-1]
        rect=pdf.Rect(coords)
        if page.rotation or rect.is_empty or not page.rect.contains(rect):
            raise ValueError('배치 영역 확인')
        occupied=[pdf.Rect(b[:4]) for b in page.get_text('blocks')]
        occupied.extend(pdf.Rect(i['bbox']) for i in page.get_image_info())
        occupied.extend(d['rect'] for d in page.get_drawings())
        occupied.extend(a.rect for a in page.annots())
        occupied.extend(w.rect for w in page.widgets())
        occupied.extend(a['from'] for a in page.get_links())
        if any(rect.intersects(r) for r in occupied):
            raise ValueError('기존 내용과 겹치므로 다른 영역 지정')
        count=len(page.get_image_info())
        page.insert_image(rect,stream=image.read_bytes(),keep_proportion=True)
        result=doc.tobytes()
    with pdf.open(stream=result,filetype='pdf') as check:
        figures=check[page_number-1].get_image_info()
        if len(figures)!=count+1 or not (rect+(-1,-1,1,1)).contains(pdf.Rect(figures[-1]['bbox'])):
            raise ValueError('삽입 위치 재확인 필요')
    with output.open('xb') as f:
        f.write(result)
    return list(figures[-1]['bbox'])


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('page',type=int)
    p.add_argument('output',type=Path)
    mode=p.add_mutually_exclusive_group(required=True)
    mode.add_argument('--extract',type=int)
    mode.add_argument('--place',type=Path)
    p.add_argument('--box',nargs=4,type=float)
    args=p.parse_args()
    if args.extract is not None:
        print(extract(args.source,args.page,args.extract,args.output))
    elif args.box:
        print(place(args.source,args.place,args.page,args.box,args.output))
    else:
        p.error('--box required')
