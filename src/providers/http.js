import { sleep } from "../platform/api.js";
import { parseRetryAfterMs } from "../core/translator-utils.js";

const budgets = new WeakMap();

async function timed(signal, timeoutMs, task) {
  if (signal?.aborted) throw Object.assign(new Error("Request cancelled"), { name: "AbortError", cancelled: true });
  const ctrl = new AbortController();
  let cancel, timer;
  const interrupt = new Promise((_, reject) => {
    cancel = () => {
      reject(Object.assign(new Error("Request cancelled"), { name: "AbortError", cancelled: true }));
      ctrl.abort();
    };
    signal?.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => {
      reject(Object.assign(new Error("Request timed out"), { name: "AbortError", isTimeout: true }));
      ctrl.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([interrupt, task(ctrl.signal)]);
  } finally {
    signal?.removeEventListener("abort", cancel);
    clearTimeout(timer);
  }
}

export function withRequestBudget(signal, task, { timeoutMs = 27000, maxRequests = 12 } = {}) {
  return timed(signal, timeoutMs, (child) => {
    budgets.set(child, { left: maxRequests, active: 0, queue: [] });
    return task(child);
  });
}

export function fetchWithTimeout(url, options = {}, timeoutMs = 12000, consume = res => res) {
  return timed(options.signal, timeoutMs, async (signal) => {
    const budget = budgets.get(options.signal);
    if (budget && budget.left-- <= 0) throw new Error("Request budget exhausted");
    if (budget) {
      // Pass a slot directly to a queued request when a body is consumed.
      if (budget.active < 4) budget.active++;
      else await new Promise(resolve => budget.queue.push(resolve));
    }
    try {
      signal.throwIfAborted();
      const response = await fetch(url, { ...options, signal });
      return await consume(response);
    } finally {
      if (budget) {
        const next = budget.queue.shift();
        if (next) next();
        else budget.active--;
      }
    }
  });
}

export async function safeFetchJson(url, options = {}, timeoutMs = 12000, label = "API") {
  const { res, rawText } = await fetchWithTimeout(url, options, timeoutMs,
    async res => ({ res, rawText: await res.text() }));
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
    err.retryAfterMs = parseRetryAfterMs(res.headers?.get?.("retry-after"), Infinity);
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
  if (!err || err.cancelled) return false;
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
      if (waitMs > 8000) throw err;
      await sleep(waitMs);
    }
  }
  throw lastErr;
}
