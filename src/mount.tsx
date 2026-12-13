import React from "react";
import { createRoot, type Root } from "react-dom/client";

export const MOUNT_ID = "a2ui-viewer-root";

let root: Root | undefined;
let host: HTMLElement | undefined;

export function isMounted(): boolean {
  return !!document.getElementById(MOUNT_ID);
}

export function mountShadow(css: string): ShadowRoot | undefined {
  if (isMounted()) return undefined;

  host = document.createElement("div");
  host.id = MOUNT_ID;
  document.body.replaceChildren(host);

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = css;
  shadow.appendChild(style);

  const mountPoint = document.createElement("div");
  mountPoint.className = "a2ui-app";
  shadow.appendChild(mountPoint);

  return shadow;
}

export function mountApp(shadow: ShadowRoot, element: React.ReactElement): void {
  const mountPoint = shadow.querySelector(".a2ui-app");
  if (!mountPoint) throw new Error("mount point отсутствует в Shadow DOM");
  root = createRoot(mountPoint);
  root.render(element);
}

export function unmountApp(): void {
  root?.unmount();
  root = undefined;
  host?.remove();
  host = undefined;
}
