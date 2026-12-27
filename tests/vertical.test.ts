import assert from "node:assert/strict";
import test from "node:test";
import { detectVertical, verticalSlots } from "../src/shared/vertical";
import { segmentContentForTest } from "../workers/segmentation.worker";

test("detectVertical extracts only the aligned slots, including merged punctuation", () => {
  const source = "┌──┐\n│ お │\n│ は │\n│ よ │\n│ う │\n│ ！ │\n└──┘";
  const input = segmentContentForTest(source);
  const result = detectVertical(input);
  const slots = result.filter((s) => s.verticalGroup);
  assert.deepEqual(
    slots.map((s) => s.text),
    [..."おはよう！"],
  );
  assert.equal(new Set(slots.map((s) => s.verticalGroup)).size, 1);
  assert.ok(slots.every((s) => s.isJapanese && s.isAutoSelected && !s.isSelected));
  assert.ok(
    result.filter((s) => !s.verticalGroup).every((s) => !s.isJapanese && !s.isAutoSelected),
  );
  assert.equal(result.map((s) => s.text).join(""), source);
  assert.ok(result.every((s) => s.original === s.text));
  assert.equal(new Set(result.map((s) => s.id)).size, result.length);
  assert.deepEqual(input, segmentContentForTest(source));
});

test("detectVertical uses display columns and keeps adjacent columns and separate runs apart", () => {
  const source = "　あ　さ\n  り　よ\n　が　う\n  と　！\n\n　日\n  本\n　語";
  const result = detectVertical(segmentContentForTest(source));
  const groups = new Map<string, string>();
  for (const { verticalGroup, text } of result) {
    if (verticalGroup) groups.set(verticalGroup, (groups.get(verticalGroup) ?? "") + text);
  }
  assert.deepEqual([...groups.values()], ["ありがと", "さよう！", "日本語"]);
  assert.equal(result.map((s) => s.text).join(""), source);
  assert.equal(new Set(result.map((s) => s.id)).size, result.length);
});

test("detectVertical leaves horizontal dialogue, short or staggered runs and AA unchanged", () => {
  for (const source of [
    "今日は\nいい天気\nですね。",
    "│ああ│\n│いい│\n│うう│",
    "あ\nい\n\nう\nえ",
    " あ\n  い\n   う\n    え",
    "人\nノ\n二\n三\n彡",
    "竺\n元\n弋\n寸",
    "│ニ│\n│ニ│\n│ニ│\n│あ│",
    "あ\nあ\nあ\n！",
    "！\n？\n…\n。",
    "/あ/\n/い/\n/う/",
  ]) {
    const input = segmentContentForTest(source);
    assert.deepEqual(detectVertical(input), input, source);
  }
});

test("verticalSlots preserves spaces and graphemes and pads only missing slots", () => {
  assert.deepEqual(verticalSlots("가 나", 4), ["가", " ", "나", "　"]);
  assert.deepEqual(verticalSlots(" 가　", 3), [" ", "가", "　"]);
  assert.deepEqual(verticalSlots("👩‍💻が", 2), ["👩‍💻", "が"]);
  assert.deepEqual(verticalSlots("", 2), ["　", "　"]);
  assert.deepEqual(verticalSlots("가", 0), []);
});

test("verticalSlots limits the widest slot without discarding excess text", () => {
  assert.deepEqual(verticalSlots("가나AB", 3), ["가", "나", "AB"]);
  assert.deepEqual(verticalSlots("AB가나", 3), ["AB", "가", "나"]);
  const source = "가 나 다 라 마 바 사";
  const result = verticalSlots(source, 3);
  assert.equal(result.length, 3);
  assert.equal(result.join(""), source);
  assert.deepEqual(verticalSlots(source, 1), [source]);
});
