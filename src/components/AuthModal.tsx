import React from "react";
import type { AuthConfig } from "../storage";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Input } from "./ui/Input";

export interface AuthModalProps {
  open: boolean;
  initial: AuthConfig;
  initialEndpoint?: string;
  pageUrl?: string;
  onSave(auth: AuthConfig, endpoint?: string): void;
  onClose(): void;
}

export function AuthModal({
  open,
  initial,
  initialEndpoint,
  pageUrl,
  onSave,
  onClose,
}: AuthModalProps): React.ReactElement {
  const [type, setType] = React.useState<AuthConfig["type"]>(initial.type);
  const [token, setToken] = React.useState(initial.token ?? "");
  const [endpoint, setEndpoint] = React.useState(initialEndpoint ?? "");

  React.useEffect(() => {
    if (open) {
      setType(initial.type);
      setToken(initial.token ?? "");
      setEndpoint(initialEndpoint ?? "");
    }
  }, [open, initial.type, initial.token, initialEndpoint]);

  return React.createElement(
    Dialog,
    { open, title: "Авторизация агента", onClose },
    React.createElement(
      "div",
      { className: "space-y-3 text-sm" },
      React.createElement(
        "label",
        { className: "block" },
        React.createElement("span", { className: "mb-1 block text-xs opacity-70" }, "Тип"),
        React.createElement(
          "select",
          {
            value: type,
            "data-auth-type": "1",
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
              setType(event.target.value as AuthConfig["type"]),
            className:
              "w-full rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-input)] px-2 py-1.5",
          },
          React.createElement("option", { value: "none" }, "None"),
          React.createElement("option", { value: "bearer" }, "Bearer Token"),
          React.createElement("option", { value: "apiKey" }, "API Key"),
        ),
      ),
      type === "none"
        ? null
        : React.createElement(Input, {
            type: "password",
            value: token,
            placeholder: "токен",
            "data-auth-token": "1",
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setToken(event.target.value),
          }),
      React.createElement(
        "label",
        { className: "block" },
        React.createElement("span", { className: "mb-1 block text-xs opacity-70" }, "Эндпоинт агента"),
        React.createElement(Input, {
          type: "text",
          value: endpoint,
          placeholder: pageUrl ?? "",
          "data-endpoint": "1",
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => setEndpoint(event.target.value),
        }),
      ),
      React.createElement(
        "div",
        { className: "flex justify-end gap-2 pt-1" },
        React.createElement(Button, { variant: "ghost", onClick: onClose }, "Отмена"),
        React.createElement(
          Button,
          {
            onClick: () =>
              onSave({ type, token: type === "none" ? undefined : token }, endpoint.trim() || undefined),
            "data-action": "auth-save",
          },
          "Сохранить",
        ),
      ),
    ),
  );
}
