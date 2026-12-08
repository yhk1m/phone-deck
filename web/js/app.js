// © 2026 김용현
// 폰 화면. https 주소면 중계, http 주소(PC가 내려준 페이지)면 직접 연결.
import { signPress, signHello, signConfig } from "../protocol/sign.js";
import * as D from "./deck.js";
import { defaultConfig } from "./presets.js";
import { createStore } from "./store.js";
import { Conn } from "./conn.js";
import { BleConn, bleSupported } from "./ble.js";
import { icon } from "./icons.js";
import { DeckView, esc, josa } from "./view.js";
import { createBrowse } from "./browse.js";
import { openEditor } from "./editor.js";
import { helpSheet } from "./help.js";

const params = new URLSearchParams(location.search);
const MODE = params.get("mode") || (location.protocol === "https:" ? "relay" : "direct");
const RELAY = (params.get("relay") || "https://phone-deck-relay.phone-deck-relay.workers.dev").replace(/\/$/, "");
const DIRECT_HOST = params.get("host") || location.host; // 개발 때만 host로 PC 주소를 준다
const USB = /^172\.20\.10\./.test(location.hostname);
const store = createStore();
// 블루투스는 https 주소(중계 앱)의 안드로이드 크롬에서만 된다. 고른 PC 하나에 직접 붙는다
const BLE_OK = MODE === "relay" && bleSupported();
const blePc = () => (BLE_OK && store.ui.ble?.pcId && store.secretOf(store.ui.ble.pcId) ? store.ui.ble.pcId : null);
/** 직접 연결(와이파이, 블루투스)에서 말을 주고받는 PC */
const directPc = () => blePc() ?? Object.keys(store.pcs)[0];
const STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let installPrompt = null; // 안드로이드 크롬이 주는 설치 창
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; render(); });
const $ = (s, el = document) => el.querySelector(s);

const st = {
  pcs: [], pcId: null, config: null,
  profileId: null, pageId: null, stack: [],
  editing: false, conn: "idle",
  pending: new Map(), timers: new Map(), seededConfig: false,
};
let conn = null;
let view = null;

// ---------- 도움 ----------

let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3000);
}

const pcOf = (id) => st.pcs.find((p) => p.pcId === id);
const profile = () => st.config && D.getProfile(st.config, st.profileId);
const page = () => D.getPage(profile(), st.pageId);
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function sheet(html, { onClick, label = "sheet-title" } = {}) {
  const d = document.createElement("dialog");
  d.className = "sheet";
  d.setAttribute("aria-labelledby", label);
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
const head = (title) => `<div class="sheet-head"><h2 id="sheet-title">${title}</h2><button class="icon-btn" data-close aria-label="닫기">${icon("x")}</button></div>`;

// ---------- 시작 ----------

async function boot() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.has("pair") || h.has("direct") || h.has("r")) history.replaceState(null, "", location.pathname + location.search);
  // 홈 화면 앱이 처음 열릴 때: 주소에 담아 온 연결 정보를 받아 온다
  if (h.has("r")) store.importCreds(h.get("r"));
  if (MODE === "direct" && h.has("direct")) {
    const [pcId, secret] = h.get("direct").split(".");
    if (pcId && secret) {
      for (const id of Object.keys(store.pcs)) if (id !== pcId) store.removePc(id);
      store.addPc(pcId, secret, store.pcs[pcId]?.name);
      store.setLastPc(pcId);
    }
  }
  if (MODE === "relay" && h.has("pair")) {
    showWaiting("PC와 연결하는 중이에요");
    const err = await claim({ pairId: h.get("pair") });
    if (err) return showOnboarding(err);
  }
  if (store.config?.data) st.config = D.normalize(store.config.data);
  if (hasCreds()) startDeck();
  else showOnboarding();
  if (MODE === "relay" && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}

const hasCreds = () => (MODE === "relay" ? !!store.user : Object.keys(store.pcs).length > 0);

