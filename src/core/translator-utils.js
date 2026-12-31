import { DEFAULT_SETTINGS, providerConfig } from "./constants.js";

export function isAllowedBiliSubUrl(rawUrl) {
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

export function hashString(str) {
  const s = String(str || "");
  if (!s) return "0";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function getProviderModel(provider, settings = {}) {
  const def = providerConfig(provider);
  const field = def?.modelKey;
  return field ? settings[field]?.trim() || def.emptyModel || DEFAULT_SETTINGS[field] || "" : "";
}

function endpointKey(provider, settings) {
  const def = providerConfig(provider);
  if (!def?.urlKey) return "";
  let raw = settings[def.urlKey]?.trim() || DEFAULT_SETTINGS[def.urlKey] || "";
  if (def.baseUrl) raw = raw.replace(/\/+$/, "");
  try {
    const url = new URL(raw);
    url.hash = "";
    // Endpoint paths and query parameters may contain credentials.
    return hashString(url.href);
  } catch {
    return hashString(raw);
  }
}

export function translationConfigKey(provider, settings = {}, sl, tl, needPhonetic = false, ipaAccent = "auto") {
  const isAI = providerConfig(provider)?.isAI;
  const styleTag = isAI
    ? (settings.translationStyle && settings.translationStyle !== "natural"
        ? `${settings.translationStyle}:${hashString(settings.customPrompt)}`
        : hashString(settings.customPrompt))
    : "";
  return JSON.stringify([
    needPhonetic ? 4 : 3, provider, endpointKey(provider, settings), getProviderModel(provider, settings),
    settings.allowCloudForLocal === true, styleTag, settings.fallbackProvider || "auto",
    sl || "auto", tl || "vi", needPhonetic ? ipaAccent : ""
  ]);
}

export function buildTranslationCacheKey(provider, settings, sl, tl, text, needPhonetic = false, ipaAccent = "auto") {
  return translationConfigKey(provider, settings, sl, tl, needPhonetic, ipaAccent) + "|" + text;
}

export function dedupeBatchTexts(texts) {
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

function buildStyleInstruction(targetLangName, style = "natural") {
  if (style === "dubbing") {
    return [
      `Bạn là biên tập viên thuyết minh và lồng tiếng chuyên nghiệp sang ${targetLangName}.`,
      "Quy tắc biên tập lời thoại chuẩn văn nói tự nhiên khi phát thành tiếng:",
      "1. TUYỆT ĐỐI tránh văn phong dịch máy word-by-word cứng nhắc (không mở đầu gượng bằng \"Nó là...\", tránh lạm dụng bị động \"bị/được... bởi\", lược bỏ đại từ lặp thừa \"bạn... bạn...\" khi câu đã rõ chủ ngữ).",
      "2. Việt hóa mượt mà thành ngữ và khẩu ngữ (như \"end up\", \"make sense\", \"on foot\", \"figure out\", \"pretty much\") sang cách nói đời thường sinh động.",
      "3. Viết GỌN Ý, SÚC TÍCH, êm tai và vừa miệng đọc để thời lượng câu thuyết minh khớp nhịp nói gốc trong video, không dịch rườm rà dài dòng.",
      "4. Giữ đại từ xưng hô tự nhiên và nhất quán xuyên suốt theo chủ đề video và mạch thoại trước đó (ví dụ vlog/chia sẻ/bài giảng ưu tiên \"mình – các bạn\" hoặc lược chủ ngữ; đối thoại/phỏng vấn dùng \"tôi – bạn\" / \"mình – cậu\" hợp ngữ cảnh).",
      "5. Nếu phụ đề gốc là ASR bị nghe nhầm từ đồng âm hoặc ngắt câu lửng, hãy dựa vào ngữ cảnh liền trước/sau để hiểu đúng ý thật."
    ].join("\n");
  }
  if (style === "study") {
    return [
      `Bạn là chuyên gia dịch phụ đề hỗ trợ học ngoại ngữ sang ${targetLangName}.`,
      "Hãy dịch chính xác, rõ nghĩa và giữ tương đối sát cấu trúc mệnh đề câu gốc để người học dễ đối chiếu từ vựng/ngữ pháp, đồng thời vẫn diễn đạt đúng ngữ pháp tự nhiên (dịch đúng nghĩa thành ngữ và tự sửa từ đồng âm ASR nghe nhầm theo ngữ cảnh)."
    ].join("\n");
  }
  return [
    `Bạn là biên tập viên dịch phụ đề bản ngữ sang ${targetLangName}.`,
    "Quy tắc dịch mượt mà, tự nhiên như người bản xứ nói chuyện:",
    "1. Tránh lối dịch máy word-by-word cứng nhắc (hạn chế mở đầu bằng \"Nó...\", tránh câu bị động gượng \"bị/được\", lược bỏ đại từ lặp thừa).",
    "2. Chuyển thành ngữ và cụm khẩu ngữ sang cách diễn đạt đời thường, trôi chảy, đúng sắc thái cảm xúc của người nói.",
    "3. Chọn xưng hô tự nhiên và giữ thống nhất xuyên suốt theo chủ đề video cùng các câu liền trước.",
    "4. Một số dòng có thể là phụ đề tự động (ASR) bị nghe nhầm từ đồng âm (ví dụ \"son\" thay vì \"sun\") hoặc cắt câu lửng; hãy đọc ngữ cảnh liền mạch của cả đoạn trước và sau để hiểu đúng nghĩa thật."
  ].join("\n");
}

export function buildBatchPrompt(texts, targetLangCode = "vi", customPrompt = "", langNames = {}, options = {}) {
  const targetLangName = langNames[targetLangCode] || targetLangCode;
  const style = options?.translationStyle || "natural";
  const instruction = customPrompt?.trim()
    ? customPrompt.replace(/\{\{targetLang\}\}/gi, targetLangName)
    : buildStyleInstruction(targetLangName, style);

  const videoTitle = typeof options?.videoTitle === "string" ? options.videoTitle.trim().slice(0, 160) : "";
  const prevContext = Array.isArray(options?.prevContext)
    ? options.prevContext
        .filter((item) => item && typeof item.orig === "string" && item.orig.trim())
        .slice(-3)
    : [];

  let contextBlock = "";
  if (videoTitle || prevContext.length) {
    const parts = [
      "\nNgữ cảnh tham khảo (CHỈ DÙNG ĐỂ HIỂU CHỦ ĐỀ & GIỮ XƯNG HÔ NHẤT QUÁN — TUYỆT ĐỐI KHÔNG DỊCH LẠI HOẶC ĐƯA VÀO MẢNG KẾT QUẢ):"
    ];
    if (videoTitle) parts.push(`- Tiêu đề video: ${JSON.stringify(videoTitle)}`);
    if (prevContext.length) {
      parts.push("- Các câu liền trước:");
      for (const row of prevContext) {
        const orig = row.orig.trim().slice(0, 180);
        const trans = typeof row.trans === "string" && row.trans.trim() ? ` => ${JSON.stringify(row.trans.trim().slice(0, 180))}` : "";
        parts.push(`  • ${JSON.stringify(orig)}${trans}`);
      }
    }
    contextBlock = "\n" + parts.join("\n");
  }

  return `${instruction}${contextBlock}

Quy tắc định dạng BẮT BUỘC: Trả về DUY NHẤT một JSON array chứa đúng ${texts.length} chuỗi bản dịch tương ứng theo đúng thứ tự của Danh sách đầu vào bên dưới. Không gộp dòng, không bỏ dòng, không thêm giải thích hay markdown.

Danh sách đầu vào (${texts.length} dòng):
${JSON.stringify(texts)}`;
}

export function translationText(value) {
  return typeof value === "string" && value.trim() !== "[object Object]" ? value.trim() : "";
}

export function extractJsonArray(rawText, expectedLength) {
  if (typeof rawText !== "string") throw new Error("Invalid AI response");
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
  const values = arr.map(translationText);
  if (values.some((value) => !value)) {
    throw Object.assign(new Error("Invalid translation row"), { code: "INVALID_ROW", values });
  }
  return values;
}

export function parseRetryAfterMs(headerVal, capMs = 8000) {
  if (!headerVal) return 0;
  const sec = Number(headerVal);
  if (Number.isFinite(sec) && sec > 0) return Math.min(capMs, Math.round(sec * 1000));
  const dt = Date.parse(headerVal);
  if (!Number.isNaN(dt)) {
    const diff = dt - Date.now();
    if (diff > 0) return Math.min(capMs, diff);
  }
  return 0;
}

export function splitMarkedTranslation(translatedFull, expectedCount, originalTexts) {
  const parts = [];
  let cursor = 0;
  let valid = true;
  for (let i = 1; i < expectedCount; i++) {
    const regex = new RegExp(`\\[\\[\\s*${i}\\s*\\]\\]`);
    const match = regex.exec(translatedFull.slice(cursor));
    if (!match) {
      valid = false;
      break;
    }
    parts.push(translatedFull.slice(cursor, cursor + match.index).trim());
    cursor += match.index + match[0].length;
  }
  if (valid) {
    parts.push(translatedFull.slice(cursor).trim());
    if (parts.length === expectedCount && parts.every((p, i) => p || !originalTexts[i].trim())) {
      return parts;
    }
  }
  return null;
}

export function getFallbackChain(primaryProvider, fallbackSetting = "auto") {
  if (fallbackSetting === "none") return [];
  if (fallbackSetting === "google") return primaryProvider === "google" ? [] : ["google"];
  if (fallbackSetting === "microsoft") return primaryProvider === "microsoft" ? [] : ["microsoft"];
  if (primaryProvider === "google") return ["microsoft", "mymemory"];
  return ["google"];
}
