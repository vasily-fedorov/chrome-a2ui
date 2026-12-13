import { expect, test } from "bun:test";
import manifest from "../../public/manifest.json";

test("manifest: MV3 и минимальные разрешения", () => {
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.permissions).toEqual(["storage", "activeTab"]);
  expect(manifest.host_permissions).toEqual(["<all_urls>"]);
});

test("manifest: content script на document_end для http(s)", () => {
  const cs = manifest.content_scripts[0]!;
  expect(cs.run_at).toBe("document_end");
  expect(cs.js).toEqual(["content.js"]);
  expect(cs.matches).toEqual(["http://*/*", "https://*/*"]);
});

test("manifest: background — module service worker", () => {
  expect(manifest.background.service_worker).toBe("background.js");
  expect(manifest.background.type).toBe("module");
});
