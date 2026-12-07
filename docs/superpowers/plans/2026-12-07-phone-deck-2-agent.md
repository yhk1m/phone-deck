# phone-deck 계획 2: PC exe (PhoneDeck.exe)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 윈도우 PC에서 설치 없이 실행하는 PhoneDeck.exe를 만든다. 폰의 누르기 신호를 검사해 키 입력, 매크로, 열기, 미디어, 앱별 음량을 실행하고, 중계 서버와 직접 연결(와이파이, USB 핫스팟) 둘 다 받으며, 앞 창이 바뀌면 알린다.

**Architecture:** 윈도우와 무관한 로직은 `PhoneDeck.Core`(net10.0, xUnit로 시험)에 둔다: 서명, 누르기 검사, 키 이름 해석, 설정 모델, 저장, 신호 처리 엔진, 작은 HTTP/WebSocket 서버(TcpListener), 중계 클라이언트, 짝짓기, 로컬 API. 윈도우 전용인 키 입력(SendInput), 창 앞으로 가져오기, 앱별 음량(NAudio), 앞 창 감시, 트레이, WebView2 창은 `PhoneDeck`(net10.0-windows WinForms) 앱에 둔다. 웹 화면(web/)은 exe 안에 넣어 직접 연결 폰과 PC 창에 내려준다. 화면 자체는 계획 3에서 만들고, 이 계획에서는 확인용 임시 페이지만 둔다.

**Tech Stack:** .NET 10 SDK, C#, WinForms, System.Text.Json, System.Net.WebSockets, xUnit, Microsoft.Web.WebView2, NAudio.Wasapi, 단일 파일 self-contained 게시

**기준 문서:** `protocol/PROTOCOL.md` (Task 1에서 고침), 설계 `docs/superpowers/specs/2026-12-07-phone-deck-design.md`

**실행 요령:** 이 계획의 코드 블록 중 첫 줄이 `// file: <경로>` 또는 `<!-- file: <경로> -->`인 것은 `node docs/superpowers/plans/extract.mjs <계획 파일> <Task 번호>`로 그 Task의 파일을 한꺼번에 쓸 수 있다(첫 줄 표시는 지우고 씀). 테스트 먼저 쓰고 실패를 본 뒤 구현을 쓰려면 `--only <경로 일부>`로 파일을 골라 쓴다.

---

## 파일 구조

```
agent/
  PhoneDeck.sln
  PhoneDeck.Core/
    PhoneDeck.Core.csproj
    Json.cs            JsonSerializerOptions
    Signer.cs          HMAC 서명, base64url, 난수 id
    PressGuard.cs      누르기 검사(서명, 시각, 중복)
    KeyNames.cs        "Ctrl+Shift+S" → 가상 키 코드
    DeckConfig.cs      설정 모델(action 종류별 클래스), ConfigQuery
    Store.cs           Settings, ConfigCache, 파일 저장
    Engine.cs          신호 처리 중심(IExecutor 호출, 설정 동기화)
    MiniHttp.cs        HTTP 머리 읽기/쓰기, WebSocket 수락 키
    WsRead.cs          WebSocket 메시지 읽기
    LocalServer.cs     정적 파일, 직접 연결 /ws, 로컬 API 받기
    LocalApi.cs        /api/local/* (상태, 짝짓기 시작, 이름, 중계 끊기)
    PairingClient.cs   중계 짝짓기(start, status 폴링)
    RelayClient.cs     중계 WebSocket, 재연결
    NetAddresses.cs    PC 주소 목록, 와이파이/USB 구분
  PhoneDeck.Core.Tests/
    PhoneDeck.Core.Tests.csproj
    TestUtil.cs
    SignerTests.cs  PressGuardTests.cs  KeyNamesTests.cs  DeckConfigTests.cs
    StoreTests.cs   EngineTests.cs      MiniHttpTests.cs   LocalServerTests.cs
  PhoneDeck/
    PhoneDeck.csproj
    Program.cs         한 번만 실행, 트레이 시작
    TrayApp.cs         조립(저장소, 엔진, 서버, 중계, 감시, 트레이 메뉴)
    Native.cs          P/Invoke 모음
    Input.cs           SendInput 키 조합, 글자 입력
    WindowFocus.cs     exe 이름으로 창 앞으로, 관리자 권한 창 판별
    AppVolume.cs       앱별 음량(NAudio)
    WindowsExecutor.cs IExecutor 구현, 허락 묻기
    ForegroundWatcher.cs 앞 창 바뀜 감시
    EmbeddedWeb.cs     exe에 넣은 web/ 파일 꺼내기
    PcWindow.cs        WebView2 창(없으면 기본 브라우저)
  e2e/
    phone-sim.mjs      폰 흉내(직접 연결, 중계)
web/
  index.html           임시(계획 3에서 교체)
  pc.html              임시 PC 창(상태 JSON, 짝짓기 시작 단추)
docs/superpowers/plans/extract.mjs
```

---

### Task 0: 계획 코드 꺼내기 도구

**Files:**
- Create: `docs/superpowers/plans/extract.mjs`

- [ ] **Step 1: 도구 쓰기**

```js
// file: docs/superpowers/plans/extract.mjs
// 사용: node extract.mjs <plan.md> <taskNo> [--only 경로일부]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const [plan, taskNo, flag, only] = process.argv.slice(2);
const text = readFileSync(plan, "utf8");
const sections = text.split(/\n### Task /);
const sec = sections.find((s) => s.startsWith(taskNo + ":"));
if (!sec) throw new Error("task not found: " + taskNo);
const re = /`{3}[a-z]*\n([\s\S]*?)`{3}/g;
let m, n = 0;
while ((m = re.exec(sec))) {
  const lines = m[1].split("\n");
  const head = lines[0].match(/^(?:\/\/|<!--)\s*file:\s*(\S+?)\s*(?:-->)?\s*$/);
  if (!head) continue;
  const path = head[1];
  if (flag === "--only" && !path.includes(only)) continue;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.slice(1).join("\n"));
  console.log("wrote", path);
  n++;
}
if (!n) throw new Error("no files written");
```

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/plans/extract.mjs
git commit -m "chore: 계획 코드 꺼내기 도구"
```

---

### Task 1: 약속 고치기 (PC가 정하는 pcId, 서명 중복 검사, dataJson)

**Files:**
- Modify: `relay/src/pairing.ts`, `relay/src/index.ts`, `relay/src/room.ts`
- Modify: `relay/test/pairing.test.ts`, `relay/test/pair-api.test.ts`
- Modify: `protocol/PROTOCOL.md`

- [ ] **Step 1: 실패하는 테스트 추가**

`relay/test/pairing.test.ts`의 만료 테스트에서 `p.start("A", "sec", Date.now() - 6 * 60_000)`을 `p.start("A", "sec", { startedAt: Date.now() - 6 * 60_000 })`로 바꾸고, 파일 끝 `});` 앞에 추가:

```ts
  it("pcId를 넘기면 peek가 돌려준다", async () => {
    const p = stub();
    const s = await p.start("A", "sec", { pcId: "pc_mine123" });
    expect(await p.peek({ pairId: s.pairId })).toMatchObject({ ok: true, pcId: "pc_mine123" });
  });
```

`relay/test/pair-api.test.ts`의 describe 끝에 추가:

```ts
  it("PC가 정한 pcId를 쓰고, 같은 pcId로 다시 짝지으면 옛 토큰은 401", async () => {
    const { connect } = await import("./helpers");
    const s1 = await post("/api/pair/start", { pcName: "A", pcSecret: "s", pcId: "pc_fixed0001" });
    const c1 = await post("/api/pair/claim", { pairId: s1.body.pairId });
    expect(c1.body.pcId).toBe("pc_fixed0001");
    const t1 = (await get(`/api/pair/status?pairId=${s1.body.pairId}`)).body.pcToken;

    const s2 = await post("/api/pair/start", { pcName: "A2", pcSecret: "s2", pcId: "pc_fixed0001" });
    const c2 = await post("/api/pair/claim", { pairId: s2.body.pairId, userId: c1.body.userId, userKey: c1.body.userKey });
    expect(c2.body.pcId).toBe("pc_fixed0001");
    const t2 = (await get(`/api/pair/status?pairId=${s2.body.pairId}`)).body.pcToken;

    expect((await connect({ role: "pc", user: c1.body.userId, pc: "pc_fixed0001", token: t1 })).status).toBe(401);
    expect((await connect({ role: "pc", user: c1.body.userId, pc: "pc_fixed0001", token: t2 })).status).toBe(101);
  });

  it("pcId 형식이 틀리면 400", async () => {
    expect((await post("/api/pair/start", { pcName: "A", pcSecret: "s", pcId: "bad id" })).status).toBe(400);
  });
```

- [ ] **Step 2: 실패 확인**

Run: `cd relay && npm test`
Expected: 새 테스트 3개 FAIL

- [ ] **Step 3: pairing.ts 고치기**

`Rec`에 `pcId: string | null;`, `PeekResult`의 ok 쪽에 `pcId: string | null;`를 더하고 `start`를 바꾼다:

```ts
  async start(pcName: string, pcSecret: string, opts: { pcId?: string; startedAt?: number } = {}) {
    let code: string;
    do code = sixDigits();
    while (await this.liveByCode(code, Date.now()));
    const rec: Rec = {
      pairId: randomId(16),
      code,
      pcName: pcName.slice(0, 60),
      pcSecret,
      pcId: opts.pcId ?? null,
      expiresAt: (opts.startedAt ?? Date.now()) + TTL,
      result: null,
    };
    await this.ctx.storage.put(`p:${rec.pairId}`, rec);
    await this.ctx.storage.put(`c:${code}`, rec.pairId);
    return { pairId: rec.pairId, code, expiresAt: rec.expiresAt };
  }
```

`peek`의 마지막 return을 `return { ok: true, pairId: rec.pairId, pcName: rec.pcName, pcSecret: rec.pcSecret, pcId: rec.pcId };`로 바꾸고, 첫 테스트의 기대값 `{ ok: true, pairId: s.pairId, pcName: "집 PC", pcSecret: "sec" }`에 `pcId: null`을 더한다.

- [ ] **Step 4: index.ts 고치기**

`pairStart`:

```ts
const PC_ID = /^pc_[A-Za-z0-9_-]{6,24}$/;

async function pairStart(req: Request, env: Env) {
  const b = await readJson(req);
  if (!b || !isStr(b.pcName, 60) || !isStr(b.pcSecret, 100)) return json({ error: "bad_request" }, 400);
  if (b.pcId !== undefined && !(typeof b.pcId === "string" && PC_ID.test(b.pcId))) return json({ error: "bad_request" }, 400);
  return json(await pairing(env).start(b.pcName, b.pcSecret, { pcId: b.pcId as string | undefined }));
}
```

`pairClaim`의 PC 만드는 부분을 complete 먼저로 바꾼다(실패 때 옛 PC를 지우지 않게):

```ts
  const pcId = pk.pcId ?? "pc_" + randomId(9);
  const pcToken = randomId(32);
  if (!(await pairing(env).complete(pk.pairId, { userId, pcId, pcToken }))) {
    return json({ error: "not_found" }, 404);
  }
  await room(env, userId).addPc(pcId, pk.pcName, await sha256Hex(pcToken));
  return json({ userId, ...(newUserKey ? { userKey: newUserKey } : {}), pcId, pcName: pk.pcName, pcSecret: pk.pcSecret });
```

- [ ] **Step 5: room.ts addPc를 덮어쓰기 가능하게**

```ts
  async addPc(pcId: string, name: string, tokenHash: string): Promise<void> {
    const existed = this.sql.exec("SELECT 1 FROM pcs WHERE pc_id = ?", pcId).toArray().length > 0;
    this.sql.exec(
      `INSERT INTO pcs (pc_id, name, token_hash, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(pc_id) DO UPDATE SET name = excluded.name, token_hash = excluded.token_hash`,
      pcId, name.slice(0, 60), tokenHash, Date.now(),
    );
    if (existed) {
      for (const ws of this.ctx.getWebSockets(`pc:${pcId}`)) {
        try { ws.close(4000, "repaired"); } catch {}
      }
    }
    this.broadcastPcs();
  }
```

- [ ] **Step 6: 통과 확인**

Run: `cd relay && npm test && npx tsc --noEmit`
Expected: 모두 pass, 타입 오류 없음

- [ ] **Step 7: PROTOCOL.md 고치기**

1. 식별자 표의 pcId 줄을 `| pcId | \`pc_\` + 9바이트 base64url, **PC가 처음 실행할 때 스스로 만든다** | 폰, PC, 서버 |`로.
2. "서명은 ..." 문단을 이렇게 바꾼다: `PC는 누르기를 받으면 서명, |now - ts| <= 30000 을 검사하고, 60초 동안 받은 서명을 기억해 같은 서명을 다시 받으면 replay로 거부한다. seq는 결과를 짝짓는 데만 쓴다(중계 페이지와 직접 연결 페이지는 저장소가 달라 seq가 겹칠 수 있다).`
3. 직접 연결 주소 아래에 추가: `직접 연결 인사 서명은 |now - ts| <= 300000 을 허용한다. 직접 연결 QR: http://<PC 주소>:<포트>/#direct=<pcId>.<pcSecret>`
4. 메시지 표의 config:put 줄을 `| config:put | 폰/PC → 서버: \`data\` / 폰 → PC(직접): \`dataJson, ts, sig\` | dataJson은 JSON 문자열, sig는 signConfig(secret, pcId, ts, dataJson) |`로.
5. 짝짓기 start를 `POST /api/pair/start {pcName, pcSecret, pcId?}`로 고치고 한 줄 추가: `같은 사용자에게 같은 pcId로 다시 짝지으면 이름과 토큰이 바뀌고 옛 연결은 4000으로 닫힌다.`
6. 설정 JSON 아래에 추가: `profiles[].apps와 app 메시지의 exe 이름은 대소문자를 가리지 않고 비교한다. PC는 프로세스 이름 + ".exe"를 보낸다(예 EXCEL.exe).`
7. 끝에 로컬 API 절 추가:

