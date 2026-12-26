import { detectTextMatchesTarget } from "../../core/language.js";
import { getJson3CaptionText } from "../../core/parsers/json3.js";

// The watch page's transcript has cue timings even when timedtext returns an empty body.
// Accept only rows that point back to the requested video, including on playlist navigation.
export function transcriptEvents(panel, videoId) {
  const groups = panel?.content?.engagementPanelSectionListRenderer?.content?.sectionListRenderer?.contents;
  const updates = panel?.frameworkUpdates?.entityBatchUpdate?.mutations;
  if (!Array.isArray(groups) || !Array.isArray(updates)) return [];

  const ends = new Map();
  for (const update of updates) {
    const sections = update?.payload?.timedMarkersListSyncEntity?.timedListData?.sections;
    if (!Array.isArray(sections)) continue;
    for (const section of sections) {
      if (!Array.isArray(section?.timedSyncDataList)) continue;
      for (const marker of section.timedSyncDataList) {
        const start = Number(marker?.videoTimeMs);
        const end = Number(marker?.endTimeMs);
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) ends.set(start, end);
      }
    }
  }

  const events = [];
  for (const group of groups) {
    const rows = group?.itemSectionRenderer?.contents;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const item = row?.macroMarkersPanelItemViewModel;
      const watch = item?.onTap?.innertubeCommand?.watchEndpoint;
      const text = item?.item?.timelineItemViewModel?.contentItems?.[0]?.transcriptSegmentViewModel?.simpleText;
      if (watch?.videoId !== videoId || typeof text !== "string" || !text.trim()) continue;
      const start = Math.round(Number(watch.startTimeSeconds) * 1000);
      if (!Number.isFinite(start) || start < 0) continue;
      const end = ends.get(start);
      events.push({ tStartMs: start, dDurationMs: end ? end - start : 4000, segs: [{ utf8: text }] });
      if (events.length > 20000) return [];
    }
  }
  return events.sort((a, b) => a.tStartMs - b.tStartMs);
}

// YouTube localizes the public panel using hl, but it can silently return
// the default language. Only accept a multi-track fallback we can verify.
export function transcriptLocale(tracks, selected) {
  const lang = selected?.languageCode;
  if (!["ko", "ja", "vi", "en", "zh-Hans", "zh-Hant", "zh"].includes(lang)) return "";
  const candidates = tracks.filter(t => t.languageCode === lang);
  // The panel cannot request ASR instead of the creator's captions.
  const authored = candidates.filter(t => !t.isAuto);
  const eligible = authored.length ? authored : candidates;
  if (eligible.length !== 1 || eligible[0].vssId !== selected.vssId ||
      !!eligible[0].isAuto !== !!selected.isAuto) return "";
  if (lang.startsWith("zh") && tracks.some(t => t.languageCode?.startsWith("zh") && t.languageCode !== lang)) return "";
  return lang;
}

function matchesTranscriptLocale(events, locale) {
  const sample = events.slice(0, 40).map(getJson3CaptionText).join(" ").slice(0, 4000);
  if (!/\p{L}/u.test(sample)) return false;
  if (locale === "en") {
    // Plain Latin text by itself is not enough to distinguish English.
    const words = sample.toLowerCase().match(/\b(?:the|you|this|that|is|are|was|with|and|for|have|they|what|your)\b/g);
    return new Set(words).size >= 3 && !/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sample);
  }
  return detectTextMatchesTarget(sample, locale);
}

export async function fetchWatchTranscript(videoId, signal, locale = "") {
  const button = document.querySelector(
    "ytd-watch-metadata ytd-video-description-transcript-section-renderer #primary-button ytd-button-renderer"
  );
  const command = button?.data?.command;
  const commands = command?.commandExecutorCommand?.commands || [command];
  // In the combined timeline UI the transcript is the content source, not the target panel.
  const panel = commands.find(cmd => cmd?.showEngagementPanelEndpoint)?.showEngagementPanelEndpoint
    ?? commands.find(cmd => cmd?.updateEngagementPanelContentCommand)?.updateEngagementPanelContentCommand;
  const panelId = panel?.contentSourcePanelIdentifier?.tag ?? panel?.identifier?.tag;
  const params = panel?.globalConfiguration?.params;
  const clientVersion = window.ytcfg?.get?.("INNERTUBE_CLIENT_VERSION");
  // The player is often ready several seconds before the watch metadata.
  if (!panelId || !params || !clientVersion) return null;
  if (panelId !== "PAmodern_transcript_view") return [];

  // Use the public transcript action for the current page, without opening or closing its UI.
  const client = { clientName: "WEB", clientVersion };
  if (locale) client.hl = locale;
  const response = await fetch("/youtubei/v1/get_panel", {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context: { client }, panelId, params }),
    signal
  });
  if (!response.ok) return [];
  const events = transcriptEvents(await response.json(), videoId);
  return !locale || matchesTranscriptLocale(events, locale) ? events : [];
}
