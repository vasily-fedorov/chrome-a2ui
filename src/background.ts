import { FORCE_MOUNT } from "./backgroundCore";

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
