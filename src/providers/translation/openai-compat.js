import { safeFetchJson, withRetry } from "../http.js";

export async function callOpenAICompatible(prompt, endpoint, apiKey, model, label = "AI", signal) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const data = await withRetry(
    () =>
      safeFetchJson(
        endpoint,
        {
          method: "POST", signal,
          headers,
          body: JSON.stringify({
            model,
            temperature: 0.2,
            messages: [
              { role: "system", content: "Bạn là trợ lý dịch thuật phụ đề chính xác, tự nhiên." },
              { role: "user", content: prompt }
            ]
          })
        },
        25000,
        label
      ),
    { maxRetries: 2, baseDelayMs: 1200 }
  );
  return data.choices?.[0]?.message?.content || "";
}
