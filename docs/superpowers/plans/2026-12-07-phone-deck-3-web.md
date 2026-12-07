# phone-deck 계획 3: 폰 웹앱과 PC 창

> 화면 작업이라 코드를 계획에 미리 다 적지 않고, 파일 구성과 확인 기준만 정한 뒤 바로 짠다. 순수 로직은 `node --test`로 먼저 시험한다.

**목표:** 아이폰 웹앱(중계, 와이파이 직접, 유선)과 PC 창(연결 방식, 버튼 편집)을 당토 디자인으로 만들고 Cloudflare Pages에 올린다.

**디자인 결정:** 테마색 먹(라이트 `#22272f`, 다크 `#e8eaee`), 폰은 편안 밀도, PC 창은 편안 밀도에 넓은 배치, 담백. 버튼 색은 자료 색 8가지(테마색과 따로).

## 파일

| 파일 | 맡는 일 |
|---|---|
| `web/index.html` | 폰 웹앱 껍데기 |
| `web/pc.html` | PC 창(WebView2): 연결 방식, 버튼 편집 |
| `web/css/tokens.css`, `web/css/controls.css` | 당토 토큰과 부품 (테마색만 먹으로) |
| `web/css/app.css` | 격자, 시트, 머리 막대 등 이 앱 화면 |
| `web/js/deck.js` | 설정 다루기 (순수 함수: 프로필 고르기, 버튼 찾기, 자리 바꾸기, 페이지 추가) |
| `web/js/presets.js` | 기본 설정 (기본, 파워포인트, 엑셀, 한글, 일러스트레이터, 포토샵) |
| `web/js/keys.js` | 키 이름 목록과 조합 검사 (PC `KeyNames`와 같은 목록) |
| `web/js/store.js` | localStorage (사용자 열쇠, PC 비밀 키, seq, 마지막 PC) |
| `web/js/conn.js` | 연결 (중계 wss, 직접 ws), 다시 연결 1, 2, 4초 ~ 30초 |
| `web/js/icons.js` | 선 아이콘 (lucide-static 1.88.0, ISC에서 골라 담음) |
| `web/js/view.js` | 격자 그리기, 누르기, 끌어서 자리 바꾸기 (폰과 PC 창이 같이 씀) |
| `web/js/editor.js` | 버튼 편집 시트 |
| `web/js/app.js` | 폰 화면 흐름 (짝짓기, PC 고르기, 설정) |
| `web/js/pc.js` | PC 창 흐름 (127.0.0.1 직접 연결로 편집) |
| `web/vendor/qrcode.mjs` | QR 그리기 (qrcode-generator 2.0.4, MIT) |
| `web/manifest.webmanifest`, `web/sw.js`, `web/icons/` | 홈 화면 앱 |
| `web/test/*.test.js` | deck, presets, keys, store 시험 |
| `web/dev.mjs` | 개발용 정적 서버 (`/protocol/`을 `../protocol`로) |
| `web/deploy.mjs` | `web/` + `protocol/*.js`를 `C:/Users/Public/phone-deck-web/dist`로 모아 `wrangler pages deploy` |

## 정한 것

- 연결 방식은 페이지 주소로 가른다: https면 중계, http면 직접(PC exe가 내려줌). 개발 서버에서는 `?mode=relay|direct`.
- 화면은 늘 세로 3x5, 가로 5x3 (15칸). 작은 아이폰도 칸만 작아진다(4줄 화면 없음).
- 프로필은 아래 가로 스크롤 칩 줄. 메뉴는 머리 막대 오른쪽 "편집", "설정" 아이콘(이름 함께).
- 일반 모드에서 길게 누르면 그 버튼 편집. 편집 모드에서는 누르면 편집, 끌면 자리 바꾸기, 빈칸은 새 버튼.
- 폴더 버튼은 프로필 안의 하위 페이지(`sub: true`)로 간다. 하위 페이지는 페이지 점에 안 나오고 머리 막대에 뒤로 버튼이 생긴다.
- 타이머는 폰에서만 돈다. 버튼 이름 자리에 남은 시간, 다시 누르면 멈춤.
- 복구 코드 = `userId.userKey`. 다른 폰에서 넣으면 방(설정, PC 목록)을 되찾고, PC 비밀 키는 PC마다 한 번 다시 짝지어 받는다.
- PC 창은 로컬 API 상태에 `pcSecret`을 받아 127.0.0.1 직접 연결 폰처럼 붙는다. 편집만 하고 누르기는 보내지 않는다.
- PC 창의 버튼 편집은 왼쪽 버튼 종류 목록을 빈칸으로 끌어 놓거나 눌러서 추가한다. 단축키 칸은 키를 직접 눌러 넣을 수 있다.
- 웹앱 주소는 우선 `https://phone-deck.pages.dev`. 가비아에서 `deck` CNAME을 더하면 deck.bgnl.kr로 바꾼다(Settings.WebUrl).

## 할 일

1. 로직 모듈과 시험: keys, deck, presets, store (`node --test web/test/`)
2. PC 쪽: 로컬 상태에 `pcSecret`, WebUrl 기본값
3. 공통 화면: tokens, controls, app.css, icons, view, editor
4. 폰 화면: app.js, index.html, 빈 화면(짝짓기), 연결 끊김, 오류 표시, 복구 코드
5. PC 창: pc.html, pc.js, QR
6. 홈 화면 앱: manifest, 아이콘, sw
7. 점검: 당토 check.mjs (그린 DOM을 떠서), 휴대폰 390과 PC 창 스크린샷, exe로 직접 연결 실제 누르기
8. Pages 배포, 중계 페이지로 실제 짝짓기
