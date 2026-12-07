// © 2026 김용현
// PC 파일 목록과 아이콘을 묻는 요청. 폰(중계, 직접)과 PC 창이 같이 쓴다.
import { signBrowse } from "../protocol/sign.js";

export function createBrowse({ send, secretOf, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (t) => clearTimeout(t) }) {
  const waiting = new Map();
  let n = 0;
  return {
    /** kind "list" | "icon". 답(browse:result)을 돌려준다 */
    request(pcId, kind, arg) {
      const secret = secretOf(pcId);
      if (!secret) return Promise.reject(new Error("no_secret"));
      const rid = `r${Date.now().toString(36)}${n++}`;
      const ts = Date.now();
      return new Promise((resolve, reject) => {
        if (!send({ t: "browse", pcId, kind, arg, ts, rid, sig: signBrowse(secret, pcId, ts, kind, arg) })) return reject(new Error("offline"));
        const timer = setTimer(() => { waiting.delete(rid); reject(new Error("no_answer")); }, 12000);
        waiting.set(rid, { resolve, timer });
      });
    },
    /** 받은 메시지가 browse 답이면 처리하고 true */
    handle(m) {
      if (m?.t !== "browse:result") return false;
      const w = waiting.get(m.rid);
      if (w) { clearTimer(w.timer); waiting.delete(m.rid); w.resolve(m); }
      return true;
    },
  };
}

const IMG_RE = /^img:data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const isImgIcon = (s) => typeof s === "string" && s.length <= 60000 && IMG_RE.test(s);

/** 사진 파일을 버튼 아이콘(96px 정사각형, 가운데 자르기) data URL로 */
/** 웹사이트 SVG 아이콘(data URL)을 PNG 버튼 아이콘으로. 실패하면 null */
export async function svgToIcon(dataUrl, size = 96) {
  const img = new Image();
  img.src = dataUrl;
  try { await img.decode(); } catch { return null; }
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const w = img.naturalWidth || size, h = img.naturalHeight || size;
  const k = Math.min(size / w, size / h);
  c.getContext("2d").drawImage(img, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k);
  try { return "img:" + c.toDataURL("image/png"); } catch { return null; }
}

export async function photoToIcon(file, size = 96) {
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const s = Math.min(bmp.width, bmp.height);
  g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  bmp.close?.();
  let url = c.toDataURL("image/webp", 0.85);
  if (!url.startsWith("data:image/webp")) {
    url = c.toDataURL("image/png");
    if (url.length > 24000) url = c.toDataURL("image/jpeg", 0.85);
  }
  return "img:" + url;
}
