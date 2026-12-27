import assert from "node:assert/strict";
import test from "node:test";
import { clearDraft, loadDraft, saveDraft, type Draft } from "../services/draft";

const draft: Draft = {
  fileName: "test.txt",
  content: "안녕",
  viewMode: "smart",
  segments: [
    {
      id: "1",
      text: "안녕",
      original: "こんにちは",
      isJapanese: true,
      isTranslated: true,
      isSelected: false,
    },
  ],
};

test("local drafts preserve translations, fall back to text on quota and tolerate bad data", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let stored: string | null = null;
  let limit = Infinity;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        if (value.length > limit) throw new DOMException("Full", "QuotaExceededError");
        stored = value;
      },
      removeItem: () => {
        stored = null;
      },
    },
  });
  try {
    assert.equal(loadDraft(), undefined);
    saveDraft(draft);
    assert.deepEqual(loadDraft(), draft);
    limit = JSON.stringify({ ...draft, segments: [] }).length;
    assert.match(saveDraft(draft), /본문만/);
    assert.deepEqual(loadDraft(), { ...draft, segments: [] });
    limit = 0;
    assert.match(saveDraft({ ...draft, content: "other" }), /실패/);
    assert.equal(loadDraft()?.content, draft.content);
    clearDraft();
    assert.equal(loadDraft(), undefined);
    stored = "bad json";
    assert.equal(loadDraft(), undefined);
    stored = JSON.stringify({ ...draft, content: "바뀐 원문" });
    assert.deepEqual(loadDraft()?.segments, []);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
