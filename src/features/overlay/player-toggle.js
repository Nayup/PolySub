import PLAYER_ICON_DATA_URI from "../../../icons/icon48.png";

export function createPlayerToggle({ store, adapter, t, onToggle }) {
  let playerToggleBtn = null;
  let playerToggleImg = null;
  let playerToggleSlash = null;
  let playerToggleBar = null;

  function update() {
    if (!playerToggleBtn) return;
    const on = !!store.config.enabled;
    playerToggleBtn.setAttribute("aria-pressed", on ? "true" : "false");
    playerToggleBtn.title = on ? t("player_btn_on") : t("player_btn_off");
    playerToggleBtn.setAttribute("aria-label", playerToggleBtn.title);
    if (playerToggleImg) {
      playerToggleImg.style.opacity = on ? "1" : "0.42";
      playerToggleImg.style.filter = on ? "none" : "grayscale(100%)";
    }
    if (playerToggleSlash) playerToggleSlash.style.display = on ? "none" : "block";
    if (playerToggleBar) {
      playerToggleBar.style.opacity = on ? "1" : "0";
      playerToggleBar.style.background = store.config.settings.theme === "classic" ? "#a7baff" : "#5de3d0";
    }
  }

  function createButton() {
    const cfg = adapter.toggleButtonConfig || {};
    const tag = cfg.tagName || "button";
    const btn = document.createElement(tag);
    if (tag === "button") {
      btn.type = "button";
    } else {
      btn.setAttribute("role", "button");
      btn.setAttribute("tabindex", "0");
    }
    btn.id = "lt-player-toggle-btn";
    btn.className = cfg.className || "lt-player-toggle-btn";
    btn.style.cssText = cfg.btnCss || "";

    const img = document.createElement("img");
    img.src = PLAYER_ICON_DATA_URI;
    img.alt = "PolySub";
    img.draggable = false;
    img.style.cssText = cfg.imgCss || "";

    const svgNS = "http://www.w3.org/2000/svg";
    const slashSvg = document.createElementNS(svgNS, "svg");
    slashSvg.setAttribute("viewBox", "0 0 24 24");
    slashSvg.setAttribute("width", cfg.slashSize || "24");
    slashSvg.setAttribute("height", cfg.slashSize || "24");
    slashSvg.style.cssText =
      "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;display:none;";

    const slashLine = document.createElementNS(svgNS, "line");
    slashLine.setAttribute("x1", "4");
    slashLine.setAttribute("y1", "20");
    slashLine.setAttribute("x2", "20");
    slashLine.setAttribute("y2", "4");
    slashLine.setAttribute("stroke", "#ff5c5c");
    slashLine.setAttribute("stroke-width", "2.4");
    slashLine.setAttribute("stroke-linecap", "round");
    slashSvg.appendChild(slashLine);

    const bar = document.createElement("span");
    bar.style.cssText = cfg.barCss || "";

    btn.append(img, slashSvg, bar);
    if (tag !== "button") {
      btn.addEventListener("keydown", e => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) btn.click();
      });
    }
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onToggle();
    });

    playerToggleImg = img;
    playerToggleSlash = slashSvg;
    playerToggleBar = bar;
    return btn;
  }

  function ensure() {
    if (!adapter.isWatchPage()) return;
    const mount = adapter.getToggleMountPoint();
    if (!mount || !mount.container) return;
    const { container, anchor } = mount;

    if (playerToggleBtn && playerToggleBtn.parentNode === container) {
      update();
      return;
    }

    if (!playerToggleBtn) playerToggleBtn = createButton();
    if (anchor && anchor.parentNode === container) {
      container.insertBefore(playerToggleBtn, anchor);
    } else {
      container.prepend(playerToggleBtn);
    }
    update();
  }

  function isMounted() {
    return Boolean(playerToggleBtn && document.contains(playerToggleBtn));
  }

  return { ensure, update, isMounted };
}