```markdown
## PC 로컬 API (PC 창 전용)

- 127.0.0.1에서 온 요청이고 머리 `X-Local-Token`이 실행마다 새로 만드는 토큰과 같을 때만 받는다. PC 창은 `http://127.0.0.1:<포트>/pc.html#token=<토큰>`으로 열린다.
- `GET /api/local/state` → `{pcId, pcName, port, relay:{url, paired, connected}, pairing:{state, code, pairId, expiresAt}|null, addresses:[{kind:"wifi"|"usb", ip, name}], directQr:[...], relayQr, warnings:[...]}`
- `POST /api/local/pair/start` → 위 상태
- `POST /api/local/rename {name}` → 위 상태
- `POST /api/local/relay/forget` → 위 상태
```

- [ ] **Step 8: 다시 배포**

```bash
rm -rf /c/Users/Public/phone-deck-relay/src && cp -r relay/src /c/Users/Public/phone-deck-relay/
cd /c/Users/Public/phone-deck-relay && npx wrangler deploy
curl -s https://phone-deck-relay.phone-deck-relay.workers.dev/health
```

Expected: `ok`

- [ ] **Step 9: Commit**

```bash
git add relay protocol/PROTOCOL.md
git commit -m "feat(relay): PC가 정한 pcId, 다시 짝짓기, 약속 고침"
```

---

### Task 2: .NET 솔루션 뼈대

**Files:**
- Create: `agent/PhoneDeck.sln`, 세 프로젝트

- [ ] **Step 1: 프로젝트 만들기**

```bash
cd agent
dotnet new sln -n PhoneDeck
dotnet new classlib -n PhoneDeck.Core -f net10.0
dotnet new xunit -n PhoneDeck.Core.Tests -f net10.0
dotnet new winforms -n PhoneDeck -f net10.0-windows
dotnet sln add PhoneDeck.Core PhoneDeck.Core.Tests PhoneDeck
dotnet add PhoneDeck.Core.Tests reference PhoneDeck.Core
dotnet add PhoneDeck reference PhoneDeck.Core
dotnet add PhoneDeck package Microsoft.Web.WebView2
dotnet add PhoneDeck package NAudio.Wasapi
rm PhoneDeck.Core/Class1.cs PhoneDeck.Core.Tests/UnitTest1.cs PhoneDeck/Form1.cs PhoneDeck/Form1.Designer.cs
```

`dotnet new sln`이 `.slnx`를 만들면 그대로 쓴다.

- [ ] **Step 2: PhoneDeck.csproj의 PropertyGroup과 웹 파일 넣기**

`agent/PhoneDeck/PhoneDeck.csproj`의 첫 `<PropertyGroup>`을 아래로 바꾸고, `</Project>` 앞에 ItemGroup을 더한다(PackageReference, ProjectReference 줄은 그대로 둔다):

```xml
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0-windows</TargetFramework>
    <UseWindowsForms>true</UseWindowsForms>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <AssemblyName>PhoneDeck</AssemblyName>
    <RootNamespace>PhoneDeck</RootNamespace>
    <RuntimeIdentifier>win-x64</RuntimeIdentifier>
    <SelfContained>true</SelfContained>
    <PublishSingleFile>true</PublishSingleFile>
    <IncludeNativeLibrariesForSelfExtract>true</IncludeNativeLibrariesForSelfExtract>
    <EnableCompressionInSingleFile>true</EnableCompressionInSingleFile>
    <ApplicationHighDpiMode>PerMonitorV2</ApplicationHighDpiMode>
  </PropertyGroup>
```

```xml
  <ItemGroup>
    <EmbeddedResource Include="..\..\web\**\*" LogicalName="web/%(RecursiveDir)%(Filename)%(Extension)" />
    <EmbeddedResource Include="..\..\protocol\*.js" Exclude="..\..\protocol\*.test.js" LogicalName="web/protocol/%(Filename)%(Extension)" />
  </ItemGroup>
```

`agent/PhoneDeck.Core/PhoneDeck.Core.csproj`에 `<Nullable>enable</Nullable>`, `<ImplicitUsings>enable</ImplicitUsings>`가 있는지 확인한다.

- [ ] **Step 3: 임시 웹 파일**

```html
<!-- file: web/index.html -->
<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>phone-deck</title>
<body><p>폰 화면은 계획 3에서 만듭니다.</p></body></html>
```

```html
<!-- file: web/pc.html -->
<!doctype html>
<html lang="ko"><meta charset="utf-8"><title>phone-deck PC</title>
<body>
<p>임시 PC 화면 (계획 3에서 교체)</p>
<button id="pair">중계 짝짓기 시작</button>
<pre id="out"></pre>
<script>
  const token = new URLSearchParams(location.hash.slice(1)).get("token");
  const api = (p, m = "GET") => fetch(p, { method: m, headers: { "X-Local-Token": token } }).then((r) => r.json());
  const show = (s) => (document.getElementById("out").textContent = JSON.stringify(s, null, 2));
  document.getElementById("pair").onclick = () => api("/api/local/pair/start", "POST").then(show);
  setInterval(() => api("/api/local/state").then(show), 1500);
</script>
</body></html>
```

- [ ] **Step 4: 빌드 확인**

Run: `cd agent && dotnet build`
Expected: `Program.cs`가 `Form1`을 찾지 못해 실패한다. `agent/PhoneDeck/Program.cs`를 임시로 아래로 바꾸고 다시 빌드한다(Task 14에서 교체).

```csharp
namespace PhoneDeck;

static class Program
{
    [STAThread]
    static void Main() { }
}
```

Run: `cd agent && dotnet build && dotnet test`
Expected: 빌드 성공, 테스트 0개

- [ ] **Step 5: Commit**

```bash
git add agent web
git commit -m "chore(agent): .NET 솔루션 뼈대와 임시 웹 파일"
```

---

### Task 3: 서명 (Signer) + 시험 벡터

**Files:**
- Create: `agent/PhoneDeck.Core/Json.cs`, `agent/PhoneDeck.Core/Signer.cs`
- Test: `agent/PhoneDeck.Core.Tests/TestUtil.cs`, `agent/PhoneDeck.Core.Tests/SignerTests.cs`

- [ ] **Step 1: 테스트 쓰기**

```csharp
// file: agent/PhoneDeck.Core.Tests/TestUtil.cs
using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

static class TestUtil
{
    public static string RepoFile(string rel)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, rel))) dir = dir.Parent;
        if (dir == null) throw new FileNotFoundException(rel);
        return Path.Combine(dir.FullName, rel);
    }

    public static JsonObject Vectors() =>
        JsonNode.Parse(File.ReadAllText(RepoFile("protocol/vectors.json")))!.AsObject();

    public static string TempDir()
    {
        var d = Path.Combine(Path.GetTempPath(), "phonedeck-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(d);
        return d;
    }
}
```

```csharp
// file: agent/PhoneDeck.Core.Tests/SignerTests.cs
namespace PhoneDeck.Core.Tests;

public class SignerTests
{
    [Fact]
    public void PressVectors()
    {
        var v = TestUtil.Vectors();
        var secret = (string)v["secret"]!;
        foreach (var p in v["press"]!.AsArray())
            Assert.Equal((string)p!["sig"]!, Signer.Press(secret, (string)p["pcId"]!, (long)p["seq"]!, (long)p["ts"]!, (string)p["buttonId"]!));
    }

    [Fact]
    public void HelloVectors()
    {
        var v = TestUtil.Vectors();
        foreach (var p in v["hello"]!.AsArray())
            Assert.Equal((string)p!["sig"]!, Signer.Hello((string)v["secret"]!, (string)p["pcId"]!, (long)p["ts"]!));
    }

    [Fact]
    public void ConfigVectors()
    {
        var v = TestUtil.Vectors();
        foreach (var p in v["config"]!.AsArray())
            Assert.Equal((string)p!["sig"]!, Signer.Config((string)v["secret"]!, (string)p["pcId"]!, (long)p["ts"]!, (string)p["data"]!));
    }

    [Fact]
    public void Base64UrlRoundTrip()
    {
        var b = new byte[] { 0, 1, 250, 251, 252, 253, 254, 255 };
        Assert.Equal(b, Signer.B64UrlDecode(Signer.B64UrlEncode(b)));
        Assert.Matches("^[A-Za-z0-9_-]{43}$", Signer.NewSecret());
    }

    [Fact]
    public void SafeEqual()
    {
        Assert.True(Signer.Equal("abc", "abc"));
        Assert.False(Signer.Equal("abc", "abd"));
        Assert.False(Signer.Equal("abc", "ab"));
    }
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패, `Signer` 없음

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/Json.cs
using System.Text.Json;
using System.Text.Json.Serialization;

namespace PhoneDeck.Core;

public static class Json
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        AllowOutOfOrderMetadataProperties = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static readonly JsonSerializerOptions Indented = new(Options) { WriteIndented = true };
}
```

```csharp
// file: agent/PhoneDeck.Core/Signer.cs
using System.Security.Cryptography;
using System.Text;

namespace PhoneDeck.Core;

public static class Signer
{
    public static string B64UrlEncode(byte[] b) =>
        Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static byte[] B64UrlDecode(string s)
    {
        var t = s.Replace('-', '+').Replace('_', '/');
        t = t.PadRight(t.Length + (4 - t.Length % 4) % 4, '=');
        return Convert.FromBase64String(t);
    }

    static string Mac(string secret, string text)
    {
        using var h = new HMACSHA256(B64UrlDecode(secret));
        return B64UrlEncode(h.ComputeHash(Encoding.UTF8.GetBytes(text)));
    }

    public static string Press(string secret, string pcId, long seq, long ts, string buttonId) =>
        Mac(secret, $"press|{pcId}|{seq}|{ts}|{buttonId}");

    public static string Hello(string secret, string pcId, long ts) => Mac(secret, $"hello|{pcId}|{ts}");

    public static string Config(string secret, string pcId, long ts, string dataJson)
    {
        var hex = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(dataJson))).ToLowerInvariant();
        return Mac(secret, $"config|{pcId}|{ts}|{hex}");
    }

    public static bool Equal(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));

    public static string NewSecret() => B64UrlEncode(RandomNumberGenerator.GetBytes(32));

    public static string NewId(int bytes) => B64UrlEncode(RandomNumberGenerator.GetBytes(bytes));
}
```

`FixedTimeEquals`는 길이가 다르면 바로 false를 돌려준다.

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 서명과 시험 벡터 검사"
```

---

### Task 4: 누르기 검사 (PressGuard)

**Files:**
- Create: `agent/PhoneDeck.Core/PressGuard.cs`
- Test: `agent/PhoneDeck.Core.Tests/PressGuardTests.cs`

- [ ] **Step 1: 테스트**

```csharp
// file: agent/PhoneDeck.Core.Tests/PressGuardTests.cs
namespace PhoneDeck.Core.Tests;

public class PressGuardTests
{
    const string Secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    long now = 1_000_000;

    Press Make(long seq, long ts, string button = "b1") =>
        new("pc_x", seq, ts, button, Signer.Press(Secret, "pc_x", seq, ts, button));

    [Fact]
    public void Ok_then_replay()
    {
        var g = new PressGuard(() => now);
        var p = Make(1, now);
        Assert.Null(g.Check(Secret, p));
        Assert.Equal("replay", g.Check(Secret, p));
    }

    [Fact]
    public void Same_seq_different_ts_is_fine()
    {
        var g = new PressGuard(() => now);
        Assert.Null(g.Check(Secret, Make(1, now)));
        Assert.Null(g.Check(Secret, Make(1, now + 1)));
    }

    [Fact]
    public void Bad_sig() =>
        Assert.Equal("bad_sig", new PressGuard(() => now).Check(Secret, Make(1, now) with { ButtonId = "other" }));

    [Fact]
    public void Expired()
    {
        var g = new PressGuard(() => now);
        Assert.Equal("expired", g.Check(Secret, Make(1, now - 30_001)));
        Assert.Equal("expired", g.Check(Secret, Make(2, now + 30_001)));
    }

    [Fact]
    public void Forgets_after_window()
    {
        var g = new PressGuard(() => now);
        var p = Make(1, now);
        Assert.Null(g.Check(Secret, p));
        now += 61_000;
        Assert.Equal("expired", g.Check(Secret, p));
    }
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패, `PressGuard`, `Press` 없음

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/PressGuard.cs
namespace PhoneDeck.Core;

public sealed record Press(string PcId, long Seq, long Ts, string ButtonId, string Sig);

/// 서명, 시각(±30초), 60초 안 같은 서명 거부
public sealed class PressGuard(Func<long> nowMs, long windowMs = 30_000)
{
    readonly Dictionary<string, long> seen = new();
    readonly object gate = new();

    public string? Check(string secret, Press p)
    {
        var expect = Signer.Press(secret, p.PcId, p.Seq, p.Ts, p.ButtonId);
        if (!Signer.Equal(expect, p.Sig)) return "bad_sig";
        var now = nowMs();
        if (Math.Abs(now - p.Ts) > windowMs) return "expired";
        lock (gate)
        {
            foreach (var k in seen.Where(kv => kv.Value < now - 2 * windowMs).Select(kv => kv.Key).ToList())
                seen.Remove(k);
            if (seen.ContainsKey(p.Sig)) return "replay";
            seen[p.Sig] = now;
        }
        return null;
    }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 모두 pass

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 누르기 검사(서명, 시각, 중복)"
```

---

### Task 5: 키 이름 해석 (KeyNames)

**Files:**
- Create: `agent/PhoneDeck.Core/KeyNames.cs`
- Test: `agent/PhoneDeck.Core.Tests/KeyNamesTests.cs`

- [ ] **Step 1: 테스트**

