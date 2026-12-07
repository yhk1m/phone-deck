import { describe, expect, it } from "vitest";
import { randomId, sha256Hex, safeEqual, sixDigits } from "../src/crypto";

describe("crypto", () => {
  it("randomId는 base64url이고 매번 다르다", () => {
    const a = randomId(16), b = randomId(16);
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a).not.toBe(b);
  });
  it("sha256Hex", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  it("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
  });
  it("sixDigits", () => {
    for (let i = 0; i < 50; i++) expect(sixDigits()).toMatch(/^\d{6}$/);
  });
});
