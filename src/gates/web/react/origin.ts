import type { OriginDTO } from "../../../pacts/library";

/** The name a node shows. A reference without its original has none. */
export const originName = (origin: OriginDTO | null) =>
  origin ? origin.node.name || "Untitled" : "Missing node";
