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
    this.sql.exec(
      "INSERT INTO pcs (pc_id, name, token_hash, created_at) VALUES (?, ?, ?, ?)",
      pcId, name.slice(0, 60), tokenHash, Date.now(),
    );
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

  protected broadcastPcs(exclude?: WebSocket) {
    const msg = JSON.stringify({ t: "pcs", list: this.pcsNow(exclude) });
    for (const ws of this.ctx.getWebSockets("phone")) {
      try { ws.send(msg); } catch {}
    }
  }
}
