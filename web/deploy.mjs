// © 2026 김용현
// web/ 과 protocol/*.js 를 C:/Users/Public/phone-deck-web/dist 로 모아 Cloudflare Pages 에 올린다.
// 한글 경로에서 wrangler 가 멈춰서 공용 폴더에서 올린다. 재귀 fs 함수 대신 직접 돈다.
// 쓰는 법: node deploy.mjs [--dry]
import { readdirSync, statSync, mkdirSync, copyFileSync, rmSync, rmdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL(".", import.meta.url));
const root = join(web, "..");
const out = "C:/Users/Public/phone-deck-web/dist";
const SKIP = new Set(["test", "tools", "node_modules", "dev.mjs", "deploy.mjs", "package.json", "pc.html"]);

function clear(dir) {
  if (!existsSync(dir)) return;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { clear(p); rmdirSync(p); }
    else rmSync(p);
  }
}
function copy(from, to, top = false) {
  mkdirSync(to, { recursive: true });
  for (const n of readdirSync(from)) {
    if (top && (SKIP.has(n) || n.startsWith("_"))) continue;
    const p = join(from, n);
    if (statSync(p).isDirectory()) copy(p, join(to, n));
    else copyFileSync(p, join(to, n));
  }
}

clear(out);
copy(web, out, true);
mkdirSync(join(out, "protocol"), { recursive: true });
for (const n of readdirSync(join(root, "protocol")))
  if (n.endsWith(".js") && !n.endsWith(".test.js")) copyFileSync(join(root, "protocol", n), join(out, "protocol", n));
console.log("모음:", out);
if (process.argv.includes("--dry")) process.exit(0);
const wrangler = "C:/Users/Public/phone-deck-relay/node_modules/wrangler/bin/wrangler.js";
// Cloudflare Pages 프로젝트 phone-deck (바깥 DNS인 가비아 CNAME 으로 deck.bgnl.kr 을 붙이려고 Pages 를 쓴다)
execFileSync(process.execPath, [wrangler, "pages", "deploy", "dist", "--project-name", "phone-deck", "--branch", "main", "--commit-dirty=true"],
  { cwd: "C:/Users/Public/phone-deck-web", stdio: "inherit" });
