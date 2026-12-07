// © 2026 김용현
// 첫 연결 때 채워 두는 기본 설정. 단축키는 각 프로그램 한국어판의 기본 단축키다.
// 리본 키(Alt 다음 글자)는 한국어판 오피스도 영문 글자를 쓴다.

const hk = (label, keys, icon) => ({ label, icon, action: { type: "hotkey", keys } });
const media = (label, op, icon) => ({ label, icon, action: { type: "media", op } });
const macro = (label, icon, steps) => ({ label, icon, action: { type: "macro", steps } });
const K = (keys) => ({ k: "keys", keys });
const W = (ms) => ({ k: "wait", ms });

const SETS = [
  {
    id: "p_basic", name: "기본", apps: [],
    buttons: [
      hk("이전", "Alt+Left", "chevron-left"), hk("다음", "Alt+Right", "chevron-right"), hk("화면 검게", "B", "monitor-off"),
      media("음량 낮추기", "volDown", "volume-1"), media("음량 높이기", "volUp", "volume-2"), media("음소거", "mute", "volume-x"),
      media("이전 곡", "prev", "skip-back"), media("재생, 정지", "playPause", "play"), media("다음 곡", "next", "skip-forward"),
      { label: "5분", icon: "timer", action: { type: "timer", seconds: 300 } },
      { label: "10분", icon: "timer", action: { type: "timer", seconds: 600 } },
      hk("바탕 화면", "Win+D", "app-window"),
      hk("복사", "Ctrl+C", "copy"), hk("붙여넣기", "Ctrl+V", "clipboard"), hk("되돌리기", "Ctrl+Z", "undo-2"),
    ],
  },
  {
    id: "p_ppt", name: "파워포인트", apps: ["POWERPNT.EXE"],
    buttons: [
      hk("처음부터 쇼", "F5", "presentation"), hk("현재부터 쇼", "Shift+F5", "play"), hk("쇼 끝내기", "Esc", "square"),
      hk("이전", "PageUp", "chevron-left"), hk("다음", "PageDown", "chevron-right"), hk("화면 검게", "B", "monitor-off"),
      hk("화면 하얗게", "W", "monitor"), hk("펜", "Ctrl+P", "pen-line"), hk("레이저", "Ctrl+L", "crosshair"),
      hk("잉크 지우기", "E", "eraser"), hk("새 슬라이드", "Ctrl+M", "file-plus"), hk("복제", "Ctrl+D", "copy-plus"),
      hk("그룹", "Ctrl+G", "group"), hk("그룹 해제", "Ctrl+Shift+G", "ungroup"), hk("저장", "Ctrl+S", "save"),
    ],
  },
  {
    id: "p_excel", name: "엑셀", apps: ["EXCEL.EXE"],
    buttons: [
      hk("필터", "Ctrl+Shift+L", "funnel"),
      macro("틀 고정", "snowflake", [K("Alt"), W(250), K("W"), W(150), K("F"), W(150), K("F")]),
      hk("셀 서식", "Ctrl+1", "paintbrush"),
      { label: "합계", icon: "sigma", action: { type: "excel", op: "sum" } },
      macro("값만 붙여넣기", "clipboard-paste", [K("Ctrl+Alt+V"), W(400), K("V"), W(100), K("Enter")]),
      hk("표 만들기", "Ctrl+T", "table"),
      hk("행 선택", "Shift+Space", "rows-3"), hk("열 선택", "Ctrl+Space", "columns-3"), hk("오늘 날짜", "Ctrl+;", "calendar"),
      hk("삽입", "Ctrl+Shift+=", "plus"), hk("삭제", "Ctrl+-", "minus"), hk("찾아 바꾸기", "Ctrl+H", "replace"),
      hk("이전 시트", "Ctrl+PageUp", "chevron-left"), hk("다음 시트", "Ctrl+PageDown", "chevron-right"), hk("저장", "Ctrl+S", "save"),
    ],
  },
  {
    id: "p_hwp", name: "한글", apps: ["Hwp.exe"],
    buttons: [
      hk("글자 모양", "Alt+L", "type"), hk("문단 모양", "Alt+T", "pilcrow"), hk("모양 복사", "Alt+C", "paintbrush"),
      hk("스타일", "F6", "list"), macro("표 만들기", "table", [K("Ctrl+N"), W(80), K("T")]), hk("셀 합치기", "M", "merge"),
      hk("셀 나누기", "S", "split"), hk("쪽 나누기", "Ctrl+Enter", "file-down"), macro("각주", "message-square", [K("Ctrl+N"), W(80), K("N")]),
      macro("머리말", "panel-top", [K("Ctrl+N"), W(80), K("H")]), hk("진하게", "Ctrl+B", "bold"), hk("글자 키우기", "Alt+Shift+E", "a-arrow-up"),
      hk("글자 줄이기", "Alt+Shift+R", "a-arrow-down"), hk("찾아 바꾸기", "Ctrl+H", "replace"), hk("저장", "Alt+S", "save"),
    ],
  },
  {
    id: "p_ai", name: "일러스트레이터", apps: ["Illustrator.exe"],
    buttons: [
      hk("선택", "V", "mouse-pointer-2"), hk("직접 선택", "A", "mouse-pointer"), hk("펜", "P", "pen-tool"),
      hk("문자", "T", "type"), hk("사각형", "M", "square"), hk("원", "L", "circle"),
      hk("그룹", "Ctrl+G", "group"), hk("그룹 해제", "Ctrl+Shift+G", "ungroup"), hk("윤곽선 보기", "Ctrl+Y", "eye"),
      hk("맨 앞으로", "Ctrl+Shift+]", "bring-to-front"), hk("맨 뒤로", "Ctrl+Shift+[", "send-to-back"), hk("화면 맞춤", "Ctrl+0", "maximize"),
      hk("모든 대지 보기", "Ctrl+Alt+0", "layout-grid"), hk("화면용 내보내기", "Ctrl+Alt+E", "share"), hk("되돌리기", "Ctrl+Z", "undo-2"),
    ],
  },
  {
    id: "p_ps", name: "포토샵", apps: ["Photoshop.exe"],
    buttons: [
      hk("이동", "V", "move"), hk("브러시", "B", "brush"), hk("지우개", "E", "eraser"),
      hk("브러시 작게", "[", "minus"), hk("브러시 크게", "]", "plus"), hk("손 도구", "H", "hand"),
      hk("새 레이어", "Ctrl+Shift+Alt+N", "layers"), hk("아래로 병합", "Ctrl+E", "merge"), hk("자유 변형", "Ctrl+T", "scaling"),
      hk("올가미", "L", "lasso"), hk("선택 해제", "Ctrl+D", "square-dashed"), hk("화면 맞춤", "Ctrl+0", "maximize"),
      hk("내보내기", "Ctrl+Shift+Alt+W", "share"), hk("되돌리기", "Ctrl+Z", "undo-2"), hk("저장", "Ctrl+S", "save"),
    ],
  },
];

export const PRESET_ICONS = [...new Set(SETS.flatMap((s) => s.buttons.map((b) => b.icon)))];

export function defaultConfig() {
  return {
    schema: 1,
    autoSwitch: true,
    defaultProfileId: "p_basic",
    profiles: SETS.map((s) => ({
      id: s.id,
      name: s.name,
      apps: [...s.apps],
      pages: [{
        id: s.id.replace("p_", "pg_") + "_1",
        buttons: s.buttons.map((b, i) => ({ id: `${s.id.replace("p_", "b_")}_${i + 1}`, ...structuredClone(b) })),
      }],
    })),
  };
}
