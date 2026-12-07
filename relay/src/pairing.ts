// © 2026 김용현
import { DurableObject } from "cloudflare:workers";
import { randomId, sixDigits } from "./crypto";
import type { Env } from "./types";

const TTL = 5 * 60_000;

export interface PairResult {
  userId: string;
  pcId: string;
  pcToken: string;
}

interface Rec {
  pairId: string;
  code: string;
  pcName: string;
  pcSecret: string;
  pcId: string | null;
  expiresAt: number;
  result: PairResult | null;
}

export type PeekResult =
  | { ok: true; pairId: string; pcName: string; pcSecret: string; pcId: string | null }
  | { ok: false; reason: "not_found" | "throttled" };

export type StatusResult = { state: "waiting" } | { state: "expired" } | ({ state: "done" } & PairResult);

export class Pairing extends DurableObject<Env> {
  private fails: number[] = [];

  /** startedAt은 테스트에서 만료를 흉내 낼 때만 넘긴다 */
  async start(pcName: string, pcSecret: string, opts: { pcId?: string; startedAt?: number } = {}) {
    let code: string;
    do code = sixDigits();
    while (await this.liveByCode(code, Date.now()));
    const rec: Rec = {
      pairId: randomId(16),
      code,
      pcName: pcName.slice(0, 60),
      pcSecret,
      pcId: opts.pcId ?? null,
      expiresAt: (opts.startedAt ?? Date.now()) + TTL,
      result: null,
    };
    await this.ctx.storage.put(`p:${rec.pairId}`, rec);
    await this.ctx.storage.put(`c:${code}`, rec.pairId);
    return { pairId: rec.pairId, code, expiresAt: rec.expiresAt };
  }

  private async liveByCode(code: string, now: number): Promise<Rec | null> {
    const pairId = await this.ctx.storage.get<string>(`c:${code}`);
    if (!pairId) return null;
    const rec = await this.ctx.storage.get<Rec>(`p:${pairId}`);
    if (!rec || rec.result || rec.expiresAt < now) return null;
    return rec;
  }

  async peek(by: { code?: string; pairId?: string }): Promise<PeekResult> {
    const now = Date.now();
    let rec: Rec | null = null;
    if (by.pairId) {
      const r = await this.ctx.storage.get<Rec>(`p:${by.pairId}`);
      rec = r && !r.result && r.expiresAt >= now ? r : null;
    } else if (by.code) {
      this.fails = this.fails.filter((t) => t > now - 60_000);
      if (this.fails.length >= 30) return { ok: false, reason: "throttled" };
      rec = await this.liveByCode(by.code, now);
      if (!rec) this.fails.push(now);
    }
    if (!rec) return { ok: false, reason: "not_found" };
    return { ok: true, pairId: rec.pairId, pcName: rec.pcName, pcSecret: rec.pcSecret, pcId: rec.pcId ?? null };
  }

  async complete(pairId: string, result: PairResult): Promise<boolean> {
    const rec = await this.ctx.storage.get<Rec>(`p:${pairId}`);
    if (!rec || rec.result || rec.expiresAt < Date.now()) return false;
    rec.result = result;
    rec.pcSecret = "";
    await this.ctx.storage.put(`p:${pairId}`, rec);
    await this.ctx.storage.delete(`c:${rec.code}`);
    return true;
  }

  async status(pairId: string): Promise<StatusResult> {
    const rec = await this.ctx.storage.get<Rec>(`p:${pairId}`);
    if (!rec) return { state: "expired" };
    if (rec.result) {
      await this.ctx.storage.delete(`p:${pairId}`);
      return { state: "done", ...rec.result };
    }
    if (rec.expiresAt < Date.now()) {
      await this.ctx.storage.delete([`p:${pairId}`, `c:${rec.code}`]);
      return { state: "expired" };
    }
    return { state: "waiting" };
  }
}
