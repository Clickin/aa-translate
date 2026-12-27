import assert from "node:assert/strict";
import test from "node:test";
import {
  applySelectionRules,
  parseSelectionRules,
  selectedRulePhrases,
} from "../src/shared/selection-rules";
import type { TextSegment } from "../types";

function segment(original: string, changes: Partial<TextSegment> = {}): TextSegment {
  return {
    id: original,
    text: original,
    original,
    isJapanese: true,
    isSelected: false,
    isTranslated: false,
    ...changes,
  };
}

test("selection rule candidates are unique selected untranslated originals", () => {
  const selected = segment("資材", { isSelected: true });
  const phrases = selectedRulePhrases([
    selected,
    { ...selected, id: "duplicate" },
    segment("未選択"),
    segment("翻訳済み", { isSelected: true, isTranslated: true }),
    segment("対象外", { isSelected: true, isJapanese: false }),
  ]);
  assert.deepEqual(phrases, { always: ["資材"], never: ["資材"] });
});

test("rules override auto selection on all exact original matches only", () => {
  const segments = [
    segment("資材"),
    segment("資材", { id: "second" }),
    segment("資材庫"),
    segment("　資材"),
    segment("資材", { isTranslated: true, text: "자재" }),
    segment("資材", { isJapanese: false }),
    segment("不要です。", { isSelected: true }),
    segment("残します。", { isSelected: true }),
  ];
  const rules = parseSelectionRules([
    ["資材", "always"],
    ["不要です。", "never"],
  ]);
  const result = applySelectionRules(segments, rules);
  assert.deepEqual(
    result.map((s) => s.isSelected),
    [true, true, false, false, false, false, false, true],
  );
  assert.equal(segments[0].isSelected, false);
  assert.deepEqual(applySelectionRules(result, rules), result);
});

test("vertical selection rules match whole phrases, never individual slots", () => {
  const slots = [..."おはよう"].map((char) =>
    segment(char, { isSelected: true, verticalGroup: "v1" }),
  );
  assert.deepEqual(selectedRulePhrases(slots).never, ["おはよう"]);
  assert.deepEqual(applySelectionRules(slots, new Map([["は", "never"]])), slots);
  assert.ok(
    applySelectionRules(slots, new Map([["おはよう", "never"]])).every((s) => !s.isSelected),
  );
});

test("one-character and drawing fragments can be ignored but never promoted", () => {
  const fragments = [
    "　人　",
    "あ",
    "𠮷",
    "ノ：",
    "二二二二",
    "ﾆﾆﾆﾆ",
    "ﾄ ﾑ",
    "ﾊHHﾊ从",
    "^^ｱ⌒寸＾＾",
    "/芹云ミ",
    "芹云ミ､",
    "人､ ゝ 丿",
  ];
  const selected = fragments.map((text) => segment(text, { isSelected: true }));
  assert.deepEqual(selectedRulePhrases(selected), { always: [], never: fragments });
  const unsafe = parseSelectionRules(fragments.map((phrase) => [phrase, "always"]));
  const unselected = fragments.map((text) => segment(text));
  assert.deepEqual(applySelectionRules(unselected, unsafe), unselected);
  const ignore = parseSelectionRules(fragments.map((phrase) => [phrase, "never"]));
  assert.deepEqual(applySelectionRules(selected, ignore), unselected);
});

test("stored rules ignore malformed entries and keep only the last action per phrase", () => {
  assert.equal(parseSelectionRules({}).size, 0);
  const rules = parseSelectionRules([
    null,
    5,
    [5, "always"],
    ["", "never"],
    ["資材", "always"],
    ["資材", "never"],
    ["資材", "invalid"],
  ]);
  assert.deepEqual([...rules], [["資材", "never"]]);
  assert.deepEqual(parseSelectionRules(JSON.parse(JSON.stringify([...rules]))), rules);
});
