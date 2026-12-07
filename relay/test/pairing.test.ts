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
    expect(pk).toEqual({ ok: true, pairId: s.pairId, pcName: "집 PC", pcSecret: "sec", pcId: null });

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
    const s = await p.start("A", "sec", { startedAt: Date.now() - 6 * 60_000 });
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
  it("pcId를 넘기면 peek가 돌려준다", async () => {
    const p = stub();
    const s = await p.start("A", "sec", { pcId: "pc_mine123" });
    expect(await p.peek({ pairId: s.pairId })).toMatchObject({ ok: true, pcId: "pc_mine123" });
  });
});
