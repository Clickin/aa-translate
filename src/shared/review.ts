import type { SelectionRange, TextSegment } from "../../types";

export interface Review {
  original: string;
  translation: string;
}

// A horizontal line may occupy several segments; vertical slots need not be adjacent.
export function reviewPairs(segments: TextSegment[]) {
  const groups = new Map<string, Review>();
  const pairs = new Map<string, Review>();
  let previous: Review | undefined;
  for (const segment of segments) {
    if (!segment.isTranslated) {
      previous = undefined;
      continue;
    }
    const key = segment.reviewGroup ?? segment.verticalGroup;
    // Older drafts put a joined translation in the first slot and left the rest empty.
    const pair = (key ? groups.get(key) : !segment.text && previous) || {
      original: "",
      translation: "",
    };
    pair.original += segment.original;
    pair.translation += segment.text;
    if (key) groups.set(key, pair);
    pairs.set(segment.id, pair);
    previous = pair;
  }
  return pairs;
}

export function reviewAt(segments: TextSegment[], start: number, end: number) {
  let offset = 0;
  for (const s of segments) {
    const next = offset + s.text.length;
    if (start < next) return s.isTranslated && start >= offset && end <= next ? s.id : undefined;
    offset = next;
  }
}

// Keep only verified ranges after edits. Never search by text: duplicate lines may have different originals.
export function editReviewedText(
  segments: TextSegment[],
  before: string,
  after: string,
  caret: number,
  translated?: SelectionRange,
) {
  if (!translated && !segments.some((s) => s.isTranslated)) return [];
  let left = 0;
  while (left < caret && left < before.length && before[left] === after[left]) left++;
  let tail = 0;
  while (
    tail < after.length - caret &&
    tail < before.length - left &&
    before[before.length - tail - 1] === after[after.length - tail - 1]
  )
    tail++;
  const start = translated?.start ?? left;
  const end = translated?.end ?? before.length - tail;
  const replacement = after.slice(start, after.length - (before.length - end));
  const result: TextSegment[] = [];
  let cursor = 0;
  const append = (position: number, segment?: TextSegment) => {
    if (position > cursor) {
      const text = after.slice(cursor, position);
      result.push({
        id: crypto.randomUUID(),
        text,
        original: text,
        isJapanese: false,
        isSelected: false,
        isTranslated: false,
        pendingAnalysis: true,
      });
    }
    if (segment) result.push(segment);
    cursor = position + (segment?.text.length ?? 0);
  };
  let offset = 0;
  const dropped = new Set<string>();
  let inserted = false;
  for (const segment of segments) {
    const pos = offset;
    offset += segment.text.length;
    if (!segment.isTranslated) continue;
    if (offset <= start) append(pos, segment);
    else if (pos >= end) {
      if (translated && !inserted) {
        append(start, rawTranslation(translated, replacement));
        inserted = true;
      }
      append(pos + after.length - before.length, segment);
    } else if (!translated && start >= pos && end <= offset && !(start === pos && end === offset)) {
      append(pos, { ...segment, text: after.slice(pos, offset + after.length - before.length) });
    } else if (segment.reviewGroup || segment.verticalGroup)
      dropped.add((segment.reviewGroup ?? segment.verticalGroup)!);
  }
  if (translated && !inserted) append(start, rawTranslation(translated, replacement));
  append(after.length);
  return result.map((s) =>
    dropped.has(s.reviewGroup ?? s.verticalGroup!)
      ? { ...s, original: s.text, isTranslated: false, pendingAnalysis: true }
      : s,
  );
}

function rawTranslation(range: SelectionRange, text: string): TextSegment {
  return {
    id: crypto.randomUUID(),
    text,
    original: range.text,
    isJapanese: true,
    isSelected: false,
    isTranslated: true,
  };
}

// Reapply the translated spans over the worker's full-document analysis after a raw edit.
export function restoreReviewedText(analyzed: TextSegment[], saved: TextSegment[]) {
  if (!saved.length) return analyzed;
  const result: TextSegment[] = [];
  let index = 0,
    offset = 0,
    cursor = 0;
  for (const part of saved) {
    const end = cursor + part.text.length;
    if (part.isTranslated) result.push({ ...part, id: crypto.randomUUID() });
    while (index < analyzed.length && cursor < end) {
      const segment = analyzed[index];
      const next = offset + segment.text.length;
      if (!part.isTranslated && next > cursor) {
        const text = segment.text.slice(cursor - offset, end - offset);
        result.push(
          text === segment.text
            ? segment
            : {
                id: crypto.randomUUID(),
                text,
                original: text,
                isJapanese: false,
                isSelected: false,
                isTranslated: false,
              },
        );
      }
      cursor = Math.min(next, end);
      if (next <= end) {
        offset = next;
        index++;
      }
    }
  }
  return result;
}
