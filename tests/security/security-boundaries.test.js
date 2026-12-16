const test = require("node:test");
const assert = require("node:assert/strict");

test("PR-3 Security: sender-auth enforces extension ID, extension pages, and supported hosts", async () => {
  const auth = await import("../../src/platform/sender-auth.js");
  const api = {
    runtime: {
      id: "ext-123",
      getURL: (p) => `chrome-extension://ext-123/${p || ""}`
    }
  };

  assert.equal(auth.isAllowedExtensionSender({ id: "ext-123" }, api), true);
  assert.equal(auth.isAllowedExtensionSender({ id: "evil-ext" }, api), false);
  assert.equal(auth.isExtensionPageSender({ id: "ext-123", url: "chrome-extension://ext-123/options.html" }, api), true);
  assert.equal(auth.isExtensionPageSender({ id: "ext-123", url: "https://www.youtube.com/watch?v=1" }, api), false);
  assert.equal(auth.isSupportedContentSender({ id: "ext-123", url: "https://www.youtube.com/watch?v=1" }, api), true);
  assert.equal(auth.isSupportedContentSender({ id: "ext-123", url: "https://www.bilibili.com/video/BV1xx" }, api), true);
  assert.equal(auth.isSupportedContentSender({ id: "ext-123", url: "https://evil.example.com/" }, api), false);
  assert.equal(auth.isBilibiliSender({ id: "ext-123", url: "https://www.youtube.com/watch?v=1" }, api), false);
  assert.equal(auth.isBilibiliSender({ id: "ext-123", url: "https://www.bilibili.com/video/BV1xx" }, api), true);
});

test("PR-3 Security: StorageCoordinator blocks content script privilege escalation", async () => {
  const { createStorageCoordinator } = await import("../../src/platform/storage-coordinator.js");
  const api = {
    runtime: { id: "ext-123", getURL: (p) => `chrome-extension://ext-123/${p || ""}` },
    storage: { local: { get: async () => ({}), set: async () => {} } }
  };
  const coord = createStorageCoordinator(api);
  const ytSender = { id: "ext-123", url: "https://www.youtube.com/watch?v=1" };

  await assert.rejects(() => coord.handleStorageMutate({ key: "ltSettings", op: "patch", payload: { geminiKey: "hack" } }, ytSender), /Unauthorized/);
  await assert.rejects(() => coord.handleStorageMutate({ key: "ltAppearance", op: "reset" }, ytSender), /Unauthorized/);
  await assert.rejects(() => coord.handleStorageMutate({ key: "ltSavedWords", op: "clear" }, ytSender), /Unauthorized/);
  await assert.rejects(() => coord.handleStorageMutate({ key: "backupImport", op: "importBackup", payload: {} }, ytSender), /Unauthorized/);
  await assert.rejects(() => coord.handleStorageMutate({ key: "dtBingAuth", op: "patch", payload: {} }, { id: "ext-123", url: "chrome-extension://ext-123/options.html" }), /Disallowed/);
});
