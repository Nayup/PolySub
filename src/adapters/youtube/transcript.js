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

export async function fetchWatchTranscript(videoId, signal) {
  const button = document.querySelector(
    "ytd-watch-metadata ytd-video-description-transcript-section-renderer #primary-button ytd-button-renderer"
  );
  const command = button?.data?.command;
  const commands = command?.commandExecutorCommand?.commands || [command];
  const panel = commands.find((cmd) => cmd?.showEngagementPanelEndpoint)?.showEngagementPanelEndpoint;
  const panelId = panel?.identifier?.tag;
  const params = panel?.globalConfiguration?.params;
  const clientVersion = window.ytcfg?.get?.("INNERTUBE_CLIENT_VERSION");
  // The player is often ready several seconds before the watch metadata.
  if (!panelId || !params || !clientVersion) return null;
  if (panelId !== "PAmodern_transcript_view") return [];

  // Use the public transcript action for the current page, without opening or closing its UI.
  const response = await fetch("/youtubei/v1/get_panel", {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion } }, panelId, params }),
    signal
  });
  return response.ok ? transcriptEvents(await response.json(), videoId) : [];
}
