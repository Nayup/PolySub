import { MSG } from "../../core/messages.js";

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function createSubtitleListView({ store, subList, subSearchBar, subSearchInput, sendToTab, t }) {
  let renderWindowStart = 0;
  let renderWindowEnd = 120;

  function createSubRowEl(sub, index) {
    const item = document.createElement("div");
    item.className = "lt-sub-item" + (index === store.state.pageState.activeIndex ? " active" : "");
    item.dataset.index = index;

    const timeSpan = document.createElement("span");
    timeSpan.className = "lt-sub-time";
    timeSpan.textContent = formatTime(sub.startMs / 1000);

    const contentDiv = document.createElement("div");
    const origP = document.createElement("div");
    origP.className = "lt-sub-orig";
    origP.textContent = sub.text;
    contentDiv.appendChild(origP);

    if (sub.phonetic && store.state.appearance.showPhonetic) {
      const phonP = document.createElement("div");
      phonP.className = "lt-sub-phon";
      phonP.textContent = sub.phonetic;
      contentDiv.appendChild(phonP);
    }

    const transP = document.createElement("div");
    transP.className = "lt-sub-trans";
    transP.textContent = sub.trans || (sub.transSkipped ? "" : "...");
    contentDiv.appendChild(transP);

    item.append(timeSpan, contentDiv);
    item.addEventListener("click", () => sendToTab({ type: MSG.SEEK_TO, startMs: sub.startMs }));
    return item;
  }

  function render(resetWindow = true) {
    const { pageState } = store.state;
    subList.textContent = "";
    if (!pageState.isWatchPage) {
      if (subSearchBar) subSearchBar.style.display = "none";
      const div = document.createElement("div");
      div.className = "lt-empty";
      div.textContent = t(store.getSiteEmptyKeys().msg);
      subList.appendChild(div);
      return;
    }
    const allSubs = pageState.subtitles || [];
    if (allSubs.length === 0) {
      if (subSearchBar) subSearchBar.style.display = "none";
      const div = document.createElement("div");
      div.className = "lt-empty";
      div.textContent = pageState.tracks.length > 0 ? t("msg_loading_sub") : t("msg_no_sub");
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
          (s.phonetic && s.phonetic.toLowerCase().includes(q))
        ) {
          frag.appendChild(createSubRowEl(s, i));
          if (++matched >= 200) break;
        }
      }
      if (matched === 0) {
        const empty = document.createElement("div");
        empty.className = "lt-empty";
        empty.textContent = t("sub_search_empty");
        frag.appendChild(empty);
      }
      subList.appendChild(frag);
      return;
    }

    const total = allSubs.length;
    if (resetWindow) {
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

    subList.appendChild(frag);
    if (resetWindow && pageState.activeIndex !== -1) {
      subList
        .querySelector(`.lt-sub-item[data-index="${pageState.activeIndex}"]`)
        ?.scrollIntoView({ behavior: "instant", block: "center" });
    }
  }

  function highlightActive(idx) {
    store.state.pageState.activeIndex = idx;
    if (idx !== -1 && !store.state.subSearchQuery && (idx < renderWindowStart || idx >= renderWindowEnd)) {
      render(true);
      return;
    }
    subList.querySelector(".lt-sub-item.active")?.classList.remove("active");
    if (idx !== -1) {
      const el = subList.querySelector(`.lt-sub-item[data-index="${idx}"]`);
      if (el) {
        el.classList.add("active");
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  function patchIndices(indices, translations, phonetics) {
    (translations || []).forEach((tr, k) => {
      const subIdx = indices[k];
      if (subIdx === undefined) return;
      const ph = phonetics?.[k] || "";
      if (store.state.pageState.subtitles[subIdx]) {
        store.state.pageState.subtitles[subIdx].trans = tr;
        if (ph) store.state.pageState.subtitles[subIdx].phonetic = ph;
      }
      const rowEl = subList.querySelector(`.lt-sub-item[data-index="${subIdx}"]`);
      if (rowEl) {
        const node = rowEl.querySelector(".lt-sub-trans");
        if (node) node.textContent = tr || "";
        if (ph && store.state.appearance.showPhonetic) {
          let phNode = rowEl.querySelector(".lt-sub-phon");
          if (!phNode) {
            phNode = document.createElement("div");
            phNode.className = "lt-sub-phon";
            if (node && node.parentNode) node.parentNode.insertBefore(phNode, node);
          }
          phNode.textContent = ph;
        }
      }
    });
  }

  if (subSearchInput) {
    subSearchInput.addEventListener("input", () => {
      store.state.subSearchQuery = subSearchInput.value;
      render(false);
    });
  }

  return { render, highlightActive, patchIndices };
}
