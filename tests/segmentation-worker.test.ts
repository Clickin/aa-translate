import assert from "node:assert/strict";
import test from "node:test";
import {
  isNaturalJapaneseAutoSelectText,
  isSmartSelectCandidate,
  isStructuralAaFragmentText,
  segmentContentForTest,
} from "../workers/segmentation.worker";

test("natural Japanese auto-select accepts casual dialogue examples", () => {
  assert.equal(isNaturalJapaneseAutoSelectText("ポーランド分割ぅ！ｗ"), true);
  assert.equal(
    isNaturalJapaneseAutoSelectText(
      "やっぱりドラクマは蛮族だなと思ったけどエリスの遮断のせいじゃん",
    ),
    true,
  );
  assert.equal(
    isNaturalJapaneseAutoSelectText("エリス絶許だしそらドラクマは世界情勢から取り残されるよ"),
    true,
  );
  assert.equal(
    isNaturalJapaneseAutoSelectText("攻めで他所から略奪するのは辞めろってことだよ！"),
    true,
  );
  assert.equal(isNaturalJapaneseAutoSelectText("言わせんな恥ずかしいｗ"), true);
});

test("natural Japanese auto-select accepts speaker labels", () => {
  assert.equal(isNaturalJapaneseAutoSelectText("胡喜媚："), true);
  assert.equal(isNaturalJapaneseAutoSelectText("キョン子："), true);
  assert.equal(isNaturalJapaneseAutoSelectText("シオニー：　"), true);
  assert.equal(isNaturalJapaneseAutoSelectText("　マーティン：　"), true);
  assert.equal(isNaturalJapaneseAutoSelectText("　コータ："), true);
});

test("natural Japanese auto-select accepts short questions and long casual lines", () => {
  assert.equal(isNaturalJapaneseAutoSelectText("法治？"), true);
  assert.equal(
    isNaturalJapaneseAutoSelectText(
      "つまりこいつら潜在的な敵ってことか。族滅しなきゃ。になるだろアホか＞他領からの略奪",
    ),
    true,
  );
  assert.equal(isNaturalJapaneseAutoSelectText("他領からの略奪"), true);
});

test("natural Japanese auto-select keeps short AA fragments out", () => {
  assert.equal(isNaturalJapaneseAutoSelectText("人"), false);
  assert.equal(isNaturalJapaneseAutoSelectText("ノ："), false);
  assert.equal(isNaturalJapaneseAutoSelectText("123："), false);
});

test("structural AA fragments are hard negatives for smart selection", () => {
  for (const text of [
    "ﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ",
    "二二二二二二二二二",
    "¨¨¨¨¨¨¨ﾞ",
    "￣￣￣ﾞ",
    ",ｨ'",
    "竺竺竺竺竺ニ",
    "¨¨¨l弋ﾆﾆﾆﾆﾆﾆﾆアﾍ",
    "^^ｱ⌒寸＾＾",
    "/ﾆﾆﾆﾆﾆﾆﾆﾆｱ元元元元元≦竺竺竺竺",
    "ニニニニ",
    "l V/弋う' /// ヾ",
  ]) {
    assert.equal(isStructuralAaFragmentText(text), true, text);
  }
});

test("structural AA fragment guard keeps real dialogue candidates", () => {
  for (const text of [
    "シオニー：　",
    "　マーティン：　",
    "法治？",
    "他領からの略奪",
    "はい、という訳でこんにちは",
  ]) {
    assert.equal(isStructuralAaFragmentText(text), false, text);
  }
});