/** 오류가 있으면 화면에 보일 문장 */
async function claim(body) {
  if (store.user) Object.assign(body, store.user);
  let r, j;
  try {
    r = await fetch(RELAY + "/api/pair/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    j = await r.json();
  } catch {
    return "인터넷 연결을 확인하고 다시 해 주세요";
  }
  if (!r.ok) {
    if (j.error === "throttled") return "잠시 뒤에 다시 해 주세요";
    if (j.error === "bad_user") return "이 폰의 연결 정보가 맞지 않아요. 설정에서 연결을 지우고 다시 해 주세요";
    return "번호가 맞지 않거나 5분이 지났어요. PC 창에서 새 번호를 받아 주세요";
  }
  const isNew = !!j.userKey;
  if (isNew) store.setUser(j.userId, j.userKey);
  store.addPc(j.pcId, j.pcSecret, j.pcName);
  store.setLastPc(j.pcId);
  st.pcId = j.pcId;
  if (isNew) st.showRecovery = true;
  else toast(`${josa(j.pcName, "을/를")} 연결했어요`);
  return null;
}

// ---------- 화면 켜 두기 ----------
// 폰이 자동 잠금으로 꺼지면 연결이 끊긴다: 덱을 보고 있는 동안은 화면이 꺼지지 않게 한다
let wakeLock = null;
const awakeOn = () => store.ui.keepAwake !== false;
async function keepAwake() {
  if (!("wakeLock" in navigator)) return;
  if (!awakeOn()) { wakeLock?.release().catch(() => {}); wakeLock = null; return; }
  if (document.visibilityState !== "visible" || (wakeLock && !wakeLock.released)) return;
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch { wakeLock = null; }
}
// 사파리는 사용자가 화면을 건드린 뒤에만 허락하기도 한다
addEventListener("pointerdown", () => { if (awakeOn() && (!wakeLock || wakeLock.released)) keepAwake(); }, { passive: true });

// ---------- 빈 화면 ----------

const COPY = `<footer class="copy">ⓒ 2026. 양정고등학교 지리교사 김용현 | <a href="https://bgnl.kr" target="_blank" rel="noopener">bgnl.kr</a></footer>`;


function showWaiting(text) {
  $("#app").innerHTML = `<main class="empty-state" aria-busy="true"><p>${esc(text)}</p></main>`;
}

function showOnboarding(error) {
  if (MODE === "direct") {
    $("#app").innerHTML = `<main class="empty-state">
      <h1>PC 창의 QR을 찍어 주세요</h1>
      <ol class="steps">
        <li>PC에서 PhoneDeck을 켜요</li>
        <li>PC 창의 연결 방식에서 ${USB ? "유선" : "와이파이"} QR을 찾아요</li>
        <li>폰 카메라로 QR을 찍어 열어요</li>
      </ol>${COPY}</main>`;
    return;
  }
  $("#app").innerHTML = `<main class="empty-state">
    <h1>PC와 연결해요</h1>
    <ol class="steps">
      <li>PC에서 PhoneDeck을 켜요</li>
      <li>PC 창의 연결 방식에서 폰과 연결하기를 눌러요</li>
      <li>${STANDALONE ? "나온 6자리 번호를 아래에 넣어요 (홈 화면 앱에서는 QR을 찍으면 사파리에서 따로 열려요)" : "나온 QR을 폰 카메라로 찍거나, 6자리 번호를 아래에 넣어요"}</li>
    </ol>
    <form id="code-form" novalidate>
      <div class="field">
        <label for="code">연결 번호</label>
        <input id="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" placeholder="6자리 숫자">
        <p class="field-msg" id="code-msg" role="alert"${error ? "" : " hidden"}>${esc(error ?? "")}</p>
      </div>
      <button class="dt-btn dt-btn--primary dt-btn--l dt-btn--block" type="submit">연결하기</button>
    </form>
    <button class="link-btn" id="recover">복구 코드로 되찾기</button>
    ${COPY}
  </main>`;
  $("#code-form").onsubmit = async (e) => {
    e.preventDefault();
    const code = $("#code").value.replace(/\D/g, "");
    const msg = $("#code-msg");
    if (code.length !== 6) { msg.textContent = "6자리 숫자를 넣어 주세요"; msg.hidden = false; return; }
    const btn = e.submitter ?? $("#code-form button");
    btn.disabled = true;
    const err = await claim({ code });
    btn.disabled = false;
    if (err) { msg.textContent = err; msg.hidden = false; return; }
    startDeck();
  };
  $("#recover").onclick = recoverSheet;
}

function recoverSheet() {
  const d = sheet(`${head("복구 코드로 되찾기")}
    <form class="sheet-body" novalidate id="rec-form">
      <p class="muted" style="margin:0 0 var(--sp-4)">예전 폰의 설정에서 본 복구 코드를 넣으면 버튼과 PC 목록을 되찾아요. PC마다 한 번씩 다시 연결해야 버튼이 동작해요.</p>
      <div class="field"><label for="rec">복구 코드</label><input id="rec" autocomplete="off" autocapitalize="off" spellcheck="false">
      <p class="field-msg" id="rec-msg" role="alert" hidden></p></div>
    </form>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--primary dt-btn--l" form="rec-form" type="submit">되찾기</button></div>`);
  $("#rec-form", d).onsubmit = (e) => {
    e.preventDefault();
    if (!store.applyRecovery($("#rec", d).value)) {
      const m = $("#rec-msg", d);
      m.textContent = "복구 코드가 맞지 않아요. 점(.)까지 모두 넣어 주세요";
      m.hidden = false;
      return;
    }
    d.close();
    startDeck();
  };
}

function showRecoveryCode(first) {
  const code = store.recoveryCode();
  const d = sheet(`${head(first ? "복구 코드를 적어 두세요" : "복구 코드")}
    <div class="sheet-body">
      <p class="muted" style="margin:0 0 var(--sp-4)">폰을 바꾸거나 사파리 기록을 지우면 이 코드로 버튼과 PC 목록을 되찾아요. 다른 사람에게 보여 주지 마세요.</p>
      <div class="code-box mono" id="rc">${esc(code)}</div>
    </div>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--primary dt-btn--l" data-copy>복사하기</button></div>`, {
    onClick: async (e, dd) => {
      if (!e.target.closest("[data-copy]")) return;
      try { await navigator.clipboard.writeText(code); toast("복사했어요"); dd.close(); }
      catch { getSelection().selectAllChildren($("#rc", dd)); toast("글자를 길게 눌러 복사해 주세요"); }
    },
  });
  return d;
}

// ---------- 덱 화면 ----------

function startDeck() {
  $("#app").innerHTML = `
    <header class="bar">
      <button class="icon-btn" id="back" aria-label="뒤로" hidden>${icon("arrow-left")}</button>
      <div class="grow"><button class="pc-pick" id="pc-pick" aria-haspopup="dialog"><span class="dot" id="pc-dot"></span><span class="name" id="pc-name">연결하는 중</span>${icon("chevron-down", 20)}</button></div>
      <button class="icon-btn" id="edit">${icon("pencil", 20)}<span>편집</span></button>
      <button class="icon-btn" id="settings">${icon("settings", 20)}<span>설정</span></button>
    </header>
    <div id="notice"></div>
    <main class="deck"><div class="grid" id="grid" role="group" aria-label="버튼"></div></main>
    <div class="dots" id="dots"></div>
    <nav class="profiles scroll-x" id="profiles" aria-label="프로필"></nav>`;
  view = new DeckView($("#grid"), {
    press: onPress,
    edit: openEdit,
    hold: onHold,
    swap: (i, j) => saveConfig(D.swapButtons(st.config, st.profileId, st.pageId, i, j)),
    swipe: (dir) => {
      const pages = D.mainPages(profile());
      const k = pages.findIndex((p) => p.id === st.pageId);
      if (k < 0 || st.stack.length) return;
      const next = pages[k + dir];
      if (next) { st.pageId = next.id; render(); }
    },
  });
  $("#back").onclick = () => { st.pageId = st.stack.pop() ?? D.mainPages(profile())[0].id; render(); };
  $("#pc-pick").onclick = pcSheet;
  $("#edit").onclick = () => {
    if (!st.editing && st.conn !== "open") return toast("연결되면 고칠 수 있어요");
    st.editing = !st.editing;
    render();
  };
  $("#settings").onclick = settingsSheet;
  $("#profiles").onclick = (e) => {
    if (pressedLong) { pressedLong = false; return; }
    if (e.target.closest("[data-new-profile]")) return profileSheet(null);
    const c = e.target.closest("[data-profile]");
    if (!c) return;
    if (st.editing && c.dataset.profile === st.profileId) return profileSheet(c.dataset.profile);
    pickProfile(c.dataset.profile, true);
  };
  // 프로필 칩을 길게 누르면 언제든 고치기
  let pressTimer = null, pressedLong = false;
  $("#profiles").addEventListener("pointerdown", (e) => {
    const c = e.target.closest("[data-profile]");
    if (!c) return;
    pressedLong = false;
    pressTimer = setTimeout(() => { pressedLong = true; navigator.vibrate?.(10); profileSheet(c.dataset.profile); }, 480);
  });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) $("#profiles").addEventListener(ev, () => clearTimeout(pressTimer));
  $("#profiles").addEventListener("scroll", () => clearTimeout(pressTimer), { passive: true });
  $("#dots").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.page) { st.pageId = b.dataset.page; return render(); }
    if (b.id === "add-page") {
      const r = D.addPage(st.config, st.profileId);
      st.pageId = r.pageId;
      return saveConfig(r.config);
    }
    if (b.id === "del-page") {
      const pages = D.mainPages(profile());
      const k = pages.findIndex((p) => p.id === st.pageId);
      const c = D.removePage(st.config, st.profileId, st.pageId);
      st.pageId = (pages[k - 1] ?? pages[k + 1]).id;
      return saveConfig(c);
    }
  };
  // 폰을 잠갔다 켜거나 다른 앱에 다녀오면 연결이 조용히 죽어 있을 수 있다: 확인하고 없으면 새로 붙는다
  const recheck = () => { if (document.visibilityState === "visible" && conn) conn.check(helloMsg()); };
  addEventListener("visibilitychange", recheck);
  addEventListener("visibilitychange", keepAwake);
  keepAwake();
  addEventListener("pageshow", recheck);
  addEventListener("online", recheck);
  addEventListener("focus", recheck);
  setInterval(recheck, 30000);
  connect();
  render();
  if (st.showRecovery) { st.showRecovery = false; showRecoveryCode(true); }
}

