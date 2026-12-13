import {
  FORCE_MOUNT,
  PROXY_FETCH,
  REGISTER_ORIGIN,
  ProxyAllowlist,
  performProxyFetch,
  type ProxyRequest,
} from "./backgroundCore";

const allowlist = new ProxyAllowlist();

function raiseSessionAccess(): void {
  void chrome.storage.session
    .setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" })
    .catch(() => undefined);
}

raiseSessionAccess();
chrome.runtime.onStartup.addListener(raiseSessionAccess);
chrome.runtime.onInstalled.addListener(raiseSessionAccess);

chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id !== "number") return;
  void chrome.tabs.sendMessage(tab.id, { type: FORCE_MOUNT }).catch(() => {
    void chrome.action.setBadgeText({ tabId: tab.id, text: "↻" });
    setTimeout(() => void chrome.action.setBadgeText({ tabId: tab.id, text: "" }), 3000);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => allowlist.clear(tabId));

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!message || typeof message !== "object") return undefined;
  const typed = message as { type?: string; origin?: string; request?: ProxyRequest };
  const tabId = sender.tab?.id;

  if (typed.type === REGISTER_ORIGIN && typeof typed.origin === "string" && typeof tabId === "number") {
    allowlist.add(tabId, typed.origin);
    sendResponse({ ok: true });
    return undefined;
  }

  if (typed.type === PROXY_FETCH && typed.request && typeof tabId === "number") {
    if (!allowlist.has(tabId, typed.request.url)) {
      sendResponse({ error: "origin не разрешён" });
      return undefined;
    }
    void performProxyFetch(typed.request)
      .then((result) => sendResponse(result))
      .catch((error: unknown) => sendResponse({ error: String(error) }));
    return true;
  }

  return undefined;
});
