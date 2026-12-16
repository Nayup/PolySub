export function getApi() {
  if (typeof browser !== "undefined") return browser;
  if (typeof chrome !== "undefined") return chrome;
  return null;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
