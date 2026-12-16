export function createNavigationSearch({ store, onTabSwitched }) {
  const navItems = document.querySelectorAll(".nav-item");
  const sections = document.querySelectorAll(".tab-section");

  function switchTab(tabId) {
    store.activeTabId = tabId;
    navItems.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
    sections.forEach((s) => s.classList.toggle("active", s.id === `tab-${tabId}`));
    if (typeof onTabSwitched === "function") onTabSwitched(tabId);
  }

  navItems.forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
  document.getElementById("pill-provider")?.addEventListener("click", () => switchTab("providers"));

  document.getElementById("nav-search")?.addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll(".search-hit").forEach((el) => el.classList.remove("search-hit"));

    if (!q) {
      navItems.forEach((btn) => (btn.style.display = "flex"));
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
      btn.style.display = labelHit || matchedTabs.has(tabId) ? "flex" : "none";
    });

    if (matchedTabs.size > 0 && !matchedTabs.has(store.activeTabId)) {
      switchTab([...matchedTabs][0]);
    }
  });

  return { switchTab };
}
