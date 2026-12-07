# phone-deck 계획 1: 공통 약속 + 중계 서버

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 폰과 PC가 함께 쓰는 신호 약속(메시지 형식, 서명)을 정하고, 짝짓기, 신호 전달, 버튼 설정 저장을 맡는 Cloudflare 중계 서버를 만든다.

**Architecture:** `protocol/`에 빌드 없이 쓰는 ESM JS(순수 JS HMAC-SHA256 서명)와 시험 벡터를 둔다. 같은 벡터를 계획 2의 C# exe도 검사한다. `relay/`는 Cloudflare Worker 하나와 Durable Object 두 종류(Pairing 하나, 사용자마다 UserRoom 하나)로 이뤄진다. UserRoom은 WebSocket hibernation으로 연결을 받고 SQLite에 PC 목록과 설정을 저장한다.

**Tech Stack:** Node 24, TypeScript, Cloudflare Workers + Durable Objects(SQLite), wrangler, vitest 4 + @cloudflare/vitest-plugin(cloudflareTest 플러그인, 옛 vitest-pool-workers는 이름이 바뀌어 지원 끝), node:test

**실행 중 바뀐 점:** 테스트 설정은 `cloudflareTest({ wrangler: { configPath } })` 플러그인 방식, tsconfig types는 `@cloudflare/vitest-plugin/types`, 테스트 env 타입은 `relay/test/env.d.ts`, 연결 도우미 실패 판정은 `ok` 필드. OBS는 1차 범위에서 뺌.

