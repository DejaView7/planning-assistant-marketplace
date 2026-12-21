"""Compare human-checked fields from repeated drafts against a fixed reference."""
import argparse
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


def report(data):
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
    result['sessionLabelsChecked'] = meta is not None
    result['perRun'] = [
        dict(run=i, total=len(result['fields']),
             missing=[f['field'] for f in result['fields'] if i in f['missing']],
             mismatch=[f['field'] for f in result['fields'] if i in f['mismatch']])
        for i in range(1, result['runs']+1)]
    return result


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('input',type=Path)
    args=cli.parse_args()
    data=json.loads(args.input.read_text(encoding='utf-8-sig'))
    print(json.dumps(report(data),indent=2,ensure_ascii=False))
