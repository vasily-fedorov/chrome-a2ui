export const FORCE_MOUNT = "FORCE_MOUNT";
export const PROXY_FETCH = "PROXY_FETCH";
export const REGISTER_ORIGIN = "REGISTER_ORIGIN";

export function isAllowedProxyUrl(rawUrl: string, allowedOrigin: string): boolean {
  let target: URL;
  let allowed: URL;
  try {
    target = new URL(rawUrl);
    allowed = new URL(allowedOrigin);
  } catch {
    return false;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return false;
  if (allowed.protocol !== "http:" && allowed.protocol !== "https:") return false;
  return target.origin === allowed.origin;
}

export class ProxyAllowlist {
  private readonly byTab = new Map<number, Set<string>>();

  add(tabId: number, origin: string): void {
    const set = this.byTab.get(tabId) ?? new Set<string>();
    set.add(origin);
    this.byTab.set(tabId, set);
  }

  has(tabId: number, url: string): boolean {
    const set = this.byTab.get(tabId);
    if (!set) return false;
    for (const origin of set) {
      if (isAllowedProxyUrl(url, origin)) return true;
    }
    return false;
  }

  clear(tabId: number): void {
    this.byTab.delete(tabId);
  }
}

export interface ProxyRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface ProxyResult {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const PROXY_TIMEOUT_MS = 20_000;

export async function performProxyFetch(
  request: ProxyRequest,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<ProxyResult> {
  const response = await fetchImpl(request.url, {
    method: request.method ?? "GET",
    headers: request.headers,
    body: request.body,
    credentials: "omit",
    redirect: "follow",
    signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
  });

  const headers: Record<string, string> = {};
  const contentType = response.headers.get("Content-Type");
  if (contentType) headers["Content-Type"] = contentType;

  return { status: response.status, headers, body: await response.text() };
}
