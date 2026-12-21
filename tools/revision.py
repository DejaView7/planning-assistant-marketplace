"""Read-only checks for structured draft excerpts and internal review notes."""
import json
import sys
from pathlib import Path


def text(value):
    return isinstance(value, str) and bool(value.strip())


def check_issues(data):
    before, after = data["before"], data["after"]
    rows = []
    seen = set()
    for issue in data["issues"]:
        key = issue["id"]
        if not text(key) or key in seen:
            raise ValueError("지적 사항 ID 중복 또는 누락")
        seen.add(key)
        where = issue["where"]
        old, new = issue["old"], issue.get("new")
        if not text(where) or not text(old) or not text(before.get(where)) or old not in before[where]:
            state = "원문 위치 확인"
        elif not text(new) or not text(after.get(where)) or new not in after[where]:
            state = "수정문 확인"
        elif old == new or any(old in part.replace(new, "") for part in after.values()):
            state = "이전 표현 잔존"
        elif not text(issue.get("basis")) or issue.get("verified") is not True:
            state = "근거 재확인"
        else:
            state = "수정 대조 완료"
        rows.append(dict(id=key, where=where, state=state))
    return rows


def review(data):
    return {"issues": check_issues(data)}


if __name__ == "__main__":
    report = review(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig")))
    print(json.dumps(report, ensure_ascii=False, indent=2))
