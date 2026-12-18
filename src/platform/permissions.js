import { getApi } from "./api.js";
import { getRequiredOriginsForProvider } from "../core/constants.js";

export async function hasOriginsPermission(origins, api = getApi()) {
  if (!origins.length) return true;
  try {
    return (await api?.permissions?.contains?.({ origins })) === true;
  } catch {
    return false;
  }
}

export async function ensureOriginsPermission(origins, api = getApi(), onError = () => {}) {
  if (!origins.length) return true;
  try {
    // Request directly in the click handler. An asynchronous preflight can lose user activation.
    const permissions = api.permissions;
    if (!await permissions.request({ origins }) || !await permissions.contains({ origins })) {
      onError("perm_denied_hint");
      return false;
    }
    return true;
  } catch {
    onError("perm_check_error");
    return false;
  }
}

export async function requireProviderPermission(provider, settings, api = getApi()) {
  const origins = getRequiredOriginsForProvider(provider, settings);
  if (!await hasOriginsPermission(origins, api)) {
    throw Object.assign(new Error("Host permission required: " + provider), { code: "PERMISSION_REQUIRED" });
  }
}

export function ensureProviderPermission(provider, settings = {}, api = getApi()) {
  return ensureOriginsPermission(getRequiredOriginsForProvider(provider, settings), api);
}
