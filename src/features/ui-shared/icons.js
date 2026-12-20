// One stroke grid for the popup, the dashboard and the isolated player UI.
const paths = {
  overview: "M3 3h7v9H3zM14 3h7v5h-7zM3 16h7v5H3zM14 12h7v9h-7z",
  captions: "M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3ZM6 11h4m4 0h4M6 15h12",
  sliders: "M3 6h3m4 0h11M3 12h11m4 0h3M3 18h6m4 0h8M6 4h4v4H6zM14 10h4v4h-4zM9 16h4v4H9z",
  settings: "m10 2-.6 2.6-2.1 1.2L4.7 5l-2 3.6L4.5 11v2l-1.8 2.4 2 3.6 2.6-.8 2.1 1.2L10 22h4l.6-2.6 2.1-1.2 2.6.8 2-3.6-1.8-2.4v-2l1.8-2.4-2-3.6-2.6.8-2.1-1.2L14 2ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z",
  translate: "M2 5h12M8 2v3m4 0q-1 8-9 12m2-9q2 5 6 7m1 6 5-13 5 13m-8-4h6",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  prompt: "M4 4h16q2 0 2 2v10q0 2-2 2H9l-6 4v-4q-1 0-1-2V6q0-2 2-2Zm3 5h10M7 13h6",
  backup: "M4 6q8-9 16 0M4 6v5q8 5 16 0V6Q12 11 4 6Zm0 5v6q8 7 16 0v-6",
  file: "M5 3h9l5 5v13H5ZM14 3v6h5M8 13h8M8 17h6",
  folder: "M2 18V6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM3 11h18",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  close: "m6 6 12 12M6 18 18 6",
  external: "M14 4h6v6m0-6-9 9m-1-9H6q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-4",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  upload: "M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4",
  repeat: "m16 2 4 4-4 4m4-4H7q-4 0-4 5m5 11-4-4 4-4m-4 4h13q4 0 4-5",
  refresh: "M21 4v6h-6m6 0a9 9 0 1 0-1.5 7",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0m-7 7v4m-3 0h6",
  music: "M9 17V5l12-2v12M9 17a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm12-2a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z",
  prev: "M5 5v14m14-14L8 12l11 7Z",
  next: "M19 5v14M5 5l11 7-11 7Z",
  playback: "M3 5v14l10-7ZM16 6v12m5-12v12",
  pauseBars: "M5.5 4.5h4v15h-4ZM14.5 4.5h4v15h-4Z",
  pause: "M9 9v6m6-6v6M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z",
  play: "M6 4v16l13-8Z",
  arrow: "M3 12h18m-7-7 7 7-7 7",
  chevron: "m9 5 7 7-7 7",
  speaker: "M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8m3-11q6 7 0 14",
  trash: "M3 6h18m-15 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7",
  shield: "m12 2 8 3v6q0 7-8 11-8-4-8-11V5Zm-4 9 3 3 5-5",
  keys: "M2 5h20v14H2ZM6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15.5h8",
  check: "m4 12 5 5L20 6",
  pulse: "M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4",
  move: "M3 12h18M12 3v18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"
};

export function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

export function mountIcons() {
  for (const slot of document.querySelectorAll("[data-icon]")) slot.replaceWith(icon(slot.dataset.icon));
}
