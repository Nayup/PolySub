import { getProviderModel } from "../../core/translator-utils.js";
import { safeFetchJson, withRetry } from "../http.js";

export async function callGemini(prompt, settings, expectJson = false) {
  const key = settings.geminiKey?.trim();
  if (!key) throw new Error("Chưa nhập Gemini API Key");
  const model = getProviderModel("gemini", settings);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } };
  if (expectJson) body.generationConfig.responseMimeType = "application/json";
  const data = await withRetry(
    () =>
      safeFetchJson(
        url,
        {
          method: "POST", signal: settings.signal,
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": key
          },
          body: JSON.stringify(body)
        },
        25000,
        "Gemini"
      ),
    { maxRetries: 2, baseDelayMs: 1200 }
  );
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}
