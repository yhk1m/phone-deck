# phone-deck 블루투스(BLE) 연결 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 안드로이드 크롬이 BLE로 PC exe에 붙어, 와이파이 직접 연결과 같은 메시지를 주고받는다.

**Architecture:**
- **PC (WinRT):** exe가 GATT 서버를 연다. 특성은 둘이다. rx는 쓰기, tx는 알림이다.
- **메시지:** 머리 바이트 하나를 붙인 조각으로 나누고 다시 합친다.
  - 조각 나누기, 합치기, 인증, 메시지 넘기기는 Core의 `BleLink`에 둔다. 순수 코드라서 단위 시험을 할 수 있다.
  - WinRT 껍데기만 PhoneDeck 프로젝트의 `BleServer`에 둔다.
- **폰:** `BleConn`이 conn.js `Conn`과 같은 모양이라 app.js가 바꿔 끼운다.
- **설정 아끼기:** 설정은 해시가 같으면 다시 보내지 않는다.

**Tech Stack:**
- C# .NET 10. `Windows.Devices.Bluetooth.GenericAttributeProfile`를 쓴다. TFM은 net10.0-windows10.0.19041.0.
- 폰: 순수 JS와 Web Bluetooth.
- 시험: xUnit, node --test.

**설계 문서:** `docs/superpowers/specs/2026-12-08-phone-deck-ble-design.md`

**설계에서 바꾼 점:**
- **무엇을:** hello의 `have`는 설정 version이 아니라 **설정 해시**로 한다.
- **까닭:** 중계 서버의 version과 PC의 cache.Version이 어긋날 수 있다. 번호가 우연히 같으면 다른 설정을 보여 줄 위험이 있다.
- **해시 계산:** PC가 `cache.Data.ToJsonString()`의 SHA-256 앞 16자(hex)를 `hash`로 config 메시지에 붙인다. 폰은 받은 hash를 설정과 함께 저장한다.

## 공통 상수

| 이름 | UUID |
|---|---|
| 서비스 | `6a1f0001-7c2b-4d8e-9a51-70686f6e6564` |
| rx (폰 → PC, write) | `6a1f0002-7c2b-4d8e-9a51-70686f6e6564` |
| tx (PC → 폰, notify) | `6a1f0003-7c2b-4d8e-9a51-70686f6e6564` |

조각 형식:
- **첫 바이트:** `1`이면 더 있고 `0`이면 마지막이다.
- **나머지:** UTF-8 바이트다.
- **최대 길이:** 합친 메시지가 1,000,000바이트를 넘으면 버린다.

---

### Task 1: Engine hello의 설정 해시

**Files:** Modify `agent/PhoneDeck.Core/Engine.cs`. Test `agent/PhoneDeck.Core.Tests/EngineTests.cs`.

- [ ] 시험 추가:
```csharp
[Fact]
public async Task Direct_hello_with_same_hash_skips_config()
{
    var (e, _, _, _, _, _, _) = Make();
    var full = J((await e.OnDirectMessageAsync("""{"t":"hello"}"""))[1]);
    var hash = (string)full["hash"]!;
    Assert.Equal(16, hash.Length);
    var again = await e.OnDirectMessageAsync(new JsonObject { ["t"] = "hello", ["have"] = hash }.ToJsonString());
    Assert.Equal("config:same", (string)J(again[1])["t"]!);
    var other = await e.OnDirectMessageAsync("""{"t":"hello","have":"0000000000000000"}""");
    Assert.Equal("config", (string)J(other[1])["t"]!);
}
```
- [ ] 실패 확인: `dotnet test agent/PhoneDeck.Core.Tests --filter Direct_hello_with_same_hash`
- [ ] 구현:
```csharp
public string ConfigHash() => cache.Data == null ? "" :
    Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(cache.Data.ToJsonString())))[..16];

public string ConfigMsg() => new JsonObject
{
    ["t"] = "config", ["version"] = cache.Version, ["hash"] = ConfigHash(), ["data"] = cache.Data?.DeepClone(),
}.ToJsonString();
// OnDirectMessageAsync:
case "hello":
    var have = Str(m["have"]);
    return [PcsMsg(), have != null && cache.Data != null && have == ConfigHash()
        ? new JsonObject { ["t"] = "config:same", ["hash"] = have }.ToJsonString() : ConfigMsg()];
```
- [ ] 모든 Core 시험 통과 확인 후 커밋.

