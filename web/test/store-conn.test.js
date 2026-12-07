// © 2026 김용현
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../js/store.js";
import { Conn } from "../js/conn.js";

const memLs = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("저장소는 다시 열어도 남고 seq는 PC마다 오른다", () => {
  const ls = memLs();
  const a = createStore(ls);
  a.setUser("u1", "k".repeat(30));
  a.addPc("pc_a", "s1", "교실");
  assert.equal(a.nextSeq("pc_a"), 1);
  assert.equal(a.nextSeq("pc_a"), 2);
  assert.equal(a.nextSeq("pc_b"), 1);
  const b = createStore(ls);
  assert.equal(b.secretOf("pc_a"), "s1");
  assert.equal(b.nextSeq("pc_a"), 3);
  b.removePc("pc_a");
  assert.equal(b.secretOf("pc_a"), null);
});

test("복구 코드", () => {
  const a = createStore(memLs());
  a.setUser("abcDEF_-1", "K".repeat(43));
  const code = a.recoveryCode();
  const b = createStore(memLs());
  assert.equal(b.applyRecovery("잘못된 코드"), false);
  assert.equal(b.applyRecovery("a.b.c"), false);
  assert.equal(b.applyRecovery(" " + code + " "), true);
  assert.deepEqual(b.user, { userId: "abcDEF_-1", userKey: "K".repeat(43) });
});

test("연결이 끊기면 1, 2, 4초로 늘려 다시 붙고, 붙으면 처음으로", () => {
  const made = [];
  class FakeWS { constructor(u) { this.u = u; made.push(this); } send(s) { this.sent = s; } close() {} }
  const timers = [];
  const states = [];
  const c = new Conn({ url: () => "ws://x/" + made.length, WS: FakeWS, onState: (s) => states.push(s),
    setTimer: (fn, ms) => { timers.push(ms); return fn; }, clearTimer: () => {} });
  c.start();
  assert.equal(c.send({ t: "hello" }), false);
  made[0].onclose();
  made[1] ?? timers.length;
  assert.deepEqual(timers, [1000]);
  c.timer(); // 다시 붙기
  made[1].onclose();
  assert.deepEqual(timers, [1000, 2000]);
  c.timer();
  made[2].onopen();
  assert.equal(c.send({ t: "hello" }), true);
  assert.equal(made[2].sent, '{"t":"hello"}');
  made[2].onclose();
  assert.deepEqual(timers, [1000, 2000, 1000]);
  assert.equal(made[2].u, "ws://x/2");
  assert.ok(states.includes("open"));
});

test("연결 정보를 홈 화면 앱으로 옮긴다", () => {
  const a = createStore(memLs());
  a.setUser("u_1", "K".repeat(43));
  a.addPc("pc_abcdef", "sec", "교실 PC");
  a.setLastPc("pc_abcdef");
  const code = a.exportCreds();
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const b = createStore(memLs());
  assert.equal(b.importCreds("엉터리"), false);
  assert.equal(b.importCreds(code), true);
  assert.deepEqual(b.user, { userId: "u_1", userKey: "K".repeat(43) });
  assert.equal(b.secretOf("pc_abcdef"), "sec");
  assert.equal(b.pcs.pc_abcdef.name, "교실 PC");
  assert.equal(b.lastPc, "pc_abcdef");
  assert.equal(b.importCreds(code), false); // 이미 있으면 덮지 않음
});

test("잠금 뒤 죽은 소켓: 확인에 답이 없으면 버리고 새로 붙는다", () => {
  const made = [];
  class FakeWS { constructor() { made.push(this); } send() {} close() { this.closed = true; } }
  const pending = [];
  const c = new Conn({ url: () => "ws://x", WS: FakeWS, setTimer: (fn) => { pending.push(fn); return fn; }, clearTimer: () => {} });
  c.start();
  made[0].onopen();
  c.check({ t: "hello" });
  pending.pop()(); // 3초 지나도 답 없음
  assert.equal(made.length, 2);
  assert.ok(made[0].closed);
  made[1].onopen();
  c.check({ t: "hello" });
  made[1].onmessage({ data: '{"t":"pcs"}' }); // 답이 왔다
  pending.pop()();
  assert.equal(made.length, 2);
  // 붙는 중에 멈춘 소켓도 깨우면 새로
  c.stop(); c.start();
  c.wake();
  assert.equal(made.length, 4);
});
