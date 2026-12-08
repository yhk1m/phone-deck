# phone-deck 블루투스(BLE) 연결 설계

2026-12-08, 사용자 승인. 안드로이드 크롬에서 인터넷이나 와이파이 없이 PC에 붙는 세 번째 연결 방식이다.

## 목표와 범위

- **목표:** 안드로이드 크롬(Web Bluetooth)으로 PC의 PhoneDeck exe에 BLE로 붙어 버튼을 누른다.
- **기능:** 와이파이 직접 연결과 같다. 누르기, PC에서 고르기(browse), 설정 저장(config:put), 앞 창 따라 프로필 바꾸기가 모두 된다.
- **되는 곳:** https 주소인 중계 앱(deck.bgnl.kr)에서만 된다.
- **안 되는 곳:**
  - 아이폰은 Web Bluetooth가 없다.
  - 와이파이 직접 앱(http)에서는 Web Bluetooth를 쓸 수 없다.
  - 두 곳 모두 블루투스 메뉴를 숨긴다.
- **범위 밖:**
  - 블루투스만으로 처음 등록하기. 처음 등록은 지금처럼 인터넷 연결 번호나 와이파이 QR로 해서 pcId와 비밀 열쇠를 받는다.
  - 중계 서버 변경. 중계 서버는 바꾸지 않는다.
- **시험 장비:** 사용자에게 안드로이드 기기가 없다. 실제 확인은 다른 윈도우 PC나 노트북의 크롬에서 이 PC로 붙어서 한다. 안드로이드 실기기 동작은 확인하지 못한 채 "시험 중"으로 낸다.

## PC 쪽 (C#)

### 대상 프레임워크

- **PhoneDeck.csproj 와 Core:** `net10.0-windows`를 `net10.0-windows10.0.19041.0`으로 올려 WinRT `Windows.Devices.Bluetooth`를 쓴다.
- **Core.Tests:** 필요하면 같이 올린다.
- **exe 크기:** 늘어난 만큼을 릴리스 노트에 적는다.

### BleServer (PhoneDeck 프로젝트, 새 파일)

- **GATT 서버 만들기:** `GattServiceProvider.CreateAsync(ServiceUuid)`.
  - **알리기:** `IsDiscoverable = true`, `IsConnectable = true` 로 광고한다.
  - **광고 이름:** PC 이름(`settings.PcName`)이 보이게 한다. 윈도우가 이름을 넣지 않으면 크롬 선택 창에 서비스로만 보여도 괜찮다. 크롬 필터는 서비스 UUID로 건다.
- **특성 둘:**

  | 이름 | 속성 | 방향 | 하는 일 |
  |---|---|---|---|
  | rx | Write, WriteWithoutResponse | 폰 → PC | 폰이 보낸 조각을 받는다 |
  | tx | Notify | PC → 폰 | PC가 보낼 조각을 알림으로 보낸다 |

- **UUID:** 고정 값 셋(서비스, rx, tx)을 코드 상수로 둔다. 웹 쪽 `web/js/ble.js`와 같은 값을 쓴다.
- **세션:** 폰마다(`GattSession` 또는 구독한 `GattSubscribedClient`마다) 하나를 둔다.
  - 조각 합치기 버퍼를 갖는다.
  - 인증 여부를 갖는다.
  - 보내기 줄은 SemaphoreSlim으로 한 번에 하나씩 보낸다.
- **지원하지 않는 PC:** 어댑터가 없거나 `IsPeripheralRoleSupported`가 false이면 BleServer를 켜지 않는다. 상태를 `unsupported`로 둔다.
- **상태 값:** `off`, `unsupported`, `advertising`, `connected(n)`. PC 창 API(LocalApi 상태 JSON)의 `ble` 필드로 낸다.

### 조각 나누기 (Core, `BleFrame`, 순수 함수)

- **첫 바이트(머리):**
  - `0x01`이면 이어지는 조각이 더 있다.
  - `0x00`이면 마지막 조각이다.
- **나머지 바이트:** UTF-8 JSON의 한 토막이다.
- **조각 크기:** `협상된 MTU - 3 - 1`이다. 모르면 19바이트(기본 MTU 23)로 잡는다.
  - 폰에서 PC로 보낼 때는 웹이 최대 크기를 모른다. 그래서 웹은 180바이트로 나누고 실패하면 19바이트로 다시 보낸다.
- **합치기:** `BleAssembler`
  - 받은 조각을 이어 붙이다가 마지막 조각에서 문자열 하나를 내놓는다.
  - 1,000,000바이트(MaxConfig보다 크게)를 넘으면 버리고 버퍼를 비운다.
- **시험:** 나누기와 합치기를 Core.Tests에서 시험한다.
  - 빈 메시지
  - 한 조각
  - 여러 조각
  - 한글이 조각 경계에서 잘리는 경우. 바이트로 나누고 마지막에 한 번에 UTF-8로 풀어 맞는지 본다.
  - 너무 긴 메시지

### 인증 (Core, `BleAuth`)

- **첫 메시지:** `{"t":"auth","pc":pcId,"ts":ts,"sig":Signer.Hello(secret,pcId,ts)}` 여야 한다. LocalServer.HandleWsAsync의 쿼리 확인과 같은 규칙이다.
  - pcId가 같아야 한다.
  - 서명이 맞아야 한다.
  - ts가 300000ms 안이어야 한다.
