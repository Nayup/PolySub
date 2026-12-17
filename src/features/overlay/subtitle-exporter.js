import { formatSubtitlesExport, summarizeSubtitles } from "../../core/parsers/srt-vtt.js";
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

const formats = new Set(["srt_orig", "srt_trans", "srt_dual", "txt_dual", "vtt_dual"]);

export function createSubtitleExporter(store, download = exportSubtitles) {
  return function requestExport({ format = "srt_dual", reviewId }, title) {
    const { track, translation } = store;
    const subs = track.subtitles;
    const review = track.exportReview;
    if (reviewId) {
      if (!review || review.id !== reviewId || review.format !== format ||
          review.runId !== translation.translateRunId || review.offset !== track.lrcOffsetMs ||
          review.counts.total !== subs.length || !store.isCurrentVideo(review.videoId)) {
        return { success: false, stale: true };
      }
      track.exportReview = null;
      return { success: download(review.rows, format, review.title), partial: true, counts: review.counts };
    }

    if (!subs.length || !formats.has(format)) return { success: false };
    const counts = summarizeSubtitles(subs);
    if (format === "srt_orig" || counts.ready === counts.total) {
      return { success: download(subs, format, title), counts };
    }

    // Pin the reviewed lines while live provider responses keep coming in.
    const id = format === "srt_trans" && !counts.ready ? null : crypto.randomUUID();
    track.exportReview = id && {
      id, counts, title, format, videoId: track.currentVideoId, runId: translation.translateRunId,
      offset: track.lrcOffsetMs,
      rows: subs.map(({ startMs, endMs, text, trans }) => ({ startMs, endMs, text, trans }))
    };
    return { success: false, needsConfirmation: true, reviewId: id, counts };
  };
}
