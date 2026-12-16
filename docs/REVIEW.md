# 사업계획서 근거와 수치 검토

## 직원용 요청 예시

> 지정 폴더 안에서 이 공고와 제품에 맞는 자료를 선별해 주세요. 사업 기본정보표를 만든 뒤 요약·추진계획·예산표에서 다른 값과 근거가 부족한 부분을 정리해 주세요. 모집 인원과 설치 가구처럼 기준이 다른 수치는 분리해 주세요.

[사업 기본정보표 CSV](../examples/company/project-baseline.csv)는 선택 양식입니다. 출처와 위치를 채우고, 계획한 값과 증빙으로 확인한 실적을 구분하세요. 실제 사내 자료는 저장소 밖에 보관하세요.

[근거 선별 기준](../plugins/planning-assistant/skills/planning-assistant-workflow/references/company-evidence.md)과 [사업 기본정보표 대조 지침](../plugins/planning-assistant/skills/planning-assistant-workflow/references/research-form-review.md)은 플러그인에 포함됩니다. 검색과 파일 읽기는 현재 AI 앱의 도구를 사용합니다.

## 선택형 개발 검증 도구

저장소 루트에서 다음 명령으로 [가상 입력](../examples/company/review.json)을 확인할 수 있습니다.

~~~sh
node tools/review.mjs examples/company/review.json
node --test tests/company.test.mjs tests/review.test.mjs
~~~

이 도구는 입력한 구조화 자료만 검사합니다. 자체적으로 Drive에 접속하거나 PDF에서 문장을 추출하지 않습니다. 검토 결과는 표준 출력으로 표시합니다. 결과에 문제가 있어도 입력 파일은 그대로 둡니다.

- candidates에는 같은 주장의 후보들을 넣습니다. id는 자료 식별자, location은 근거 위치입니다. authorized(권한과 지정 폴더), read(원문 열람), entity(기업), scope(대상과 범위), valid(유효성), consistent(상충 해소)가 모두 true인 자료만 순위를 매깁니다. levels는 공고 관련성·제품 일치·신뢰성·최신성·유사 사업 순서로 0, 1, 2를 입력합니다. 가중치는 각각 30, 25, 20, 15, 10입니다. 순위는 원문을 판단한 사람이 제공한 값에 따라 달라집니다.
- baseline은 항목별 value(표기와 단위를 포함한 문자열), source(출처), status(확정·제안·미정)를 담습니다. sections에는 위치별 where와 항목별 values를 넣습니다. 같은 범위에만 같은 항목명을 씁니다. 날짜 표기나 기관 약칭은 미리 통일하세요.
- budgetParts 기본값은 지원금과 자부담입니다. 다른 재원이 있으면 해당 항목명을 배열에 함께 넣으세요. 원 단위 정수로 환산할 수 없거나 내역이 빠지면 확인 대상으로 표시합니다.
- 가상 사례에서 만료 문서는 보류됩니다. 기준 500가구와 다른 300가구·400가구, 자부담 차이와 재원 합계 차이 등 4건이 검출됩니다.

## 비교 범위

TXT·MD 근거 등록 시 해당 줄에서 숫자 일부와 부호·단위 누락을 검사합니다. 문맥과 실제 사실은 원문에서 따로 확인합니다. 원·천원·만원·십만원·백만원·천만원·억원·조원 단일 금액과 소수 표기를 비교합니다. 복합 금액은 단일 단위로 정리한 뒤 대조하세요. 자료함 항목명은 공백과 끝의 납품·납품 건수를 통일합니다. 기간과 제품이 다르면 다른 항목으로 유지하세요. PDF와 한글은 자동 수치 추출 범위에 포함되지 않습니다.
