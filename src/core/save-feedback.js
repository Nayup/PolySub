export function saveErrorKey(error) {
  const reason = String(error?.message || error || "");
  if (reason.includes("VOCAB_FULL")) return "save_vocab_full";
  if (/quota|storage.*(full|limit)|exceed.*bytes/i.test(reason)) return "save_quota";
  if (/connection|receiving end|context invalidated|port closed|channel closed|NO_ACK/i.test(reason)) return "save_disconnected";
  return "save_failed";
}
