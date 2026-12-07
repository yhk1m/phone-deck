// © 2026 김용현
// lucide-static 에서 쓸 아이콘만 골라 js/icons.js 로 만든다.
// 쓰는 법: node tools/make-icons.mjs <lucide-static/icons 폴더>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PRESET_ICONS } from "../js/presets.js";

const dir = process.argv[2];
const UI = ["pencil", "settings", "chevron-down", "x", "check", "trash-2", "plus", "grip", "arrow-left",
  "circle-alert", "refresh-cw", "wifi", "usb", "cloud", "monitor-smartphone", "laptop", "key-round", "copy", "link"];
// 사용자가 버튼에 고를 수 있는 아이콘 (기본 세트에 쓴 것도 모두 포함)
const PICK = ["keyboard", "command", "folder", "folder-open", "file", "file-text", "globe", "link", "app-window",
  "terminal", "code", "music", "headphones", "mic", "mic-off", "video", "camera", "image", "sun", "moon",
  "star", "heart", "house", "mail", "search", "bookmark", "flag", "zap", "power", "lock", "rocket",
  "calculator", "clock", "bell", "printer", "download", "upload", "scissors", "redo-2", "rotate-cw",
  "zoom-in", "zoom-out", "message-circle", "users", "graduation-cap", "book-open", "notebook-pen", "map"];
const names = [...new Set([...PRESET_ICONS, ...UI, ...PICK])];
const out = {};
for (const n of names) {
  const f = join(dir, n + ".svg");
  if (!existsSync(f)) { console.error("없음:", n); process.exitCode = 1; continue; }
  const svg = readFileSync(f, "utf8");
  out[n] = svg.slice(svg.indexOf(">", svg.indexOf("<svg")) + 1, svg.lastIndexOf("</svg>")).replace(/\s*\n\s*/g, "").trim();
}
const body = `// © 2026 김용현
// 자동 생성: node tools/make-icons.mjs. 아이콘은 lucide-static 1.88.0 (ISC License, Copyright (c) Lucide Contributors)
export const ICONS = ${JSON.stringify(out, null, 0).replace(/","/g, '",\n  "').replace(/^\{/, "{\n  ").replace(/\}$/, ",\n}")};

export const PICKABLE = ${JSON.stringify(names.filter((n) => !["settings", "chevron-down", "x", "check", "trash-2", "grip", "arrow-left", "circle-alert", "refresh-cw", "key-round"].includes(n)))};

/** 아이콘 SVG 문자열. 모르는 이름이면 빈 문자열 */
export function icon(name, size = 24, label = "") {
  const inner = ICONS[name];
  if (!inner) return "";
  const a = label ? \`role="img" aria-label="\${label}"\` : 'aria-hidden="true"';
  return \`<svg class="ic" \${a} width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">\${inner}</svg>\`;
}
`;
writeFileSync(new URL("../js/icons.js", import.meta.url), body);
console.log(names.length, "개");
