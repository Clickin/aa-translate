import { sameEndpoint } from "../src/shared/profile-storage";
import { logEvent, logFailure } from "../services/diagnostics";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { CheckCircle2, RefreshCw, Save, Server, Trash2, X } from "@lucide/solid";
import type {
  ProviderModelInfo,
  TranslationProfile,
  TranslationProfileInput,
  TranslationProvider,
} from "../types";
import { modelEfforts, parallelism, type ReasoningEffort } from "../src/shared/chatgpt-settings";
import { DEFAULT_GEMINI_MODEL } from "../src/shared/gemini-models";
import { isBrowserDeployTarget } from "../src/shared/runtime";

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profiles: TranslationProfile[];
  activeProfileId?: string;
  onSelectProfile: (id: string) => void;
  onSaveProfile: (
    profile: TranslationProfileInput & { id?: string },
  ) => Promise<TranslationProfile>;
  onDeleteProfile: (id: string) => Promise<void>;
  onTestProfile: (id: string) => Promise<void>;
  onFetchModels: (id: string) => Promise<ProviderModelInfo[]>;
}

const serverEmptyForm = {
  id: undefined as string | undefined,
  name: "Local LLM",
  provider: "openai-compatible" as TranslationProvider,
  baseUrl: "http://127.0.0.1:11434",
  model: "llama3.1",
  reasoningEffort: undefined as ReasoningEffort | undefined,
  parallelism: undefined as number | undefined,
  maxContextTokens: 4096,
  apiKey: "",
  isDefault: false,
};

const browserEmptyForm = {
  ...serverEmptyForm,
  name: "Gemini BYOK",
  provider: "gemini" as TranslationProvider,
  baseUrl: "https://generativelanguage.googleapis.com",
  model: DEFAULT_GEMINI_MODEL,
  maxContextTokens: undefined as number | undefined,
};

const defaultsForProvider = (provider: TranslationProvider, isBrowserMode: boolean) => {
  if (provider === "chatgpt")
    return {
      ...browserEmptyForm,
      name: "ChatGPT 구독",
      provider,
      baseUrl: "https://api.openai.com/v1",
      model: "",
    };
  if (provider === "gemini") {
    return isBrowserMode
      ? browserEmptyForm
      : {
          ...serverEmptyForm,
          name: "Gemini Flash",
          provider,
          baseUrl: "https://generativelanguage.googleapis.com",
          model: DEFAULT_GEMINI_MODEL,
          maxContextTokens: undefined,
        };
  }
  return serverEmptyForm;
};

const providerLabel = (provider: TranslationProvider) =>
  provider === "chatgpt" ? "ChatGPT 구독" : provider === "gemini" ? "Gemini" : "OpenAI 호환";

const profileForm = (profile: TranslationProfile) => ({
  id: profile.id,
  name: profile.name,
  provider: profile.provider,
  baseUrl: profile.baseUrl,
  model: profile.model,
  reasoningEffort: profile.reasoningEffort,
  parallelism: profile.parallelism,
  maxContextTokens:
    profile.maxContextTokens ?? (profile.provider === "openai-compatible" ? 4096 : undefined),
  apiKey: "",
  isDefault: profile.isDefault,
});

