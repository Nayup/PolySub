// Keep keyboard and pointer hints inside the narrow extension viewport.
// The accessible name stays on the button even when the visual hint is hidden.
export function mountTooltips() {
  const hint = document.createElement("div");
  hint.className = "ps-tooltip";
  hint.hidden = true;
  hint.setAttribute("aria-hidden", "true");
  document.body.append(hint);
  let timer;
  function hide() {
    clearTimeout(timer);
    hint.hidden = true;
  }
  function show(event) {
    const button = event.target.closest?.(".icon-btn[aria-label]");
    if (!button || button.disabled) return;
    if (event.type === "focusin" && !button.matches(":focus-visible")) return;
    hide();
    timer = setTimeout(() => {
      if (!button.isConnected || !button.getClientRects().length) return;
      hint.textContent = button.getAttribute("aria-label");
      hint.hidden = false;
      const r = button.getBoundingClientRect();
      const x = r.left + r.width / 2 - hint.offsetWidth / 2;
      const y = r.bottom + 6;
      hint.style.left = Math.max(6, Math.min(x, innerWidth - hint.offsetWidth - 6)) + "px";
      hint.style.top = (y + hint.offsetHeight < innerHeight ? y : r.top - hint.offsetHeight - 6) + "px";
    }, event.type === "focusin" ? 100 : 380);
  }
  document.addEventListener("pointerover", show);
  document.addEventListener("focusin", show);
  for (const type of ["focusout", "pointerout", "pointerdown", "keydown", "scroll"]) {
    document.addEventListener(type, hide, true);
  }
}
