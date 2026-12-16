import { getApi } from "./api.js";

export function isExtensionPageSender(sender, api = getApi()) {
  try {
    const base = api?.runtime?.getURL?.("");
    return typeof base === "string" && typeof sender?.url === "string" && sender.url.startsWith(base);
  } catch {
    return false;
  }
}

export function isAllowedExtensionSender(sender, api = getApi()) {
  try {
    if (sender?.id && api?.runtime?.id && sender.id !== api.runtime.id) return false;
    return true;
  } catch {
    return false;
  }
}

export function isSupportedContentSender(sender, api = getApi()) {
  if (!isAllowedExtensionSender(sender, api)) return false;
  if (isExtensionPageSender(sender, api)) return true;
  const candidate = sender?.url || sender?.tab?.url || "";
  try {
    const u = new URL(candidate);
    const h = u.hostname.toLowerCase();
    return (
      h === "youtube.com" ||
      h.endsWith(".youtube.com") ||
      h === "bilibili.com" ||
      h.endsWith(".bilibili.com")
    );
  } catch {
    return false;
  }
}

export function isBilibiliSender(sender, api = getApi()) {
  if (!isAllowedExtensionSender(sender, api)) return false;
  if (isExtensionPageSender(sender, api)) return true;
  const candidate = sender?.url || sender?.tab?.url || "";
  try {
    const u = new URL(candidate);
    return u.hostname === "bilibili.com" || u.hostname.endsWith(".bilibili.com");
  } catch {
    return false;
  }
}
