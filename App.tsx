import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { FileUpload } from "./components/FileUpload";
import { editReviewedText } from "./src/shared/review";
import type { DragMode } from "./src/shared/manual-selection";
import { Editor } from "./components/Editor";
import { Toolbar } from "./components/Toolbar";
import { ReleaseUpdate } from "./components/ReleaseUpdate";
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
  ChevronDown,
  X,
  Info,
  Activity,
  Download,
  Coins,
  History,
  Book,
  MessageSquareQuote,
  Server,
  Bell,
  BellOff,
  Moon,
  Sun,
  ExternalLink,
} from "@lucide/solid";
import { storedDictionaries, type LocalDictionary } from "./services/hdtransDictionary";
import { translateLocal } from "./services/hdtrans";
import { clearDraft, loadDraft, saveDraft } from "./services/draft";
import { translationNotifier } from "./services/notificationService";

type ThemeMode = "dark" | "bright";

function positionMenu(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
  const button = event.currentTarget;
  const menu = button.popoverTargetElement as HTMLElement;
  const { bottom, left } = button.getBoundingClientRect();
  menu.style.top = `${bottom + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - 232))}px`;
  menu.style.maxHeight = `calc(100dvh - ${bottom + 14}px)`;
}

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

  const [undo, setUndo] = createSignal<{ content: string; segments: TextSegment[] } | null>(null);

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
    setContent(newContent.replace(/\r\n?/g, "\n"));
    setFileName(name);
    setSelection(null);
    setSegments([]);
    // 내용이 비어있으면 자동으로 편집(raw) 모드로 전환
    setViewMode(newContent.trim() === "" ? "raw" : "smart");
    setDragMode(null);
    setUndo(null);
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

  const hasTranslation = createMemo(() => segments().some((segment) => segment.isTranslated));
  const [copied, setCopied] = createSignal("");
  let copyTimer: number;
  const copyDocument = async (original: boolean) => {
    const text = original
      ? segments()
          .map((s) => s.original)
          .join("")
      : content();
    const label = original ? "원문" : hasTranslation() ? "번역문" : "본문";
    try {
      await navigator.clipboard.writeText(text);
      window.clearTimeout(copyTimer);
      setCopied(label);
      copyTimer = window.setTimeout(() => setCopied(""), 1800);
    } catch {
      alert(
        "클립보드에 복사하지 못했습니다. 브라우저의 클립보드 권한과 HTTPS 또는 로컬 접속 여부를 확인하세요.",
      );
    }
  };

  const [fontSize, setFontSize] = createSignal(16);
  const zoom = (delta: number) => setFontSize((size) => Math.min(32, Math.max(10, size + delta)));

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
      const isUnchanged = translatedText.trim() === range.text.trim();

      finish(isUnchanged ? "결과가 원문과 동일" : "완료", isUnchanged);
      const before = originalContent.substring(0, range.start);
      const after = originalContent.substring(range.end);
      const newContent = before + translatedText + after;

      setContent(newContent);
      if (newContent !== originalContent) {
        setUndo({ content: originalContent, segments: originalSegments });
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
      setUndo({ content: content(), segments: segments() });
      setSegments(result);
      setContent(result.map((segment) => segment.text).join(""));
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
    const last = undo();
    if (last) {
      setContent(last.content);
      setSelection(null);
      setSegments(last.segments);
      setUndo(null);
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
    setCopied("");
    setContent("");
    setFileName("");
    setSelection(null);
    setSegments([]);
    setUndo(null);
  };

  const activeProfile = createMemo(() =>
    profiles().find((profile) => profile.id === activeProfileId()),
  );

  return (
    <div class="aa-app flex h-dvh w-full flex-col">
      <header class="aa-header flex shrink-0 flex-wrap items-center gap-1 border-b px-2 py-2 text-xs sm:px-4">
        <div class="mr-2 flex items-center gap-2">
          <span class="rounded-md bg-[var(--aa-accent)] px-1.5 py-1 font-mono text-sm font-bold tracking-tight text-white">
            AA
          </span>
          <h1 class="hidden text-sm font-semibold sm:block">
            <span class="sr-only">AA </span>Translator
          </h1>
        </div>
        <Show when={content() || fileName()}>
          <button popovertarget="aa-file" onClick={positionMenu} class="aa-nav">
            파일
            <ChevronDown class="size-3" />
          </button>
          <div
            id="aa-file"
            popover="auto"
            aria-label="파일"
            class="aa-panel aa-header-menu fixed inset-auto m-0 w-56 max-w-[95vw] overflow-y-auto rounded-lg p-1.5 shadow-xl"
          >
            <button
              popovertarget="aa-file"
              popovertargetaction="hide"
              onClick={handleDownload}
              disabled={!content()}
              title="번역된 파일 다운로드"
            >
              <Download class="size-4" />
              TXT 다운로드
            </button>
            <ImageExport content={content()} fileName={fileName()} />
            <Show when={content() && viewMode() === "smart"}>
              <hr />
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
            </Show>
            <hr />
            <button
              popovertarget="aa-file"
              popovertargetaction="hide"
              class="aa-button-danger"
              onClick={handleClear}
            >
              <X class="size-4" />
              닫기
            </button>
          </div>
        </Show>
        <button popovertarget="aa-settings" onClick={positionMenu} class="aa-nav">
          설정
          <ChevronDown class="size-3" />
        </button>
        <div
          id="aa-settings"
          popover="auto"
          aria-label="설정"
          class="aa-panel aa-header-menu fixed inset-auto m-0 w-56 max-w-[95vw] overflow-y-auto rounded-lg p-1.5 shadow-xl"
        >
          <button
            popovertarget="aa-settings"
            popovertargetaction="hide"
            onClick={() => setIsProfileOpen(true)}
            title="번역 프로필 설정"
          >
            <Server class="size-4" />
            프로필
          </button>
          <button
            popovertarget="aa-settings"
            popovertargetaction="hide"
            onClick={() => setIsDictOpen(true)}
            title="번역 사전 설정"
          >
            <Book class="size-4" />
            사전
          </button>
          <button
            popovertarget="aa-settings"
            popovertargetaction="hide"
            onClick={() => setIsPromptOpen(true)}
            title="번역 프롬프트 설정"
          >
            <MessageSquareQuote class="size-4" />
            프롬프트
          </button>
          <Show when={content() && viewMode() === "smart"}>
            <SelectionRules selected={segments()} />
          </Show>
          <hr />
          <button
            onClick={() => {
              if (setIsNotificationEnabled((enabled) => !enabled))
                void translationNotifier.requestPermission(true);
            }}
            aria-pressed={isNotificationEnabled() ? "true" : "false"}
          >
            {isNotificationEnabled() ? <Bell class="size-4" /> : <BellOff class="size-4" />}완료
            알림 {isNotificationEnabled() ? "켜짐" : "꺼짐"}
          </button>
          <button onClick={() => setThemeMode((mode) => (mode === "dark" ? "bright" : "dark"))}>
            {themeMode() === "dark" ? <Sun class="size-4" /> : <Moon class="size-4" />}
            {themeMode() === "dark" ? "밝은 모드" : "어두운 모드"}
          </button>
          <hr />
          <button
            popovertarget="aa-settings"
            popovertargetaction="hide"
            onClick={() => setIsStatsOpen(true)}
            title="AI 사용량 통계 보기"
          >
            <Coins class="size-4" />
            {!useHdTrans() && activeProfile()?.provider === "gemini"
              ? `사용량 · $${apiStats().totalCost.toFixed(6)}`
              : `사용량 · ${apiStats().requestCount}회`}
          </button>
          <Show when={!useHdTrans() && activeProfile()?.provider === "chatgpt"}>
            <a
              class="aa-linkish"
              target="_blank"
              rel="noopener noreferrer"
              href="https://chatgpt.com/settings/usage"
            >
              <ExternalLink class="size-4" />
              사용량 관리
            </a>
          </Show>
          <Show when={useHdTrans()}>
            <a
              class="aa-linkish"
              href="./hdtrans/about.html"
              target="_blank"
              rel="noopener noreferrer"
              title="hdTrans 다운로드 안내 · 소스 및 라이선스"
            >
              <ExternalLink class="size-4" />
              hdTrans 안내
            </a>
          </Show>
          <button
            popovertarget="aa-settings"
            popovertargetaction="hide"
            onClick={() => setIsReportOpen(true)}
            title="시스템 로직 보기"
          >
            <Activity class="size-4" />
            시스템 정보
          </button>
          <button
            popovertarget="aa-settings"
            popovertargetaction="hide"
            onClick={() => setIsChangelogOpen(true)}
            title="업데이트 내역 보기"
          >
            <History class="size-4" />
            업데이트 내역
          </button>
        </div>
        <button
          onClick={() => setLogOpen(!logOpen())}
          aria-expanded={logOpen() ? "true" : "false"}
          class="aa-nav"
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
        <div class="ml-auto flex flex-wrap items-center gap-2">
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
          <Show when={content()}>
            <div class="flex flex-wrap gap-1 text-xs" aria-live="polite">
              <button
                class="aa-button flex items-center gap-1 rounded px-2 py-1.5"
                onClick={handleDownload}
                title="현재 문서 다운로드"
              >
                <Download class="size-4" />
                TXT 다운로드
              </button>
              <button
                class="aa-button rounded px-2 py-1.5"
                title="현재 문서 전체 복사 (미번역 부분 포함)"
                onClick={() => copyDocument(false)}
              >
                {hasTranslation() ? "번역문" : "본문"}{" "}
                {copied() && copied() !== "원문" ? "복사됨" : "복사"}
              </button>
              <Show when={hasTranslation()}>
                <button
                  class="aa-button rounded px-2 py-1.5"
                  title="번역한 대사를 원문으로 되돌린 문서 전체 복사"
                  onClick={() => copyDocument(true)}
                >
                  원문 {copied() === "원문" ? "복사됨" : "복사"}
                </button>
              </Show>
            </div>
          </Show>
        </div>
      </header>
      {import.meta.env.MODE === "standalone" && location.hostname === "127.0.0.1" && (
        <ReleaseUpdate />
      )}
      <LogPanel />
      <Show when={fileName() || content()}>
        <Toolbar
          onAutoSelect={handleSelectAllJapanese}
          selection={selection()}
          isTranslating={isTranslating() || (useHdTrans() && !localDictionaries())}
          onTranslate={handleRawTranslate}
          onClearSelection={() => setSelection(null)}
          canUndo={!!undo()}
          onUndo={handleUndo}
          viewMode={viewMode()}
          onChangeViewMode={setViewMode}
          smartSelectionCount={segments().filter((s) => s.isSelected && !s.isTranslated).length}
          onSmartTranslate={handleSmartTranslate}
          dragMode={dragMode()}
          onToggleDragMode={toggleDragMode}
        />
      </Show>

      <main class="aa-main relative flex-1 overflow-hidden">
        <Show
          when={fileName() || content()}
          fallback={<FileUpload onFileLoaded={handleFileLoaded} />}
        >
          <Editor
            fontSize={fontSize()}
            onZoom={zoom}
            content={content()}
            fileName={fileName()}
            onChange={(value) => {
              setUndo(null);
              setSelection(null);
              setContent(value);
            }}
            onSelectionChange={setSelection}
            viewMode={viewMode()}
            segments={segments()}
            onSegmentsChange={setSegments}
            dragMode={dragMode()}
            onToggleDragMode={toggleDragMode}
            onAutoSelect={handleSelectAllJapanese}
            busy={isTranslating() || (useHdTrans() && !localDictionaries())}
          />
        </Show>
      </main>

      <footer class="aa-header aa-muted flex shrink-0 items-center gap-1 border-t px-2 py-1 text-[11px] sm:gap-3">
        <Show when={fileName()}>
          <span title={fileName()} class="hidden max-w-52 truncate sm:block">
            {fileName()}
          </span>
          <span class="shrink-0" role="status" title="이 브라우저에 최근 문서 한 개를 저장합니다.">
            {draftStatus()}
          </span>
        </Show>
        <Show when={fileName() || content()}>
          <div class="aa-editor-control flex shrink-0 items-center rounded">
            <button class="px-2 py-0.5" aria-label="글자 작게" onClick={() => zoom(-1)}>
              A−
            </button>
            <span class="tabular-nums">{fontSize()}px</span>
            <button class="px-2 py-0.5" aria-label="글자 크게" onClick={() => zoom(1)}>
              A+
            </button>
          </div>
        </Show>
        <div class="ml-auto min-w-0 truncate">
          <span class="aa-muted max-w-[150px] truncate font-mono text-[10px] sm:max-w-[260px]">
            {useHdTrans()
              ? isTranslating()
                ? "hdTrans · 사전 로드 및 번역 중…"
                : "hdTrans · 로컬 WASM"
              : activeProfile()
                ? activeProfile().provider === "chatgpt"
                  ? `ChatGPT 구독 / ${activeProfile().model || "자동"}`
                  : activeProfile().provider === "openai-compatible"
                    ? `OpenAI 호환 / ${activeProfile().model}`
                    : `Gemini / ${activeProfile().model}`
                : "프로필 미설정"}
          </span>
        </div>
        <a
          class="aa-linkish shrink-0"
          href={`https://github.com/Clickin/aa-translate/tree/${import.meta.env.VITE_SOURCE_REVISION}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          소스<span class="hidden sm:inline"> · AGPL-3.0-only</span>
        </a>
        <button popovertarget="aa-guide" class="aa-linkish flex shrink-0 items-center gap-1">
          <Info class="size-3.5" />
          도움말
        </button>
      </footer>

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

      <div
        id="aa-guide"
        popover="auto"
        class="aa-panel fixed inset-auto bottom-10 right-2 m-0 max-h-[80dvh] w-80 max-w-[95vw] overflow-auto rounded-lg p-4 text-xs shadow-xl"
      >
        <p class="aa-title mb-2 font-bold">사용 가이드</p>
        <div class="space-y-2">
          <div>
            <span class="aa-linkish font-semibold">선택 모드</span>
            <p>
              스마트 모드에서 클릭하면 번역 대상을 바꾸고, 드래그하면 글자를 복사할 수 있습니다.
              번역문에 마우스를 올리거나 편집 모드에서 단어를 선택하면 원문을 볼 수 있습니다.
            </p>
            <p>
              0 자동 선택 · 1 가로 · 2 세로 · 3 해제. 1~3을 다시 누르거나 Esc로 클릭 선택으로
              돌아갑니다.
            </p>
            <p class="mt-1">
              가로·세로로 선택하고 [해제]를 켠 뒤 잘못 잡힌 글자만 드래그해 빼세요. 세로쓰기는 한
              열씩 지정하세요. 반복되는 오인식은 [설정 → 선택 규칙]에서 제외할 수 있습니다.
            </p>
          </div>
          <div>
            <span class="font-semibold" style={{ color: "var(--aa-success)" }}>
              사전 기능
            </span>
            <p>
              상단의 [설정 → 사전] 메뉴에서 나만의 번역 규칙을 추가하고 저장/복원할 수 있습니다.
            </p>
          </div>
          <div>
            <span class="font-semibold" style={{ color: "var(--aa-warn)" }}>
              번역 프로필 & 엔진
            </span>
            <p>
              AI 번역(Gemini · OpenAI 호환 · ChatGPT 구독)은 [설정 → 프로필]에서 설정합니다.
              hdTrans는 키 없이 브라우저에서 실행하며 첫 번역 시 엔진과 사전을 불러옵니다. AI
              프롬프트는 적용되지 않습니다.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
