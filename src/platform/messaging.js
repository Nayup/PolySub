import { getApi } from "./api.js";

export function sendRuntimeMessage(payload, api = getApi()) {
  return new Promise((resolve) => {
    try {
      if (!api?.runtime?.sendMessage) {
        resolve(null);
        return;
      }
      api.runtime.sendMessage(payload, (res) => {
        if (api.runtime.lastError) {
          resolve({ success: false, error: api.runtime.lastError.message });
          return;
        }
        resolve(res ?? null);
      });
    } catch (err) {
      resolve({ success: false, error: err?.message || "sendMessage failed" });
    }
  });
}

export function sendTabMessage(tabId, payload, api = getApi()) {
  return new Promise((resolve) => {
    try {
      if (!tabId || !api?.tabs?.sendMessage) {
        resolve(null);
        return;
      }
      api.tabs.sendMessage(tabId, payload, (res) => {
        if (api.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(res ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

export function queryActiveTab(api = getApi()) {
  return new Promise((resolve) => {
    try {
      if (!api?.tabs?.query) {
        resolve(null);
        return;
      }
      api.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (api.runtime.lastError || !Array.isArray(tabs) || tabs.length === 0) {
          resolve(null);
          return;
        }
        resolve(tabs[0]);
      });
    } catch {
      resolve(null);
    }
  });
}

export function onRuntimeMessage(listener, api = getApi()) {
  if (!api?.runtime?.onMessage?.addListener) return () => {};
  api.runtime.onMessage.addListener(listener);
  return () => {
    try {
      api.runtime.onMessage.removeListener(listener);
    } catch {}
  };
}
