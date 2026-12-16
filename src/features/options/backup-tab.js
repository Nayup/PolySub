import { sanitizeImportedBackup, stripSecretSettings } from "../../core/backup.js";
import { triggerTextDownload } from "../ui-shared/download-file.js";

export function createBackupTab({ getStorageKeys, importBackup, onAfterImport, showToast, t }) {
  const bkIncludeKeys = document.getElementById("bk-include-keys");
  const fileInput = document.getElementById("file-import");

  async function exportAllJson() {
    const all = await getStorageKeys(["ltSettings", "ltAppearance", "ltSavedWords"]);
    const includeKeys = !!bkIncludeKeys?.checked;
    const payload = {
      ltSettings: includeKeys ? all.ltSettings : stripSecretSettings(all.ltSettings),
      ltAppearance: all.ltAppearance,
      ltSavedWords: all.ltSavedWords
    };
    triggerTextDownload("polysub-backup.json", JSON.stringify(payload, null, 2), "application/json");
  }

  fileInput?.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      sanitizeImportedBackup(raw);
      await importBackup(raw);
      await onAfterImport();
      showToast();
    } catch {
      showToast(t("bk_invalid_json"));
    }
  });

  document.getElementById("btn-quick-export")?.addEventListener("click", exportAllJson);
  document.getElementById("btn-export-json")?.addEventListener("click", exportAllJson);
  document.getElementById("btn-quick-import")?.addEventListener("click", () => fileInput.click());
  document.getElementById("btn-import-json")?.addEventListener("click", () => fileInput.click());

  return { exportAllJson };
}
