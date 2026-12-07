// © 2026 김용현
import { randomId, sha256Hex } from "./crypto";
import type { Env } from "./types";
export { Pairing } from "./pairing";
export { UserRoom } from "./room";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS } });
}

const isStr = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const v = await req.json();
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function pairing(env: Env) {
  return env.PAIRING.get(env.PAIRING.idFromName("pairing"));
}

function room(env: Env, userId: string) {
  return env.ROOM.get(env.ROOM.idFromName(userId));
}

const PC_ID = /^pc_[A-Za-z0-9_-]{6,24}$/;

async function pairStart(req: Request, env: Env) {
  const b = await readJson(req);
  if (!b || !isStr(b.pcName, 60) || !isStr(b.pcSecret, 100)) return json({ error: "bad_request" }, 400);
  if (b.pcId !== undefined && !(typeof b.pcId === "string" && PC_ID.test(b.pcId))) return json({ error: "bad_request" }, 400);
  return json(await pairing(env).start(b.pcName, b.pcSecret, { pcId: b.pcId as string | undefined }));
}

async function pairStatus(url: URL, env: Env) {
  const pairId = url.searchParams.get("pairId");
  if (!isStr(pairId, 100)) return json({ error: "bad_request" }, 400);
  return json(await pairing(env).status(pairId));
}

async function pairClaim(req: Request, env: Env) {
  const b = await readJson(req);
  if (!b) return json({ error: "bad_request" }, 400);
  const by = isStr(b.pairId, 100) ? { pairId: b.pairId } : isStr(b.code, 20) ? { code: b.code } : null;
  if (!by) return json({ error: "bad_request" }, 400);

  const pk = await pairing(env).peek(by);
  if (!pk.ok) return json({ error: pk.reason }, pk.reason === "throttled" ? 429 : 404);

  let userId: string;
  let newUserKey: string | undefined;
  if (b.userId !== undefined) {
    if (!isStr(b.userId, 100) || !isStr(b.userKey, 100)) return json({ error: "bad_request" }, 400);
    if (!(await room(env, b.userId).checkUser(b.userKey))) return json({ error: "bad_user" }, 401);
    userId = b.userId;
  } else {
    userId = randomId(16);
    newUserKey = randomId(32);
    await room(env, userId).init(await sha256Hex(newUserKey));
  }

  const pcId = pk.pcId ?? "pc_" + randomId(9);
  const pcToken = randomId(32);
  if (!(await pairing(env).complete(pk.pairId, { userId, pcId, pcToken }))) {
    return json({ error: "not_found" }, 404);
  }
  await room(env, userId).addPc(pcId, pk.pcName, await sha256Hex(pcToken));
  return json({ userId, ...(newUserKey ? { userKey: newUserKey } : {}), pcId, pcName: pk.pcName, pcSecret: pk.pcSecret });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === "/health") return new Response("ok", { headers: CORS });
    if (url.pathname === "/api/pair/start" && req.method === "POST") return pairStart(req, env);
    if (url.pathname === "/api/pair/status" && req.method === "GET") return pairStatus(url, env);
    if (url.pathname === "/api/pair/claim" && req.method === "POST") return pairClaim(req, env);
    if (url.pathname === "/ws") {
      const userId = url.searchParams.get("user");
      if (!isStr(userId, 100) || req.headers.get("Upgrade") !== "websocket") {
        return new Response("bad request", { status: 400 });
      }
      return room(env, userId).fetch(req);
    }
    return json({ error: "not_found" }, 404);
  },
} satisfies ExportedHandler<Env>;
