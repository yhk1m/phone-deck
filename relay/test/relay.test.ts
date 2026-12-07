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
