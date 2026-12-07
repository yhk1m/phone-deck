// © 2026 김용현
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCombo, joinCombo, isValidCombo, keyFromEvent } from "../js/keys.js";

test("조합을 나눈다", () => {
  assert.deepEqual(parseCombo("Ctrl+Shift+S"), ["Ctrl", "Shift", "S"]);
  assert.deepEqual(parseCombo("ctrl+shift+]"), ["Ctrl", "Shift", "]"]);
  assert.deepEqual(parseCombo("Ctrl++"), ["Ctrl", "+"]);
  assert.deepEqual(parseCombo("Alt+="), ["Alt", "="]);
  assert.deepEqual(parseCombo("F24"), ["F24"]);
});

test("모르는 키는 거절한다", () => {
  assert.equal(parseCombo("Ctrl+Foo"), null);
  assert.equal(parseCombo("F25"), null);
  assert.equal(parseCombo(""), null);
  assert.equal(isValidCombo("Ctrl+"), false);
});

test("수식 키 순서를 맞춘다", () => {
  assert.equal(joinCombo(["Shift", "Ctrl"], "S"), "Ctrl+Shift+S");
  assert.equal(joinCombo(["Alt"], null), "Alt");
});

test("키보드 이벤트에서 이름을 얻는다", () => {
  assert.equal(keyFromEvent({ code: "KeyA" }), "A");
  assert.equal(keyFromEvent({ code: "BracketRight" }), "]");
  assert.equal(keyFromEvent({ code: "ShiftLeft" }), null);
});
