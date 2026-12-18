// Mask only line-edge speaker cues. Keep character offsets so a timed word
// still maps to its original segment, even when the two arrows span segments.
const marker = "(?:<{2,}|>{2,}|(?:&lt;){2,}|(?:&gt;){2,})";
const markers = new RegExp(marker + "(?:\\s*" + marker + ")*", "gi");

export function maskSpeakerMarkers(text) {
  if (!/[<>&]/.test(text)) return text;
  return text.replace(/[^\r\n]+/g, line => {
    const first = line.search(/\S/);
    const end = line.trimEnd().length;
    return line.replace(markers, (run, offset) =>
      offset === first || offset + run.length === end ? " ".repeat(run.length) : run
    );
  });
}
