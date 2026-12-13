import React from "react";
import type { DataAttributes } from "./Button";

export function Textarea(
  props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & DataAttributes,
): React.ReactElement {
  const { className = "", ...rest } = props;
  return React.createElement("textarea", {
    ...rest,
    className: `w-full resize-none rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-input)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--a2ui-color-primary)] ${className}`,
  });
}
