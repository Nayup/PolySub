import { MSG } from "../../core/messages.js";

// Only discovery may address multiple frames. A missing acknowledgement does
// not tell us whether the player already applied the command.
export function createPlayerConnection(tabs, state) {
  let generation = 0;

  async function discover(tabId) {
    const current = ++generation;
    state.activeFrameId = null;
    if (!tabId) return null;
    const probe = { type: MSG.GET_STATE, playerOnly: true };
    for (const options of [{ frameId: 0 }, undefined]) {
      if (current !== generation || tabId !== state.activeTabId) return null;
      try {
        const res = await tabs.sendMessage(tabId, probe, options);
        if (current !== generation || tabId !== state.activeTabId) return null;
        if (!res?.isWatchPage) continue;
        const id = options?.frameId ?? res.frameId;
        if (!Number.isInteger(id) || id < 0) continue;
        state.activeFrameId = id;
        return res;
      } catch {}
    }
    return null;
  }

  async function send(msg) {
    const tabId = state.activeTabId;
    if (!tabId) return null;
    if (state.activeFrameId == null && !(await discover(tabId))) return null;
    const frameId = state.activeFrameId;
    const current = generation;
    let result;
    try {
      result = await tabs.sendMessage(tabId, msg, { frameId });
    } catch {}
    if (current !== generation || tabId !== state.activeTabId) return null;
    if (!result || result.disconnected) state.activeFrameId = null;
    return result || null;
  }

  return { discover, send };
}
