import { resolveMainAdapter } from "../adapters/main-registry.js";

(function initMainWorld() {
  const adapter = resolveMainAdapter(window.location);
  if (!adapter) return;

  const isSubframe = window !== window.top;
  if (isSubframe && !adapter.isEmbedFrame(window.location)) return;

  // Synchronous XHR/fetch patching at document_start BEFORE player scripts initialize
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this._ltIsSub = adapter.isSubRequest(url);
    this._ltUrl = this._ltIsSub ? url : "";
    return origOpen.apply(this, arguments);
  };

  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    if (this._ltIsSub) {
      const context = adapter.captureContext();
      const url = this._ltUrl;
      this.addEventListener("load", function () {
        try {
          if (this.responseText && this.responseText.trim().startsWith("{")) {
            adapter.handleCapturedJson(url, JSON.parse(this.responseText), context);
          }
        } catch {}
      }, { once: true });
    }
    return origSend.apply(this, arguments);
  };

  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
    if (!adapter.isSubRequest(url)) {
      return origFetch.apply(this, args);
    }
    const context = adapter.captureContext();
    return origFetch.apply(this, args).then(async (response) => {
      try {
        const text = await response.clone().text();
        if (text && text.trim().startsWith("{")) {
          adapter.handleCapturedJson(url, JSON.parse(text), context);
        }
      } catch {}
      return response;
    });
  };

  adapter.init();
})();