```csharp
// file: agent/PhoneDeck.Core.Tests/KeyNamesTests.cs
namespace PhoneDeck.Core.Tests;

public class KeyNamesTests
{
    [Theory]
    [InlineData("Ctrl+Shift+S", new ushort[] { 0x11, 0x10, 0x53 })]
    [InlineData("ctrl + c", new ushort[] { 0x11, 0x43 })]
    [InlineData("Alt+F4", new ushort[] { 0x12, 0x73 })]
    [InlineData("F24", new ushort[] { 0x87 })]
    [InlineData("Win+Shift+Left", new ushort[] { 0x5B, 0x10, 0x25 })]
    [InlineData("Ctrl++", new ushort[] { 0x11, 0xBB })]
    [InlineData("Ctrl+-", new ushort[] { 0x11, 0xBD })]
    [InlineData("Alt+=", new ushort[] { 0x12, 0xBB })]
    [InlineData("Ctrl+0", new ushort[] { 0x11, 0x30 })]
    [InlineData("PageDown", new ushort[] { 0x22 })]
    [InlineData("B", new ushort[] { 0x42 })]
    public void Parses(string combo, ushort[] want) => Assert.Equal(want, KeyNames.Parse(combo));

    [Theory]
    [InlineData("")]
    [InlineData("Ctrl+")]
    [InlineData("Ctrl+Nope")]
    [InlineData("F25")]
    public void Rejects(string combo) => Assert.Throws<FormatException>(() => KeyNames.Parse(combo));

    [Fact]
    public void Extended() 
    {
        Assert.True(KeyNames.IsExtended(0x25));
        Assert.False(KeyNames.IsExtended(0x41));
    }
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/KeyNames.cs
namespace PhoneDeck.Core;

/// "Ctrl+Shift+S" 같은 키 조합을 윈도우 가상 키 코드 목록으로
public static class KeyNames
{
    static readonly Dictionary<string, ushort> Named = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Ctrl"] = 0x11, ["Shift"] = 0x10, ["Alt"] = 0x12, ["Win"] = 0x5B,
        ["Enter"] = 0x0D, ["Esc"] = 0x1B, ["Tab"] = 0x09, ["Space"] = 0x20,
        ["Backspace"] = 0x08, ["Delete"] = 0x2E, ["Insert"] = 0x2D,
        ["Home"] = 0x24, ["End"] = 0x23, ["PageUp"] = 0x21, ["PageDown"] = 0x22,
        ["Up"] = 0x26, ["Down"] = 0x28, ["Left"] = 0x25, ["Right"] = 0x27,
        ["+"] = 0xBB, ["="] = 0xBB, ["-"] = 0xBD, ["["] = 0xDB, ["]"] = 0xDD,
        [";"] = 0xBA, ["'"] = 0xDE, [","] = 0xBC, ["."] = 0xBE, ["/"] = 0xBF,
        ["\\"] = 0xDC, ["`"] = 0xC0,
    };

    static readonly HashSet<ushort> ExtendedKeys =
        [0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B];

    public static bool IsExtended(ushort vk) => ExtendedKeys.Contains(vk);

    public static IReadOnlyList<ushort> Parse(string combo)
    {
        var raw = combo.Trim();
        var tokens = new List<string>();
        if (raw == "+") tokens.Add("+");
        else if (raw.EndsWith("++"))
        {
            tokens.AddRange(raw[..^2].Split('+'));
            tokens.Add("+");
        }
        else tokens.AddRange(raw.Split('+'));

        var keys = new List<ushort>();
        foreach (var t0 in tokens)
        {
            var t = t0.Trim();
            if (t.Length == 0) throw new FormatException($"빈 키: {combo}");
            keys.Add(One(t) ?? throw new FormatException($"모르는 키: {t}"));
        }
        return keys;
    }

    static ushort? One(string t)
    {
        if (Named.TryGetValue(t, out var vk)) return vk;
        if (t.Length == 1)
        {
            var c = char.ToUpperInvariant(t[0]);
            if (c is >= 'A' and <= 'Z' or >= '0' and <= '9') return c;
        }
        if (t.Length >= 2 && (t[0] is 'F' or 'f') && int.TryParse(t[1..], out var n) && n is >= 1 and <= 24)
            return (ushort)(0x6F + n);
        return null;
    }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 모두 pass

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 키 이름 해석"
```

---

### Task 6: 설정 모델 (DeckConfig, ConfigQuery)

**Files:**
- Create: `agent/PhoneDeck.Core/DeckConfig.cs`
- Test: `agent/PhoneDeck.Core.Tests/DeckConfigTests.cs`

- [ ] **Step 1: 테스트**

```csharp
// file: agent/PhoneDeck.Core.Tests/DeckConfigTests.cs
using System.Text.Json;

namespace PhoneDeck.Core.Tests;

public class DeckConfigTests
{
    const string Sample = """
    {
      "schema": 1, "autoSwitch": true, "defaultProfileId": "p1",
      "profiles": [{
        "id": "p1", "name": "엑셀", "apps": ["EXCEL.EXE"],
        "pages": [{ "id": "pg1", "buttons": [
          null,
          { "id": "b1", "label": "필터", "action": { "keys": "Ctrl+Shift+L", "type": "hotkey", "focus": "EXCEL.EXE" } },
          { "id": "b2", "label": "메모장", "action": { "type": "open", "kind": "program", "target": { "default": "notepad.exe", "pc_home": "C:\\Tools\\np.exe" } } },
          { "id": "b3", "label": "OBS", "action": { "type": "obs", "op": "scene" } },
          { "id": "b4", "label": "인사", "action": { "type": "macro", "steps": [ { "k": "text", "text": "안녕" }, { "k": "wait", "ms": 100 }, { "k": "keys", "keys": "Enter" } ] } },
          { "id": "b5", "label": "음량", "action": { "type": "appVolume", "app": "chrome.exe", "delta": -10 } },
          { "id": "b6", "label": "음소거", "action": { "type": "media", "op": "mute" } }
        ] }]
      }]
    }
    """;

    static DeckConfig Load() => JsonSerializer.Deserialize<DeckConfig>(Sample, Json.Options)!;

    [Fact]
    public void Parses_action_types_even_when_type_is_not_first()
    {
        var c = Load();
        var h = Assert.IsType<HotkeyAction>(ConfigQuery.FindButton(c, "b1")!.Action);
        Assert.Equal("Ctrl+Shift+L", h.Keys);
        Assert.Equal("EXCEL.EXE", h.Focus);
        var m = Assert.IsType<MacroAction>(ConfigQuery.FindButton(c, "b4")!.Action);
        Assert.Equal(["text", "wait", "keys"], m.Steps.Select(s => s.K));
        Assert.Equal(-10, Assert.IsType<AppVolumeAction>(ConfigQuery.FindButton(c, "b5")!.Action).Delta);
        Assert.Equal("mute", Assert.IsType<MediaAction>(ConfigQuery.FindButton(c, "b6")!.Action).Op);
    }

    [Fact]
    public void Unknown_type_falls_back_to_base()
    {
        var a = ConfigQuery.FindButton(Load(), "b3")!.Action;
        Assert.NotNull(a);
        Assert.Equal(typeof(DeckAction), a!.GetType());
    }

    [Fact]
    public void Missing_button_is_null() => Assert.Null(ConfigQuery.FindButton(Load(), "zzz"));

    [Fact]
    public void Open_target_per_pc_then_default()
    {
        var o = Assert.IsType<OpenAction>(ConfigQuery.FindButton(Load(), "b2")!.Action);
        Assert.Equal(@"C:\Tools\np.exe", ConfigQuery.OpenTarget(o, "pc_home"));
        Assert.Equal("notepad.exe", ConfigQuery.OpenTarget(o, "pc_other"));
        Assert.Null(ConfigQuery.OpenTarget(new OpenAction { Kind = "program" }, "pc_home"));
    }
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/DeckConfig.cs
using System.Text.Json.Serialization;

namespace PhoneDeck.Core;

public sealed class DeckConfig
{
    public int Schema { get; set; } = 1;
    public bool AutoSwitch { get; set; } = true;
    public string? DefaultProfileId { get; set; }
    public List<Profile> Profiles { get; set; } = [];
}

public sealed class Profile
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<string> Apps { get; set; } = [];
    public List<Page> Pages { get; set; } = [];
}

public sealed class Page
{
    public string Id { get; set; } = "";
    public List<Button?> Buttons { get; set; } = [];
}

public sealed class Button
{
    public string Id { get; set; } = "";
    public string Label { get; set; } = "";
    public string? Icon { get; set; }
    public string? Color { get; set; }
    public DeckAction? Action { get; set; }
}

[JsonPolymorphic(TypeDiscriminatorPropertyName = "type",
    UnknownDerivedTypeHandling = JsonUnknownDerivedTypeHandling.FallBackToBaseType)]
[JsonDerivedType(typeof(HotkeyAction), "hotkey")]
[JsonDerivedType(typeof(MacroAction), "macro")]
[JsonDerivedType(typeof(OpenAction), "open")]
[JsonDerivedType(typeof(MediaAction), "media")]
[JsonDerivedType(typeof(AppVolumeAction), "appVolume")]
[JsonDerivedType(typeof(FolderAction), "folder")]
[JsonDerivedType(typeof(TimerAction), "timer")]
public class DeckAction
{
    /// 키를 보내기 전에 앞으로 가져올 프로그램 exe 이름 (hotkey, macro)
    public string? Focus { get; set; }
}

public sealed class HotkeyAction : DeckAction
{
    public string Keys { get; set; } = "";
}

public sealed class MacroStep
{
    public string K { get; set; } = "";
    public string? Keys { get; set; }
    public string? Text { get; set; }
    public int Ms { get; set; }
}

public sealed class MacroAction : DeckAction
{
    public List<MacroStep> Steps { get; set; } = [];
}

public sealed class OpenAction : DeckAction
{
    public string Kind { get; set; } = "";
    public Dictionary<string, string> Target { get; set; } = [];
}

public sealed class MediaAction : DeckAction
{
    public string Op { get; set; } = "";
}

public sealed class AppVolumeAction : DeckAction
{
    public string App { get; set; } = "";
    public int Delta { get; set; }
}

public sealed class FolderAction : DeckAction
{
    public string PageId { get; set; } = "";
}

public sealed class TimerAction : DeckAction
{
    public int Seconds { get; set; }
}

public static class ConfigQuery
{
    public static Button? FindButton(DeckConfig c, string id) =>
        c.Profiles.SelectMany(p => p.Pages).SelectMany(pg => pg.Buttons).FirstOrDefault(b => b?.Id == id);

    public static string? OpenTarget(OpenAction a, string pcId)
    {
        if (a.Target.TryGetValue(pcId, out var t) && !string.IsNullOrWhiteSpace(t)) return t;
        if (a.Target.TryGetValue("default", out var d) && !string.IsNullOrWhiteSpace(d)) return d;
        return null;
    }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 모두 pass. `FallBackToBaseType`이 동작하지 않아 "obs"에서 예외가 나면 `DeckAction`이 abstract가 아닌지 확인한다.

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 설정 모델과 버튼 찾기"
```

---

### Task 7: 저장 (Settings, ConfigCache, Store)

**Files:**
- Create: `agent/PhoneDeck.Core/Store.cs`
- Test: `agent/PhoneDeck.Core.Tests/StoreTests.cs`

- [ ] **Step 1: 테스트**

```csharp
// file: agent/PhoneDeck.Core.Tests/StoreTests.cs
using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

public class StoreTests
{
    [Fact]
    public void Creates_identity_once()
    {
        var dir = TestUtil.TempDir();
        var a = new Store(dir).LoadSettings("MY-PC");
        Assert.Matches("^pc_[A-Za-z0-9_-]{12}$", a.PcId);
        Assert.Equal("MY-PC", a.PcName);
        Assert.Equal(8765, a.Port);
        var b = new Store(dir).LoadSettings("OTHER");
        Assert.Equal(a.PcId, b.PcId);
        Assert.Equal(a.PcSecret, b.PcSecret);
    }

    [Fact]
    public void Settings_round_trip_korean()
    {
        var dir = TestUtil.TempDir();
        var st = new Store(dir);
        var s = st.LoadSettings("PC");
        s.PcName = "교실 PC";
        s.Allowed.Add(@"C:\프로그램\a.exe");
        st.SaveSettings(s);
        var r = new Store(dir).LoadSettings("PC");
        Assert.Equal("교실 PC", r.PcName);
        Assert.Equal([@"C:\프로그램\a.exe"], r.Allowed);
    }

    [Fact]
    public void Config_round_trip_and_default()
    {
        var dir = TestUtil.TempDir();
        var st = new Store(dir);
        Assert.Equal(0, st.LoadConfig().Version);
        st.SaveConfig(new ConfigCache { Version = 3, Data = JsonNode.Parse("""{"a":"한글"}"""), Dirty = true });
        var c = new Store(dir).LoadConfig();
        Assert.Equal(3, c.Version);
        Assert.True(c.Dirty);
        Assert.Equal("한글", (string)c.Data!["a"]!);
    }

    [Fact]
    public void Broken_config_file_gives_empty()
    {
        var dir = TestUtil.TempDir();
        File.WriteAllText(Path.Combine(dir, "config.json"), "{not json");
        Assert.Null(new Store(dir).LoadConfig().Data);
    }
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/Store.cs
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

public sealed class Settings
{
    public string PcId { get; set; } = "";
    public string PcSecret { get; set; } = "";
    public string PcName { get; set; } = "";
    public string RelayUrl { get; set; } = "https://phone-deck-relay.phone-deck-relay.workers.dev";
    public string WebUrl { get; set; } = "https://deck.bgnl.kr";
    public string? UserId { get; set; }
    public string? PcToken { get; set; }
    public int Port { get; set; } = 8765;
    public List<string> Allowed { get; set; } = [];
}

public sealed class ConfigCache
{
    public long Version { get; set; }
    public JsonNode? Data { get; set; }
    public bool Dirty { get; set; }
}

/// %APPDATA%\PhoneDeck 아래 settings.json, config.json
public sealed class Store
{
    readonly string dir;
    readonly object gate = new();

    public Store(string dir)
    {
        this.dir = dir;
        Directory.CreateDirectory(dir);
    }

    public Settings LoadSettings(string machineName)
    {
        var s = Read<Settings>("settings.json");
        if (s == null || s.PcId == "" || s.PcSecret == "")
        {
            s = new Settings { PcId = "pc_" + Signer.NewId(9), PcSecret = Signer.NewSecret(), PcName = machineName };
            SaveSettings(s);
        }
        return s;
    }

    public void SaveSettings(Settings s) => Write("settings.json", s);

    public ConfigCache LoadConfig() => Read<ConfigCache>("config.json") ?? new ConfigCache();

    public void SaveConfig(ConfigCache c) => Write("config.json", c);

    T? Read<T>(string name) where T : class
    {
        var p = Path.Combine(dir, name);
        if (!File.Exists(p)) return null;
        try { return JsonSerializer.Deserialize<T>(File.ReadAllText(p), Json.Options); }
        catch (JsonException) { return null; }
    }

