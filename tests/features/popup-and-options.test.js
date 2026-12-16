const test = require("node:test");
const assert = require("node:assert/strict");

test("PR-8 PopupStore isolates multi-tab messages in both normal and floating modes (R-04)", async () => {
  const { createPopupStore } = await import("../../src/features/popup/popup-store.js");
  const normal = createPopupStore({ initialTabId: 42, isFloatingMode: false });
  assert.equal(normal.isMessageFromActiveTab({ tab: { id: 42 } }), true);
  assert.equal(normal.isMessageFromActiveTab({ tab: { id: 99 } }), false);
  assert.equal(normal.isMessageFromActiveTab({}), true);

  const floating = createPopupStore({ initialTabId: 7, isFloatingMode: true });
  assert.equal(floating.isMessageFromActiveTab({ tab: { id: 7 } }), true);
  assert.equal(floating.isMessageFromActiveTab({ tab: { id: 8 } }), false);

  normal.state.currentSite = "youtube";
  assert.deepEqual(normal.getSiteEmptyKeys(), { opt: "opt_not_yt_only", msg: "msg_open_yt_only" });
  normal.state.currentSite = "bilibili";
  assert.deepEqual(normal.getSiteEmptyKeys(), { opt: "opt_not_bili", msg: "msg_open_bili" });
});

test("PR-8 OptionsStore initializes with merged defaults and dirty flags false", async () => {
  const { createOptionsStore } = await import("../../src/features/options/options-store.js");
  const store = createOptionsStore();
  assert.equal(store.activeTabId, "overview");
  assert.equal(store.pvDirty, false);
  assert.equal(store.prDirty, false);
  assert.equal(store.settings.provider, "google");
  assert.equal(store.appearance.glowMode, "none");
});
