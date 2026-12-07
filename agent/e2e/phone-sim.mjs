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
