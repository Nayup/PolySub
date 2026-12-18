import { confirmChange } from "./confirm-dialog.js";
import { icon } from "../ui-shared/icons.js";
import { restrictCloud } from "../../core/constants.js";
import { saveErrorKey } from "../../core/save-feedback.js";
import { inferSpeechLang } from "../../core/language.js";
import { speakText } from "../lookup/speech.js";
import { triggerTextDownload } from "../ui-shared/download-file.js";

function buildTimestampUrl(rawUrl, timeSec) {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return "";
  try {
    const u = new URL(rawUrl);
    if (typeof timeSec === "number" && timeSec > 0) {
      u.searchParams.set("t", String(Math.floor(timeSec)));
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

export function createVocabTab({ store, getSavedWords, deleteSavedWord, clearSavedWords, sendBgMessage, showToast, t }) {
  const vocabSearchEl = document.getElementById("vocab-search");

  const study = document.getElementById("btn-study");
  study.addEventListener("click", () => {
    study.setAttribute("aria-pressed", String(study.getAttribute("aria-pressed") !== "true"));
    render();
  });
  const pageSize = 50;
  let page = 0;
  let revision = 0;
  async function render() {
    const id = ++revision;
    if (store.activeTabId !== "vocab") return;
    const container = document.getElementById("vocab-list");
    const countEl = document.getElementById("vocab-count");
    const list = await getSavedWords();
    if (id !== revision || store.activeTabId !== "vocab") return;
    const filtered = store.vocabSearchQuery
      ? list.filter(
          (x) =>
            (x.word || "").toLowerCase().includes(store.vocabSearchQuery) ||
            (x.meaning || "").toLowerCase().includes(store.vocabSearchQuery) ||
            (x.sentence || "").toLowerCase().includes(store.vocabSearchQuery)
        )
      : list;

    if (countEl) countEl.textContent = `${filtered.length} ${t("vb_count_suffix")}`;
    container.textContent = "";
    study.disabled = !list.length;
    document.getElementById("btn-clear-vocab").disabled = !list.length;
    document.getElementById("btn-export-csv").disabled = !list.length;

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "vocab-empty";
      empty.append(icon("book"), t(store.vocabSearchQuery ? "empty_search" : "vb_empty"));
      container.appendChild(empty);
      return;
    }

    const pages = Math.ceil(filtered.length / pageSize);
    page = Math.min(page, pages - 1);
    if (pages > 1) {
      const nav = document.createElement("div");
      nav.className = "vocab-pages";
      const button = direction => {
        const btn = document.createElement("button");
        btn.className = "pill-btn";
        btn.disabled = page + direction < 0 || page + direction >= pages;
        btn.textContent = t(direction > 0 ? "next_page" : "prev_page");
        btn.onclick = async () => {
          page += direction;
          await render();
          container.querySelector(".vocab-pages button:not(:disabled)")?.focus();
        };
        return btn;
      };
      nav.append(button(-1), (page + 1) + " / " + pages, button(1));
      container.appendChild(nav);
    }
    filtered.slice(page * pageSize, (page + 1) * pageSize).forEach((item) => {
      const card = document.createElement("div");
      card.className = "vocab-item";
      const left = document.createElement("div");
      const top = document.createElement("div");
      const w = document.createElement("span");
      w.className = "vocab-word";
      w.textContent = item.word;
      top.className = "vocab-title";
      top.appendChild(w);
      if (item.phonetic) {
        const ph = document.createElement("span");
        ph.className = "vocab-phon";
        ph.textContent = `/${item.phonetic}/`;
        top.appendChild(ph);
      }
      const mean = document.createElement("div");
      mean.className = "vocab-mean";
      mean.textContent = item.meaning;
      left.append(top);
      if (study.getAttribute("aria-pressed") === "true" && item.meaning) {
        const reveal = document.createElement("button");
        reveal.className = "vocab-reveal";
        mean.hidden = true;
        reveal.setAttribute("aria-expanded", "false");
        reveal.textContent = t("show_meaning");
        reveal.addEventListener("click", () => {
          mean.hidden = !mean.hidden;
          reveal.setAttribute("aria-expanded", String(!mean.hidden));
          reveal.textContent = t(mean.hidden ? "show_meaning" : "hide_meaning");
        });
        left.append(reveal);
      }
      left.append(mean);
      if (item.sentence) {
        const sent = document.createElement("div");
        sent.className = "vocab-sent";
        sent.textContent = `"${item.sentence}"`;
        left.appendChild(sent);
      }
      const jumpHref = buildTimestampUrl(item.videoUrl, item.timeSec);
      if (jumpHref) {
        const link = document.createElement("a");
        link.className = "vocab-link";
        link.href = jumpHref;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        const secs = Math.floor(item.timeSec || 0);
        const stamp = secs > 0 ? " " + Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0") : "";
        link.append(icon("play"), t("vb_jump_video") + stamp);
        left.appendChild(link);
      }

      const btns = document.createElement("div");
      btns.className = "vocab-btns";
      const speak = document.createElement("button");
      speak.setAttribute("aria-label", t("speak_action") + " " + item.word);
      speak.className = "icon-btn";
      speak.append(icon("speaker"));
      speak.addEventListener("click", () => {
        speakText(item.word, inferSpeechLang(item.word, item.lang || ""), { sendBgMessage, localOnly: restrictCloud(store.settings) });
      });
      const del = document.createElement("button");
      del.setAttribute("aria-label", t("delete_action") + " " + item.word);
      del.className = "icon-btn danger";
      del.append(icon("trash"));
      del.addEventListener("click", async () => {
        try {
          await deleteSavedWord(item.word, item.savedAt);
          render();
        } catch (err) {
          showToast(t(saveErrorKey(err)));
        }
      });
      btns.append(speak, del);
      card.append(left, btns);
      container.appendChild(card);
    });
  }

  if (vocabSearchEl) {
    vocabSearchEl.addEventListener("input", () => {
      page = 0;
      store.vocabSearchQuery = vocabSearchEl.value.trim().toLowerCase();
      render();
    });
  }

  document.getElementById("btn-clear-vocab")?.addEventListener("click", async () => {
    if (!await confirmChange({
      title: t("vb_clear"), message: t("vb_confirm_clear"), accept: t("vb_clear"), destructive: true
    })) return;
    try {
      await clearSavedWords();
      render();
    } catch (err) {
      showToast(t(saveErrorKey(err)));
    }
  });

  document.getElementById("btn-export-csv")?.addEventListener("click", async () => {
    const list = await getSavedWords();
    const csvRows = ["Word,Phonetic,Meaning,Sentence,Language,VideoURL"];
    list.forEach((x) => {
      const esc = (s) => `"${String(s || "").replace(/"/g, '""')}"`;
      csvRows.push([esc(x.word), esc(x.phonetic), esc(x.meaning), esc(x.sentence), esc(x.lang), esc(x.videoUrl)].join(","));
    });
    triggerTextDownload("polysub-vocab.csv", "\uFEFF" + csvRows.join("\n"), "text/csv;charset=utf-8");
  });

  return { render };
}
