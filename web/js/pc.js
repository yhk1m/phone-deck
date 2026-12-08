// © 2026 김용현
// PC 창. 로컬 API(토큰)로 연결 상태를 보고, 127.0.0.1 직접 연결로 버튼을 고친다(누르기는 보내지 않음).
import { signHello, signConfig } from "../protocol/sign.js";
import qrcode from "../vendor/qrcode.mjs";
import * as D from "./deck.js";
import { defaultConfig } from "./presets.js";
import { Conn } from "./conn.js";
import { icon } from "./icons.js";
import { DeckView, esc, josa } from "./view.js";
import { createBrowse } from "./browse.js";

const browser = createBrowse({ send: (m) => conn?.send(m) ?? false, secretOf: () => state.pcSecret });
import { openEditor, blankAction, TYPE_NAMES, typeIcon } from "./editor.js";

const token = new URLSearchParams(location.hash.slice(1)).get("token") || sessionStorage.getItem("pd-token");
if (token) sessionStorage.setItem("pd-token", token);
history.replaceState(null, "", location.pathname);
const $ = (s, el = document) => el.querySelector(s);

let state = null;
let lastPairState = null;
const st = { config: null, profileId: null, pageId: null, stack: [], conn: "idle", seeded: false };
let conn = null;
let view = null;

let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3000);
}

async function api(path, method = "GET", body) {
  const r = await fetch(path, {
    method,
    headers: { "X-Local-Token": token ?? "", ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "error"), { code: j.error, status: r.status });
  return j;
}

function qrSvg(text) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

function sheet(html, onClick) {
  const d = document.createElement("dialog");
  d.className = "sheet";
  d.setAttribute("aria-labelledby", "sheet-title");
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener("click", (e) => {
    if (e.target === d || e.target.closest("[data-close]")) return d.close();
    onClick?.(e, d);
  });
  d.addEventListener("close", () => d.remove());
  d.showModal();
  return d;
}
const head = (t) => `<div class="sheet-head"><h2 id="sheet-title">${t}</h2><button class="icon-btn" data-close aria-label="닫기">${icon("x")}</button></div>`;

// ---------- 연결 방식 ----------

async function refresh() {
  try {
    state = await api("/api/local/state");
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      document.body.innerHTML = `<main class="empty-state"><h1>창을 다시 열어 주세요</h1><p>작업 표시줄의 PhoneDeck 아이콘을 눌러 창을 다시 열면 돼요.</p></main>`;
      return false;
    }
    return true;
  }
  renderConn();
  if (!conn) startDeck();
  return true;
}

