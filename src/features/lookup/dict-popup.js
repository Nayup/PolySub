import { icon } from "../ui-shared/icons.js";
import { restrictCloud } from "../../core/constants.js";
import { saveErrorKey } from "../../core/save-feedback.js";
import { MSG } from "../../core/messages.js";
import { inferSpeechLang } from "../../core/language.js";
import { SHADOW_POPUP_CSS } from "../../effects/shadow-styles.js";
import { speakText } from "./speech.js";

function appendHighlightedExample(parentEl, sentence, targetWord) {
  const s = String(sentence || "");
  const w = String(targetWord || "").trim();
  const isSingleCjk = w.length === 1 && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(w);
  if (!w || (w.length < 2 && !isSingleCjk)) {
    parentEl.textContent = s;
    return;
  }
  const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${escaped})`, "gi");
  const parts = s.split(re);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      const mark = document.createElement("mark");
      mark.className = "lt-popup-ex-mark";
      mark.textContent = part;
      parentEl.appendChild(mark);
    } else {
      parentEl.appendChild(document.createTextNode(part));
    }
  }
}

export function createDictPopup({
  store,
  sendBgMessage,
  appendSavedWord,
  deleteSavedWord,
  getSavedWords,
  defaultSiteLang = "auto",
  t,
  onEnsureOverlay
}) {
  let popupHost = null;
  let popupShadow = null;
  let popupEl = null;

  function applyTheme() {
    popupEl?.classList.toggle("theme-classic", store.config.settings.theme === "classic");
  }

  function mountPopupHostForFullscreen() {
    if (!popupHost || !document.body) return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    const targetParent = fsEl || document.body;
    if (popupHost.parentNode !== targetParent) {
      targetParent.appendChild(popupHost);
    }
  }

  document.addEventListener("fullscreenchange", mountPopupHostForFullscreen);
  document.addEventListener("webkitfullscreenchange", mountPopupHostForFullscreen);

  function ensurePopupHost() {
    if (!document.body) return;
    if (!popupHost) {
      popupHost = document.createElement("div");
      popupHost.id = "polysub-popup-host";
      popupShadow = popupHost.attachShadow({ mode: "open" });

      const pStyle = document.createElement("style");
      pStyle.textContent = SHADOW_POPUP_CSS;
      popupEl = document.createElement("div");
      popupEl.id = "lt-dict-popup";
      popupEl.className = "ps-theme";
      window.addEventListener("resize", () => {
        if (popupEl.style.display !== "none") positionPopupNearRect(lastAnchor);
      });
      popupEl.setAttribute("role", "dialog");
      popupEl.setAttribute("aria-label", t("sc_click"));
      popupEl.addEventListener("keydown", e => {
        if (e.key === "Escape" && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          hide();
        }
      });
      popupEl.style.display = "none";
      popupShadow.append(pStyle, popupEl);

      mountPopupHostForFullscreen();

      document.addEventListener("click", (e) => {
        if (!popupEl || popupEl.style.display === "none") return;
        const path = typeof e.composedPath === "function" ? e.composedPath() : [e.target];
        const clickedInsidePopup = path.includes(popupEl);
        const clickedWord = path.some((n) => n?.classList?.contains?.("lt-word"));
        if (!clickedInsidePopup && !clickedWord) {
          hide();
        }
      });

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && popupEl && popupEl.style.display !== "none") {
          hide();
        }
      });
    } else {
      mountPopupHostForFullscreen();
    }
  }

  let lookupId = 0;
  let returnTo;
  function hide() {
    lookupId++;
    if (popupShadow?.activeElement) returnTo?.focus({ preventScroll: true });
    returnTo = null;
    if (popupEl) popupEl.style.display = "none";
  }

  let lastAnchor;
  function positionPopupNearRect(rect) {
    if (!popupEl || !rect) return;
    lastAnchor = rect;
    mountPopupHostForFullscreen();
    popupEl.style.visibility = "hidden";
    popupEl.style.display = "block";
    const popRect = popupEl.getBoundingClientRect();
    const popW = popRect.width || 280;
    const popH = popRect.height || 140;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1000;
    const vh = window.innerHeight || document.documentElement.clientHeight || 700;

    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(10, Math.min(vw - popW - 10, left));

    let top = rect.top - popH - 10;
    if (top < 10) {
      top = Math.min(vh - popH - 10, rect.bottom + 10);
    }
    top = Math.max(10, top);

    popupEl.style.left = `${Math.round(left)}px`;
    popupEl.style.top = `${Math.round(top)}px`;
    popupEl.style.visibility = "visible";
  }

  function createCloseBtn() {
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "lt-speak-btn lt-close-btn";
    closeBtn.append(icon("close"));
    closeBtn.title = t("close_panel");
    closeBtn.setAttribute("aria-label", t("close_panel"));
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      hide();
    });
    return closeBtn;
  }

  function renderSimpleStatus(message) {
    popupEl.textContent = "";
    const row = document.createElement("div");
    row.className = "lt-popup-status-row";
    const msgEl = document.createElement("span");
    msgEl.textContent = message;
    row.append(msgEl, createCloseBtn());
    row.setAttribute("role", "status");
    popupEl.appendChild(row);
    if (returnTo) row.querySelector("button").focus({ preventScroll: true });
  }

  function handleWordClick(rawWord, targetRect, contextSentence = "") {
    if (!store.canProcess()) return;
    const id = ++lookupId;
    if (store.playback.videoEl && !store.playback.videoEl.paused) {
      store.playback.videoEl.pause();
    }
    const cleanWord = String(rawWord || "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").trim();
    if (!cleanWord) return;

    if (typeof onEnsureOverlay === "function") onEnsureOverlay();
    ensurePopupHost();
    if (!popupEl) return;

    applyTheme();
    popupEl.setAttribute("aria-label", cleanWord);
    popupEl.scrollTop = 0;
    const focus = document.activeElement?.shadowRoot?.activeElement;
    returnTo = focus?.matches(".lt-word, .lt-lookup-line") ? focus : null;
    renderSimpleStatus("...");
    positionPopupNearRect(targetRect);
    if (returnTo) popupEl.querySelector("button").focus({ preventScroll: true });

    const selection = store.track.selection;
    const sourceLang = (store.track.currentLang || defaultSiteLang || "auto").replace(/^ai-/, "");
    const tl = store.config.settings.targetLang || "vi";

    const savedWordsPromise = typeof getSavedWords === "function"
      ? getSavedWords().catch(() => [])
      : Promise.resolve([]);

    Promise.all([
      sendBgMessage({
        type: MSG.TRANSLATE_WORD,
        text: cleanWord,
        contextSentence,
        sourceLang,
        targetLang: tl
      }),
      savedWordsPromise
    ])
      .then(([res, savedWords]) => {
        if (lookupId !== id || selection !== store.track.selection || !store.canProcess()) return;
        const focusResult = !!popupShadow.activeElement;
        popupEl.textContent = "";
        if (!res || !res.success) {
          renderSimpleStatus(t("status_word_err") + (res?.error ? ` (${res.error})` : "."));
          positionPopupNearRect(targetRect);
          return;
        }
        const header = document.createElement("div");
        header.className = "lt-popup-header";
        const wordTitle = document.createElement("strong");
        wordTitle.textContent = cleanWord;

        const actionBtns = document.createElement("div");
        actionBtns.className = "lt-popup-actions";

        const resolvedSpeakLang = inferSpeechLang(
          cleanWord,
          res.detectedLang || "",
          sourceLang,
          defaultSiteLang !== "auto" ? defaultSiteLang : "en-US"
        );

        let isSaved = Array.isArray(savedWords) &&
          savedWords.some((item) => String(item?.word || "").toLowerCase() === cleanWord.toLowerCase());
        let isBusy = false;

        const saveBtn = document.createElement("button");
        saveBtn.className = "lt-speak-btn lt-save-word";
        const syncSaveBtn = () => {
          saveBtn.textContent = isSaved ? "★" : "☆";
          saveBtn.classList.toggle("saved", isSaved);
          saveBtn.setAttribute("aria-pressed", String(isSaved));
          const label = isSaved ? t("unsave_word") : t("save_word");
          saveBtn.title = label;
          saveBtn.setAttribute("aria-label", label);
        };
        syncSaveBtn();

        const saveStatus = document.createElement("div");
        saveStatus.className = "lt-save-status";
        saveStatus.setAttribute("role", "status");
        saveBtn.addEventListener("click", async () => {
          if (isBusy) return;
          if (isSaved && typeof deleteSavedWord !== "function") return;
          isBusy = true;
          saveBtn.setAttribute("aria-busy", "true");
          saveStatus.textContent = "";
          saveStatus.classList.remove("saved", "unsaved");
          try {
            if (!isSaved) {
              await appendSavedWord({
                word: cleanWord,
                meaning: res.translation,
                phonetic: res.phonetic || "",
                sentence: contextSentence || "",
                lang: resolvedSpeakLang,
                videoUrl: location.href,
                timeSec: store.playback.videoEl ? Math.floor(store.playback.videoEl.currentTime || 0) : null
              });
              isSaved = true;
              syncSaveBtn();
              saveStatus.textContent = t("saved_word");
              saveStatus.classList.add("saved");
            } else {
              await deleteSavedWord(cleanWord);
              isSaved = false;
              syncSaveBtn();
              saveStatus.textContent = t("unsaved_word");
              saveStatus.classList.add("unsaved");
            }
            if (lookupId === id) positionPopupNearRect(targetRect);
          } catch (err) {
            saveStatus.textContent = t(saveErrorKey(err));
            if (lookupId === id) positionPopupNearRect(targetRect);
          } finally {
            isBusy = false;
            saveBtn.removeAttribute("aria-busy");
          }
        });

        const speakBtn = document.createElement("button");
        speakBtn.className = "lt-speak-btn lt-play-word";
        speakBtn.append(icon("speaker"));
        speakBtn.title = t("speak_action") + " (" + resolvedSpeakLang + ")";
        speakBtn.setAttribute("aria-label", t("speak_action"));
        speakBtn.addEventListener("click", () => {
          speakText(cleanWord, resolvedSpeakLang, { sendBgMessage, localOnly: restrictCloud(store.config.settings) });
        });

        actionBtns.append(saveBtn, speakBtn, createCloseBtn());
        header.append(wordTitle, actionBtns);
        popupEl.append(header, saveStatus);
        if (focusResult) saveBtn.focus({ preventScroll: true });

        if (res.phonetic) {
          const phon = document.createElement("div");
          phon.className = "lt-popup-phonetic";
          phon.textContent = `/${res.phonetic}/`;
          popupEl.appendChild(phon);
        }
        const mainMean = document.createElement("div");
        mainMean.className = "lt-popup-meaning";
        mainMean.textContent = res.translation;
        popupEl.appendChild(mainMean);

        if (res.aiContextNote) {
          const aiBox = document.createElement("div");
          aiBox.className = "lt-popup-ai";
          aiBox.textContent = res.aiContextNote;
          popupEl.appendChild(aiBox);
        }

        if (res.dictEntries?.length > 0) {
          const dictBox = document.createElement("div");
          dictBox.className = "lt-popup-dict";
          res.dictEntries.forEach((entry) => {
            const row = document.createElement("div");
            const pos = document.createElement("em");
            pos.textContent = `${entry.pos}: `;
            row.append(pos, document.createTextNode(entry.terms));
            dictBox.appendChild(row);
          });
          popupEl.appendChild(dictBox);
        }

        if (Array.isArray(res.examples) && res.examples.length > 0) {
          const exBox = document.createElement("div");
          exBox.className = "lt-popup-examples";
          const exTitle = document.createElement("div");
          exTitle.className = "lt-popup-ex-title";
          exTitle.textContent = t("dict_examples");
          exBox.appendChild(exTitle);

          res.examples.slice(0, 2).forEach((ex) => {
            if (!ex || !ex.orig) return;
            const item = document.createElement("div");
            item.className = "lt-popup-ex-item";

            const row = document.createElement("div");
            row.className = "lt-popup-ex-row";
            const orig = document.createElement("span");
            orig.className = "lt-popup-ex-orig";
            appendHighlightedExample(orig, ex.orig, cleanWord);

            const exSpeak = document.createElement("button");
            exSpeak.type = "button";
            exSpeak.className = "lt-popup-ex-speak";
            exSpeak.append(icon("speaker"));
            exSpeak.title = speakBtn.title;
            exSpeak.setAttribute("aria-label", t("speak_action") + " " + ex.orig);
            exSpeak.addEventListener("click", (ev) => {
              ev.stopPropagation();
              speakText(ex.orig, resolvedSpeakLang, { sendBgMessage, localOnly: restrictCloud(store.config.settings) });
            });

            row.append(orig, exSpeak);
            item.appendChild(row);

            if (ex.trans) {
              const trans = document.createElement("div");
              trans.className = "lt-popup-ex-trans";
              trans.textContent = ex.trans;
              item.appendChild(trans);
            }
            exBox.appendChild(item);
          });
          popupEl.appendChild(exBox);
        }
        positionPopupNearRect(targetRect);
      })
      .catch((err) => {
        if (lookupId !== id || selection !== store.track.selection || !store.canProcess()) return;
        renderSimpleStatus(`${t("status_conn_err")}: ${err?.message || ""}`);
        positionPopupNearRect(targetRect);
      });
  }

  return {
    applyTheme,
    ensurePopupHost,
    mountPopupHostForFullscreen,
    handleWordClick,
    hide
  };
}
