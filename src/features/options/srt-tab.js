import { MSG } from "../../core/messages.js";

const VIDEO_TAB_URL_PATTERNS = [
  "*://*.youtube.com/watch*",
  "*://*.youtube.com/shorts/*",
  "*://*.youtube.com/live/*",
  "*://*.bilibili.com/video/*",
  "*://*.bilibili.com/bangumi/play/*",
  "*://*.bilibili.com/list/*",
  "*://*.bilibili.com/festival/*",
  "*://*.bilibili.com/medialist/*",
  "*://*.bilibili.com/watchlater/*",
  "*://*.bilibili.com/cheese/play/*"
];

export function createSrtTab({ api, t }) {
  const srtFileInput = document.getElementById("srt-file-input");
  const srtRawText = document.getElementById("srt-raw-text");
  const srtSrcLang = document.getElementById("srt-src-lang");
  const srtTargetTab = document.getElementById("srt-target-tab");
  const srtStatus = document.getElementById("srt-status");

  async function refreshTargetTabs() {
    if (!srtTargetTab) return;
    srtTargetTab.textContent = "";
    try {
      const tabs = await api.tabs.query({ url: VIDEO_TAB_URL_PATTERNS });
      if (!tabs || tabs.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = t("srt_no_tabs");
        srtTargetTab.appendChild(opt);
        return;
      }
      tabs.forEach((tab) => {
        const opt = document.createElement("option");
        opt.value = String(tab.id);
        opt.textContent = (tab.title || tab.url || `Tab #${tab.id}`).slice(0, 90);
        srtTargetTab.appendChild(opt);
      });
    } catch {}
  }

  document.getElementById("btn-refresh-srt-tabs")?.addEventListener("click", refreshTargetTabs);

  if (srtFileInput) {
    srtFileInput.addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (f) srtRawText.value = await f.text();
    });
  }

  const btnApplySrt = document.getElementById("btn-apply-srt");
  if (btnApplySrt) {
    btnApplySrt.addEventListener("click", async () => {
      const rawText = srtRawText.value.trim();
      if (!rawText) {
        srtStatus.style.color = "var(--danger)";
        srtStatus.textContent = t("status_srt_invalid");
        return;
      }
      let targetTabId = Number(srtTargetTab?.value || 0);
      if (!targetTabId) {
        await refreshTargetTabs();
        targetTabId = Number(srtTargetTab?.value || 0);
      }
      if (!targetTabId) {
        srtStatus.style.color = "var(--danger)";
        srtStatus.textContent = t("srt_no_tabs");
        return;
      }
      try {
        const res = await api.tabs.sendMessage(
          targetTabId,
          {
            type: MSG.LOAD_CUSTOM_SUBS,
            rawText,
            sourceLang: srtSrcLang.value
          },
          { frameId: 0 }
        );
        if (res?.success) {
          srtStatus.style.color = "var(--accent)";
          srtStatus.textContent = t("srt_done").replace("{n}", res.count);
        } else {
          srtStatus.style.color = "var(--danger)";
          srtStatus.textContent = res?.error || t("status_srt_invalid");
        }
      } catch {
        srtStatus.style.color = "var(--danger)";
        srtStatus.textContent = t("status_conn_err");
      }
    });
  }

  return { refreshTargetTabs };
}
