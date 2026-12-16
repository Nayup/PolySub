export function createScrollablePicker(selectEl, { smartOpenUp = false } = {}) {
  if (!selectEl || !selectEl.parentNode) return { sync: () => {}, close: () => {} };
  selectEl.classList.add("dt-native-select-hidden");

  const wrap = document.createElement("div");
  wrap.className = "dt-picker";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "dt-picker-trigger";
  const labelSpan = document.createElement("span");
  labelSpan.className = "dt-picker-label";
  const caret = document.createElement("span");
  caret.className = "dt-picker-caret";
  caret.textContent = "▾";
  trigger.append(labelSpan, caret);

  const menu = document.createElement("div");
  menu.className = "dt-picker-menu";
  wrap.append(trigger, menu);
  selectEl.parentNode.insertBefore(wrap, selectEl.nextSibling);

  function close() {
    wrap.classList.remove("open", "open-up");
  }

  function sync() {
    const opts = Array.from(selectEl.options);
    const curVal = selectEl.value;
    const curOpt = opts.find((o) => o.value === curVal) || opts[0];
    labelSpan.textContent = curOpt ? curOpt.textContent : "";
    menu.textContent = "";
    opts.forEach((opt) => {
      const item = document.createElement("button");
      item.type = "button";
      const isActive = opt.value === curVal;
      item.className = "dt-picker-item" + (isActive ? " active" : "");
      const txt = document.createElement("span");
      txt.textContent = opt.textContent;
      item.appendChild(txt);
      if (isActive) {
        const ck = document.createElement("span");
        ck.className = "dt-picker-check";
        ck.textContent = "✓";
        item.appendChild(ck);
      }
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        selectEl.value = opt.value;
        sync();
        close();
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      });
      menu.appendChild(item);
    });
  }

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = !wrap.classList.contains("open");
    if (willOpen) {
      sync();
      if (smartOpenUp) {
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        wrap.classList.toggle("open-up", spaceBelow < 260 && rect.top > spaceBelow);
      }
      wrap.classList.add("open");
      requestAnimationFrame(() => {
        if (!smartOpenUp) menu.scrollIntoView({ block: "nearest" });
        menu.querySelector(".dt-picker-item.active")?.scrollIntoView({ block: "nearest" });
      });
    } else {
      close();
    }
  });

  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });

  sync();
  return { sync, close };
}
