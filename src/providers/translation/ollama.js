import { safeFetchJson } from "../http.js";

export async function callOllama(prompt, settings) {
  const baseUrl = (settings.ollamaUrl?.trim() || "http://localhost:11434").replace(/\/+$/, "");
  const model = settings.ollamaModel?.trim() || "qwen2.5:7b";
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
      30000,
      "Ollama"
    );
    return data.message?.content || "";
  } catch (err) {
    if (err.status === 403) throw new Error("Ollama chặn CORS (hãy chạy với OLLAMA_ORIGINS=*)");
    throw err;
  }
}
