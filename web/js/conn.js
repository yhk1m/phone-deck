// © 2026 김용현
// 웹소켓 하나를 붙잡고 끊기면 1, 2, 4초 ... 30초 간격으로 다시 붙는다.
// url()은 붙을 때마다 다시 부른다(직접 연결은 시각을 담아 서명하므로).
export class Conn {
  constructor({ url, onMessage, onState, WS = globalThis.WebSocket, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (t) => clearTimeout(t) }) {
    Object.assign(this, { url, onMessage, onState, WS, setTimer, clearTimer });
    this.ws = null;
    this.delay = 1000;
    this.timer = null;
    this.stopped = true;
    this.state = "idle";
    this.lastIn = 0;
    this.probeTimer = null;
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

  /** 끊겨 있으면 기다리지 않고 바로 새로 붙는다 (붙는 중에 멈춰 버린 소켓도 버린다) */
  wake() {
    if (this.stopped || this.state === "open") return;
    this.reconnect();
  }

  /**
   * 살아 있는지 확인한다. 폰을 잠갔다 켜면 소켓이 "열림"인 채로 죽어 있을 수 있어서,
   * probe를 보내고 ms 안에 아무 답이 없으면 버리고 새로 붙는다.
   */
  check(probe, ms = 3000) {
    if (this.stopped) return;
    if (this.state !== "open" || !this.ws) return this.wake();
    const sent = Date.now();
    if (!this.send(probe)) return this.reconnect();
    this.clearTimer(this.probeTimer);
    this.probeTimer = this.setTimer(() => {
      this.probeTimer = null;
      if (!this.stopped && this.lastIn < sent) this.reconnect();
    }, ms);
  }

  reconnect() {
    if (this.stopped) return;
    this.clearTimer(this.timer);
    this.timer = null;
    this.delay = 1000;
    const ws = this.ws;
    this.ws = null;
    if (ws) try { ws.close(); } catch {}
    this.open();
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
      this.lastIn = Date.now();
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