### Task 2: BleFrame, BleAssembler (Core)

**Files:** Create `agent/PhoneDeck.Core/BleFrame.cs`. Test `agent/PhoneDeck.Core.Tests/BleTests.cs`.

- [ ] 시험:
```csharp
[Theory]
[InlineData("", 19)]
[InlineData("{\"t\":\"hello\"}", 19)]
[InlineData("가나다라마바사아자차카타파하 abc 가나다라마바사아자차카타파하", 7)]
public void Split_then_assemble_roundtrips(string text, int size)
{
    var a = new BleAssembler();
    string? got = null;
    foreach (var c in BleFrame.Split(text, size))
    {
        Assert.True(c.Length <= size);
        Assert.Null(got);
        got = a.Push(c);
    }
    Assert.Equal(text, got);
}

[Fact]
public void Too_long_message_is_dropped_and_assembler_recovers()
{
    var a = new BleAssembler(max: 10);
    foreach (var c in BleFrame.Split(new string('x', 30), 8)) Assert.Null(a.Push(c));
    Assert.Equal("ok", a.Push(BleFrame.Split("ok", 8)[0]));
}
```
- [ ] 구현:
```csharp
public static class BleFrame
{
    /// 조각 하나에 머리 1바이트를 포함해 size바이트까지
    public static List<byte[]> Split(string text, int size)
    {
        var body = Encoding.UTF8.GetBytes(text);
        var n = Math.Max(1, size - 1);
        var list = new List<byte[]>();
        var i = 0;
        do
        {
            var len = Math.Min(n, body.Length - i);
            var c = new byte[len + 1];
            c[0] = (byte)(i + len < body.Length ? 1 : 0);
            Array.Copy(body, i, c, 1, len);
            list.Add(c);
            i += len;
        } while (i < body.Length);
        return list;
    }
}

public sealed class BleAssembler(int max = 1_000_000)
{
    readonly MemoryStream buf = new();
    bool over;
    public string? Push(byte[] chunk)
    {
        if (chunk.Length == 0) return null;
        if (!over) { buf.Write(chunk, 1, chunk.Length - 1); if (buf.Length > max) over = true; }
        if (chunk[0] != 0) return null;
        var text = over ? null : Encoding.UTF8.GetString(buf.GetBuffer(), 0, (int)buf.Length);
        buf.SetLength(0); over = false;
        return text;
    }
}
```
- [ ] 시험 통과, 커밋.

### Task 3: BleLink (Core): 인증과 메시지 넘기기

**Files:** Create `agent/PhoneDeck.Core/BleLink.cs`. Test `BleTests.cs`.

