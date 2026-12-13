import React from "react";
import type { OriginConfig } from "../storage";
import type { Protocol } from "../transport/types";

export interface AppProps {
  origin: string;
  config?: OriginConfig;
  agentName: string;
  endpoint: string;
  protocol: Protocol;
}

export function App({ agentName, protocol, endpoint }: AppProps): React.ReactElement {
  return React.createElement(
    "div",
    { "data-a2ui-app": "1" },
    React.createElement("header", { "data-a2ui-header": "1" }, `${agentName || "Агент"} · ${protocol}`),
    React.createElement("main", { "data-a2ui-canvas": "1" }),
    React.createElement("footer", { "data-a2ui-footer": "1" }, endpoint),
  );
}
