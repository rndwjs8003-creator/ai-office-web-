# 세일레이더 (Sale Radar) — 자동 업데이트용 세일 일정 데이터

앱인토스 미니앱 **세일레이더**가 시작할 때 불러오는 공개 데이터입니다.
앱을 다시 심사·배포하지 않고도 이 파일만 고쳐서 세일 날짜·이름을 바꿀 수 있습니다.

- raw 주소: `https://raw.githubusercontent.com/rndwjs8003-creator/ai-office-web-/sale-radar-data/sales.json`
- `main` 브랜치는 AI 비서실 대시보드 사이트라 이 데이터는 `sale-radar-data` 브랜치에만 둡니다.
- 이 저장소에 전용 레포를 새로 만들 권한이 없어 기존 공개 저장소(`ai-office-web-`)의 별도 브랜치를 빌려 씁니다.

## 고치는 법

`sales.json` 을 GitHub 웹에서 열어 연필(Edit) 아이콘 → 고치기 → Commit changes.

| 키 | 뜻 |
| --- | --- |
| `updatedAt` | 일정 기준일 `YYYY-MM-DD`. 앱 화면 상단·하단에 표시됩니다. |
| `events[]` | 세일 회차. `id`(고유), `b`(브랜드 id), `t`(이름), `k`(`reg` 매월 정기 / `sea` 예상 시즌), `disc`(할인폭 한 줄), `note`, `tip`, `occ` |
| `occ[]` | `["YYYY-MM-DD", "YYYY-MM-DD"]` 또는 브랜드가 실제로 알린 날짜면 `["시작", "끝", "a"]` (셋째 값 `"a"` = 확정 표기) |
| `brands[]` | 브랜드 목록(선택 — 있으면 앱 내장 목록을 대체). `id, n(이름), c(beauty·fashion·life), e(이모지), lab, cyc(주기 문구), tip` |
| `tips[]` | 오픈 시간·꿀팁(선택 — 있으면 대체). `b, time, h, d` |

- `events` 의 `b` 는 `brands` 에 있는 `id` 여야 합니다.
- 형식이 하나라도 틀리면 앱은 이 파일을 무시하고 **앱 안에 들어 있는 기본 일정**을 그대로 보여 줍니다(빈 화면 없음).
- 바꾸는 즉시 반영됩니다(수 초~수 분 캐시). 앱은 3초 안에 응답이 없으면 기본 일정으로 넘어갑니다.
- 기준 데이터는 `work/toss-sale-calendar/data/sales.json` 과 같습니다.