test("structural AA fragments are not rendered as selectable Japanese segments", () => {
  const segments =
    segmentContentForTest(`竺竺竺竺竺ニ|¨¨¨l弋ﾆﾆﾆﾆﾆﾆﾆアﾍ 　 ￣|^^ｱ⌒寸＾＾|￣.:.:/ﾆﾆﾆﾆﾆﾆﾆﾆｱ元元元元元≦竺竺竺竺
＾＾＾＾ |^^|]|＾＾＾,| : : :|＾ﾞ|.:.|¨¨¨¨¨~¨~||:::::＼　 | /＿＿_∨｜　 刈.:||￣￣￣ﾞ|| |^^^＾^＾^＾^＾| : |＾＾＾＾＾＾＾＾
二二_|::: |_| | :|｜.:.:.:| :_| |ﾆﾆﾆﾆﾆﾆ|_|::::_|ﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ|_::::|_|ニニニニ|_|:::ﾄ､|_|￢ー|::::: |ﾆﾆﾆﾆﾆﾆ
　　　　 |　　　　,ｨ'　　　 |　ｶｰﾝ！ｶｰﾝ！`);

  for (const text of [
    "竺竺竺竺竺ニ",
    "¨¨¨l弋ﾆﾆﾆﾆﾆﾆﾆアﾍ",
    "^^ｱ⌒寸＾＾",
    "/ﾆﾆﾆﾆﾆﾆﾆﾆｱ元元元元元≦竺竺竺竺",
    "ニニニニ",
    ",ｨ'",
  ]) {
    const segment = segments.find((item) => item.text.includes(text));
    assert.ok(segment, text);
    assert.equal(segment.isJapanese, false, text);
    assert.equal(isSmartSelectCandidate(segment), false, text);
  }
});

test("plain Japanese dialogue remains selectable after conservative filtering", () => {
  const segments = segmentContentForTest(`はい、という訳でこんにちは
前回で魔王様改めすずかを倒して
やる夫専用のマゾハメ穴にしたやる夫でございます
魔王は倒しましたが資材がまだ残っている！`);

  for (const text of [
    "はい、という訳でこんにちは",
    "前回で魔王様改めすずかを倒して",
    "やる夫専用のマゾハメ穴にしたやる夫でございます",
    "魔王は倒しましたが資材がまだ残っている！",
  ]) {
    const segment = segments.find((item) => item.text === text);
    assert.ok(segment, text);
    assert.equal(segment.isJapanese, true, text);
    assert.equal(isSmartSelectCandidate(segment), true, text);
  }
});

test("legacy strict dialogue snippets remain smart selectable inside AA context", () => {
  const segments =
    segmentContentForTest(`　　　　　　　　　 : :　　良いわねっ！！　　　　　　　　　  : : .
　　　　　　　 : :　　　　　　　分かったわねっ！！　　: : .
　　/::/::::::/-==ﾆ＼-=ﾆﾆﾆﾆﾆ|::: !::: !=-＼:::: !=//_==|:::::|:/::　| |　　　　　　　ﾀｯﾀｯﾀ`);

  for (const text of ["良いわねっ！！", "分かったわねっ！！", "ﾀｯﾀｯﾀ"]) {
    const segment = segments.find((item) => item.text === text);
    assert.ok(segment, text);
    assert.equal(segment.isJapanese, true, text);
    assert.equal(isSmartSelectCandidate(segment), true, text);
  }
});

test("meaningful Japanese text remains manually selectable even when not auto-selected", () => {
  const segments = segmentContentForTest(`資材
他領
遮断
世界情勢`);

  for (const text of ["資材", "他領", "遮断", "世界情勢"]) {
    const segment = segments.find((item) => item.text === text);
    assert.ok(segment, text);
    assert.equal(segment.isJapanese, true, text);
    assert.equal(isSmartSelectCandidate(segment), false, text);
  }
});

test("legacy slash-separated Japanese terms remain manually selectable", () => {
  const segments = segmentContentForTest(`攻撃力/防御力
魔法使い/戦士
生ゴミ
ファイル
大ヒット`);

  for (const text of ["攻撃力/防御力", "魔法使い/戦士", "生ゴミ", "ファイル", "大ヒット"]) {
    const segment = segments.find((item) => item.text === text);
    assert.ok(segment, text);
    assert.equal(segment.isJapanese, true, text);
    assert.equal(isSmartSelectCandidate(segment), false, text);
  }
});

test("aa-embedded Japanese fragments remain manually selectable but not auto-selected", () => {
  const segments = segmentContentForTest(`/芹云ミ ／
芹云ミ､
人､ ゝ 丿
ゝ 丿ｊ│/
ｶｰﾝ！ｶｰﾝ！`);

  for (const text of ["/芹云ミ", "芹云ミ､", "人､ ゝ 丿", "ゝ 丿ｊ", "ｶｰﾝ！ｶｰﾝ！"]) {
    const segment = segments.find((item) => item.text === text);
    assert.ok(segment, text);
    assert.equal(segment.isJapanese, true, text);
    assert.equal(isSmartSelectCandidate(segment), false, text);
  }
});

