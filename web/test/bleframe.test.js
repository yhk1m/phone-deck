// © 2026 김용현
import { test } from "node:test";
import assert from "node:assert/strict";
import { split, createAssembler } from "../js/bleframe.js";

for (const [text, size] of [["", 19], ['{"t":"hello"}', 19], ["가나다라마바사아자차카타파하 abc 가나다라마바사아자차카타파하", 7]]) {
  test(`조각으로 나눴다 다시 합친다 (${size}바이트)`, () => {
    const a = createAssembler();
    let got = null;
    for (const c of split(text, size)) {
      assert.ok(c.length <= size);
      assert.equal(got, null);
      got = a.push(c);
    }
    assert.equal(got, text);
  });
}

test("너무 긴 메시지는 버리고 다음 메시지는 받는다", () => {
  const a = createAssembler(10);
  for (const c of split("x".repeat(30), 8)) assert.equal(a.push(c), null);
  assert.equal(a.push(split("ok", 8)[0]), "ok");
});

test("DataView 조각도 받는다", () => {
  const a = createAssembler();
  const [c] = split("hi", 20);
  assert.equal(a.push(new DataView(c.buffer)), "hi");
});
