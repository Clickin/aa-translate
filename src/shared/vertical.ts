import type { TextSegment } from "../../types.js";

// Use the worker's two-column AA convention, including box-drawing characters.
const wide =
  /[\u1100-\u115f\u2010-\u203b\u2100-\u27bf\u2e80-\u303e\u3041-\u33bf\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{10000}-\u{10ffff}]/u;
const japanese = /[ぁ-ゖァ-ヶ㐀-䶿一-鿿]/;
const punctuation = /[「」『』。、！？!?…ー]/;
const boundary = /[\s\u200b│┃｜|＞＜]/;
const drawing = /[一二三十人入八口川彡丿乂从爻竺元弋寸兀圭丶ノニミメイハヘロ]/;

interface Slot {
  segment: TextSegment;
  offset: number;
  row: number;
  char: string;
  verticalGroup?: string;
}

export function detectVertical(segments: TextSegment[]): TextSegment[] {
  const columns = new Map<number, Slot[]>();
  const matches = new Map<TextSegment, Slot[]>();
  const finish = (run: Slot[]) => {
    if (run.length < 3) return;
    const letters = run
      .map((slot) => slot.char)
      .filter((char) => japanese.test(char) && !drawing.test(char));
    if (new Set(letters).size < 2) return;

    const group = `vertical-${run[0].segment.id}-${run[0].offset}`;
    for (const slot of run) {
      slot.verticalGroup = group;
      if (!matches.has(slot.segment)) matches.set(slot.segment, []);
      matches.get(slot.segment)!.push(slot);
    }
  };

  let column = 0;
  let row = 0;
  for (const [index, segment] of segments.entries()) {
    const { text } = segment;
    if (text === "\n") {
      row++;
      column = 0;
      continue;
    }
    const eligible =
      !segment.isTranslated && !segment.verticalGroup && !(segment.isJapanese && /\S\S/.test(text));
    let offset = 0;
    for (const char of text) {
      if (
        eligible &&
        (japanese.test(char) || punctuation.test(char)) &&
        boundary.test(text[offset - 1] ?? segments[index - 1]?.text.at(-1) ?? " ") &&
        boundary.test(text[offset + 1] ?? segments[index + 1]?.text[0] ?? " ")
      ) {
        let run = columns.get(column);
        if (!run || run.at(-1)!.row !== row - 1) {
          if (run) finish(run);
          run = [];
          columns.set(column, run);
        }
        run.push({ segment, offset, row, char });
      }
      column += wide.test(char) ? 2 : 1;
      offset += char.length;
    }
  }
  columns.forEach(finish);
  if (!matches.size) return segments;

  return segments.flatMap((segment) => {
    const slots = matches.get(segment);
    if (!slots) return segment;
    const pieces: TextSegment[] = [];
    let start = 0;
    const append = (end: number, verticalGroup?: string) => {
      if (start === end) return;
      const text = segment.text.slice(start, end);
      const id = text === segment.text ? segment.id : `${segment.id}:v${start}`;
      const piece = { id, text, original: text, isSelected: false, isTranslated: false };
      if (verticalGroup) {
        pieces.push({
          ...segment,
          ...piece,
          verticalGroup,
          isJapanese: true,
          isAutoSelected: true,
        });
      } else if (segment.isJapanese && japanese.test(text)) {
        pieces.push({ ...segment, ...piece });
      } else {
        pieces.push({ ...piece, isJapanese: false });
      }
      start = end;
    };
    for (const { offset, char, verticalGroup } of slots.sort((a, b) => a.offset - b.offset)) {
      append(offset);
      append(offset + char.length, verticalGroup);
    }
    append(segment.text.length);
    return pieces;
  });
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function verticalSlots(text: string, count: number): string[] {
  if (count <= 0) return [];
  const chars = Array.from(graphemes.segment(text), (part) => part.segment);
  if (chars.length <= count) return chars.concat(Array(count - chars.length).fill("　"));

  // Pack at the smallest possible width, reserving a character for each remaining row.
  const widths = chars.map((char) => (wide.test(char) ? 2 : 1));
  const total = widths.reduce<number>((sum, width) => sum + width, 0);
  let limit = Math.ceil(total / count);
  let slots: string[];
  do {
    slots = [];
    let width = 0;
    for (const [i, char] of chars.entries()) {
      if (!i || width + widths[i] > limit || chars.length - i === count - slots.length) {
        slots.push("");
        width = 0;
      }
      slots[slots.length - 1] += char;
      width += widths[i];
    }
    limit++;
  } while (slots.length > count);
  return slots;
}
