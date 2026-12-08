// © 2026 김용현
// 버튼 편집 시트. 폰에서는 아래에서 올라오고, 넓은 화면에서는 가운데 대화상자.
import { icon, PICKABLE } from "./icons.js";
import { checkButton, uid, MEDIA_OPS, HOLD_TYPES } from "./deck.js";
import { helpSheet } from "./help.js";
import { MODIFIERS, MAIN_KEYS, parseCombo, joinCombo, keyFromEvent, comboLabel } from "./keys.js";
import { esc } from "./view.js";
import { isImgIcon, svgToIcon, photoToIcon } from "./browse.js";

const PLACES = [["@desktop", "바탕 화면"], ["@start", "시작 메뉴"], ["@docs", "문서"], ["@downloads", "다운로드"], ["@drives", "내 PC"]];

export const TYPE_NAMES = {
  hotkey: "단축키", macro: "여러 키 차례로", open: "열기", media: "미디어",
  appVolume: "프로그램 음량", excel: "엑셀 계산", folder: "폴더", timer: "타이머",
};
const TYPE_ICONS = { hotkey: "keyboard", macro: "command", open: "app-window", media: "play", appVolume: "volume-2", excel: "sigma", folder: "folder", timer: "timer" };
const EXCEL_NAMES = { sum: "합계", average: "평균" };
const TYPE_HINTS = {
  hotkey: "Ctrl+C 같은 키 조합", macro: "키와 글자를 차례로", open: "프로그램, 파일, 폴더, 웹사이트", media: "재생, 다음 곡, 음량",
  appVolume: "프로그램마다 따로 음량", excel: "고른 칸의 합계, 평균", folder: "버튼을 더 담는 폴더", timer: "폰에서 도는 타이머",
};
export const typeIcon = (t) => TYPE_ICONS[t];
const MEDIA_NAMES = { volUp: "음량 높이기", volDown: "음량 낮추기", mute: "음소거", playPause: "재생과 정지", next: "다음 곡", prev: "이전 곡" };
const OPEN_NAMES = { program: "프로그램", folder: "폴더", file: "파일", url: "웹사이트" };
const OPEN_HINT = {
  program: "예: notepad.exe 또는 C:\\Program Files\\...\\app.exe",
  folder: "예: C:\\Users\\내이름\\Documents",
  file: "예: D:\\수업\\1단원.pptx",
  url: "예: https://www.google.com",
};
const COLORS = ["", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"];
const COLOR_NAMES = { "": "색 없음", red: "빨강", orange: "주황", yellow: "노랑", green: "초록", teal: "청록", blue: "파랑", purple: "보라", pink: "분홍" };

/** 새 버튼의 기본 할 일 */
export function blankAction(type) {
  switch (type) {
    case "hotkey": return { type, keys: "" };
    case "macro": return { type, steps: [{ k: "keys", keys: "" }] };
    case "open": return { type, kind: "program", target: { default: "" } };
    case "media": return { type, op: "playPause" };
    case "appVolume": return { type, app: "", delta: -10 };
    case "excel": return { type, op: "sum" };
    case "folder": return { type, pageId: "" };
    case "timer": return { type, seconds: 300 };
    case "none": return { type };
  }
  return { type: "hotkey", keys: "" };
}

let dlg;
function dialog() {
  if (dlg) return dlg;
  dlg = document.createElement("dialog");
  dlg.className = "sheet";
  dlg.setAttribute("aria-labelledby", "ed-title");
  document.body.append(dlg);
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  return dlg;
}

/**
 * o: { button|null, pcs:[{pcId,name}], onSave(button, {makeFolder}), onDelete(),
 *      browse?(kind, arg) => Promise<browse:result>  (PC 파일 고르기, 프로그램 아이콘) }
 */
export function openEditor(o) {
  const d = dialog();
  const isNew = !o.button;
  const b = structuredClone(o.button ?? o.initial ?? { id: uid("b"), label: "", icon: "keyboard", action: blankAction("hotkey") });
  const wasFolder = o.button?.action?.type === "folder";
  // 누를 때 / 길게 누를 때: 보고 있는 쪽 할 일이 b.action, 다른 쪽은 other 에 둔다
  let side = "press";
  let other = b.hold ?? blankAction("none");
  delete b.hold;
  const switchSide = (to) => {
    if (to === side) return;
    read();
    [b.action, other] = [other, b.action];
    side = to;
    rerender();
  };
  /** 저장 직전: 두 쪽을 제자리로 */
  const settle = () => {
    if (side === "hold") { [b.action, other] = [other, b.action]; side = "press"; }
    if (other.type === "none" || b.action.type === "timer") delete b.hold; else b.hold = other;
  };
  let listening = null; // 키를 듣고 있는 칸
  let browsing = null; // PC에서 고르기 화면 { arg, res, loading, error }
  let iconBusy = false;
  let choosing = isNew && !o.initial; // 새 버튼: 할 일 종류부터 고른다
  let browseQ = ""; // 찾기 칸
  let qTimer = null;

  const browseView = () => {
    const hadFocus = document.activeElement?.id === "br-q";
    browseViewHtml();
    if (hadFocus) { const q = d.querySelector("#br-q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  };

  const browseViewHtml = () => {
    const r = browsing.res;
    const items = r?.items ?? [];
    const folderPick = b.action.kind === "folder" && r && !r.error && !r.dir?.startsWith("@");
    const body = browsing.loading ? `<p class="muted center" role="status">PC에서 목록을 받는 중이에요</p>`
      : browsing.error ? `<p class="field-msg" role="alert">${esc(browsing.error)}</p>`
      : !items.length ? `<p class="muted center">이 폴더는 비어 있어요</p>`
      : `<ul class="list browse-list">${items.map((it, i) => `<li><button type="button" class="list-row" data-pick="${i}">
          ${it.ic ? `<img class="ic img" src="${esc(it.ic)}" alt="">` : icon(it.k === "folder" ? "folder" : "file", 24)}
          <span class="txt"><span class="t1">${esc(it.n)}</span></span>${it.k === "folder" ? icon("chevron-right", 20) : ""}</button></li>`).join("")}</ul>
          ${r.more ? `<p class="hint">300개까지만 보여요. 폴더 안으로 들어가서 찾아 주세요.</p>` : ""}`;
    d.innerHTML = `
      <div class="sheet-head">
        ${r?.parent ? `<button class="icon-btn" data-up aria-label="위 폴더로">${icon("chevron-left")}</button>` : ""}
        <h2 id="ed-title">${esc(r?.title ?? "PC에서 고르기")}</h2>
        <button class="icon-btn" data-browse-close aria-label="고르기 닫기">${icon("x")}</button>
      </div>
      <div class="sheet-body">
        <input id="br-q" type="search" value="${esc(browseQ)}" placeholder="프로그램 이름으로 찾기" aria-label="프로그램 이름으로 찾기" autocomplete="off" spellcheck="false" enterkeyhint="search">
        <div class="chips scroll-x" role="group" aria-label="자주 쓰는 곳">${PLACES.map(([k, v]) =>
          `<button type="button" class="dt-chip" data-place="${k}" aria-pressed="${browsing.arg === k}">${v}</button>`).join("")}</div>
        ${body}
      </div>
      <div class="sheet-foot">
        <button class="dt-btn dt-btn--weak dt-btn--l${folderPick ? "" : " dt-btn--block"}" data-browse-close>돌아가기</button>
        ${folderPick ? `<button class="dt-btn dt-btn--primary dt-btn--l" data-pick-here>이 폴더 고르기</button>` : ""}
      </div>`;
  };

  /** 폴더 열기(arg) 또는 이름으로 찾기(query) */
  const loadDir = async (arg, query) => {
    const key = query ? "@search:" + query : arg;
    const back = query ? browsing?.back ?? (browsing?.arg?.startsWith("@search:") ? "@desktop" : browsing?.arg) ?? "@desktop" : null;
    if (!query) browseQ = "";
    browsing = { arg: key, back, res: browsing?.res ?? null, loading: true };
    browseView();
    let res = null, error = null;
    try {
      res = await o.browse(query ? "search" : "list", query || arg);
      if (res.error) error = res.error === "pc_offline" ? "PC가 꺼져 있어요" : "이 폴더를 열 수 없어요";
    } catch (e) {
      error = e.message === "offline" ? "PC와 연결되면 고를 수 있어요" : "PC가 답하지 않아요. 잠시 뒤 다시 해 주세요";
    }
    if (!browsing || browsing.arg !== key) return;
    browsing = { arg: key, back, res: error ? null : res, loading: false, error };
    browseView();
  };

  /** 고른 파일의 큰 아이콘을 받아 버튼 아이콘으로 */
  /** 고른 파일의 큰 아이콘(kind icon) 또는 웹사이트 아이콘(kind favicon)을 버튼 아이콘으로 */
  const useProgramIcon = async (path, quiet, kind = "icon") => {
    if (!o.browse || !path) return;
    iconBusy = true;
    if (!quiet) rerender();
    try {
      const r = await o.browse(kind, path);
      const svg = r.svg ? await svgToIcon(r.svg) : null;
      if (svg && isImgIcon(svg)) b.icon = svg;
      else if (r.icon && isImgIcon("img:" + r.icon)) b.icon = "img:" + r.icon;
      else if (!quiet) throw new Error();
    } catch {
      if (!quiet) {
        iconBusy = false;
        if (!browsing) rerender();
        const el = d.querySelector("#ed-msg");
        if (el) { el.textContent = kind === "favicon" ? "이 웹사이트의 아이콘을 가져오지 못했어요" : "이 파일의 아이콘을 가져오지 못했어요"; el.hidden = false; }
        return;
      }
    } finally { iconBusy = false; }
    if (!browsing) rerender();
  };

  const pick = (it) => {
    const a = b.action;
    if (it.k === "folder" && a.kind !== "folder") return loadDir(it.p);
    a.kind = it.k === "folder" ? "folder" : it.k === "program" ? "program" : "file";
    a.target = { ...a.target, default: it.p };
    if (!b.label) b.label = it.n.slice(0, 20);
    browsing = null;
    rerender();
    if (it.k !== "folder") useProgramIcon(it.p, true);
  };

  const chooseView = () => {
    d.innerHTML = `
      <div class="sheet-head">
        <h2 id="ed-title">어떤 버튼을 만들까요</h2>
        <button type="button" class="icon-btn" data-help aria-label="기능 설명">${icon("info")}</button>
        <button class="icon-btn" data-close aria-label="닫기">${icon("x")}</button>
      </div>
      <div class="sheet-body"><ul class="list type-list">${Object.entries(TYPE_NAMES).map(([k, v]) => `<li>
        <button type="button" class="list-row" data-choose="${k}">${icon(TYPE_ICONS[k], 24)}
        <span class="txt"><span class="t1">${v}</span><span class="t2">${TYPE_HINTS[k]}</span></span>${icon("chevron-right", 20)}</button></li>`).join("")}</ul></div>`;
  };

  const render = () => {
    if (choosing) return chooseView();
    if (browsing) return browseView();
    const a = b.action;
    const textIcon = b.icon?.startsWith("text:") ? b.icon.slice(5) : "";
    d.innerHTML = `
      <div class="sheet-head">
        <h2 id="ed-title">${isNew ? "새 버튼" : "버튼 고치기"}</h2>
        <button type="button" class="icon-btn" data-help aria-label="기능 설명">${icon("info")}</button>
        <button class="icon-btn" data-close aria-label="닫기">${icon("x")}</button>
      </div>
      <form class="sheet-body" novalidate>
        <div class="field">
          <label for="ed-label">이름</label>
          <input id="ed-label" maxlength="20" value="${esc(b.label)}" placeholder="예: 다음 슬라이드" autocomplete="off">
        </div>
        ${side === "press" && a.type === "timer" ? "" : `<div class="dt-seg side-seg" role="radiogroup" aria-label="언제">
          <label><input type="radio" name="ed-side" value="press"${side === "press" ? " checked" : ""}><span>누를 때</span></label>
          <label><input type="radio" name="ed-side" value="hold"${side === "hold" ? " checked" : ""}><span>길게 누를 때${side === "press" && other.type !== "none" ? " (있음)" : ""}</span></label>
        </div>`}
        <div class="field">
          <label for="ed-type">${side === "hold" ? "길게 누를 때 할 일" : "할 일"}</label>
          <select id="ed-type">${(side === "hold" ? [["none", "없음 (그냥 누르기와 같아요)"], ...HOLD_TYPES.map((k) => [k, TYPE_NAMES[k]])] : Object.entries(TYPE_NAMES))
            .map(([k, v]) => `<option value="${k}"${a.type === k ? " selected" : ""}>${v}</option>`).join("")}</select>
        </div>
        <div id="ed-action">${actionFields(a)}</div>
        <div class="field">
          <span class="lbl">아이콘</span>
          <div class="icon-grid" role="group" aria-label="아이콘">${PICKABLE.map((n) =>
            `<button type="button" data-icon="${n}" aria-label="${n}" aria-pressed="${b.icon === n}">${icon(n, 22)}</button>`).join("")}</div>
          <input id="ed-text" maxlength="3" value="${esc(textIcon)}" placeholder="아이콘 대신 글자 (3자까지)" autocomplete="off">
          <div class="row icon-more">
            ${isImgIcon(b.icon) ? `<img class="icon-preview" src="${esc(b.icon.slice(4))}" alt="지금 아이콘 그림">` : ""}
            ${side === "press" && a.type === "open" && a.kind !== "url" && a.target?.default && o.browse ? `<button type="button" class="dt-btn dt-btn--weak dt-btn--m" data-prog-icon${iconBusy ? " disabled" : ""}>${icon("app-window", 18)}프로그램 아이콘</button>` : ""}
            ${side === "press" && a.type === "open" && a.kind === "url" && /^https?:\/\/./i.test(a.target?.default ?? "") && o.browse ? `<button type="button" class="dt-btn dt-btn--weak dt-btn--m" data-site-icon${iconBusy ? " disabled" : ""}>${icon("globe", 18)}${iconBusy ? "가져오는 중" : "웹사이트 아이콘"}</button>` : ""}
            <label class="dt-btn dt-btn--weak dt-btn--m">${icon("image", 18)}사진으로<input type="file" accept="image/*" id="ed-photo" hidden></label>
          </div>
        </div>
        <div class="field">
          <span class="lbl">색</span>
          <div class="swatches" role="radiogroup" aria-label="버튼 색">${COLORS.map((c) => `
            <label class="swatch" style="${c ? `--sw-bg:var(--c-${c}-bg);--sw-fg:var(--c-${c})` : ""}">
              <input type="radio" name="ed-color" value="${c}" aria-label="${COLOR_NAMES[c]}"${(b.color ?? "") === c ? " checked" : ""}>${icon("check", 18)}
            </label>`).join("")}</div>
        </div>
        <p class="field-msg" id="ed-msg" role="alert" hidden></p>
      </form>
      <div class="sheet-foot">
        ${isNew ? "" : `<button class="dt-btn dt-btn--ghost dt-btn--l" data-del style="color:var(--critical)">지우기</button>`}
        <button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
        <button class="dt-btn dt-btn--primary dt-btn--l" data-save>저장하기</button>
      </div>`;
  };

  const actionFields = (a) => {
    switch (a.type) {
      case "hotkey":
        return comboField("hk", a.keys) + focusField(a);
      case "macro":
        return `<div class="field"><span class="lbl">차례</span><div class="steps-edit">${a.steps.map((s, i) => stepRow(s, i)).join("")}</div>
          <div class="row"><button type="button" class="dt-btn dt-btn--weak dt-btn--s" data-add-step="keys">${icon("plus", 16)}키</button>
          <button type="button" class="dt-btn dt-btn--weak dt-btn--s" data-add-step="text">${icon("plus", 16)}글자</button>
          <button type="button" class="dt-btn dt-btn--weak dt-btn--s" data-add-step="wait">${icon("plus", 16)}기다리기</button></div>
          <p class="hint">글자 넣기는 한글도 그대로 들어가요.</p></div>` + focusField(a);
      case "open": {
        const others = o.pcs.filter((p) => p.pcId);
        return `<div class="field"><span class="lbl">무엇을 열까요</span>
          <div class="dt-seg" role="radiogroup">${Object.entries(OPEN_NAMES).map(([k, v]) =>
            `<label><input type="radio" name="ed-kind" value="${k}"${a.kind === k ? " checked" : ""}><span>${v}</span></label>`).join("")}</div></div>
          <div class="field"><label for="ed-target">${a.kind === "url" ? "주소" : "경로"}</label>
          <input id="ed-target" value="${esc(a.target.default ?? "")}" placeholder="${esc(OPEN_HINT[a.kind])}" autocomplete="off" spellcheck="false">
          ${a.kind !== "url" && o.browse ? `<button type="button" class="dt-btn dt-btn--weak dt-btn--m" data-browse>${icon("folder-open", 18)}PC에서 고르기</button>` : ""}
          <p class="hint">${a.kind === "url" ? "모든 PC에서 같은 주소를 열어요." : "프로그램과 파일은 PC에서 처음 한 번 허락하면 열려요."}</p></div>
          ${a.kind !== "url" && others.length > 1 ? `<div class="field"><span class="lbl">PC마다 경로가 다르면</span>${others.map((p) => `
            <input data-pc="${esc(p.pcId)}" value="${esc(a.target[p.pcId] ?? "")}" placeholder="${esc(p.name)}에서만 쓸 경로" aria-label="${esc(p.name)} 경로" autocomplete="off" spellcheck="false">`).join("")}
            <p class="hint">비워 두면 위의 경로를 써요.</p></div>` : ""}`;
      }
      case "media":
        return `<div class="field"><label for="ed-op">동작</label><select id="ed-op">${MEDIA_OPS.map((k) =>
          `<option value="${k}"${a.op === k ? " selected" : ""}>${MEDIA_NAMES[k]}</option>`).join("")}</select></div>`;
      case "appVolume":
        return `<div class="field"><label for="ed-app">프로그램</label>
          <input id="ed-app" value="${esc(a.app)}" placeholder="예: chrome.exe" autocomplete="off" spellcheck="false"></div>
          <div class="field"><span class="lbl">바꿀 양</span><div class="dt-seg" role="radiogroup">${[[-10, "10 낮추기"], [10, "10 높이기"], [0, "음소거"]].map(([v, t]) =>
            `<label><input type="radio" name="ed-delta" value="${v}"${a.delta === v ? " checked" : ""}><span>${t}</span></label>`).join("")}</div></div>`;
      case "excel":
        return `<div class="field"><span class="lbl">계산</span><div class="dt-seg" role="radiogroup">${Object.entries(EXCEL_NAMES).map(([k, v]) =>
            `<label><input type="radio" name="ed-xop" value="${k}"${a.op === k ? " checked" : ""}><span>${v}</span></label>`).join("")}</div>
          <p class="hint">엑셀에서 더할 칸을 끌어 고르고 누르면, 끈 방향 끝의 빈칸에 수식을 넣어요. 세로로 골랐으면 바로 아래, 그 칸이 차 있으면 옆 칸이에요. 가로로 골랐으면 바로 옆, 차 있으면 아래 칸이에요.</p></div>`;
      case "folder":
        return `<div class="field"><p class="hint">${wasFolder ? "누르면 폴더 안 페이지로 가요." : "저장하면 빈 폴더 페이지가 생겨요. 누르면 그 페이지로 가요."}</p>${wasFolder && o.onOpenFolder ? `<button type="button" class="dt-btn dt-btn--brand-weak" data-open-folder>폴더 안 버튼 고치기</button>` : ""}</div>`;
      case "timer": {
        const m = Math.floor(a.seconds / 60), s = a.seconds % 60;
        return `<div class="field"><span class="lbl">시간</span><div class="row">
          <input id="ed-min" type="number" inputmode="numeric" min="0" max="1440" value="${m}" aria-label="분"><span>분</span>
          <input id="ed-sec" type="number" inputmode="numeric" min="0" max="59" value="${s}" aria-label="초"><span>초</span></div>
          <p class="hint">폰 화면에서 줄어들어요. 다시 누르면 멈추고, 또 누르면 이어서 가요. 길게 누르면 처음으로 돌아가요.</p></div>`;
      }
    }
    return "";
  };

  const comboField = (id, combo) => {
    const ks = parseCombo(combo) ?? [];
    const mods = ks.filter((k) => MODIFIERS.includes(k));
    const key = ks.find((k) => !MODIFIERS.includes(k)) ?? "";
    return `<div class="field" data-combo="${id}">
      <span class="lbl">누를 키</span>
      <button type="button" class="combo-view" data-listen="${id}" aria-label="키보드로 직접 누르기">${combo ? esc(comboLabel(combo)) : '<span class="muted">아래에서 고르거나, 눌러서 키보드로 넣기</span>'}</button>
      <div class="chips">${MODIFIERS.map((m) => `<button type="button" class="dt-chip" data-mod="${m}" aria-pressed="${mods.includes(m)}">${m}</button>`).join("")}</div>
      <select data-key aria-label="키"><option value="">키 고르기</option>${MAIN_KEYS.map((k) => `<option${k === key ? " selected" : ""}>${esc(k)}</option>`).join("")}</select>
    </div>`;
  };

  const stepRow = (s, i) => `<div class="step-row" data-step="${i}">
    <select data-k aria-label="${i + 1}번째 종류">${[["keys", "키"], ["text", "글자"], ["wait", "기다리기"]].map(([k, t]) => `<option value="${k}"${s.k === k ? " selected" : ""}>${t}</option>`).join("")}</select>
    ${s.k === "keys" ? stepKeyPick(s, i)
      : s.k === "text" ? `<input data-v value="${esc(s.text ?? "")}" placeholder="넣을 글자" aria-label="${i + 1}번째 글자" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">`
      : `<input data-v type="number" inputmode="decimal" step="0.1" min="0.1" max="10" value="${(s.ms ?? 500) / 1000}" aria-label="${i + 1}번째 기다릴 초">`}
    <button type="button" class="icon-btn" data-del-step="${i}" aria-label="${i + 1}번째 지우기">${icon("trash-2", 20)}</button>
    ${s.k === "keys" ? `<div class="chips step-mods" style="grid-column:1/-1;display:flex;flex-flow:row wrap;gap:var(--sp-2)">${MODIFIERS.map((m) => `<button type="button" class="dt-chip" data-step-mod="${m}" data-i="${i}" aria-pressed="${stepParts(s).mods.includes(m)}">${m}</button>`).join("")}</div>` : ""}
  </div>`;

  // 매크로 키 줄: 같이 누를 키는 칩, 일반 키는 목록에서 고른다 (휴대폰에서 적지 않아도 되게)
  const stepParts = (s) => {
    const ks = parseCombo(s.keys) ?? [];
    return { mods: ks.filter((k) => MODIFIERS.includes(k)), key: ks.find((k) => !MODIFIERS.includes(k)) ?? "" };
  };
  const stepKeyPick = (s, i) => {
    const { key } = stepParts(s);
    const opt = (k) => `<option value="${esc(k)}"${k === key ? " selected" : ""}>${esc(k)}</option>`;
    const common = ["Enter", "Tab", "Esc", "Space", "Backspace", "Delete", "Up", "Down", "Left", "Right"];
    return `<select data-step-key="${i}" aria-label="${i + 1}번째 키"><option value="">키 고르기</option>
      <optgroup label="자주 쓰는 키">${common.map(opt).join("")}</optgroup>
      <optgroup label="모든 키">${MAIN_KEYS.filter((k) => !common.includes(k)).map(opt).join("")}</optgroup></select>`;
  };

  const focusField = (a) => `<details class="field"><summary class="lbl" style="cursor:pointer;min-height:var(--touch);display:flex;align-items:center">보내기 전에 창 앞으로 가져오기</summary>
    <input id="ed-focus" value="${esc(a.focus ?? "")}" placeholder="예: EXCEL.EXE" autocomplete="off" spellcheck="false" aria-label="앞으로 가져올 프로그램">
    <p class="hint">비워 두면 지금 앞에 있는 창으로 보내요.</p></details>`;

  // 화면 값 → b
  const read = () => {
    const q = (s) => d.querySelector(s);
    b.label = q("#ed-label").value.trim();
    const txt = q("#ed-text").value.trim();
    if (txt) b.icon = "text:" + txt;
    else if (b.icon?.startsWith("text:")) b.icon = "keyboard";
    const color = d.querySelector('input[name="ed-color"]:checked')?.value;
    if (color) b.color = color; else delete b.color;
    const a = b.action;
    const focus = q("#ed-focus")?.value.trim();
    if (focus !== undefined) { if (focus) a.focus = focus; else delete a.focus; }
    switch (a.type) {
      case "macro":
        d.querySelectorAll("[data-step]").forEach((row) => {
          const s = a.steps[+row.dataset.step];
          const v = row.querySelector("[data-v]")?.value ?? "";
          if (s.k === "keys") return; // 칩과 목록을 고를 때 바로 바뀐다
          if (s.k === "text") s.text = v;
          else s.ms = Math.round(parseFloat(v) * 1000) || 0;
        });
        break;
      case "open":
        a.kind = d.querySelector('input[name="ed-kind"]:checked')?.value ?? a.kind;
        a.target = { default: q("#ed-target").value.trim() };
        d.querySelectorAll("[data-pc]").forEach((el) => { if (el.value.trim()) a.target[el.dataset.pc] = el.value.trim(); });
        if (!a.target.default) delete a.target.default;
        break;
      case "media": a.op = q("#ed-op").value; break;
      case "excel": a.op = d.querySelector('input[name="ed-xop"]:checked')?.value ?? a.op; break;
      case "appVolume":
        a.app = q("#ed-app").value.trim();
        a.delta = +(d.querySelector('input[name="ed-delta"]:checked')?.value ?? a.delta);
        break;
      case "timer":
        a.seconds = (parseInt(q("#ed-min").value, 10) || 0) * 60 + (parseInt(q("#ed-sec").value, 10) || 0);
        break;
    }
  };

  const rerender = () => {
    const keepScroll = d.querySelector(".sheet-body")?.scrollTop ?? 0;
    render();
    d.querySelector(".sheet-body").scrollTop = keepScroll;
  };

  const setCombo = (combo) => {
    if (b.action.type === "hotkey") b.action.keys = combo;
    rerender();
  };

  d.onclick = (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.hasAttribute("data-close")) { e.preventDefault(); return d.close(); }
    if (t.hasAttribute("data-help")) { if (!choosing) read(); return helpSheet(choosing ? null : b.action.type); }
    if (t.dataset.choose) {
      choosing = false;
      b.action = blankAction(t.dataset.choose);
      b.icon = typeIcon(t.dataset.choose);
      render();
      return d.querySelector("#ed-label")?.focus();
    }
    if (t.hasAttribute("data-browse")) { read(); return loadDir(PLACES.find(([k]) => k === "@desktop")[0]); }
    if (t.hasAttribute("data-browse-close")) { browsing = null; return rerender(); }
    if (t.dataset.place) { browseQ = ""; return loadDir(t.dataset.place); }
    if (t.hasAttribute("data-up")) return loadDir(browsing.res.parent);
    if (t.dataset.pick) return pick(browsing.res.items[+t.dataset.pick]);
    if (t.hasAttribute("data-pick-here")) return pick({ k: "folder", p: browsing.res.dir, n: browsing.res.title });
    if (t.hasAttribute("data-prog-icon")) { read(); return useProgramIcon(b.action.target.default, false); }
    if (t.hasAttribute("data-site-icon")) { read(); return useProgramIcon(b.action.target.default, false, "favicon"); }
    if (t.hasAttribute("data-save")) {
      read();
      // 비워 둔 키 줄, 글자 줄은 빼고 저장한다
      for (const a of [b.action, other]) {
        if (a?.type === "macro") a.steps = a.steps.filter((s) => !(s.k === "keys" && !s.keys) && !(s.k === "text" && !s.text));
      }
      settle();
      if (b.action.type === "folder" && !wasFolder) b.action.pageId = "pending";
      const msg = checkButton(b);
      if (msg) {
        // 저장하지 않았으니 settle 을 되돌리고, 고칠 곳이 있는 쪽을 보여 준다
        delete b.hold;
        if (msg.startsWith("길게 누를 때")) { [b.action, other] = [other, b.action]; side = "hold"; }
        rerender();
        const el = d.querySelector("#ed-msg");
        el.textContent = msg; el.hidden = false;
        // 매크로 줄 문제면 그 줄들 바로 아래에 보여 준다
        if (b.action.type === "macro" && /줄/.test(msg)) d.querySelector(".steps-edit")?.after(el);
        const n = msg.match(/^(?:길게 누를 때: )?(\d+)번째 줄/)?.[1];
        const row = n && d.querySelector(`[data-step="${n - 1}"]`);
        if (row) row.classList.add("bad");
        (row || el).scrollIntoView({ block: "center" });
        return;
      }
      const makeFolder = b.action.type === "folder" && !wasFolder;
      d.close();
      return o.onSave(b, { makeFolder });
    }
    if (t.hasAttribute("data-del")) { d.close(); return o.onDelete?.(); }
    if (t.hasAttribute("data-open-folder")) { d.close(); return o.onOpenFolder(b.action.pageId); }
    if (t.dataset.icon) {
      read();
      b.icon = t.dataset.icon;
      d.querySelector(".icon-preview")?.remove();
      d.querySelector("#ed-text").value = "";
      d.querySelectorAll("[data-icon]").forEach((x) => x.setAttribute("aria-pressed", String(x === t)));
      return;
    }
    if (t.dataset.mod) {
      read();
      const ks = parseCombo(b.action.keys) ?? [];
      const mods = ks.filter((k) => MODIFIERS.includes(k));
      const key = ks.find((k) => !MODIFIERS.includes(k));
      const next = mods.includes(t.dataset.mod) ? mods.filter((m) => m !== t.dataset.mod) : [...mods, t.dataset.mod];
      return setCombo(joinCombo(next, key));
    }
    if (t.dataset.listen) {
      listening = listening ? null : t.dataset.listen;
      t.classList.toggle("listening", !!listening);
      if (listening) t.textContent = "누를 키 조합을 눌러 주세요";
      else rerender();
      return;
    }
    if (t.dataset.addStep) {
      read();
      const k = t.dataset.addStep;
      b.action.steps.push(k === "keys" ? { k, keys: "" } : k === "text" ? { k, text: "" } : { k, ms: 500 });
      return rerender();
    }
    if (t.dataset.stepMod) {
      // 화면을 다시 그리지 않고 그 칩만 바꾼다 (휴대폰에서 고른 값이 흔들리지 않게)
      const s = b.action.steps[+t.dataset.i];
      const { mods, key } = stepParts(s);
      const m = t.dataset.stepMod;
      const on = !mods.includes(m);
      s.keys = joinCombo(on ? [...mods, m] : mods.filter((x) => x !== m), key);
      t.setAttribute("aria-pressed", String(on));
      t.closest("[data-step]")?.classList.remove("bad");
      return;
    }
    if (t.dataset.delStep) {
      read();
      b.action.steps.splice(+t.dataset.delStep, 1);
      return rerender();
    }
  };

  d.oninput = (e) => {
    if (e.target.id !== "br-q") return;
    browseQ = e.target.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      const q = browseQ.trim();
      if (q) loadDir(null, q);
      else loadDir(browsing?.back ?? "@desktop");
    }, 350);
  };

  d.onchange = async (e) => {
    const t = e.target;
    if (t.id === "ed-photo" && t.files?.[0]) {
      read();
      try { b.icon = await photoToIcon(t.files[0]); }
      catch { const el = d.querySelector("#ed-msg"); el.textContent = "이 사진을 읽지 못했어요. 다른 사진을 골라 주세요"; el.hidden = false; return; }
      return rerender();
    }
    if (t.name === "ed-side") return switchSide(t.value);
    // 웹사이트 주소를 적으면 아이콘이 아직 기본이면 그 사이트 아이콘을 받아 온다
    if (t.id === "ed-target" && side === "press" && b.action.kind === "url" && !isImgIcon(b.icon) && !b.icon?.startsWith("text:")) {
      read();
      if (/^https?:\/\/./i.test(b.action.target.default ?? "")) { useProgramIcon(b.action.target.default, true, "favicon"); return rerender(); }
    }
    if (t.id === "ed-type") {
      read();
      const prevType = b.action.type;
      b.action = blankAction(t.value);
      if (side === "press" && (!b.icon || b.icon === typeIcon(prevType) || b.icon === "keyboard")) b.icon = typeIcon(t.value);
      return rerender();
    }
    if (t.name === "ed-kind") { read(); return rerender(); }
    if (t.hasAttribute("data-key")) {
      read();
      const ks = parseCombo(b.action.keys) ?? [];
      return setCombo(joinCombo(ks.filter((k) => MODIFIERS.includes(k)), t.value));
    }
    if (t.dataset.stepKey !== undefined) {
      const s = b.action.steps[+t.dataset.stepKey];
      s.keys = joinCombo(stepParts(s).mods, t.value);
      t.closest("[data-step]")?.classList.remove("bad");
      return;
    }
    if (t.hasAttribute("data-k")) {
      read();
      const i = +t.closest("[data-step]").dataset.step;
      const k = t.value;
      b.action.steps[i] = k === "keys" ? { k, keys: "" } : k === "text" ? { k, text: "" } : { k, ms: 500 };
      return rerender();
    }
  };

  d.onkeydown = (e) => {
    if (!listening) return;
    if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) return; // 닫기는 그대로
    e.preventDefault();
    const key = keyFromEvent(e);
    if (!key) return;
    const mods = [e.ctrlKey && "Ctrl", e.shiftKey && "Shift", e.altKey && "Alt", e.metaKey && "Win"].filter(Boolean);
    listening = null;
    read();
    setCombo(joinCombo(mods, key));
  };

  d.onclose = () => { listening = null; browsing = null; o.onClose?.(); };
  render();
  d.showModal();
  if (isNew && !choosing) d.querySelector("#ed-label")?.focus();
}