function renderConn() {
  const s = state;
  $("#pc-name").textContent = s.pcName;
  $("#ver-text").textContent = s.version ? `버전 ${s.version}` : "";

  // 인터넷
  const p = s.pairing;
  const paired = s.relay.paired;
  let relayState = "";
  if (paired && s.relay.connected) relayState = `<span class="dot on"></span>인터넷으로 연결돼 있어요`;
  else if (paired) relayState = `<span class="dot"></span>인터넷 서버에 연결하는 중이에요`;
  $("#relay-state").innerHTML = relayState;
  const waiting = p && p.state === "waiting" && p.expiresAt > Date.now();
  $("#relay-actions").innerHTML = waiting ? `<button class="dt-btn dt-btn--weak" id="pair-cancel">QR 닫기</button>` : `
    <button class="dt-btn dt-btn--primary dt-btn--l" id="pair">${paired ? "다른 폰과 연결하기" : "폰과 연결하기"}</button>
    ${paired ? `<button class="dt-btn dt-btn--ghost" id="forget" style="color:var(--critical)">인터넷 연결 끊기</button>` : ""}`;
  if (waiting) {
    const left = Math.max(0, Math.ceil((p.expiresAt - Date.now()) / 1000));
    $("#relay-qr").innerHTML = `<figure class="qr" style="margin:0"><div class="qr-img">${qrSvg(s.relayQr)}</div>
      <figcaption>폰 카메라로 찍거나 폰에 이 번호를 넣어요<span class="pair-code num">${esc(p.code)}</span>${Math.floor(left / 60)}분 ${left % 60}초 남았어요</figcaption></figure>`;
  } else {
    $("#relay-qr").innerHTML = "";
  }
  if (p && p.state !== lastPairState) {
    if (p.state === "done" && lastPairState === "waiting") toast("폰과 연결했어요");
    if (p.state === "expired" && lastPairState === "waiting") toast("5분이 지나 번호가 사라졌어요. 다시 눌러 주세요");
    if (p.state === "error") toast("인터넷 서버에 닿지 못했어요. 인터넷 연결을 확인해 주세요");
    lastPairState = p.state;
  }

  // 블루투스
  const ble = String(s.ble || "off");
  const n = ble.startsWith("connected:") ? Number(ble.slice(10)) : 0;
  $("#ble-state").innerHTML = n ? `<span class="dot on"></span>블루투스로 폰 ${n}대가 연결돼 있어요`
    : ble === "advertising" ? `<span class="dot on"></span>블루투스로 붙을 수 있어요`
    : ble === "unsupported" ? `<span class="dot"></span>이 PC는 블루투스 연결을 못 해요`
    : `<span class="dot"></span>블루투스가 꺼져 있어요. 윈도우 설정에서 블루투스를 켜 주세요`;

  // 와이파이, 케이블
  const wifi = s.addresses.filter((a) => a.kind === "wifi");
  const usb = s.addresses.filter((a) => a.kind === "usb");
  const qrs = (list) => list.map((a) => `<figure class="qr" style="margin:0"><div class="qr-img">${qrSvg(a.qr)}</div>
    <figcaption>${esc(a.name)}<br>${esc(a.ip)}:${s.port}</figcaption></figure>`).join("");
  $("#wifi-qr").innerHTML = qrs(wifi);
  $("#wifi-state").innerHTML = wifi.length ? "" : `<span class="dot"></span>이 PC가 와이파이나 랜에 연결돼 있지 않아요`;
  $("#usb-qr").innerHTML = qrs(usb);
  $("#usb-state").innerHTML = usb.length
    ? (s.warnings.includes("usb_internet") ? `<p class="warn-line">${icon("circle-alert", 20)}<span>지금 PC 인터넷이 아이폰 데이터를 쓰고 있을 수 있어요. 데이터 요금이 걱정되면 PC를 랜선이나 와이파이에 함께 연결해 두세요.</span></p>` : "")
    : `<ol class="steps"><li>아이폰을 USB 케이블로 PC에 꽂아요</li><li>아이폰 설정에서 개인용 핫스팟을 켜요</li><li>잠시 뒤 여기에 QR이 나타나요</li></ol>`;
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  try {
    if (t.id === "pair") { t.disabled = true; state = await api("/api/local/pair/start", "POST"); lastPairState = "waiting"; renderConn(); }
    if (t.id === "pair-cancel") { lastPairState = null; state.pairing = null; renderConn(); }
    if (t.id === "forget") forgetSheet();
    if (t.id === "rename") renameSheet();
    if (t.id === "ver") { api("/api/local/update/check", "POST").catch(() => {}); toast("새 버전이 있는지 확인하고 있어요"); }
  } catch (err) {
    t.disabled = false;
    toast(err.code === "relay_unreachable" ? "인터넷 서버에 닿지 못했어요. 인터넷 연결을 확인해 주세요" : "하지 못했어요. 다시 해 주세요");
  }
});

function renameSheet() {
  const d = sheet(`${head("PC 이름 바꾸기")}<form class="sheet-body" id="rn" novalidate>
    <div class="field"><label for="rn-name">이름</label><input id="rn-name" maxlength="60" value="${esc(state?.pcName ?? "")}" autocomplete="off">
    <p class="hint">폰의 PC 목록에 보이는 이름이에요. 인터넷 연결 중인 폰에는 다음에 짝지을 때 바뀌어요.</p></div></form>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--primary dt-btn--l" type="submit" form="rn">이름 바꾸기</button></div>`);
  $("#rn", d).onsubmit = async (e) => {
    e.preventDefault();
    const name = $("#rn-name", d).value.trim();
    if (!name) return;
    try { state = await api("/api/local/rename", "POST", { name }); renderConn(); d.close(); toast("이름을 바꿨어요"); }
    catch { toast("바꾸지 못했어요. 다시 해 주세요"); }
  };
}

