import type { RendererCapabilities } from "../a2ui/catalogs";
import { A2aTransport } from "./a2a";
import { AgUiTransport } from "./agui";
import type { Protocol, Transport } from "./types";

export interface TransportConfig {
  protocol: Protocol;
  endpoint: string;
  headers: Record<string, string>;
  capabilities: RendererCapabilities;
  threadId?: string;
  fetchImpl?: typeof fetch;
}

export function createTransport(config: TransportConfig): Transport {
  if (config.protocol === "a2a") {
    return new A2aTransport({
      endpoint: config.endpoint,
      headers: config.headers,
      capabilities: config.capabilities,
      fetchImpl: config.fetchImpl,
    });
  }
  return new AgUiTransport({
    endpoint: config.endpoint,
    headers: config.headers,
    capabilities: config.capabilities,
    threadId: config.threadId,
    fetchImpl: config.fetchImpl,
  });
}
