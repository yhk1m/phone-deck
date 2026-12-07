// © 2026 김용현
import { hmacSha256, sha256, b64urlEncode, b64urlDecode, utf8 } from "./hmac.js";

function mac(secret, text) {
  return b64urlEncode(hmacSha256(b64urlDecode(secret), utf8(text)));
}

function hex(bytes) {
  return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function signPress(secret, { pcId, seq, ts, buttonId }) {
  return mac(secret, `press|${pcId}|${seq}|${ts}|${buttonId}`);
}

export function signHello(secret, pcId, ts) {
  return mac(secret, `hello|${pcId}|${ts}`);
}

export function signConfig(secret, pcId, ts, dataJson) {
  return mac(secret, `config|${pcId}|${ts}|${hex(sha256(utf8(dataJson)))}`);
}

/** PC 파일 목록(kind "list")이나 아이콘(kind "icon") 요청. 읽기만 하는 요청이라 시각만 본다 */
export function signBrowse(secret, pcId, ts, kind, arg) {
  return mac(secret, `browse|${pcId}|${ts}|${kind}|${arg}`);
}

export function newSecret() {
  return b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
}