function helloMsg() {
  return MODE === "relay" && !blePc() ? { t: "hello" } : { t: "hello", have: store.config?.hash };
}

function connect() {
  conn?.stop();
  const pcId = blePc();
  if (pcId) {
    conn = new BleConn({
      auth: () => { const ts = Date.now(); return { t: "auth", pc: pcId, ts, sig: signHello(store.secretOf(pcId), pcId, ts) }; },
      deviceId: store.ui.ble.deviceId ?? null,
      onDevice: (id) => store.setUi({ ble: { ...store.ui.ble, deviceId: id } }),
      onState: (s) => {
        st.conn = s;
        if (s === "open") conn.send(helloMsg());
        else if (st.editing) st.editing = false;
        render();
      },
      onMessage,
    });
    conn.start();
    return;
  }
  conn = new Conn({
    url: () => {
      if (MODE === "relay") {
        const u = store.user;
        return `${RELAY.replace(/^http/, "ws")}/ws?role=phone&user=${encodeURIComponent(u.userId)}&key=${encodeURIComponent(u.userKey)}`;
      }
      const pcId = Object.keys(store.pcs)[0];
      const ts = Date.now();
      const scheme = location.protocol === "https:" ? "wss" : "ws";
      return `${scheme}://${DIRECT_HOST}/ws?role=phone&pc=${encodeURIComponent(pcId)}&ts=${ts}&sig=${signHello(store.secretOf(pcId), pcId, ts)}`;
    },
    onState: (s) => {
      st.conn = s;
      if (s === "open") conn.send(helloMsg());
      else if (st.editing) st.editing = false;
      render();
    },
    onMessage,
  });
  conn.start();
}

const browser = createBrowse({ send: (m) => conn?.send(m) ?? false, secretOf: (id) => store.secretOf(id) });

