import { LANG_NAMES } from "../../core/constants.js";
import { buildBatchPrompt, extractJsonArray, getProviderModel } from "../../core/translator-utils.js";
import { callGemini } from "./gemini.js";
import { callOpenAICompatible } from "./openai-compat.js";
import { callOllama } from "./ollama.js";

export async function runAIText(prompt, settings, expectJson = false) {
  const p = settings.provider;
  if (p === "gemini") return await callGemini(prompt, settings, expectJson);
  if (p === "groq") {
    const key = settings.groqKey?.trim();
    if (!key) throw new Error("Chưa nhập Groq API Key");
    return await callOpenAICompatible(
      prompt,
      "https://api.groq.com/openai/v1/chat/completions",
      key,
      getProviderModel(p, settings),
      "Groq", settings.signal
    );
  }
  if (p === "ollama") return await callOllama(prompt, settings);
  if (p === "custom") {
    const url = settings.customUrl?.trim();
    if (!url) throw new Error("Chưa nhập Custom API URL");
    return await callOpenAICompatible(
      prompt,
      url,
      settings.customKey?.trim(),
      getProviderModel(p, settings),
      "Custom AI", settings.signal
    );
  }
  throw new Error("Trình dịch AI không hợp lệ");
}

export async function translateAIBatch(texts, tl, settings, depth = 0) {
  const prompt = buildBatchPrompt(texts, tl, settings.customPrompt, LANG_NAMES, {
    translationStyle: settings.translationStyle,
    videoTitle: settings.batchContext?.videoTitle,
    prevContext: settings.batchContext?.prevContext
  });
  const raw = await runAIText(prompt, settings, true);
  try {
    return extractJsonArray(raw, texts.length);
  } catch (err) {
    // Exact length preserves alignment. Let the service retry only bad rows.
    if (err.code === "INVALID_ROW") return err.values;
    if (texts.length > 1 && depth < 2) {
      const mid = Math.ceil(texts.length / 2);
      const left = await translateAIBatch(texts.slice(0, mid), tl, settings, depth + 1);
      const right = await translateAIBatch(texts.slice(mid), tl, settings, depth + 1);
      return [...left, ...right];
    }
    if (texts.length === 1) {
      const langName = LANG_NAMES[tl] || tl;
      const simpleRaw = await runAIText(
        `Dịch đúng câu phụ đề sau sang ${langName}, chỉ trả về bản dịch không giải thích:\n${texts[0]}`,
        settings,
        false
      );
      if (typeof simpleRaw !== "string" || /^\s*(?:\[|\{|null\s*$)/.test(simpleRaw)) return [""];
      return [simpleRaw.trim().replace(/^["']|["']$/g, "")];
    }
    throw err;
  }
}

export function createAIProvider(id) {
  return {
    id,
    isAI: true,
    translateBatch: (texts, _sl, tl, settings = {}) =>
      translateAIBatch(texts, tl, { ...settings, provider: id }),
    runText: (prompt, settings = {}, expectJson = false) =>
      runAIText(prompt, { ...settings, provider: id }, expectJson)
  };
}
