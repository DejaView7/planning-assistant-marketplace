"""Offline checks for a curated set of images. Never edits the originals."""
import argparse
import hashlib
import html
import json
from pathlib import Path
import warnings

from PIL import Image, UnidentifiedImageError


def inspect_image(root, name):
    if not isinstance(name, str) or not name or ':' in name or Path(name).anchor:
        raise ValueError('원본 상대 경로 확인')
    path = (root / name).resolve(strict=True)
    if not path.is_relative_to(root) or not path.is_file():
        raise ValueError('지정 폴더 밖의 원본')
    formats = {'.jpg': 'JPEG', '.jpeg': 'JPEG', '.png': 'PNG', '.webp': 'WEBP'}
    if path.suffix.lower() not in formats:
        raise ValueError('지원하지 않는 파일 형식')
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(path) as im:
            if im.format != formats[path.suffix.lower()] or getattr(im, 'n_frames', 1) != 1:
                raise ValueError('정지 이미지와 확장자 확인')
            if im.width * im.height > 40000000:
                raise ValueError('대형 원본 별도 확인')
            im.load()
            w, h = im.size
            if im.getexif().get(274) in (5, 6, 7, 8):
                w, h = h, w
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    return path, w, h, digest


def evaluate(manifest):
    manifest = Path(manifest).resolve(strict=True)
    data = json.loads(manifest.read_text(encoding='utf-8-sig'))
    product = data['product']
    if not isinstance(product, str) or not product.strip():
        raise ValueError('제품과 버전을 지정하세요.')
    seen, rows = set(), []
    kinds = {'제품 사진', '설치 사진', '화면', '구성도', '개념도'}
    for index, item in enumerate(data['images'], 1):
        hold = []
        row = dict(index=index, hold=hold)
        for key in ['section', 'source', 'caption', 'date']:
            if not isinstance(item.get(key), str) or not item[key].strip():
                hold.append(key)
        for key in ['authorized', 'reuse', 'privacy', 'inspected']:
            if item.get(key) is not True:
                hold.append(key)
        if product != item.get('product'):
            hold.append('제품 또는 버전')
        if item.get('kind') not in kinds or item.get('kind') != item.get('required'):
            hold.append('요구 이미지 유형')
        if hold:
            rows.append(row)
            continue
        try:
            path, w, h, digest = inspect_image(manifest.parent, item.get('file'))
        except (OSError, ValueError, UnidentifiedImageError, Image.DecompressionBombError,
                Image.DecompressionBombWarning, SyntaxError):
            hold.append('원본 읽기 또는 경로 확인')
        else:
            if digest in seen:
                hold.append('동일 파일 중복')
            else:
                seen.add(digest)
                row.update(uri=path.as_uri(), width=w, height=h, digest=digest,
                           **{k:item[k] for k in ('section','source','caption','date','kind')})
        rows.append(row)
    return rows


def render(rows):
    out = ['<!doctype html><html lang="ko"><meta charset="utf-8">',
           '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file:; style-src \'unsafe-inline\'">',
           '<title>자비스 이미지 검토</title><style>body{max-width:960px;margin:3em auto;font:16px/1.6 sans-serif;color:#16324b}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px}article{padding:18px;background:#eef5f6;break-inside:avoid}img{width:100%;height:240px;object-fit:contain;background:white}h2{font-size:18px}p{overflow-wrap:anywhere}</style>',
           '<h1>이미지 삽입 후보 검토</h1><p>원본 경로를 참조하는 내부용 미리보기입니다. 문서 삽입과 최종 배치는 별도로 확인하세요.</p><main>']
    for r in rows:
        out.append('<article><b>자료 %d</b>' % r['index'])
        if r['hold']:
            out.append('<p>보류 · '+html.escape(', '.join(r['hold']))+'</p>')
        else:
            safe = {k:html.escape(str(v)) for k,v in r.items()}
            out.append(('<h2>{section} · {kind}</h2><img alt="{caption}" src="{uri}">'
                        '<p>{caption}</p><small>{width} × {height} px</small>'
                        '<p>{source} · {date}</p>').format(**safe))
        out.append('</article>')
    return ''.join(out)+'</main></html>'


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('manifest',type=Path)
    parser.add_argument('output',type=Path)
    args = parser.parse_args()
    rows = evaluate(args.manifest)
    if args.output.suffix.lower() != '.html':
        parser.error('새 HTML 경로를 지정하세요.')
    with args.output.open('x',encoding='utf-8') as f:
        f.write(render(rows))
    print(json.dumps({'candidates':sum(not r['hold'] for r in rows),'total':len(rows)}))
