"""Prioritize reviewer follow-up without predicting selection scores."""
def risks(criteria, entries, draft):
    def compact(s):
        return ''.join(s.split()) if isinstance(s,str) else ''
    if not isinstance(criteria,dict) or not criteria or any(
        not compact(k) or type(w) is not int or w<=0 for k,w in criteria.items()
    ) or not isinstance(entries,dict) or entries.keys()-criteria.keys() or not compact(draft):
        raise ValueError('배점표·검토 항목·본문 확인')
    body=compact(draft)
    rows=[]
    for name,points in criteria.items():
        entry=entries.get(name,{})
        if not isinstance(entry,dict):
            raise ValueError('검토 기록 형식 확인')
        quote=compact(entry.get('quote'))
        issue=entry.get('risk')
        action=entry.get('action')
        if not quote or quote not in body:
            state='본문 위치 확인'
        elif not compact(issue) or not compact(action):
            state='검토 미완료'
        elif entry.get('evidenceChecked') is not True or not compact(entry.get('source')):
            state='증빙 보완'
        else:
            state='대조 기록 있음'
        rows.append(dict(criterion=name,weight=points,state=state,risk=issue,action=action))
    order=['본문 위치 확인','검토 미완료','증빙 보완','대조 기록 있음']
    return sorted(rows,key=lambda r:(order.index(r['state']),-r['weight']))


if __name__=='__main__':
    import argparse
    import json
    from pathlib import Path
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('input',type=Path)
    cli.add_argument('draft',type=Path)
    args=cli.parse_args()
    data=json.loads(args.input.read_text(encoding='utf-8-sig'))
    result=risks(data['criteria'],data['entries'],args.draft.read_text(encoding='utf-8-sig'))
    print(json.dumps(result,ensure_ascii=False,indent=2))
