(function (root) {
  function isAllowedBiliSubUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
    try {
      const normalized = rawUrl.startsWith("//") ? "https:" + rawUrl : rawUrl.trim();
      const u = new URL(normalized);
      if (u.protocol !== "https:") return false;
      if (u.username || u.password) return false;
      const host = u.hostname.toLowerCase();
      return (
        host === "hdslb.com" ||
        host.endsWith(".hdslb.com") ||
        host === "bilibili.com" ||
        host.endsWith(".bilibili.com")
      );
    } catch {
      return false;
    }
  }

  function hashString(str) {
    const s = String(str || "");
    if (!s) return "0";
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function getProviderModel(provider, settings = {}) {
    if (provider === "gemini") return (settings.geminiModel || "gemini-2.5-flash").trim();
    if (provider === "groq") return (settings.groqModel || "llama-3.3-70b-versatile").trim();
    if (provider === "ollama") return (settings.ollamaModel || "qwen2.5:7b").trim();
    if (provider === "custom") return `${(settings.customUrl || "").trim()}|${(settings.customModel || "gpt-4o-mini").trim()}`;
    return "";
  }

  function buildTranslationCacheKey(provider, settings, sl, tl, text, needPhonetic = false) {
    const model = getProviderModel(provider, settings);
    const isAI = ["gemini", "groq", "ollama", "custom"].includes(provider);
    const promptHash = isAI ? hashString(settings?.customPrompt || "") : "0";
    const phFlag = needPhonetic ? "p1" : "p0";
    return `${provider}|${model}|${promptHash}|${phFlag}|${sl || "auto"}|${tl || "vi"}|${text}`;
  }

  function dedupeBatchTexts(texts) {
    const uniqueTexts = [];
    const seen = new Map();
    const indexMap = [];
    for (let i = 0; i < texts.length; i++) {
      const t = String(texts[i] ?? "");
      if (seen.has(t)) {
        indexMap.push(seen.get(t));
      } else {
        const idx = uniqueTexts.length;
        seen.set(t, idx);
        uniqueTexts.push(t);
        indexMap.push(idx);
      }
    }
    return { uniqueTexts, indexMap };
  }

  function buildBatchPrompt(texts, targetLangCode = "vi", customPrompt = "", langNames = {}) {
    const targetLangName = langNames[targetLangCode] || targetLangCode;
    const instruction = customPrompt?.trim()
      ? customPrompt.replace(/\{\{targetLang\}\}/gi, targetLangName)
      : `Bạn là chuyên gia dịch thuật phụ đề và lời bài hát. Hãy dịch danh sách các dòng thoại/lời bài hát sau sang ${targetLangName}. Lưu ý: một số dòng có thể là phụ đề tự động (ASR) bị nghe nhầm từ đồng âm (ví dụ "son" thay vì "sun") hoặc cắt câu lửng; hãy đọc ngữ cảnh liền mạch của cả đoạn trước và sau để hiểu đúng nghĩa thật rồi dịch thật tự nhiên, mượt mà và đúng sắc thái.`;

    return `${instruction}

Quy tắc định dạng BẮT BUỘC: Trả về DUY NHẤT một JSON array chứa đúng ${texts.length} chuỗi bản dịch tương ứng theo đúng thứ tự. Không gộp dòng, không bỏ dòng, không thêm giải thích hay markdown.

Danh sách đầu vào (${texts.length} dòng):
${JSON.stringify(texts)}`;
  }

  function extractJsonArray(rawText, expectedLength) {
    let cleaned = String(rawText || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start !== -1 && end !== -1 && end > start) cleaned = cleaned.slice(start, end + 1);
    const arr = JSON.parse(cleaned);
    if (!Array.isArray(arr)) throw new Error("AI không trả về mảng JSON");
    if (arr.length !== expectedLength) {
      const err = new Error(`AI trả sai số dòng (${arr.length}/${expectedLength})`);
      err.code = "LENGTH_MISMATCH";
      throw err;
    }
    return arr.map((item) => (typeof item === "string" ? item.trim() : String(item ?? "").trim()));
  }

  function parseRetryAfterMs(headerVal) {
    if (!headerVal) return 0;
    const sec = Number(headerVal);
    if (Number.isFinite(sec) && sec > 0) return Math.min(8000, Math.round(sec * 1000));
    const dt = Date.parse(headerVal);
    if (!Number.isNaN(dt)) {
      const diff = dt - Date.now();
      if (diff > 0) return Math.min(8000, diff);
    }
    return 0;
  }

  const exported = {
    isAllowedBiliSubUrl,
    hashString,
    getProviderModel,
    buildTranslationCacheKey,
    dedupeBatchTexts,
    buildBatchPrompt,
    extractJsonArray,
    parseRetryAfterMs
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.DuazShared = Object.assign(root.DuazShared || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : self);
