import assert from "node:assert/strict";
import test from "node:test";
import type { TextSegment } from "../types";
import { editReviewedText, restoreReviewedText, reviewPairs, reviewAt } from "../src/shared/review";
import { selectBox } from "../src/shared/manual-selection";
import {
  applyTranslations,
  groupSelectedJapaneseSentences,
  isMeaningfulJapaneseSentence,
} from "../src/shared/grouping";

const segment = (id: string, text: string, selected = true, translated = false): TextSegment => ({
  id,
  text,
  original: text,
  isJapanese: true,
  isSelected: selected,
  isTranslated: translated,
});

test("meaningful Japanese sentence rule accepts sentence-like dialogue", () => {
  assert.equal(isMeaningfulJapaneseSentence("今日はいい天気ですね。"), true);
  assert.equal(isMeaningfulJapaneseSentence("人"), false);
});

test("groups selected Japanese text for request-time batching", () => {
  const groups = groupSelectedJapaneseSentences([
    segment("a", "今日は"),
    segment("b", "いい天気ですね。"),
    segment("c", "\n", false),
    segment("d", "人"),
  ]);

  assert.deepEqual(groups, [
    { ids: ["a", "b"], text: "今日はいい天気ですね。" },
    { ids: ["d"], text: "人" },
  ]);
});

test("skips already translated selected segments when building translation groups", () => {
  const groups = groupSelectedJapaneseSentences([
    segment("a", "翻訳済みです。", true, true),
    segment("b", "\n", false),
    segment("c", "未翻訳です。"),
  ]);

  assert.deepEqual(groups, [{ ids: ["c"], text: "未翻訳です。" }]);
});

test("review follows joined Japanese and repeated translations by position across edits", () => {
  const input = [
    segment("a", "今日は"),
    segment("b", "晴れですね。"),
    segment("gap", " ", false),
    segment("c", "いい天気。"),
  ];
  const { result } = applyTranslations(input, groupSelectedJapaneseSentences(input), [
    "맑다",
    "맑다",
  ]);
  const pairs = reviewPairs(result);
  assert.equal(pairs.get("a").original, "今日は晴れですね。");
  assert.equal(pairs.get("c").original, "いい天気。");
  const changed = editReviewedText(result, "맑다 맑다", "앞 맑다 맑다", 2);
  const restored = restoreReviewedText([segment("a", "앞 맑다 맑다", false)], changed);
  assert.equal(restored.map((s) => s.text).join(""), "앞 맑다 맑다");
  assert.equal(new Set(restored.map((s) => s.id)).size, restored.length);
  assert.equal(reviewPairs(restored).get(reviewAt(restored, 5, 6)).original, "いい天気。");
  assert.equal(reviewPairs(restored).get(reviewAt(restored, 2, 3)).original, "今日は晴れですね。");
  assert.equal(reviewAt(restored, 2, 6), undefined);
});

test("failed and blank groups keep every original segment and selection", () => {
  const segments = [segment("a", "今日は"), segment("b", "いい天気ですね。"), segment("c", "陛下")];
  const groups = groupSelectedJapaneseSentences(segments);
  const { result, completed } = applyTranslations(segments, groups, [groups[0].text, ""]);
  assert.deepEqual(result, segments);
  assert.equal(completed, 0);
  assert.throws(() => applyTranslations(segments, groups, ["누락"]));
  const partial = applyTranslations(segments, groups, ["", "폐하"]);
  assert.equal(partial.completed, 1);
  assert.deepEqual(partial.result.slice(0, 2), segments.slice(0, 2));
  assert.equal(partial.result[2].isSelected, false);
});

test("subtracting a box keeps the rest of the sentence selected without changing source text", () => {
  const source = [segment("s", "カナ絵です"), segment("other", "そのまま", false)];
  const result = selectBox(
    source,
    new Map([
      ["s", [2, 3]],
      ["other", [0, 2]],
    ]),
    "remove",
  );
  assert.deepEqual(
    result.map((s) => [s.text, s.isSelected]),
    [
      ["カナ", true],
      ["絵", false],
      ["です", true],
      ["そのまま", false],
    ],
  );
  assert.deepEqual(
    groupSelectedJapaneseSentences(result).map((g) => g.text),
    ["カナ", "です"],
  );
});

test("vertical box selection preserves borders and maps one translation across rows", () => {
  const source = ["│あ│", "\n", "│り│", "\n", "│が│"].map((text, index) => ({
    ...segment(String(index), text, false),
    isJapanese: false,
  }));
  const selected = selectBox(
    source,
    new Map([
      ["0", [1, 2]],
      ["2", [1, 2]],
      ["4", [1, 2]],
    ]),
    "vertical",
  );
  const groups = groupSelectedJapaneseSentences(selected);
  assert.deepEqual(
    groups.map((group) => group.text),
    ["ありが"],
  );
  const { result } = applyTranslations(selected, groups, ["감사"]);
  assert.equal(result.map((s) => s.text).join(""), "│감│\n│사│\n│　│");
  const pairs = reviewPairs(result);
  for (const id of groups[0].ids) {
    assert.equal(pairs.get(id).original, "ありが");
    assert.equal(pairs.get(id).translation.trimEnd(), "감사");
  }
  const horizontal = selectBox(
    selected,
    new Map(groups[0].ids.map((id) => [id, [0, 1] as [number, number]])),
    "horizontal",
  );
  assert.deepEqual(
    groupSelectedJapaneseSentences(horizontal).map((group) => group.text),
    ["あ", "り", "が"],
  );
});
