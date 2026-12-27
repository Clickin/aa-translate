import assert from "node:assert/strict";
import test from "node:test";
import { hdtransDictionary } from "../services/hdtrans";
import { readLocalDictionary } from "../services/hdtransDictionary";

test("hdTrans dictionaries preserve native options and prioritize user terms over defaults", async () => {
  const row = "やる夫\t야루오님\tname\tprio=2 force";
  const dict = await readLocalDictionary(new File([row], "UserDict_names.txt"));
  assert.equal(dict.format, "hdTrans");
  assert.equal(dict.text, row);
  const overlay = hdtransDictionary(
    [{ id: "custom", original: "やる夫", translated: "야루오님" }],
    true,
  );
  assert.deepEqual(
    overlay.split("\n").filter((line) => line.startsWith("やる夫\t")),
    ["やる夫\t야루오님\tn\tprio=2 force"],
  );
});

test("local dictionaries reject malformed rows, mixed formats and non-dictionary files", async () => {
  await assert.rejects(readLocalDictionary(new File(["# comment\nnot a row"], "a.tsv")), /2행/);
  await assert.rejects(
    readLocalDictionary(new File(["猫\t고양이\tn\n犬\t개\t1"], "b.tsv")),
    /섞여/,
  );
  await assert.rejects(
    readLocalDictionary(new File(["猫\t고양이"], "PreFilter.txt")),
    /사전을 선택/,
  );
  assert.throws(
    () => hdtransDictionary([{ id: "x", original: "犬", translated: "개\n猫\t고양이" }], false),
    /줄바꿈/,
  );
});
