import React from "react";

export type DataAttributes = { [key: `data-${string}`]: string | number | boolean | undefined };

type Variant = "default" | "outline" | "ghost" | "destructive";

const styles: Record<Variant, string> = {
  default: "bg-[var(--a2ui-color-primary)] text-[var(--a2ui-color-on-primary)] hover:opacity-90",
  outline: "border border-[var(--a2ui-color-border)] bg-transparent hover:bg-black/5",
  ghost: "bg-transparent hover:bg-black/5",
  destructive: "bg-red-600 text-white hover:bg-red-700",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, DataAttributes {
  variant?: Variant;
}

export function Button({
  variant = "default",
  className = "",
  ...rest
}: ButtonProps): React.ReactElement {
  return React.createElement("button", {
    ...rest,
    className: `inline-flex items-center justify-center gap-1 rounded-[var(--a2ui-border-radius)] px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 disabled:pointer-events-none ${styles[variant]} ${className}`,
  });
}
