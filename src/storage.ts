import type { ChatMessage, Protocol } from "./transport/types";

export interface AuthConfig {
  type: "none" | "bearer" | "apiKey";
  token?: string;
}

export interface OriginConfig {
  protocol: Protocol;
  auth: AuthConfig;
  force: boolean;
  agentCardUrl?: string;
  endpoint?: string;
  /**
   * AG-UI thread of the dialog, kept per origin so a reload continues the
   * session the server already holds instead of starting a new one.
   */
  threadId?: string;
  updatedAt: number;
}

export type ProbeResult = "a2a" | "auth" | "none" | "json-a2ui" | "json-card";

export interface ProbeMemo {
  result: ProbeResult;
  at: number;
}

export interface StorageAreaLike {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export const PROBE_TTL_MS = 5 * 60 * 1000;

export const HISTORY_LIMIT = 40;

export function originKey(origin: string): string {
  return `a2ui.origin.${origin}`;
}

/** Ключ истории диалога AG-UI по origin. */
export function historyKey(origin: string): string {
  return `a2ui.history.${origin}`;
}

export function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as ChatMessage;
  return (
    typeof message.id === "string" &&
    message.id.length > 0 &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string"
  );
}

/**
 * История диалога AG-UI по origin: в AG-UI её держит клиент, поэтому без неё
 * перезагрузка оставила бы threadId без реплик.
 */
export async function readHistory(
  origin: string,
  area: StorageAreaLike = localArea(),
): Promise<ChatMessage[]> {
  const key = historyKey(origin);
  const found = await area.get(key);
  const value = found[key];
  return Array.isArray(value) ? value.filter(isChatMessage).slice(-HISTORY_LIMIT) : [];
}

export async function writeHistory(
  origin: string,
  messages: ChatMessage[],
  area: StorageAreaLike = localArea(),
): Promise<void> {
  await area.set({ [historyKey(origin)]: messages.filter(isChatMessage).slice(-HISTORY_LIMIT) });
}

export function probeKey(origin: string): string {
  return `a2ui.probe.${origin}`;
}

function localArea(): StorageAreaLike {
  return chrome.storage.local as unknown as StorageAreaLike;
}

function sessionArea(): StorageAreaLike {
  return chrome.storage.session as unknown as StorageAreaLike;
}

function isAuthConfig(value: unknown): value is AuthConfig {
  if (!value || typeof value !== "object") return false;
  const type = (value as AuthConfig).type;
  return type === "none" || type === "bearer" || type === "apiKey";
}

export function isOriginConfig(value: unknown): value is OriginConfig {
  if (!value || typeof value !== "object") return false;
  const cfg = value as OriginConfig;
  return (
    (cfg.protocol === "a2a" || cfg.protocol === "ag-ui") &&
    isAuthConfig(cfg.auth) &&
    typeof cfg.force === "boolean" &&
    (cfg.endpoint === undefined || typeof cfg.endpoint === "string") &&
    (cfg.threadId === undefined || (typeof cfg.threadId === "string" && cfg.threadId.length > 0)) &&
    typeof cfg.updatedAt === "number"
  );
}

export async function readConfig(
  origin: string,
  area: StorageAreaLike = localArea(),
): Promise<OriginConfig | undefined> {
  const key = originKey(origin);
  const found = await area.get(key);
  const value = found[key];
  return isOriginConfig(value) ? value : undefined;
}

export async function writeConfig(
  origin: string,
  config: OriginConfig,
  area: StorageAreaLike = localArea(),
): Promise<void> {
  await area.set({ [originKey(origin)]: config });
}

export function authHeaders(auth: AuthConfig): Record<string, string> {
  if (!auth.token) return {};
  if (auth.type === "bearer") return { Authorization: `Bearer ${auth.token}` };
  if (auth.type === "apiKey") return { "X-API-Key": auth.token };
  return {};
}

export async function readProbe(
  origin: string,
  area: StorageAreaLike = sessionArea(),
): Promise<ProbeMemo | undefined> {
  const key = probeKey(origin);
  const found = await area.get(key);
  const value = found[key] as ProbeMemo | undefined;
  if (!value || typeof value.at !== "number" || typeof value.result !== "string") return undefined;
  return value;
}

export async function writeProbe(
  origin: string,
  result: ProbeResult,
  area: StorageAreaLike = sessionArea(),
  now: number = Date.now(),
): Promise<void> {
  await area.set({ [probeKey(origin)]: { result, at: now } satisfies ProbeMemo });
}

export function isFresh(memo: ProbeMemo | undefined, now: number = Date.now()): boolean {
  if (!memo) return false;
  const age = now - memo.at;
  return age >= 0 && age < PROBE_TTL_MS;
}
