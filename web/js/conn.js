// © 2026 김용현
// 웹소켓 하나를 붙잡고 끊기면 1, 2, 4초 ... 30초 간격으로 다시 붙는다.
// url()은 붙을 때마다 다시 부른다(직접 연결은 시각을 담아 서명하므로).
export class Conn {
  constructor({ url, onMessage, onState, WS = globalThis.WebSocket, setTimer = setTimeout, clearTimer = clearTimeout }) {
    Object.assign(this, { url, onMessage, onState, WS, setTimer, clearTimer });
    this.ws = null;
    this.delay = 1000;
    this.timer = null;
    this.stopped = true;
    this.state = "idle";
  }

  setState(st) {
    if (this.state === st) return;
    this.state = st;
    this.onState?.(st);
  }

  start() {
    this.stopped = false;
    if (!this.ws) this.open();
  }

  stop() {
    this.stopped = true;
    this.clearTimer(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) try { ws.close(1000); } catch {}
    this.setState("idle");
  }

  /** 화면이 다시 보일 때: 끊겨 있으면 기다리지 않고 바로 */
  wake() {
    if (this.stopped || this.state === "open") return;
    this.clearTimer(this.timer);
    this.timer = null;
    this.delay = 1000;
    if (!this.ws) this.open();
  }

  open() {
    let ws;
    try { ws = new this.WS(this.url()); } catch { this.retry(); return; }
    this.ws = ws;
    this.setState("connecting");
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.delay = 1000;
      this.setState("open");
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m && typeof m === "object") this.onMessage?.(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.retry();
    };
    ws.onerror = () => {};
  }

  retry() {
    if (this.stopped) return;
    this.setState("waiting");
    this.timer = this.setTimer(() => { this.timer = null; this.open(); }, this.delay);
    this.delay = Math.min(this.delay * 2, 30000);
  }

  /** 보냈으면 true. 끊긴 동안 누른 것은 쌓지 않고 버린다 */
  send(obj) {
    if (this.state !== "open" || !this.ws) return false;
    try { this.ws.send(JSON.stringify(obj)); return true; } catch { return false; }
  }
}