**전체 순서:** 계획 1(이 문서) → 계획 2: PC exe(C#, 명령 실행, 직접 연결 서버, 중계 연결) → 계획 3: 폰 웹앱(당토 디자인). 계획 2, 3은 계획 1이 끝난 뒤 이 문서의 `protocol/PROTOCOL.md`를 기준으로 쓴다.

**설계 문서:** `docs/superpowers/specs/2026-12-07-phone-deck-design.md`

---

## 파일 구조

```
phone-deck/
  .gitignore
  protocol/
    PROTOCOL.md        메시지 형식, 서명, 설정 JSON 형식 (계획 2, 3의 기준)
    hmac.js            순수 JS SHA-256, HMAC-SHA256, base64url (http 페이지에서도 동작)
    sign.js            signPress, signHello
    vectors.json       시험 벡터 (C#도 같은 값으로 검사)
    sign.test.js       node:test
  relay/
    package.json
    tsconfig.json
    wrangler.toml
    vitest.config.ts
    src/
      index.ts         라우터 (HTTP API, /ws 넘기기, CORS)
      crypto.ts        randomId, sha256Hex, safeEqual, sixDigits
      pairing.ts       Pairing Durable Object (짝짓기 코드)
      room.ts          UserRoom Durable Object (연결, 전달, 설정)
      types.ts         Env, 메시지 타입
    test/
      helpers.ts       pairNew, connect
      health.test.ts
      crypto.test.ts
      pairing.test.ts
      room.test.ts
```

---

### Task 1: 저장소 기본 파일

**Files:**
- Create: `.gitignore`

- [ ] **Step 1: .gitignore 만들기**

```
node_modules/
.wrangler/
.dev.vars
bin/
obj/
*.user
```

- [ ] **Step 2: Commit**

```bash
git add .gitignore
git commit -m "chore: gitignore"
```

---

### Task 2: 순수 JS HMAC-SHA256

http 페이지(직접, 유선 연결)에서는 `crypto.subtle`이 없으므로 직접 구현한다.

**Files:**
- Create: `protocol/hmac.js`
- Create: `protocol/sign.test.js`

- [ ] **Step 1: 실패하는 테스트 쓰기**

`protocol/sign.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { sha256, hmacSha256, b64urlEncode, b64urlDecode, utf8 } from "./hmac.js";

test("sha256 matches node", () => {
  for (const s of ["", "abc", "가나다 한글", "x".repeat(1000)]) {
    const want = createHash("sha256").update(s, "utf8").digest("hex");
    const got = Buffer.from(sha256(utf8(s))).toString("hex");
    assert.equal(got, want);
  }
});

test("hmacSha256 matches node", () => {
  const keys = [Buffer.alloc(0), Buffer.from("key"), Buffer.alloc(100, 7)];
  for (const k of keys) {
    const want = createHmac("sha256", k).update("메시지 message", "utf8").digest("hex");
    const got = Buffer.from(hmacSha256(new Uint8Array(k), utf8("메시지 message"))).toString("hex");
    assert.equal(got, want);
  }
});

test("base64url round trip", () => {
  const b = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
  const s = b64urlEncode(b);
  assert.equal(s, Buffer.from(b).toString("base64url"));
  assert.deepEqual(b64urlDecode(s), b);
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test protocol/*.test.js`
Expected: FAIL, `Cannot find module ... hmac.js`

- [ ] **Step 3: 구현**

`protocol/hmac.js`:

```js
// 순수 JS SHA-256 / HMAC-SHA256 / base64url. 브라우저(http 포함), Node, Workers 공용.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function utf8(s) {
  return new TextEncoder().encode(s);
}

export function sha256(data) {
  const len = data.length;
  const bitLen = len * 8;
  const total = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(data);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  dv.setUint32(total - 4, bitLen >>> 0);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, H[i]);
  return out;
}

export function hmacSha256(key, msg) {
  let k = key.length > 64 ? sha256(key) : key;
  const block = new Uint8Array(64);
  block.set(k);
  const ipad = new Uint8Array(64 + msg.length);
  const opad = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    ipad[i] = block[i] ^ 0x36;
    opad[i] = block[i] ^ 0x5c;
  }
  ipad.set(msg, 64);
  opad.set(sha256(ipad), 64);
  return sha256(opad);
}

export function b64urlEncode(bytes) {
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
```

`protocol/package.json` (ESM 표시):

```json
{ "type": "module", "private": true }
```

- [ ] **Step 4: 통과 확인**

Run: `node --test protocol/*.test.js`
Expected: 3 tests pass

- [ ] **Step 5: Commit**

```bash
git add protocol/hmac.js protocol/sign.test.js protocol/package.json
git commit -m "feat(protocol): 순수 JS SHA-256, HMAC, base64url"
```

---

### Task 3: 명령 서명과 시험 벡터

**Files:**
- Create: `protocol/sign.js`
- Create: `protocol/vectors.json`
- Modify: `protocol/sign.test.js` (끝에 추가)

서명 규칙:
- 비밀 키 `pcSecret`: 32바이트 난수의 base64url 문자열. HMAC 키는 디코드한 바이트.
- 누르기 서명: `HMAC(pcSecret, "press|" + pcId + "|" + seq + "|" + ts + "|" + buttonId)`
- 직접 연결 인사 서명: `HMAC(pcSecret, "hello|" + pcId + "|" + ts)`
- 설정 저장 서명(직접 연결): `HMAC(pcSecret, "config|" + pcId + "|" + ts + "|" + sha256hex(dataJson))`
- 결과는 base64url.

- [ ] **Step 1: 시험 벡터 만들기**

Node로 값을 만든다(구현과 독립된 node:crypto 사용):

```bash
node -e "
const c=require('crypto');const key=Buffer.alloc(32);for(let i=0;i<32;i++)key[i]=i;
const secret=key.toString('base64url');const h=m=>c.createHmac('sha256',key).update(m,'utf8').digest('base64url');
const press=[['pc_A1',1,1765000000000,'btn_1'],['교실PC',42,1765000012345,'btn_한글']].map(([pcId,seq,ts,buttonId])=>({pcId,seq,ts,buttonId,sig:h('press|'+pcId+'|'+seq+'|'+ts+'|'+buttonId)}));
const hello=[{pcId:'pc_A1',ts:1765000000000}].map(x=>({...x,sig:h('hello|'+x.pcId+'|'+x.ts)}));
const data='{\"a\":1}';const dh=c.createHash('sha256').update(data,'utf8').digest('hex');
const config=[{pcId:'pc_A1',ts:1765000000000,data,sig:h('config|pc_A1|1765000000000|'+dh)}];
require('fs').writeFileSync('protocol/vectors.json',JSON.stringify({secret,press,hello,config},null,2)+'\n');"
```

- [ ] **Step 2: 실패하는 테스트 추가** (`protocol/sign.test.js` 끝)

```js
import { readFileSync } from "node:fs";
import { signPress, signHello, signConfig } from "./sign.js";

const V = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url), "utf8"));

test("signPress vectors", () => {
  for (const v of V.press) assert.equal(signPress(V.secret, v), v.sig);
});

test("signHello vectors", () => {
  for (const v of V.hello) assert.equal(signHello(V.secret, v.pcId, v.ts), v.sig);
});

test("signConfig vectors", () => {
  for (const v of V.config) assert.equal(signConfig(V.secret, v.pcId, v.ts, v.data), v.sig);
});
```

- [ ] **Step 3: 실패 확인**

Run: `node --test protocol/*.test.js`
Expected: FAIL, `Cannot find module ... sign.js`

- [ ] **Step 4: 구현** `protocol/sign.js`

```js
import { hmacSha256, sha256, b64urlEncode, b64urlDecode, utf8 } from "./hmac.js";

function mac(secret, text) {
  return b64urlEncode(hmacSha256(b64urlDecode(secret), utf8(text)));
}

function hex(bytes) {
  return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function signPress(secret, { pcId, seq, ts, buttonId }) {
  return mac(secret, `press|${pcId}|${seq}|${ts}|${buttonId}`);
}

export function signHello(secret, pcId, ts) {
  return mac(secret, `hello|${pcId}|${ts}`);
}

export function signConfig(secret, pcId, ts, dataJson) {
  return mac(secret, `config|${pcId}|${ts}|${hex(sha256(utf8(dataJson)))}`);
}

export function newSecret() {
  return b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
}
```

- [ ] **Step 5: 통과 확인**

Run: `node --test protocol/*.test.js`
Expected: 6 tests pass

- [ ] **Step 6: Commit**

```bash
git add protocol/sign.js protocol/vectors.json protocol/sign.test.js
git commit -m "feat(protocol): 누르기, 인사, 설정 서명과 시험 벡터"
```

---

### Task 4: PROTOCOL.md (계획 2, 3의 기준)

**Files:**
- Create: `protocol/PROTOCOL.md`

- [ ] **Step 1: 문서 쓰기**

````markdown
# phone-deck 신호 약속

모든 메시지는 WebSocket 텍스트 프레임의 JSON 하나. 필드 `t`가 종류.

## 식별자와 키

| 이름 | 형식 | 누가 가짐 |
|---|---|---|
| userId | 16바이트 base64url | 폰, 서버 |
| userKey | 32바이트 base64url | 폰만 (서버는 sha256 hex만) |
| pcId | `pc_` + 9바이트 base64url | 폰, PC, 서버 |
| pcToken | 32바이트 base64url | PC만 (서버는 sha256 hex만) |
| pcSecret | 32바이트 base64url | 폰, PC (짝짓기 때 서버를 한 번 지나감, 서버는 저장 안 함) |
| seq | 폰이 1부터 올리는 정수 (PC별) | |
| ts | 밀리초 Unix 시각 | |

서명은 `protocol/sign.js` 참고. PC는 누르기를 받으면 서명, `|now - ts| <= 30000`, seq가 그 폰에서 받은 최대값보다 큰지 검사한다.

## 연결 주소

- 중계, 폰: `wss://<relay>/ws?role=phone&user=<userId>&key=<userKey>`
- 중계, PC: `wss://<relay>/ws?role=pc&user=<userId>&pc=<pcId>&token=<pcToken>`
- 직접, 폰: `ws://<PC 주소>:8765/ws?role=phone&pc=<pcId>&ts=<ts>&sig=<signHello>`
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
| config:put | 폰/PC → 서버, 폰 → PC(직접) | `data`, 직접 연결일 때만 `ts, sig` (signConfig, dataJson은 `JSON.stringify(data)`) |
| pc:remove | 폰 → 서버 | `pcId` |
| pc:rename | 폰 → 서버 | `pcId, name` |

- `reason` 값: `pc_offline`, `bad_sig`, `expired`, `replay`, `unknown_button`, `not_set_for_pc`, `not_allowed`, `app_not_found`, `obs_offline`, `elevated_target`, `failed`
- 설정 충돌은 나중에 온 것이 이긴다. 서버는 받을 때마다 version을 1 올리고 모두에게 `config`를 보낸다.
- PC가 지워지면 서버가 그 PC 연결을 코드 4001로 닫는다. 같은 PC가 다시 붙으면 예전 연결을 4000으로 닫는다.

## 짝짓기 HTTP API (중계)

- `POST /api/pair/start` `{pcName, pcSecret}` → `{pairId, code, expiresAt}` (5분)
- `GET /api/pair/status?pairId=` → `{state:"waiting"}` | `{state:"done", userId, pcId, pcToken}` | `{state:"expired"}` (done은 한 번만 받을 수 있음)
- `POST /api/pair/claim` `{code}` 또는 `{pairId}`, 기존 사용자면 `userId, userKey` 추가 → `{userId, userKey?, pcId, pcName, pcSecret}` (userKey는 새 사용자일 때만). 오류 `{error}`: `not_found` 404, `throttled` 429, `bad_user` 401
- QR 내용: `https://<웹앱>/#pair=<pairId>` (pairId로 claim하면 코드 추측 제한을 받지 않음)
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

- 한 페이지는 15칸(`buttons` 길이 15, 빈칸 null). 세로 3x5, 가로 5x3. 4줄 화면은 계획 3에서 정한다.
- Button: `{id, label, icon?, color?, action}`. `icon`은 선 아이콘 이름 또는 `"text:글자"`.
- action 종류:
  - `{type:"hotkey", keys:"Ctrl+Shift+S", focus?:"EXCEL.EXE"}`
  - `{type:"macro", steps:[{k:"keys",keys}|{k:"text",text}|{k:"wait",ms}], focus?}`
  - `{type:"open", kind:"program"|"folder"|"file"|"url", target:{default?:string, [pcId]:string}}`
  - `{type:"media", op:"volUp"|"volDown"|"mute"|"playPause"|"next"|"prev"}`
  - `{type:"appVolume", app:"chrome.exe", delta:-10}` (delta는 -100~100, 0이면 음소거 토글)
  - `{type:"obs", op:"scene"|"recordToggle"|"streamToggle"|"inputMuteToggle", arg?:string}`
  - `{type:"folder", pageId}` 폰에서만 처리 (하위 페이지로)
  - `{type:"timer", seconds}` 폰에서만 처리
- PC는 버튼 id로 action을 찾는다. press에 action을 싣지 않는다.
- 키 이름: `Ctrl Shift Alt Win` + `A~Z 0~9 F1~F24 Enter Esc Tab Space Backspace Delete Insert Home End PageUp PageDown Up Down Left Right` 및 `+ - = [ ] ; ' , . / \` 그리고 \`.
````

- [ ] **Step 2: Commit**

```bash
git add protocol/PROTOCOL.md
git commit -m "docs(protocol): 신호 약속 문서"
```

---

### Task 5: relay 프로젝트 뼈대와 /health

**Files:**
- Create: `relay/package.json`, `relay/tsconfig.json`, `relay/wrangler.toml`, `relay/vitest.config.ts`, `relay/src/types.ts`, `relay/src/index.ts`, `relay/src/pairing.ts`, `relay/src/room.ts`, `relay/test/health.test.ts`

- [ ] **Step 1: 패키지 설치**

```bash
cd relay
npm init -y
npm i -D wrangler typescript @cloudflare/workers-types @cloudflare/vitest-pool-workers vitest@~3.2.0
```

설치 중 vitest 버전 충돌 경고가 나면 `npm view @cloudflare/vitest-pool-workers peerDependencies`로 맞는 vitest 버전을 확인해 그 버전으로 다시 설치한다.

`relay/package.json`의 scripts를 이렇게 바꾼다:

```json
"scripts": {
  "dev": "wrangler dev",
  "test": "vitest run",
  "deploy": "wrangler deploy"
},
"type": "module"
```

- [ ] **Step 2: 설정 파일**

`relay/wrangler.toml`:

```toml
name = "phone-deck-relay"
main = "src/index.ts"
compatibility_date = "2025-09-01"

[[durable_objects.bindings]]
name = "ROOM"
class_name = "UserRoom"

[[durable_objects.bindings]]
name = "PAIRING"
class_name = "Pairing"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["UserRoom", "Pairing"]
```

`relay/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "es2022",
    "module": "es2022",
    "moduleResolution": "bundler",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["@cloudflare/workers-types", "@cloudflare/vitest-pool-workers"]
  },
  "include": ["src", "test"]
}
```

`relay/vitest.config.ts`:

```ts
import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        wrangler: { configPath: "./wrangler.toml" },
        isolatedStorage: false,
        singleWorker: true,
      },
    },
  },
});
```

테스트마다 새 userId를 쓰므로 저장소 격리는 끈다(WebSocket과 격리 저장소가 함께 쓰이면 오류가 난다).

- [ ] **Step 3: 실패하는 테스트**

`relay/test/health.test.ts`:

```ts
import { SELF } from "cloudflare:test";
import { expect, it } from "vitest";

