import { formatSubtitlesExport } from "../../core/parsers/srt-vtt.js";
import { triggerTextDownload } from "../ui-shared/download-file.js";

export function sanitizeSubtitleFilename(docTitle) {
  return (
    (docTitle || "PolySub_Subtitles")
      .replace(/\s*-\s*YouTube$/i, "")
      .replace(/_哔哩哔哩_bilibili$/i, "")
      .replace(/[\\/:*?"<>|]/g, "_")
      .trim() || "PolySub_Subtitles"
  );
}

export function exportSubtitles(subtitles, format = "srt_dual", docTitle = typeof document !== "undefined" ? document.title : "") {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return false;
  const baseName = sanitizeSubtitleFilename(docTitle);
  const { content, ext } = formatSubtitlesExport(subtitles, format);
  if (!content) return false;
  triggerTextDownload(`${baseName}.${ext}`, "\uFEFF" + content, "text/plain;charset=utf-8");
  return true;
}
