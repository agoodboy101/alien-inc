# GenRank API 메모 (우리 게임에서 쓰는 것만)

정식 문서: https://www.genrank.com/data/api (원문 전체는 `docs/genrank-api.md`에 직접 받아 넣기)

## 기본
- 주소: `https://www.genrank.com/api/v2` + 경로, 전부 GET
- 인증: 헤더 `Authorization: Bearer grk_...` (키는 genrank.com/api-key 에서 무료 발급)
- 브라우저에서 직접 호출 불가 (CORS 없음) → 반드시 서버(`api/genrank.js`)에서 호출
- `language=ko` 필수 (한국어 인덱스)
- 제한: 공모전 참가 키는 분당 30·하루 1,000·월 10,000 (2027-01-19까지. 일요일과 1/20 이후는 기본 분당 10·하루 100·월 1,000, docs/contest-rules.md 6장) → 서버에서 6시간 캐시 중. 남은 수는 응답 헤더 X-Quota-Remaining(KST 하루)·X-Quota-Month-Remaining(KST 월)
- 한국 인덱스는 주 단위, 주는 일요일 00:00(KST) 시작, 날짜 형식 `YYYY-MM-DD`
- 점수(score)는 같은 카테고리·같은 주 안에서만 비교 가능
- 출처 표기: "Source: GenRank.com" (게임에선 "출처: GenRank.com"), 데이터 변형해서 GenRank 결과인 척 금지

## 게임에서 쓰는 곳

| 게임 요소 | 경로 | 주요 파라미터 |
| --- | --- | --- |
| 시장 찾기 | `/categories` | `q`(검색어), `limit` |
| 주가 + 턴 정산 + 차트 | `/categories/{key}/history` | `weeks`, `top` |
| 도청: AI별 차이 | `/questions/{slug}/history` | `weeks` |
| 도청: 지구 신문 해독 | `/questions/{slug}/results` | `week` |

## AI별 추천 차이 (2026-12-21)
- 전체 명세: `docs/genrank-openapi.json` (https://www.genrank.com/api/v2/openapi.json, 공개)
- matrix 는 최근 4주 합계뿐이라 안 씀 → `/categories/{key}/questions`(질문 목록) + `/questions/{slug}/history?weeks=26`
- history 모양: `{ entities:[{id,name}], points:[{week_start, entity_id, model_id, mentioned, rank}] }` = 주별 × AI별 × 브랜드(질문별 상위 10)
- 시장마다 처음 열 때 1 + aiQuestions(3)번 호출, 하루 캐시. 화면엔 그 회차 주 데이터만
- 위험도 배지(2026-12-21)도 같은 데이터: 시장 탭을 열면 자동으로 불러옴 (도청을 안 열어도 시장마다 4번, 하루 캐시)

## 나중에 쓸 수 있는 것
- `/categories/{key}/graph` 같이 언급된 브랜드: **최근 4주 합계뿐, week 파라미터 없음** → 과거 회차 시즌에 쓰면 미래 정보 누설(규칙 7)이라 안 씀 (2026-12-21 명세 확인)
- `/entities/{id}/overview` 브랜드 한 개 요약
- `/models` 어떤 AI 서비스를 추적하는지

## 호출량 계산 (시장 3개 기준)
게임 시작 시: history 3회. 도청을 열 때만: 시장마다 questions 1 + AI별 3, 회차마다 신문 해독 3.
캐시 덕분에 같은 요청은 6시간 동안 GenRank로 다시 가지 않는다.

## 지구 신문 해독 (2026-12-21)
- `/questions/{slug}/results?week=` 모양: `{ week_start, responses:[{model_id, week_start, status, response_text, entities:[{id,name,rank,role}], citations:[{url,domain,title,type}]}] }`
- 질문 aiQuestions(3)개 × 그 주 AI 답변(8개) = 답변 24개. 그 브랜드를 entities 에 넣은 답변만 골라: 추천 수, 답변 속 한 문장, 그 답변들이 인용한 기사(같은 기사는 합쳐 AI 수 표시)
- 시장·회차마다 처음 열 때 질문 수만큼 호출, 하루 캐시. status 가 ok 아니거나 다른 주 답변은 안 보여줌
- AI마다 브랜드 띄어쓰기가 다름 ("동대문엽기떡볶이") → 문장 찾을 때 공백 무시

## (예전, 지금 안 씀) citations 응답 모양 (2026-12-20 실제 응답으로 확인)
`{ week_start, weeks:[가능한 주], answers:[AI별 답변 수], types:[사이트 종류별], domains:[{ domain, type, responses, questions, models, urls:[{url, title, responses}], by_model }] }`
- `limit` = 사이트 수, `urls` = 사이트당 기사 수 (게임은 limit=20, urls=5 → 기사 제목 약 70개, 호출은 1번)
- 사이트의 `responses` = 그 사이트를 인용한 AI 답변 수, 기사(urls[])의 `responses` = 그 기사를 인용한 AI 답변 수. 기사 제목이 null 인 경우도 있음
- `urls`가 빈 배열인 사이트도 있음 → 사이트 주소로 대신 표시
- `week_start`가 요청한 주와 다르면 게임에서 안 보여줌
- `weeks` 목록에 history의 모든 주가 들어 있지는 않음 (예: 2026-10-18 없음)
