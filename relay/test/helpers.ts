import { SELF } from "cloudflare:test";

export const BASE = "https://relay.test";

export async function post(path: string, body: unknown) {
  const res = await SELF.fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

export async function get(path: string) {
  const res = await SELF.fetch(BASE + path);
  return { status: res.status, body: (await res.json()) as any };
}

/** 새 사용자로 PC 하나 짝짓기. 기존 사용자면 user 넘김 */
export async function pairNew(pcName = "집 PC", user?: { userId: string; userKey: string }) {
  const s = await post("/api/pair/start", { pcName, pcSecret: "secret-" + pcName });
  const c = await post("/api/pair/claim", { code: s.body.code, ...(user ? { userId: user.userId, userKey: user.userKey } : {}) });
  const st = await get(`/api/pair/status?pairId=${s.body.pairId}`);
  return {
    userId: c.body.userId as string,
    userKey: (c.body.userKey ?? user?.userKey) as string,
    pcId: c.body.pcId as string,
    pcToken: st.body.pcToken as string,
    claim: c,
    status: st,
  };
}
