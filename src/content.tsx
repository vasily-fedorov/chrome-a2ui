import { detect, type DetectResult } from "./detect";
import { authHeaders, isFresh, readConfig, readProbe, writeConfig, writeProbe } from "./storage";

export const IFRAME_ID = "a2ui-viewer-frame";
const FORCE_MOUNT = "FORCE_MOUNT";

function existingFrame(): boolean {
  return !!document.getElementById(IFRAME_ID);
}

function mountIframe(origin: string, href: string, endpoint: string, protocol: string): void {
  if (existingFrame()) return;

  const frame = document.createElement("iframe");
  frame.id = IFRAME_ID;
  frame.title = "A2UI Viewer";
  frame.src = chrome.runtime.getURL(
    `app.html?origin=${encodeURIComponent(origin)}&href=${encodeURIComponent(
      href,
    )}&endpoint=${encodeURIComponent(endpoint)}&protocol=${protocol}`,
  );
  frame.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;background:#fff;z-index:2147483647;display:block;";
  document.documentElement.style.setProperty("overflow", "hidden");
  document.body.replaceChildren(frame);
}

async function orchestrate(force = false): Promise<void> {
  const origin = location.origin;
  const saved = await readConfig(origin).catch(() => undefined);
  const memo = await readProbe(origin).catch(() => undefined);

  const result: DetectResult = await detect({
    origin,
    href: location.href,
    contentType: document.contentType,
    saved,
    memo,
    fetchImpl: globalThis.fetch.bind(globalThis),
    headers: authHeaders(saved?.auth ?? { type: "none" }),
  });

  if (!saved && !isFresh(memo)) {
    await writeProbe(origin, result.reason).catch(() => undefined);
  }

  if (!result.mount && !force) return;

  const protocol = force && !result.mount ? (saved?.protocol ?? "ag-ui") : result.protocol;

  if (force) {
    await writeConfig(origin, {
      protocol,
      auth: saved?.auth ?? { type: "none" },
      force: true,
      agentCardUrl: result.agentCardUrl ?? saved?.agentCardUrl,
      endpoint: saved?.endpoint,
      updatedAt: Date.now(),
    }).catch(() => undefined);
  }

  mountIframe(origin, location.href, result.card?.url ?? location.href, protocol);
}

chrome.runtime.onMessage.addListener((message: unknown) => {
  if (message && typeof message === "object" && (message as { type?: string }).type === FORCE_MOUNT) {
    void orchestrate(true);
  }
  return undefined;
});

void orchestrate();