export const ProfileModal = (props: ProfileModalProps) => {
  const isBrowserMode = isBrowserDeployTarget();
  const local = !isBrowserMode && location.hostname === "127.0.0.1";
  const emptyForm = isBrowserMode ? browserEmptyForm : serverEmptyForm;
  const [draft, setDraft] = createSignal(() => {
    const active =
      props.isOpen &&
      (props.profiles.find((profile) => profile.id === props.activeProfileId) ??
        props.profiles.find((profile) => profile.isDefault));
    return {
      form: active ? profileForm(active) : emptyForm,
      status: "",
      models: [] as ProviderModelInfo[],
    };
  });
  const [isLoadingModels, setIsLoadingModels] = createSignal(false);
  const form = () => draft().form;
  const setForm = (fields: Partial<typeof emptyForm>) =>
    setDraft((prev) => ({ ...prev, form: { ...prev.form, ...fields } }));
  const setStatus = (status: string) => setDraft((prev) => ({ ...prev, status }));

  const isPlan = () => form().provider === "chatgpt";
  const isOpenAICompat = () => form().provider === "openai-compatible";
  const selectedProfile = createMemo(() =>
    props.profiles.find((profile) => profile.id === form().id),
  );
  const apiKeyPlaceholder = () => {
    if (selectedProfile()?.hasApiKey && sameEndpoint(selectedProfile(), form())) return "저장된 API 키 유지 (변경 시 입력)";
    return isOpenAICompat() ? "선택 사항 (로컬 서버는 비워둘 수 있음)" : "API 키를 입력하세요";
  };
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
  const supported = (id: string) =>
    modelEfforts(id, draft().models.find((m) => m.id === id)?.reasoningEfforts);
  const chooseModel = (model: string) => {
    const effort = form().reasoningEffort;
    setForm({
      model,
      reasoningEffort: effort && supported(model).includes(effort) ? effort : undefined,
    });
  };
  const [account, setAccount] = createSignal("");
  const [authStatus, setAuthStatus] = createSignal("");
  const authPath = (id: string) => "/api/chatgpt/" + encodeURIComponent(id);

  const planId = createMemo(() => props.isOpen && isPlan() && form().id);
  createEffect(planId, (id) => {
    setAccount("");
    setAuthStatus("");
    if (!id) return;
    let disposed = false;
    const refresh = async () => {
      try {
        const response = await fetch(authPath(id) + "/status", { method: "POST" });
        if (!response.ok) throw new Error();
        const state = await response.json();
        if (disposed || id !== form().id) return;
        setAuthStatus(state.pending ? "로그인 승인 대기 중" : "");
        if (state.account && !account()) logEvent("ChatGPT 계정 연결 확인");
        setAccount(state.account || "");
        if (state.account && !draft().models.length) await loadModels();
      } catch {
        if (!disposed) setAuthStatus("실행 파일 또는 127.0.0.1 전용 서버에서 연결하세요.");
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      window.removeEventListener("focus", refresh);
    };
  });

  const logout = async () => {
    const id = form().id;
    if (!id) return;
    try {
      const response = await fetch(authPath(id) + "/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      const { revoked } = await response.json();
      if (id !== form().id) return;
      setAccount("");
      setDraft((prev) => ({ ...prev, models: [], status: "" }));
      setAuthStatus(
        revoked
          ? "로그아웃했습니다."
          : "로컬 로그아웃 완료 · ChatGPT 설정에서 연결 해제를 확인하세요.",
      );
      logEvent("ChatGPT 로그아웃");
    } catch {
      setAuthStatus("로그아웃 실패 · 서버 연결을 확인하세요.");
    }
  };

  const save = async () => {
    try {
      const saved = await props.onSaveProfile(form());
      setForm(profileForm(saved));
      setStatus(
        saved.provider === "chatgpt" && !account()
          ? "Continue with ChatGPT를 눌러 로그인하세요."
          : "저장했습니다.",
      );
    } catch (error) {
      logFailure("프로필 저장", error);
      setStatus("프로필 저장 실패 · 로그를 확인하세요.");
    }
  };

  const test = async () => {
    const { id } = form();
    if (!id) {
      setStatus("먼저 저장해야 테스트할 수 있습니다.");
      return;
    }
    try {
      logEvent("프로필 연결 테스트 시작");
      await props.onTestProfile(id);
      logEvent("프로필 연결 테스트 통과");
      setStatus("연결 테스트를 통과했습니다.");
    } catch (error) {
      logFailure("프로필 연결 테스트", error);
      setStatus(
        isPlan()
          ? "ChatGPT 연결 테스트 실패 · 프로필을 다시 열어 로그인 상태를 확인하세요."
          : "연결 테스트 실패 · 로그를 확인하세요.",
      );
    }
  };

  const loadModels = async () => {
    const { id } = form();
    if (!id) {
      setStatus("먼저 프로필을 저장해야 모델 목록을 불러올 수 있습니다.");
      return;
    }

    setIsLoadingModels(true);
    try {
      const discovered = await props.onFetchModels(id);
      if (id !== form().id) return;
      setDraft((prev) => ({ ...prev, models: discovered }));
      if (discovered.length > 0 && !discovered.some((model) => model.id === form().model)) {
        chooseModel(discovered[0].id);
      } else if (isPlan()) {
        chooseModel(form().model);
      }
      setStatus(
        discovered.length > 0
          ? `${discovered.length}개 모델을 불러왔습니다.`
          : "표시할 모델이 없습니다.",
      );
    } catch (error: any) {
      if (id !== form().id) return;
      logFailure("모델 목록 조회", error);
      setStatus(error.message || "모델 목록을 불러오지 못했습니다.");
    } finally {
      setIsLoadingModels(false);
    }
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
          aria-labelledby="profile-modal-title"
          class="aa-modal flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-md shadow-2xl"
        >
          <div class="aa-modal-header flex shrink-0 items-center justify-between border-b p-5">
            <h2 id="profile-modal-title" class="aa-title flex items-center gap-2 text-lg font-bold">
              <Server class="aa-linkish h-5 w-5" />
              번역 프로필 설정
            </h2>
            <button
              aria-label="닫기"
              onClick={() => props.onClose()}
              class="aa-muted hover:text-[var(--aa-text)] transition-colors"
            >
              <X class="h-5 w-5" />
            </button>
          </div>

          <div class="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[220px_1fr] md:overflow-hidden">
            <div class="aa-divider space-y-2 border-b p-3 md:overflow-y-auto md:border-r md:border-b-0">
              <For each={props.profiles}>
                {(profile) => (
                  <button
                    onClick={() => {
                      props.onSelectProfile(profile.id);
                      setDraft({ form: profileForm(profile), models: [], status: "" });
                    }}
                    class={`w-full rounded border px-3 py-2 text-left text-sm ${
                      profile.id === props.activeProfileId ? "aa-button-active" : "aa-button"
                    }`}
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="truncate font-medium">{profile.name}</span>
                      {profile.isDefault && (
                        <CheckCircle2 class="h-4 w-4 shrink-0 text-[var(--aa-success)]" />
                      )}
                    </div>
                    <div class="aa-subtle mt-1 truncate text-[11px]">
                      {providerLabel(profile.provider)} / {profile.model || "자동"}
                    </div>
                  </button>
                )}
              </For>
              <button
                onClick={() => setDraft({ form: emptyForm, models: [], status: "" })}
                class="aa-button w-full rounded px-3 py-2 text-sm"
              >
                새 프로필
              </button>
            </div>

            <div class="space-y-4 p-5 md:overflow-y-auto">
              {isBrowserMode && (
                <p class="aa-panel-soft aa-muted rounded px-3 py-2 text-xs">
                  API 키는 이 브라우저에만 저장됩니다. ChatGPT 구독은 로컬 실행 파일에서 이용하세요.
                </p>
              )}
              <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label class="aa-muted space-y-1 text-sm">
                  <span>이름</span>
                  <input
                    class="aa-input w-full rounded px-3 py-2"
                    value={form().name}
                    onInput={(e) => setForm({ name: e.currentTarget.value })}
                  />
                </label>
                <label class="aa-muted space-y-1 text-sm">
                  <span>제공자</span>
                  <select
                    class="aa-input w-full rounded px-3 py-2"
                    value={form().provider}
                    onChange={(e) => {
                      const form = defaultsForProvider(
                        e.currentTarget.value as TranslationProvider,
                        isBrowserMode,
                      );
                      setDraft({ form, models: [], status: "" });
                    }}
                  >
                    <option value="chatgpt" disabled={!local}>
                      ChatGPT 구독{local ? "" : " (로컬 실행 전용)"}
                    </option>
                    <option value="gemini">Gemini</option>
                    <option value="openai-compatible">OpenAI 호환</option>
                  </select>
                </label>
                <Show when={isPlan()}>
                  <section class="aa-panel-soft space-y-2 rounded p-3 text-sm md:col-span-2">
                    <p>
                      이 컴퓨터에서 로그인 상태를 유지합니다. 공용 PC에서는 사용 후 로그아웃하세요.
                      다른 계정은 새 프로필로 등록하세요.
                    </p>
                    <p>
                      ChatGPT 구독 사용 · 번역할 텍스트, 프롬프트와 공용 사전이 OpenAI로 전송됩니다.
                      구독 사용량 또는 크레딧이 차감될 수 있습니다.
                    </p>
                    <a
                      class="aa-linkish"
                      href="https://chatgpt.com/settings/usage"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      사용량 관리 ↗
                    </a>
                    <Show
                      when={form().id}
                      fallback={<p>먼저 프로필을 저장한 다음 ChatGPT에 로그인하세요.</p>}
                    >
                      <Show
                        when={account()}
                        fallback={
                          <form
                            action={authPath(form().id!) + "/login"}
                            method="post"
                            target="_blank"
                            rel="noopener"
                            onSubmit={() => {
                              setStatus("");
                              setAuthStatus("새 탭에서 로그인한 뒤 이 화면으로 돌아오세요.");
                              logEvent("ChatGPT 로그인 시작");
                            }}
                          >
                            <button type="submit" class="aa-button rounded px-3 py-2">
                              Continue with ChatGPT
                            </button>
                          </form>
                        }
                      >
                        <div class="flex items-center gap-2">
                          <span>연결됨 · {account()}</span>
                          <button class="aa-button rounded px-2 py-1" onClick={logout}>
                            로그아웃
                          </button>
                        </div>
                      </Show>
                      <p>{authStatus()}</p>
                    </Show>
                  </section>
                </Show>
                <Show when={isOpenAICompat()}>
                  <label class="aa-muted space-y-1 text-sm md:col-span-2">
                    <span>Base URL</span>
                    <input
                      class="aa-input w-full rounded px-3 py-2 font-mono text-xs"
                      value={form().baseUrl}
                      onInput={(e) => setForm({ baseUrl: e.currentTarget.value })}
                    />
                  </label>
                </Show>
                <Show when={!isPlan() || account()}>
                  <div class="aa-muted space-y-1 text-sm">
                    <div class="flex items-center justify-between gap-2">
                      <span>모델</span>
                      <button
                        type="button"
                        onClick={loadModels}
                        disabled={isLoadingModels()}
                        class="aa-linkish inline-flex items-center gap-1 text-xs disabled:opacity-50"
                      >
                        <RefreshCw
                          class={`w-3.5 h-3.5 ${isLoadingModels() ? "animate-spin" : ""}`}
                        />
                        새로고침
                      </button>
                    </div>
                    <Show
                      when={!isPlan()}
                      fallback={
                        <select
                          class="aa-input w-full rounded px-3 py-2"
                          aria-label="ChatGPT 모델"
                          value={form().model}
                          onChange={(e) => chooseModel(e.currentTarget.value)}
                        >
                          <For each={draft().models}>
                            {(model) => <option value={model.id}>{model.name}</option>}
                          </For>
                        </select>
                      }
                    >
                      <input
                        list="profile-model-options"
                        class="aa-input w-full rounded px-3 py-2 font-mono text-xs"
                        value={form().model}
                        onInput={(e) => setForm({ model: e.currentTarget.value })}
                      />
                      <datalist id="profile-model-options">
                        <For each={draft().models}>
                          {(model) => (
                            <option value={model.id} title={model.description}>
                              {model.name === model.id ? model.id : `${model.name} (${model.id})`}
                            </option>
                          )}
                        </For>
                      </datalist>
                    </Show>
                  </div>
                </Show>
                <Show when={isPlan() && account()}>
                  <label class="aa-muted space-y-1 text-sm">
                    <span>추론 강도</span>
                    <select
                      class="aa-input w-full rounded px-3 py-2"
                      aria-label="추론 강도"
                      value={form().reasoningEffort ?? ""}
                      onChange={(e) =>
                        setForm({
                          reasoningEffort: (e.currentTarget.value || undefined) as
                            | ReasoningEffort
                            | undefined,
                        })
                      }
                    >
                      <option value="">자동 (모델 기본값)</option>
                      <For each={supported(form().model)}>
                        {(effort) => (
                          <option value={effort}>
                            {
                              {
                                none: "없음",
                                low: "낮음",
                                medium: "보통",
                                high: "높음",
                                xhigh: "매우 높음",
                                max: "최대",
                              }[effort]
                            }{" "}
                            ({effort})
                          </option>
                        )}
                      </For>
                    </select>
                  </label>
                  <label class="aa-muted space-y-1 text-sm">
                    <span>병렬 요청 수</span>
                    <select
                      class="aa-input w-full rounded px-3 py-2"
                      aria-label="병렬 요청 수"
                      value={String(parallelism(form().parallelism))}
                      onChange={(e) => setForm({ parallelism: Number(e.currentTarget.value) })}
                    >
                      <option value="1">1개 (순차)</option>
                      <option value="2">2개</option>
                      <option value="3">3개</option>
                    </select>
                  </label>
                </Show>
                <Show when={!isPlan()}>
                  <label class="aa-muted space-y-1 text-sm">
                    <span>API 키</span>
                    <input
                      type="password"
                      class="aa-input w-full rounded px-3 py-2 font-mono text-xs"
                      value={form().apiKey}
                      placeholder={apiKeyPlaceholder()}
                      onInput={(e) => setForm({ apiKey: e.currentTarget.value })}
                    />
                  </label>
                </Show>
                <Show when={isOpenAICompat()}>
                  <label class="aa-muted space-y-1 text-sm">
                    <span>컨텍스트 토큰</span>
                    <input
                      type="number"
                      min={0}
                      step={512}
                      class="aa-input w-full rounded px-3 py-2 font-mono text-xs"
                      value={form().maxContextTokens ?? ""}
                      placeholder="4096"
                      onInput={(e) =>
                        setForm({
                          maxContextTokens: e.currentTarget.value
                            ? Number(e.currentTarget.value)
                            : undefined,
                        })
                      }
                    />
                  </label>
                </Show>
              </div>

              <label class="aa-muted inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form().isDefault}
                  onChange={(e) => setForm({ isDefault: e.currentTarget.checked })}
                />
                기본 프로필로 사용
              </label>

              {draft().status && <p class="aa-status text-sm">{draft().status}</p>}

              <div class="aa-modal-footer flex items-center justify-end gap-2 border-t pt-3">
                {form().id && (
                  <button
                    onClick={() => props.onDeleteProfile(form().id!)}
                    class="aa-button-danger mr-auto flex items-center gap-2 rounded px-3 py-2 text-sm"
                  >
                    <Trash2 class="w-4 h-4" />
                    삭제
                  </button>
                )}
                <button
                  disabled={isPlan() && !account()}
                  onClick={test}
                  class="aa-button rounded px-4 py-2 text-sm"
                >
                  테스트
                </button>
                <button
                  onClick={save}
                  class="aa-button-primary flex items-center gap-2 rounded px-4 py-2 text-sm"
                >
                  <Save class="w-4 h-4" />
                  {isPlan() && !form().id ? "프로필 저장" : "저장"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Show>
  );
};
