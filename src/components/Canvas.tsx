import React from "react";
import { Spinner } from "./ui/Spinner";

export interface CanvasProps {
  surfaceIds: string[];
  error?: { code: string; message: string };
  status: string;
  loading?: boolean;
  children: (surfaceId: string) => React.ReactNode;
  onDismissError(): void;
}

export function Canvas({
  surfaceIds,
  error,
  status,
  loading,
  children,
  onDismissError,
}: CanvasProps): React.ReactElement {
  return React.createElement(
    "main",
    { className: "flex-1 overflow-auto px-4 py-3", "data-a2ui-canvas": "1" },
    loading
      ? React.createElement(
          "div",
          {
            "data-a2ui-loading": "1",
            role: "status",
            className: "mb-3 flex items-center gap-2 text-sm opacity-70",
          },
          React.createElement(Spinner, null),
          "Агент готовит ответ…",
        )
      : null,
    error
      ? React.createElement(
          "div",
          {
            role: "alert",
            "data-a2ui-error": error.code,
            className:
              "mb-3 flex items-start gap-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800",
          },
          React.createElement("span", { className: "flex-1" }, `${error.code}: ${error.message}`),
          React.createElement(
            "button",
            { type: "button", onClick: onDismissError, className: "text-xs underline" },
            "скрыть",
          ),
        )
      : null,
    status
      ? React.createElement(
          "div",
          {
            "data-a2ui-status": "1",
            className:
              "mb-3 whitespace-pre-wrap rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-surface)] px-3 py-2 text-sm leading-relaxed",
          },
          status,
        )
      : null,
    surfaceIds.length === 0
      ? React.createElement(
          "p",
          { className: "mt-8 text-center text-sm opacity-60" },
          "Отправьте сообщение, чтобы агент отрисовал интерфейс.",
        )
      : surfaceIds.map((id) =>
          React.createElement(
            "section",
            { key: id, "data-a2ui-surface": id, className: "mb-4" },
            children(id),
          ),
        ),
  );
}
