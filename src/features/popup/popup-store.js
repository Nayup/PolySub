import { DEFAULT_APPEARANCE, DEFAULT_SETTINGS, mergeAppearance, mergeSettings } from "../../core/constants.js";

export function createPopupStore({ initialTabId = null, isFloatingMode = false } = {}) {
  const state = {
    isFloatingMode: !!isFloatingMode,
    activeTabId: Number.isFinite(initialTabId) && initialTabId > 0 ? initialTabId : null,
    activeFrameId: null,
    currentSite: "other",
    subSearchQuery: "",
    dubbingConfig: null,
    settings: mergeSettings(DEFAULT_SETTINGS),
    appearance: mergeAppearance(DEFAULT_APPEARANCE),
    pageState: {
      isWatchPage: false,
      enabled: true,
      isPlaying: false,
      autoPause: false,
      loopCurrent: false,
      aiAsrActive: false,
      isLrclibActive: false,
      lrcOffsetMs: 0,
      videoTitle: "",
      tracks: [],
      currentTrackIndex: 0,
      subtitles: [],
      speakerSlots: [],
      activeIndex: -1
    }
  };

  function getSiteEmptyKeys() {
    if (state.currentSite === "youtube") return { opt: "opt_not_yt_only", msg: "msg_open_yt_only" };
    if (state.currentSite === "bilibili") return { opt: "opt_not_bili", msg: "msg_open_bili" };
    return { opt: "opt_not_yt", msg: "msg_open_yt" };
  }

  function isMessageFromActiveTab(sender) {
    if (sender?.tab?.id && state.activeTabId && sender.tab.id !== state.activeTabId) return false;
    if (state.activeFrameId !== null && sender?.frameId !== state.activeFrameId) return false;
    return true;
  }

  return { state, getSiteEmptyKeys, isMessageFromActiveTab };
}
