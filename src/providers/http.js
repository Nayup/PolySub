import { sleep } from "../platform/api.js";
import { parseRetryAfterMs } from "../core/translator-utils.js";

export async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const signal = options.signal;
  if (signal?.aborted) throw new Error("Request cancelled");
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } catch (err) {
    if (signal?.aborted) throw new Error("Request cancelled");
    if (err && err.name === "AbortError") {
      const te = new Error(`Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s)`);
      te.name = "AbortError";
      te.isTimeout = true;
      throw te;
    }
    throw err;
  } finally {
    signal?.removeEventListener("abort", cancel);
    clearTimeout(timer);
  }
}

export async function safeFetchJson(url, options = {}, timeoutMs = 12000, label = "API") {
  const res = await fetchWithTimeout(url, options, timeoutMs);
  const rawText = await res.text();
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const apiMsg = data?.error?.message || data?.errorMessage || data?.message || "";
    const err = new Error(apiMsg || `${label} HTTP ${res.status}`);
    err.status = res.status;
    err.retryAfterMs = parseRetryAfterMs(res.headers?.get?.("retry-after"));
    throw err;
  }
  if (data === null) {
    const err = new Error(`${label} trả về dữ liệu không phải JSON`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function isRetryableError(err) {
  if (!err) return false;
  if (err.isTimeout || err.name === "AbortError") return true;
  const st = Number(err.status || 0);
  if (st === 429 || st === 500 || st === 502 || st === 503 || st === 504) return true;
  if (err instanceof TypeError) return true;
  return false;
}

export async function withRetry(fn, { maxRetries = 2, baseDelayMs = 850 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isRetryableError(err)) throw err;
      const jitter = Math.floor(Math.random() * 250);
      const waitMs = Math.max(err.retryAfterMs || 0, baseDelayMs * Math.pow(2, attempt) + jitter);
      await sleep(Math.min(8000, waitMs));
    }
  }
  throw lastErr;
}
