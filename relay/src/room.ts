import { DurableObject } from "cloudflare:workers";
import type { Env } from "./types";

export class UserRoom extends DurableObject<Env> {}
