// © 2026 김용현
// 블루투스(Web Bluetooth)로 PC 하나에 붙는다. conn.js의 Conn과 같은 모양이라 app.js가 바꿔 끼운다.
// 상태: idle, connecting, open, waiting(끊겨서 다시 붙는 중), need-tap(손가락으로 눌러야 기기를 고를 수 있음), denied(PC가 거절)
import { split, createAssembler } from "./bleframe.js";

export const SERVICE = "6a1f0001-7c2b-4d8e-9a51-70686f6e6564";
const RX = "6a1f0002-7c2b-4d8e-9a51-70686f6e6564";
const TX = "6a1f0003-7c2b-4d8e-9a51-70686f6e6564";

export const bleSupported = () => typeof navigator !== "undefined" && !!navigator.bluetooth;

export class BleConn {
  /**
   * auth(): 붙을 때마다 부르는 서명 메시지 {t:"auth", pc, ts, sig}
   * deviceId: 지난번에 고른 기기, onDevice(id): 새로 고른 기기를 저장하게 알려 준다
   */
  constructor({ auth, deviceId = null, onDevice, onMessage, onState }) {
    Object.assign(this, { auth, deviceId, onDevice, onMessage, onState });
    this.device = null;
    this.rx = null;
    this.state = "idle";
    this.stopped = true;
    this.delay = 1000;
    this.timer = null;
    this.chunk = 180;
    this.queue = Promise.resolve();
    this.lastIn = 0;
    this.probeTimer = null;
    this.gen = 0;
    this.onGone = () => { if (!this.stopped) this.retry(); };
  }

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.onState?.(s);
  }

  start() {
    this.stopped = false;
    this.open();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.probeTimer);
    this.gen++;
    try { this.device?.gatt?.disconnect(); } catch {}
    this.setState("idle");
  }

  /** 손가락으로 누른 뒤에만 부른다: 크롬이 근처 기기 목록을 띄운다 */
  async pick() {
    let d;
    try {
      d = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    } catch {
      return false; // 목록을 닫았거나 블루투스가 꺼져 있음
    }
    this.useDevice(d);
    this.stopped = false;
    this.delay = 1000;
    this.open();
    return true;
  }

  useDevice(d) {
    if (this.device === d) return;
    this.device?.removeEventListener("gattserverdisconnected", this.onGone);
    this.device = d;
    d.addEventListener("gattserverdisconnected", this.onGone);
    if (d.id !== this.deviceId) { this.deviceId = d.id; this.onDevice?.(d.id); }
  }

  /** 지난번에 고른 기기를 다시 찾는다 (크롬이 허락하는 경우만) */
  async known() {
    if (this.device) return this.device;
    if (!this.deviceId || !navigator.bluetooth?.getDevices) return null;
    try {
      const list = await navigator.bluetooth.getDevices();
      const d = list.find((x) => x.id === this.deviceId);
      if (d) this.useDevice(d);
      return d ?? null;
    } catch { return null; }
  }

  async open() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    const gen = ++this.gen;
    this.setState("connecting");
    const d = await this.known();
    if (gen !== this.gen) return;
    if (!d) return this.setState("need-tap");
    try {
      const server = d.gatt.connected ? d.gatt : await d.gatt.connect();
      const svc = await server.getPrimaryService(SERVICE);
      const rx = await svc.getCharacteristic(RX);
      const tx = await svc.getCharacteristic(TX);
      if (gen !== this.gen) return;
      const asm = createAssembler();
      let authed = false;
      tx.addEventListener("characteristicvaluechanged", (e) => {
        if (gen !== this.gen) return;
        const text = asm.push(e.target.value);
        if (text == null) return;
        this.lastIn = Date.now();
        let m;
        try { m = JSON.parse(text); } catch { return; }
        if (!m || typeof m !== "object") return;
        if (!authed) {
          if (m.t === "auth:ok") { authed = true; this.delay = 1000; this.setState("open"); }
          else if (m.t === "auth:fail") { this.stopped = true; this.setState("denied"); }
          return;
        }
        this.onMessage?.(m);
      });
      await tx.startNotifications();
      this.rx = rx;
      this.queue = Promise.resolve();
      this.write(JSON.stringify(this.auth()));
    } catch {
      if (gen !== this.gen) return;
      this.retry();
    }
  }

  retry() {
    if (this.stopped) return;
    this.rx = null;
    this.gen++;
    this.setState("waiting");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.open(), this.delay);
    this.delay = Math.min(this.delay * 2, 30000);
  }

  wake() {
    if (this.stopped || this.state === "open" || this.state === "connecting") return;
    if (this.state === "need-tap" || this.state === "denied") return;
    this.delay = 1000;
    this.open();
  }

  check(probe, ms = 5000) {
    if (this.stopped) return;
    if (this.state !== "open") return this.wake();
    const sent = Date.now();
    if (!this.send(probe)) return this.retry();
    clearTimeout(this.probeTimer);
    this.probeTimer = setTimeout(() => { if (!this.stopped && this.lastIn < sent) this.retry(); }, ms);
  }

  /** 조각을 하나씩 차례로 쓴다. 처음 실패하면 기본 크기(20바이트)로 낮춰 다시 쓴다 */
  write(text) {
    const rx = this.rx;
    const gen = this.gen;
    this.queue = this.queue.then(async () => {
      if (gen !== this.gen) return;
      let parts = split(text, this.chunk);
      for (let i = 0; i < parts.length; i++) {
        try {
          await rx.writeValueWithResponse(parts[i]);
        } catch (e) {
          if (this.chunk > 20 && i === 0) { this.chunk = 20; parts = split(text, 20); i = -1; continue; }
          throw e;
        }
      }
    }).catch(() => { if (gen === this.gen) this.retry(); });
  }

  /** 보냈으면 true (끊긴 동안 누른 것은 쌓지 않는다) */
  send(obj) {
    if (this.state !== "open" || !this.rx) return false;
    this.write(JSON.stringify(obj));
    return true;
  }
}
