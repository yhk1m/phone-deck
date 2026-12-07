// © 2026 김용현
import { test } from "node:test";
import assert from "node:assert/strict";
import * as D from "../js/deck.js";
import { defaultConfig } from "../js/presets.js";

test("기본 설정은 모든 버튼이 검사를 통과하고 15칸이다", () => {
  const c = D.normalize(defaultConfig());
  assert.equal(c.profiles.length, 6);
  const ids = new Set();
  for (const p of c.profiles)
    for (const pg of p.pages) {
      assert.equal(pg.buttons.length, 15);
      for (const b of pg.buttons) {
        assert.ok(b, `${p.name} 빈칸`);
        assert.equal(D.checkButton(b), null, `${p.name} ${b.label}`);
        assert.ok(!ids.has(b.id));
        ids.add(b.id);
      }
    }
});

test("앞 창 프로그램으로 프로필을 고른다 (대소문자 무시)", () => {
  const c = D.normalize(defaultConfig());
  assert.equal(D.profileForApp(c, "excel.exe"), "p_excel");
  assert.equal(D.profileForApp(c, "HWP.EXE"), "p_hwp");
  assert.equal(D.profileForApp(c, "chrome.exe"), "p_basic");
  assert.equal(D.profileForApp(c, ""), "p_basic");
});

test("자리 바꾸기와 지우기는 새 설정을 돌려준다", () => {
  const c = D.normalize(defaultConfig());
  const n = D.swapButtons(c, "p_basic", "pg_basic_1", 0, 14);
  assert.equal(n.profiles[0].pages[0].buttons[0].label, "되돌리기");
  assert.equal(c.profiles[0].pages[0].buttons[0].label, "이전");
  const r = D.removeButton(n, "p_basic", "pg_basic_1", 0);
  assert.equal(r.profiles[0].pages[0].buttons[0], null);
});

test("폴더 버튼을 지우면 하위 페이지도 지운다", () => {
  let c = D.normalize(defaultConfig());
  const { config, pageId } = D.addPage(c, "p_basic", { sub: true });
  c = D.setButton(config, "p_basic", "pg_basic_1", 0, { id: "f1", label: "폴더", action: { type: "folder", pageId } });
  assert.equal(D.mainPages(D.getProfile(c, "p_basic")).length, 1);
  assert.equal(D.getProfile(c, "p_basic").pages.length, 2);
  c = D.removeButton(c, "p_basic", "pg_basic_1", 0);
  assert.equal(D.getProfile(c, "p_basic").pages.length, 1);
});

test("마지막 페이지와 기본 프로필은 지우지 않는다", () => {
  const c = D.normalize(defaultConfig());
  assert.equal(D.removePage(c, "p_basic", "pg_basic_1"), c);
  assert.equal(D.removeProfile(c, "p_basic"), c);
  assert.equal(D.removeProfile(c, "p_excel").profiles.length, 5);
});

test("normalize는 모자란 칸을 채우고 잘못된 설정은 null", () => {
  assert.equal(D.normalize(null), null);
  assert.equal(D.normalize({ profiles: [] }), null);
  const c = D.normalize({ profiles: [{ id: "x", name: "x", pages: [{ id: "a", buttons: [] }] }] });
  assert.equal(c.profiles[0].pages[0].buttons.length, 15);
  assert.equal(c.defaultProfileId, "x");
});

test("버튼 검사 문구", () => {
  assert.match(D.checkButton({ label: "", action: { type: "hotkey", keys: "A" } }), /이름/);
  assert.match(D.checkButton({ label: "a", action: { type: "hotkey", keys: "Ctrl+" } }), /키/);
  assert.match(D.checkButton({ label: "a", action: { type: "open", kind: "url", target: { default: "naver.com" } } }), /https/);
  assert.equal(D.checkButton({ label: "a", action: { type: "open", kind: "url", target: { pc_1: "https://a.kr" } } }), null);
  assert.equal(D.openTarget({ target: { default: "a", pc_1: "b" } }, "pc_1"), "b");
  assert.equal(D.openTarget({ target: { default: "a" } }, "pc_2"), "a");
});