- [ ] 시험: 맞는 auth면 `auth:ok` 뒤 hello에 pcs와 config가 돌아온다. 틀린 서명, 오래된 ts, 다른 pcId면 `auth:fail` 하나만 돌아오고 `Closed`가 true다. 인증 전 hello는 무시된다.
```csharp
static string Auth(string pc, long ts, string secret) => new JsonObject
    { ["t"] = "auth", ["pc"] = pc, ["ts"] = ts, ["sig"] = Signer.Hello(secret, pc, ts) }.ToJsonString();

[Fact]
public async Task Link_auth_then_hello()
{
    var (link, sent) = MakeLink();
    await link.OnMessageAsync("""{"t":"hello"}""");
    Assert.Empty(sent);
    await link.OnMessageAsync(Auth("pc_x", Now, Secret));
    Assert.Equal("auth:ok", T(sent[0]));
    await link.OnMessageAsync("""{"t":"hello"}""");
    Assert.Equal(["auth:ok", "pcs", "config"], sent.Select(T));
}
// 실패 경우 셋은 Theory로
```
- [ ] 구현:
```csharp
public sealed class BleLink(Settings settings, Engine engine, Func<long> now, Func<string, Task> send)
{
    public bool Authed { get; private set; }
    public bool Closed { get; private set; }
    public async Task OnMessageAsync(string json)
    {
        if (Closed) return;
        if (!Authed)
        {
            JsonObject? m = null;
            try { m = JsonNode.Parse(json) as JsonObject; } catch (JsonException) { }
            if (m == null || (string?)m["t"] != "auth") return;
            var ts = m["ts"] is JsonValue v && v.TryGetValue<long>(out var l) ? l : 0;
            var ok = (string?)m["pc"] == settings.PcId
                && Signer.Equal(Signer.Hello(settings.PcSecret, settings.PcId, ts), (string?)m["sig"] ?? "")
                && Math.Abs(now() - ts) <= 300_000;
            if (!ok) { Closed = true; await send("""{"t":"auth:fail"}"""); return; }
            Authed = true;
            await send("""{"t":"auth:ok"}""");
            return;
        }
        foreach (var r in await engine.OnDirectMessageAsync(json)) await send(r);
    }
}
```
- [ ] 시험 통과, 커밋.

### Task 4: BleServer (WinRT), TFM, 트레이 연결, 상태

**Files:**
- Modify `agent/PhoneDeck/PhoneDeck.csproj`: TFM은 `net10.0-windows10.0.19041.0`, `<SupportedOSPlatformVersion>10.0.19041.0</SupportedOSPlatformVersion>`.
- Create `agent/PhoneDeck/BleServer.cs`.
- Modify `TrayApp.cs`: 만들고 시작하고 Dispose한다.
- Modify `LocalApi.cs`: `Func<string>? bleState`를 생성자 끝 선택 인자로 받고, StateJson에 `["ble"] = bleState?.Invoke() ?? "off"`를 넣는다.

BleServer 하는 일:
- **켜기 `StartAsync()`:**
  - 어댑터를 확인한다(`BluetoothAdapter.GetDefaultAsync()`, `IsPeripheralRoleSupported`).
  - 서비스를 만든다(`GattServiceProvider.CreateAsync`).
  - rx를 만든다. 속성은 Write와 WriteWithoutResponse다.
  - tx를 만든다. 속성은 Notify다.
  - `StartAdvertising(IsDiscoverable=true, IsConnectable=true)`로 알린다.
- **받기 rx.WriteRequested:**
  1. deferral을 잡는다.
  2. `GetRequestAsync`로 요청을 받는다.
  3. 바이트를 꺼낸다(`CryptographicBuffer.CopyToByteArray`).
  4. 요청이 WriteWithResponse이면 `Respond()`를 부른다.
  5. `args.Session.DeviceId.Id`로 폰 세션을 찾거나 새로 만든다.
  6. 세션의 assembler에 Push한다. 다 모이면 `link.OnMessageAsync`에 넘긴다.
  7. link가 Closed이면 세션을 지운다.
- **세션이 가진 것:**
  - `GattSession`. 이 GattSession의 SessionStatusChanged가 Closed가 되면 세션을 지운다.
  - `BleAssembler`
  - `BleLink`
  - 보내기 잠금 SemaphoreSlim
- **보내기:**
  1. tx.SubscribedClients에서 Session.DeviceId.Id가 같은 클라이언트를 찾는다.
  2. `MaxNotificationSize`로 `BleFrame.Split`해서 조각마다 `tx.NotifyValueAsync(buf, client)`로 보낸다.
  3. 아직 구독 전이면 최대 2초 기다린다.
