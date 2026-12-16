import { sleep } from "../../platform/api.js";
import { isCjkLanguageOrText } from "../../core/language.js";
import { splitMarkedTranslation } from "../../core/translator-utils.js";
import { safeFetchJson, withRetry } from "../http.js";

export async function translateGoogleSingle(text, sl = "auto", tl = "vi", withDict = false, withRomaji = false) {
  let dt = "&dt=t";
  if (withDict) dt += "&dt=bd&dt=rm&dt=ex";
  else if (withRomaji) dt += "&dt=rm";
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl || "auto")}&tl=${encodeURIComponent(tl || "vi")}${dt}&q=${encodeURIComponent(text)}`;
  return await withRetry(() => safeFetchJson(url, {}, 12000, "Google"));
}

export async function translateGooglePost(texts, sl, tl) {
  const params = new URLSearchParams();
  texts.forEach((t) => params.append("q", t.replace(/\n+/g, " ").trim()));
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sl || "auto")}&tl=${encodeURIComponent(tl || "vi")}`;
  const data = await withRetry(() =>
    safeFetchJson(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString()
      },
      12000,
      "Google POST"
    )
  );
  if (Array.isArray(data) && data.length === texts.length) {
    return data.map((item) => (Array.isArray(item) ? String(item[0] || "") : String(item || "")).trim());
  }
  throw new Error("Google POST mismatch");
}

export async function translateGoogleBatch(texts, sl, tl) {
  if (texts.length === 1) {
    const d = await translateGoogleSingle(texts[0], sl, tl, false);
    return [d[0]?.map((item) => item?.[0] || "").join("").trim() || ""];
  }

  try {
    return await translateGooglePost(texts, sl, tl);
  } catch (err) {
    if (err.status === 429) throw err;
  }

  const joined = texts.map((t, idx) => (idx === 0 ? t : `\n[[${idx}]]\n${t}`).replace(/\r/g, "")).join("");
  const data = await translateGoogleSingle(joined, sl, tl, false);
  const translatedFull = data[0]?.map((item) => item?.[0] || "").join("") || "";
  const marked = splitMarkedTranslation(translatedFull, texts.length, texts);
  if (marked) return marked;

  const fbJoined = texts.map((t) => t.replace(/\n+/g, " ")).join("\n");
  const fbData = await translateGoogleSingle(fbJoined, sl, tl, false);
  const fbFull = fbData[0]?.map((item) => item?.[0] || "").join("") || "";
  const lines = fbFull.split("\n").map((s) => s.trim());
  if (lines.length === texts.length && lines.every((p, i) => p || !texts[i].trim())) return lines;

  const singleResults = [];
  for (const t of texts) {
    const d = await translateGoogleSingle(t, sl, tl, false);
    singleResults.push(d[0]?.map((item) => item?.[0] || "").join("").trim() || "");
    await sleep(120);
  }
  return singleResults;
}

export async function fetchPhoneticsBatch(texts, sl, tl) {
  const out = new Array(texts.length).fill("");
  const cjkIdx = [];
  const cjkTexts = [];
  texts.forEach((t, i) => {
    if (t && isCjkLanguageOrText(sl, t)) {
      cjkIdx.push(i);
      cjkTexts.push(t.replace(/\n+/g, " ").trim());
    }
  });
  if (cjkTexts.length === 0) return out;

  try {
    const joined = cjkTexts.join("\n");
    const data = await translateGoogleSingle(joined, sl || "auto", tl || "en", false, true);
    const rmRow = Array.isArray(data?.[0])
      ? data[0].find((item) => Array.isArray(item) && typeof item[3] === "string" && item[3].trim())
      : null;
    if (rmRow && rmRow[3]) {
      const rmLines = rmRow[3].split("\n").map((s) => s.trim());
      if (rmLines.length === cjkTexts.length) {
        cjkIdx.forEach((origI, k) => {
          out[origI] = rmLines[k] || "";
        });
        return out;
      }
    }
    if (cjkTexts.length <= 5) {
      for (let k = 0; k < cjkTexts.length; k++) {
        try {
          const d = await translateGoogleSingle(cjkTexts[k], sl || "auto", tl || "en", false, true);
          const item = Array.isArray(d?.[0])
            ? d[0].find((row) => Array.isArray(row) && typeof row[3] === "string" && row[3].trim())
            : null;
          if (item) out[cjkIdx[k]] = item[3].trim();
        } catch {}
      }
    }
  } catch {}
  return out;
}

export const googleProvider = {
  id: "google",
  isAI: false,
  translateBatch: (texts, sl, tl) => translateGoogleBatch(texts, sl, tl)
};
