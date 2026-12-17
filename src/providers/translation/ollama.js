import { getProviderModel } from "../../core/translator-utils.js";
import { safeFetchJson } from "../http.js";

export async function callOllama(prompt, settings) {
  const baseUrl = (settings.ollamaUrl?.trim() || "http://localhost:11434").replace(/\/+$/, "");
  const model = getProviderModel("ollama", settings);
  try {
    const data = await safeFetchJson(
      `${baseUrl}/api/chat`,
      {
        method: "POST", signal: settings.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          options: { temperature: 0.2 },
          messages: [{ role: "user", content: prompt }]
        })
      },
      24000,
      "Ollama"
    );
    return data.message?.content || "";
  } catch (err) {
    if (err.status === 403) throw new Error("Ollama HTTP 403 · Kiểm tra OLLAMA_ORIGINS cho địa chỉ của tiện ích.");
    throw err;
  }
}
