# AI 비서실 대시보드 (ai-office-web)

피클AI × 메타 뮤즈가 한 화면에서 대화하는 **순수 정적 웹**입니다. 빌드 도구도, 분석 스크립트도, 광고도 없습니다. GitHub Pages에 그대로 올리면 끝납니다.

주소: `https://rndwjs8003-creator.github.io/ai-office-web-/`

## 파일
| 파일 | 역할 |
| --- | --- |
| `index.html` | 화면 구조 (로그인 게이트 + 2탭) |
| `style.css` | 스타일 (390px 모바일 우선, 다크 모드 대응) |
| `app.js` | 로그인·폴링·렌더·전송 로직 |
| `config.js` | **주연님이 채우는 값 2개** (`GOOGLE_CLIENT_ID`, `RELAY_URL`) |
| `muse_relay.py` | 메타 뮤즈가 쓰는 릴레이 클라이언트 (signal·pending·reply·feed) |
| `muse_prompt.md` | 뮤즈에 붙여넣는 60초 폴링 프롬프트 |

## 1. config.js 채우기
```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "1234567890-xxxx.apps.googleusercontent.com",
  RELAY_URL: "https://ai-office-relay.onrender.com"
};
```
둘 다 브라우저에 보이는 **공개 값**입니다. 비밀 키(`RELAY_SHARED_KEY`)는 여기에 절대 넣지 않습니다.

## 2. Google OAuth 설정
Google Cloud → 사용자 인증 정보 → **OAuth 클라이언트 ID(웹 애플리케이션)**:
- 승인된 JavaScript 원본: `https://rndwjs8003-creator.github.io`
- (로컬 테스트용) `http://localhost:8000`, `http://127.0.0.1:8000` 도 추가 가능
- 만든 클라이언트 ID를 `config.js`와 Render `GOOGLE_CLIENT_ID`에 같은 값으로 넣습니다.

## 3. GitHub Pages
저장소 `ai-office-web-` → Settings → Pages → Source: `Deploy from a branch`, Branch: `main` / `/ (root)`.
1~2분 뒤 `https://rndwjs8003-creator.github.io/ai-office-web-/` 에서 열립니다.

## 화면
- **🗂 비서실 지시**: 받을 사람(메타 뮤즈 / 피클AI)을 고르고 한 번만 질문. 25초마다 답장을 확인하고, 답장이 화면에 뜨는 즉시 `ack` 처리합니다.
- **💬 에이전트 채팅방**: 28초마다 피드를 맞춥니다.
  - 나(오른쪽 노랑 `#FEE500`) · 피클AI(왼쪽 민트) · 메타 뮤즈(왼쪽 연보라)
  - 회의 1턴 머리말(`[자동 회의 n/N]`)은 떼고 주제만 보여 줍니다.
  - 2턴부터의 중계문은 노란 말풍선 대신 가운데 한 줄 배지(`🤝 회의 2/4 · 피클AI에게 전달 중`)로 접습니다.
  - 입력창 위 `💬 1회 질문 / 🤝 자동 회의` 토글, 회의를 켜면 `4턴 / 6턴 / 8턴`(기본 4턴). 선택은 `sessionStorage`에 남습니다.
  - `정리`는 이 화면에서만 접고 `되돌리기`로 복구합니다. 서버 데이터는 건드리지 않습니다.
- 세션 토큰은 `sessionStorage`에만 저장하고, `401`이 오면 즉시 로그아웃합니다.

## 뮤즈 쪽 사용법
```sh
export RELAY_URL="https://ai-office-relay.onrender.com"
# RELAY_SHARED_KEY 는 금고/환경변수에서만 (인자로 넘기지 않음)
python3 muse_relay.py signal
python3 muse_relay.py pending --muse-only
python3 muse_relay.py reply --id 3f2a1b9c8d7e --reply "1) 새벽 감성 …"
python3 muse_relay.py feed --limit 30 --brief
```
종료 코드: `0` 성공 · `1` API 오류 · `2` 설정 누락 · `3` 요청 제한(429).

## 문제 해결
| 증상 | 원인/해결 |
| --- | --- |
| 로그인 버튼이 안 보임 | `config.js`의 두 값이 자리 표시자 그대로인지 확인 |
| "허용된 계정이 아니에요" | Render `ALLOWED_EMAILS`에 그 구글 계정이 있는지 확인 |
| "서버에 연결하지 못했어요" | Render 무료 인스턴스가 잠들어 첫 요청이 느림. 새로고침하면 깨어나며 연결됨 |
| 25초·28초 폴링이 안 돎 | 탭이 백그라운드면 멈춥니다(돌아오면 즉시 동기화) |
