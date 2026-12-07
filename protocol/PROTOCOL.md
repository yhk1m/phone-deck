
# phone-deck 신호 약속

모든 메시지는 WebSocket 텍스트 프레임의 JSON 하나. 필드 `t`가 종류.

## 식별자와 키

| 이름 | 형식 | 누가 가짐 |
|---|---|---|
| userId | 16바이트 base64url | 폰, 서버 |
| userKey | 32바이트 base64url | 폰만 (서버는 sha256 hex만) |
| pcId | `pc_` + 9바이트 base64url, **PC가 처음 실행할 때 스스로 만든다** | 폰, PC, 서버 |
| pcToken | 32바이트 base64url | PC만 (서버는 sha256 hex만) |
| pcSecret | 32바이트 base64url | 폰, PC (짝짓기 때 서버를 한 번 지나감, 서버는 저장 안 함) |
| seq | 폰이 1부터 올리는 정수 (PC별) | |
| ts | 밀리초 Unix 시각 | |

서명은 `protocol/sign.js` 참고. PC는 누르기를 받으면 서명, `|now - ts| <= 30000`을 검사하고, 60초 동안 받은 서명을 기억해 같은 서명을 다시 받으면 `replay`로 거부한다. seq는 결과를 짝짓는 데만 쓴다(중계 페이지와 직접 연결 페이지는 저장소가 달라 seq가 겹칠 수 있다).

## 연결 주소

- 중계, 폰: `wss://<relay>/ws?role=phone&user=<userId>&key=<userKey>`
- 중계, PC: `wss://<relay>/ws?role=pc&user=<userId>&pc=<pcId>&token=<pcToken>`
- 직접, 폰: `ws://<PC 주소>:8765/ws?role=phone&pc=<pcId>&ts=<ts>&sig=<signHello>`
- 직접 연결 인사 서명은 `|now - ts| <= 300000`을 허용한다. 직접 연결 QR: `http://<PC 주소>:<포트>/#direct=<pcId>.<pcSecret>`
- 인증 실패는 HTTP 401, 형식 오류는 400.

연결되면 폰이 `{"t":"hello"}`를 보내고, 받는 쪽은 `pcs`와 `config`를 돌려준다.

## 메시지

| t | 방향 | 필드 |
|---|---|---|
| hello | 폰 → 서버/PC | |
| pcs | 서버/PC → 폰 | `list: [{pcId, name, online, app}]` (직접 연결은 그 PC 하나) |
| press | 폰 → PC | `pcId, seq, ts, buttonId, sig` |
| result | PC → 폰 | `pcId, seq, ok, reason?` |
| app | PC → 폰 | `pcId, app` (앞 창 exe 이름, 예 `EXCEL.EXE`) |
| config | 서버/PC → 모두 | `version, data` (data는 아래 설정, 처음엔 null) |
| config:put | 폰/PC → 서버: `data` / 폰 → PC(직접): `dataJson, ts, sig` | dataJson은 JSON 문자열, sig는 signConfig(secret, pcId, ts, dataJson) |
| pc:remove | 폰 → 서버 | `pcId` |
| pc:rename | 폰 → 서버 | `pcId, name` |

- `reason` 값: `pc_offline`, `bad_sig`, `expired`, `replay`, `unknown_button`, `not_set_for_pc`, `not_allowed`, `app_not_found`, `elevated_target`, `failed`
- 설정 충돌은 나중에 온 것이 이긴다. 서버는 받을 때마다 version을 1 올리고 모두에게 `config`를 보낸다.
- PC가 지워지면 서버가 그 PC 연결을 코드 4001로 닫는다. 같은 PC가 다시 붙으면 예전 연결을 4000으로 닫는다.

## 짝짓기 HTTP API (중계)

