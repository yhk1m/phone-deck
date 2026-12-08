// © 2026 김용현
// 버튼 설정(PROTOCOL.md의 설정 JSON)을 다루는 순수 함수. 바꾸는 함수는 새 설정을 돌려준다.
import { isValidCombo } from "./keys.js";

export const CELLS = 15;
export const ACTION_TYPES = ["hotkey", "macro", "open", "media", "appVolume", "excel", "folder", "timer"];
export const EXCEL_OPS = ["sum", "average"];
/** 길게 누를 때 붙일 수 있는 할 일 (폴더, 타이머는 폰 안에서만 도는 거라 뺀다) */
export const HOLD_TYPES = ["hotkey", "macro", "open", "media", "appVolume", "excel"];
export const MEDIA_OPS = ["volUp", "volDown", "mute", "playPause", "next", "prev"];
export const OPEN_KINDS = ["program", "folder", "file", "url"];

export function uid(prefix) {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return prefix + "_" + Array.from(a, (b) => (b % 36).toString(36)).join("");
}

const clone = (c) => structuredClone(c);

export function emptyPage(extra = {}) {
  return { id: uid("pg"), buttons: Array(CELLS).fill(null), ...extra };
}

/** 모양을 맞춘다: 칸 수 15, 빈 페이지 없는 프로필엔 페이지 하나 */
export function normalize(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.profiles)) return null;
  const c = clone(data);
  c.schema = 1;
  if (typeof c.autoSwitch !== "boolean") c.autoSwitch = true;
  c.profiles = c.profiles.filter((p) => p && typeof p.id === "string");
  for (const p of c.profiles) {
    if (!Array.isArray(p.apps)) p.apps = [];
    if (!Array.isArray(p.pages) || !p.pages.length) p.pages = [emptyPage()];
    for (const pg of p.pages) {
      const b = Array.isArray(pg.buttons) ? pg.buttons.slice(0, CELLS) : [];
      while (b.length < CELLS) b.push(null);
      pg.buttons = b;
    }
  }
  if (!c.profiles.length) return null;
  if (!c.profiles.some((p) => p.id === c.defaultProfileId)) c.defaultProfileId = c.profiles[0].id;
  return c;
}

/**
 * 예전 설정을 지금 방식으로 바꾼다. 바꾼 게 있으면 true (부른 쪽이 저장).
 * - 엑셀 합계 단축키(Alt+=)는 단축키가 막힌 엑셀이 있어서 PC가 직접 수식을 넣는 엑셀 계산으로
 */
export function migrate(c) {
  let changed = false;
  for (const p of c.profiles) for (const pg of p.pages) for (const b of pg.buttons) {
    if (b?.action?.type === "hotkey" && b.action.keys === "Alt+=") { b.action = { type: "excel", op: "sum" }; changed = true; }
  }
  return changed;
}

export const getProfile = (c, id) => c.profiles.find((p) => p.id === id) ?? null;
export const getPage = (profile, id) => profile?.pages.find((p) => p.id === id) ?? null;
export const mainPages = (profile) => profile.pages.filter((p) => !p.sub);

/** 앞 창 프로그램에 맞는 프로필 id. 맞는 것이 없으면 기본 프로필 */
export function profileForApp(c, app) {
  const a = (app || "").toLowerCase();
  if (a) {
    const hit = c.profiles.find((p) => p.apps.some((x) => x.toLowerCase() === a));
    if (hit) return hit.id;
  }
  return c.defaultProfileId;
}

export function findButton(c, buttonId) {
  for (const profile of c.profiles)
    for (const page of profile.pages) {
      const index = page.buttons.findIndex((b) => b && b.id === buttonId);
      if (index >= 0) return { profile, page, index, button: page.buttons[index] };
    }
  return null;
}

function editPage(c, profileId, pageId, fn) {
  const n = clone(c);
  const page = getPage(getProfile(n, profileId), pageId);
  if (!page) return c;
  fn(page, n);
  return n;
}

export const setButton = (c, profileId, pageId, index, button) =>
  editPage(c, profileId, pageId, (pg) => { pg.buttons[index] = button ? clone(button) : null; });

export const swapButtons = (c, profileId, pageId, i, j) =>
  editPage(c, profileId, pageId, (pg) => { [pg.buttons[i], pg.buttons[j]] = [pg.buttons[j], pg.buttons[i]]; });

/** 폴더 버튼이 가리키는 하위 페이지까지 모두 지운다 */
export function removeButton(c, profileId, pageId, index) {
  return editPage(c, profileId, pageId, (pg, n) => {
    const b = pg.buttons[index];
    pg.buttons[index] = null;
    if (b?.action?.type === "folder") dropPage(getProfile(n, profileId), b.action.pageId);
  });
}

function dropPage(profile, pageId) {
  const page = getPage(profile, pageId);
  if (!page) return;
  profile.pages = profile.pages.filter((p) => p.id !== pageId);
  for (const b of page.buttons) if (b?.action?.type === "folder") dropPage(profile, b.action.pageId);
}

