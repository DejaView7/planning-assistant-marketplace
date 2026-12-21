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


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('input',type=Path)
    args=cli.parse_args()
    data=json.loads(args.input.read_text(encoding='utf-8-sig'))
    print(json.dumps(compare(data['expected'],data['runs']),indent=2,ensure_ascii=False))
