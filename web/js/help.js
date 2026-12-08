// © 2026 김용현
// 기능 설명 시트. 편집 창의 i 버튼과 설정의 "기능 설명"에서 연다.
import { icon } from "./icons.js";

const TYPES = [
  ["hotkey", "keyboard", "단축키", "키 조합 하나를 한 번 눌러요.", ["Ctrl+C: 복사", "Win+D: 바탕 화면 보기", "Alt+Tab: 창 바꾸기"]],
  ["macro", "command", "여러 키 차례로",
    "키보드로 직접 치는 일을 대신해요. 적어 둔 줄을 위에서부터 한 줄씩 차례로 해요. 줄은 세 가지예요.",
    ["키: Enter, Ctrl+S 같은 키를 눌러요", "글자: 적어 둔 글자를 그대로 쳐요 (한글도 돼요)", "기다리기: 정한 초만큼 쉬어요. 프로그램이 뜰 시간을 줘요"],
    ["예: 터미널을 켜고 클로드 코드 열기",
      "1. 키 Win+R (실행 창 열기)", "2. 기다리기 0.3", "3. 글자 wt", "4. 키 Enter (터미널 켜기)", "5. 기다리기 1.5",
      "6. 글자 claude", "7. 키 Enter"],
    "글자와 키는 PC에서 지금 앞에 있는 창으로 가요. 프로그램이 다 뜨기 전에 글자를 치면 사라지니 기다리기를 넉넉히 넣어 주세요."],
  ["open", "app-window", "열기", "프로그램, 파일, 폴더, 웹사이트를 열어요. 경로를 몰라도 PC에서 고르기로 찾을 수 있어요.", ["한글 파일 하나 열기", "자주 가는 폴더 열기", "학교 홈페이지 열기"]],
  ["media", "play", "미디어", "음악과 동영상을 다뤄요. 재생과 정지, 다음 곡, 이전 곡, PC 전체 음량을 바꿔요."],
  ["appVolume", "volume-2", "프로그램 음량", "프로그램 하나의 소리만 키우거나 줄여요. 다른 프로그램 소리는 그대로예요.", ["크롬 소리만 10 줄이기", "줌 소리 끄기"]],
  ["excel", "sigma", "엑셀 계산", "엑셀에서 더할 칸을 끌어 고르고 누르면, 그 끝의 빈칸에 합계나 평균 수식을 넣어요."],
  ["folder", "folder", "폴더", "버튼을 더 담는 칸이에요. 누르면 폴더 안 페이지로 가고, 뒤로 가기로 돌아와요."],
  ["timer", "timer", "타이머", "폰 화면에서 시간이 줄어들어요. 다시 누르면 멈추고, 또 누르면 이어서 가요. 길게 누르면 처음으로 돌아가요."],
];

const MORE = [
  ["길게 누르기", "버튼 하나에 할 일을 둘 넣을 수 있어요. 편집 창 위쪽에서 '길게 누를 때'를 골라 따로 정해요."],
  ["창 앞으로 가져오기", "단축키와 여러 키 차례로에 있어요. 프로그램 이름(예: EXCEL.EXE)을 적으면, 키를 보내기 전에 그 창을 앞으로 가져와요."],
  ["프로필", "프로그램마다 다른 버튼 묶음이에요. 설정에서 '앞 창 따라 프로필 바꾸기'를 켜면 PC에서 엑셀을 켤 때 엑셀 버튼으로 바뀌어요."],
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const list = (items) => items?.length ? `<ul class="help-list">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";

/** focus: 먼저 보여 줄 할 일 종류 (없으면 맨 위부터) */
export function helpSheet(focus) {
  const d = document.createElement("dialog");
  d.className = "sheet";
  d.setAttribute("aria-labelledby", "help-title");
  d.innerHTML = `<div class="sheet-head"><h2 id="help-title">기능 설명</h2>
      <button type="button" class="icon-btn" data-close aria-label="닫기">${icon("x")}</button></div>
    <div class="sheet-body help">
      <h3 class="group-title">버튼이 할 수 있는 일</h3>
      ${TYPES.map(([k, ic, name, desc, ex, steps, note]) => `<section class="help-item${k === focus ? " is-focus" : ""}" data-type="${k}">
        <h4>${icon(ic, 20)}${esc(name)}</h4><p>${esc(desc)}</p>${list(ex)}
        ${steps ? `<p class="help-sub">${esc(steps[0])}</p><ol class="help-list">${steps.slice(1).map((x) => `<li>${esc(x.replace(/^\d+\. /, ""))}</li>`).join("")}</ol>` : ""}
        ${note ? `<p class="hint">${esc(note)}</p>` : ""}</section>`).join("")}
      <h3 class="group-title">알아 두면 좋은 것</h3>
      ${MORE.map(([t, p]) => `<section class="help-item"><h4>${esc(t)}</h4><p>${esc(p)}</p></section>`).join("")}
    </div>`;
  document.body.append(d);
  d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
  if (focus) d.querySelector(".is-focus")?.scrollIntoView({ block: "start" });
  return d;
}
