import React from "react";

export interface DialogProps {
  open: boolean;
  title: string;
  onClose(): void;
  children?: React.ReactNode;
}

export function Dialog({ open, title, onClose, children }: DialogProps): React.ReactElement | null {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return React.createElement(
    "div",
    {
      className: "fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": title,
    },
    React.createElement(
      "div",
      {
        className:
          "w-full max-w-md rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-surface)] p-4 text-[var(--a2ui-color-on-surface)] shadow-xl",
      },
      React.createElement("h2", { className: "mb-3 text-base font-semibold" }, title),
      children,
    ),
  );
}
