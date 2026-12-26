import { MSG } from "../../core/messages.js";
import { isSyntheticImeEvent, matchShortcutKey } from "../../core/shortcuts.js";

function isEditableEventTarget(e) {
  const path = typeof e.composedPath === "function" ? e.composedPath() : [document.activeElement];
  for (const el of path) {
    if (!el || !el.tagName) continue;
    const tag = el.tagName.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable) return true;
  }
  return false;
}

export function createShortcutController({
  store,
  isWatchPage,
  onJump,
  onReplay,
  onSetLoop,
  onMarkLoopStart,
  onMarkLoopEnd,
  onCancelLoopPick,
  onShowToast,
  onNotifyPopup,
  t
}) {
  let lastRepeatShortcutAt = 0;
  let lastBackspaceAt = 0;
  let lastKeydownMatchedAt = 0;
  let syntheticBurstTimer = null;
  let pendingSyntheticAction = null;

  function resolveShortcutAction(e) {
    if (!store.config.enabled || !isWatchPage() || !store.config.settings.enableShortcuts) return null;
    if (e.ctrlKey || e.altKey || e.metaKey) return null;
    if (isEditableEventTarget(e)) return null;

    if (e.key === "Escape" && store.playback.loopPickMode) return "cancelLoopPick";
    const sc = store.config.settings.shortcuts || {};
    if (matchShortcutKey(e, sc.prev)) return "prev";
    if (matchShortcutKey(e, sc.next)) return "next";
    if (matchShortcutKey(e, sc.replay)) return "replay";
    if (matchShortcutKey(e, sc.loop)) return "loop";
    if (matchShortcutKey(e, sc.loopStart)) return "loopStart";
    if (matchShortcutKey(e, sc.loopEnd)) return "loopEnd";
    return null;
  }

  function executeShortcutAction(action) {
    if (!store.canProcess() || !isWatchPage()) return;
    if (action === "prev") {
      onJump(-1);
    } else if (action === "next") {
      onJump(1);
    } else if (action === "replay") {
      onReplay();
    } else if (action === "loop") {
      onSetLoop(!store.playback.loopCurrent);
      onShowToast(store.playback.loopCurrent ? t("toast_loop_on") : t("toast_loop_off"));
      onNotifyPopup({ type: MSG.LT_POPUP_LOOP, loopCurrent: store.playback.loopCurrent });
    } else if (action === "loopStart") {
      onMarkLoopStart?.();
    } else if (action === "loopEnd") {
      onMarkLoopEnd?.();
    } else if (action === "cancelLoopPick") {
      onCancelLoopPick?.();
    }
  }

  function dispatchSyntheticAction(action) {
    const now = performance.now();
    if (now - lastBackspaceAt < 45 || syntheticBurstTimer) {
      pendingSyntheticAction = action;
      if (syntheticBurstTimer) clearTimeout(syntheticBurstTimer);
      syntheticBurstTimer = setTimeout(() => {
        syntheticBurstTimer = null;
        const finalAct = pendingSyntheticAction;
        pendingSyntheticAction = null;
        if (finalAct) executeShortcutAction(finalAct);
      }, 18);
      return;
    }
    executeShortcutAction(action);
  }

  function onKeydown(e) {
    if (!store.config.enabled || !isWatchPage() || !store.config.settings.enableShortcuts) return;
    if (isEditableEventTarget(e)) return;

    if (e.key === "Backspace" || e.code === "Backspace") {
      lastBackspaceAt = performance.now();
      return;
    }

    const action = resolveShortcutAction(e);
    if (!action) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const now = performance.now();
    lastKeydownMatchedAt = now;

    if (e.repeat) {
      if (now - lastRepeatShortcutAt < 140) return;
      lastRepeatShortcutAt = now;
    } else {
      lastRepeatShortcutAt = now;
    }

    if (isSyntheticImeEvent(e)) {
      dispatchSyntheticAction(action);
    } else {
      if (syntheticBurstTimer) {
        clearTimeout(syntheticBurstTimer);
        syntheticBurstTimer = null;
        pendingSyntheticAction = null;
      }
      executeShortcutAction(action);
    }
  }

  function onKeypress(e) {
    const action = resolveShortcutAction(e);
    if (!action) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const now = performance.now();
    if (now - lastKeydownMatchedAt < 25) return;
    dispatchSyntheticAction(action);
  }

  function onKeyup(e) {
    if (!resolveShortcutAction(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  function bind() {
    window.addEventListener("keydown", onKeydown, { capture: true });
    window.addEventListener("keypress", onKeypress, { capture: true });
    window.addEventListener("keyup", onKeyup, { capture: true });
  }

  function unbind() {
    window.removeEventListener("keydown", onKeydown, { capture: true });
    window.removeEventListener("keypress", onKeypress, { capture: true });
    window.removeEventListener("keyup", onKeyup, { capture: true });
  }

  return { bind, unbind, resolveShortcutAction };
}