export function addPage(c, profileId, extra = {}) {
  const n = clone(c);
  const page = emptyPage(extra);
  getProfile(n, profileId)?.pages.push(page);
  return { config: n, pageId: page.id };
}

/** 마지막 남은 일반 페이지는 지우지 않는다 */
export function removePage(c, profileId, pageId) {
  const n = clone(c);
  const p = getProfile(n, profileId);
  if (!p || mainPages(p).length <= 1 && !getPage(p, pageId)?.sub) return c;
  dropPage(p, pageId);
  for (const pg of p.pages)
    pg.buttons = pg.buttons.map((b) => (b?.action?.type === "folder" && !getPage(p, b.action.pageId) ? null : b));
  return n;
}

export function addProfile(c, name, apps = []) {
  const n = clone(c);
  const profile = { id: uid("p"), name: name.trim().slice(0, 30) || "새 프로필", apps, pages: [emptyPage()] };
  n.profiles.push(profile);
  return { config: n, profileId: profile.id };
}

export function updateProfile(c, profileId, patch) {
  const n = clone(c);
  const p = getProfile(n, profileId);
  if (!p) return c;
  if (patch.name !== undefined) p.name = patch.name.trim().slice(0, 30) || p.name;
  if (patch.apps !== undefined) p.apps = patch.apps.map((a) => a.trim()).filter(Boolean);
  return n;
}

/** 기본 프로필은 지우지 않는다 */
export function removeProfile(c, profileId) {
  if (profileId === c.defaultProfileId) return c;
  const n = clone(c);
  n.profiles = n.profiles.filter((p) => p.id !== profileId);
  return n;
}

export const setAutoSwitch = (c, on) => ({ ...clone(c), autoSwitch: !!on });

/** 이 PC에서 열 경로. 없으면 null */
export function openTarget(action, pcId) {
  const t = action?.target ?? {};
  return t[pcId] || t.default || null;
}

/** 저장 전에 검사. 문제가 있으면 화면에 보일 문장, 없으면 null */
export function checkButton(b) {
  if (!b.label?.trim()) return "버튼 이름을 적어 주세요";
  if (b.label.length > 20) return "버튼 이름은 20자까지 쓸 수 있어요";
  if (typeof b.icon === "string" && b.icon.length > 60000) return "아이콘 그림이 너무 커요. 다른 그림을 골라 주세요";
  const err = checkAction(b.action);
  if (err) return err;
  if (b.hold != null) {
    if (!HOLD_TYPES.includes(b.hold.type)) return "길게 누를 때 할 일을 다시 골라 주세요";
    const e2 = checkAction(b.hold);
    if (e2) return "길게 누를 때: " + e2;
  }
  return null;
}

/** 할 일 하나 검사. 괜찮으면 null */
export function checkAction(a) {
  if (!a || !ACTION_TYPES.includes(a.type)) return "할 일을 골라 주세요";
  switch (a.type) {
    case "hotkey":
      return isValidCombo(a.keys) ? null : "누를 키를 정해 주세요";
    case "macro":
      if (!a.steps?.length) return "키나 글자를 한 줄 이상 넣어 주세요";
      for (const [i, s] of a.steps.entries()) {
        if (s.k === "keys" && !isValidCombo(s.keys)) return `${i + 1}번째 줄에서 누를 키를 골라 주세요`;
        if (s.k === "text" && !s.text) return `${i + 1}번째 줄에 넣을 글자를 적어 주세요`;
        if (s.k === "wait" && !(s.ms > 0 && s.ms <= 10000)) return "기다리기는 0.1초에서 10초 사이로 정해 주세요";
      }
      return null;
    case "open": {
      if (!OPEN_KINDS.includes(a.kind)) return "무엇을 열지 골라 주세요";
      const vals = Object.values(a.target ?? {}).filter(Boolean);
      if (!vals.length) return "열 주소나 경로를 적어 주세요";
      if (a.kind === "url" && !vals.every((v) => /^https?:\/\//i.test(v))) return "웹사이트 주소는 http:// 나 https:// 로 시작해야 해요";
      return null;
    }
    case "media":
      return MEDIA_OPS.includes(a.op) ? null : "미디어 동작을 골라 주세요";
    case "appVolume":
      if (!a.app?.trim()) return "음량을 바꿀 프로그램 이름을 적어 주세요";
      return Number.isInteger(a.delta) && a.delta >= -100 && a.delta <= 100 ? null : "음량 변화는 -100에서 100 사이로 정해 주세요";
    case "excel":
      return EXCEL_OPS.includes(a.op) ? null : "엑셀 계산을 골라 주세요";
    case "folder":
      return a.pageId ? null : "폴더 페이지가 없어요";
    case "timer":
      return a.seconds >= 1 && a.seconds <= 86400 ? null : "타이머 시간을 정해 주세요";
  }
  return null;
}
