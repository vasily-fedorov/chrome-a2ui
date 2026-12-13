import { isFresh, type OriginConfig, type ProbeMemo, type ProbeResult } from "./storage";
import type { AgentCard, Protocol } from "./transport/types";

export const A2UI_ROOT_KEYS = [
  "surfaceUpdate",
  "beginRendering",
  "dataModelUpdate",
  "createSurface",
  "updateComponents",
  "updateDataModel",
  "deleteSurface",
] as const;

export const AGENT_CARD_PATHS = ["/.well-known/agent-card.json", "/.well-known/agent.json"] as const;

const CARD_TIMEOUT_MS = 3_000;

export interface DetectInput {
  origin: string;
  href: string;
  contentType: string;
  saved?: OriginConfig;
  memo?: ProbeMemo;
  fetchImpl: typeof fetch;
  headers?: Record<string, string>;
  now?: number;
}

export interface DetectResult {
  mount: boolean;
  protocol: Protocol;
  reason: ProbeResult;
  card?: AgentCard;
  agentCardUrl?: string;
  needsAuth: boolean;
}

export function isAgentCard(value: unknown): value is AgentCard {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const card = value as Record<string, unknown>;
  if (typeof card.name !== "string") return false;
  return typeof card.url === "string" || (!!card.capabilities && typeof card.capabilities === "object");
}

export function isA2uiDocument(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return A2UI_ROOT_KEYS.some((key) => key in (value as Record<string, unknown>));
}

function idle(reason: ProbeResult): DetectResult {
  return { mount: false, protocol: "ag-ui", reason, needsAuth: false };
}

function fromMemo(reason: ProbeResult): DetectResult {
  if (reason === "a2a" || reason === "json-card") {
    return { mount: true, protocol: "a2a", reason, needsAuth: false };
  }
  if (reason === "auth") {
    return { mount: true, protocol: "a2a", reason: "auth", needsAuth: true };
  }
  if (reason === "json-a2ui") {
    return { mount: true, protocol: "ag-ui", reason: "json-a2ui", needsAuth: false };
  }
  return idle("none");
}

async function readJson(response: Response): Promise<unknown> {
  const type = response.headers.get("Content-Type") ?? "";
  if (!type.includes("json")) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

type CardProbe =
  | { kind: "card"; card: AgentCard; url: string }
  | { kind: "auth" }
  | { kind: "none" };

async function probeCard(
  origin: string,
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
): Promise<CardProbe> {
  for (const path of AGENT_CARD_PATHS) {
    const url = `${origin}${path}`;
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        credentials: "omit",
        headers: { Accept: "application/json", ...headers },
        signal: AbortSignal.timeout(CARD_TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) return { kind: "auth" };
      if (!response.ok) continue;
      const body = await readJson(response);
      if (isAgentCard(body)) return { kind: "card", card: body, url };
    } catch {
      continue;
    }
  }
  return { kind: "none" };
}

export interface CardLookup {
  card?: AgentCard;
  authRequired: boolean;
}

export async function lookupAgentCard(input: {
  origin: string;
  href: string;
  fetchImpl: typeof fetch;
  headers?: Record<string, string>;
}): Promise<CardLookup> {
  const probed = await probeCard(input.origin, input.fetchImpl, input.headers ?? {});
  if (probed.kind === "card") return { card: probed.card, authRequired: false };
  if (probed.kind === "auth") return { authRequired: true };

  try {
    const response = await input.fetchImpl(input.href, {
      method: "GET",
      credentials: "omit",
      headers: { Accept: "application/json", ...(input.headers ?? {}) },
      signal: AbortSignal.timeout(CARD_TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) return { authRequired: true };
    const body = await readJson(response);
    return { card: isAgentCard(body) ? body : undefined, authRequired: false };
  } catch {
    return { authRequired: false };
  }
}

export async function detect(input: DetectInput): Promise<DetectResult> {
  if (input.saved) {
    return {
      mount: true,
      protocol: input.saved.protocol,
      reason: "a2a",
      agentCardUrl: input.saved.agentCardUrl,
      needsAuth: false,
    };
  }

  if (isFresh(input.memo, input.now ?? Date.now())) {
    return fromMemo(input.memo!.result);
  }

  const probed = await probeCard(input.origin, input.fetchImpl, input.headers ?? {});

  if (probed.kind === "card") {
    return {
      mount: true,
      protocol: "a2a",
      reason: "a2a",
      card: probed.card,
      agentCardUrl: probed.url,
      needsAuth: false,
    };
  }

  if (probed.kind === "auth") {
    return {
      mount: true,
      protocol: "a2a",
      reason: "auth",
      agentCardUrl: `${input.origin}${AGENT_CARD_PATHS[0]}`,
      needsAuth: true,
    };
  }

  if (input.contentType.includes("json")) {
    try {
      const response = await input.fetchImpl(input.href, {
        method: "GET",
        credentials: "omit",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(CARD_TIMEOUT_MS),
      });
      const body = await readJson(response);
      if (isA2uiDocument(body)) return { mount: true, protocol: "ag-ui", reason: "json-a2ui", needsAuth: false };
      if (isAgentCard(body)) {
        return {
          mount: true,
          protocol: "a2a",
          reason: "json-card",
          card: body,
          agentCardUrl: input.href,
          needsAuth: false,
        };
      }
    } catch {
      return idle("none");
    }
  }

  return idle("none");
}
