declare namespace Cloudflare {
  interface Env {
    ROOM: DurableObjectNamespace<import("../src/room").UserRoom>;
    PAIRING: DurableObjectNamespace<import("../src/pairing").Pairing>;
  }
}