test("ambiguous drawing fragments stay manual even in whitespace or a forum post", () => {
  for (const text of [
    "、,ｨ==ﾐ",
    "乂弋こｿ",
    "ﾏﾆ!",
    "人-ﾊﾊ-",
    "ｨﾊﾐ",
    "ノイ",
    "人ハ",
    "ヌフ",
    "森森森杉",
    "斗ぅ笊气",
  ]) {
    for (const source of [
      `\n　　　${text}\n`,
      `32 名前：名無しさん 投稿日：2026/01/01 ID:abc\n${text}`,
    ]) {
      const segments = segmentContentForTest(source);
      assert.ok(
        segments.some((s) => s.text === text && s.isJapanese),
        text,
      );
      assert.deepEqual(smartTexts(source), [], text);
    }
  }
});

test("a short effect surrounded by drawing at the line end needs manual confirmation", () => {
  const source = "ﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ\nﾆﾆﾆﾆ　　ｶﾁｬ\nﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ";
  assert.deepEqual(smartTexts(source), []);
  assert.ok(segmentContentForTest(source).some((s) => s.text === "ｶﾁｬ" && s.isJapanese));
});

test("selection leaves indented reply anchors outside the translated phrase", () => {
  assert.deepEqual(smartTexts("ﾆﾆﾆﾆ　　　>>42　今日はいい天気ですね。"), [
    "今日はいい天気ですね。",
  ]);
});

function smartTexts(content: string) {
  const segments = segmentContentForTest(content);
  assert.equal(segments.map((segment) => segment.original).join(""), content);
  return segments.filter(isSmartSelectCandidate).map((segment) => segment.text);
}

test("short numeric dialogue needs open space, including commas between numbers", () => {
  for (const text of ["１０、１０ね", "10・10ね", "２０００だ"]) {
    assert.deepEqual(smartTexts(text), [text]);
    assert.deepEqual(smartTexts(`\nﾆﾆﾆﾆ    ${text}\n`), [text]);
    assert.deepEqual(smartTexts(`\nﾆﾆﾆﾆ│${text}\n`), []);
    assert.deepEqual(smartTexts(`\nﾆﾆﾆﾆ${text}\n`), []);
    assert.deepEqual(smartTexts(`\n${text}ﾆﾆﾆﾆ\n`), []);
    assert.deepEqual(smartTexts(`\nﾆﾆﾆﾆ  ${text}\n`), []);
    assert.deepEqual(smartTexts(`ﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ\n${text}\nﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ`), []);
  }
});

test("mixed words, readings and dotted ellipses stay intact next to art and in boxes", () => {
  for (const text of [
    "Ｓ級の魔物か",
    "BETAの大群",
    "Excelで計算する",
    "Excel入門",
    "No.1ヒーロー",
    "D&Dのゴブリンには…",
    "なんか．．．",
    "そうだな...",
    "まさか・・・",
    "序章-ﾌﾟﾛﾛｰｸﾞ-",
    "運命-ｻﾀﾞﾒ-",
    "ﾌﾟﾛﾛｰｸﾞが強烈だ",
  ]) {
    assert.deepEqual(smartTexts(`ﾆﾆﾆﾆ\nﾆﾆﾆﾆ    ${text}\nﾆﾆﾆﾆ`), [text]);
    assert.deepEqual(smartTexts(`┌──────────┐\n│${text}│.\n└──────────┘`), [text]);
  }
});

test("short dialogue next to art uses four display columns of space", () => {
  for (const text of ["え？", "陛下", "ｶﾁｬ", "ﾑﾆﾑﾆ♥", "２０００だ", "おーーー", "【間桐雁夜？】"]) {
    assert.deepEqual(smartTexts(`ﾆﾆﾆﾆ\nﾆﾆﾆﾆ　　${text}\nﾆﾆﾆﾆ`), [text]);
  }
  assert.deepEqual(smartTexts("┌────┐\n│え？│.\n└────┘"), ["え？"]);
});

test("distinct halfwidth effects and kana cries survive dense AA but not fill patterns", () => {
  for (const text of ["ｼﾞｬﾗｯ", "ｸｽｸｽ", "ﾑﾆﾑﾆ", "おーーー♪", "ぐっ", "うう"]) {
    assert.deepEqual(smartTexts(`ﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ\nﾆﾆﾆ　　${text}　　ﾆﾆﾆ\nﾆﾆﾆﾆﾆﾆﾆﾆﾆﾆ`), [text]);
  }
});

