import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { FileUpload } from "./components/FileUpload";
import { editReviewedText } from "./src/shared/review";
import type { DragMode } from "./src/shared/manual-selection";
import { Editor } from "./components/Editor";
import { Toolbar } from "./components/Toolbar";
import { LogPanel } from "./components/LogPanel";
import { entries, logOpen, setLogOpen, logEvent, logFailure } from "./services/diagnostics";
import { SystemReport } from "./components/SystemReport";
import { UsageStats } from "./components/UsageStats";
import { ChangelogModal } from "./components/ChangelogModal";
import { DictionaryModal } from "./components/DictionaryModal";
import { PromptModal } from "./components/PromptModal";
import { ProfileModal } from "./components/ProfileModal";
import type {
  SelectionRange,
  ViewMode,
  TextSegment,
  ApiUsageStats,
  DictionaryEntry,
  TranslationProfile,
} from "./types";
import {
  translateSelection,
  translateBatch,
  DEFAULT_SYSTEM_PROMPT,
} from "./services/translationService";
import {
  deleteProfile,
  fetchProfileModels,
  fetchProfiles,
  saveProfile,
  testProfile,
} from "./services/profileService";
import { ExternalJob } from "./components/ExternalJob";
import { ImageExport } from "./components/ImageExport";
import { SelectionRules, applySelectionRules } from "./components/SelectionRules";
import { generateDictionaryPrompt } from "./src/shared/prompts";
import {
  applyTranslations,
  type TranslationGroup,
  groupSelectedJapaneseSentences,
} from "./src/shared/grouping";
import { selectProfileId } from "./src/shared/profile-selection";
import {
  FileText,
  Info,
  Activity,
  Download,
  Coins,
  History,
  Book,
  MessageSquareQuote,
  Server,
  CheckSquare,
  Bell,
  BellOff,
  Moon,
  Sun,
} from "@lucide/solid";
import { storedDictionaries, type LocalDictionary } from "./services/hdtransDictionary";
import { translateLocal } from "./services/hdtrans";
import { clearDraft, loadDraft, saveDraft } from "./services/draft";
import { translationNotifier } from "./services/notificationService";

type ThemeMode = "dark" | "bright";

