import assert from "node:assert/strict";
import test from "node:test";
import { createJob, readJob } from "../services/externalJob";

test("createJob exports the editor-facing v1 format with prompts and numbered blanks", () => {
  const job = createJob(["猫", "犬"], "존댓말로 번역", "猫: 고양이");
  assert.deepEqual(JSON.parse(JSON.stringify(job)), job);
  assert.equal(job.format, "fangal-aa-translation-job");
  assert.equal(job.version, 1);
  assert.ok(job.jobId);
  assert.ok(job.guide.some((line) => line.includes("translation")));
  assert.equal(job.systemPrompt, "존댓말로 번역");
  assert.equal(job.terminology, "猫: 고양이");
  assert.deepEqual(job.items, [
    { id: "#0001", source: "猫", translation: "" },
    { id: "#0002", source: "犬", translation: "" },
  ]);
});

test("readJob restores original order by ID even for repeated sources and partial results", () => {
  const job = createJob(["猫", "犬", "猫", "鳥", "魚"], "", "");
  const [first, second, third, fourth, fifth] = job.items;
  const items = [
    { ...third, translation: "고양이" },
    { ...second, translation: " \n" },
    { ...first, translation: " 냥이 " },
    { ...fourth, translation: null },
    { id: fifth.id, source: fifth.source },
  ];
  assert.deepEqual(readJob(job, { ...job, items }), [" 냥이 ", "", "고양이", "", ""]);
});

test("readJob rejects unrelated jobs, malformed files and changed items", () => {
  const job = createJob(["猫", "犬"], "", "");
  const [first, second] = job.items;
  for (const input of [
    null,
    {},
    { ...job, format: "other" },
    { ...job, version: 2 },
    createJob(["猫", "犬"], "", ""),
    { ...job, items: null },
    { ...job, items: [first] },
    { ...job, items: [first, second, second] },
    { ...job, items: [first, null] },
    { ...job, items: [first, first] },
    { ...job, items: [first, { ...second, id: "#9999" }] },
    { ...job, items: [first, { ...second, source: "猫" }] },
    { ...job, items: [first, { ...second, translation: 42 }] },
  ]) {
    assert.throws(() => readJob(job, input), /[가-힣]/);
  }
});
