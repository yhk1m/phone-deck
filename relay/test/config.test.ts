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
