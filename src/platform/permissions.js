import { getApi } from "./api.js";
import { getRequiredOriginsForProvider } from "../core/constants.js";

export async function hasOriginsPermission(origins, api = getApi()) {
  if (!Array.isArray(origins) || origins.length === 0) return true;
  try {
    if (typeof api?.permissions?.contains !== "function") return true;
    return !!(await api.permissions.contains({ origins }));
  } catch {
    return true;
  }
}

export async function ensureOriginsPermission(origins, api = getApi()) {
  if (!Array.isArray(origins) || origins.length === 0) return true;
  try {
    if (typeof api?.permissions?.contains !== "function") return true;
    const already = await api.permissions.contains({ origins });
    if (already) return true;
    if (typeof api?.permissions?.request !== "function") return false;
    return !!(await api.permissions.request({ origins }));
  } catch {
    return false;
  }
}

export async function ensureProviderPermission(provider, settings = {}, api = getApi()) {
  const origins = getRequiredOriginsForProvider(provider, settings);
  return ensureOriginsPermission(origins, api);
}