    void Write<T>(string name, T value)
    {
        lock (gate)
        {
            var p = Path.Combine(dir, name);
            var tmp = p + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(value, Json.Indented));
            File.Move(tmp, p, true);
        }
    }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 모두 pass

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 설정과 버튼 설정 저장"
```

---

### Task 8: 신호 처리 엔진 (Engine)

**Files:**
- Create: `agent/PhoneDeck.Core/Engine.cs`
- Test: `agent/PhoneDeck.Core.Tests/EngineTests.cs`

엔진은 들어오는 메시지(중계, 직접 연결)를 처리하고 나가는 메시지를 이벤트로 내보낸다. 실제 실행은 `IExecutor`에 맡긴다.

- [ ] **Step 1: 테스트**

```csharp
// file: agent/PhoneDeck.Core.Tests/EngineTests.cs
using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

public class EngineTests
{
    const string Secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    long now = 5_000_000;

    sealed class FakeExec : IExecutor
    {
        public List<string> Ran = [];
        public string? Reply;
        public Task<string?> ExecuteAsync(Button b, DeckAction a) { Ran.Add(b.Id); return Task.FromResult(Reply); }
    }

    static readonly JsonNode SampleConfig = JsonNode.Parse("""
      {"schema":1,"profiles":[{"id":"p","name":"기본","apps":[],"pages":[{"id":"g","buttons":[
        {"id":"b1","label":"복사","action":{"type":"hotkey","keys":"Ctrl+C"}}]}]}]}
      """)!;

    (Engine e, FakeExec x, Settings s, ConfigCache c, List<string> relay, List<string> direct, int[] saves) Make(bool withConfig = true)
    {
        var s = new Settings { PcId = "pc_x", PcSecret = Secret, PcName = "집 PC" };
        var c = new ConfigCache { Version = 4, Data = withConfig ? SampleConfig.DeepClone() : null };
        var x = new FakeExec();
        var saves = new int[1];
        var e = new Engine(s, c, () => saves[0]++, x, () => now);
        var relay = new List<string>();
        var direct = new List<string>();
        e.ToRelay += relay.Add;
        e.ToDirect += direct.Add;
        return (e, x, s, c, relay, direct, saves);
    }

    string PressJson(long seq, string button = "b1", long? ts = null, string pcId = "pc_x")
    {
        var t = ts ?? now;
        return new JsonObject
        {
            ["t"] = "press", ["pcId"] = pcId, ["seq"] = seq, ["ts"] = t, ["buttonId"] = button,
            ["sig"] = Signer.Press(Secret, pcId, seq, t, button),
        }.ToJsonString();
    }

    static JsonObject J(string s) => JsonNode.Parse(s)!.AsObject();

    [Fact]
    public async Task Relay_press_runs_and_replies_result()
    {
        var (e, x, _, _, relay, _, _) = Make();
        await e.OnRelayMessageAsync(PressJson(7));
        Assert.Equal(["b1"], x.Ran);
        Assert.Equal("""{"t":"result","pcId":"pc_x","seq":7,"ok":true}""", relay.Single());
    }

    [Fact]
    public async Task Executor_reason_is_passed_back()
    {
        var (e, x, _, _, _, _, _) = Make();
        x.Reply = "app_not_found";
        var replies = (await e.OnDirectMessageAsync(PressJson(1))).ToList();
        Assert.Equal("app_not_found", (string)J(replies.Single())["reason"]!);
        Assert.False((bool)J(replies.Single())["ok"]!);
    }

    [Theory]
    [InlineData("nope", "unknown_button")]
    public async Task Unknown_button(string button, string reason)
    {
        var (e, x, _, _, _, _, _) = Make();
        var r = J((await e.OnDirectMessageAsync(PressJson(1, button))).Single());
        Assert.Equal(reason, (string)r["reason"]!);
        Assert.Empty(x.Ran);
    }

    [Fact]
    public async Task Bad_sig_wrong_pc_and_replay()
    {
        var (e, x, _, _, _, _, _) = Make();
        var bad = J(PressJson(1));
        bad["sig"] = "x";
        Assert.Equal("bad_sig", (string)J((await e.OnDirectMessageAsync(bad.ToJsonString())).Single())["reason"]!);
        Assert.Equal("bad_sig", (string)J((await e.OnDirectMessageAsync(PressJson(1, pcId: "pc_other"))).Single())["reason"]!);
        var ok = PressJson(2);
        await e.OnDirectMessageAsync(ok);
        Assert.Equal("replay", (string)J((await e.OnDirectMessageAsync(ok)).Single())["reason"]!);
        Assert.Single(x.Ran);
    }

    [Fact]
    public async Task Direct_hello_returns_pcs_and_config()
    {
        var (e, _, _, _, _, _, _) = Make();
        var r = (await e.OnDirectMessageAsync("""{"t":"hello"}""")).Select(J).ToList();
        Assert.Equal("pcs", (string)r[0]["t"]!);
        Assert.Equal("집 PC", (string)r[0]["list"]![0]!["name"]!);
        Assert.True((bool)r[0]["list"]![0]!["online"]!);
        Assert.Equal("config", (string)r[1]["t"]!);
        Assert.Equal(4, (long)r[1]["version"]!);
    }

    string ConfigPut(string dataJson, long? ts = null)
    {
        var t = ts ?? now;
        return new JsonObject { ["t"] = "config:put", ["dataJson"] = dataJson, ["ts"] = t, ["sig"] = Signer.Config(Secret, "pc_x", t, dataJson) }.ToJsonString();
    }

    [Fact]
    public async Task Direct_config_put_offline_saves_dirty_and_broadcasts()
    {
        var (e, _, _, c, relay, direct, saves) = Make();
        await e.OnDirectMessageAsync(ConfigPut("""{"schema":1,"profiles":[]}"""));
        Assert.Equal(5, c.Version);
        Assert.True(c.Dirty);
        Assert.Equal(1, saves[0]);
        Assert.Equal("config", (string)J(direct.Single())["t"]!);
        Assert.Empty(relay);
    }

    [Fact]
    public async Task Direct_config_put_bad_sig_ignored()
    {
        var (e, _, _, c, _, direct, _) = Make();
        var m = J(ConfigPut("{}"));
        m["dataJson"] = """{"evil":1}""";
        await e.OnDirectMessageAsync(m.ToJsonString());
        Assert.Equal(4, c.Version);
        Assert.Empty(direct);
    }

    [Fact]
    public async Task Direct_config_put_online_also_goes_to_relay()
    {
        var (e, _, _, _, relay, _, _) = Make();
        await e.OnRelayConnectedAsync();
        relay.Clear();
        await e.OnDirectMessageAsync(ConfigPut("""{"x":1}"""));
        Assert.Equal("""{"t":"config:put","data":{"x":1}}""", relay.Single());
    }

    [Fact]
    public async Task Relay_config_clears_dirty_and_broadcasts()
    {
        var (e, _, _, c, _, direct, _) = Make();
        c.Dirty = true;
        await e.OnRelayMessageAsync("""{"t":"config","version":9,"data":{"schema":1,"profiles":[]}}""");
        Assert.Equal(9, c.Version);
        Assert.False(c.Dirty);
        Assert.Equal(9, (long)J(direct.Single())["version"]!);
    }

    [Fact]
    public async Task Relay_connect_pushes_dirty_before_hello_and_sends_app()
    {
        var (e, _, _, c, relay, _, _) = Make();
        c.Dirty = true;
        e.OnAppChanged("EXCEL.exe");
        await e.OnRelayConnectedAsync();
        Assert.Equal(["config:put", "hello", "app"], relay.Select(r => (string)J(r)["t"]!));
    }

    [Fact]
    public async Task App_change_goes_to_direct_and_relay_once()
    {
        var (e, _, _, _, relay, direct, _) = Make();
        await e.OnRelayConnectedAsync();
        relay.Clear();
        e.OnAppChanged("EXCEL.exe");
        e.OnAppChanged("EXCEL.exe");
        Assert.Equal("""{"t":"app","app":"EXCEL.exe"}""", relay.Single());
        Assert.Equal("""{"t":"app","pcId":"pc_x","app":"EXCEL.exe"}""", direct.Single());
    }

    [Fact]
    public async Task Garbage_is_ignored()
    {
        var (e, _, _, _, relay, _, _) = Make();
        await e.OnRelayMessageAsync("not json");
        await e.OnRelayMessageAsync("[1,2]");
        var r = await e.OnDirectMessageAsync("""{"t":"press"}""");
        Assert.Equal("bad_sig", (string)J(r.Single())["reason"]!);
        Assert.Empty(relay);
    }
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/Engine.cs
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

public interface IExecutor
{
    /// 성공이면 null, 실패면 PROTOCOL.md의 reason 값
    Task<string?> ExecuteAsync(Button button, DeckAction action);
}

public sealed class Engine
{
    readonly Settings settings;
    readonly ConfigCache cache;
    readonly Action saveCache;
    readonly IExecutor exec;
    readonly Func<long> now;
    readonly PressGuard guard;
    readonly SemaphoreSlim gate = new(1, 1);
    DeckConfig? parsed;

    public event Action<string>? ToRelay;
    public event Action<string>? ToDirect;
    public string CurrentApp { get; private set; } = "";
    public bool RelayConnected { get; private set; }

    public Engine(Settings settings, ConfigCache cache, Action saveCache, IExecutor exec, Func<long> nowMs)
    {
        this.settings = settings;
        this.cache = cache;
        this.saveCache = saveCache;
        this.exec = exec;
        now = nowMs;
        guard = new PressGuard(nowMs);
        Reparse();
    }

    void Reparse()
    {
        parsed = null;
        if (cache.Data is JsonObject)
        {
            try { parsed = cache.Data.Deserialize<DeckConfig>(Json.Options); }
            catch (JsonException) { }
        }
    }

    static JsonObject? Parse(string json)
    {
        try { return JsonNode.Parse(json) as JsonObject; }
        catch (JsonException) { return null; }
    }

    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    static long Num(JsonNode? n)
    {
        if (n is not JsonValue v) return 0;
        if (v.TryGetValue<long>(out var l)) return l;
        if (v.TryGetValue<double>(out var d)) return (long)d;
        return 0;
    }

    public string ConfigMsg() => new JsonObject
    {
        ["t"] = "config", ["version"] = cache.Version, ["data"] = cache.Data?.DeepClone(),
    }.ToJsonString();

    string PcsMsg() => new JsonObject
    {
        ["t"] = "pcs",
        ["list"] = new JsonArray(new JsonObject
        {
            ["pcId"] = settings.PcId, ["name"] = settings.PcName, ["online"] = true, ["app"] = CurrentApp,
        }),
    }.ToJsonString();

    // ---- 중계 ----

    public async Task OnRelayConnectedAsync()
    {
        await gate.WaitAsync();
        try
        {
            RelayConnected = true;
            if (cache.Dirty && cache.Data != null)
                ToRelay?.Invoke(new JsonObject { ["t"] = "config:put", ["data"] = cache.Data.DeepClone() }.ToJsonString());
            ToRelay?.Invoke("""{"t":"hello"}""");
            if (CurrentApp != "")
                ToRelay?.Invoke(new JsonObject { ["t"] = "app", ["app"] = CurrentApp }.ToJsonString());
        }
        finally { gate.Release(); }
    }

    public void OnRelayDisconnected() => RelayConnected = false;

    public async Task OnRelayMessageAsync(string json)
    {
        var m = Parse(json);
        if (m == null) return;
        switch (Str(m["t"]))
        {
            case "press":
                ToRelay?.Invoke(await HandlePressAsync(m));
                break;
            case "config":
                await gate.WaitAsync();
                try
                {
                    cache.Version = Num(m["version"]);
                    cache.Data = m["data"]?.DeepClone();
                    cache.Dirty = false;
                    saveCache();
                    Reparse();
                }
                finally { gate.Release(); }
                ToDirect?.Invoke(ConfigMsg());
                break;
        }
    }

    // ---- 직접 연결 ----

    /// 보낸 폰에게만 돌려줄 메시지들
    public async Task<IReadOnlyList<string>> OnDirectMessageAsync(string json)
    {
        var m = Parse(json);
        if (m == null) return [];
        switch (Str(m["t"]))
        {
            case "hello": return [PcsMsg(), ConfigMsg()];
            case "press": return [await HandlePressAsync(m)];
            case "config:put": await HandleDirectConfigAsync(m); return [];
            default: return [];
        }
    }

    async Task HandleDirectConfigAsync(JsonObject m)
    {
        var dataJson = Str(m["dataJson"]);
        var ts = Num(m["ts"]);
        var sig = Str(m["sig"]) ?? "";
        if (dataJson == null || dataJson.Length > 256_000) return;
        if (!Signer.Equal(Signer.Config(settings.PcSecret, settings.PcId, ts, dataJson), sig)) return;
        if (Math.Abs(now() - ts) > 300_000) return;
        JsonNode? data;
        try { data = JsonNode.Parse(dataJson); }
        catch (JsonException) { return; }
        if (data is not JsonObject) return;

        await gate.WaitAsync();
        try
        {
            cache.Version += 1;
            cache.Data = data;
            cache.Dirty = true;
            saveCache();
            Reparse();
            if (RelayConnected)
                ToRelay?.Invoke(new JsonObject { ["t"] = "config:put", ["data"] = data.DeepClone() }.ToJsonString());
        }
        finally { gate.Release(); }
        ToDirect?.Invoke(ConfigMsg());
    }

    // ---- 공통 ----

    async Task<string> HandlePressAsync(JsonObject m)
    {
        var seq = Num(m["seq"]);
        string Result(bool ok, string? reason)
        {
            var o = new JsonObject { ["t"] = "result", ["pcId"] = settings.PcId, ["seq"] = seq, ["ok"] = ok };
            if (reason != null) o["reason"] = reason;
            return o.ToJsonString();
        }

        var p = new Press(Str(m["pcId"]) ?? "", seq, Num(m["ts"]), Str(m["buttonId"]) ?? "", Str(m["sig"]) ?? "");
        if (p.PcId != settings.PcId) return Result(false, "bad_sig");
        var bad = guard.Check(settings.PcSecret, p);
        if (bad != null) return Result(false, bad);

        var button = parsed == null ? null : ConfigQuery.FindButton(parsed, p.ButtonId);
        if (button?.Action == null) return Result(false, "unknown_button");

        await gate.WaitAsync();
        try
        {
            var reason = await exec.ExecuteAsync(button, button.Action);
            return Result(reason == null, reason);
        }
        catch (Exception) { return Result(false, "failed"); }
        finally { gate.Release(); }
    }

