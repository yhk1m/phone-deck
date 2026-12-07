// © 2026 김용현
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { sha256, hmacSha256, b64urlEncode, b64urlDecode, utf8 } from "./hmac.js";

test("sha256 matches node", () => {
  for (const s of ["", "abc", "가나다 한글", "x".repeat(1000)]) {
    const want = createHash("sha256").update(s, "utf8").digest("hex");
    const got = Buffer.from(sha256(utf8(s))).toString("hex");
    assert.equal(got, want);
  }
});

test("hmacSha256 matches node", () => {
  const keys = [Buffer.alloc(0), Buffer.from("key"), Buffer.alloc(100, 7)];
  for (const k of keys) {
    const want = createHmac("sha256", k).update("메시지 message", "utf8").digest("hex");
    const got = Buffer.from(hmacSha256(new Uint8Array(k), utf8("메시지 message"))).toString("hex");
    assert.equal(got, want);
  }
});

test("base64url round trip", () => {
  const b = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
  const s = b64urlEncode(b);
  assert.equal(s, Buffer.from(b).toString("base64url"));
  assert.deepEqual(b64urlDecode(s), b);
});

import { readFileSync } from "node:fs";
import { signPress, signHello, signConfig, signBrowse } from "./sign.js";

const V = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url), "utf8"));

test("signPress vectors", () => {
  for (const v of V.press) assert.equal(signPress(V.secret, v), v.sig);
});

test("signHello vectors", () => {
  for (const v of V.hello) assert.equal(signHello(V.secret, v.pcId, v.ts), v.sig);
});

test("signConfig vectors", () => {
  for (const v of V.config) assert.equal(signConfig(V.secret, v.pcId, v.ts, v.data), v.sig);
});

test("signBrowse vectors", () => {
  for (const v of V.browse) assert.equal(signBrowse(V.secret, v.pcId, v.ts, v.kind, v.arg), v.sig);
});
