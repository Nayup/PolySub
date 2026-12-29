import { icon } from "../ui-shared/icons.js";
import { MSG } from "../../core/messages.js";

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function createSubtitleListView({ store, subList, subSearchBar, subSearchInput, sendToTab, t }) {
  const counter = document.getElementById("sub-count");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let renderWindowStart = 0;
  let renderWindowEnd = 120;

  function focusRow(row) {
    if (!row) return;
    const prev = subList.querySelector('.lt-sub-item[tabindex="0"]');
    if (prev) prev.tabIndex = -1;
    row.tabIndex = 0;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }

  subList.addEventListener("keydown", e => {
    const row = e.target.closest(".lt-sub-item");
    if (!row || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const direction = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!direction && e.key !== "ArrowRight") return;
    e.preventDefault();
    if (!direction) {
      sendToTab({ type: MSG.FOCUS_WORD, index: Number(row.dataset.index), trackId: store.state.pageState.trackId });
      return;
    }
    let next = direction > 0 ? row.nextElementSibling : row.previousElementSibling;
    if (next?.classList.contains("lt-load-more")) {
      next.click();
      next = subList.querySelector('.lt-sub-item[data-index="' + (Number(row.dataset.index) + direction) + '"]');
    }
    focusRow(next);
  });

  function redraw() {
    const scroll = subList.scrollTop;
    const focused = subList.contains(document.activeElement) ? document.activeElement.dataset.index : null;
    render(false);
    subList.scrollTop = scroll;
    if (focused != null) focusRow(subList.querySelector('.lt-sub-item[data-index="' + focused + '"]'));
  }

  function fillLine(node, text, query) {
    if (!query || !text) {
      node.textContent = text;
      return;
    }
    const lower = text.toLowerCase();
    let start = 0;
    for (let i = lower.indexOf(query); i !== -1; i = lower.indexOf(query, start)) {
      const mark = document.createElement("mark");
      mark.textContent = text.slice(i, i + query.length);
      node.append(text.slice(start, i), mark);
      start = i + query.length;
    }
    node.append(text.slice(start));
  }

  function createSubRowEl(sub, index, query = "") {
    const item = document.createElement("button");
    item.type = "button";
    item.tabIndex = -1;
    item.title = t("keyboard_hint");
    item.className = "lt-sub-item" + (index === store.state.pageState.activeIndex ? " active" : "");
    item.dataset.index = index;
    if (index === store.state.pageState.activeIndex) item.setAttribute("aria-current", "true");

    const timeSpan = document.createElement("span");
    timeSpan.className = "lt-sub-time";
    timeSpan.textContent = formatTime(sub.startMs / 1000);

    const contentDiv = document.createElement("span");
    const origP = document.createElement("span");
    origP.className = "lt-sub-orig";
    fillLine(origP, sub.text, query);
    contentDiv.appendChild(origP);

    if (sub.phonetic && store.state.appearance.showPhonetic) {
      const phonP = document.createElement("span");
      phonP.className = "lt-sub-phon";
      fillLine(phonP, sub.phonetic, query);
      contentDiv.appendChild(phonP);
    }

    const transP = document.createElement("span");
    transP.className = "lt-sub-trans";
    fillLine(transP, stateText(sub), query);
    contentDiv.appendChild(transP);

    const cue = document.createElement("span");
    cue.className = "lt-cue";
    cue.append(timeSpan);
    if (store.state.dubbingConfig?.speakerMode && store.state.dubbingConfig.speakerMode !== "off") {
      const slot = store.state.pageState.speakerSlots?.[index] || "N";
      const roleKey = ({ M1: "dub_role_m1", F1: "dub_role_f1", M2: "dub_role_m2", F2: "dub_role_f2", N: "dub_role_n" })[slot] || "dub_role_n";
      const chip = document.createElement("span");
      chip.className = "lt-role-chip";
      chip.dataset.slot = slot;
      chip.title = t("dub_switch_role");
      chip.textContent = t(roleKey);
      chip.addEventListener("click", e => {
        e.preventDefault();
        e.stopPropagation();
        sendToTab({ type: MSG.SET_SPEAKER_SLOT, index }).then(res => {
          if (res?.success && Array.isArray(res.speakerSlots)) {
            store.state.pageState.speakerSlots = res.speakerSlots;
            redraw();
          }
        });
      });
      cue.append(chip);
    }
    cue.append(icon("pulse"));
    item.append(cue, contentDiv);
    item.addEventListener("click", () => sendToTab({ type: MSG.SEEK_TO, startMs: sub.startMs }));
    return item;
  }

  function stateText(sub) {
    return sub.trans || (sub.transSkipped || !store.state.appearance.showTrans ? "" : sub.transError ? t("status_translate_err") : "…");
  }

  function setTabStop(frag) {
    const row = frag.querySelector(".lt-sub-item.active") || frag.querySelector(".lt-sub-item");
    if (row) row.tabIndex = 0;
  }

  function render(resetWindow = true) {
    const { pageState } = store.state;
    subList.textContent = "";
    if (!pageState.isWatchPage) {
      if (subSearchBar) subSearchBar.style.display = "none";
      const div = document.createElement("div");
      div.className = "lt-empty";
      div.classList.add("lt-welcome");
      const title = document.createElement("strong");
      title.textContent = t("watch_title");
      div.append(title, t(store.getSiteEmptyKeys().msg));
      const links = document.createElement("div");
      for (const [name, url] of [["YouTube", "https://www.youtube.com/"], ["Bilibili", "https://www.bilibili.com/"]]) {
        const link = document.createElement("a");
        link.className = "pill-btn";
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.append(name, icon("external"));
        links.append(link);
      }
      div.append(links);
      subList.appendChild(div);
      return;
    }
    const allSubs = pageState.subtitles || [];
    if (allSubs.length === 0) {
      if (subSearchBar) subSearchBar.style.display = "none";
      const div = document.createElement("div");
      div.className = "lt-empty";
      div.append(icon("captions"), pageState.tracks.length > 0 ? t("msg_loading_sub") : t("msg_no_sub"));
      subList.appendChild(div);
      return;
    }

    if (subSearchBar) subSearchBar.style.display = "block";
    const q = store.state.subSearchQuery.trim().toLowerCase();
    const frag = document.createDocumentFragment();

    if (q) {
      let matched = 0;
      for (let i = 0; i < allSubs.length; i++) {
        const s = allSubs[i];
        if (
          (s.text && s.text.toLowerCase().includes(q)) ||
          (s.trans && s.trans.toLowerCase().includes(q)) ||
          (store.state.appearance.showPhonetic && s.phonetic && s.phonetic.toLowerCase().includes(q))
        ) {
          frag.appendChild(createSubRowEl(s, i, q));
          if (++matched >= 200) break;
        }
      }
      counter.textContent = (matched === 200 ? "200+" : matched) + " / " + allSubs.length;
      if (matched === 0) {
        const empty = document.createElement("div");
        empty.className = "lt-empty";
        empty.textContent = t("sub_search_empty");
        frag.appendChild(empty);
      }
      setTabStop(frag);
      subList.appendChild(frag);
      return;
    }

    const total = allSubs.length;
    counter.textContent = total + " " + t("cue_count");
    if (resetWindow || renderWindowEnd > total || renderWindowStart >= total) {
      const center = pageState.activeIndex >= 0 ? pageState.activeIndex : 0;
      renderWindowStart = Math.max(0, center - 40);
      renderWindowEnd = Math.min(total, Math.max(120, center + 80));
    }

    if (renderWindowStart > 0) {
      const prevBtn = document.createElement("button");
      prevBtn.className = "lt-secondary-btn lt-load-more";
      prevBtn.textContent = `▲ +${Math.min(80, renderWindowStart)}`;
      prevBtn.addEventListener("click", () => {
        renderWindowStart = Math.max(0, renderWindowStart - 80);
        render(false);
      });
      frag.appendChild(prevBtn);
    }

    for (let i = renderWindowStart; i < renderWindowEnd; i++) {
      frag.appendChild(createSubRowEl(allSubs[i], i));
    }

    if (renderWindowEnd < total) {
      const nextBtn = document.createElement("button");
      nextBtn.className = "lt-secondary-btn lt-load-more";
      nextBtn.textContent = `▼ +${Math.min(80, total - renderWindowEnd)} (${total - renderWindowEnd})`;
      nextBtn.addEventListener("click", () => {
        renderWindowEnd = Math.min(total, renderWindowEnd + 80);
        render(false);
      });
      frag.appendChild(nextBtn);
    }

    setTabStop(frag);
    subList.appendChild(frag);
    if (resetWindow && pageState.activeIndex !== -1) {
      subList
        .querySelector(`.lt-sub-item[data-index="${pageState.activeIndex}"]`)
        ?.scrollIntoView({ behavior: "instant", block: "center" });
    }
  }

  function highlightActive(idx) {
    const previousIndex = store.state.pageState.activeIndex;
    store.state.pageState.activeIndex = idx;
    // A pointer seek leaves the clicked button focused. Only keyboard
    // navigation should keep the list anchored to that row during playback.
    const navigating = !!subList.querySelector(":focus-visible");
    if (!navigating && idx !== -1 && !store.state.subSearchQuery && (idx < renderWindowStart || idx >= renderWindowEnd)) {
      render(true);
      return;
    }
    const prev = subList.querySelector(".lt-sub-item.active");
    prev?.classList.remove("active");
    prev?.removeAttribute("aria-current");
    if (idx !== -1) {
      const el = subList.querySelector(`.lt-sub-item[data-index="${idx}"]`);
      if (el) {
        el.classList.add("active");
        el.setAttribute("aria-current", "true");
        if (!navigating && !store.state.subSearchQuery) {
          const advance = previousIndex >= 0 && idx === previousIndex + 1;
          el.scrollIntoView({ behavior: advance && !motion.matches ? "smooth" : "instant", block: "nearest" });
        }
      }
    }
  }

  function patchIndices(indices, translations, phonetics, skipped, failed) {
    (translations || []).forEach((tr, k) => {
      const subIdx = indices[k];
      if (subIdx === undefined) return;
      const ph = phonetics?.[k] || "";
      if (store.state.pageState.subtitles[subIdx]) {
        const sub = store.state.pageState.subtitles[subIdx];
        sub.trans = tr;
        if (skipped) sub.transSkipped = skipped[k];
        if (failed) sub.transError = failed[k];
        if (phonetics) sub.phonetic = ph;
      }
      if (store.state.subSearchQuery) return;
      const rowEl = subList.querySelector(`.lt-sub-item[data-index="${subIdx}"]`);
      if (rowEl) {
        const node = rowEl.querySelector(".lt-sub-trans");
        if (node) node.textContent = stateText(store.state.pageState.subtitles[subIdx]);
        if (!ph || !store.state.appearance.showPhonetic) rowEl.querySelector(".lt-sub-phon")?.remove();
        if (ph && store.state.appearance.showPhonetic) {
          let phNode = rowEl.querySelector(".lt-sub-phon");
          if (!phNode) {
            phNode = document.createElement("span");
            phNode.className = "lt-sub-phon";
            if (node && node.parentNode) node.parentNode.insertBefore(phNode, node);
          }
          phNode.textContent = ph;
        }
      }
    });
    if (store.state.subSearchQuery) redraw();
  }

  if (subSearchInput) {
    subSearchInput.addEventListener("input", () => {
      store.state.subSearchQuery = subSearchInput.value;
      render(false);
    });
  }

  return { render, redraw, highlightActive, patchIndices };
}
