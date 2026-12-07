import { DurableObject } from "cloudflare:workers";
import type { Env } from "./types";

export class Pairing extends DurableObject<Env> {}
