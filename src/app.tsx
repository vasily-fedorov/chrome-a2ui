import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./components/App";
import { lookupAgentCard } from "./detect";
import { resolveEndpoint } from "./endpoint";
import { authHeaders, readConfig, readHistory } from "./storage";
import type { OriginConfig } from "./storage";
import type { Protocol } from "./transport/types";

interface Params {
  origin: string;
  href: string;
  protocol: Protocol;
}

function readParams(): Params {
  const query = new URLSearchParams(location.search);
  const href = query.get("href") ?? "";
  const origin = query.get("origin") ?? "";
  const protocol = query.get("protocol") === "a2a" ? "a2a" : "ag-ui";
  return { origin, href, protocol };
}

async function main(): Promise<void> {
  const params = readParams();
  const saved: OriginConfig | undefined = await readConfig(params.origin).catch(() => undefined);
  const history = await readHistory(params.origin).catch(() => []);
  const protocol = saved?.protocol ?? params.protocol;

  const lookup = await lookupAgentCard({
    origin: params.origin,
    href: params.href,
    fetchImpl: globalThis.fetch.bind(globalThis),
    headers: authHeaders(saved?.auth ?? { type: "none" }),
  }).catch(() => ({ authRequired: false }) as { card?: undefined; authRequired: boolean });

  const mount = document.getElementById("root");
  if (!mount) return;

  const endpoint = resolveEndpoint({ saved, cardUrl: lookup.card?.url, href: params.href });

  createRoot(mount).render(
    React.createElement(App, {
      origin: params.origin,
      config: saved,
      agentName: lookup.card?.name ?? "",
      endpoint,
      pageUrl: params.href,
      protocol,
      authRequired: lookup.authRequired,
      history,
    }),
  );
}

void main();
