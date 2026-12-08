// © 2026 김용현
// 블루투스는 한 번에 보내는 양이 작아서 메시지를 조각으로 나눈다 (PC의 BleFrame.cs와 같은 형식).
// 조각 첫 바이트가 1이면 더 있고 0이면 마지막, 나머지는 UTF-8 바이트.

/** 조각 하나에 머리 1바이트를 포함해 size바이트까지 */
export function split(text, size) {
  const body = new TextEncoder().encode(text);
  const n = Math.max(1, size - 1);
  const out = [];
  let i = 0;
  do {
    const len = Math.min(n, body.length - i);
    const c = new Uint8Array(len + 1);
    c[0] = i + len < body.length ? 1 : 0;
    c.set(body.subarray(i, i + len), 1);
    out.push(c);
    i += len;
  } while (i < body.length);
  return out;
}

/** 조각을 이어 붙여 메시지 하나를 돌려준다. 너무 길면 그 메시지는 버린다 */
export function createAssembler(max = 1_000_000) {
  let parts = [];
  let size = 0;
  let over = false;
  return {
    push(chunk) {
      const c = chunk instanceof DataView ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength) : chunk;
      if (!c.length) return null;
      if (!over) {
        parts.push(c.slice(1));
        size += c.length - 1;
        if (size > max) { over = true; parts = []; }
      }
      if (c[0] !== 0) return null;
      let text = null;
      if (!over) {
        const all = new Uint8Array(size);
        let o = 0;
        for (const p of parts) { all.set(p, o); o += p.length; }
        text = new TextDecoder().decode(all);
      }
      parts = []; size = 0; over = false;
      return text;
    },
  };
}
