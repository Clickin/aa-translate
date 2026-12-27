import { logFailure } from "../services/diagnostics";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SelectionRange, TextSegment, ViewMode } from "../types";
import { dragModes, selectBox, type DragMode } from "../src/shared/manual-selection";
import { editReviewedText, restoreReviewedText, reviewAt, reviewPairs } from "../src/shared/review";
import SegmentationWorker from "../workers/segmentation.worker?worker";

interface EditorProps {
  content: string;
  fileName?: string;
  onChange: (newContent: string) => void;
  onSelectionChange: (range: SelectionRange | null) => void;
  viewMode: ViewMode;
  segments: TextSegment[];
  onSegmentsChange: (segments: TextSegment[]) => void;
  dragMode: DragMode | null;
  onToggleDragMode: (mode: DragMode) => void;
  busy: boolean;
}

export const Editor = (props: EditorProps) => {
  const [fontSize, setFontSize] = createSignal(16);
  const pairs = createMemo(() => reviewPairs(props.segments));
  const [preview, setPreview] = createSignal<{
    id: string;
    mode: ViewMode;
    left: number;
    top: number;
    above: boolean;
  }>();
  const dismiss = () => setPreview(undefined);
  const showReview = (id: string, x: number, y: number) => {
    const above = y > window.innerHeight / 2;
    setPreview({
      id,
      mode: props.viewMode,
      left: Math.max(8, Math.min(x, window.innerWidth - 416)),
      top: above ? y - 20 : y + 24,
      above,
    });
  };
  const reviewEvents = {
    onPointerEnter: (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      if (!dragState && !e.buttons && el.dataset.review)
        showReview(el.dataset.review, e.clientX, e.clientY);
    },
    onPointerLeave: dismiss,
    onFocus: (e: FocusEvent) => {
      const el = e.currentTarget as HTMLElement;
      const rect = el.getBoundingClientRect();
      if (el.dataset.review) showReview(el.dataset.review, rect.left, rect.top);
    },
    onBlur: dismiss,
  };
  let worker: Worker | undefined;
  let requestId = 0;
  let dragOverlay: HTMLDivElement;
  let dragState: {
    pointerId: number;
    start: { x: number; y: number };
    current: { x: number; y: number };
  } | null = null;

  const handleSelect: JSX.EventHandler<HTMLTextAreaElement, Event> = (e) => {
    const textarea = e.currentTarget;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value.substring(start, end);
    props.onSelectionChange(text.trim() ? { start, end, text } : null);
    const id = text.trim() && reviewAt(props.segments, start, end);
    if (id) {
      const rect = textarea.getBoundingClientRect();
      showReview(id, rect.right - 424, rect.top);
    } else dismiss();
  };

  const handleRawChange: JSX.EventHandler<HTMLTextAreaElement, InputEvent> = (e) => {
    dismiss();
    const { value, selectionEnd } = e.currentTarget;
    if (props.segments.length)
      props.onSegmentsChange(editReviewedText(props.segments, props.content, value, selectionEnd));
    props.onChange(value);
  };

  onSettled(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
      if (
        props.viewMode !== "smart" ||
        props.busy ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const mode = event.key === "Escape" ? props.dragMode : dragModes[Number(event.key) - 1];
      if (!mode || (dragState && event.key !== "Escape")) return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.matches("input, textarea, select"))
      )
        return;
      if (document.querySelector(".aa-modal-overlay, dialog[open], [popover]:popover-open")) return;
      event.preventDefault();
      props.onToggleDragMode(mode);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      worker?.terminate();
    };
  });

  createEffect(
    () =>
      props.viewMode === "smart" &&
      (!props.segments.length || props.segments.some((s) => s.pendingAnalysis)) &&
      props.content,
    (content) => {
      if (!content) return;

      worker ??= new SegmentationWorker();
      worker.onerror = (event) => logFailure("대사 감지 워커", event.error);
      const currentRequestId = ++requestId;
      const handleMessage = (
        e: MessageEvent<{ type: string; requestId: number; segments: TextSegment[] }>,
      ) => {
        if (e.data.type === "result" && e.data.requestId === currentRequestId) {
          props.onSegmentsChange(restoreReviewedText(e.data.segments, props.segments));
        }
      };
      worker.addEventListener("message", handleMessage);
      worker.postMessage({ type: "segment", content, requestId: currentRequestId });
      return () => worker?.removeEventListener("message", handleMessage);
    },
  );

  const toggleSegmentSelection = (id: string) => {
    const target = props.segments.find((s) => s.id === id);
    if (!target || target.isTranslated || props.busy) return;
    if (props.dragMode === "remove" && !target.isSelected) return;
    const newSegments = props.segments.map((s) =>
      !s.isTranslated &&
      (s.id === id || (target.verticalGroup && s.verticalGroup === target.verticalGroup))
        ? { ...s, isSelected: !target.isSelected }
        : s,
    );
    props.onSegmentsChange(newSegments);
    props.onSelectionChange(null);
  };

  const handleWheel = (e: WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      setFontSize((prev) => Math.min(Math.max(10, prev - Math.sign(e.deltaY)), 32));
    }
  };

  const handlePointerDown: JSX.EventHandler<HTMLDivElement, PointerEvent> = (e) => {
    if (!props.dragMode || props.busy || !e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    const container = e.currentTarget;
    container.setPointerCapture(e.pointerId);

    const rect = container.getBoundingClientRect();
    const x = e.clientX - rect.left + container.scrollLeft;
    const y = e.clientY - rect.top + container.scrollTop;
    dragState = { pointerId: e.pointerId, start: { x, y }, current: { x, y } };

    dragOverlay.style.display = "block";
    dragOverlay.style.left = `${x}px`;
    dragOverlay.style.top = `${y}px`;
    dragOverlay.style.width = "0px";
    dragOverlay.style.height = "0px";
  };

  const handlePointerMove: JSX.EventHandler<HTMLDivElement, PointerEvent> = (e) => {
    if (dragState?.pointerId !== e.pointerId) return;
    const container = e.currentTarget;
    const rect = container.getBoundingClientRect();
    const x = e.clientX - rect.left + container.scrollLeft;
    const y = e.clientY - rect.top + container.scrollTop;
    dragState.current = { x, y };

    dragOverlay.style.left = `${Math.min(dragState.start.x, x)}px`;
    dragOverlay.style.top = `${Math.min(dragState.start.y, y)}px`;
    dragOverlay.style.width = `${Math.abs(x - dragState.start.x)}px`;
    dragOverlay.style.height = `${Math.abs(y - dragState.start.y)}px`;
  };

  const resetDragState: JSX.EventHandler<HTMLDivElement, PointerEvent> = (e) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragState = null;
    dragOverlay.style.display = "none";
    dragOverlay.style.width = "0px";
    dragOverlay.style.height = "0px";
  };

  const handlePointerUp: JSX.EventHandler<HTMLDivElement, PointerEvent> = (e) => {
    if (dragState?.pointerId !== e.pointerId) return;
    const { start, current } = dragState;
    resetDragState(e);

    // Short movements are clicks, not box selections.
    if (Math.hypot(current.x - start.x, current.y - start.y) < 5) return;

    const x1 = Math.min(start.x, current.x);
    const y1 = Math.min(start.y, current.y);
    const x2 = Math.max(start.x, current.x);
    const y2 = Math.max(start.y, current.y);
    const container = e.currentTarget;
    const containerRect = container.getBoundingClientRect();
    if (!props.dragMode || props.busy) return;
    const hits = new Map<string, [number, number]>();
    const range = document.createRange();
    const intersects = (rect: DOMRect) => {
      const x = rect.left - containerRect.left + container.scrollLeft;
      const y = rect.top - containerRect.top + container.scrollTop;
      return x < x2 && x + rect.width > x1 && y < y2 && y + rect.height > y1;
    };
    for (const segment of props.segments) {
      if (segment.isTranslated || !segment.text.trim()) continue;
      const el = document.getElementById(segment.id);
      if (!el || !intersects(el.getBoundingClientRect())) continue;
      const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      if (!node || node.nodeValue !== segment.text) continue;
      let offset = 0;
      let first = -1;
      let last = 0;
      for (const char of segment.text) {
        const end = offset + char.length;
        if (char.trim()) {
          range.setStart(node, offset);
          range.setEnd(node, end);
          if (intersects(range.getBoundingClientRect())) {
            if (first < 0) first = offset;
            last = end;
          }
        }
        offset = end;
      }
      if (first >= 0) hits.set(segment.id, [first, last]);
    }
    if (hits.size) props.onSegmentsChange(selectBox(props.segments, hits, props.dragMode));
  };

  const getViewerBackgroundColor = () => {
    const lowerName = (props.fileName ?? "").toLowerCase();
    return lowerName.endsWith(".mlt") || lowerName.endsWith(".ast") ? "#F0E0D6" : "#FAFAFA";
  };

  return (
    <div class="relative w-full h-full flex flex-col">
      <div class="aa-editor-control absolute top-2 right-4 z-10 flex gap-2 rounded-md p-1 backdrop-blur">
        <button
          onClick={() => setFontSize((f) => Math.max(10, f - 1))}
          class="rounded px-2 py-1 text-xs"
        >
          A-
        </button>
        <span class={["px-2 py-1 text-xs", { "font-mono": props.viewMode === "viewer" }]}>
          {fontSize()}px
        </span>
        <button
          onClick={() => setFontSize((f) => Math.min(32, f + 1))}
          class="rounded px-2 py-1 text-xs"
        >
          A+
        </button>
      </div>

      <Show when={preview()?.mode === props.viewMode && pairs().get(preview().id)}>
        {(pair) => (
          <div
            role="tooltip"
            id="aa-review"
            class="aa-panel fixed z-[60] max-h-[40vh] w-[min(25rem,calc(100vw-1rem))] overflow-auto rounded-md border p-3 text-sm shadow-xl whitespace-pre-wrap break-words pointer-events-none"
            style={{
              left: preview().left + "px",
              top: preview().top + "px",
              transform: preview().above ? "translateY(-100%)" : "none",
            }}
          >
            <div class="aa-muted mb-1 text-xs">원문</div>
            <div lang="ja" class="aa-title">
              {pair().original}
            </div>
            <div class="aa-muted mt-2 mb-1 text-xs">번역문</div>
            <div lang="ko" class="aa-title">
              {pair().translation.trimEnd()}
            </div>
          </div>
        )}
      </Show>
      <Switch>
        <Match when={props.viewMode === "viewer"}>
          <div
            class="w-full h-full p-4 overflow-auto whitespace-pre font-aa leading-tight select-text text-[#2e2e2e]"
            style={{
              "font-size": `${fontSize()}px`,
              "background-color": getViewerBackgroundColor(),
            }}
            onWheel={handleWheel}
            onScroll={dismiss}
          >
            <Show when={pairs().size} fallback={props.content}>
              <For each={props.segments} keyed={(s) => s.id}>
                {(seg) => (
                  <Show when={seg().isTranslated && seg().text} fallback={seg().text}>
                    <span
                      {...reviewEvents}
                      data-review={seg().id}
                      tabindex="0"
                      aria-describedby={preview()?.id === seg().id ? "aa-review" : undefined}
                      class="cursor-help"
                    >
                      {seg().text}
                    </span>
                  </Show>
                )}
              </For>
            </Show>
          </div>
        </Match>
        <Match when={props.viewMode === "raw"}>
          <textarea
            value={props.content}
            readonly={props.busy}
            onInput={handleRawChange}
            onBlur={dismiss}
            onSelect={handleSelect}
            onMouseUp={handleSelect}
            onKeyUp={handleSelect}
            onWheel={handleWheel}
            spellcheck={false}
            class="aa-editor w-full h-full p-4 resize-none focus:outline-none font-aa leading-tight"
            style={{ "font-size": `${fontSize()}px` }}
          />
        </Match>
        <Match when={props.viewMode === "smart"}>
          <div
            class={[
              "aa-editor relative h-full w-full overflow-auto whitespace-pre p-4 font-aa leading-tight select-none touch-none",
              { "cursor-crosshair": !!props.dragMode },
            ]}
            style={{ "font-size": `${fontSize()}px` }}
            onWheel={handleWheel}
            onScroll={dismiss}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={resetDragState}
          >
            <For each={props.segments} keyed={(seg) => seg.id}>
              {(seg) => (
                <Show
                  when={seg().isJapanese}
                  fallback={
                    <span id={seg().id} class="aa-aa-faint pointer-events-none">
                      {seg().text}
                    </span>
                  }
                >
                  <span
                    id={seg().id}
                    {...reviewEvents}
                    data-review={seg().isTranslated ? seg().id : undefined}
                    tabindex={seg().isTranslated && seg().text ? 0 : undefined}
                    aria-describedby={preview()?.id === seg().id ? "aa-review" : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSegmentSelection(seg().id);
                    }}
                    class={[
                      "rounded px-0.5 transition-colors duration-75 inline-block",
                      {
                        "cursor-pointer": !props.dragMode && !seg().isTranslated,
                        "aa-aa-translated cursor-help": seg().isTranslated,
                        "aa-aa-selected": !seg().isTranslated && seg().isSelected,
                        "aa-aa-japanese underline decoration-dotted":
                          !seg().isTranslated && !seg().isSelected,
                      },
                    ]}
                  >
                    {seg().text}
                  </span>
                </Show>
              )}
            </For>
            <div
              ref={(el) => {
                dragOverlay = el;
              }}
              class="aa-selection-box absolute hidden pointer-events-none z-20"
            />
          </div>
        </Match>
      </Switch>
    </div>
  );
};
