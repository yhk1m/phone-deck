// 사용: node extract.mjs <plan.md> <taskNo> [--only 경로일부]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const [plan, taskNo, flag, only] = process.argv.slice(2);
const text = readFileSync(plan, "utf8");
const sections = text.split(/\n### Task /);
const sec = sections.find((s) => s.startsWith(taskNo + ":"));
if (!sec) throw new Error("task not found: " + taskNo);
const re = /`{3}[a-z]*\n([\s\S]*?)`{3}/g;
let m, n = 0;
while ((m = re.exec(sec))) {
  const lines = m[1].split("\n");
  const head = lines[0].match(/^(?:\/\/|<!--)\s*file:\s*(\S+?)\s*(?:-->)?\s*$/);
  if (!head) continue;
  const path = head[1];
  if (flag === "--only" && !path.includes(only)) continue;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.slice(1).join("\n"));
  console.log("wrote", path);
  n++;
}
if (!n) throw new Error("no files written");
