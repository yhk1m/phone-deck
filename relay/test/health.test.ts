import { SELF } from "cloudflare:test";
import { expect, it } from "vitest";

it("GET /health", async () => {
  const res = await SELF.fetch("https://relay.test/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});
