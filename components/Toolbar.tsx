import { Wand2, X, Loader2, RotateCcw, ScanSearch, Type, CheckSquare, Eye } from "@lucide/solid";
import type { SelectionRange, ViewMode } from "../types";

import { dragModes, type DragMode } from "../src/shared/manual-selection";

interface ToolbarProps {
  selection: SelectionRange | null;
  isTranslating: boolean;
  onTranslate: () => void;
  onClearSelection: () => void;
  lastTranslation: { original: string; translated: string } | null;
  onUndo: () => void;

  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  smartSelectionCount: number;
  onAutoSelect: () => void;
  onSmartTranslate: () => void;

  dragMode: DragMode | null;
  onToggleDragMode: (mode: DragMode) => void;
}

export const Toolbar = (props: ToolbarProps) => {
  return (
    <div
      role="group"
      aria-label="번역 도구"
      class="aa-header flex shrink-0 flex-wrap items-center gap-1.5 border-b px-2 py-1.5 text-xs sm:px-4 sm:text-sm lg:fixed lg:bottom-12 lg:left-1/2 lg:z-20 lg:w-max lg:max-w-[calc(100%-2rem)] lg:-translate-x-1/2 lg:rounded-xl lg:border lg:p-2 lg:shadow-xl lg:backdrop-blur-md"
    >
      <div class="flex flex-wrap items-center gap-1.5 max-lg:flex-1">
        <div class="aa-toolbar-group flex rounded-md p-0.5 sm:mr-1">
          <button
            onClick={() => props.onChangeViewMode("raw")}
            class={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-all sm:px-3 sm:text-sm ${
              props.viewMode === "raw"
                ? "aa-button-active shadow"
                : "aa-muted hover:bg-[var(--aa-surface)] hover:text-[var(--aa-text)]"
            }`}
            title="텍스트 편집 모드"
          >
            <Type class="h-4 w-4" />
            <span class="hidden sm:inline">편집</span>
          </button>
          <button
            onClick={() => props.onChangeViewMode("smart")}
            class={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-all sm:px-3 sm:text-sm ${
              props.viewMode === "smart"
                ? "aa-button-active shadow"
                : "aa-muted hover:bg-[var(--aa-surface)] hover:text-[var(--aa-text)]"
            }`}
            title="자동 감지 번역 모드"
          >
            <ScanSearch class="h-4 w-4" />
            <span class="hidden sm:inline">스마트</span>
          </button>
          <button
            onClick={() => props.onChangeViewMode("viewer")}
            class={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-all sm:px-3 sm:text-sm ${
              props.viewMode === "viewer"
                ? "aa-button-active shadow"
                : "aa-muted hover:bg-[var(--aa-surface)] hover:text-[var(--aa-text)]"
            }`}
            title="읽기 전용 뷰어 모드"
          >
            <Eye class="h-4 w-4" />
            <span class="hidden sm:inline">뷰어</span>
          </button>
        </div>

        {props.viewMode !== "viewer" && <div class="aa-rule mx-0.5 hidden h-6 w-px sm:block"></div>}

        {props.viewMode === "viewer" ? (
          <span class="aa-subtle px-2 text-xs sm:text-sm">읽기 전용 모드입니다</span>
        ) : props.viewMode === "raw" ? (
          props.selection ? (
            <>
              <span class="aa-muted ml-1 max-w-[120px] truncate font-mono text-xs sm:text-sm">
                {props.selection?.text}
              </span>
              <button
                onClick={() => props.onTranslate()}
                disabled={props.isTranslating}
                class="aa-button-primary flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm"
              >
                {props.isTranslating ? (
                  <Loader2 class="h-4 w-4 animate-spin" />
                ) : (
                  <Wand2 class="h-4 w-4" />
                )}
                번역
              </button>
              <button
                aria-label="선택 취소"
                onClick={() => props.onClearSelection()}
                class="aa-button rounded p-1.5"
              >
                <X class="h-4 w-4" />
              </button>
            </>
          ) : (
            <span class="aa-subtle px-2 text-xs sm:text-sm">텍스트를 드래그하세요</span>
          )
        ) : (
          <>
            <button
              disabled={props.isTranslating}
              onClick={props.onAutoSelect}
              aria-keyshortcuts="0"
              class="aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:text-sm"
              title="모든 일본어 텍스트 선택"
            >
              <CheckSquare class="h-3.5 w-3.5" />
              <span>자동 선택</span>
              <kbd
                aria-hidden="true"
                class="hidden rounded border px-1 text-[11px] opacity-70 sm:inline"
              >
                0
              </kbd>
            </button>
            {dragModes.map((mode, index) => (
              <button
                onClick={() => props.onToggleDragMode(mode)}
                class={[
                  "flex items-center gap-1.5 rounded px-2 py-1.5 text-xs transition-colors sm:px-2.5 sm:text-sm",
                  props.dragMode === mode
                    ? "aa-button-active"
                    : "aa-muted hover:bg-[var(--aa-surface)] hover:text-[var(--aa-text)]",
                ]}
                aria-pressed={props.dragMode === mode ? "true" : "false"}
                aria-keyshortcuts={String(index + 1)}
                title={
                  mode === "remove"
                    ? "드래그한 글자만 선택에서 빼기"
                    : mode === "horizontal"
                      ? "가로 드래그 선택"
                      : "세로 한 열을 위에서 아래로 묶기"
                }
              >
                {mode === "remove" ? "해제" : mode === "horizontal" ? "가로" : "세로"}
                <kbd
                  aria-hidden="true"
                  class="hidden rounded border px-1 text-[11px] opacity-70 sm:inline"
                >
                  {index + 1}
                </kbd>
              </button>
            ))}

            {props.smartSelectionCount > 0 && (
              <>
                <div class="aa-rule mx-0.5 hidden h-6 w-px sm:block"></div>
                <span class="aa-linkish whitespace-nowrap text-xs font-bold max-lg:ml-auto lg:mr-1">
                  {props.smartSelectionCount}개 선택됨
                </span>
                <button
                  onClick={() => props.onSmartTranslate()}
                  disabled={props.isTranslating}
                  class="aa-button-primary flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm"
                >
                  {props.isTranslating ? (
                    <>
                      <Loader2 class="h-4 w-4 animate-spin" />
                      <span>처리 중...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 class="h-4 w-4" />
                      <span>일괄 번역</span>
                    </>
                  )}
                </button>
              </>
            )}
            {props.smartSelectionCount === 0 && !props.dragMode && (
              <span class="aa-subtle px-2 text-xs sm:text-sm">클릭하여 선택</span>
            )}
            {props.smartSelectionCount === 0 && props.dragMode && (
              <span class="aa-linkish animate-pulse px-2 text-xs sm:text-sm">
                {props.dragMode === "remove" ? "드래그하여 선택 해제..." : "드래그하여 선택..."}
              </span>
            )}
          </>
        )}
      </div>

      {props.lastTranslation && (
        <div class="flex items-center">
          <button
            onClick={() => props.onUndo()}
            class="aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:text-sm"
          >
            <RotateCcw class="h-3.5 w-3.5" />
            되돌리기
          </button>
        </div>
      )}
    </div>
  );
};