- **실패하면:** `{"t":"auth:fail"}`을 보내고 연결을 끊는다(세션 Dispose). 인증 전에 온 다른 메시지는 버린다.
- **통과하면:** `{"t":"auth:ok"}`를 보낸다. 그 뒤 메시지는 모두 `engine.OnDirectMessageAsync`로 넘기고, 돌려받은 메시지를 그 폰에만 보낸다.
- **시험:** BleAuth를 순수 함수로 두고 Core.Tests에서 시험한다.
  - 맞는 서명
  - 틀린 서명
  - 오래된 ts
  - 다른 pcId

### hello에 설정 해시 (계획 단계에서 판 번호를 해시로 바꿈)

- **판 번호 비교:** PC는 config 메시지에 설정 해시(`cache.Data.ToJsonString()`의 SHA-256 앞 16자)를 붙인다. 폰이 `{"t":"hello","have":<가진 설정 해시>}` 을 보내고 이 값이 지금 해시와 같으면, Engine은 ConfigMsg 대신 `{"t":"config:same"}`를 돌려준다.
  - 와이파이 직접 연결에도 똑같이 적용된다. 해가 없고 데이터도 아낀다.
  - `have`가 없으면 지금처럼 전체 설정을 보낸다.
- **시험:** EngineTests에 이 경우를 넣는다.
- **방송:** `ToDirect`로 나가는 방송(config, app)은 LocalServer 웹소켓 폰들과 BLE 폰들 모두에게 보낸다. LocalServer가 `engine.ToDirect += Broadcast`로 구독하듯 BleServer도 같은 방식으로 구독한다.

### PC 창 표시

- **상태 줄:** 연결 정보 시트에 "블루투스" 한 줄을 넣는다.
  - `advertising`: 블루투스로 붙을 수 있어요
  - `connected(n)`: 블루투스로 폰 n대가 연결돼 있어요
  - `unsupported`: 이 PC는 블루투스 연결을 못 해요
  - `off`: 블루투스가 꺼져 있어요

## 폰 쪽 (웹)

### `web/js/ble.js`: BleConn

- **인터페이스:** conn.js Conn과 같다. `start`, `stop`, `wake`, `check(probe)`, `send(obj)`, `state`, `onMessage`, `onState`. 그래서 app.js는 연결 종류만 골라 끼운다.
- **붙기:**
  1. 저장된 기기가 있으면 `navigator.bluetooth.getDevices()`에서 찾아 `gatt.connect()` 한다.
  2. 없거나 실패하면 상태를 `need-tap`으로 두고 단추를 보여 준다.
  3. 단추를 누르면(사용자 동작) `requestDevice({ filters: [{ services: [SERVICE] }] })` 를 부른다.
- **붙은 뒤:**
  1. tx 알림을 구독한다.
  2. auth를 보낸다.
  3. `auth:ok`가 오면 상태를 `open`으로 둔다.
  4. `auth:fail`이면 "PC 정보가 바뀌었어요. 다시 등록해 주세요"로 알린다.
- **끊기면:** `gattserverdisconnected`가 오면 conn.js처럼 1, 2, 4초 … 30초 간격으로 다시 붙는다. 이때는 사용자 동작이 필요 없는 `device.gatt.connect()`를 쓴다.
- **조각:** 웹 쪽 나누기와 합치기는 `web/js/bleframe.js`에 순수 함수로 두고 node 시험을 붙인다. 형식은 C#과 같다.
- **보내기 줄:** 쓰기를 한 번에 하나씩 하도록 Promise 사슬로 묶는다.

### app.js

- **연결 고르기:** relay 모드이고 `navigator.bluetooth`가 있을 때만 PC 고르기 시트에 "블루투스로 연결" 줄이 생긴다.
  - 고르면 `store`의 PC 항목에 `via: "ble"` 와 기기 id를 적는다.
  - 다음에 앱을 열 때 그대로 BleConn으로 시작한다.
- **인터넷 연결로 돌아가기:** 같은 시트에서 고른다.
- **need-tap 상태:** 알림 줄(#notice)에 "블루투스로 다시 연결" 단추와 "인터넷으로 연결" 단추를 보여 준다.
- **hello:** 가진 설정 해시를 `have`로 함께 보낸다. `config:same`이 오면 가진 설정을 그대로 쓴다.
- **저장:**
  - relay 모드의 "PC가 꺼져 있으면 저장 막기"는 BLE 연결이 열려 있으면 풀린다.
  - 저장은 직접 연결과 같은 `config:put`(Signer.Config 서명)으로 보낸다.

## 안전

- **인증 전:** BLE로 붙은 기기는 인증 전에는 아무것도 받지 못하고 아무것도 누르지 못한다.
- **비밀 열쇠:** 지금처럼 PC와 폰에만 있다. 공중으로 비밀 열쇠 자체는 보내지 않고 서명만 보낸다.
- **설정 저장:** 지금처럼 메시지마다 서명한다.

## 시험

- **자동 시험:**
  - C#: BleFrame, BleAssembler, BleAuth, hello의 have 처리.
  - node: bleframe.js.
- **수동 시험:** 다른 윈도우 노트북 크롬에서 deck.bgnl.kr을 연다. 아니면 개발 서버를 localhost로 연다(Web Bluetooth는 localhost에서도 된다). 그 뒤 이 PC로 붙는다.
  - 기기 고르기
  - 인증
  - 누르기
  - 설정 저장
  - PC 끄고 켜서 다시 붙기
  - 틀린 비밀 열쇠로 거절되기
- **이 PC 혼자 할 때:** GATT 서버가 광고를 시작하는지만 로그로 확인한다.

## 릴리스

- 웹은 Pages, exe는 GitHub Releases로 낸다. 노트에 "안드로이드 블루투스(시험 중)"으로 적는다.
- 배포와 릴리스는 사용자 허락을 받고 한다.