    public void OnAppChanged(string app)
    {
        if (app == CurrentApp) return;
        CurrentApp = app;
        if (RelayConnected) ToRelay?.Invoke(new JsonObject { ["t"] = "app", ["app"] = app }.ToJsonString());
        ToDirect?.Invoke(new JsonObject { ["t"] = "app", ["pcId"] = settings.PcId, ["app"] = app }.ToJsonString());
    }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 모두 pass

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 신호 처리 엔진"
```

---

### Task 9: 작은 HTTP 도구 (MiniHttp, WsRead)

**Files:**
- Create: `agent/PhoneDeck.Core/MiniHttp.cs`, `agent/PhoneDeck.Core/WsRead.cs`
- Test: `agent/PhoneDeck.Core.Tests/MiniHttpTests.cs`

- [ ] **Step 1: 테스트**

```csharp
// file: agent/PhoneDeck.Core.Tests/MiniHttpTests.cs
using System.Text;

namespace PhoneDeck.Core.Tests;

public class MiniHttpTests
{
    [Fact]
    public void Accept_key_rfc6455_example() =>
        Assert.Equal("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", MiniHttp.AcceptKey("dGhlIHNhbXBsZSBub25jZQ=="));

    [Fact]
    public void Parses_head()
    {
        var h = MiniHttp.ParseHead("GET /ws?role=phone&pc=pc_1&sig=a%2Bb HTTP/1.1\r\nHost: x\r\nSec-WebSocket-Key: k==\r\n\r\n")!;
        Assert.Equal("GET", h.Method);
        Assert.Equal("/ws", h.Path);
        Assert.Equal("phone", h.Query("role"));
        Assert.Equal("a+b", h.Query("sig"));
        Assert.Equal("k==", h.Header("sec-websocket-key"));
        Assert.Null(h.Query("nope"));
    }

    [Fact]
    public void Bad_head_is_null() => Assert.Null(MiniHttp.ParseHead("garbage\r\n\r\n"));

    [Fact]
    public async Task Reads_head_and_body_from_stream()
    {
        var raw = "POST /api/local/rename HTTP/1.1\r\nContent-Length: 6\r\n\r\n{\"a\":1}";
        using var ms = new MemoryStream(Encoding.UTF8.GetBytes(raw));
        var h = (await MiniHttp.ReadHeadAsync(ms))!;
        Assert.Equal("/api/local/rename", h.Path);
        Assert.Equal("{\"a\":1", Encoding.UTF8.GetString(await MiniHttp.ReadBodyAsync(ms, h)));
    }

    [Theory]
    [InlineData("/a.html", "text/html; charset=utf-8")]
    [InlineData("/x/y.js", "text/javascript; charset=utf-8")]
    [InlineData("/s.css", "text/css; charset=utf-8")]
    [InlineData("/i.svg", "image/svg+xml")]
    [InlineData("/m.webmanifest", "application/manifest+json")]
    [InlineData("/f.bin", "application/octet-stream")]
    public void Content_types(string path, string type) => Assert.Equal(type, MiniHttp.ContentType(path));
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/MiniHttp.cs
using System.Security.Cryptography;
using System.Text;

namespace PhoneDeck.Core;

public sealed record HttpHead(string Method, string Path, Dictionary<string, string> QueryMap, Dictionary<string, string> Headers)
{
    public string? Header(string name) => Headers.TryGetValue(name, out var v) ? v : null;
    public string? Query(string name) => QueryMap.TryGetValue(name, out var v) ? v : null;
}

public static class MiniHttp
{
    public static string AcceptKey(string key) =>
        Convert.ToBase64String(SHA1.HashData(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));

    public static HttpHead? ParseHead(string text)
    {
        var lines = text.Split("\r\n");
        var first = lines[0].Split(' ');
        if (first.Length < 3 || !first[2].StartsWith("HTTP/")) return null;
        var target = first[1];
        var qi = target.IndexOf('?');
        var path = qi < 0 ? target : target[..qi];
        var qs = qi < 0 ? "" : target[(qi + 1)..];
        var q = new Dictionary<string, string>();
        foreach (var part in qs.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var eq = part.IndexOf('=');
            var k = eq < 0 ? part : part[..eq];
            var v = eq < 0 ? "" : part[(eq + 1)..];
            q[Uri.UnescapeDataString(k)] = Uri.UnescapeDataString(v);
        }
        var h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var line in lines.Skip(1))
        {
            var c = line.IndexOf(':');
            if (c > 0) h[line[..c].Trim()] = line[(c + 1)..].Trim();
        }
        return new HttpHead(first[0], Uri.UnescapeDataString(path), q, h);
    }

    public static async Task<HttpHead?> ReadHeadAsync(Stream s, int max = 16_384)
    {
        var buf = new List<byte>(512);
        var one = new byte[1];
        while (buf.Count < max)
        {
            if (await s.ReadAsync(one) == 0) return null;
            buf.Add(one[0]);
            var n = buf.Count;
            if (n >= 4 && buf[n - 4] == '\r' && buf[n - 3] == '\n' && buf[n - 2] == '\r' && buf[n - 1] == '\n')
                return ParseHead(Encoding.Latin1.GetString(buf.ToArray()));
        }
        return null;
    }

    public static async Task<byte[]> ReadBodyAsync(Stream s, HttpHead head, int max = 300_000)
    {
        if (!int.TryParse(head.Header("content-length"), out var len) || len <= 0) return [];
        if (len > max) throw new InvalidDataException("body too large");
        var body = new byte[len];
        await s.ReadExactlyAsync(body);
        return body;
    }

    static string Reason(int status) => status switch
    {
        200 => "OK", 204 => "No Content", 400 => "Bad Request", 401 => "Unauthorized", 403 => "Forbidden",
        404 => "Not Found", 405 => "Method Not Allowed", _ => "Error",
    };

    public static async Task WriteAsync(Stream s, int status, string type, byte[] body)
    {
        var head = $"HTTP/1.1 {status} {Reason(status)}\r\nContent-Type: {type}\r\nContent-Length: {body.Length}\r\n" +
                   "Cache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n";
        await s.WriteAsync(Encoding.ASCII.GetBytes(head));
        await s.WriteAsync(body);
        await s.FlushAsync();
    }

    public static string ContentType(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".webmanifest" => "application/manifest+json",
        ".woff2" => "font/woff2",
        _ => "application/octet-stream",
    };
}
```

```csharp
// file: agent/PhoneDeck.Core/WsRead.cs
using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Text;

namespace PhoneDeck.Core;

public static class WsRead
{
    /// 텍스트 메시지를 하나씩. 닫히거나 300KB를 넘으면 끝난다.
    public static async IAsyncEnumerable<string> Messages(WebSocket ws, [EnumeratorCancellation] CancellationToken ct = default)
    {
        var buf = new byte[16_384];
        using var ms = new MemoryStream();
        while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
        {
            WebSocketReceiveResult r;
            try { r = await ws.ReceiveAsync(buf, ct); }
            catch (Exception) { yield break; }
            if (r.MessageType == WebSocketMessageType.Close)
            {
                try { await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None); } catch { }
                yield break;
            }
            ms.Write(buf, 0, r.Count);
            if (ms.Length > 300_000) yield break;
            if (!r.EndOfMessage) continue;
            if (r.MessageType == WebSocketMessageType.Text) yield return Encoding.UTF8.GetString(ms.ToArray());
            ms.SetLength(0);
        }
    }

    public static Task SendAsync(WebSocket ws, string text, CancellationToken ct = default) =>
        ws.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, true, ct);
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 모두 pass

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 작은 HTTP 도구와 WebSocket 읽기"
```

---

### Task 10: 짝짓기, 로컬 API, 주소 목록

**Files:**
- Create: `agent/PhoneDeck.Core/NetAddresses.cs`, `agent/PhoneDeck.Core/PairingClient.cs`, `agent/PhoneDeck.Core/LocalApi.cs`

이 셋은 Task 11의 서버 테스트에서 함께 시험한다(짝짓기는 실제 중계와 Task 15에서).

- [ ] **Step 1: 구현**

```csharp
// file: agent/PhoneDeck.Core/NetAddresses.cs
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace PhoneDeck.Core;

public sealed record LocalAddress(string Kind, string Ip, string Name);

public static class NetAddresses
{
    static readonly string[] SkipWords = ["Virtual", "Hyper-V", "VMware", "VirtualBox", "Loopback", "WSL", "Bluetooth"];

    public static string Classify(string description, string ip) =>
        description.Contains("Apple Mobile Device", StringComparison.OrdinalIgnoreCase) || ip.StartsWith("172.20.10.")
            ? "usb" : "wifi";

    public static List<LocalAddress> List()
    {
        var list = new List<LocalAddress>();
        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            if (SkipWords.Any(w => ni.Description.Contains(w, StringComparison.OrdinalIgnoreCase))) continue;
            foreach (var ua in ni.GetIPProperties().UnicastAddresses)
            {
                if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                var ip = ua.Address.ToString();
                if (ip.StartsWith("169.254.")) continue;
                list.Add(new LocalAddress(Classify(ni.Description, ip), ip, ni.Name));
            }
        }
        return list;
    }

    /// USB 핫스팟 연결에 게이트웨이가 있으면 PC 인터넷이 폰 데이터를 쓸 수 있다
    public static bool UsbHasGateway()
    {
        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up) continue;
            var props = ni.GetIPProperties();
            var isUsb = props.UnicastAddresses.Any(u => Classify(ni.Description, u.Address.ToString()) == "usb");
            if (isUsb && props.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(System.Net.IPAddress.Any)))
                return true;
        }
        return false;
    }
}
```

```csharp
// file: agent/PhoneDeck.Core/PairingClient.cs
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

public sealed class PairingState
{
    public string State { get; set; } = "waiting"; // waiting | done | expired | error
    public string Code { get; set; } = "";
    public string PairId { get; set; } = "";
    public long ExpiresAt { get; set; }
}

/// 중계 짝짓기: start 후 2초마다 status
public sealed class PairingClient(Settings settings, Action saveSettings, Action onPaired, HttpClient? http = null)
{
    readonly HttpClient http = http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
    CancellationTokenSource? cts;
    public PairingState? Current { get; private set; }

    public async Task StartAsync()
    {
        cts?.Cancel();
        cts = new CancellationTokenSource();
        var res = await http.PostAsJsonAsync($"{settings.RelayUrl}/api/pair/start",
            new { pcName = settings.PcName, pcSecret = settings.PcSecret, pcId = settings.PcId });
        res.EnsureSuccessStatusCode();
        var b = (await res.Content.ReadFromJsonAsync<JsonObject>())!;
        Current = new PairingState
        {
            Code = (string)b["code"]!, PairId = (string)b["pairId"]!, ExpiresAt = (long)b["expiresAt"]!,
        };
        _ = PollAsync(Current, cts.Token);
    }

    async Task PollAsync(PairingState p, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await Task.Delay(2000, ct); } catch (OperationCanceledException) { return; }
            try
            {
                var b = await http.GetFromJsonAsync<JsonObject>(
                    $"{settings.RelayUrl}/api/pair/status?pairId={Uri.EscapeDataString(p.PairId)}", ct);
                var state = (string?)b?["state"];
                if (state == "done")
                {
                    settings.UserId = (string)b!["userId"]!;
                    settings.PcToken = (string)b["pcToken"]!;
                    saveSettings();
                    p.State = "done";
                    onPaired();
                    return;
                }
                if (state == "expired") { p.State = "expired"; return; }
            }
            catch (OperationCanceledException) { return; }
            catch (Exception) { /* 네트워크 오류는 다음 차례에 다시 */ }
        }
    }
}
```

```csharp
// file: agent/PhoneDeck.Core/LocalApi.cs
using System.Text;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

/// PC 창(WebView2) 전용 API. 인증은 LocalServer가 한다.
public sealed class LocalApi(Settings settings, Action saveSettings, PairingClient pairing,
    Func<bool> relayConnected, Action relayChanged, Func<List<LocalAddress>>? addresses = null, Func<bool>? usbGateway = null)
{
    readonly Func<List<LocalAddress>> addresses = addresses ?? NetAddresses.List;
    readonly Func<bool> usbGateway = usbGateway ?? NetAddresses.UsbHasGateway;

    public string StateJson()
    {
        var addrs = addresses();
        var p = pairing.Current;
        var warnings = new JsonArray();
        if (usbGateway()) warnings.Add("usb_internet");
        if (addrs.Count == 0) warnings.Add("no_network");
        return new JsonObject
        {
            ["pcId"] = settings.PcId,
            ["pcName"] = settings.PcName,
            ["port"] = settings.Port,
            ["relay"] = new JsonObject
            {
                ["url"] = settings.RelayUrl, ["paired"] = settings.UserId != null, ["connected"] = relayConnected(),
            },
            ["pairing"] = p == null ? null : new JsonObject
            {
                ["state"] = p.State, ["code"] = p.Code, ["pairId"] = p.PairId, ["expiresAt"] = p.ExpiresAt,
            },
            ["relayQr"] = p == null ? null : $"{settings.WebUrl}/#pair={p.PairId}",
            ["addresses"] = new JsonArray(addrs.Select(a => (JsonNode)new JsonObject
            {
                ["kind"] = a.Kind, ["ip"] = a.Ip, ["name"] = a.Name,
                ["qr"] = $"http://{a.Ip}:{settings.Port}/#direct={settings.PcId}.{settings.PcSecret}",
            }).ToArray()),
            ["warnings"] = warnings,
        }.ToJsonString();
    }

    public async Task<(int status, string json)> HandleAsync(string method, string path, byte[] body)
    {
        try
        {
            switch (method, path)
            {
                case ("GET", "/api/local/state"):
                    return (200, StateJson());
                case ("POST", "/api/local/pair/start"):
                    await pairing.StartAsync();
                    return (200, StateJson());
                case ("POST", "/api/local/rename"):
                {
                    var name = (string?)JsonNode.Parse(Encoding.UTF8.GetString(body))?["name"];
                    name = name?.Trim();
                    if (string.IsNullOrEmpty(name) || name.Length > 60) return (400, """{"error":"bad_request"}""");
                    settings.PcName = name;
                    saveSettings();
                    return (200, StateJson());
                }
                case ("POST", "/api/local/relay/forget"):
                    settings.UserId = null;
                    settings.PcToken = null;
                    saveSettings();
                    relayChanged();
                    return (200, StateJson());
                default:
                    return (404, """{"error":"not_found"}""");
            }
        }
        catch (HttpRequestException) { return (502, """{"error":"relay_unreachable"}"""); }
        catch (System.Text.Json.JsonException) { return (400, """{"error":"bad_request"}"""); }
    }
}
```

- [ ] **Step 2: 빌드 확인**

Run: `cd agent && dotnet build`
Expected: 성공

- [ ] **Step 3: Commit**

```bash
git add agent
git commit -m "feat(agent): 중계 짝짓기, 로컬 API, 주소 목록"
```

---

### Task 11: 로컬 서버 (정적 파일, 직접 연결, 로컬 API)

**Files:**
- Create: `agent/PhoneDeck.Core/LocalServer.cs`
- Test: `agent/PhoneDeck.Core.Tests/LocalServerTests.cs`

- [ ] **Step 1: 테스트**

```csharp
// file: agent/PhoneDeck.Core.Tests/LocalServerTests.cs
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

