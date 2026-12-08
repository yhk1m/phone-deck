// © 2026 김용현
// 폰에 남기는 것. 연결 방식(주소)마다 저장소가 따로라서, 직접 연결 페이지는 그 PC 하나만 안다.
const KEY = "phone-deck.v1";
const B64 = /^[A-Za-z0-9_-]+$/;

const b64e = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64d = (str) => new TextDecoder().decode(Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

const blank = () => ({ user: null, pcs: {}, seq: {}, lastPc: null, config: null, ui: {} });

export function createStore(ls = globalThis.localStorage) {
  let s;
  try { s = { ...blank(), ...JSON.parse(ls.getItem(KEY) || "{}") }; } catch { s = blank(); }
  const save = () => { try { ls.setItem(KEY, JSON.stringify(s)); } catch {} };

  return {
    get user() { return s.user; },
    get pcs() { return s.pcs; },
    get lastPc() { return s.lastPc; },
    get config() { return s.config; },
    get ui() { return s.ui; },
    setUser(userId, userKey) { s.user = { userId, userKey }; save(); },
    addPc(pcId, secret, name) { s.pcs[pcId] = { secret, name: name || "PC" }; save(); },
    removePc(pcId) { delete s.pcs[pcId]; delete s.seq[pcId]; if (s.lastPc === pcId) s.lastPc = null; save(); },
    secretOf(pcId) { return s.pcs[pcId]?.secret ?? null; },
    nextSeq(pcId) { s.seq[pcId] = (s.seq[pcId] || 0) + 1; save(); return s.seq[pcId]; },
    setLastPc(pcId) { s.lastPc = pcId; save(); },
    cacheConfig(version, data, hash) { s.config = { version, data, hash }; save(); },
    setUi(patch) { s.ui = { ...s.ui, ...patch }; save(); },
    /** 다른 폰에서 방을 되찾는 코드 */
    recoveryCode() { return s.user ? `${s.user.userId}.${s.user.userKey}` : null; },
    applyRecovery(code) {
      const [userId, userKey, extra] = String(code).trim().split(".");
      if (extra !== undefined || !userId || !userKey || !B64.test(userId) || !B64.test(userKey) || userKey.length < 20) return false;
      s = { ...blank(), user: { userId, userKey } };
      save();
      return true;
    },
    reset() { s = blank(); save(); },
    /** 홈 화면 앱으로 옮길 연결 정보 (아이폰 홈 화면 앱은 사파리와 저장소가 따로라서 주소 # 뒤에 담아 넘긴다) */
    exportCreds() {
      const pcs = Object.fromEntries(Object.entries(s.pcs).map(([id, p]) => [id, [p.secret, p.name]]));
      return b64e(JSON.stringify({ v: 1, u: s.user ? [s.user.userId, s.user.userKey] : null, p: pcs, l: s.lastPc }));
    },
    /** 이미 연결 정보가 있으면 건드리지 않는다. 받아 왔으면 true */
    importCreds(code) {
      if (s.user || Object.keys(s.pcs).length) return false;
      let o;
      try { o = JSON.parse(b64d(code)); } catch { return false; }
      if (!o || o.v !== 1 || typeof o.p !== "object") return false;
      if (Array.isArray(o.u) && o.u.every((x) => typeof x === "string" && B64.test(x))) s.user = { userId: o.u[0], userKey: o.u[1] };
      for (const [id, v] of Object.entries(o.p)) {
        if (Array.isArray(v) && typeof v[0] === "string") s.pcs[id] = { secret: v[0], name: String(v[1] ?? "PC").slice(0, 60) };
      }
      if (typeof o.l === "string") s.lastPc = o.l;
      save();
      return !!(s.user || Object.keys(s.pcs).length);
    },
  };
}
