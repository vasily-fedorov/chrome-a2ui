import React from "react";

/** Вращающийся индикатор ожидания ответа агента. */
export function Spinner({ className = "" }: { className?: string }): React.ReactElement {
  return React.createElement(
    "svg",
    {
      "data-a2ui-spinner": "1",
      className: `inline-block h-4 w-4 animate-spin ${className}`,
      viewBox: "0 0 24 24",
      fill: "none",
      "aria-hidden": "true",
    },
    React.createElement("circle", {
      cx: "12",
      cy: "12",
      r: "10",
      stroke: "currentColor",
      strokeOpacity: "0.25",
      strokeWidth: "4",
    }),
    React.createElement("path", {
      d: "M22 12a10 10 0 0 0-10-10",
      stroke: "currentColor",
      strokeWidth: "4",
      strokeLinecap: "round",
    }),
  );
}