- `POST /api/pair/start` `{pcName, pcSecret, pcId?}` → `{pairId, code, expiresAt}` (5분)
- `GET /api/pair/status?pairId=` → `{state:"waiting"}` | `{state:"done", userId, pcId, pcToken}` | `{state:"expired"}` (done은 한 번만 받을 수 있음)
- `POST /api/pair/claim` `{code}` 또는 `{pairId}`, 기존 사용자면 `userId, userKey` 추가 → `{userId, userKey?, pcId, pcName, pcSecret}` (userKey는 새 사용자일 때만). 오류 `{error}`: `not_found` 404, `throttled` 429, `bad_user` 401
- QR 내용: `https://<웹앱>/#pair=<pairId>` (pairId로 claim하면 코드 추측 제한을 받지 않음)
- 같은 사용자에게 같은 pcId로 다시 짝지으면 이름과 토큰이 바뀌고 옛 연결은 4000으로 닫힌다.
- 6자리 코드로 claim이 1분에 30번 넘게 실패하면 1분 동안 코드 claim을 모두 거부한다.

## 설정 JSON (data)

```json
{
  "schema": 1,
  "autoSwitch": true,
  "defaultProfileId": "p_default",
  "profiles": [
    {
      "id": "p_excel",
      "name": "엑셀",
      "apps": ["EXCEL.EXE"],
      "pages": [{ "id": "pg_1", "buttons": [null, { "...": "Button" }] }]
    }
  ]
}
```

- `profiles[].apps`와 `app` 메시지의 exe 이름은 대소문자를 가리지 않고 비교한다. PC는 프로세스 이름 + ".exe"를 보낸다(예 `EXCEL.exe`).
- 한 페이지는 15칸(`buttons` 길이 15, 빈칸 null). 세로 3x5, 가로 5x3. 4줄 화면은 계획 3에서 정한다.
- Button: `{id, label, icon?, color?, action}`. `icon`은 선 아이콘 이름 또는 `"text:글자"`.
- action 종류:
  - `{type:"hotkey", keys:"Ctrl+Shift+S", focus?:"EXCEL.EXE"}`
  - `{type:"macro", steps:[{k:"keys",keys}|{k:"text",text}|{k:"wait",ms}], focus?}`
  - `{type:"open", kind:"program"|"folder"|"file"|"url", target:{default?:string, [pcId]:string}}`
  - `{type:"media", op:"volUp"|"volDown"|"mute"|"playPause"|"next"|"prev"}`
  - `{type:"appVolume", app:"chrome.exe", delta:-10}` (delta는 -100~100, 0이면 음소거 토글)
  - `{type:"folder", pageId}` 폰에서만 처리 (하위 페이지로)
  - `{type:"timer", seconds}` 폰에서만 처리
- PC는 버튼 id로 action을 찾는다. press에 action을 싣지 않는다.
- 키 이름: `Ctrl Shift Alt Win` + `A~Z 0~9 F1~F24 Enter Esc Tab Space Backspace Delete Insert Home End PageUp PageDown Up Down Left Right` 및 `+ - = [ ] ; ' , . / \` 그리고 \`.

## PC 로컬 API (PC 창 전용)

- 127.0.0.1에서 온 요청이고 머리 `X-Local-Token`이 실행마다 새로 만드는 토큰과 같을 때만 받는다. PC 창은 `http://127.0.0.1:<포트>/pc.html#token=<토큰>`으로 열린다.
- `GET /api/local/state` → `{pcId, pcName, port, relay:{url, paired, connected}, pairing:{state, code, pairId, expiresAt}|null, relayQr, addresses:[{kind:"wifi"|"usb", ip, name, qr}], warnings:["usb_internet"|"no_network"]}`
- `POST /api/local/pair/start`, `POST /api/local/rename {name}`, `POST /api/local/relay/forget` → 위 상태

## 배포 주소

- 중계: `https://phone-deck-relay.phone-deck-relay.workers.dev`
- 배포는 한글 경로 문제 때문에 `relay/`를 `C:\Users\Public\phone-deck-relay`에 복사하고 `npm ci` 후 거기서 `npx wrangler deploy` 한다.
- 2026-12-07 측정: 한국에서 Cloudflare 무료 요금제 연결이 미국 LAX 거점으로 들어가서, 폰 → PC → 폰 왕복이 약 300ms(누르고 PC가 실행하기까지 약 150ms)다.