public class LocalServerTests : IDisposable
{
    const string Secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    readonly Settings settings = new() { PcId = "pc_srv", PcSecret = Secret, PcName = "서버 PC", Port = 0 };
    readonly LocalServer server;
    readonly Engine engine;
    readonly List<string> ran = [];
    readonly HttpClient http = new();

    sealed class Exec(List<string> ran) : IExecutor
    {
        public Task<string?> ExecuteAsync(Button b, DeckAction a) { ran.Add(b.Id); return Task.FromResult<string?>(null); }
    }

    public LocalServerTests()
    {
        var cache = new ConfigCache
        {
            Data = JsonNode.Parse("""{"profiles":[{"id":"p","pages":[{"id":"g","buttons":[{"id":"b1","label":"x","action":{"type":"media","op":"mute"}}]}]}]}"""),
        };
        engine = new Engine(settings, cache, () => { }, new Exec(ran), () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        var pairing = new PairingClient(settings, () => { }, () => { });
        var api = new LocalApi(settings, () => { }, pairing, () => false, () => { }, () => [new LocalAddress("wifi", "192.168.0.5", "Wi-Fi")], () => false);
        var files = new Dictionary<string, byte[]> { ["/index.html"] = Encoding.UTF8.GetBytes("<p>폰</p>") };
        server = new LocalServer(IPAddress.Loopback, 0, settings, engine, api,
            p => files.TryGetValue(p, out var b) ? b : null, () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        server.Start();
    }

    public void Dispose() => server.Dispose();

    string Base => $"http://127.0.0.1:{server.Port}";

    [Fact]
    public async Task Serves_index_and_404()
    {
        var r = await http.GetAsync(Base + "/");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("<p>폰</p>", await r.Content.ReadAsStringAsync());
        Assert.Equal("text/html; charset=utf-8", r.Content.Headers.ContentType!.ToString());
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync(Base + "/nope.js")).StatusCode);
    }

    [Fact]
    public async Task Local_api_needs_token()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await http.GetAsync(Base + "/api/local/state")).StatusCode);
        var req = new HttpRequestMessage(HttpMethod.Get, Base + "/api/local/state");
        req.Headers.Add("X-Local-Token", server.LocalToken);
        var r = await http.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var s = JsonNode.Parse(await r.Content.ReadAsStringAsync())!;
        Assert.Equal("서버 PC", (string)s["pcName"]!);
        Assert.Equal($"http://192.168.0.5:{settings.Port}/#direct=pc_srv.{Secret}", (string)s["addresses"]![0]!["qr"]!);
    }

    [Fact]
    public async Task Rename_through_api()
    {
        var req = new HttpRequestMessage(HttpMethod.Post, Base + "/api/local/rename")
        {
            Content = new StringContent("""{"name":"교실 PC"}""", Encoding.UTF8, "application/json"),
        };
        req.Headers.Add("X-Local-Token", server.LocalToken);
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(req)).StatusCode);
        Assert.Equal("교실 PC", settings.PcName);
    }

    async Task<ClientWebSocket> Connect(string sig, long ts)
    {
        var ws = new ClientWebSocket();
        ws.Options.CollectHttpResponseDetails = true;
        await ws.ConnectAsync(new Uri($"ws://127.0.0.1:{server.Port}/ws?role=phone&pc=pc_srv&ts={ts}&sig={Uri.EscapeDataString(sig)}"), default);
        return ws;
    }

    static async Task<JsonObject> Next(ClientWebSocket ws, string t)
    {
        using var cts = new CancellationTokenSource(3000);
        await foreach (var m in WsRead.Messages(ws, cts.Token))
        {
            var o = JsonNode.Parse(m)!.AsObject();
            if ((string)o["t"]! == t) return o;
        }
        throw new TimeoutException(t);
    }

    [Fact]
    public async Task Ws_rejects_bad_sig()
    {
        var ws = new ClientWebSocket();
        ws.Options.CollectHttpResponseDetails = true;
        await Assert.ThrowsAsync<WebSocketException>(() =>
            ws.ConnectAsync(new Uri($"ws://127.0.0.1:{server.Port}/ws?role=phone&pc=pc_srv&ts=1&sig=bad"), default));
        Assert.Equal(HttpStatusCode.Unauthorized, ws.HttpStatusCode);
    }

    [Fact]
    public async Task Ws_hello_press_and_broadcast()
    {
        var ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        using var a = await Connect(Signer.Hello(Secret, "pc_srv", ts), ts);
        using var b = await Connect(Signer.Hello(Secret, "pc_srv", ts), ts);

        await WsRead.SendAsync(a, """{"t":"hello"}""");
        Assert.Equal("서버 PC", (string)(await Next(a, "pcs"))["list"]![0]!["name"]!);

        var pts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        await WsRead.SendAsync(a, new JsonObject
        {
            ["t"] = "press", ["pcId"] = "pc_srv", ["seq"] = 1, ["ts"] = pts, ["buttonId"] = "b1",
            ["sig"] = Signer.Press(Secret, "pc_srv", 1, pts, "b1"),
        }.ToJsonString());
        Assert.True((bool)(await Next(a, "result"))["ok"]!);
        Assert.Equal(["b1"], ran);

        engine.OnAppChanged("EXCEL.exe");
        Assert.Equal("EXCEL.exe", (string)(await Next(b, "app"))["app"]!);
    }
}
```

- [ ] **Step 2: 실패 확인**

Run: `cd agent && dotnet test`
Expected: 빌드 실패, `LocalServer` 없음

- [ ] **Step 3: 구현**

```csharp
// file: agent/PhoneDeck.Core/LocalServer.cs
using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;

namespace PhoneDeck.Core;

/// 작은 HTTP 서버: web/ 파일, 직접 연결 /ws, PC 창용 /api/local/*
public sealed class LocalServer : IDisposable
{
    readonly TcpListener listener;
    readonly Settings settings;
    readonly Engine engine;
    readonly LocalApi api;
    readonly Func<string, byte[]?> files;
    readonly Func<long> now;
    readonly ConcurrentDictionary<WebSocket, SemaphoreSlim> phones = new();

    public string LocalToken { get; } = Signer.NewId(24);
    public int Port => ((IPEndPoint)listener.LocalEndpoint).Port;
    public int DirectCount => phones.Count;

    public LocalServer(IPAddress bind, int port, Settings settings, Engine engine, LocalApi api, Func<string, byte[]?> files, Func<long> now)
    {
        listener = new TcpListener(bind, port);
        this.settings = settings;
        this.engine = engine;
        this.api = api;
        this.files = files;
        this.now = now;
        engine.ToDirect += Broadcast;
    }

    public void Start()
    {
        listener.Start();
        if (settings.Port == 0) settings.Port = Port;
        _ = AcceptLoop();
    }

    async Task AcceptLoop()
    {
        while (true)
        {
            TcpClient c;
            try { c = await listener.AcceptTcpClientAsync(); }
            catch (Exception) { return; }
            _ = Task.Run(() => HandleAsync(c));
        }
    }

    async Task HandleAsync(TcpClient client)
    {
        using var _ = client;
        var stream = client.GetStream();
        try
        {
            var req = await MiniHttp.ReadHeadAsync(stream);
            if (req == null) return;
            var remote = (IPEndPoint)client.Client.RemoteEndPoint!;

            if (req.Path == "/ws")
            {
                await HandleWsAsync(stream, req);
                return;
            }
            if (req.Path.StartsWith("/api/local/"))
            {
                if (!IPAddress.IsLoopback(remote.Address) || req.Header("x-local-token") is not { } tok || !Signer.Equal(tok, LocalToken))
                {
                    await MiniHttp.WriteAsync(stream, 403, "text/plain", "forbidden"u8.ToArray());
                    return;
                }
                var body = await MiniHttp.ReadBodyAsync(stream, req);
                var (status, json) = await api.HandleAsync(req.Method, req.Path, body);
                await MiniHttp.WriteAsync(stream, status, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
                return;
            }
            if (req.Method != "GET")
            {
                await MiniHttp.WriteAsync(stream, 405, "text/plain", "method not allowed"u8.ToArray());
                return;
            }
            var path = req.Path == "/" ? "/index.html" : req.Path;
            var file = files(path);
            if (file == null) await MiniHttp.WriteAsync(stream, 404, "text/plain", "not found"u8.ToArray());
            else await MiniHttp.WriteAsync(stream, 200, MiniHttp.ContentType(path), file);
        }
        catch (Exception) { /* 연결 하나의 오류는 무시 */ }
    }

    async Task HandleWsAsync(NetworkStream stream, HttpHead req)
    {
        var key = req.Header("sec-websocket-key");
        _ = long.TryParse(req.Query("ts"), out var ts);
        var ok = key != null && req.Query("role") == "phone" && req.Query("pc") == settings.PcId
                 && Signer.Equal(Signer.Hello(settings.PcSecret, settings.PcId, ts), req.Query("sig") ?? "")
                 && Math.Abs(now() - ts) <= 300_000;
        if (!ok)
        {
            await MiniHttp.WriteAsync(stream, 401, "text/plain", "unauthorized"u8.ToArray());
            return;
        }
        var resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                   $"Sec-WebSocket-Accept: {MiniHttp.AcceptKey(key!)}\r\n\r\n";
        await stream.WriteAsync(Encoding.ASCII.GetBytes(resp));

        using var ws = WebSocket.CreateFromStream(stream, new WebSocketCreationOptions
        {
            IsServer = true, KeepAliveInterval = TimeSpan.FromSeconds(20),
        });
        var sendLock = new SemaphoreSlim(1, 1);
        phones[ws] = sendLock;
        try
        {
            await foreach (var msg in WsRead.Messages(ws))
                foreach (var reply in await engine.OnDirectMessageAsync(msg))
                    await SendAsync(ws, sendLock, reply);
        }
        finally { phones.TryRemove(ws, out _); }
    }

    static async Task SendAsync(WebSocket ws, SemaphoreSlim sendLock, string text)
    {
        await sendLock.WaitAsync();
        try { if (ws.State == WebSocketState.Open) await WsRead.SendAsync(ws, text); }
        catch (Exception) { }
        finally { sendLock.Release(); }
    }

    void Broadcast(string text)
    {
        foreach (var (ws, l) in phones) _ = SendAsync(ws, l, text);
    }

    public void Dispose()
    {
        engine.ToDirect -= Broadcast;
        listener.Stop();
    }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd agent && dotnet test`
Expected: 모두 pass

- [ ] **Step 5: Commit**

```bash
git add agent
git commit -m "feat(agent): 로컬 서버(정적 파일, 직접 연결, 로컬 API)"
```

---

### Task 12: 중계 클라이언트 (RelayClient)

**Files:**
- Create: `agent/PhoneDeck.Core/RelayClient.cs`

실제 중계와의 동작은 Task 15에서 확인한다.

- [ ] **Step 1: 구현**

```csharp
// file: agent/PhoneDeck.Core/RelayClient.cs
using System.Net;
using System.Net.WebSockets;
using System.Threading.Channels;

namespace PhoneDeck.Core;

/// 중계 WebSocket. 끊기면 1, 2, 4 ... 30초 간격으로 다시 붙는다.
public sealed class RelayClient : IDisposable
{
    readonly Settings settings;
    readonly Engine engine;
    readonly Action saveSettings;
    Channel<string> outbox = Channel.CreateUnbounded<string>();
    CancellationTokenSource? cts;

    public bool Connected { get; private set; }
    public event Action? StateChanged;

    public RelayClient(Settings settings, Engine engine, Action saveSettings)
    {
        this.settings = settings;
        this.engine = engine;
        this.saveSettings = saveSettings;
        engine.ToRelay += m => { if (Connected) outbox.Writer.TryWrite(m); };
    }

    public void Restart()
    {
        cts?.Cancel();
        cts = new CancellationTokenSource();
        _ = RunAsync(cts.Token);
    }

    string Url() =>
        settings.RelayUrl.Replace("https://", "wss://").Replace("http://", "ws://") +
        $"/ws?role=pc&user={Uri.EscapeDataString(settings.UserId!)}&pc={Uri.EscapeDataString(settings.PcId)}&token={Uri.EscapeDataString(settings.PcToken!)}";

    async Task RunAsync(CancellationToken ct)
    {
        var delay = 1;
        while (!ct.IsCancellationRequested && settings.UserId != null && settings.PcToken != null)
        {
            using var ws = new ClientWebSocket();
            ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(25);
            ws.Options.CollectHttpResponseDetails = true;
            var removed = false;
            try
            {
                await ws.ConnectAsync(new Uri(Url()), ct);
                delay = 1;
                outbox = Channel.CreateUnbounded<string>();
                Connected = true;
                StateChanged?.Invoke();
                await engine.OnRelayConnectedAsync();

                using var loop = CancellationTokenSource.CreateLinkedTokenSource(ct);
                var sender = SendLoopAsync(ws, outbox.Reader, loop.Token);
                await foreach (var msg in WsRead.Messages(ws, ct)) await engine.OnRelayMessageAsync(msg);
                loop.Cancel();
                try { await sender; } catch { }
                removed = (int?)ws.CloseStatus == 4001;
            }
            catch (WebSocketException) when (ws.HttpStatusCode == HttpStatusCode.Unauthorized) { removed = true; }
            catch (Exception) when (!ct.IsCancellationRequested) { }
            catch (OperationCanceledException) { }
            finally
            {
                if (Connected)
                {
                    Connected = false;
                    engine.OnRelayDisconnected();
                    StateChanged?.Invoke();
                }
            }

            if (removed)
            {
                // 폰에서 이 PC를 지웠다
                settings.UserId = null;
                settings.PcToken = null;
                saveSettings();
                StateChanged?.Invoke();
                return;
            }
            try { await Task.Delay(TimeSpan.FromSeconds(delay), ct); } catch (OperationCanceledException) { return; }
            delay = Math.Min(delay * 2, 30);
        }
    }

    static async Task SendLoopAsync(ClientWebSocket ws, ChannelReader<string> reader, CancellationToken ct)
    {
        await foreach (var m in reader.ReadAllAsync(ct))
            await WsRead.SendAsync(ws, m, ct);
    }

    public void Dispose() => cts?.Cancel();
}
```

- [ ] **Step 2: 빌드 확인**

Run: `cd agent && dotnet build`
Expected: 성공

- [ ] **Step 3: Commit**

```bash
git add agent
git commit -m "feat(agent): 중계 클라이언트와 재연결"
```

---

### Task 13: 윈도우 실행부 (키 입력, 창, 음량, 열기)

**Files:**
- Create: `agent/PhoneDeck/Native.cs`, `Input.cs`, `WindowFocus.cs`, `AppVolume.cs`, `WindowsExecutor.cs`, `ForegroundWatcher.cs`

윈도우 API라 자동 테스트 대신 Task 15에서 메모장으로 확인한다.

- [ ] **Step 1: 구현**

```csharp
// file: agent/PhoneDeck/Native.cs
using System.Runtime.InteropServices;

namespace PhoneDeck;

static partial class Native
{
    public const uint INPUT_KEYBOARD = 1;
    public const uint KEYEVENTF_EXTENDEDKEY = 0x1, KEYEVENTF_KEYUP = 0x2, KEYEVENTF_UNICODE = 0x4;
    public const int SW_RESTORE = 9;
    public const uint EVENT_SYSTEM_FOREGROUND = 3, WINEVENT_OUTOFCONTEXT = 0;
    public const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000, TOKEN_QUERY = 0x8;
    public const int TokenElevation = 20;

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT { public uint type; public InputUnion U; }

    [LibraryImport("user32.dll", SetLastError = true)]
    public static partial uint SendInput(uint nInputs, [In] INPUT[] pInputs, int cbSize);

    [LibraryImport("user32.dll")] public static partial IntPtr GetForegroundWindow();
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool SetForegroundWindow(IntPtr hWnd);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool IsIconic(IntPtr hWnd);
    [LibraryImport("user32.dll")] public static partial uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    public delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);

    [DllImport("user32.dll")]
    public static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmod, WinEventProc proc, uint pid, uint tid, uint flags);

    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool UnhookWinEvent(IntPtr hook);