function onMessage(m) {
  if (browser.handle(m)) return;
  switch (m.t) {
    case "pcs":
      st.pcs = Array.isArray(m.list) ? m.list : [];
      for (const p of st.pcs) if (store.pcs[p.pcId] && store.pcs[p.pcId].name !== p.name) store.addPc(p.pcId, store.pcs[p.pcId].secret, p.name);
      choosePc();
      autoProfile();
      if (MODE === "direct" && st.pcs[0]) {
        $('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", `덱 ${st.pcs[0].name}${USB ? " 유선" : ""}`);
      }
      return render();
    case "config": {
      if (m.data == null) {
        if (!st.seededConfig) { st.seededConfig = true; saveConfig(D.normalize(defaultConfig())); }
        return;
      }
      const c = D.normalize(m.data);
      if (!c) return;
      if (D.migrate(c)) return saveConfig(c);
      st.config = c;
      store.cacheConfig(m.version, m.data, m.hash);
      if (!D.getProfile(c, st.profileId)) { st.profileId = null; autoProfile(true); }
      if (!D.getPage(profile(), st.pageId)) { st.pageId = D.mainPages(profile())[0].id; st.stack = []; }
      return render();
    }
    case "config:same": {
      // 폰이 가진 설정이 PC와 같다: 다시 받지 않고 그대로 쓴다
      if (!st.config && store.config?.data) {
        const c = D.normalize(store.config.data);
        if (c) { st.config = c; if (!D.getProfile(c, st.profileId)) { st.profileId = null; autoProfile(true); } }
      }
      return render();
    }
    case "app": {
      const p = pcOf(m.pcId);
      if (p) p.app = m.app;
      if (m.pcId === st.pcId) autoProfile();
      return;
    }
    case "result": {
      const key = `${m.pcId}:${m.seq}`;
      const pend = st.pending.get(key);
      if (!pend) return;
      clearTimeout(pend.timer);
      st.pending.delete(key);
      view?.flash(pend.buttonId, !!m.ok, m.reason);
      return;
    }
  }
}

/** 고른 PC가 꺼져 있고 켜진 PC가 하나뿐이면 그쪽으로 */
function choosePc() {
  const ids = st.pcs.map((p) => p.pcId);
  const on = st.pcs.filter((p) => p.online);
  let id = ids.includes(st.pcId) ? st.pcId : ids.includes(store.lastPc) ? store.lastPc : null;
  if ((!id || !pcOf(id).online) && on.length === 1) id = on[0].pcId;
  st.pcId = id ?? ids[0] ?? null;
}

function pickPc(id) {
  st.pcId = id;
  store.setLastPc(id);
  st.profileId = null;
  autoProfile(true);
  render();
}

function autoProfile(force = false) {
  if (!st.config) return;
  if (!force && !st.config.autoSwitch) return;
  const want = st.config.autoSwitch
    ? D.profileForApp(st.config, pcOf(st.pcId)?.app ?? "")
    : D.getProfile(st.config, st.profileId) ? st.profileId : st.config.defaultProfileId;
  if (force || want !== st.profileId) pickProfile(want, true);
}

function pickProfile(id, manual) {
  if (!D.getProfile(st.config, id)) return;
  if (id === st.profileId && !manual) return;
  st.profileId = id;
  st.pageId = D.mainPages(profile())[0].id;
  st.stack = [];
  render();
}

// 아이폰은 홈 화면 앱을 매니페스트의 start_url로 연다. 사파리와 저장소가 따로라서
// start_url # 뒤에 연결 정보를 담아 둔 매니페스트로 바꿔 끼운다(주소창에는 드러나지 않음, 서버로 가지 않음)
let manifestFor = "";
function syncManifest() {
  if (!IOS || STANDALONE || !hasCreds()) return;
  const creds = store.exportCreds();
  if (creds === manifestFor) return;
  manifestFor = creds;
  const base = new URL("manifest.webmanifest", location.href);
  const m = {
    name: "phone-deck", short_name: $('meta[name="apple-mobile-web-app-title"]')?.content || "덱", lang: "ko",
    scope: new URL("./", location.href).href,
    start_url: location.origin + location.pathname + location.search + "#r=" + creds,
    display: "standalone", orientation: "any", background_color: "#f1f3f6", theme_color: "#f1f3f6",
    icons: [192, 512].map((n) => ({ src: new URL(`icons/icon-${n}.png`, base).href, sizes: `${n}x${n}`, type: "image/png" })),
  };
  const link = $('link[rel="manifest"]');
  if (link) link.href = "data:application/manifest+json;charset=utf-8," + encodeURIComponent(JSON.stringify(m));
}

function render() {
  syncManifest();
  if (!view) return;
  const pc = pcOf(st.pcId);
  const live = st.conn === "open";
  $("#pc-name").textContent = pc ? pc.name : live ? "PC 없음" : "연결하는 중";
  $("#pc-dot").classList.toggle("on", !!(live && pc?.online));
  $("#back").hidden = !st.stack.length;
  const edit = $("#edit");
  edit.className = st.editing ? "dt-btn dt-btn--primary dt-btn--s" : "icon-btn";
  edit.innerHTML = st.editing ? "완료" : `${icon("pencil", 20)}<span>편집</span>`;

  // 알림 줄
  let notice = "";
  if (st.conn === "need-tap") notice = `<div class="notice" role="status">${icon("bluetooth", 20)}<span class="grow">블루투스로 붙을 PC를 골라 주세요</span><button class="dt-btn dt-btn--weak dt-btn--xs" id="ble-pick">고르기</button><button class="dt-btn dt-btn--ghost dt-btn--xs" id="ble-off">인터넷으로</button></div>`;
  else if (st.conn === "denied") notice = `<div class="notice warn" role="status">${icon("circle-alert", 20)}<span class="grow">PC가 블루투스 연결을 받지 않았어요. PC 정보가 바뀌었을 수 있어요.</span><button class="dt-btn dt-btn--weak dt-btn--xs" id="ble-off">인터넷으로 연결</button></div>`;
  else if (st.conn === "waiting") notice = `<div class="notice warn" role="status">${icon("circle-alert", 20)}<span class="grow">연결이 끊겼어요. 다시 연결하고 있어요.</span><button class="dt-btn dt-btn--weak dt-btn--xs" id="retry">지금 다시</button></div>`;
  else if (live && pc && !pc.online) notice = `<div class="notice" role="status"><span class="grow">${esc(josa(pc.name, "이/가"))} 꺼져 있어요. PC에서 PhoneDeck을 켜 주세요.</span></div>`;
  else if (live && pc && !store.secretOf(pc.pcId)) notice = `<div class="notice warn" role="status">${icon("circle-alert", 20)}<span class="grow">이 폰은 ${esc(josa(pc.name, "과/와"))} 다시 연결해야 해요. PC 창에서 폰과 연결하기를 누르고 나온 번호를 넣어 주세요.</span>${MODE === "relay" ? `<button class="dt-btn dt-btn--weak dt-btn--xs" id="relink">번호 넣기</button>` : ""}</div>`;
  else if (live && !st.pcs.length && MODE === "relay") notice = `<div class="notice" role="status"><span class="grow">연결된 PC가 없어요. 설정에서 PC를 더해 주세요.</span></div>`;
  if (!notice && live && !STANDALONE && !store.ui.hideInstall) {
    notice = `<div class="notice" role="status">${icon("house", 20)}<span class="grow">홈 화면에 추가하면 앱처럼 바로 열려요</span>
      <button class="dt-btn dt-btn--weak dt-btn--s" id="install">${installPrompt ? "추가하기" : "방법 보기"}</button>
      <button class="icon-btn" id="install-x" aria-label="홈 화면 안내 닫기">${icon("x", 20)}</button></div>`;
  }
  $("#notice").innerHTML = notice;
  $("#retry")?.addEventListener("click", () => conn.wake());
  $("#ble-pick")?.addEventListener("click", () => conn.pick?.());
  $("#ble-off")?.addEventListener("click", () => useBle(null));
  $("#relink")?.addEventListener("click", () => addPcSheet("다시 연결"));
  $("#install")?.addEventListener("click", installSheet);
  $("#install-x")?.addEventListener("click", () => { store.setUi({ hideInstall: true }); render(); });

  if (!st.config) {
    $("#grid").innerHTML = "";
    $("#dots").innerHTML = "";
    $("#profiles").innerHTML = "";
    return;
  }
  if (!profile()) autoProfile(true);
  if (!page()) st.pageId = D.mainPages(profile())[0].id;

  const labels = {};
  for (const [id, t] of st.timers) labels[id] = timerLabel(t);
  view.render({ page: page(), editing: st.editing, off: !(live && pc?.online), labels, index: D.mainPages(profile()).findIndex((p) => p.id === st.pageId) });

  const pages = D.mainPages(profile());
  const cur = page();
  let dots = "";
  if (!st.stack.length && (pages.length > 1 || st.editing)) {
    dots = `<div class="dt-seg pages" role="tablist" aria-label="쪽">${pages.map((p, i) => `<button role="tab" data-page="${p.id}" aria-label="${i + 1}쪽" aria-selected="${p.id === st.pageId}">${i + 1}</button>`).join("")}</div>`;
  }
  if (st.editing && !st.stack.length) {
    dots += `<button class="page-act" id="add-page">${icon("plus", 16)}쪽 추가</button>`;
    if (pages.length > 1 && cur.buttons.every((b) => !b)) dots += `<button class="page-act" id="del-page">${icon("trash-2", 16)}이 쪽 지우기</button>`;
  }
  if (st.stack.length) dots = `<span class="folder-name">${icon("folder", 18)}${esc(cur.name || "폴더")}</span>`;
  $("#dots").innerHTML = dots;

  // 편집 중에는 고른 프로필에 연필(누르면 이름, 연결 프로그램 고치기, 지우기)과 맨 끝 추가 칩
  $("#profiles").innerHTML = st.config.profiles.map((p) => {
    const on = p.id === st.profileId;
    const pen = st.editing && on;
    return `<button class="dt-chip" data-profile="${p.id}" aria-pressed="${on}"${pen ? ` aria-label="${esc(p.name)} 프로필 고치기"` : ""}>${esc(p.name)}${pen ? icon("pencil", 14) : ""}</button>`;
  }).join("") + (st.editing ? `<button class="dt-chip add-chip" data-new-profile>${icon("plus", 14)}프로필 추가</button>` : "");
}

// ---------- 누르기 ----------

/** 길게 누르기. 처리했으면 true (아니면 보통 누르기로) */
function onHold(b) {
  if (b.action?.type === "timer") { resetTimer(b); return true; }
  if (!b.hold) return false;
  sendPress(b, b.id + "#hold");
  return true;
}

function onPress(b) {
  const a = b.action;
  if (a?.type === "folder") {
    if (!D.getPage(profile(), a.pageId)) return view.flash(b.id, false, "failed");
    st.stack.push(st.pageId);
    st.pageId = a.pageId;
    return render();
  }
  if (a?.type === "timer") return toggleTimer(b);
  sendPress(b, b.id);
}

/** PC에 누르기 보내기. buttonId가 "버튼id#hold"면 길게 누르기 할 일 */
function sendPress(b, buttonId) {
  const pc = pcOf(st.pcId);
  if (st.conn !== "open") return view.flash(b.id, false, "offline");
  if (!pc || !pc.online) return view.flash(b.id, false, "pc_offline");
  const secret = store.secretOf(pc.pcId);
  if (!secret) return view.flash(b.id, false, "no_secret");
  const seq = store.nextSeq(pc.pcId);
  const ts = Date.now();
  const sig = signPress(secret, { pcId: pc.pcId, seq, ts, buttonId });
  if (!conn.send({ t: "press", pcId: pc.pcId, seq, ts, buttonId, sig })) return view.flash(b.id, false, "offline");
  const key = `${pc.pcId}:${seq}`;
  const timer = setTimeout(() => {
    st.pending.delete(key);
    view.flash(b.id, false, "no_answer");
    conn.check(helloMsg()); // 연결이 죽었으면 다시 붙는다
  }, 5000);
  st.pending.set(key, { buttonId: b.id, timer });
}

// 타이머: 누르면 시작, 다시 누르면 일시정지, 또 누르면 이어서. 길게 누르면 완전 정지(처음 시간으로).
const timerLeft = (t) => Math.max(0, Math.ceil((t.paused ? t.left : t.end - Date.now()) / 1000));
const timerLabel = (t) => (t.paused ? "멈춤 " : "") + fmt(timerLeft(t));

function runTimer(b, t) {
  t.iv = setInterval(() => {
    const left = Math.ceil((t.end - Date.now()) / 1000);
    if (left > 0) return view.setLabel(b.id, fmt(left));
    clearInterval(t.iv);
    st.timers.delete(b.id);
    navigator.vibrate?.([200, 100, 200]);
    toast(`${b.label} 타이머가 끝났어요`);
    render();
  }, 250);
}

function toggleTimer(b) {
  const t = st.timers.get(b.id);
  if (!t) {
    const nt = { end: Date.now() + b.action.seconds * 1000, paused: false };
    st.timers.set(b.id, nt);
    runTimer(b, nt);
    if (!store.ui.timerHint) { store.setUi({ timerHint: true }); toast("다시 누르면 멈추고, 길게 누르면 처음으로 돌아가요"); }
  } else if (!t.paused) {
    clearInterval(t.iv);
    t.left = t.end - Date.now();
    t.paused = true;
  } else {
    t.end = Date.now() + t.left;
    t.paused = false;
    runTimer(b, t);
  }
  view.setLabel(b.id, timerLabel(st.timers.get(b.id)));
}

function resetTimer(b) {
  const t = st.timers.get(b.id);
  if (!t) return;
  clearInterval(t.iv);
  st.timers.delete(b.id);
  toast(`${b.label} 타이머를 멈췄어요`);
  render();
  return true;
}

// ---------- 편집 ----------

function saveConfig(c) {
  if (!c || st.conn !== "open") { toast("연결이 끊겨 저장하지 못했어요"); return false; }
  let ok;
  // 설정은 PC 파일에 저장된다: PC가 꺼져 있으면 고친 내용이 다시 켤 때 덮이므로 막는다
  const direct = MODE !== "relay" || blePc();
  if (!direct && !st.pcs.some((p) => p.online)) { toast("PC가 꺼져 있어 저장하지 못했어요. PC에서 PhoneDeck을 켜 주세요"); return false; }
  if (!direct) ok = conn.send({ t: "config:put", data: c });
  else {
    const pcId = directPc();
    const dataJson = JSON.stringify(c);
    const ts = Date.now();
    ok = conn.send({ t: "config:put", dataJson, ts, sig: signConfig(store.secretOf(pcId), pcId, ts, dataJson) });
  }
  if (!ok) { toast("연결이 끊겨 저장하지 못했어요"); return false; }
  st.config = c;
  store.cacheConfig(store.config?.version ?? 0, c);
  render();
  return true;
}

function openEdit(index) {
  if (st.conn !== "open") return toast("연결되면 고칠 수 있어요");
  const pg = page();
  const button = pg.buttons[index];
  openEditor({
    button,
    pcs: st.pcs.map((p) => ({ pcId: p.pcId, name: p.name })),
    onSave: (nb, { makeFolder }) => {
      let c = st.config;
      if (makeFolder) {
        const r = D.addPage(c, st.profileId, { sub: true, name: nb.label });
        c = r.config;
        nb.action.pageId = r.pageId;
      }
      if (saveConfig(D.setButton(c, st.profileId, pg.id, index, nb))) toast(button ? "고쳤어요" : "버튼을 만들었어요");
    },
    onDelete: () => {
      if (saveConfig(D.removeButton(st.config, st.profileId, pg.id, index))) toast("버튼을 지웠어요");
    },
    onOpenFolder: (pageId) => { st.stack.push(st.pageId); st.pageId = pageId; render(); },
    browse: (kind, arg) => browser.request(st.pcId, kind, arg),
  });
}

// ---------- 시트: PC 고르기, 설정 ----------

function pcStatus(p) {
  if (!store.secretOf(p.pcId)) return "다시 연결해야 해요";
  return p.online ? "켜져 있어요" : "꺼져 있어요";
}

/** 블루투스로 바꾸거나(pcId) 인터넷으로 돌아간다(null). 손가락으로 누른 안에서 불러야 기기 목록이 뜬다 */
function useBle(pcId) {
  store.setUi({ ble: pcId ? { pcId, deviceId: store.ui.ble?.pcId === pcId ? store.ui.ble.deviceId : null } : null });
  st.pcs = []; // 새 연결이 PC 목록을 다시 준다
  connect();
  if (pcId && conn.state !== "open") conn.pick();
  render();
}

function pcSheet() {
  // 인터넷이 안 될 때도 블루투스로 바꿀 수 있게, 이 폰이 아는 PC로 줄을 만든다
  const known = (id) => (id && store.secretOf(id) ? id : null);
  const bleTo = known(st.pcId) ?? known(store.lastPc) ?? Object.keys(store.pcs)[0] ?? null;
  if (!st.pcs.length && !(BLE_OK && bleTo)) return MODE === "relay" ? addPcSheet() : null;
  const bleRow = !BLE_OK ? "" : blePc()
    ? `<li><button class="list-row" data-ble-off>${icon("globe")}<span class="txt"><span class="t1">인터넷으로 연결</span><span class="t2">지금은 블루투스로 붙어 있어요</span></span></button></li>`
    : bleTo ? `<li><button class="list-row" data-ble>${icon("bluetooth")}<span class="txt"><span class="t1">블루투스로 연결</span><span class="t2">${esc(pcOf(bleTo)?.name ?? store.pcs[bleTo].name)}에 와이파이 없이 붙어요 (시험 중)</span></span></button></li>` : "";
  sheet(`${head("PC 고르기")}<div class="sheet-body"><ul class="list">${st.pcs.map((p) => `
    <li><button class="list-row" data-pc="${esc(p.pcId)}"><span class="dot${p.online ? " on" : ""}"></span>
      <span class="txt"><span class="t1">${esc(p.name)}</span><span class="t2">${pcStatus(p)}</span></span>
      ${p.pcId === st.pcId ? `<span class="check">${icon("check", 22, "고름")}</span>` : ""}</button></li>`).join("")}
    ${bleRow}</ul>${MODE === "relay" ? `<button class="list-row" data-add style="margin:0 calc(var(--sp-5) * -1);width:calc(100% + var(--sp-5) * 2)">${icon("plus")}<span class="txt"><span class="t1">PC 추가</span></span></button>` : ""}</div>`, {
    onClick: (e, d) => {
      const r = e.target.closest("[data-pc]");
      if (r) { d.close(); return pickPc(r.dataset.pc); }
      if (e.target.closest("[data-ble]")) { d.close(); return useBle(bleTo); }
      if (e.target.closest("[data-ble-off]")) { d.close(); return useBle(null); }
      if (e.target.closest("[data-add]")) { d.close(); addPcSheet(); }
    },
  });
}

function addPcSheet(title = "PC 추가") {
  const d = sheet(`${head(title)}
    <form class="sheet-body" id="add-form" novalidate>
      <ol class="steps" style="margin-bottom:var(--sp-5)"><li>PC에서 PhoneDeck을 켜요</li><li>PC 창에서 폰과 연결하기를 눌러요</li><li>${STANDALONE ? "나온 6자리 번호를 아래에 넣어요. QR을 찍으면 홈 화면 앱이 아니라 사파리에서 열려요" : "QR을 폰 카메라로 찍거나 번호를 넣어요"}</li></ol>
      <div class="field"><label for="add-code">연결 번호</label><input id="add-code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6자리 숫자">
      <p class="field-msg" id="add-msg" role="alert" hidden></p></div>
    </form>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--primary dt-btn--l" type="submit" form="add-form">연결하기</button></div>`);
  $("#add-form", d).onsubmit = async (e) => {
    e.preventDefault();
    const code = $("#add-code", d).value.replace(/\D/g, "");
    const msg = $("#add-msg", d);
    if (code.length !== 6) { msg.textContent = "6자리 숫자를 넣어 주세요"; msg.hidden = false; return; }
    const err = await claim({ code });
    if (err) { msg.textContent = err; msg.hidden = false; return; }
    d.close();
    conn.send(helloMsg());
    render();
  };
}

function settingsSheet() {
  const c = st.config;
  const d = sheet(`${head("설정")}<div class="sheet-body">
    ${c ? `<label class="list-row" style="margin:0 calc(var(--sp-5) * -1);width:calc(100% + var(--sp-5) * 2)">
      <span class="txt"><span class="t1">앞 창 따라 프로필 바꾸기</span><span class="t2">PC에서 엑셀을 켜면 엑셀 버튼으로 바뀌어요</span></span>
      <input type="checkbox" role="switch" id="auto"${c.autoSwitch ? " checked" : ""}></label>` : ""}
    <h3 class="group-title">PC</h3>
    <ul class="list">${st.pcs.map((p) => `<li><button class="list-row" data-pc="${esc(p.pcId)}"><span class="dot${p.online ? " on" : ""}"></span>
      <span class="txt"><span class="t1">${esc(p.name)}</span><span class="t2">${pcStatus(p)}</span></span>${MODE === "relay" ? icon("chevron-right", 20) : ""}</button></li>`).join("")}
      ${MODE === "relay" ? `<li><button class="list-row" data-add>${icon("plus")}<span class="txt"><span class="t1">PC 추가</span></span></button></li>` : ""}</ul>
    ${c ? `<h3 class="group-title">프로필</h3><ul class="list">${c.profiles.map((p) => `<li><button class="list-row" data-profile="${p.id}">
      <span class="txt"><span class="t1">${esc(p.name)}</span><span class="t2">${p.id === c.defaultProfileId ? "기본 프로필" : p.apps.length ? esc(p.apps.join(", ")) : "연결한 프로그램 없음"}</span></span>${icon("chevron-right", 20)}</button></li>`).join("")}
      <li><button class="list-row" data-new-profile>${icon("plus")}<span class="txt"><span class="t1">프로필 추가</span></span></button></li></ul>` : ""}
    <h3 class="group-title">도움말</h3><ul class="list"><li><button class="list-row" data-help>${icon("info")}<span class="txt"><span class="t1">기능 설명</span><span class="t2">버튼 종류마다 무엇을 하는지 봐요</span></span>${icon("chevron-right", 20)}</button></li></ul>
    <h3 class="group-title">이 폰</h3><ul class="list">
      ${"wakeLock" in navigator ? `<li><label class="list-row"><span class="txt"><span class="t1">화면 켜 두기</span><span class="t2">덱을 열어 둔 동안 화면이 꺼지지 않아 연결이 끊기지 않아요</span></span>
      <input type="checkbox" role="switch" id="awake"${awakeOn() ? " checked" : ""}></label></li>` : ""}
      ${STANDALONE ? "" : `<li><button class="list-row" data-install><span class="txt"><span class="t1">홈 화면에 추가</span><span class="t2">아이콘을 눌러 앱처럼 바로 열어요</span></span>${icon("chevron-right", 20)}</button></li>`}
      ${MODE === "relay" ? `<li><button class="list-row" data-recovery><span class="txt"><span class="t1">복구 코드 보기</span><span class="t2">폰을 바꿀 때 버튼과 PC 목록을 되찾아요</span></span>${icon("chevron-right", 20)}</button></li>` : ""}
      <li><button class="list-row" data-forget><span class="txt"><span class="t1" style="color:var(--critical)">이 폰에서 연결 지우기</span></span></button></li></ul>
    ${COPY}
    </div>`, {
    onClick: (e, dd) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.pc && MODE === "relay") { dd.close(); return pcEditSheet(t.dataset.pc); }
      if (t.hasAttribute("data-add")) { dd.close(); return addPcSheet(); }
      if (t.dataset.profile) { dd.close(); return profileSheet(t.dataset.profile); }
      if (t.hasAttribute("data-new-profile")) { dd.close(); return profileSheet(null); }
      if (t.hasAttribute("data-recovery")) { dd.close(); return showRecoveryCode(false); }
      if (t.hasAttribute("data-forget")) { dd.close(); return forgetSheet(); }
      if (t.hasAttribute("data-install")) { dd.close(); return installSheet(); }
      if (t.hasAttribute("data-help")) return helpSheet(null);
    },
  });
  $("#awake", d)?.addEventListener("change", (e) => { store.setUi({ keepAwake: e.target.checked }); keepAwake(); });
  $("#auto", d)?.addEventListener("change", (e) => {
    if (saveConfig(D.setAutoSwitch(st.config, e.target.checked))) autoProfile(true);
    else e.target.checked = !e.target.checked;
  });
}

