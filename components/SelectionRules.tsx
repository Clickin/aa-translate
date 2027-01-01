import { ListChecks, Trash2, X } from "@lucide/solid";
import { createSignal, For } from "solid-js";
import {
  applySelectionRules as applyRules,
  parseSelectionRules,
  selectedRulePhrases,
  type SelectionRule,
} from "../src/shared/selection-rules";
import type { TextSegment } from "../types";

const storageKey = "aat_selection_rules";
const labels = { always: "항상 선택", never: "항상 제외" };

function loadRules() {
  try {
    return parseSelectionRules(JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
  } catch {
    return new Map<string, SelectionRule>();
  }
}

export function applySelectionRules(segments: TextSegment[]): TextSegment[] {
  return applyRules(segments, loadRules());
}

export const SelectionRules = (props: { selected: TextSegment[] }) => {
  let dialog: HTMLDialogElement;
  const [rules, setRules] = createSignal(new Map<string, SelectionRule>());
  const [phrases, setPhrases] = createSignal(selectedRulePhrases([]));

  function open() {
    const settingsMenu = document.getElementById("aa-settings") as HTMLElement | null;
    if (settingsMenu?.matches(":popover-open")) settingsMenu.hidePopover();
    setRules(loadRules());
    setPhrases(selectedRulePhrases(props.selected));
    dialog.showModal();
  }

  function save(next: Map<string, SelectionRule>) {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...next]));
      setRules(next);
    } catch {
      alert("이 브라우저에 선택 규칙을 저장하지 못했습니다.");
    }
  }

  return (
    <>
      <button onClick={open} title="자동 선택 규칙" aria-label="자동 선택 규칙">
        <ListChecks class="size-4" />
        <span>선택 규칙</span>
      </button>
      <dialog
        ref={(el) => {
          dialog = el;
        }}
        class="aa-modal m-auto w-96 max-w-[95vw] rounded-md p-4 text-sm shadow-xl backdrop:bg-black/50"
        aria-label="자동 선택 규칙"
      >
        <div class="flex items-center justify-between">
          <h2 class="aa-title font-bold">자동 선택 규칙</h2>
          <button class="aa-muted p-1" onClick={() => dialog.close()} aria-label="닫기">
            <X class="w-4 h-4" />
          </button>
        </div>
        <p class="aa-muted my-2 text-xs">
          선택한 미번역 원문을 이 브라우저에 저장합니다. 다음 자동 선택부터 원문 전체가 일치할 때만
          적용됩니다. 한 글자와 그림 조각은 항상 선택에서 제외됩니다.
        </p>
        <div class="flex gap-2">
          <For each={["always", "never"] as const}>
            {(rule) => (
              <button
                class="aa-button flex-1 rounded p-2 disabled:opacity-50"
                disabled={!phrases()[rule].length}
                onClick={() => {
                  const next = new Map(rules());
                  for (const phrase of phrases()[rule]) next.set(phrase, rule);
                  save(next);
                }}
              >
                {labels[rule]} ({phrases()[rule].length})
              </button>
            )}
          </For>
        </div>
        <ul class="mt-2 max-h-[45vh] overflow-y-auto">
          <For each={[...rules()]}>
            {([phrase, rule]) => (
              <li class="aa-divider flex items-center gap-2 border-t py-1">
                <span class="aa-muted shrink-0 text-xs">{labels[rule]}</span>
                <span class="flex-1 truncate whitespace-pre" title={phrase}>
                  {phrase}
                </span>
                <button
                  class="aa-button-danger rounded p-1"
                  aria-label={`${phrase} 규칙 삭제`}
                  onClick={() => {
                    const next = new Map(rules());
                    next.delete(phrase);
                    save(next);
                  }}
                >
                  <Trash2 class="w-4 h-4" />
                </button>
              </li>
            )}
          </For>
        </ul>
      </dialog>
    </>
  );
};