function forgetSheet() {
  sheet(`${head("인터넷 연결을 끊을까요?")}<div class="sheet-body"><p class="muted" style="margin:0">폰에서 인터넷으로 이 PC를 쓸 수 없게 돼요. 와이파이와 케이블 연결은 그대로예요. 다시 쓰려면 폰과 연결하기를 눌러요.</p></div>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--critical dt-btn--l" data-run>연결 끊기</button></div>`, async (e, d) => {
    if (!e.target.closest("[data-run]")) return;
    d.close();
    try { state = await api("/api/local/relay/forget", "POST"); renderConn(); toast("인터넷 연결을 끊었어요"); }
    catch { toast("끊지 못했어요. 다시 해 주세요"); }
  });
}

// ---------- 탭 ----------

for (const tab of document.querySelectorAll('[role="tab"]')) {
  tab.addEventListener("click", () => {
    for (const t of document.querySelectorAll('[role="tab"]')) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      $("#" + t.getAttribute("aria-controls")).hidden = !on;
    }
  });
}

// ---------- 버튼 편집 ----------

const profile = () => st.config && D.getProfile(st.config, st.profileId);
const page = () => D.getPage(profile(), st.pageId);

function startDeck() {
  $("#palette").innerHTML = Object.entries(TYPE_NAMES).map(([k, v]) =>
    `<li><button class="list-row" draggable="true" data-type="${k}">${icon(typeIcon(k), 22)}<span class="txt"><span class="t1">${v}</span></span></button></li>`).join("");
  $("#palette").addEventListener("dragstart", (e) => {
    const b = e.target.closest("[data-type]");
    if (!b) return;
    e.dataTransfer.setData("text/x-deck-type", b.dataset.type);
    e.dataTransfer.effectAllowed = "copy";
  });
  $("#palette").addEventListener("click", (e) => {
    const b = e.target.closest("[data-type]");
    if (!b || !page()) return;
    const i = page().buttons.findIndex((x) => !x);
    if (i < 0) return toast("빈칸이 없어요. 쪽을 더해 주세요");
    newButton(b.dataset.type, i);
  });
  view = new DeckView($("#grid"), {
    edit: (i) => editAt(i),
    press: () => {},
    swap: (i, j) => save(D.swapButtons(st.config, st.profileId, st.pageId, i, j)),
    dropType: (type, i) => (page().buttons[i] ? toast("빈칸에 놓아 주세요") : newButton(type, i)),
  });
  $("#back").onclick = () => { st.pageId = st.stack.pop() ?? D.mainPages(profile())[0].id; render(); };
  $("#profiles").onclick = (e) => {
    const c = e.target.closest("[data-profile]");
    if (!c) return;
    st.profileId = c.dataset.profile;
    st.pageId = D.mainPages(profile())[0].id;
    st.stack = [];
    render();
  };
  $("#dots").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.page) { st.pageId = b.dataset.page; st.stack = []; return render(); }
    if (b.id === "add-page") { const r = D.addPage(st.config, st.profileId); st.pageId = r.pageId; return save(r.config); }
    if (b.id === "del-page") {
      const pages = D.mainPages(profile());
      const k = pages.findIndex((p) => p.id === st.pageId);
      const c = D.removePage(st.config, st.profileId, st.pageId);
      st.pageId = (pages[k - 1] ?? pages[k + 1]).id;
      return save(c);
    }
  };
  conn = new Conn({
    url: () => {
      const ts = Date.now();
      return `ws://${location.host}/ws?role=phone&pc=${encodeURIComponent(state.pcId)}&ts=${ts}&sig=${signHello(state.pcSecret, state.pcId, ts)}`;
    },
    onState: (s) => { st.conn = s; if (s === "open") conn.send({ t: "hello" }); render(); },
    onMessage: (m) => {
      if (browser.handle(m)) return;
      if (m.t === "config") {
        if (m.data == null) {
          if (!st.seeded) { st.seeded = true; save(D.normalize(defaultConfig())); }
          return;
        }
        const c = D.normalize(m.data);
        if (!c) return;
        if (D.migrate(c)) { save(c); return; }
        st.config = c;
        if (!profile()) { st.profileId = c.defaultProfileId; st.stack = []; }
        if (!page()) { st.pageId = D.mainPages(profile())[0].id; st.stack = []; }
        render();
      }
    },
  });
  conn.start();
}