function pcEditSheet(pcId) {
  const p = pcOf(pcId);
  if (!p) return;
  const d = sheet(`${head(esc(p.name))}
    <form class="sheet-body" id="pc-form" novalidate>
      <div class="field"><label for="pc-new">이름</label><input id="pc-new" maxlength="60" value="${esc(p.name)}" autocomplete="off"></div>
      ${store.secretOf(pcId) ? "" : `<p class="muted small">이 폰은 이 PC와 다시 연결해야 버튼이 동작해요. PC 창에서 폰과 연결하기를 누르고 나온 번호를 설정의 PC 추가에 넣어 주세요.</p>`}
      <button type="button" class="dt-btn dt-btn--ghost" data-remove style="color:var(--critical);padding:0">이 PC 빼기</button>
    </form>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--primary dt-btn--l" type="submit" form="pc-form">이름 바꾸기</button></div>`, {
    onClick: (e, dd) => {
      if (!e.target.closest("[data-remove]")) return;
      dd.close();
      confirmSheet({
        title: `${josa(p.name, "을/를")} 뺄까요?`,
        body: "이 PC는 더 이상 폰의 신호를 받지 않아요. 다시 쓰려면 PC 창에서 새로 연결해요.",
        action: "PC 빼기",
        run: () => {
          if (!conn.send({ t: "pc:remove", pcId })) return toast("연결이 끊겨 빼지 못했어요");
          store.removePc(pcId);
          if (st.pcId === pcId) st.pcId = null;
          toast("PC를 뺐어요");
        },
      });
    },
  });
  $("#pc-form", d).onsubmit = (e) => {
    e.preventDefault();
    const name = $("#pc-new", d).value.trim();
    if (!name) return;
    if (conn.send({ t: "pc:rename", pcId, name })) { d.close(); toast("이름을 바꿨어요"); }
    else toast("연결이 끊겨 바꾸지 못했어요");
  };
}

