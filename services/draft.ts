import { logEvent } from "./diagnostics";
import type { TextSegment, ViewMode } from "../types";

const key = "aa-translator.draft.v1";

export interface Draft {
  fileName: string;
  content: string;
  viewMode: ViewMode;
  segments: TextSegment[];
}

export function loadDraft(): Draft | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const draft = JSON.parse(raw);
    if (typeof draft?.fileName !== "string" || !draft.fileName || typeof draft.content !== "string")
      return;
    if (!["smart", "raw", "viewer"].includes(draft.viewMode)) draft.viewMode = "raw";
    if (
      !Array.isArray(draft.segments) ||
      !draft.segments.every(
        (s: TextSegment) =>
          typeof s?.id === "string" &&
          typeof s.text === "string" &&
          typeof s.original === "string" &&
          (s.reviewGroup === undefined || typeof s.reviewGroup === "string") &&
          (s.pendingAnalysis === undefined || typeof s.pendingAnalysis === "boolean"),
      ) ||
      draft.segments.map((s: TextSegment) => s.text).join("") !== draft.content
    ) {
      draft.segments = [];
    }
    return draft;
  } catch {
    return;
  }
}

export function saveDraft(draft: Draft): string {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
    return "임시 저장됨";
  } catch {
    // Large AA documents can fit as text even when the segment metadata exceeds quota.
    try {
      localStorage.setItem(key, JSON.stringify({ ...draft, segments: [] }));
      logEvent("임시 저장 공간 부족 · 본문만 저장", "경고");
      return "본문만 저장됨 · 선택 상태 제외";
    } catch {
      logEvent("임시 저장 실패 · 문서를 다운로드하세요", "오류");
      return "임시 저장 실패 · 다운로드하세요";
    }
  }
}

export function clearDraft() {
  localStorage.removeItem(key);
}
