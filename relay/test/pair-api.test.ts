import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { get, pairNew, post } from "./helpers";

describe("짝짓기 API", () => {
  it("새 사용자: claim이 userKey, pcSecret을 주고 PC는 status로 토큰을 받는다", async () => {
    const r = await pairNew("집 PC");
    expect(r.claim.status).toBe(200);
    expect(r.claim.body).toMatchObject({ pcName: "집 PC", pcSecret: "secret-집 PC" });
    expect(r.userKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.pcId).toMatch(/^pc_/);
    expect(r.status.body).toMatchObject({ state: "done", userId: r.userId, pcId: r.pcId });
    expect(r.pcToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("기존 사용자에 두 번째 PC, userKey는 다시 주지 않는다", async () => {
    const a = await pairNew("집 PC");
    const b = await pairNew("교실 PC", { userId: a.userId, userKey: a.userKey });
    expect(b.claim.status).toBe(200);
    expect(b.claim.body.userId).toBe(a.userId);
    expect(b.claim.body.userKey).toBeUndefined();
    expect(b.pcId).not.toBe(a.pcId);
  });

  it("틀린 userKey면 401, 짝짓기는 그대로 남는다", async () => {
    const a = await pairNew();
    const s = await post("/api/pair/start", { pcName: "B", pcSecret: "s" });
    const bad = await post("/api/pair/claim", { code: s.body.code, userId: a.userId, userKey: "wrong" });
    expect(bad.status).toBe(401);
    const ok = await post("/api/pair/claim", { pairId: s.body.pairId, userId: a.userId, userKey: a.userKey });
    expect(ok.status).toBe(200);
  });

  it("없는 코드는 404, 형식 오류는 400", async () => {
    expect((await post("/api/pair/claim", { code: "000000x" })).status).toBe(404);
    expect((await post("/api/pair/start", { pcName: 3 })).status).toBe(400);
  });

  it("대기 중 status는 waiting", async () => {
    const s = await post("/api/pair/start", { pcName: "A", pcSecret: "s" });
    expect((await get(`/api/pair/status?pairId=${s.body.pairId}`)).body).toEqual({ state: "waiting" });
  });

  it("CORS 헤더와 OPTIONS", async () => {
    const res = await SELF.fetch("https://relay.test/api/pair/start", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("PC가 정한 pcId를 쓰고, 같은 pcId로 다시 짝지으면 옛 토큰은 401", async () => {
    const { connect } = await import("./helpers");
    const s1 = await post("/api/pair/start", { pcName: "A", pcSecret: "s", pcId: "pc_fixed0001" });
    const c1 = await post("/api/pair/claim", { pairId: s1.body.pairId });
    expect(c1.body.pcId).toBe("pc_fixed0001");
    const t1 = (await get("/api/pair/status?pairId=" + s1.body.pairId)).body.pcToken;

    const s2 = await post("/api/pair/start", { pcName: "A2", pcSecret: "s2", pcId: "pc_fixed0001" });
    const c2 = await post("/api/pair/claim", { pairId: s2.body.pairId, userId: c1.body.userId, userKey: c1.body.userKey });
    expect(c2.body.pcId).toBe("pc_fixed0001");
    const t2 = (await get("/api/pair/status?pairId=" + s2.body.pairId)).body.pcToken;

    expect((await connect({ role: "pc", user: c1.body.userId, pc: "pc_fixed0001", token: t1 })).status).toBe(401);
    expect((await connect({ role: "pc", user: c1.body.userId, pc: "pc_fixed0001", token: t2 })).status).toBe(101);
  });

  it("pcId 형식이 틀리면 400", async () => {
    expect((await post("/api/pair/start", { pcName: "A", pcSecret: "s", pcId: "bad id" })).status).toBe(400);
  });
});
