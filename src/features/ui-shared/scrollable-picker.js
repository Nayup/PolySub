import { icon } from "./icons.js";

// The native select remains the source of values and change events for both forms.
export function createScrollablePicker(selectEl, { smartOpenUp = false } = {}) {
  if (!selectEl?.parentNode) return { sync() {}, close() {} };
  const wrap = document.createElement("div");
  wrap.className = "dt-picker";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "dt-picker-trigger";
  trigger.id = selectEl.id + "-trigger";
  const menu = document.createElement("div");
  menu.className = "dt-picker-menu";
  menu.id = selectEl.id + "-menu";
  menu.setAttribute("role", "listbox");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-controls", menu.id);
  trigger.setAttribute("aria-expanded", "false");
  wrap.append(trigger, menu);
  selectEl.after(wrap);
  selectEl.classList.add("dt-native-select-hidden");

  const label = selectEl.labels[0];
  if (label) {
    label.id = selectEl.id + "-label";
    trigger.setAttribute("aria-labelledby", label.id + " " + trigger.id);
    menu.setAttribute("aria-labelledby", label.id);
    label.addEventListener("click", () => trigger.focus());
  }

  function close() {
    wrap.classList.remove("open", "open-up");
    trigger.setAttribute("aria-expanded", "false");
  }

  function sync() {
    trigger.textContent = selectEl.selectedOptions[0]?.textContent || "";
    trigger.disabled = selectEl.disabled;
    if (!wrap.classList.contains("open")) return;
    menu.textContent = "";
    for (const opt of selectEl.options) {
      const item = document.createElement("button");
      item.type = "button";
      item.tabIndex = -1;
      item.disabled = opt.disabled;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(opt.selected));
      item.className = "dt-picker-item" + (opt.selected ? " active" : "");
      item.textContent = opt.textContent;
      if (opt.selected) item.append(icon("check"));
      item.addEventListener("click", () => {
        selectEl.value = opt.value;
        close();
        sync();
        trigger.focus();
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      });
      menu.append(item);
    }
  }

  function open() {
    if (smartOpenUp) {
      const rect = trigger.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom;
      wrap.classList.toggle("open-up", below < 260 && rect.top > below);
    }
    wrap.classList.add("open");
    trigger.setAttribute("aria-expanded", "true");
    sync();
    menu.querySelector(".active")?.focus();
  }

  trigger.addEventListener("click", () => wrap.classList.contains("open") ? close() : open());
  wrap.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (!wrap.classList.contains("open")) {
      if (["ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault();
        open();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.focus();
      return;
    }
    const items = [...menu.querySelectorAll("button:enabled")];
    const index = items.indexOf(document.activeElement);
    const target = { Home: 0, End: items.length - 1, ArrowDown: index + 1, ArrowUp: index - 1 };
    if (Object.hasOwn(target, event.key)) {
      event.preventDefault();
      items[(items.length + target[event.key]) % items.length]?.focus();
    }
  });
  wrap.addEventListener("focusout", e => {
    if (!wrap.contains(e.relatedTarget)) close();
  });
  document.addEventListener("click", e => {
    if (!wrap.contains(e.target)) close();
  });
  sync();
  return { sync, close };
}