it("GET /health", async () => {
  const res = await SELF.fetch("https://relay.test/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});
```

- [ ] **Step 4: 최소 구현**

`relay/src/types.ts`:

```ts
import type { Pairing } from "./pairing";
import type { UserRoom } from "./room";

export interface Env {
  ROOM: DurableObjectNamespace<UserRoom>;
  PAIRING: DurableObjectNamespace<Pairing>;
}

export type Attachment = { role: "phone" } | { role: "pc"; pcId: string; app: string };
```

`relay/src/pairing.ts`:

```ts
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./types";

export class Pairing extends DurableObject<Env> {}
```

`relay/src/room.ts`:

```ts
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./types";

export class UserRoom extends DurableObject<Env> {}
```

`relay/src/index.ts`:

```ts
import type { Env } from "./types";
export { Pairing } from "./pairing";
export { UserRoom } from "./room";

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/health") return new Response("ok");
    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
```

- [ ] **Step 5: 통과 확인**

Run: `cd relay && npm test`
Expected: 1 test pass

- [ ] **Step 6: Commit**

```bash
git add relay/package.json relay/package-lock.json relay/tsconfig.json relay/wrangler.toml relay/vitest.config.ts relay/src relay/test
git commit -m "feat(relay): Worker 뼈대와 /health"
```

---

### Task 6: 서버 암호 도구

**Files:**
- Create: `relay/src/crypto.ts`
- Test: `relay/test/crypto.test.ts`

- [ ] **Step 1: 실패하는 테스트**

```ts
import { describe, expect, it } from "vitest";
import { randomId, sha256Hex, safeEqual, sixDigits } from "../src/crypto";

describe("crypto", () => {
  it("randomId는 base64url이고 매번 다르다", () => {
    const a = randomId(16), b = randomId(16);
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a).not.toBe(b);
  });
  it("sha256Hex", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  it("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
  });
  it("sixDigits", () => {
    for (let i = 0; i < 50; i++) expect(sixDigits()).toMatch(/^\d{6}$/);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd relay && npx vitest run test/crypto.test.ts`
Expected: FAIL, cannot resolve `../src/crypto`

- [ ] **Step 3: 구현** `relay/src/crypto.ts`

```ts
export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomId(bytes = 16): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function sixDigits(): string {
  const v = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(v).padStart(6, "0");
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd relay && npx vitest run test/crypto.test.ts`
Expected: 4 tests pass

- [ ] **Step 5: Commit**

```bash
git add relay/src/crypto.ts relay/test/crypto.test.ts
git commit -m "feat(relay): 난수 id, sha256, 상수 시간 비교, 6자리 코드"
```

---

### Task 7: Pairing Durable Object

**Files:**
- Modify: `relay/src/pairing.ts`
- Test: `relay/test/pairing.test.ts`

Pairing은 전체에 하나(`idFromName("pairing")`). RPC 메서드로 부른다.

- [ ] **Step 1: 실패하는 테스트**

`relay/test/pairing.test.ts`:

```ts
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

function stub() {
  // 테스트마다 다른 인스턴스를 써서 실패 횟수가 섞이지 않게 한다
  return env.PAIRING.get(env.PAIRING.idFromName("t-" + crypto.randomUUID()));
}

describe("Pairing", () => {
  it("start → peek(code) → complete → status done 한 번만", async () => {
    const p = stub();
    const s = await p.start("집 PC", "sec");
    expect(s.code).toMatch(/^\d{6}$/);
    expect(await p.status(s.pairId)).toEqual({ state: "waiting" });

    const pk = await p.peek({ code: s.code });
    expect(pk).toEqual({ ok: true, pairId: s.pairId, pcName: "집 PC", pcSecret: "sec" });

    expect(await p.complete(s.pairId, { userId: "u", pcId: "pc_1", pcToken: "tok" })).toBe(true);
    expect(await p.complete(s.pairId, { userId: "u", pcId: "pc_2", pcToken: "tok" })).toBe(false);

    expect(await p.status(s.pairId)).toEqual({ state: "done", userId: "u", pcId: "pc_1", pcToken: "tok" });
    expect(await p.status(s.pairId)).toEqual({ state: "expired" });
  });

  it("peek(pairId)도 된다, 완료 뒤에는 not_found", async () => {
    const p = stub();
    const s = await p.start("A", "sec");
    expect((await p.peek({ pairId: s.pairId })).ok).toBe(true);
    await p.complete(s.pairId, { userId: "u", pcId: "pc", pcToken: "t" });
    expect(await p.peek({ code: s.code })).toEqual({ ok: false, reason: "not_found" });
  });

  it("만료된 코드는 not_found, status는 expired", async () => {
    const p = stub();
    const s = await p.start("A", "sec", Date.now() - 6 * 60_000);
    expect(await p.peek({ code: s.code })).toEqual({ ok: false, reason: "not_found" });
    expect(await p.status(s.pairId)).toEqual({ state: "expired" });
  });

  it("코드 실패 30번이면 throttled, pairId는 영향 없음", async () => {
    const p = stub();
    const s = await p.start("A", "sec");
    for (let i = 0; i < 30; i++) await p.peek({ code: "x" + i });
    expect(await p.peek({ code: s.code })).toEqual({ ok: false, reason: "throttled" });
    expect((await p.peek({ pairId: s.pairId })).ok).toBe(true);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd relay && npx vitest run test/pairing.test.ts`
Expected: FAIL, `p.start is not a function`

- [ ] **Step 3: 구현** `relay/src/pairing.ts`

```ts
import { DurableObject } from "cloudflare:workers";
import { randomId, sixDigits } from "./crypto";
import type { Env } from "./types";

const TTL = 5 * 60_000;

export interface PairResult {
  userId: string;
  pcId: string;
  pcToken: string;
}

interface Rec {
  pairId: string;
  code: string;
  pcName: string;
  pcSecret: string;
  expiresAt: number;
  result: PairResult | null;
}

export type PeekResult =
  | { ok: true; pairId: string; pcName: string; pcSecret: string }
  | { ok: false; reason: "not_found" | "throttled" };

export type StatusResult = { state: "waiting" } | { state: "expired" } | ({ state: "done" } & PairResult);

export class Pairing extends DurableObject<Env> {
  private fails: number[] = [];

  /** startedAt은 테스트에서 만료를 흉내 낼 때만 넘긴다 */
  async start(pcName: string, pcSecret: string, startedAt = Date.now()) {
    let code: string;
    do code = sixDigits();
    while (await this.liveByCode(code, Date.now()));
    const rec: Rec = {
      pairId: randomId(16),
      code,
      pcName: pcName.slice(0, 60),
      pcSecret,
      expiresAt: startedAt + TTL,
      result: null,
    };
    await this.ctx.storage.put(`p:${rec.pairId}`, rec);
    await this.ctx.storage.put(`c:${code}`, rec.pairId);
    return { pairId: rec.pairId, code, expiresAt: rec.expiresAt };
  }

  private async liveByCode(code: string, now: number): Promise<Rec | null> {
    const pairId = await this.ctx.storage.get<string>(`c:${code}`);
    if (!pairId) return null;
    const rec = await this.ctx.storage.get<Rec>(`p:${pairId}`);
    if (!rec || rec.result || rec.expiresAt < now) return null;
    return rec;
  }

  async peek(by: { code?: string; pairId?: string }): Promise<PeekResult> {
    const now = Date.now();
    let rec: Rec | null = null;
    if (by.pairId) {
      const r = await this.ctx.storage.get<Rec>(`p:${by.pairId}`);
      rec = r && !r.result && r.expiresAt >= now ? r : null;
    } else if (by.code) {
      this.fails = this.fails.filter((t) => t > now - 60_000);
      if (this.fails.length >= 30) return { ok: false, reason: "throttled" };
      rec = await this.liveByCode(by.code, now);
      if (!rec) this.fails.push(now);
    }
    if (!rec) return { ok: false, reason: "not_found" };
    return { ok: true, pairId: rec.pairId, pcName: rec.pcName, pcSecret: rec.pcSecret };
  }

  async complete(pairId: string, result: PairResult): Promise<boolean> {
    const rec = await this.ctx.storage.get<Rec>(`p:${pairId}`);
    if (!rec || rec.result || rec.expiresAt < Date.now()) return false;
    rec.result = result;
    rec.pcSecret = "";
    await this.ctx.storage.put(`p:${pairId}`, rec);
    await this.ctx.storage.delete(`c:${rec.code}`);
    return true;
  }

  async status(pairId: string): Promise<StatusResult> {
    const rec = await this.ctx.storage.get<Rec>(`p:${pairId}`);
    if (!rec) return { state: "expired" };
    if (rec.result) {
      await this.ctx.storage.delete(`p:${pairId}`);
      return { state: "done", ...rec.result };
    }
    if (rec.expiresAt < Date.now()) {
      await this.ctx.storage.delete([`p:${pairId}`, `c:${rec.code}`]);
      return { state: "expired" };
    }
    return { state: "waiting" };
  }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd relay && npx vitest run test/pairing.test.ts`
Expected: 4 tests pass

- [ ] **Step 5: Commit**

```bash
git add relay/src/pairing.ts relay/test/pairing.test.ts
git commit -m "feat(relay): 짝짓기 코드 Durable Object"
```

---

### Task 8: UserRoom 사용자와 PC 등록 (RPC)

**Files:**
- Modify: `relay/src/room.ts`
- Test: `relay/test/room.test.ts`

- [ ] **Step 1: 실패하는 테스트**

`relay/test/room.test.ts`:

```ts
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src/crypto";

function room() {
  return env.ROOM.get(env.ROOM.idFromName("u-" + crypto.randomUUID()));
}

describe("UserRoom RPC", () => {
  it("init은 한 번만, checkUser는 키를 확인", async () => {
    const r = room();
    expect(await r.init(await sha256Hex("key1"))).toBe(true);
    expect(await r.init(await sha256Hex("key2"))).toBe(false);
    expect(await r.checkUser("key1")).toBe(true);
    expect(await r.checkUser("key2")).toBe(false);
  });

  it("init 전 checkUser는 false", async () => {
    expect(await room().checkUser("x")).toBe(false);
  });

  it("addPc, checkPc, listPcs", async () => {
    const r = room();
    await r.init(await sha256Hex("k"));
    await r.addPc("pc_1", "집 PC", await sha256Hex("tok"));
    expect(await r.checkPc("pc_1", "tok")).toBe(true);
    expect(await r.checkPc("pc_1", "bad")).toBe(false);
    expect(await r.checkPc("pc_x", "tok")).toBe(false);
    expect(await r.listPcs()).toEqual([{ pcId: "pc_1", name: "집 PC", online: false, app: "" }]);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd relay && npx vitest run test/room.test.ts`
Expected: FAIL, `r.init is not a function`

- [ ] **Step 3: 구현** `relay/src/room.ts` (전체 교체)

```ts
import { DurableObject } from "cloudflare:workers";
import { safeEqual, sha256Hex } from "./crypto";
import type { Attachment, Env } from "./types";

export interface PcInfo {
  pcId: string;
  name: string;
  online: boolean;
  app: string;
}

export class UserRoom extends DurableObject<Env> {
  protected sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pcs (
        pc_id TEXT PRIMARY KEY, name TEXT NOT NULL,
        token_hash TEXT NOT NULL, created_at INTEGER NOT NULL
      );
    `);
  }

  protected getMeta(k: string): string | null {
    const rows = this.sql.exec<{ v: string }>("SELECT v FROM meta WHERE k = ?", k).toArray();
    return rows.length ? rows[0].v : null;
  }

  protected setMeta(k: string, v: string) {
    this.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }

  async init(userKeyHash: string): Promise<boolean> {
    if (this.getMeta("userKeyHash")) return false;
    this.setMeta("userKeyHash", userKeyHash);
    this.setMeta("configVersion", "0");
    this.setMeta("config", "null");
    return true;
  }

  async checkUser(userKey: string): Promise<boolean> {
    const h = this.getMeta("userKeyHash");
    return !!h && safeEqual(h, await sha256Hex(userKey));
  }

  async addPc(pcId: string, name: string, tokenHash: string): Promise<void> {
    this.sql.exec(
      "INSERT INTO pcs (pc_id, name, token_hash, created_at) VALUES (?, ?, ?, ?)",
      pcId, name.slice(0, 60), tokenHash, Date.now(),
    );
    this.broadcastPcs();
  }

  async removePc(pcId: string): Promise<void> {
    this.sql.exec("DELETE FROM pcs WHERE pc_id = ?", pcId);
    for (const ws of this.ctx.getWebSockets(`pc:${pcId}`)) {
      try { ws.close(4001, "removed"); } catch {}
    }
    this.broadcastPcs();
  }

  async checkPc(pcId: string, token: string): Promise<boolean> {
    const rows = this.sql.exec<{ token_hash: string }>("SELECT token_hash FROM pcs WHERE pc_id = ?", pcId).toArray();
    return rows.length > 0 && safeEqual(rows[0].token_hash, await sha256Hex(token));
  }

  async listPcs(exclude?: WebSocket): Promise<PcInfo[]> {
    return this.pcsNow(exclude);
  }

  protected pcsNow(exclude?: WebSocket): PcInfo[] {
    const rows = this.sql.exec<{ pc_id: string; name: string }>(
      "SELECT pc_id, name FROM pcs ORDER BY created_at",
    ).toArray();
    return rows.map((r) => {
      const socks = this.ctx.getWebSockets(`pc:${r.pc_id}`).filter((w) => w !== exclude);
      const att = socks.length ? (socks[0].deserializeAttachment() as Attachment) : null;
      return { pcId: r.pc_id, name: r.name, online: socks.length > 0, app: att && att.role === "pc" ? att.app : "" };
    });
  }

  protected broadcastPcs(exclude?: WebSocket) {
    const msg = JSON.stringify({ t: "pcs", list: this.pcsNow(exclude) });
    for (const ws of this.ctx.getWebSockets("phone")) {
      try { ws.send(msg); } catch {}
    }
  }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd relay && npx vitest run test/room.test.ts`
Expected: 3 tests pass

- [ ] **Step 5: Commit**

```bash
git add relay/src/room.ts relay/test/room.test.ts
git commit -m "feat(relay): UserRoom 사용자, PC 등록"
```

---

### Task 9: 짝짓기 HTTP API

**Files:**
- Modify: `relay/src/index.ts`
- Create: `relay/test/helpers.ts`
- Test: `relay/test/pair-api.test.ts`

- [ ] **Step 1: 테스트 도우미**

`relay/test/helpers.ts`:

```ts
import { SELF } from "cloudflare:test";

export const BASE = "https://relay.test";

export async function post(path: string, body: unknown) {
  const res = await SELF.fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

export async function get(path: string) {
  const res = await SELF.fetch(BASE + path);
  return { status: res.status, body: (await res.json()) as any };
}

/** 새 사용자로 PC 하나 짝짓기. 기존 사용자면 user 넘김 */
export async function pairNew(pcName = "집 PC", user?: { userId: string; userKey: string }) {
  const s = await post("/api/pair/start", { pcName, pcSecret: "secret-" + pcName });
  const c = await post("/api/pair/claim", { code: s.body.code, ...user });
  const st = await get(`/api/pair/status?pairId=${s.body.pairId}`);
  return {
    userId: c.body.userId as string,
    userKey: (c.body.userKey ?? user?.userKey) as string,
    pcId: c.body.pcId as string,
    pcToken: st.body.pcToken as string,
    claim: c,
    status: st,
  };
}
```

- [ ] **Step 2: 실패하는 테스트**

`relay/test/pair-api.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { get, pairNew, post } from "./helpers";

describe("짝짓기 API", () => {
  it("새 사용자: claim이 userKey, pcSecret을 주고 PC는 status로 토큰을 받는다", async () => {
    const r = await pairNew("집 PC");
    expect(r.claim.status).toBe(200);
    expect(r.claim.body).toMatchObject({ pcName: "집 PC", pcSecret: "secret-집 PC" });
    expect(r.userKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.pcId).toMatch(/^pc_/);
    expect(r.status.body).toMatchObject({ state: "done", userId: r.userId, pcId: r.pcId });
    expect(r.pcToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("기존 사용자에 두 번째 PC, userKey는 다시 주지 않는다", async () => {
    const a = await pairNew("집 PC");
    const b = await pairNew("교실 PC", { userId: a.userId, userKey: a.userKey });
    expect(b.claim.status).toBe(200);
    expect(b.claim.body.userId).toBe(a.userId);
    expect(b.claim.body.userKey).toBeUndefined();
    expect(b.pcId).not.toBe(a.pcId);
  });

  it("틀린 userKey면 401, 짝짓기는 그대로 남는다", async () => {
    const a = await pairNew();
    const s = await post("/api/pair/start", { pcName: "B", pcSecret: "s" });
    const bad = await post("/api/pair/claim", { code: s.body.code, userId: a.userId, userKey: "wrong" });
    expect(bad.status).toBe(401);
    const ok = await post("/api/pair/claim", { pairId: s.body.pairId, userId: a.userId, userKey: a.userKey });
    expect(ok.status).toBe(200);
  });

  it("없는 코드는 404, 형식 오류는 400", async () => {
    expect((await post("/api/pair/claim", { code: "000000x" })).status).toBe(404);
    expect((await post("/api/pair/start", { pcName: 3 })).status).toBe(400);
  });

  it("대기 중 status는 waiting", async () => {
    const s = await post("/api/pair/start", { pcName: "A", pcSecret: "s" });
    expect((await get(`/api/pair/status?pairId=${s.body.pairId}`)).body).toEqual({ state: "waiting" });
  });

  it("CORS 헤더와 OPTIONS", async () => {
    const { SELF } = await import("cloudflare:test");
    const res = await SELF.fetch("https://relay.test/api/pair/start", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });
});
```

- [ ] **Step 3: 실패 확인**

Run: `cd relay && npx vitest run test/pair-api.test.ts`
Expected: FAIL (404 응답)

- [ ] **Step 4: 구현** `relay/src/index.ts` (전체 교체)

```ts
import { randomId, sha256Hex } from "./crypto";
import type { Env } from "./types";
export { Pairing } from "./pairing";
export { UserRoom } from "./room";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS } });
}

const isStr = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const v = await req.json();
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function pairing(env: Env) {
  return env.PAIRING.get(env.PAIRING.idFromName("pairing"));
}

function room(env: Env, userId: string) {
  return env.ROOM.get(env.ROOM.idFromName(userId));
}

async function pairStart(req: Request, env: Env) {
  const b = await readJson(req);
  if (!b || !isStr(b.pcName, 60) || !isStr(b.pcSecret, 100)) return json({ error: "bad_request" }, 400);
  return json(await pairing(env).start(b.pcName, b.pcSecret));
}

async function pairStatus(url: URL, env: Env) {
  const pairId = url.searchParams.get("pairId");
  if (!isStr(pairId, 100)) return json({ error: "bad_request" }, 400);
  return json(await pairing(env).status(pairId));
}

async function pairClaim(req: Request, env: Env) {
  const b = await readJson(req);
  if (!b) return json({ error: "bad_request" }, 400);
  const by = isStr(b.pairId, 100) ? { pairId: b.pairId } : isStr(b.code, 20) ? { code: b.code } : null;
  if (!by) return json({ error: "bad_request" }, 400);

  const pk = await pairing(env).peek(by);
  if (!pk.ok) return json({ error: pk.reason }, pk.reason === "throttled" ? 429 : 404);

  let userId: string;
  let newUserKey: string | undefined;
  if (b.userId !== undefined) {
    if (!isStr(b.userId, 100) || !isStr(b.userKey, 100)) return json({ error: "bad_request" }, 400);
    if (!(await room(env, b.userId).checkUser(b.userKey))) return json({ error: "bad_user" }, 401);
    userId = b.userId;
  } else {
    userId = randomId(16);
    newUserKey = randomId(32);
    await room(env, userId).init(await sha256Hex(newUserKey));
  }

  const pcId = "pc_" + randomId(9);
  const pcToken = randomId(32);
  const r = room(env, userId);
  await r.addPc(pcId, pk.pcName, await sha256Hex(pcToken));
  if (!(await pairing(env).complete(pk.pairId, { userId, pcId, pcToken }))) {
    await r.removePc(pcId);
    return json({ error: "not_found" }, 404);
  }
  return json({ userId, ...(newUserKey ? { userKey: newUserKey } : {}), pcId, pcName: pk.pcName, pcSecret: pk.pcSecret });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === "/health") return new Response("ok", { headers: CORS });
    if (url.pathname === "/api/pair/start" && req.method === "POST") return pairStart(req, env);
    if (url.pathname === "/api/pair/status" && req.method === "GET") return pairStatus(url, env);
    if (url.pathname === "/api/pair/claim" && req.method === "POST") return pairClaim(req, env);
    return json({ error: "not_found" }, 404);
  },
} satisfies ExportedHandler<Env>;
```

- [ ] **Step 5: 통과 확인**

Run: `cd relay && npm test`
Expected: 모든 테스트 pass

- [ ] **Step 6: Commit**

```bash
git add relay/src/index.ts relay/test/helpers.ts relay/test/pair-api.test.ts
git commit -m "feat(relay): 짝짓기 HTTP API (start, claim, status)"
```

---

### Task 10: WebSocket 연결과 인증, PC 목록 알림

**Files:**
- Modify: `relay/src/room.ts` (fetch, webSocketMessage, webSocketClose 추가)
- Modify: `relay/src/index.ts` (`/ws` 넘기기)
- Modify: `relay/test/helpers.ts` (connect 추가)
- Test: `relay/test/ws.test.ts`

- [ ] **Step 1: connect 도우미 추가** (`relay/test/helpers.ts` 끝)

```ts
export async function connect(qs: Record<string, string>) {
  const res = await SELF.fetch(`${BASE}/ws?${new URLSearchParams(qs)}`, { headers: { Upgrade: "websocket" } });
  if (res.status !== 101) return { status: res.status } as const;
  const ws = res.webSocket!;
  ws.accept();
  const inbox: any[] = [];
  let closed: { code: number } | null = null;
  ws.addEventListener("message", (e) => inbox.push(JSON.parse(e.data as string)));
  ws.addEventListener("close", (e) => { closed = { code: e.code }; });
  return {
    status: 101 as const,
    ws,
    send: (m: unknown) => ws.send(JSON.stringify(m)),
    closed: () => closed,
    async next(t: string, ms = 2000): Promise<any> {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const i = inbox.findIndex((m) => m.t === t);
        if (i >= 0) return inbox.splice(i, 1)[0];
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("timeout waiting for " + t);
    },
    async none(t: string, ms = 200) {
      await new Promise((r) => setTimeout(r, ms));
      return !inbox.some((m) => m.t === t);
    },
  };
}

export type Conn = Extract<Awaited<ReturnType<typeof connect>>, { status: 101 }>;

export async function phone(u: { userId: string; userKey: string }): Promise<Conn> {
  const c = await connect({ role: "phone", user: u.userId, key: u.userKey });
  if (c.status !== 101) throw new Error("phone connect " + c.status);
  return c;
}

export async function pc(u: { userId: string; pcId: string; pcToken: string }): Promise<Conn> {
  const c = await connect({ role: "pc", user: u.userId, pc: u.pcId, token: u.pcToken });
  if (c.status !== 101) throw new Error("pc connect " + c.status);
  return c;
}
```

- [ ] **Step 2: 실패하는 테스트**

`relay/test/ws.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { connect, pairNew, pc, phone } from "./helpers";

describe("WebSocket 연결", () => {
  it("틀린 키는 401, 형식 오류는 400", async () => {
    const a = await pairNew();
    expect((await connect({ role: "phone", user: a.userId, key: "bad" })).status).toBe(401);
    expect((await connect({ role: "pc", user: a.userId, pc: a.pcId, token: "bad" })).status).toBe(401);
    expect((await connect({ role: "x" })).status).toBe(400);
  });

  it("hello에 pcs와 config로 답한다", async () => {
    const a = await pairNew("집 PC");
    const p = await phone(a);
    p.send({ t: "hello" });
    expect(await p.next("pcs")).toEqual({ t: "pcs", list: [{ pcId: a.pcId, name: "집 PC", online: false, app: "" }] });
    expect(await p.next("config")).toEqual({ t: "config", version: 0, data: null });
  });

  it("PC가 붙고 떨어지면 폰에 pcs를 다시 보낸다", async () => {
    const a = await pairNew();
    const p = await phone(a);
    const c = await pc(a);
    expect((await p.next("pcs")).list[0].online).toBe(true);
    c.ws.close(1000, "bye");
    expect((await p.next("pcs")).list[0].online).toBe(false);
  });

  it("같은 PC가 다시 붙으면 예전 연결은 4000으로 닫힌다", async () => {
    const a = await pairNew();
    const c1 = await pc(a);
    await pc(a);
    await new Promise((r) => setTimeout(r, 100));
    expect(c1.closed()).toEqual({ code: 4000 });
  });
});
```

- [ ] **Step 3: 실패 확인**

Run: `cd relay && npx vitest run test/ws.test.ts`
Expected: FAIL (404)

- [ ] **Step 4: index.ts에 /ws 추가**

`relay/src/index.ts`의 fetch 안, `return json({ error: "not_found" }, 404);` 바로 위에 넣는다:

```ts
    if (url.pathname === "/ws") {
      const userId = url.searchParams.get("user");
      if (!isStr(userId, 100) || req.headers.get("Upgrade") !== "websocket") {
        return new Response("bad request", { status: 400 });
      }
      return room(env, userId).fetch(req);
    }
```

- [ ] **Step 5: room.ts에 연결 처리 추가**

`UserRoom` 클래스 안에 추가한다:

```ts
  protected configMsg(): string {
    return JSON.stringify({
      t: "config",
      version: Number(this.getMeta("configVersion") ?? "0"),
      data: JSON.parse(this.getMeta("config") ?? "null"),
    });
  }

  async fetch(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams;
    const role = q.get("role");
    let att: Attachment;
    if (role === "phone") {
      if (!(await this.checkUser(q.get("key") ?? ""))) return new Response("unauthorized", { status: 401 });
      att = { role: "phone" };
    } else if (role === "pc") {
      const pcId = q.get("pc") ?? "";
      if (!(await this.checkPc(pcId, q.get("token") ?? ""))) return new Response("unauthorized", { status: 401 });
      for (const old of this.ctx.getWebSockets(`pc:${pcId}`)) {
        try { old.close(4000, "replaced"); } catch {}
      }
      att = { role: "pc", pcId, app: "" };
    } else {
      return new Response("bad request", { status: 400 });
    }

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [att.role === "pc" ? `pc:${att.pcId}` : "phone"]);
    server.serializeAttachment(att);
    if (att.role === "pc") this.broadcastPcs();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string" || raw.length > 300_000) return;
    let m: any;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object") return;
    const att = ws.deserializeAttachment() as Attachment;
    await this.handle(ws, att, m);
  }

  protected async handle(ws: WebSocket, att: Attachment, m: any): Promise<void> {
    if (m.t === "hello") {
      ws.send(JSON.stringify({ t: "pcs", list: this.pcsNow() }));
      ws.send(this.configMsg());
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    try { ws.close(code === 1005 ? 1000 : code, "closing"); } catch {}
    if (att.role === "pc") this.broadcastPcs(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    if (att.role === "pc") this.broadcastPcs(ws);
  }
```

주의: 예전 연결을 4000으로 닫은 직후에는 `getWebSockets`가 그 연결을 잠깐 더 돌려줄 수 있다. `pcsNow`는 online 여부만 보므로 문제없다. `handle`은 Task 11, 12에서 메시지 종류를 더한다.

- [ ] **Step 6: 통과 확인**

Run: `cd relay && npm test`
Expected: 모든 테스트 pass

- [ ] **Step 7: Commit**

```bash
git add relay/src relay/test
git commit -m "feat(relay): WebSocket 연결, 인증, PC 목록 알림"
```

---

### Task 11: 누르기, 결과, 앞 창 전달

**Files:**
- Modify: `relay/src/room.ts` (`handle`)
- Test: `relay/test/relay.test.ts`

- [ ] **Step 1: 실패하는 테스트**

`relay/test/relay.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { pairNew, pc, phone } from "./helpers";

describe("신호 전달", () => {
  it("press는 고른 PC에만, 필요한 필드만 넘긴다", async () => {
    const a = await pairNew("A");
    const b = await pairNew("B", a);
    const p = await phone(a);
    const ca = await pc(a);
    const cb = await pc(b);
    p.send({ t: "press", pcId: a.pcId, seq: 1, ts: 123, buttonId: "btn_1", sig: "s", action: { evil: true } });
    expect(await ca.next("press")).toEqual({ t: "press", pcId: a.pcId, seq: 1, ts: 123, buttonId: "btn_1", sig: "s" });
    expect(await cb.none("press")).toBe(true);
  });

  it("PC가 꺼져 있으면 폰에 pc_offline", async () => {
    const a = await pairNew();
    const p = await phone(a);
    p.send({ t: "press", pcId: a.pcId, seq: 7, ts: 1, buttonId: "b", sig: "s" });
    expect(await p.next("result")).toEqual({ t: "result", pcId: a.pcId, seq: 7, ok: false, reason: "pc_offline" });
  });

  it("result와 app은 모든 폰에, pcId는 서버가 붙인다", async () => {
    const a = await pairNew();
    const p1 = await phone(a);
    const p2 = await phone(a);
    const c = await pc(a);
    c.send({ t: "result", pcId: "가짜", seq: 7, ok: true });
    expect(await p1.next("result")).toEqual({ t: "result", pcId: a.pcId, seq: 7, ok: true });
    expect(await p2.next("result")).toEqual({ t: "result", pcId: a.pcId, seq: 7, ok: true });
    c.send({ t: "app", app: "EXCEL.EXE" });
    expect(await p1.next("app")).toEqual({ t: "app", pcId: a.pcId, app: "EXCEL.EXE" });
  });

  it("앞 창은 pcs 목록에도 남는다", async () => {
    const a = await pairNew();
    const c = await pc(a);
    c.send({ t: "app", app: "Illustrator.exe" });
    await new Promise((r) => setTimeout(r, 100));
    const p = await phone(a);
    p.send({ t: "hello" });
    expect((await p.next("pcs")).list[0].app).toBe("Illustrator.exe");
  });

  it("PC는 press를 보낼 수 없고 폰은 result를 보낼 수 없다", async () => {
    const a = await pairNew();
    const p = await phone(a);
    const c = await pc(a);
    c.send({ t: "press", pcId: a.pcId, seq: 1, ts: 1, buttonId: "b", sig: "s" });
    p.send({ t: "result", pcId: a.pcId, seq: 1, ok: true });
    expect(await c.none("press")).toBe(true);
    expect(await p.none("result")).toBe(true);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd relay && npx vitest run test/relay.test.ts`
Expected: FAIL (timeout waiting for press)

- [ ] **Step 3: 구현** `handle` 교체

```ts
  protected toPhones(msg: unknown) {
    const s = JSON.stringify(msg);
    for (const w of this.ctx.getWebSockets("phone")) {
      try { w.send(s); } catch {}
    }
  }

  protected async handle(ws: WebSocket, att: Attachment, m: any): Promise<void> {
    switch (m.t) {
      case "hello":
        ws.send(JSON.stringify({ t: "pcs", list: this.pcsNow() }));
        ws.send(this.configMsg());
        return;
      case "press": {
        if (att.role !== "phone" || typeof m.pcId !== "string") return;
        const targets = this.ctx.getWebSockets(`pc:${m.pcId}`);
        if (!targets.length) {
          ws.send(JSON.stringify({ t: "result", pcId: m.pcId, seq: m.seq, ok: false, reason: "pc_offline" }));
          return;
        }
        const out = JSON.stringify({ t: "press", pcId: m.pcId, seq: m.seq, ts: m.ts, buttonId: m.buttonId, sig: m.sig });
        for (const t of targets) {
          try { t.send(out); } catch {}
        }
        return;
      }
      case "result":
        if (att.role !== "pc") return;
        this.toPhones({
          t: "result", pcId: att.pcId, seq: m.seq, ok: !!m.ok,
          ...(typeof m.reason === "string" ? { reason: m.reason.slice(0, 40) } : {}),
        });
        return;
      case "app":
        if (att.role !== "pc") return;
        att.app = String(m.app ?? "").slice(0, 100);
        ws.serializeAttachment(att);
        this.toPhones({ t: "app", pcId: att.pcId, app: att.app });
        return;
    }
  }
```

- [ ] **Step 4: 통과 확인**

Run: `cd relay && npm test`
Expected: 모든 테스트 pass

- [ ] **Step 5: Commit**

```bash
git add relay/src/room.ts relay/test/relay.test.ts
git commit -m "feat(relay): 누르기, 결과, 앞 창 전달"
```

---

### Task 12: 설정 저장과 PC 관리

**Files:**
- Modify: `relay/src/room.ts` (`handle`에 case 추가)
- Test: `relay/test/config.test.ts`

- [ ] **Step 1: 실패하는 테스트**

`relay/test/config.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { connect, pairNew, pc, phone } from "./helpers";

describe("설정과 PC 관리", () => {
  it("config:put은 version을 올리고 폰과 PC 모두에 보낸다", async () => {
    const a = await pairNew();
    const p1 = await phone(a);
    const p2 = await phone(a);
    const c = await pc(a);
    p1.send({ t: "config:put", data: { schema: 1, profiles: [] } });
    const want = { t: "config", version: 1, data: { schema: 1, profiles: [] } };
    expect(await p1.next("config")).toEqual(want);
    expect(await p2.next("config")).toEqual(want);
    expect(await c.next("config")).toEqual(want);
    c.send({ t: "config:put", data: { schema: 1, profiles: [1] } });
    expect((await p1.next("config")).version).toBe(2);
  });

  it("설정은 다시 연결해도 남는다", async () => {
    const a = await pairNew();
    const p = await phone(a);
    p.send({ t: "config:put", data: { x: 1 } });
    await p.next("config");
    const p2 = await phone(a);
    p2.send({ t: "hello" });
    expect(await p2.next("config")).toEqual({ t: "config", version: 1, data: { x: 1 } });
  });

  it("객체가 아닌 data는 무시", async () => {
    const a = await pairNew();
    const p = await phone(a);
    p.send({ t: "config:put", data: "nope" });
    expect(await p.none("config")).toBe(true);
  });

  it("pc:rename, pc:remove는 폰만, 지운 PC는 4001로 끊기고 다시 못 붙는다", async () => {
    const a = await pairNew("집 PC");
    const p = await phone(a);
    const c = await pc(a);
    await p.next("pcs");
    c.send({ t: "pc:remove", pcId: a.pcId });
    expect(await p.none("pcs")).toBe(true);

    p.send({ t: "pc:rename", pcId: a.pcId, name: "거실 PC" });
    expect((await p.next("pcs")).list[0].name).toBe("거실 PC");

    p.send({ t: "pc:remove", pcId: a.pcId });
    expect((await p.next("pcs")).list).toEqual([]);
    await new Promise((r) => setTimeout(r, 100));
    expect(c.closed()).toEqual({ code: 4001 });
    expect((await connect({ role: "pc", user: a.userId, pc: a.pcId, token: a.pcToken })).status).toBe(401);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd relay && npx vitest run test/config.test.ts`
Expected: FAIL (timeout waiting for config)

- [ ] **Step 3: 구현** `handle`의 switch 안에 추가

```ts
      case "config:put": {
        if (!m.data || typeof m.data !== "object") return;
        const json = JSON.stringify(m.data);
        if (json.length > 256_000) return;
        const version = Number(this.getMeta("configVersion") ?? "0") + 1;
        this.setMeta("config", json);
        this.setMeta("configVersion", String(version));
        const out = this.configMsg();
        for (const w of this.ctx.getWebSockets()) {
          try { w.send(out); } catch {}
        }
        return;
      }
      case "pc:rename":
        if (att.role !== "phone" || typeof m.pcId !== "string" || typeof m.name !== "string") return;
        this.sql.exec("UPDATE pcs SET name = ? WHERE pc_id = ?", m.name.trim().slice(0, 60) || "PC", m.pcId);
        this.broadcastPcs();
        return;
      case "pc:remove":
        if (att.role !== "phone" || typeof m.pcId !== "string") return;
        await this.removePc(m.pcId);
        return;
```

`removePc`는 Task 8에서 이미 연결을 4001로 닫고 `broadcastPcs`를 부른다. 닫히는 소켓이 목록에 잠깐 남아 online으로 보일 수 있으나 행이 지워졌으므로 목록에 나오지 않는다.

- [ ] **Step 4: 통과 확인**

Run: `cd relay && npm test`
Expected: 모든 테스트 pass

- [ ] **Step 5: 타입 검사**

Run: `cd relay && npx tsc --noEmit`
Expected: 오류 없음

- [ ] **Step 6: Commit**

```bash
git add relay/src/room.ts relay/test/config.test.ts
git commit -m "feat(relay): 설정 저장 동기화, PC 이름 바꾸기와 지우기"
```

---

### Task 13: 로컬에서 실제로 돌려 보기

**Files:** 없음 (확인만)

- [ ] **Step 1: 로컬 서버 켜기**

Run (백그라운드): `cd relay && npx wrangler dev --port 8787`
Expected: `Ready on http://localhost:8787`

- [ ] **Step 2: 짝짓기를 손으로 해 보기**

```bash
curl -s localhost:8787/health
S=$(curl -s -X POST localhost:8787/api/pair/start -H 'content-type: application/json' -d '{"pcName":"테스트 PC","pcSecret":"abc"}'); echo $S
CODE=$(echo $S | node -pe 'JSON.parse(require("fs").readFileSync(0)).code')
curl -s -X POST localhost:8787/api/pair/claim -H 'content-type: application/json' -d "{\"code\":\"$CODE\"}"
```

Expected: `ok`, start 결과에 6자리 code, claim 결과에 userId, userKey, pcId, pcSecret `abc`

- [ ] **Step 3: 서버 끄기.** 커밋할 것 없음.

---

### Task 14: Cloudflare 배포 (사용자와 함께)

**Files:** 없음

- [ ] **Step 1: 사용자에게 로그인 요청**

사용자에게 프롬프트에 `! cd relay && npx wrangler login`을 입력해 달라고 한다(브라우저에서 Cloudflare 계정 승인). 계정이 없으면 무료 가입부터.

- [ ] **Step 2: 배포**

Run: `cd relay && npx wrangler deploy`
Expected: `https://phone-deck-relay.<계정>.workers.dev` 주소 출력

- [ ] **Step 3: 배포본 확인**

Run: `curl -s https://phone-deck-relay.<계정>.workers.dev/health`
Expected: `ok`

- [ ] **Step 4: 주소 기록**

`protocol/PROTOCOL.md` 맨 아래에 추가:

```markdown
## 배포 주소

- 중계: `https://phone-deck-relay.<계정>.workers.dev` (나중에 relay.deck.bgnl.kr 같은 이름을 붙일 수 있음)
```

```bash
git add protocol/PROTOCOL.md
git commit -m "docs: 중계 서버 배포 주소"
```