- **방송:** `engine.ToDirect += Broadcast`. 인증된 세션에만 보낸다.
- **상태:** `State` 문자열(`off`, `unsupported`, `advertising`, `connected:N`)과 `StateChanged` 이벤트.
- **예외:** 시작할 때 생긴 예외는 잡고 `unsupported`로 둔다.

- [ ] `dotnet build agent/PhoneDeck` 성공
- [ ] exe를 켜고 상태 API에서 `ble`가 `advertising`인지 확인
- [ ] 커밋

### Task 5: PC 창 상태 줄

**Files:** Modify `web/js/pc.js` (`relayState` 근처), `web/pc.html`.

- [ ] 연결 정보에 블루투스 한 줄을 넣는다. 문구는 설계 문서대로다.
- [ ] 커밋

### Task 6: web bleframe.js

**Files:** Create `web/js/bleframe.js`. Test `web/test/bleframe.test.js`.

- [ ] C#과 같은 동작이다. `split(text, size) → Uint8Array[]`이고, `createAssembler(max) → push(Uint8Array|DataView) → string|null`이다. 시험은 Task 2와 같은 세 경우다.
- [ ] `cd web && npm test` 통과, 커밋

### Task 7: web ble.js BleConn

**Files:** Create `web/js/ble.js`.

- **Conn과 같은 공개 면:** `start stop wake check send state onState onMessage`. 덧붙여 `pick()`이 있다(사용자 동작 안에서 부른다).
- **상태:** `idle connecting open waiting need-tap`.
- **auth:** `{t:"auth", pc, ts, sig: signHello(...)}`를 생성자 인자 `auth()`로 받는다.
- **기기 id:** `onDevice(id)` 콜백으로 저장하게 한다.
- **쓰기:** 180바이트 조각을 `writeValueWithResponse`로 보낸다. 처음 실패하면 20바이트로 낮춰 다시 보낸다. Promise 사슬로 한 번에 하나씩 보낸다.
- **다시 붙기:** `gattserverdisconnected`가 오면 1, 2, 4 … 30초 간격으로 `device.gatt.connect()`를 다시 부른다.
- [ ] 커밋

### Task 8: app.js 연결 갈래

**Files:** Modify `web/js/app.js`, `web/js/store.js`.

- **store:**
  - `cacheConfig(version, data, hash)`로 hash도 저장한다.
  - `ui.ble = { pcId, deviceId }`는 setUi로 저장한다.
- **BLE 사용 조건:** `BLE_OK = MODE === "relay" && !!navigator.bluetooth`
- **`connect()`:**
  - `store.ui.ble`이 있으면 BleConn을 쓰고, 없으면 지금 Conn을 쓴다.
  - BLE일 때 보내는 쪽은 그 PC 하나다. 직접 연결처럼 pcId를 고정한다(`blePc()`).
- **hello:** 직접 연결과 BLE일 때 `{t:"hello", have: store.config?.hash}`로 보낸다.
- **`config:same`:** 이미 st.config가 있으면 그대로 둔다. 없으면 store.config.data로 채운다.
- **saveConfig:** BLE이면 직접 연결과 같은 서명 config:put을 쓴다. "PC가 꺼져 있어" 막기는 BLE면 건너뛴다.
- **PC 고르기 시트:**
  - BLE_OK이면 PC 줄 아래에 "블루투스로 연결" 줄을 둔다(지금 PC로). 누르면 `conn.pick()`을 부른다.
  - BLE 중이면 그 자리에 "인터넷으로 연결" 줄을 둔다.
- **need-tap 알림 줄:** "블루투스로 다시 연결" 단추(누르면 pick)와 "인터넷으로 연결" 단추를 둔다.
- [ ] `npm test`, 개발 서버에서 직접 모드가 그대로 되는지 기존 시험 스크립트로 확인, 커밋

### Task 9: 확인

- [ ] Core 시험 전부와 web 시험 전부
- [ ] exe를 켜서 `ble: advertising` 확인
- [ ] 노트북 크롬 시험은 사용자와 함께(설계 문서 시험 목록)
