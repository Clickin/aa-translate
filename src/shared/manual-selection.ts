import type { TextSegment } from "../../types";

export const dragModes = ["horizontal", "vertical", "remove"] as const;
export type DragMode = (typeof dragModes)[number];

// Each hit is a half-open UTF-16 range in one rendered text node.
export function selectBox(
  segments: TextSegment[],
  hits: Map<string, [number, number]>,
  mode: DragMode,
) {
  const group = mode === "vertical" ? crypto.randomUUID() : undefined;
  return segments.flatMap((segment) => {
    const range = hits.get(segment.id);
    if (!range || segment.isTranslated || (mode === "remove" && !segment.isSelected))
      return [segment];
    const [start, end] = range;
    const selected = segment.text.slice(start, end);
    if (!selected.trim()) return [segment];
    const parts: TextSegment[] = [];
    const add = (text: string, inside: boolean) => {
      if (!text) return;
      const part =
        text === segment.text
          ? segment
          : {
              ...segment,
              id: crypto.randomUUID(),
              text,
              original: text,
            };
      parts.push(
        inside
          ? { ...part, isJapanese: true, isSelected: mode !== "remove", verticalGroup: group }
          : part,
      );
    };
    add(segment.text.slice(0, start), false);
    add(selected, true);
    add(segment.text.slice(end), false);
    return parts;
  });
}
