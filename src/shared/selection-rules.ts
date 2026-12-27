import type { TextSegment } from "../../types.js";

export type SelectionRule = "always" | "never";

// Some AA strokes are manually selectable. Never promote them to automatic matches.
function canAlwaysSelect(original: string): boolean {
  const text = original.trim();
  return (
    (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0) >= 2 &&
    !/^[/／\\＼]|[/／\\＼､]$|[|│┃｜＿￣丿乂从ゝヽヾ¨⌒＾^]/u.test(text) &&
    !/^[\s人八川二三竺芹云ノメミニﾆﾄﾑ彡]+$/u.test(text)
  );
}

function verticalOriginals(segments: TextSegment[]) {
  const texts = new Map<string, string>();
  for (const { verticalGroup, original } of segments) {
    if (verticalGroup) texts.set(verticalGroup, (texts.get(verticalGroup) ?? "") + original);
  }
  return texts;
}

export function selectedRulePhrases(segments: TextSegment[]) {
  const vertical = verticalOriginals(segments);
  const phrases = new Set<string>();
  for (const segment of segments) {
    if (
      segment.isSelected &&
      !segment.isTranslated &&
      segment.isJapanese &&
      segment.original.trim()
    ) {
      phrases.add(vertical.get(segment.verticalGroup) ?? segment.original);
    }
  }
  const never = [...phrases];
  return { always: never.filter(canAlwaysSelect), never };
}

export function parseSelectionRules(value: unknown): Map<string, SelectionRule> {
  const rules = new Map<string, SelectionRule>();
  if (!Array.isArray(value)) return rules;
  for (const entry of value) {
    if (!Array.isArray(entry)) continue;
    const [phrase, rule] = entry;
    if (typeof phrase === "string" && phrase.trim() && (rule === "always" || rule === "never")) {
      rules.set(phrase, rule);
    }
  }
  return rules;
}

export function applySelectionRules(
  segments: TextSegment[],
  rules: Map<string, SelectionRule>,
): TextSegment[] {
  if (!rules.size) return segments;
  const vertical = verticalOriginals(segments);
  return segments.map((segment) => {
    if (!segment.isJapanese || segment.isTranslated) return segment;
    const original = vertical.get(segment.verticalGroup) ?? segment.original;
    const rule = rules.get(original);
    if (!rule || (rule === "always" && !canAlwaysSelect(original))) return segment;
    const isSelected = rule === "always";
    return segment.isSelected === isSelected ? segment : { ...segment, isSelected };
  });
}