    [LibraryImport("kernel32.dll", SetLastError = true)] public static partial IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, uint pid);
    [LibraryImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool CloseHandle(IntPtr h);
    [LibraryImport("advapi32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [LibraryImport("advapi32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool GetTokenInformation(IntPtr token, int cls, out int info, int len, out int retLen);
}
```

`Native`에 `LibraryImport`를 쓰므로 PhoneDeck.csproj PropertyGroup에 `<AllowUnsafeBlocks>true</AllowUnsafeBlocks>`를 더한다.

```csharp
// file: agent/PhoneDeck/Input.cs
using System.Runtime.InteropServices;
using PhoneDeck.Core;
using static PhoneDeck.Native;

namespace PhoneDeck;

static class Input
{
    static INPUT Key(ushort vk, bool up) => new()
    {
        type = INPUT_KEYBOARD,
        U = new InputUnion
        {
            ki = new KEYBDINPUT
            {
                wVk = vk,
                dwFlags = (up ? KEYEVENTF_KEYUP : 0) | (KeyNames.IsExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0),
            },
        },
    };

    /// 누르기는 순서대로, 떼기는 거꾸로
    public static void SendCombo(IReadOnlyList<ushort> keys)
    {
        var list = new List<INPUT>();
        foreach (var k in keys) list.Add(Key(k, false));
        for (var i = keys.Count - 1; i >= 0; i--) list.Add(Key(keys[i], true));
        Send(list);
    }

    /// 한글 포함 글자를 그대로 입력
    public static void SendText(string text)
    {
        var list = new List<INPUT>();
        foreach (var ch in text)
        {
            foreach (var up in new[] { false, true })
                list.Add(new INPUT
                {
                    type = INPUT_KEYBOARD,
                    U = new InputUnion { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE | (up ? KEYEVENTF_KEYUP : 0) } },
                });
        }
        Send(list);
    }

    static void Send(List<INPUT> list)
    {
        var arr = list.ToArray();
        if (SendInput((uint)arr.Length, arr, Marshal.SizeOf<INPUT>()) != arr.Length)
            throw new InvalidOperationException("SendInput blocked");
    }
}
```

```csharp
// file: agent/PhoneDeck/WindowFocus.cs
using System.Diagnostics;
using System.Security.Principal;
using static PhoneDeck.Native;

namespace PhoneDeck;

static class WindowFocus
{
    public static string ExeName(Process p) => p.ProcessName + ".exe";

    static string Bare(string exe) => exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? exe[..^4] : exe;

    public static string? ForegroundExe()
    {
        var h = GetForegroundWindow();
        if (h == IntPtr.Zero) return null;
        GetWindowThreadProcessId(h, out var pid);
        try { using var p = Process.GetProcessById((int)pid); return ExeName(p); }
        catch (Exception) { return null; }
    }

    /// 그 프로그램 창을 앞으로. 창이 없으면 false
    public static async Task<bool> BringToFrontAsync(string exe)
    {
        if (string.Equals(ForegroundExe(), exe, StringComparison.OrdinalIgnoreCase)) return true;
        var p = Process.GetProcessesByName(Bare(exe)).FirstOrDefault(x => x.MainWindowHandle != IntPtr.Zero);
        if (p == null) return false;
        var h = p.MainWindowHandle;
        if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
        // 윈도우는 다른 프로그램이 창을 앞으로 가져오는 것을 막는다. Alt를 한 번 눌렀다 떼면 허용된다.
        Input.SendCombo([0x12]);
        SetForegroundWindow(h);
        await Task.Delay(80);
        return true;
    }

    static readonly bool WeAreElevated = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);

    /// 앞 창이 관리자 권한이고 우리는 아니면 키를 보낼 수 없다
    public static bool ForegroundBlocksInput()
    {
        if (WeAreElevated) return false;
        var h = GetForegroundWindow();
        if (h == IntPtr.Zero) return false;
        GetWindowThreadProcessId(h, out var pid);
        var proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (proc == IntPtr.Zero) return true;
        try
        {
            if (!OpenProcessToken(proc, TOKEN_QUERY, out var tok)) return true;
            try { return GetTokenInformation(tok, TokenElevation, out var elevated, 4, out _) && elevated != 0; }
            finally { CloseHandle(tok); }
        }
        finally { CloseHandle(proc); }
    }
}
```

```csharp
// file: agent/PhoneDeck/AppVolume.cs
using System.Diagnostics;
using NAudio.CoreAudioApi;

namespace PhoneDeck;

static class AppVolume
{
    /// delta: -100~100 (퍼센트), 0이면 음소거 토글. 그 앱 소리가 없으면 false
    public static bool Change(string exe, int delta)
    {
        var bare = exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? exe[..^4] : exe;
        using var en = new MMDeviceEnumerator();
        using var dev = en.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
        var sessions = dev.AudioSessionManager.Sessions;
        var found = false;
        for (var i = 0; i < sessions.Count; i++)
        {
            var s = sessions[i];
            string name;
            try { using var p = Process.GetProcessById((int)s.GetProcessID); name = p.ProcessName; }
            catch (Exception) { continue; }
            if (!string.Equals(name, bare, StringComparison.OrdinalIgnoreCase)) continue;
            var v = s.SimpleAudioVolume;
            if (delta == 0) v.Mute = !v.Mute;
            else v.Volume = Math.Clamp(v.Volume + delta / 100f, 0f, 1f);
            found = true;
        }
        return found;
    }
}
```

```csharp
// file: agent/PhoneDeck/WindowsExecutor.cs
using System.ComponentModel;
using System.Diagnostics;
using PhoneDeck.Core;

namespace PhoneDeck;

/// askAllow(버튼 이름, 경로) → 사용자가 허락하면 true
sealed class WindowsExecutor(Settings settings, Action saveSettings, Func<string, string, Task<bool>> askAllow) : IExecutor
{
    static readonly Dictionary<string, ushort> MediaKeys = new()
    {
        ["volUp"] = 0xAF, ["volDown"] = 0xAE, ["mute"] = 0xAD, ["playPause"] = 0xB3, ["next"] = 0xB0, ["prev"] = 0xB1,
    };

    public async Task<string?> ExecuteAsync(Button button, DeckAction action)
    {
        switch (action)
        {
            case HotkeyAction h:
            {
                var why = await PrepareKeysAsync(h.Focus);
                if (why != null) return why;
                Input.SendCombo(KeyNames.Parse(h.Keys));
                return null;
            }
            case MacroAction m:
            {
                var why = await PrepareKeysAsync(m.Focus);
                if (why != null) return why;
                foreach (var s in m.Steps)
                {
                    switch (s.K)
                    {
                        case "keys": Input.SendCombo(KeyNames.Parse(s.Keys ?? "")); break;
                        case "text": Input.SendText(s.Text ?? ""); break;
                        case "wait": await Task.Delay(Math.Clamp(s.Ms, 0, 10_000)); break;
                    }
                    await Task.Delay(15);
                }
                return null;
            }
            case MediaAction md:
                if (!MediaKeys.TryGetValue(md.Op, out var vk)) return "failed";
                Input.SendCombo([vk]);
                return null;
            case AppVolumeAction av:
                return AppVolume.Change(av.App, Math.Clamp(av.Delta, -100, 100)) ? null : "app_not_found";
            case OpenAction o:
                return await OpenAsync(button, o);
            case FolderAction or TimerAction:
                return null; // 폰에서 처리
            default:
                return "failed";
        }
    }

    static async Task<string?> PrepareKeysAsync(string? focus)
    {
        if (!string.IsNullOrWhiteSpace(focus) && !await WindowFocus.BringToFrontAsync(focus)) return "app_not_found";
        if (WindowFocus.ForegroundBlocksInput()) return "elevated_target";
        return null;
    }

    async Task<string?> OpenAsync(Button button, OpenAction o)
    {
        var target = ConfigQuery.OpenTarget(o, settings.PcId);
        if (target == null) return "not_set_for_pc";
        try
        {
            switch (o.Kind)
            {
                case "url":
                    if (!Uri.TryCreate(target, UriKind.Absolute, out var u) || (u.Scheme != "http" && u.Scheme != "https")) return "failed";
                    Start(u.ToString());
                    return null;
                case "folder":
                    if (!Directory.Exists(target)) return "app_not_found";
                    Start(target);
                    return null;
                case "program":
                case "file":
                {
                    var key = target.Trim();
                    if (!settings.Allowed.Contains(key, StringComparer.OrdinalIgnoreCase))
                    {
                        if (!await askAllow(button.Label, key)) return "not_allowed";
                        settings.Allowed.Add(key);
                        saveSettings();
                    }
                    var hasDir = key.Contains('\\') || key.Contains('/');
                    if (hasDir && !File.Exists(key)) return "app_not_found";
                    Start(key);
                    return null;
                }
                default:
                    return "failed";
            }
        }
        catch (Win32Exception) { return "app_not_found"; }
    }

    static void Start(string target) => Process.Start(new ProcessStartInfo(target) { UseShellExecute = true })?.Dispose();
}
```

```csharp
// file: agent/PhoneDeck/ForegroundWatcher.cs
using System.Diagnostics;
using static PhoneDeck.Native;

namespace PhoneDeck;

/// 앞 창이 바뀌면 exe 이름을 알린다. UI 스레드에서 만들어야 한다(메시지 루프 필요).
sealed class ForegroundWatcher : IDisposable
{
    readonly WinEventProc proc;
    readonly IntPtr hook;
    readonly Action<string> onChange;
    readonly int selfPid = Environment.ProcessId;

    public ForegroundWatcher(Action<string> onChange)
    {
        this.onChange = onChange;
        proc = OnEvent;
        hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, proc, 0, 0, WINEVENT_OUTOFCONTEXT);
        var now = WindowFocus.ForegroundExe();
        if (now != null) onChange(now);
    }

    void OnEvent(IntPtr h, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time)
    {
        if (hwnd == IntPtr.Zero) return;
        GetWindowThreadProcessId(hwnd, out var pid);
        if (pid == selfPid) return;
        try
        {
            using var p = Process.GetProcessById((int)pid);
            onChange(WindowFocus.ExeName(p));
        }
        catch (Exception) { }
    }

    public void Dispose() => UnhookWinEvent(hook);
}
```

- [ ] **Step 2: 빌드 확인**

Run: `cd agent && dotnet build`
Expected: 성공. `LibraryImport` 관련 오류면 `AllowUnsafeBlocks`를 확인한다.

- [ ] **Step 3: Commit**

```bash
git add agent
git commit -m "feat(agent): 윈도우 실행부(키 입력, 창, 음량, 열기, 앞 창 감시)"
```

---

### Task 14: 트레이 앱 조립과 WebView2 창

**Files:**
- Create: `agent/PhoneDeck/EmbeddedWeb.cs`, `agent/PhoneDeck/PcWindow.cs`, `agent/PhoneDeck/TrayApp.cs`
- Modify: `agent/PhoneDeck/Program.cs`

- [ ] **Step 1: 구현**

```csharp
// file: agent/PhoneDeck/EmbeddedWeb.cs
using System.Reflection;