function profileSheet(id) {
  const p = id && D.getProfile(st.config, id);
  const isDefault = id === st.config.defaultProfileId;
  const d = sheet(`${head(p ? "프로필 고치기" : "새 프로필")}
    <form class="sheet-body" id="pf-form" novalidate>
      <div class="field"><label for="pf-name">이름</label><input id="pf-name" maxlength="30" value="${esc(p?.name ?? "")}" placeholder="예: 크롬" autocomplete="off"></div>
      ${isDefault ? `<p class="muted small">기본 프로필은 맞는 프로필이 없는 프로그램에서 보여요.</p>` : `
      <div class="field"><label for="pf-apps">연결할 프로그램</label><input id="pf-apps" value="${esc(p?.apps.join(", ") ?? "")}" placeholder="예: chrome.exe" autocomplete="off" spellcheck="false">
      ${pcOf(st.pcId)?.app ? `<button type="button" class="dt-btn dt-btn--weak dt-btn--m" data-use-app>${icon("app-window", 18)}지금 PC 앞 창 넣기: ${esc(pcOf(st.pcId).app)}</button>` : ""}
      <p class="hint">PC에서 이 프로그램이 앞에 오면 버튼이 이 프로필로 바뀌어요. 여러 개는 쉼표로 나눠요. 연결할 프로그램을 PC에서 앞에 띄워 두고 위 버튼을 누르면 쉬워요.</p></div>`}
      ${p && !isDefault ? `<button type="button" class="dt-btn dt-btn--ghost" data-del style="color:var(--critical);padding:0">이 프로필 지우기</button>` : ""}
      <p class="field-msg" id="pf-msg" role="alert" hidden></p>
    </form>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--primary dt-btn--l" type="submit" form="pf-form">${p ? "저장하기" : "만들기"}</button></div>`, {
    onClick: (e, dd) => {
      if (e.target.closest("[data-use-app]")) {
        const inp = $("#pf-apps", dd);
        const app = pcOf(st.pcId)?.app;
        const list = inp.value.split(",").map((x) => x.trim()).filter(Boolean);
        if (app && !list.some((x) => x.toLowerCase() === app.toLowerCase())) list.push(app);
        inp.value = list.join(", ");
        if (!$("#pf-name", dd).value.trim() && app) $("#pf-name", dd).value = app.replace(/\.exe$/i, "");
        return;
      }
      if (!e.target.closest("[data-del]")) return;
      dd.close();
      confirmSheet({
        title: `${p.name} 프로필을 지울까요?`, body: "이 프로필의 버튼도 모두 지워져요.", action: "프로필 지우기",
        run: () => { if (saveConfig(D.removeProfile(st.config, id))) { autoProfile(true); toast("프로필을 지웠어요"); } },
      });
    },
  });
  $("#pf-form", d).onsubmit = (e) => {
    e.preventDefault();
    const name = $("#pf-name", d).value.trim();
    const apps = ($("#pf-apps", d)?.value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!name) { const m = $("#pf-msg", d); m.textContent = "이름을 적어 주세요"; m.hidden = false; return; }
    let c;
    if (p) c = D.updateProfile(st.config, id, isDefault ? { name } : { name, apps });
    else {
      const r = D.addProfile(st.config, name, apps);
      c = r.config;
      st.profileId = r.profileId;
      st.pageId = null;
    }
    if (saveConfig(c)) d.close();
  };
}

