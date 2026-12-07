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

export async function connect(qs: Record<string, string>) {
  const res = await SELF.fetch(`${BASE}/ws?${new URLSearchParams(qs)}`, { headers: { Upgrade: "websocket" } });
  if (res.status !== 101) return { status: res.status } as const;
  const ws = res.webSocket!;
  ws.accept();
  const inbox: any[] = [];
  let closed: { code: number } | null = null;
  ws.addEventListener("message", (e) => inbox.push(JSON.parse(e.data as string)));
  ws.addEventListener("close", (e) => { closed = { code: e.code }; });
  return {
    status: 101 as const,
    ws,
    send: (m: unknown) => ws.send(JSON.stringify(m)),
    closed: () => closed,
    async next(t: string, ms = 2000): Promise<any> {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const i = inbox.findIndex((m) => m.t === t);
        if (i >= 0) return inbox.splice(i, 1)[0];
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("timeout waiting for " + t);
    },
    async none(t: string, ms = 200) {
      await new Promise((r) => setTimeout(r, ms));
      return !inbox.some((m) => m.t === t);
    },
  };
}

export type Conn = Extract<Awaited<ReturnType<typeof connect>>, { status: 101 }>;

export async function phone(u: { userId: string; userKey: string }): Promise<Conn> {
  const c = await connect({ role: "phone", user: u.userId, key: u.userKey });
  if (c.status !== 101) throw new Error("phone connect " + c.status);
  return c;
}

export async function pc(u: { userId: string; pcId: string; pcToken: string }): Promise<Conn> {
  const c = await connect({ role: "pc", user: u.userId, pc: u.pcId, token: u.pcToken });
  if (c.status !== 101) throw new Error("pc connect " + c.status);
  return c;
}