namespace PhoneDeck;

/// exe에 넣은 web/ 파일. 키는 "/index.html", "/protocol/sign.js" 꼴
static class EmbeddedWeb
{
    static readonly Dictionary<string, byte[]> Files = Load();

    static Dictionary<string, byte[]> Load()
    {
        var asm = Assembly.GetExecutingAssembly();
        var d = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in asm.GetManifestResourceNames())
        {
            var n = name.Replace('\\', '/');
            if (!n.StartsWith("web/")) continue;
            using var s = asm.GetManifestResourceStream(name)!;
            using var ms = new MemoryStream();
            s.CopyTo(ms);
            d["/" + n["web/".Length..]] = ms.ToArray();
        }
        return d;
    }

    public static byte[]? Get(string path) => Files.TryGetValue(path, out var b) ? b : null;
}
```

```csharp
// file: agent/PhoneDeck/PcWindow.cs
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PhoneDeck;

/// PC 창: 연결 방식과 버튼 편집(웹 화면). WebView2가 없으면 기본 브라우저로 연다.
sealed class PcWindow : Form
{
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly string url;

    public PcWindow(string url)
    {
        this.url = url;
        Text = "PhoneDeck";
        Width = 1100;
        Height = 760;
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);
        Load += async (_, _) => await InitAsync();
    }

    async Task InitAsync()
    {
        try
        {
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PhoneDeck", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, data);
            await web.EnsureCoreWebView2Async(env);
            web.CoreWebView2.Settings.AreDevToolsEnabled = false;
            web.Source = new Uri(url);
        }
        catch (Exception)
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })?.Dispose();
            Close();
        }
    }
}
```

```csharp
// file: agent/PhoneDeck/TrayApp.cs
using System.Net;
using System.Net.Sockets;
using PhoneDeck.Core;

namespace PhoneDeck;

sealed class TrayApp : ApplicationContext
{
    readonly NotifyIcon tray;
    readonly Store store;
    readonly Settings settings;
    readonly Engine engine;
    readonly RelayClient relay;
    readonly LocalServer? server;
    readonly ForegroundWatcher watcher;
    readonly SynchronizationContext ui;
    PcWindow? window;

    static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public TrayApp()
    {
        ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PhoneDeck");
        store = new Store(dir);
        settings = store.LoadSettings(Environment.MachineName);
        var cache = store.LoadConfig();
        void SaveSettings() => store.SaveSettings(settings);

        var exec = new WindowsExecutor(settings, SaveSettings, AskAllowAsync);
        engine = new Engine(settings, cache, () => store.SaveConfig(cache), exec, Now);
        relay = new RelayClient(settings, engine, SaveSettings);
        var pairing = new PairingClient(settings, SaveSettings, relay.Restart);
        var api = new LocalApi(settings, SaveSettings, pairing, () => relay.Connected, relay.Restart);

        tray = new NotifyIcon
        {
            Icon = SystemIcons.Application,
            Text = "PhoneDeck",
            Visible = true,
            ContextMenuStrip = new ContextMenuStrip(),
        };
        tray.ContextMenuStrip.Items.Add("연결과 편집 열기", null, (_, _) => OpenWindow());
        tray.ContextMenuStrip.Items.Add("끝내기", null, (_, _) => Quit());
        tray.DoubleClick += (_, _) => OpenWindow();

        try
        {
            server = new LocalServer(IPAddress.Any, settings.Port, settings, engine, api, EmbeddedWeb.Get, Now);
            server.Start();
            var tokenFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PhoneDeck", "local-token.txt");
            Directory.CreateDirectory(Path.GetDirectoryName(tokenFile)!);
            File.WriteAllText(tokenFile, server.LocalToken);
        }
        catch (SocketException)
        {
            tray.ShowBalloonTip(5000, "PhoneDeck", $"{settings.Port}번 포트를 쓸 수 없어요. 직접 연결은 꺼집니다.", ToolTipIcon.Warning);
        }

        relay.StateChanged += UpdateTrayText;
        relay.Restart();
        watcher = new ForegroundWatcher(engine.OnAppChanged);
        UpdateTrayText();

        if (settings.UserId == null) OpenWindow();
    }

    void UpdateTrayText() => ui.Post(_ =>
        tray.Text = relay.Connected ? $"PhoneDeck: {settings.PcName} 중계 연결됨" : $"PhoneDeck: {settings.PcName}", null);

    void OpenWindow()
    {
        if (server == null) return;
        if (window is { IsDisposed: false }) { window.Activate(); return; }
        window = new PcWindow($"http://127.0.0.1:{server.Port}/pc.html#token={server.LocalToken}");
        window.Show();
    }

    Task<bool> AskAllowAsync(string label, string path)
    {
        var tcs = new TaskCompletionSource<bool>();
        ui.Post(_ =>
        {
            var r = MessageBox.Show(
                $"폰의 \"{label}\" 버튼이 이 PC에서 다음을 실행하려고 해요.\n\n{path}\n\n허락할까요? 한 번 허락하면 다음부터는 묻지 않아요.",
                "PhoneDeck", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2,
                MessageBoxOptions.DefaultDesktopOnly);
            tcs.SetResult(r == DialogResult.Yes);
        }, null);
        return tcs.Task;
    }

    void Quit()
    {
        watcher.Dispose();
        relay.Dispose();
        server?.Dispose();
        tray.Visible = false;
        ExitThread();
    }
}
```

```csharp
// file: agent/PhoneDeck/Program.cs
namespace PhoneDeck;

static class Program
{
    [STAThread]
    static void Main()
    {
        using var mutex = new Mutex(true, "PhoneDeck.Agent.SingleInstance", out var first);
        if (!first) return;
        ApplicationConfiguration.Initialize();
        Application.Run(new TrayApp());
    }
}
```

- [ ] **Step 2: 빌드와 테스트**

Run: `cd agent && dotnet build && dotnet test`
Expected: 빌드 성공, Core 테스트 모두 pass

- [ ] **Step 3: Commit**

```bash
git add agent
git commit -m "feat(agent): 트레이 앱 조립, WebView2 창, 내장 웹 파일"
```

---

### Task 15: 끝에서 끝까지 확인 (폰 흉내 스크립트)

**Files:**
- Create: `agent/e2e/phone-sim.mjs`

- [ ] **Step 1: 폰 흉내 스크립트**

```js
// file: agent/e2e/phone-sim.mjs
// 사용:
//   node agent/e2e/phone-sim.mjs direct            직접 연결로 설정 올리고 버튼 누르기
//   node agent/e2e/phone-sim.mjs relay             로컬 API로 짝짓기 → 중계로 버튼 누르기
// PC 설정은 %APPDATA%\PhoneDeck\settings.json, 로컬 토큰은 %LOCALAPPDATA%\PhoneDeck\local-token.txt
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { signHello, signPress, signConfig } from "../../protocol/sign.js";

const S = JSON.parse(readFileSync(join(process.env.APPDATA, "PhoneDeck", "settings.json"), "utf8"));
const TOKEN = readFileSync(join(process.env.LOCALAPPDATA, "PhoneDeck", "local-token.txt"), "utf8").trim();
const LOCAL = `http://127.0.0.1:${S.port}`;

const config = {
  schema: 1, autoSwitch: true, defaultProfileId: "p1",
  profiles: [{
    id: "p1", name: "시험", apps: [],
    pages: [{ id: "g1", buttons: [
      { id: "open_np", label: "메모장", action: { type: "open", kind: "program", target: { default: "notepad.exe" } } },
      { id: "hello", label: "인사", action: { type: "macro", focus: "notepad.exe", steps: [
        { k: "text", text: "안녕하세요 phone-deck" }, { k: "keys", keys: "Enter" } ] } },
      { id: "sel", label: "모두 선택", action: { type: "hotkey", keys: "Ctrl+A", focus: "notepad.exe" } },
      { id: "nope", label: "없는 앱", action: { type: "hotkey", keys: "Ctrl+A", focus: "nothere.exe" } },
    ] }],
  }],
};

function open(url) {
  const ws = new WebSocket(url);
  const inbox = [];
  ws.onmessage = (e) => inbox.push(JSON.parse(e.data));
  return new Promise((res, rej) => {
    ws.onopen = () => res({
      ws, send: (m) => ws.send(JSON.stringify(m)),
      async next(t, ms = 15000) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          const i = inbox.findIndex((m) => m.t === t);
          if (i >= 0) return inbox.splice(i, 1)[0];
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error("timeout " + t);
      },
    });
    ws.onerror = rej;
  });
}

let seq = 0;
async function press(c, buttonId) {
  const ts = Date.now();
  seq++;
  const t0 = performance.now();
  c.send({ t: "press", pcId: S.pcId, seq, ts, buttonId, sig: signPress(S.pcSecret, { pcId: S.pcId, seq, ts, buttonId }) });
  const r = await c.next("result", 60000);
  console.log(buttonId, JSON.stringify(r), `${Math.round(performance.now() - t0)}ms`);
  return r;
}

async function direct() {
  const ts = Date.now();
  const c = await open(`ws://127.0.0.1:${S.port}/ws?role=phone&pc=${S.pcId}&ts=${ts}&sig=${signHello(S.pcSecret, S.pcId, ts)}`);
  c.send({ t: "hello" });
  console.log("pcs", JSON.stringify(await c.next("pcs")));
  await c.next("config");
  const dataJson = JSON.stringify(config);
  const cts = Date.now();
  c.send({ t: "config:put", dataJson, ts: cts, sig: signConfig(S.pcSecret, S.pcId, cts, dataJson) });
  console.log("config version", (await c.next("config")).version);
  console.log("메모장 열기: PC에 허락 창이 뜨면 '예'를 누르세요");
  await press(c, "open_np");
  await new Promise((r) => setTimeout(r, 1500));
  await press(c, "hello");
  await press(c, "sel");
  await press(c, "nope");
  c.ws.close();
}

async function relay() {
  const api = (p, m = "GET") => fetch(LOCAL + p, { method: m, headers: { "X-Local-Token": TOKEN } }).then((r) => r.json());
  let st = await api("/api/local/state");
  if (!st.relay.paired) {
    st = await api("/api/local/pair/start", "POST");
    const claim = await fetch(`${S.relayUrl}/api/pair/claim`, {
      method: "POST", body: JSON.stringify({ pairId: st.pairing.pairId }),
    }).then((r) => r.json());
    console.log("claim", JSON.stringify({ ...claim, userKey: "(숨김)", pcSecret: "(숨김)" }));
    globalThis.user = claim;
    for (let i = 0; i < 20 && !(await api("/api/local/state")).relay.connected; i++) await new Promise((r) => setTimeout(r, 1000));
  } else {
    throw new Error("이미 중계에 짝지어져 있음: /api/local/relay/forget 후 다시");
  }
  const u = globalThis.user;
  const c = await open(`${S.relayUrl.replace("https", "wss")}/ws?role=phone&user=${u.userId}&key=${u.userKey}`);
  c.send({ t: "hello" });
  console.log("pcs", JSON.stringify(await c.next("pcs")));
  c.send({ t: "config:put", data: config });
  await c.next("config");
  await new Promise((r) => setTimeout(r, 500));
  await press(c, "hello");
  for (let i = 0; i < 5; i++) await press(c, "sel");
  c.send({ t: "pc:remove", pcId: S.pcId });
  await new Promise((r) => setTimeout(r, 1000));
  console.log("state after remove", JSON.stringify((await api("/api/local/state")).relay));
  c.ws.close();
}

await ({ direct, relay })[process.argv[2]]();
process.exit(0);
```

- [ ] **Step 2: PC 앱 켜기**

Run (백그라운드): `cd agent && dotnet run --project PhoneDeck`
Expected: 트레이에 아이콘, 중계에 짝지어지지 않았으므로 PC 창(임시 pc.html)이 열린다. 처음에는 윈도우 방화벽 창이 뜰 수 있다(사용자가 "허용").

- [ ] **Step 3: 직접 연결 확인**

Run: `node agent/e2e/phone-sim.mjs direct`
Expected:
- `pcs`에 PC 이름
- `config version` 1 이상
- 메모장 허락 창 → 사용자가 "예" → `open_np {"ok":true}`
- 메모장에 "안녕하세요 phone-deck" 입력, `hello {"ok":true}`
- `sel {"ok":true}`, `nope {"ok":false,"reason":"app_not_found"}`
- 반응 시간 수십 ms

- [ ] **Step 4: 중계 확인**

메모장을 앞에 둔 채로 Run: `node agent/e2e/phone-sim.mjs relay`
Expected: 짝짓기 후 `hello {"ok":true}`, `sel` 5번 각각 약 300ms, PC 지우기 후 `paired:false`

- [ ] **Step 5: 단일 exe 게시와 확인**

```bash
cd agent && dotnet publish PhoneDeck -c Release -o ../dist
ls -la ../dist
```

Expected: `dist/PhoneDeck.exe` 하나(크기 기록). 앞의 `dotnet run`을 끈 뒤 `dist/PhoneDeck.exe`를 실행하고 Step 3을 한 번 더 돌린다.

- [ ] **Step 6: dist 무시하고 Commit**

`.gitignore`에 `dist/`를 더한다.

```bash
git add .gitignore agent/e2e
git commit -m "test(agent): 폰 흉내 끝에서 끝까지 확인"
```

---

## 실행 중 바뀐 점 (2026-12-07)

- `dotnet new winforms -f net10.0-windows`는 템플릿이 받지 않아 `-f` 없이 만들었다(기본값이 net10.0-windows).
- System.Text.Json의 `FallBackToBaseType`은 쓰기에만 적용돼 모르는 종류("obs")를 읽으면 예외가 났다. `DeckAction`을 abstract로 바꾸고 `DeckActionConverter`(type 값으로 고르고 모르면 `UnknownAction`)를 `Json.Options.Converters`에 넣었다.
- WinForms의 `Button`과 겹쳐 `WindowsExecutor.cs`에 `using Button = PhoneDeck.Core.Button;`을 더했다.
- 허락 창에 대답이 없으면 엔진이 멈춰 다른 버튼도 기다리므로, 60초 뒤 `not_allowed`로 처리한다.
- 확인 결과: 직접 연결 24~104ms, 중계 왕복 약 350ms, 단일 exe 52MB.
