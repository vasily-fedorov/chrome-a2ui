import React from "react";
import css from "./styles.css?inline";
import { App } from "./components/App";
import { detect, type DetectResult } from "./detect";
import { mountApp, mountShadow } from "./mount";
import { authHeaders, isFresh, readConfig, readProbe, writeProbe } from "./storage";

const FORCE_MOUNT = "FORCE_MOUNT";

async function orchestrate(): Promise<void> {
  const origin = location.origin;
  const saved = await readConfig(origin).catch(() => undefined);
  const headers = saved ? authHeaders(saved.auth) : {};
  const memo = await readProbe(origin).catch(() => undefined);

  const result: DetectResult = await detect({
    origin,
    href: location.href,
    contentType: document.contentType,
    saved,
    memo,
    fetchImpl: globalThis.fetch.bind(globalThis),
    headers,
  });

  if (result.card?.url) {
    try {
      const cardOrigin = new URL(result.card.url, location.href).origin;
      if (cardOrigin !== origin) {
        void chrome.runtime
          .sendMessage({ type: "REGISTER_ORIGIN", origin: cardOrigin })
          .catch(() => undefined);
      }
    } catch {
      // некорректный URL в карточке — cross-origin путь просто не включится
    }
  }

  if (!saved && !isFresh(memo)) {
    await writeProbe(origin, result.reason).catch(() => undefined);
  }

  if (!result.mount) return;

  const shadow = mountShadow(css);
  if (!shadow) return;

  mountApp(
    shadow,
    React.createElement(App, {
      origin,
      config: saved,
      agentName: result.card?.name ?? "",
      protocol: result.protocol,
      endpoint: result.card?.url ?? location.href,
    }),
  );
}

chrome.runtime.onMessage.addListener((message: unknown) => {
  if (message && typeof message === "object" && (message as { type?: string }).type === FORCE_MOUNT) {
    void orchestrate();
  }
  return undefined;
});

void orchestrate();

export {};
