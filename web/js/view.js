// © 2026 김용현
// 버튼 격자. 폰 화면과 PC 창 편집 화면이 같이 쓴다.
import { isImgIcon } from "./browse.js";
import { icon } from "./icons.js";
import { CELLS } from "./deck.js";

const LONG_MS = 480;
const MOVE_PX = 10;

export const REASONS = {
  pc_offline: "PC가 꺼져 있어요",
  bad_sig: "PC와 다시 연결해야 해요",
  expired: "폰과 PC 시계가 달라요",
  replay: "이미 보낸 신호예요",
  unknown_button: "PC가 아직 이 버튼을 몰라요",
  not_set_for_pc: "이 PC에는 경로가 없어요",
  not_allowed: "PC에서 허락하지 않았어요",
  app_not_found: "프로그램을 찾을 수 없어요",
  elevated_target: "관리자 권한 창에는 보낼 수 없어요",
  failed: "실행하지 못했어요",
  no_empty_cell: "합계를 넣을 빈칸이 없어요",
  excel_not_found: "켜져 있는 엑셀이 없어요",
  excel_busy: "엑셀에서 입력 중인 칸을 먼저 끝내 주세요",
  no_answer: "PC가 답하지 않아요",
  no_secret: "이 PC와 다시 연결해야 해요",
  offline: "연결이 끊겨 있어요",
};

export function buttonFace(b, extraLabel) {
  const ic = b.icon?.startsWith("text:")
    ? `<span class="glyph">${esc(b.icon.slice(5, 8))}</span>`
    : isImgIcon(b.icon) ? `<img class="ic img" src="${esc(b.icon.slice(4))}" alt="">`
    : icon(b.icon?.startsWith("img:") ? "keyboard" : b.icon || "keyboard", 28);
  const label = extraLabel ?? esc(b.label);
  return `${ic}<span class="label${extraLabel ? " num" : ""}">${label}</span>`;
}

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/**
 * h: { press(button,index), edit(index), swap(i,j), swipe(dir), dropType(type,index) }
 * 일반 모드: 짧게 누르면 press, 길게 누르면 edit, 옆으로 밀면 swipe
 * 편집 모드: 누르면 edit, 끌면 swap
 */