function save(c) {
  if (!c) return false;
  const dataJson = JSON.stringify(c);
  const ts = Date.now();
  if (!conn.send({ t: "config:put", dataJson, ts, sig: signConfig(state.pcSecret, state.pcId, ts, dataJson) })) {
    toast("PhoneDeck과 연결이 끊겨 저장하지 못했어요");
    return false;
  }
  st.config = c;
  render();
  return true;
}

function newButton(type, index) {
  const b = { id: D.uid("b"), label: "", icon: typeIcon(type), action: blankAction(type) };
  openEditorAt(index, b, true);
}

function editAt(index) {
  openEditorAt(index, page().buttons[index], false);
}

function openEditorAt(index, button, isNew) {
  if (st.conn !== "open") return toast("PhoneDeck과 연결되면 고칠 수 있어요");
  const pg = page();
  openEditor({
    button: isNew ? null : button,
    initial: isNew ? button : null,
    pcs: [{ pcId: state.pcId, name: state.pcName }],
    onSave: (nb, { makeFolder }) => {
      let c = st.config;
      if (makeFolder) {
        const r = D.addPage(c, st.profileId, { sub: true, name: nb.label });
        c = r.config;
        nb.action.pageId = r.pageId;
      }
      if (save(D.setButton(c, st.profileId, pg.id, index, nb))) toast(isNew ? "버튼을 만들었어요" : "고쳤어요");
    },
    onDelete: () => { if (save(D.removeButton(st.config, st.profileId, pg.id, index))) toast("버튼을 지웠어요"); },
    onOpenFolder: (pageId) => { st.stack.push(st.pageId); st.pageId = pageId; render(); },
    browse: (kind, arg) => browser.request(state.pcId, kind, arg),
  });
}

function render() {
  if (!view) return;
  const notice = $("#deck-notice");
  notice.hidden = st.conn === "open";
  notice.innerHTML = st.conn === "open" ? "" : `${icon("circle-alert", 20)}<span class="grow">PhoneDeck과 다시 연결하고 있어요</span>`;
  notice.className = "notice warn";
  if (!st.config) return;
  $("#profiles").innerHTML = st.config.profiles.map((p) =>
    `<button class="dt-chip" data-profile="${p.id}" aria-pressed="${p.id === st.profileId}">${esc(p.name)}</button>`).join("");
  view.render({ page: page(), editing: true, off: st.conn !== "open", index: D.mainPages(profile()).findIndex((p) => p.id === st.pageId) });
  $("#back").hidden = !st.stack.length;
  const pages = D.mainPages(profile());
  const cur = page();
  let dots = "";
  if (st.stack.length) dots = `<span class="small muted">${esc(josa(cur.name || "폴더", "을/를"))} 고치고 있어요</span>`;
  else {
    dots = `<div class="dt-seg pages" role="tablist" aria-label="쪽">${pages.map((p, i) => `<button role="tab" data-page="${p.id}" aria-label="${i + 1}쪽" aria-selected="${p.id === st.pageId}">${i + 1}</button>`).join("")}</div>`;
    dots += `<button class="page-act" id="add-page">${icon("plus", 16)}쪽 추가</button>`;
    if (pages.length > 1 && cur.buttons.every((b) => !b)) dots += `<button class="page-act" id="del-page">${icon("trash-2", 16)}이 쪽 지우기</button>`;
  }
  $("#dots").innerHTML = dots;
}

if (!token) {
  document.body.innerHTML = `<main class="empty-state"><h1>창을 다시 열어 주세요</h1><p>작업 표시줄의 PhoneDeck 아이콘을 눌러 창을 다시 열면 돼요.</p></main>`;
} else {
  refresh();
  setInterval(async () => { if (document.visibilityState === "visible") await refresh(); }, 1500);
  setInterval(() => { if (state?.pairing?.state === "waiting") renderConn(); }, 1000);
}
