// © 2026 김용현
// 키 이름 목록. PC의 KeyNames.cs와 같은 규칙이다.

export const MODIFIERS = ["Ctrl", "Shift", "Alt", "Win"];

const NAMED = ["Enter", "Esc", "Tab", "Space", "Backspace", "Delete", "Insert", "Home", "End",
  "PageUp", "PageDown", "Up", "Down", "Left", "Right"];
const SYMBOLS = ["+", "=", "-", "[", "]", ";", "'", ",", ".", "/", "\\", "`"];
const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
const DIGITS = Array.from({ length: 10 }, (_, i) => String(i));
const FKEYS = Array.from({ length: 24 }, (_, i) => "F" + (i + 1));

/** 편집 화면에서 고를 수 있는 일반 키 (수식 키 빼고) */
export const MAIN_KEYS = [...LETTERS, ...DIGITS, ...NAMED, ...FKEYS, ...SYMBOLS];

const ALL = new Map([...MODIFIERS, ...MAIN_KEYS].map((k) => [k.toLowerCase(), k]));

/** "Ctrl+Shift+S" → ["Ctrl","Shift","S"]. 모르는 키가 있으면 null */
export function parseCombo(combo) {
  if (typeof combo !== "string") return null;
  const raw = combo.trim();
  let tokens;
  if (raw === "+") tokens = ["+"];
  else if (raw.endsWith("++")) tokens = [...raw.slice(0, -2).split("+"), "+"];
  else tokens = raw.split("+");
  const out = [];
  for (const t0 of tokens) {
    const k = ALL.get(t0.trim().toLowerCase());
    if (!k) return null;
    out.push(k);
  }
  return out.length ? out : null;
}

export const isValidCombo = (combo) => parseCombo(combo) !== null;

/** 수식 키를 앞에 정해진 순서로, 일반 키는 뒤에 */
export function joinCombo(mods, key) {
  const m = MODIFIERS.filter((x) => mods.includes(x));
  return [...m, ...(key ? [key] : [])].join("+");
}

/** 키보드 이벤트 → 키 이름 (수식 키만 눌렀으면 null) */
export function keyFromEvent(e) {
  const code = e.code || "";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  const map = {
    Enter: "Enter", NumpadEnter: "Enter", Escape: "Esc", Tab: "Tab", Space: "Space", Backspace: "Backspace",
    Delete: "Delete", Insert: "Insert", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
    ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
    Equal: "=", Minus: "-", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'",
    Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Backquote: "`",
  };
  return map[code] ?? null;
}

/** 화면에 보일 이름 */
export function comboLabel(combo) {
  const ks = parseCombo(combo);
  if (!ks) return combo || "";
  const names = { Up: "위", Down: "아래", Left: "왼쪽", Right: "오른쪽", Space: "스페이스", Esc: "Esc" };
  return ks.map((k) => names[k] ?? k).join(" + ");
}
