export function createNavigationSearch({ store, onTabSwitched }) {
  const navItems = document.querySelectorAll(".nav-item");
  const sections = document.querySelectorAll(".tab-section");

  function switchTab(tabId) {
    store.activeTabId = tabId;
    navItems.forEach(b => {
      const active = b.dataset.tab === tabId;
      b.classList.toggle("active", active);
      if (active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    sections.forEach((s) => s.classList.toggle("active", s.id === `tab-${tabId}`));
    if (typeof onTabSwitched === "function") onTabSwitched(tabId);
  }

  const empty = document.getElementById("nav-empty");
  const search = document.getElementById("nav-search");

  function reveal(id) {
    const field = document.getElementById(id);
    field.scrollIntoView({ block: "center" });
    field.focus({ preventScroll: true });
  }

  navItems.forEach(btn => btn.addEventListener("click", () => {
    switchTab(btn.dataset.tab);
    const section = document.getElementById("tab-" + btn.dataset.tab);
    const match = section.querySelector(".search-hit");
    (match || section).scrollIntoView({ block: match ? "center" : "start" });
  }));
  document.getElementById("edit-style").addEventListener("click", () => {
    switchTab("appearance");
    reveal("ap-show-orig");
  });
  document.getElementById("pill-target").addEventListener("click", () => reveal("opt-target-lang"));
  document.getElementById("edit-shortcuts").addEventListener("click", () => reveal("sc-key-prev"));
  document.getElementById("pill-provider").addEventListener("click", () => {
    switchTab("providers");
    reveal("pv-provider");
  });

  search.addEventListener("keydown", e => {
    if (e.isComposing || e.key !== "Enter") return;
    document.querySelector('.nav-item.active:not([hidden])')?.click();
  });
  search.addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll(".search-hit").forEach((el) => el.classList.remove("search-hit"));

    if (!q) {
      navItems.forEach(btn => (btn.hidden = false));
      empty.hidden = true;
      return;
    }

    const matchedTabs = new Set();
    sections.forEach((sec) => {
      const tabId = sec.id.replace(/^tab-/, "");
      let tabHasMatch = false;
      sec.querySelectorAll(".setting-row, .provider-card").forEach((row) => {
        if (row.textContent.toLowerCase().includes(q)) {
          row.classList.add("search-hit");
          tabHasMatch = true;
        }
      });
      if (tabHasMatch) matchedTabs.add(tabId);
    });

    navItems.forEach((btn) => {
      const tabId = btn.dataset.tab;
      const labelHit = btn.textContent.toLowerCase().includes(q);
      if (labelHit) matchedTabs.add(tabId);
      btn.hidden = !matchedTabs.has(tabId);
    });

    empty.hidden = matchedTabs.size !== 0;
    if (matchedTabs.size > 0 && !matchedTabs.has(store.activeTabId)) {
      switchTab([...matchedTabs][0]);
    }
  });

  return { switchTab };
}
