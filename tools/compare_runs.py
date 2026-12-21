"""Compare human-checked fields from repeated drafts against a fixed reference."""
import argparse
import hashlib
import unicodedata
import json
from pathlib import Path


def compare(expected, runs):
    if not isinstance(expected,dict) or not expected or len(runs)<2:
        raise ValueError('기준 항목과 두 개 이상의 결과 필요')
    if not all(isinstance(record,dict) for record in runs):
        raise ValueError('각 결과는 항목별 JSON 객체여야 합니다.')
    results=[]
    for key, target in expected.items():
        if not isinstance(target,str) or not target.strip():
            raise ValueError('기준값은 비어 있지 않은 문자열이어야 합니다.')
        values=[r.get(key) for r in runs]
        missing=[n for n,v in enumerate(values,1) if not isinstance(v,str) or not v.strip()]
        wrong=[n for n,v in enumerate(values,1) if n not in missing and v.strip()!=target.strip()]
        results.append(dict(field=key,missing=missing,mismatch=wrong,
                            consistent=not missing and len({v.strip() for v in values})==1,
                            correct=not missing and not wrong))
    return dict(runs=len(runs),fields=results,allCorrect=all(r['correct'] for r in results))


def review_drafts(paths, sessions, rubric):
    if not sessions or len(paths)!=len(sessions):
        raise ValueError('초안과 작성 회차 수 확인')
    if not isinstance(rubric,dict) or not rubric:
        raise ValueError('심사항목별 회차 근거 필요')
    texts = []
    for path, meta in zip(paths,sessions):
        if path.suffix.lower() not in ('.txt','.md'):
            raise ValueError('텍스트 초안만 지원')
        raw=path.read_bytes()
        if hashlib.sha256(raw).hexdigest()!=meta['draft']:
            raise ValueError('초안 변경 또는 회차 순서 확인')
        text=''.join(unicodedata.normalize('NFC',raw.decode('utf-8-sig')).split())
        if not text or text in texts:
            raise ValueError('빈 문서 또는 본문 중복')
        texts.append(text)
    results=[]
    for criterion,rows in rubric.items():
        if not criterion.strip() or not isinstance(rows,list) or len(rows)!=len(texts):
            raise ValueError('심사항목과 회차별 근거 수 확인')
        for i,(row,body) in enumerate(zip(rows,texts),1):
            if not isinstance(row,dict):
                raise ValueError('평가 메모 형식 확인')
            quote=row.get('quote')
            excerpt=''.join(unicodedata.normalize('NFC',quote).split()) if isinstance(quote,str) else ''
            note=row.get('note')
            found=bool(excerpt and excerpt in body)
            results.append(dict(criterion=criterion,run=i,found=found,
                                documented=found and isinstance(note,str) and bool(note.strip())))
    return results


def report(data, drafts=None):
    result = compare(data['expected'], data['runs'])
    meta = data.get('sessions')
    if meta is not None:
        if (not isinstance(meta, list) or len(meta) != result['runs']
                or any(not isinstance(m, dict) for m in meta)):
            raise ValueError('회차별 작성 정보 확인')
        for key in ('session', 'draft', 'reference'):
            values = [m.get(key) for m in meta]
            if any(not isinstance(v, str) or not v.strip() for v in values):
                raise ValueError('작성 회차·초안·원문 식별자 필요')
            unique = {v.strip() for v in values}
            if len(unique) != (1 if key=='reference' else len(meta)):
                raise ValueError('동일 원문과 서로 다른 작성 회차·초안 필요')
    if drafts is not None:
        result['reviewEvidence']=review_drafts(drafts,meta,data.get('rubric'))
    errors=sum(len(f['missing'])+len(f['mismatch']) for f in result['fields'])
    total=result['runs']*len(result['fields'])
    result['fixedChecks']={'matched':total-errors,'total':total}
    result['sessionLabelsChecked'] = meta is not None
    result['perRun'] = [
        dict(run=i, total=len(result['fields']),
             missing=[f['field'] for f in result['fields'] if i in f['missing']],
             mismatch=[f['field'] for f in result['fields'] if i in f['mismatch']])
        for i in range(1, result['runs']+1)]
    return result


def benchmark(previous, current):
    old, new = report(previous), report(current)
    if previous['expected'] != current['expected'] or old['runs'] != new['runs']:
        raise ValueError('동일한 기준과 회차 수 필요')
    if not old['sessionLabelsChecked'] or not new['sessionLabelsChecked']:
        raise ValueError('두 버전의 작성 정보 필요')
    sessions = previous['sessions'] + current['sessions']
    for field in ('reference', 'draft', 'session'):
        ids = {r[field].strip() for r in sessions}
        if len(ids) != (1 if field=='reference' else len(sessions)):
            raise ValueError('입력 묶음 불일치 또는 회차·초안 재사용')
    changes=[]
    for a,b in zip(old['fields'],new['fields']):
        def counts(row):
            return dict(missing=len(row['missing']), mismatch=len(row['mismatch']))
        x,y=counts(a),counts(b)
        if x!=y:
            changes.append(dict(field=a['field'],before=x,after=y))
    delta=new['fixedChecks']['matched']-old['fixedChecks']['matched']
    return dict(before=old['fixedChecks'], after=new['fixedChecks'], changes=changes,
                percentagePoints=round(100*delta/new['fixedChecks']['total'],2))


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('input',type=Path)
    cli.add_argument('--drafts',type=Path,nargs='+')
    cli.add_argument('--previous',type=Path)
    args=cli.parse_args()
    data=json.loads(args.input.read_text(encoding='utf-8-sig'))
    result=report(data,args.drafts)
    if args.previous:
        previous=json.loads(args.previous.read_text(encoding='utf-8-sig'))
        result['benchmark']=benchmark(previous,data)
    print(json.dumps(result,indent=2,ensure_ascii=False))
