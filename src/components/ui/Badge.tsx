import React from "react";

export function Badge({ children }: { children: React.ReactNode }): React.ReactElement {
  return React.createElement(
    "span",
    { className: "rounded-full border border-[var(--a2ui-color-border)] px-2 py-0.5 text-xs" },
    children,
  );
}