function App() {
  const restored = loadDraft();
  const [content, setContent] = createSignal(restored?.content ?? "");
  const [fileName, setFileName] = createSignal(restored?.fileName ?? "");
  const [viewMode, setViewMode] = createSignal<ViewMode>(restored?.viewMode ?? "smart");
  const [dragMode, setDragMode] = createSignal<DragMode | null>(null);
  const toggleDragMode = (mode: DragMode) =>
    setDragMode((active) => (active === mode ? null : mode));
  const [selection, setSelection] = createSignal<SelectionRange | null>(null);
  const [segments, setSegments] = createSignal<TextSegment[]>(restored?.segments ?? []);
  const [draftStatus, setDraftStatus] = createSignal(restored ? "임시 저장본 복원됨" : "");
  let saveTimer: number | undefined;

  const flushDraft = () => {
    if (saveTimer === undefined) return;
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    if (fileName()) {
      setDraftStatus(
        saveDraft({
          fileName: fileName(),
          content: content(),
          viewMode: viewMode(),
          segments: segments(),
        }),
      );
    }
  };

  createEffect(
    () => [fileName(), content(), viewMode(), segments()] as const,
    ([name], previous) => {
      if (!name || !previous) return;
      window.clearTimeout(saveTimer);
      setDraftStatus("임시 저장 대기 중");
      saveTimer = window.setTimeout(flushDraft, 1000);
    },
  );

  onSettled(() => {
    const onVisibilityChange = () => {
      if (document.hidden) flushDraft();
    };
    window.addEventListener("pagehide", flushDraft);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flushDraft);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      flushDraft();
    };
  });

  const [isTranslating, setIsTranslating] = createSignal(false);
  const [useHdTrans, setUseHdTrans] = createSignal(
    localStorage.getItem("aat_engine") === "hdtrans",
  );
  const [isReportOpen, setIsReportOpen] = createSignal(false);
  const [isStatsOpen, setIsStatsOpen] = createSignal(false);
  const [isChangelogOpen, setIsChangelogOpen] = createSignal(false);
  const [isDictOpen, setIsDictOpen] = createSignal(false);
  const [isPromptOpen, setIsPromptOpen] = createSignal(false);
  const [isProfileOpen, setIsProfileOpen] = createSignal(false);
  const [themeMode, setThemeMode] = createSignal<ThemeMode>(
    localStorage.getItem("aat_theme_mode") === "bright" ? "bright" : "dark",
  );
  const [isNotificationEnabled, setIsNotificationEnabled] = createSignal(
    localStorage.getItem("aat_notify_on_complete") !== "false",
  );

  const historyStack: { prevContent: string; prevSegments: TextSegment[] }[] = [];
  const [lastTranslated, setLastTranslated] = createSignal<{
    original: string;
    translated: string;
  } | null>(null);

  const [profiles, setProfiles] = createSignal<TranslationProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = createSignal<string | undefined>(
    localStorage.getItem("aat_profile_id") || undefined,
  );

  const refreshProfiles = async (preferredProfileId?: string) => {
    const loaded = await fetchProfiles();
    setProfiles(loaded);
    setActiveProfileId((currentId) => selectProfileId(loaded, currentId, preferredProfileId));
  };

  onSettled(() => {
    refreshProfiles().catch((error) => {
      logFailure("프로필 불러오기", error);
      setIsProfileOpen(true);
    });
  });

  createEffect(activeProfileId, (id) => {
    if (id) {
      localStorage.setItem("aat_profile_id", id);
    }
  });

  createEffect(isNotificationEnabled, (enabled) => {
    localStorage.setItem("aat_notify_on_complete", String(enabled));
  });

  createEffect(themeMode, (mode) => {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem("aat_theme_mode", mode);
  });

  // Dictionary State with Persistence
  const savedDictionary = localStorage.getItem("aat_custom_dict");
  const [customDictionary, setCustomDictionary] = createSignal<DictionaryEntry[]>(
    savedDictionary ? JSON.parse(savedDictionary) : [],
  );

  const [localDictionaries, setLocalDictionaries] = createSignal<LocalDictionary[]>();
  onSettled(() => {
    storedDictionaries().then(setLocalDictionaries, (error) => {
      logFailure("hdTrans 사전 복원", error);
      setLocalDictionaries([]);
      alert("이 브라우저에 저장한 hdTrans 전용 사전을 불러오지 못했습니다.");
    });
  });
  const [useDefaultDictionary, setUseDefaultDictionary] = createSignal(true);

  // Persist Dictionary
  createEffect(customDictionary, (dictionary) => {
    localStorage.setItem("aat_custom_dict", JSON.stringify(dictionary));
  });

  // Prompt State
  const [systemPrompt, setSystemPrompt] = createSignal<string>(DEFAULT_SYSTEM_PROMPT);

  // Stats State
  const [apiStats, setApiStats] = createSignal<ApiUsageStats>({
    requestCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalCost: 0,
  });

  const handleFileLoaded = (newContent: string, name: string) => {
    setContent(newContent);
    setFileName(name);
    setSelection(null);
    setSegments([]);
    historyStack.length = 0;
    // 내용이 비어있으면 자동으로 편집(raw) 모드로 전환
    setViewMode(newContent.trim() === "" ? "raw" : "smart");
    setDragMode(null);
    setLastTranslated(null);
  };

  const updateStats = (usage: {
    inputTokens: number;
    outputTokens: number;
    cost: number;
    requestCount?: number;
  }) => {
    setApiStats((prev) => ({
      requestCount: prev.requestCount + (usage.requestCount || 1),
      inputTokens: prev.inputTokens + usage.inputTokens,
      outputTokens: prev.outputTokens + usage.outputTokens,
      totalCost: prev.totalCost + usage.cost,
    }));
  };

  const handleDownload = () => {
    const text = content();
    const currentFileName = fileName();
    if (!text) return;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;

    let downloadName = "translation.txt";
    if (currentFileName) {
      const lastDotIndex = currentFileName.lastIndexOf(".");
      if (lastDotIndex !== -1) {
        const name = currentFileName.substring(0, lastDotIndex);
        const ext = currentFileName.substring(lastDotIndex);
        downloadName = `${name}_translated${ext}`;
      } else {
        downloadName = `${currentFileName}_translated.txt`;
      }
    }

    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const startTranslation = (action: string) => {
    const engine = useHdTrans()
      ? "hdTrans"
      : activeProfile()?.provider === "chatgpt"
        ? `ChatGPT 구독 · 추론 ${activeProfile().reasoningEffort ?? "자동"}${viewMode() === "smart" ? ` · 최대 ${activeProfile().parallelism ?? 3}개 병렬` : ""}`
        : activeProfile()?.provider === "gemini"
          ? "Gemini"
          : activeProfile()
            ? "OpenAI 호환"
            : "AI";
    const start = performance.now();
    logEvent(`${engine} · ${action} 시작`);
    return (result: string, warn = false) => {
      const duration = ((performance.now() - start) / 1000).toFixed(1);
      logEvent(`${engine} · ${action} ${result} · ${duration}초`, warn ? "경고" : "정보");
    };
  };

  const handleRawTranslate = async () => {
    const range = selection();
    if (!range || isTranslating()) return;

    const originalContent = content();
    const notify = isNotificationEnabled();

    const finish = startTranslation("선택 번역");
    setIsTranslating(true);
    const originalSegments = segments();
    void translationNotifier.requestPermission(notify);

    try {
      const { text: translatedText, usage } = useHdTrans()
        ? {
            text: (
              await translateLocal(
                [range.text],
                customDictionary(),
                useDefaultDictionary(),
                localDictionaries(),
              )
            )[0],
            usage: null,
          }
        : await translateSelection(
            range.text,
            customDictionary(),
            useDefaultDictionary(),
            systemPrompt(),
            activeProfileId(),
          );

      if (usage) updateStats(usage);
      if (content() !== originalContent || segments() !== originalSegments) {
        finish("결과 미적용 · 원문 또는 선택 변경", true);
        return;
      }
      historyStack.push({ prevContent: originalContent, prevSegments: originalSegments });
      const isUnchanged = translatedText.trim() === range.text.trim();

      finish(isUnchanged ? "결과가 원문과 동일" : "완료", isUnchanged);
      const before = originalContent.substring(0, range.start);
      const after = originalContent.substring(range.end);
      const newContent = before + translatedText + after;

      setContent(newContent);
      if (newContent !== originalContent) {
        setSegments(
          editReviewedText(
            originalSegments,
            originalContent,
            newContent,
            range.start + translatedText.length,
            isUnchanged ? undefined : range,
          ),
        );
      }

      setLastTranslated({ original: range.text, translated: translatedText });

      if (!isUnchanged) {
        setSelection(null);
      } else {
        // 원문과 동일한 경우 선택 상태 유지 (길이가 달라졌을 수 있으므로 업데이트)
        setSelection({
          start: range.start,
          end: range.start + translatedText.length,
          text: translatedText,
        });
      }
      translationNotifier.notify(
        {
          title: "번역 완료",
          body: "선택 영역 번역이 완료되었습니다.",
        },
        notify,
      );
    } catch (error: any) {
      translationNotifier.notify(
        {
          title: "번역 실패",
          body: error.message || "알 수 없는 오류",
        },
        notify,
      );
      logFailure("선택 번역", error);
      setLogOpen(true);
    } finally {
      setIsTranslating(false);
    }
  };

  const applyBatch = (groups: TranslationGroup[], translations: string[]) => {
    const { result, completed } = applyTranslations(segments(), groups, translations);
    if (completed) {
      historyStack.push({ prevContent: content(), prevSegments: segments() });
      setSegments(result);
      setContent(result.map((segment) => segment.text).join(""));
      setLastTranslated({ original: String(groups.length), translated: String(completed) });
    }
    if (completed !== groups.length) {
      alert(`${completed}/${groups.length}개 번역 완료. 미번역 대사는 선택된 채로 남겨두었습니다.`);
    }
    return completed;
  };

  const handleSmartTranslate = async () => {
    const originalSegments = segments();
    const groups = groupSelectedJapaneseSentences(originalSegments);
    if (!groups.length || isTranslating()) return;
    const notify = isNotificationEnabled();
    const finish = startTranslation(`일괄 번역 ${groups.length}건`);
    setIsTranslating(true);
    void translationNotifier.requestPermission(notify);

    try {
      const textsToTranslate = groups.map((group) => group.text);
      const { translations: translatedTexts, usage } = useHdTrans()
        ? {
            translations: await translateLocal(
              textsToTranslate,
              customDictionary(),
              useDefaultDictionary(),
              localDictionaries(),
            ),
            usage: null,
          }
        : await translateBatch(
            textsToTranslate,
            customDictionary(),
            useDefaultDictionary(),
            systemPrompt(),
            activeProfileId(),
          );

      if (usage) updateStats(usage);
      if (originalSegments !== segments()) {
        finish("결과 미적용 · 원문 또는 선택 변경", true);
        alert("번역 중 원문 또는 선택이 바뀌어 결과를 적용하지 않았습니다.");
        return;
      }
      const completed = applyBatch(groups, translatedTexts);
      finish(
        `중 ${completed}건 완료${usage ? ` · API 요청 ${usage.requestCount}회` : ""}`,
        completed !== groups.length,
      );
      translationNotifier.notify(
        {
          title: completed === groups.length ? "번역 완료" : "미번역 대사 확인",
          body: `${completed}/${groups.length}개 번역, ${usage ? `API 요청 ${usage.requestCount}회` : "hdTrans 로컬"}`,
        },
        notify,
      );
    } catch (error: any) {
      translationNotifier.notify(
        {
          title: "번역 실패",
          body: error.message || "알 수 없는 오류",
        },
        notify,
      );
      logFailure("일괄 번역", error);
      setLogOpen(true);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleSelectAllJapanese = () => {
    setSegments((current) =>
      applySelectionRules(
        current.map((s) => {
          if (s.isTranslated) {
            return s.isSelected ? { ...s, isSelected: false } : s;
          }

          return s.isStrictJapanese ||
            s.isAutoSelected ||
            s.isBoxedDialogue ||
            s.isContextDialogue ||
            s.isArrowBox ||
            s.isVerticalBox ||
            s.isIndentedDialogue ||
            s.isIsolatedDialogue
            ? { ...s, isSelected: true }
            : s;
        }),
      ),
    );
  };

  const handleUndo = () => {
    const last = historyStack.pop();
    if (last) {
      setContent(last.prevContent);
      setSegments(last.prevSegments);
      setLastTranslated(null);
    }
  };

  const handleClear = () => {
    if (
      !window.confirm(
        "문서를 닫고 이 브라우저의 임시 저장본도 삭제할까요? 필요한 파일은 먼저 다운로드하세요.",
      )
    )
      return;
    try {
      clearDraft();
    } catch (error) {
      logFailure("임시 저장본 삭제", error);
      alert("임시 저장본을 삭제할 수 없어 문서를 닫지 않았습니다.");
      return;
    }
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    setDraftStatus("");
    setContent("");
    setFileName("");
    setSelection(null);
    setSegments([]);
    historyStack.length = 0;
    setLastTranslated(null);
  };

  const activeProfile = createMemo(() =>
    profiles().find((profile) => profile.id === activeProfileId()),
  );

  return (
    <div class="aa-app flex h-screen w-full flex-col">
      <header class="aa-header flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-6 z-20">
        <div class="flex min-w-0 items-center gap-3">
          <div class="aa-brand-mark rounded-md p-1.5">
            <FileText class="w-5 h-5" />
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h1 class="aa-title font-bold leading-none">AA Translator</h1>
              <a
                class="aa-linkish text-xs"
                href={`https://github.com/Clickin/aa-translate/tree/${import.meta.env.VITE_SOURCE_REVISION}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                소스 · AGPL-3.0-only
              </a>
            </div>
            <div class="flex min-w-0 items-center gap-2 mt-0.5">
              <span class="aa-muted max-w-[150px] truncate font-mono text-[10px] sm:max-w-[260px]">
                {useHdTrans()
                  ? isTranslating()
                    ? "hdTrans · 사전 로드 및 번역 중…"
                    : "hdTrans · 로컬 WASM"
                  : activeProfile()
                    ? activeProfile().provider === "chatgpt"
                      ? `ChatGPT 구독 / ${activeProfile().model || "자동"}`
                      : `${activeProfile().provider} / ${activeProfile().model}`
                    : "NO PROFILE"}
              </span>
              <Show when={!useHdTrans() && activeProfile()?.provider === "chatgpt"}>
                <a
                  class="aa-linkish"
                  target="_blank"
                  rel="noopener noreferrer"
                  href="https://chatgpt.com/settings/usage"
                >
                  사용량 관리
                </a>
              </Show>
              <span class="aa-rule h-2.5 w-0.5"></span>
              <button
                onClick={() => setIsStatsOpen(true)}
                class="aa-linkish flex items-center gap-1 font-mono text-[10px] transition-colors"
                title="예상 비용 보기"
              >
                <Coins class="w-3 h-3" />${apiStats().totalCost.toFixed(6)} (예상)
              </button>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 sm:gap-4">
          <div class="flex flex-wrap items-center justify-end gap-2">
            <select
              aria-label="번역 엔진"
              class="aa-input rounded px-2 py-1.5 text-xs"
              disabled={isTranslating()}
              value={useHdTrans() ? "hdtrans" : "api"}
              onChange={(event) => {
                const engine = event.currentTarget.value;
                setUseHdTrans(engine === "hdtrans");
                localStorage.setItem("aat_engine", engine);
              }}
            >
              <option value="api">
                {activeProfile()?.provider === "chatgpt" ? "AI · ChatGPT 구독" : "AI · API 프로필"}
              </option>
              <option value="hdtrans">hdTrans · 기계번역</option>
            </select>
            <Show when={useHdTrans()}>
              <a
                class="aa-linkish text-xs"
                href="./hdtrans/about.html"
                target="_blank"
                rel="noopener noreferrer"
                title="최초 번역 시 약 26 MB 다운로드 · 소스 및 라이선스"
              >
                hdTrans 안내
              </a>
            </Show>
            <button
              onClick={() => {
                const next = setIsNotificationEnabled((enabled) => !enabled);
                if (next) {
                  void translationNotifier.requestPermission(true);
                }
              }}
              class={`aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs transition-colors sm:px-3 ${isNotificationEnabled() ? "aa-button-active" : ""}`}
              title={isNotificationEnabled() ? "번역 완료 알림 끄기" : "번역 완료 알림 켜기"}
            >
              {isNotificationEnabled() ? (
                <Bell class="w-3.5 h-3.5" />
              ) : (
                <BellOff class="w-3.5 h-3.5" />
              )}
              <span class="hidden sm:inline">알림</span>
            </button>
            <button
              onClick={() => setIsProfileOpen(true)}
              class={`aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs transition-colors sm:px-3 ${activeProfile() ? "aa-button-active" : ""}`}
              title="Provider Profile 설정"
            >
              <Server class="w-3.5 h-3.5" />
              <span class="hidden sm:inline">Profile</span>
            </button>
            <button
              onClick={() => setIsDictOpen(true)}
              class="aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs transition-colors sm:px-3"
              title="번역 사전 설정"
            >
              <Book class="w-3.5 h-3.5" />
              <span class="hidden sm:inline">사전</span>
            </button>
            <button
              onClick={() => setIsPromptOpen(true)}
              class="aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs transition-colors sm:px-3"
              title="번역 프롬프트 설정"
            >
              <MessageSquareQuote class="w-3.5 h-3.5" />
              <span class="hidden sm:inline">프롬프트</span>
            </button>
            <button
              onClick={() => setLogOpen(!logOpen())}
              aria-expanded={logOpen() ? "true" : "false"}
              class="aa-button flex items-center gap-1 rounded px-2.5 py-1.5 text-xs"
              title="실시간 진단 로그"
            >
              로그
              <Show when={entries().filter((e) => e.level === "오류").length}>
                {(count) => (
                  <span class="font-bold" style={{ color: "var(--aa-danger)" }}>
                    오류 {count()}
                  </span>
                )}
              </Show>
            </button>
            <button
              onClick={() => setIsReportOpen(true)}
              class="aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs transition-colors sm:px-3"
              title="시스템 로직 보기"
            >
              <Activity class="w-3.5 h-3.5" />
              <span class="hidden sm:inline">Logic</span>
            </button>
            <button
              onClick={() => setIsChangelogOpen(true)}
              class="aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs transition-colors sm:px-3"
              title="업데이트 내역 보기"
            >
              <History class="w-3.5 h-3.5" />
              <span class="hidden sm:inline">History</span>
            </button>
            <button
              onClick={() => setThemeMode((mode) => (mode === "dark" ? "bright" : "dark"))}
              class="aa-button flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs transition-colors sm:px-3"
              title={themeMode() === "dark" ? "밝은 모드로 전환" : "어두운 모드로 전환"}
            >
              {themeMode() === "dark" ? <Sun class="w-3.5 h-3.5" /> : <Moon class="w-3.5 h-3.5" />}
              <span class="hidden sm:inline">{themeMode() === "dark" ? "Bright" : "Dark"}</span>
            </button>
          </div>

          {content() && viewMode() === "smart" && (
            <>
              <SelectionRules selected={segments()} />
              <ExternalJob
                segments={segments()}
                fileName={fileName()}
                systemPrompt={systemPrompt()}
                dictionaryPrompt={generateDictionaryPrompt(
                  customDictionary(),
                  useDefaultDictionary(),
                )}
                busy={isTranslating()}
                onApply={applyBatch}
              />
              <button
                disabled={isTranslating()}
                onClick={handleSelectAllJapanese}
                class="aa-button-primary flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3"
                title="모든 일본어 텍스트 선택"
              >
                <CheckSquare class="w-3.5 h-3.5" />
                <span class="hidden sm:inline">자동 선택</span>
              </button>
            </>
          )}
          {content() && <ImageExport content={content()} fileName={fileName()} />}

          {(content() || fileName()) && (
            <button
              onClick={handleDownload}
              class="aa-button-primary flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3"
              title="번역된 파일 다운로드"
            >
              <Download class="w-3.5 h-3.5" />
              <span>다운로드</span>
            </button>
          )}

          {fileName() && (
            <span class="aa-chip hidden max-w-[150px] truncate rounded px-3 py-1 font-mono text-xs md:inline-block">
              {fileName()}
            </span>
          )}
          {fileName() && (
            <span
              class="aa-muted text-xs"
              role="status"
              title="이 브라우저에 최근 문서 한 개를 저장합니다."
            >
              {draftStatus()}
            </span>
          )}
          {fileName() && (
            <button
              onClick={handleClear}
              class="aa-button-danger rounded px-2 py-1 text-xs transition-colors"
            >
              닫기
            </button>
          )}
        </div>
      </header>
      <LogPanel />

      <main class="aa-main relative flex-1 overflow-hidden">
        <Show
          when={fileName() || content()}
          fallback={<FileUpload onFileLoaded={handleFileLoaded} />}
        >
          <Editor
            content={content()}
            fileName={fileName()}
            onChange={setContent}
            onSelectionChange={setSelection}
            viewMode={viewMode()}
            segments={segments()}
            onSegmentsChange={setSegments}
            dragMode={dragMode()}
            onToggleDragMode={toggleDragMode}
            busy={isTranslating()}
          />
        </Show>
      </main>

      <Toolbar
        selection={selection()}
        isTranslating={isTranslating() || (useHdTrans() && !localDictionaries())}
        onTranslate={handleRawTranslate}
        onClearSelection={() => setSelection(null)}
        lastTranslation={lastTranslated()}
        onUndo={handleUndo}
        viewMode={viewMode()}
        onChangeViewMode={setViewMode}
        smartSelectionCount={segments().filter((s) => s.isSelected && !s.isTranslated).length}
        onSmartTranslate={handleSmartTranslate}
        dragMode={dragMode()}
        onToggleDragMode={toggleDragMode}
      />

      <SystemReport isOpen={isReportOpen()} onClose={() => setIsReportOpen(false)} />
      <UsageStats isOpen={isStatsOpen()} onClose={() => setIsStatsOpen(false)} stats={apiStats()} />
      <ChangelogModal isOpen={isChangelogOpen()} onClose={() => setIsChangelogOpen(false)} />
      <DictionaryModal
        isOpen={isDictOpen()}
        onClose={() => setIsDictOpen(false)}
        customDictionary={customDictionary()}
        setCustomDictionary={setCustomDictionary}
        localDictionaries={localDictionaries()}
        setLocalDictionaries={setLocalDictionaries}
        useDefaultDictionary={useDefaultDictionary()}
        setUseDefaultDictionary={setUseDefaultDictionary}
      />
      <PromptModal
        isOpen={isPromptOpen()}
        onClose={() => setIsPromptOpen(false)}
        systemPrompt={systemPrompt()}
        setSystemPrompt={setSystemPrompt}
      />
      <ProfileModal
        isOpen={isProfileOpen()}
        onClose={() => setIsProfileOpen(false)}
        profiles={profiles()}
        activeProfileId={activeProfileId()}
        onSelectProfile={setActiveProfileId}
        onSaveProfile={async (profile) => {
          const saved = await saveProfile(profile);
          setActiveProfileId(saved.id);
          await refreshProfiles(saved.id);
          return saved;
        }}
        onDeleteProfile={async (id) => {
          await deleteProfile(id);
          await refreshProfiles();
        }}
        onTestProfile={testProfile}
        onFetchModels={fetchProfileModels}
      />

      <div class="fixed bottom-4 right-4 z-40">
        <div class="group relative">
          <div class="aa-button cursor-help rounded-full p-2 shadow-lg">
            <Info class="w-5 h-5" />
          </div>
          <div class="aa-panel pointer-events-none absolute bottom-full right-0 mb-2 w-72 rounded-md p-4 text-xs opacity-0 shadow-xl transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
            <p class="aa-title mb-2 font-bold">사용 가이드</p>
            <div class="space-y-2">
              <div>
                <span class="aa-linkish font-semibold">선택 모드</span>
                <p>
                  번역문에 마우스를 올리거나 편집 모드에서 단어를 선택하면 원문을 볼 수 있습니다.
                </p>
                <p>
                  1 가로 · 2 세로 · 3 해제. 같은 키를 다시 누르거나 Esc로 클릭 선택으로 돌아갑니다.
                </p>
                <p class="mt-1">
                  가로·세로로 선택하고 [해제]를 켠 뒤 잘못 잡힌 글자만 드래그해 빼세요. 세로쓰기는
                  한 열씩 지정하세요. 반복되는 오인식은 [선택 규칙]에서 제외할 수 있습니다.
                </p>
              </div>
              <div>
                <span class="font-semibold" style={{ color: "var(--aa-success)" }}>
                  사전 기능
                </span>
                <p>상단의 [사전] 메뉴에서 나만의 번역 규칙을 추가하고 저장/복원할 수 있습니다.</p>
              </div>
              <div>
                <span class="font-semibold" style={{ color: "var(--aa-warn)" }}>
                  Profile
                </span>
                <p>
                  API 번역은 [Profile]에서 설정합니다. hdTrans는 키 없이 브라우저에서 실행하며 첫
                  번역 시 엔진과 사전(약 26 MB)을 받습니다. AI 프롬프트는 적용되지 않습니다.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
