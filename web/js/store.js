// © 2026 김용현
// 폰에 남기는 것. 연결 방식(주소)마다 저장소가 따로라서, 직접 연결 페이지는 그 PC 하나만 안다.
const KEY = "phone-deck.v1";
const B64 = /^[A-Za-z0-9_-]+$/;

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
    cacheConfig(version, data) { s.config = { version, data }; save(); },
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
  };
}
