"""Read-only checks for structured draft excerpts and internal review notes."""
import json
import sys
from pathlib import Path


def text(value):
    return isinstance(value, str) and bool(value.strip())


def compact(value):
    return "".join(value.split()) if text(value) else ""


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
        if not text(where) or not text(old) or not text(before.get(where)) or compact(old) not in compact(before[where]):
            state = "원문 위치 확인"
        elif not text(new) or not text(after.get(where)) or compact(new) not in compact(after[where]):
            state = "수정문 확인"
        elif compact(old) == compact(new) or any(compact(old) in compact(part).replace(compact(new), "|") for part in after.values()):
            state = "이전 표현 잔존"
        elif not text(issue.get("basis")) or issue.get("verified") is not True:
            state = "근거 재확인"
        else:
            state = "수정 대조 완료"
        rows.append(dict(id=key, where=where, state=state))
    return rows


WEIGHTS = {"공고 대응":15, "양식":10, "논리":20, "기업 맞춤":15, "사실과 근거":15,
           "실행 가능성":10, "가독성":10, "시각자료":5}


def quality(items):
    earned = covered = 0
    excluded = []
    factors = {"충족":1, "일부":0.5, "미충족":0}
    for key, weight in WEIGHTS.items():
        entry = items.get(key, {})
        state = entry.get("state")
        if state not in factors or not text(entry.get("basis")):
            excluded.append(key)
            continue
        earned += weight * factors[state]
        covered += weight
    return dict(earned=earned if covered else None, covered=covered, excluded=excluded)


def review(data):
    rows = check_issues(data)
    checked = {r["id"] for r in rows if r["state"] == "수정 대조 완료"}
    rules = []
    for entry in data.get("feedback", []):
        if (entry.get("id") in checked and entry.get("approved") is True
                and text(data.get("scope")) and entry.get("scope") == data["scope"]
                and entry.get("category") in ("문체", "구성", "검토")
                and entry.get("superseded", False) is False and text(entry.get("rule"))):
            rules.append({"id":entry["id"], "rule":entry["rule"]})
    return {"issues": rows, "candidates": rules, "quality": quality(data.get("ratings", {})),
            "critical": data.get("critical", [])}


if __name__ == "__main__":
    report = review(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig")))
    print(json.dumps(report, ensure_ascii=False, indent=2))
