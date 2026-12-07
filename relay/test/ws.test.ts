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
