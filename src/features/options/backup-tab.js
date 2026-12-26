import { confirmChange } from "./confirm-dialog.js";
import { sanitizeImportedBackup, stripSecretSettings } from "../../core/backup.js";
import { ALLOWED_BACKUP_KEYS, SECRET_SETTING_KEYS } from "../../core/constants.js";
import { STORAGE_KEYS } from "../../core/messages.js";
import { triggerTextDownload } from "../ui-shared/download-file.js";

export function backupPreview(clean, current, rejected, t) {
  const lines = [];
  if (clean.ltSettings) {
    lines.push(t("bk_settings"));
    if (SECRET_SETTING_KEYS.some((key) => Object.hasOwn(clean.ltSettings, key))) lines.push(t("bk_keys_change"));
  }
  if (clean.ltDubbing) lines.push(t("dub_title"));
  if (clean.ltAppearance) lines.push(t("nav_appearance"));
  function summarize(label, before, after) {
    const remaining = new Set(before);
    let replaced = 0;
    for (const key of after) if (remaining.delete(key)) replaced++;
    lines.push(label + " — " + t("bk_counts").replace("{add}", after.length - replaced)
      .replace("{replace}", replaced).replace("{remove}", remaining.size));
  }
  if (clean.ltSavedWords) {
    const name = (item) => item.word.toLowerCase();
    summarize(t("nav_vocab"), (current.ltSavedWords || []).map(name), clean.ltSavedWords.map(name));
    if (rejected) lines.push(t("bk_skipped").replace("{count}", rejected));
    if (!clean.ltSavedWords.length) lines.push(t("bk_clear_words"));
  }
  if (clean.ltLyricsOffsets) {
    summarize(t("bk_offsets"), Object.keys(current.ltLyricsOffsets || {}), Object.keys(clean.ltLyricsOffsets));
  }
  return [...lines, "", t("bk_confirm")].join("\n");
}

export function createBackupTab({ getStorageKeys, importBackup, onAfterImport, showToast, t }) {
  const bkIncludeKeys = document.getElementById("bk-include-keys");
  const fileInput = document.getElementById("file-import");

  async function exportAllJson() {
    try {
      const all = await getStorageKeys(ALLOWED_BACKUP_KEYS);
      if (!bkIncludeKeys?.checked && all.ltSettings) all.ltSettings = stripSecretSettings(all.ltSettings);
      triggerTextDownload("polysub-backup.json", JSON.stringify(all, null, 2), "application/json");
    } catch {
      showToast(t("bk_error"));
    }
  }

  async function restore(file) {
    try {
      const recovery = file ? null : await getStorageKeys([STORAGE_KEYS.BACKUP_RECOVERY]);
      if (!file && !recovery[STORAGE_KEYS.BACKUP_RECOVERY]) return showToast(t("bk_no_recovery"));
      let raw;
      let clean;
      try {
        raw = file ? JSON.parse(await file.text()) : recovery[STORAGE_KEYS.BACKUP_RECOVERY];
        clean = sanitizeImportedBackup(raw);
      } catch {
        return showToast(t("bk_invalid_json"));
      }
      const current = await getStorageKeys(Object.keys(clean));
      const rejected = clean.ltSavedWords ? raw.ltSavedWords.length - clean.ltSavedWords.length : 0;
      if (!await confirmChange({
        title: t("confirm_restore"),
        message: backupPreview(clean, current, rejected, t),
        accept: t("confirm_apply")
      })) return;
      await importBackup(clean, current);
      await onAfterImport();
      showToast(t("bk_done"));
    } catch (err) {
      showToast(t(err.message === "BACKUP_CHANGED" ? "bk_changed" : "bk_error"));
    }
  }

  fileInput?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    fileInput.value = "";
    if (file) restore(file);
  });

  document.getElementById("btn-quick-export")?.addEventListener("click", exportAllJson);
  document.getElementById("btn-export-json")?.addEventListener("click", exportAllJson);
  document.getElementById("btn-quick-import")?.addEventListener("click", () => fileInput.click());
  document.getElementById("btn-import-json")?.addEventListener("click", () => fileInput.click());
  document.getElementById("btn-undo-import")?.addEventListener("click", () => restore());

  return { exportAllJson };
}
