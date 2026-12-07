import type { Pairing } from "./pairing";
import type { UserRoom } from "./room";

export interface Env {
  ROOM: DurableObjectNamespace<UserRoom>;
  PAIRING: DurableObjectNamespace<Pairing>;
}

export type Attachment = { role: "phone" } | { role: "pc"; pcId: string; app: string };
