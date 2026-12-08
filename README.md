# phone-deck

아이폰을 윈도우 PC의 스트림덱처럼 쓰는 도구예요. 폰 화면의 버튼을 누르면 PC에서 단축키, 여러 키 차례 입력, 프로그램과 웹사이트 열기, 음량과 미디어 조절이 실행돼요.

- 폰: 웹앱(홈 화면에 추가해서 앱처럼 씀), 설치 없음
- PC: 설치 없는 exe 하나 (윈도우 10, 11)
- 비용: 없음 (중계 서버와 웹앱 모두 Cloudflare 무료 요금제)

## 연결 방식 네 가지

| 방식 | 언제 | 반응 |
|---|---|---|
| 인터넷 | 폰과 PC가 다른 곳에 있을 때 | 약 0.3초 |
| 와이파이 | 같은 와이파이에 있을 때 | 약 0.05초 |
| 케이블 | 아이폰 USB 개인용 핫스팟 | 약 0.05초 |
| 블루투스 (시험 중) | 안드로이드 크롬, 와이파이가 없을 때 | 실기기 확인 전 |

PC 창의 연결 방식 화면에서 원하는 방식의 QR을 폰 카메라로 찍어 열고, 사파리 공유에서 홈 화면에 추가하면 방식마다 아이콘이 하나씩 생겨요.

## 쓰는 법

1. [Releases](../../releases)에서 `PhoneDeck.exe`를 받아 원하는 폴더에 두고 실행해요. 설치는 없고, 켤 때 시작 메뉴에 PhoneDeck 바로 가기가 생겨요. 창을 닫아도 작업 표시줄 오른쪽 아래 아이콘에 남아 있어요.
2. PC 창에서 연결 방식을 골라 QR을 폰으로 찍어요.
3. 버튼은 폰에서 편집을 누르거나 버튼을 길게 눌러 고쳐요. PC 창의 버튼 편집에서도 고칠 수 있어요.

- 일러스트레이터, 포토샵, 한글, 파워포인트, 엑셀 기본 단축키 버튼이 들어 있어요. PC 앞에 있는 프로그램에 맞춰 버튼 묶음(프로필)이 저절로 바뀌어요.
- PC 한 대에 여러 대의 폰을, 폰 하나에 여러 대의 PC를 붙일 수 있어요.

## 보안

- 폰이 보내는 모든 신호는 PC마다 따로 만든 비밀 키로 서명해요. 30초가 지났거나 이미 받은 신호는 버려요.
- 버튼이 할 일은 신호에 싣지 않고 PC에 저장된 설정에서 찾아요.
- 프로그램과 파일 열기 버튼은 PC 화면에서 한 번 허락해야 동작해요.

## 폴더

| 폴더 | 내용 |
|---|---|
| `web/` | 폰 웹앱과 PC 창 화면 (HTML, JS, 당토 디자인) |
| `protocol/` | 신호 약속(`PROTOCOL.md`)과 서명 코드, 시험 벡터 |
| `relay/` | 중계 서버 (Cloudflare Workers, Durable Objects) |
| `agent/` | PC 프로그램 (C# .NET 10, WinForms, WebView2) |
| `docs/` | 설계 문서와 구현 계획 |

## 만들기

```bash
# 시험
node --test protocol/*.test.js
cd web && npm test
cd relay && npm ci && npx vitest run
cd agent && dotnet test

# PC 프로그램 (dist/PhoneDeck.exe)
cd agent && dotnet publish PhoneDeck -c Release -o ../dist

# 웹앱 개발 서버, 배포
cd web && node dev.mjs
cd web && node deploy.mjs
```

## 함께 쓴 것

- 아이콘: [Lucide](https://lucide.dev) (ISC License)
- QR: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT License)
- 버튼, 스위치 치수: [SEED Design](https://github.com/daangn/seed-design) 값 참고 (Apache-2.0)
- 음량 조절: [NAudio](https://github.com/naudio/NAudio) (MIT License)

## 라이선스

MIT License. 자세한 내용은 [LICENSE](LICENSE)에 있어요.
