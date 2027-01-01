import { logEvent, logFailure } from "../services/diagnostics";
import { createEffect, createSignal, For, Show } from "solid-js";
import { X, Book, Plus, Trash2, Save, Upload, Download } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import type { DictionaryEntry } from "../types";
import {
  readLocalDictionary,
  storedDictionaries,
  type LocalDictionary,
} from "../services/hdtransDictionary";
import { DEFAULT_DICTIONARY } from "../services/translationService";

interface DictionaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  customDictionary: DictionaryEntry[];
  localDictionaries: LocalDictionary[] | undefined;
  setLocalDictionaries: (dictionaries: LocalDictionary[]) => void;
  setCustomDictionary: (dict: DictionaryEntry[]) => void;
  useDefaultDictionary: boolean;
  setUseDefaultDictionary: (use: boolean) => void;
}

export const DictionaryModal = (props: DictionaryModalProps) => {
  const [newOriginal, setNewOriginal] = createSignal("");
  const [newTranslated, setNewTranslated] = createSignal("");
  let fileInput: HTMLInputElement;

  createEffect(
    () => props.isOpen,
    (isOpen) => {
      if (!isOpen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") props.onClose();
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
  );

  const handleAdd = () => {
    if (newOriginal().trim() && newTranslated().trim()) {
      props.setCustomDictionary([
        ...props.customDictionary,
        {
          id: Date.now().toString(),
          original: newOriginal().trim(),
          translated: newTranslated().trim(),
        },
      ]);
      setNewOriginal("");
      setNewTranslated("");
    }
  };

  const handleDelete = (id: string) => {
    props.setCustomDictionary(props.customDictionary.filter((d) => d.id !== id));
  };

  const handleExport = () => {
    if (props.customDictionary.length === 0) {
      alert("내보낼 사전 데이터가 없습니다.");
      return;
    }
    const jsonStr = JSON.stringify(props.customDictionary, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `custom_dictionary_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const [saving, setSaving] = createSignal(false);
  const updateLocal = async (change: File[] | string) => {
    setSaving(true);
    try {
      const update =
        typeof change === "string"
          ? { remove: change }
          : { add: await Promise.all(change.map(readLocalDictionary)) };
      props.setLocalDictionaries(await storedDictionaries(update));
      logEvent(
        typeof change === "string"
          ? "hdTrans 사전 제거 완료"
          : `hdTrans 사전 ${change.length}개 저장 완료`,
      );
    } catch (error) {
      logFailure("hdTrans 사전 변경", error);
      alert(
        `hdTrans 사전 변경을 저장하지 못했습니다. 기존 사전은 유지됩니다.\n${error instanceof Error ? error.message : ""}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleImportClick = () => {
    fileInput.click();
  };

  const handleFileChange: JSX.ChangeEventHandler<HTMLInputElement, Event> = (e) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (Array.isArray(json)) {
          // Simple validation
          const valid = json.every((item) => item.id && item.original && item.translated);
          if (valid) {
            if (
              window.confirm(`현재 사전을 덮어쓰고 ${json.length}개의 항목을 불러오시겠습니까?`)
            ) {
              props.setCustomDictionary(json);
            }
          } else {
            alert("올바르지 않은 사전 파일 형식입니다.");
          }
        } else {
          alert("올바르지 않은 JSON 형식입니다.");
        }
      } catch {
        alert("파일을 읽는 중 오류가 발생했습니다.");
      }
      input.value = "";
    };
    reader.readAsText(file);
  };

  return (
    <Show when={props.isOpen}>
      <div
        class="aa-modal-overlay fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-sm"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dictionary-modal-title"
          class="aa-modal flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-md shadow-2xl"
        >
          <div class="aa-modal-header flex items-center justify-between border-b p-5">
            <h2
              id="dictionary-modal-title"
              class="aa-title flex items-center gap-2 text-lg font-bold"
            >
              <Book class="aa-linkish h-5 w-5" />
              번역 사전 설정
            </h2>
            <button
              aria-label="닫기"
              onClick={() => props.onClose()}
              class="aa-muted hover:text-[var(--aa-text)] transition-colors"
            >
              <X class="h-5 w-5" />
            </button>
          </div>

          <div class="flex-1 space-y-8 overflow-y-auto p-5">
            <section class="space-y-2">
              <h3 class="aa-title text-sm font-bold">hdTrans 전용 사전</h3>
              <p class="aa-muted text-xs">
                일본어와 한국어를 탭으로 구분한 TXT·TSV 또는 Ehnd UserDict*.txt를 여러 개
                선택하세요. 같은 이름은 교체됩니다. 이 브라우저에 자동 저장하고 다음 접속 시 다시
                적용합니다. AI에는 전송하지 않습니다.
              </p>
              <input
                type="file"
                multiple
                accept=".txt,.tsv"
                aria-label="hdTrans 사전 추가"
                class="aa-input w-full rounded p-2 text-xs"
                disabled={!props.localDictionaries || saving()}
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  if (files.length) void updateLocal(files);
                }}
              />
              <Show when={!props.localDictionaries || saving()}>
                <p class="aa-muted text-xs">{saving() ? "사전 저장 중…" : "사전 불러오는 중…"}</p>
              </Show>
              <For each={props.localDictionaries}>
                {(dict) => (
                  <div class="flex gap-2 items-center text-xs">
                    <span class="flex-1 truncate">
                      {dict.name} · {dict.format}
                    </span>
                    <button
                      class="aa-button rounded p-1"
                      aria-label={`${dict.name} 제거`}
                      disabled={saving()}
                      onClick={() => updateLocal(dict.name)}
                    >
                      <Trash2 class="size-4" />
                    </button>
                  </div>
                )}
              </For>
            </section>
            {/* Custom Dictionary Section */}
            <section>
              <div class="flex items-center justify-between mb-4">
                <h3 class="aa-muted text-sm font-bold uppercase tracking-wider flex items-center gap-2">
                  공용 사용자 사전 (AI에도 전송)
                </h3>
                <div class="flex gap-2">
                  <input
                    type="file"
                    ref={(el) => {
                      fileInput = el;
                    }}
                    onChange={handleFileChange}
                    accept=".json"
                    class="hidden"
                  />
                  <button
                    onClick={handleImportClick}
                    class="aa-button flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors"
                    title="JSON 파일 불러오기"
                  >
                    <Upload class="w-3 h-3" />
                    가져오기
                  </button>
                  <button
                    onClick={handleExport}
                    class="aa-button flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors"
                    title="JSON 파일로 저장"
                  >
                    <Download class="w-3 h-3" />
                    내보내기
                  </button>
                </div>
              </div>

              <div class="flex gap-2 mb-4">
                <input
                  type="text"
                  placeholder="원문 (예: 2ch)"
                  value={newOriginal()}
                  onInput={(e) => setNewOriginal(e.currentTarget.value)}
                  class="aa-input flex-1 rounded px-4 py-2 text-sm placeholder:text-[var(--aa-subtle)]"
                />
                <input
                  type="text"
                  placeholder="번역 (예: 투채널)"
                  value={newTranslated()}
                  onInput={(e) => setNewTranslated(e.currentTarget.value)}
                  class="aa-input flex-1 rounded px-4 py-2 text-sm placeholder:text-[var(--aa-subtle)]"
                />
                <button
                  onClick={handleAdd}
                  disabled={!newOriginal() || !newTranslated()}
                  class="aa-button-primary rounded px-4 py-2 transition-colors disabled:opacity-50"
                >
                  <Plus class="w-5 h-5" />
                </button>
              </div>

              {props.customDictionary.length > 0 ? (
                <div class="aa-panel-soft rounded-md divide-y divide-[var(--aa-border)]">
                  <For each={props.customDictionary}>
                    {(entry) => (
                      <div class="flex items-center justify-between p-3 text-sm">
                        <div class="flex items-center gap-4 flex-1">
                          <span class="aa-title w-1/2 truncate" title={entry.original}>
                            {entry.original}
                          </span>
                          <span class="aa-subtle">→</span>
                          <span class="aa-linkish w-1/2 truncate" title={entry.translated}>
                            {entry.translated}
                          </span>
                        </div>
                        <button
                          onClick={() => handleDelete(entry.id)}
                          class="aa-button-danger ml-2 rounded p-1 transition-colors"
                        >
                          <Trash2 class="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              ) : (
                <div class="aa-subtle rounded-md border-2 border-dashed border-[var(--aa-border)] py-8 text-center text-sm">
                  등록된 사용자 사전이 없습니다.
                </div>
              )}
            </section>

            {/* Default Dictionary Section */}
            <section class="aa-divider border-t pt-6">
              <div class="flex items-center justify-between mb-4">
                <div class="flex items-center gap-2">
                  <h3 class="aa-muted text-sm font-bold uppercase tracking-wider">
                    기본 제공 AA 사전
                  </h3>
                  <span class="aa-subtle text-xs">(야루오, 모나 등)</span>
                </div>
                <label class="flex items-center cursor-pointer">
                  <span class="aa-muted mr-3 text-sm">
                    {props.useDefaultDictionary ? "사용 중" : "사용 안 함"}
                  </span>
                  <div class="relative">
                    <input
                      type="checkbox"
                      class="sr-only"
                      checked={props.useDefaultDictionary}
                      onChange={(e) => props.setUseDefaultDictionary(e.currentTarget.checked)}
                    />
                    <div
                      class={`h-5 w-10 rounded-full shadow-inner transition-colors ${props.useDefaultDictionary ? "bg-[var(--aa-accent)]" : "bg-[var(--aa-border)]"}`}
                    ></div>
                    <div
                      class={`absolute left-1 top-1 bg-white w-3 h-3 rounded-full shadow transition-transform ${props.useDefaultDictionary ? "translate-x-5" : "translate-x-0"}`}
                    ></div>
                  </div>
                </label>
              </div>

              {props.useDefaultDictionary ? (
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 opacity-100 transition-opacity duration-300">
                  <For each={DEFAULT_DICTIONARY}>
                    {(entry) => (
                      <div class="aa-panel-soft rounded px-3 py-2 text-xs flex justify-between items-center">
                        <span class="aa-muted">{entry.original}</span>
                        <span style={{ color: "var(--aa-success)" }}>{entry.translated}</span>
                      </div>
                    )}
                  </For>
                </div>
              ) : (
                <div class="aa-subtle py-8 text-center text-sm opacity-70">
                  기본 사전이 비활성화되었습니다.
                </div>
              )}
            </section>
          </div>

          <div class="aa-modal-footer flex justify-end border-t p-4">
            <button
              onClick={() => props.onClose()}
              class="aa-button-primary flex items-center gap-2 rounded px-5 py-2 text-sm font-medium transition-colors"
            >
              <Save class="w-4 h-4" />
              설정 저장 및 닫기
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};
