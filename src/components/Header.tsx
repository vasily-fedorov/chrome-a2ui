import React from "react";
import type { OriginConfig } from "../storage";
import type { Protocol } from "../transport/types";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Spinner } from "./ui/Spinner";

export function authLabel(config: OriginConfig | undefined): string {
  const type = config?.auth.type ?? "none";
  if (type === "bearer") return "Auth: Bearer";
  if (type === "apiKey") return "Auth: API Key";
  return "Auth: нет";
}

export interface HeaderProps {
  agentName: string;
  endpoint: string;
  protocol: Protocol;
  config?: OriginConfig;
  streaming: boolean;
  onProtocol(protocol: Protocol): void;
  onAuth(): void;
  onReset(): void;
}

export function Header(props: HeaderProps): React.ReactElement {
  const { agentName, endpoint, protocol, config, streaming, onProtocol, onAuth, onReset } = props;

  return React.createElement(
    "header",
    {
      "data-a2ui-header": "1",
      className:
        "flex flex-wrap items-center gap-2 border-b border-[var(--a2ui-color-border)] px-4 py-2",
    },
    React.createElement(
      "div",
      { className: "mr-auto min-w-0" },
      React.createElement("div", { className: "truncate text-sm font-semibold" }, agentName || "Агент"),
      React.createElement("div", { className: "truncate text-xs opacity-60" }, endpoint),
    ),
    streaming
      ? React.createElement(
          "span",
          {
            "data-a2ui-streaming": "1",
            className: "inline-flex items-center gap-1 rounded-full border border-[var(--a2ui-color-border)] px-2 py-0.5 text-xs",
          },
          React.createElement(Spinner, { className: "h-3 w-3" }),
          "стрим…",
        )
      : null,
    React.createElement(
      "div",
      { className: "flex rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)]" },
      (["a2a", "ag-ui"] as Protocol[]).map((value) =>
        React.createElement(
          "button",
          {
            key: value,
            type: "button",
            "data-protocol": value,
            "aria-pressed": protocol === value,
            onClick: () => onProtocol(value),
            className: `px-2 py-1 text-xs ${
              protocol === value
                ? "bg-[var(--a2ui-color-primary)] text-[var(--a2ui-color-on-primary)]"
                : ""
            }`,
          },
          value === "a2a" ? "A2A" : "AG-UI",
        ),
      ),
    ),
    React.createElement(Badge, null, authLabel(config)),
    React.createElement(Button, { variant: "outline", onClick: onAuth, "data-action": "auth" }, "Auth"),
    React.createElement(Button, { variant: "outline", onClick: onReset, "data-action": "reset" }, "Сброс сессии"),
  );
}
