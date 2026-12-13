import React from "react";
import type { DataAttributes } from "./Button";

export function Input(
  props: React.InputHTMLAttributes<HTMLInputElement> & DataAttributes,
): React.ReactElement {
  const { className = "", ...rest } = props;
  return React.createElement("input", {
    ...rest,
    className: `w-full rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-input)] px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[var(--a2ui-color-primary)] ${className}`,
  });
}
