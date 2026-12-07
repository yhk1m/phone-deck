// © 2026 김용현
import { DurableObject } from "cloudflare:workers";
import { safeEqual, sha256Hex } from "./crypto";
import type { Attachment, Env } from "./types";

export interface PcInfo {
  pcId: string;
  name: string;
  online: boolean;
  app: string;
}

export class UserRoom extends DurableObject<Env> {
  protected sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pcs (
        pc_id TEXT PRIMARY KEY, name TEXT NOT NULL,
        token_hash TEXT NOT NULL, created_at INTEGER NOT NULL
      );
    `);
  }

  protected getMeta(k: string): string | null {
    const rows = this.sql.exec<{ v: string }>("SELECT v FROM meta WHERE k = ?", k).toArray();
    return rows.length ? rows[0].v : null;
  }

  protected setMeta(k: string, v: string) {
    this.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }

  async init(userKeyHash: string): Promise<boolean> {
    if (this.getMeta("userKeyHash")) return false;
    this.setMeta("userKeyHash", userKeyHash);
    this.setMeta("configVersion", "0");
    this.setMeta("config", "null");
    return true;
  }

  async checkUser(userKey: string): Promise<boolean> {
    const h = this.getMeta("userKeyHash");
    return !!h && safeEqual(h, await sha256Hex(userKey));
  }

  async addPc(pcId: string, name: string, tokenHash: string): Promise<void> {
    const existed = this.sql.exec("SELECT 1 FROM pcs WHERE pc_id = ?", pcId).toArray().length > 0;
    this.sql.exec(
      `INSERT INTO pcs (pc_id, name, token_hash, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(pc_id) DO UPDATE SET name = excluded.name, token_hash = excluded.token_hash`,
      pcId, name.slice(0, 60), tokenHash, Date.now(),
    );
    if (existed) {
      for (const ws of this.ctx.getWebSockets(`pc:${pcId}`)) {
        try { ws.close(4000, "repaired"); } catch {}
      }
    }
    this.broadcastPcs();
  }

  async removePc(pcId: string): Promise<void> {
    this.sql.exec("DELETE FROM pcs WHERE pc_id = ?", pcId);
    for (const ws of this.ctx.getWebSockets(`pc:${pcId}`)) {
      try { ws.close(4001, "removed"); } catch {}
    }
    this.broadcastPcs();
  }

  async checkPc(pcId: string, token: string): Promise<boolean> {
    const rows = this.sql.exec<{ token_hash: string }>("SELECT token_hash FROM pcs WHERE pc_id = ?", pcId).toArray();
    return rows.length > 0 && safeEqual(rows[0].token_hash, await sha256Hex(token));
  }

  async listPcs(): Promise<PcInfo[]> {
    return this.pcsNow();
  }

  protected pcsNow(exclude?: WebSocket): PcInfo[] {
    const rows = this.sql.exec<{ pc_id: string; name: string }>(
      "SELECT pc_id, name FROM pcs ORDER BY created_at",
    ).toArray();
    return rows.map((r) => {
      const socks = this.ctx.getWebSockets(`pc:${r.pc_id}`).filter((w) => w !== exclude);
      const att = socks.length ? (socks[0].deserializeAttachment() as Attachment) : null;
      return { pcId: r.pc_id, name: r.name, online: socks.length > 0, app: att && att.role === "pc" ? att.app : "" };
    });
  }

  protected configMsg(): string {
    return JSON.stringify({
      t: "config",
      version: Number(this.getMeta("configVersion") ?? "0"),
      data: JSON.parse(this.getMeta("config") ?? "null"),
    });
  }

  async fetch(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams;
    const role = q.get("role");
    let att: Attachment;
    if (role === "phone") {
      if (!(await this.checkUser(q.get("key") ?? ""))) return new Response("unauthorized", { status: 401 });
      att = { role: "phone" };
    } else if (role === "pc") {
      const pcId = q.get("pc") ?? "";
      if (!(await this.checkPc(pcId, q.get("token") ?? ""))) return new Response("unauthorized", { status: 401 });
      for (const old of this.ctx.getWebSockets(`pc:${pcId}`)) {
        try { old.close(4000, "replaced"); } catch {}
      }
      att = { role: "pc", pcId, app: "" };
    } else {
      return new Response("bad request", { status: 400 });
    }

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [att.role === "pc" ? `pc:${att.pcId}` : "phone"]);
    server.serializeAttachment(att);
    if (att.role === "pc") this.broadcastPcs();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string" || raw.length > 2_000_000) return;
    let m: any;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object") return;
    const att = ws.deserializeAttachment() as Attachment;
    await this.handle(ws, att, m);
  }

  protected toPhones(msg: unknown) {
    const s = JSON.stringify(msg);
    for (const w of this.ctx.getWebSockets("phone")) {
      try { w.send(s); } catch {}
    }
  }

  protected async handle(ws: WebSocket, att: Attachment, m: any): Promise<void> {
    switch (m.t) {
      case "hello":
        ws.send(JSON.stringify({ t: "pcs", list: this.pcsNow() }));
        ws.send(this.configMsg());
        return;
      case "press": {
        if (att.role !== "phone" || typeof m.pcId !== "string") return;
        const targets = this.ctx.getWebSockets(`pc:${m.pcId}`);
        if (!targets.length) {
          ws.send(JSON.stringify({ t: "result", pcId: m.pcId, seq: m.seq, ok: false, reason: "pc_offline" }));
          return;
        }
        const out = JSON.stringify({ t: "press", pcId: m.pcId, seq: m.seq, ts: m.ts, buttonId: m.buttonId, sig: m.sig });
        for (const t of targets) {
          try { t.send(out); } catch {}
        }
        return;
      }
      case "browse": {
        // PC 파일 목록, 아이콘 요청: 서명은 PC가 확인한다
        if (att.role !== "phone" || typeof m.pcId !== "string") return;
        const targets = this.ctx.getWebSockets(`pc:${m.pcId}`);
        if (!targets.length) {
          ws.send(JSON.stringify({ t: "browse:result", pcId: m.pcId, rid: m.rid, error: "pc_offline" }));
          return;
        }
        const out = JSON.stringify({ t: "browse", pcId: m.pcId, kind: m.kind, arg: m.arg, ts: m.ts, rid: m.rid, sig: m.sig });
        for (const t of targets) {
          try { t.send(out); } catch {}
        }
        return;
      }
      case "browse:result":
        if (att.role !== "pc") return;
        this.toPhones({ ...m, pcId: att.pcId });
        return;
      case "result":
        if (att.role !== "pc") return;
        this.toPhones({
          t: "result", pcId: att.pcId, seq: m.seq, ok: !!m.ok,
          ...(typeof m.reason === "string" ? { reason: m.reason.slice(0, 40) } : {}),
        });
        return;
      case "app":
        if (att.role !== "pc") return;
        att.app = String(m.app ?? "").slice(0, 100);
        ws.serializeAttachment(att);
        this.toPhones({ t: "app", pcId: att.pcId, app: att.app });
        return;
      case "config:put": {
        if (!m.data || typeof m.data !== "object") return;
        const json = JSON.stringify(m.data);
        if (json.length > 900_000) return; // 버튼 이미지 아이콘 포함
        const version = Number(this.getMeta("configVersion") ?? "0") + 1;
        this.setMeta("config", json);
        this.setMeta("configVersion", String(version));
        const out = this.configMsg();
        for (const w of this.ctx.getWebSockets()) {
          try { w.send(out); } catch {}
        }
        return;
      }
      case "pc:rename":
        if (att.role !== "phone" || typeof m.pcId !== "string" || typeof m.name !== "string") return;
        this.sql.exec("UPDATE pcs SET name = ? WHERE pc_id = ?", m.name.trim().slice(0, 60) || "PC", m.pcId);
        this.broadcastPcs();
        return;
      case "pc:remove":
        if (att.role !== "phone" || typeof m.pcId !== "string") return;
        await this.removePc(m.pcId);
        return;
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    try { ws.close(code === 1005 ? 1000 : code, "closing"); } catch {}
    if (att.role === "pc") this.broadcastPcs(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    if (att.role === "pc") this.broadcastPcs(ws);
  }

  protected broadcastPcs(exclude?: WebSocket) {
    const msg = JSON.stringify({ t: "pcs", list: this.pcsNow(exclude) });
    for (const ws of this.ctx.getWebSockets("phone")) {
      try { ws.send(msg); } catch {}
    }
  }
}
