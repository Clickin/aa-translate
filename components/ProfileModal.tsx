import { createSignal, For, Show } from "solid-js";
import { CheckCircle2, RefreshCw, Save, Server, Trash2, X } from "@lucide/solid";
import type { ProviderModelInfo, TranslationProfile, TranslationProvider } from "../types";
import { DEFAULT_GEMINI_MODEL } from "../src/shared/gemini-models";
import { isBrowserDeployTarget } from "../src/shared/runtime";

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profiles: TranslationProfile[];
  activeProfileId?: string;
  onSelectProfile: (id: string) => void;
  onSaveProfile: (profile: {
    id?: string;
    name: string;
    provider: TranslationProvider;
    baseUrl: string;
    model: string;
    maxContextTokens?: number;
    apiKey?: string;
    isDefault: boolean;
  }) => Promise<TranslationProfile>;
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

const profileForm = (profile: TranslationProfile) => ({
  id: profile.id,
  name: profile.name,
  provider: profile.provider,
  baseUrl: profile.baseUrl,
  model: profile.model,
  maxContextTokens:
    profile.maxContextTokens ?? (profile.provider === "openai-compatible" ? 4096 : undefined),
  apiKey: "",
  isDefault: profile.isDefault,
});

export const ProfileModal = (props: ProfileModalProps) => {
  const isBrowserMode = isBrowserDeployTarget();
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

  const save = async () => {
    const saved = await props.onSaveProfile(form());
    setForm(profileForm(saved));
    setStatus("저장했습니다.");
  };

  const test = async () => {
    const { id } = form();
    if (!id) {
      setStatus("먼저 저장해야 테스트할 수 있습니다.");
      return;
    }
    await props.onTestProfile(id);
    setStatus("연결 테스트를 통과했습니다.");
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
      setDraft((prev) => ({ ...prev, models: discovered }));
      if (discovered.length > 0 && !discovered.some((model) => model.id === form().model)) {
        setForm({ model: discovered[0].id });
      }
      setStatus(
        discovered.length > 0
          ? `${discovered.length}개 모델을 불러왔습니다.`
          : "표시할 모델이 없습니다.",
      );
    } catch (error: any) {
      setStatus(error.message || "모델 목록을 불러오지 못했습니다.");
    } finally {
      setIsLoadingModels(false);
    }
  };

  return (
    <Show when={props.isOpen}>
      <div class="aa-modal-overlay fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
        <div class="aa-modal flex w-full max-w-3xl flex-col rounded-md shadow-2xl">
          <div class="aa-modal-header flex items-center justify-between border-b p-5">
            <h2 class="aa-title flex items-center gap-2 text-lg font-bold">
              <Server class="aa-linkish w-5 h-5" />
              Provider Profiles
            </h2>
            <button
              onClick={() => props.onClose()}
              class="aa-muted hover:text-[var(--aa-text)] transition-colors"
            >
              <X class="w-5 h-5" />
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-[220px_1fr] min-h-[420px]">
            <div class="aa-divider space-y-2 border-r p-3">
              <For each={props.profiles}>
                {(profile) => (
                  <button
                    onClick={() => {
                      props.onSelectProfile(profile.id);
                      setForm(profileForm(profile));
                    }}
                    class={`w-full rounded border px-3 py-2 text-left text-sm ${
                      profile.id === props.activeProfileId ? "aa-button-active" : "aa-button"
                    }`}
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="truncate font-medium">{profile.name}</span>
                      {profile.isDefault && (
                        <CheckCircle2 class="w-4 h-4 shrink-0 text-[var(--aa-success)]" />
                      )}
                    </div>
                    <div class="aa-subtle mt-1 truncate text-[11px]">
                      {profile.provider} / {profile.model}
                    </div>
                  </button>
                )}
              </For>
              <button
                onClick={() => setForm(emptyForm)}
                class="aa-button w-full rounded px-3 py-2 text-sm"
              >
                새 프로필
              </button>
            </div>

            <div class="p-5 space-y-4">
              {isBrowserMode && (
                <p class="aa-panel-soft aa-muted rounded px-3 py-2 text-xs">
                  Browser BYOK mode: API key는 이 브라우저 localStorage에만 저장됩니다.
                </p>
              )}
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label class="aa-muted space-y-1 text-sm">
                  <span>이름</span>
                  <input
                    class="aa-input w-full rounded px-3 py-2"
                    value={form().name}
                    onInput={(e) => setForm({ name: e.currentTarget.value })}
                  />
                </label>
                <label class="aa-muted space-y-1 text-sm">
                  <span>Provider</span>
                  <select
                    class="aa-input w-full rounded px-3 py-2"
                    value={form().provider}
                    onChange={(e) => {
                      const form = defaultsForProvider(
                        e.currentTarget.value as TranslationProvider,
                        isBrowserMode,
                      );
                      setDraft((prev) => ({ ...prev, form, models: [] }));
                    }}
                  >
                    <option value="gemini">Gemini</option>
                    <option value="openai-compatible">OpenAI-compatible</option>
                  </select>
                </label>
                <label class="aa-muted space-y-1 text-sm md:col-span-2">
                  <span>Base URL</span>
                  <input
                    class="aa-input w-full rounded px-3 py-2 font-mono text-xs"
                    value={form().baseUrl}
                    onInput={(e) => setForm({ baseUrl: e.currentTarget.value })}
                  />
                </label>
                <div class="aa-muted space-y-1 text-sm">
                  <div class="flex items-center justify-between gap-2">
                    <span>Model</span>
                    <button
                      type="button"
                      onClick={loadModels}
                      disabled={isLoadingModels()}
                      class="aa-linkish inline-flex items-center gap-1 text-xs disabled:opacity-50"
                    >
                      <RefreshCw class={`w-3.5 h-3.5 ${isLoadingModels() ? "animate-spin" : ""}`} />
                      새로고침
                    </button>
                  </div>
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
                </div>
                <label class="aa-muted space-y-1 text-sm">
                  <span>API Key</span>
                  <input
                    type="password"
                    class="aa-input w-full rounded px-3 py-2 font-mono text-xs"
                    value={form().apiKey}
                    placeholder="저장된 key 유지"
                    onInput={(e) => setForm({ apiKey: e.currentTarget.value })}
                  />
                </label>
                <label class="aa-muted space-y-1 text-sm">
                  <span>Context tokens</span>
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
                <button onClick={test} class="aa-button rounded px-4 py-2 text-sm">
                  테스트
                </button>
                <button
                  onClick={save}
                  class="aa-button-primary flex items-center gap-2 rounded px-4 py-2 text-sm"
                >
                  <Save class="w-4 h-4" />
                  저장
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Show>
  );
};