test("right-edge dialogue excludes drawing strokes and keeps numeric slashes", () => {
  assert.deepEqual(smartTexts("|ﾆﾆ / ∧　八、戦闘の経験値は…"), ["八、戦闘の経験値は…"]);
  assert.deepEqual(smartTexts("ノ三ミ　　　　　金を集めたが"), ["金を集めたが"]);
  assert.deepEqual(smartTexts("ﾆﾆﾆﾆ    ていうか16／16でも…"), ["ていうか16／16でも…"]);
});

test("short grade labels need a closed, aligned box, not isolated bars", () => {
  for (const label of ["A級", "Ｓ級"]) {
    assert.deepEqual(smartTexts(`┌────┐\n│　${label}　│\n└────┘`), [label]);
    assert.deepEqual(smartTexts(`│　${label}　│`), []);
    assert.deepEqual(smartTexts(`┌────┐\n│　${label}　│\n        └────┘`), []);
  }
  assert.deepEqual(smartTexts("┌────┐\n│　A人　│\n└────┘"), []);
});

test("open margins admit mixed terms, kana and repeated sounds without selecting strokes", () => {
  for (const text of ["対NPC戦", "チョコレートね", "はーーい♪"]) {
    assert.deepEqual(smartTexts(`|||::::\n|||::::　　${text}\n|||::::`), [text]);
  }
  assert.deepEqual(smartTexts("　　ｸｽｸｽｸｽ"), ["ｸｽｸｽｸｽ"]);
  assert.deepEqual(smartTexts("　　ﾊﾘﾊﾘﾊﾘ"), []);
  assert.deepEqual(smartTexts("ﾆﾆﾆ/　四、作戦の結果を報告します。"), [
    "四、作戦の結果を報告します。",
  ]);
  assert.deepEqual(smartTexts("|||::::　　対VVV戦"), []);
});

test("an AA overhang on both sides of mixed prose keeps it manual", () => {
  const text = "PCの使い方を説明します";
  const top = "|:::::::::::::|";
  const row = "|::::|　　" + text;
  assert.deepEqual(smartTexts([top, row, "|::::|"].join("\n")), [text]);
  const wrapped = [top, row, top].join("\n");
  assert.deepEqual(smartTexts(wrapped), []);
  assert.ok(segmentContentForTest(wrapped).some((s) => s.isJapanese && s.text === text));
});

test("post headers are inert, while body reactions and numbered replies are selected", () => {
  const header = "760 名前：普通の名無しさん[sage] 投稿日：2016/06/14(火) 12:34:56 ID:abc";
  const fullWidth = "７６３：名前：名無しさん 投稿日：2016/06/14(火) ID:abc";
  for (const line of [header, fullWidth, "763：名無しさん ◆abc 2016/06/14(火)"]) {
    assert.ok(segmentContentForTest(line).every((segment) => !segment.isJapanese));
  }
  assert.deepEqual(
    smartTexts(`${header}\nシュールｗ\n乙\n草\n${fullWidth}\n>>2564 なるほど\n>>2565乙`),
    ["シュールｗ", "乙", "草", "なるほど", "乙"],
  );
  assert.deepEqual(smartTexts(">>2564　そうだね！"), ["そうだね！"]);
});

test("art fragments and Latin-only text are not dialogue, even in a box or forum body", () => {
  for (const text of [
    "ﾊHHﾊ从",
    "ﾊﾘﾊﾘ",
    "ﾐﾒﾐﾒ",
    "Ｎ人",
    "BETA",
    "OK！",
    "乂ﾐ:::::乂ﾊ",
    "ミ　ミ",
    "ノ　ノ",
    "ﾄ ﾑ",
    "ﾆﾆﾆﾆ",
    ": : :",
    "ノ三ミ",
  ]) {
    assert.deepEqual(smartTexts(`\n${text}\n`), [], text);
    assert.deepEqual(smartTexts(`┌────┐\n│${text}│.\n└────┘`), [], text);
    assert.deepEqual(
      smartTexts(`760 名前：名無しさん 投稿日：2016/06/14(火) ID:abc\n${text}`),
      [],
      text,
    );
  }
});
