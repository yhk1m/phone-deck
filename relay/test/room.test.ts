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