export class DeckView {
  constructor(grid, h) {
    this.grid = grid;
    this.h = h;
    this.page = null;
    this.editing = false;
    this.labels = {};
    grid.addEventListener("pointerdown", (e) => this.down(e));
    grid.addEventListener("contextmenu", (e) => e.preventDefault());
    grid.addEventListener("keydown", (e) => {
      const cell = e.target.closest(".cell");
      if (!cell || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      this.activate(+cell.dataset.i, false);
    });
    // PC 창: 왼쪽 목록에서 끌어 온 버튼 종류를 놓기
    grid.addEventListener("dragover", (e) => {
      const cell = e.target.closest(".cell");
      if (!cell || !e.dataTransfer.types.includes("text/x-deck-type")) return;
      e.preventDefault();
      this.mark(cell);
    });
    grid.addEventListener("dragleave", () => this.mark(null));
    grid.addEventListener("drop", (e) => {
      const cell = e.target.closest(".cell");
      const type = e.dataTransfer.getData("text/x-deck-type");
      this.mark(null);
      if (!cell || !type) return;
      e.preventDefault();
      this.h.dropType?.(type, +cell.dataset.i);
    });
  }

  /** labels: 버튼 id → 이름 자리에 대신 보일 글자 (타이머 남은 시간) */
  render({ page, editing = false, off = false, labels = {}, index = -1 }) {
    // 쪽이 바뀌면 넘기는 방향으로 미끄러지게 (프로필, 폴더가 바뀌면 살짝 나타나게)
    if (this.page && page && this.page.id !== page.id) {
      const dir = index >= 0 && this.index >= 0 ? (index > this.index ? "next" : "prev") : "fade";
      this.grid.classList.remove("anim-next", "anim-prev", "anim-fade");
      void this.grid.offsetWidth;
      this.grid.classList.add(`anim-${dir}`);
    }
    this.index = index;
    this.page = page;
    this.editing = editing;
    this.labels = labels;
    this.grid.classList.toggle("editing", editing);
    this.grid.classList.toggle("off", off);
    const html = [];
    for (let i = 0; i < CELLS; i++) {
      const b = page?.buttons[i];
      if (!b) {
        html.push(editing
          ? `<button class="cell empty" data-i="${i}" aria-label="${i + 1}번 칸에 버튼 만들기">${icon("plus", 24)}</button>`
          : `<div class="cell empty" data-i="${i}" aria-hidden="true"></div>`);
        continue;
      }
      const color = b.color ? ` data-color="${esc(b.color)}"` : "";
      const extra = labels[b.id];
      const aria = editing ? `${b.label} 고치기` : b.label;
      html.push(`<button class="cell" data-i="${i}" data-id="${esc(b.id)}"${color} aria-label="${esc(aria)}">${buttonFace(b, extra)}</button>`);
    }
    this.grid.innerHTML = html.join("");
  }

  /** 타이머처럼 이름만 바꿀 때 (다시 그리지 않음) */
  setLabel(buttonId, text) {
    const el = this.grid.querySelector(`.cell[data-id="${CSS.escape(buttonId)}"] .label`);
    if (el) { el.textContent = text; el.classList.add("num"); }
  }

  cellOf(buttonId) {
    return this.grid.querySelector(`.cell[data-id="${CSS.escape(buttonId)}"]`);
  }

  /** 결과 표시: ok면 체크 0.9초, 아니면 이유 2.4초 */
  flash(buttonId, ok, reason) {
    const cell = this.cellOf(buttonId);
    if (!cell) return;
    clearTimeout(cell._t);
    cell.querySelector(".mark")?.remove();
    cell.classList.remove("is-err");
    const label = cell.querySelector(".label");
    if (cell._orig !== undefined) { label.textContent = cell._orig; delete cell._orig; }
    if (ok) {
      cell.insertAdjacentHTML("beforeend", `<span class="mark">${icon("check", 12)}</span>`);
      cell._t = setTimeout(() => cell.querySelector(".mark")?.remove(), 900);
    } else {
      cell._orig = label.textContent;
      label.textContent = REASONS[reason] ?? REASONS.failed;
      cell.classList.add("is-err");
      cell._t = setTimeout(() => {
        cell.classList.remove("is-err");
        if (cell._orig !== undefined) { label.textContent = cell._orig; delete cell._orig; }
      }, 2400);
    }
  }

  activate(i, long) {
    const b = this.page?.buttons[i];
    if (this.editing) return this.h.edit?.(i);
    if (!b) return;
    // 길게 누르기: 붙인 할 일이 있으면 그것, 없으면 그냥 누르기
    if (long && this.h.hold?.(b, i)) return;
    this.h.press?.(b, i);
  }

  mark(cell) {
    this.grid.querySelectorAll(".drop-target").forEach((c) => c.classList.remove("drop-target"));
    cell?.classList.add("drop-target");
  }

  down(e) {
    const cell = e.target.closest(".cell");
    if (!cell || e.button > 0) return;
    const i = +cell.dataset.i;
    const empty = cell.classList.contains("empty");
    if (empty && !this.editing) {
      this.trackSwipe(e);
      return;
    }
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false, long = false, ghost = null, over = null;
    cell.classList.add("is-down");
    const timer = this.editing ? null : setTimeout(() => {
      long = true;
      cell.classList.remove("is-down");
      navigator.vibrate?.(10);
      this.activate(i, true);
    }, LONG_MS);

    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) > MOVE_PX) {
        moved = true;
        clearTimeout(timer);
        cell.classList.remove("is-down");
        if (this.editing && !empty) {
          ghost = cell.cloneNode(true);
          ghost.classList.add("ghost");
          const r = cell.getBoundingClientRect();
          ghost.style.width = r.width + "px";
          ghost.style.height = r.height + "px";
          document.body.append(ghost);
          cell.classList.add("dragging");
        }
      }
      if (ghost) {
        ghost.style.left = ev.clientX + "px";
        ghost.style.top = ev.clientY + "px";
        const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".cell");
        over = t && this.grid.contains(t) && t !== cell ? t : null;
        this.mark(over);
      }
    };
    const up = (ev) => {
      cleanup();
      if (long) return;
      if (ghost) {
        ghost.remove();
        cell.classList.remove("dragging");
        this.mark(null);
        if (over) this.h.swap?.(i, +over.dataset.i);
        return;
      }
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!this.editing && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) return this.h.swipe?.(dx < 0 ? 1 : -1);
      if (!moved && ev.type === "pointerup") this.activate(i, false);
    };
    const cleanup = () => {
      clearTimeout(timer);
      cell.classList.remove("is-down");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }

  trackSwipe(e) {
    const x0 = e.clientX, y0 = e.clientY;
    const up = (ev) => {
      removeEventListener("pointerup", up);
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) this.h.swipe?.(dx < 0 ? 1 : -1);
    };
    addEventListener("pointerup", up);
  }
}

/** 이름 뒤 조사: josa("교실 PC", "이/가") → "교실 PC가" */
export function josa(word, pair) {
  const [withB, without] = pair.split("/");
  const w = String(word ?? "").trim();
  const ch = w.at(-1) ?? "";
  let batchim;
  const code = ch.charCodeAt(0) - 0xac00;
  if (code >= 0 && code <= 11171) batchim = code % 28 !== 0;
  else if (/[lmnrLMNR0136780]/.test(ch)) batchim = true;
  else batchim = false;
  return w + (batchim ? withB : without);
}