function confirmSheet({ title, body, action, run }) {
  sheet(`${head(esc(title))}<div class="sheet-body"><p class="muted" style="margin:0">${esc(body)}</p></div>
    <div class="sheet-foot"><button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button>
    <button class="dt-btn dt-btn--critical dt-btn--l" data-run>${esc(action)}</button></div>`, {
    onClick: (e, d) => { if (e.target.closest("[data-run]")) { d.close(); run(); } },
  });
}

function forgetSheet() {
  confirmSheet({
    title: "이 폰에서 연결을 지울까요?",
    body: MODE === "relay" ? "PC와 버튼은 그대로 남아요. 복구 코드를 적어 두지 않았다면 이 폰으로 다시 들어올 수 없어요." : "이 PC와의 연결만 지워요. PC 창의 QR을 다시 찍으면 돌아와요.",
    action: "연결 지우기",
    run: () => { conn?.stop(); store.reset(); location.reload(); },
  });
}

// ---------- 홈 화면에 추가 ----------

function installSheet() {
  // 아이폰 홈 화면 앱은 사파리와 저장소가 따로라서, 지금 주소 # 뒤에 연결 정보를 담아 둔다(서버로 가지 않음)
  history.replaceState(null, "", location.pathname + location.search + "#r=" + store.exportCreds());
  const name = $('meta[name="apple-mobile-web-app-title"]')?.content || "덱";
  let body, foot;
  if (installPrompt) {
    body = `<p class="muted" style="margin:0">홈 화면에 ${esc(name)} 아이콘을 만들어요. 아이콘을 누르면 주소창 없이 바로 버튼 화면이 열려요.</p>`;
    foot = `<button class="dt-btn dt-btn--weak dt-btn--l" data-close>닫기</button><button class="dt-btn dt-btn--primary dt-btn--l" data-prompt>홈 화면에 추가하기</button>`;
  } else if (IOS) {
    body = `<ol class="steps">
      <li><span>사파리의 공유 버튼 ${icon("share", 18)}을 눌러요. 안 보이면 아래쪽 점 세 개 버튼을 먼저 눌러요.</span></li>
      <li>목록을 올려 홈 화면에 추가를 눌러요</li>
      <li>이름이 ${esc(name)}인지 보고 추가를 눌러요</li>
    </ol>
    <p class="muted small" style="margin:var(--sp-5) 0 0">홈 화면 아이콘으로 열어도 지금 연결이 그대로 이어져요. 추가할 때까지 이 페이지 주소를 다른 사람에게 보내지 마세요. 연결 정보가 들어 있어요.</p>`;
    foot = `<button class="dt-btn dt-btn--weak dt-btn--l dt-btn--block" data-close>알겠어요</button>`;
  } else {
    body = `<ol class="steps">
      <li>브라우저 오른쪽 위 메뉴 버튼을 눌러요</li>
      <li>홈 화면에 추가 또는 앱 설치를 눌러요</li>
      <li>추가를 눌러요</li>
    </ol>`;
    foot = `<button class="dt-btn dt-btn--weak dt-btn--l dt-btn--block" data-close>알겠어요</button>`;
  }
  const d = sheet(`${head("홈 화면에 추가")}<div class="sheet-body">${body}</div><div class="sheet-foot">${foot}</div>`, {
    onClick: async (e, dd) => {
      if (!e.target.closest("[data-prompt]") || !installPrompt) return;
      const p = installPrompt;
      installPrompt = null;
      dd.close();
      p.prompt();
      const r = await p.userChoice.catch(() => null);
      if (r?.outcome === "accepted") { store.setUi({ hideInstall: true }); toast("홈 화면에 추가했어요"); }
      render();
    },
  });
  // 안드로이드는 저장소를 같이 써서 주소에 담아 둘 필요가 없다
  if (!IOS) d.addEventListener("close", () => history.replaceState(null, "", location.pathname + location.search));
}

boot();
