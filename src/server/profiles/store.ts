import { withFileLock, writePrivateFile } from '../private-file.js';
import { parseProfiles, sameEndpoint } from '../../shared/profile-storage.js';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { efforts, parallelism } from '../../shared/chatgpt-settings.js';
import type { TranslationProfileInput } from '../../../types.js';
import { DEFAULT_GEMINI_MODEL } from '../../shared/gemini-models.js';
import type { PublicTranslationProfile, StoredTranslationProfile } from '../providers/types.js';

const defaultProfile: StoredTranslationProfile = {
  id: 'default-gemini',
  name: 'Gemini Flash',
  provider: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com',
  model: DEFAULT_GEMINI_MODEL,
  isDefault: true,
};

function withDefaultKey(profile: StoredTranslationProfile) {
  if (!profile.apiKey && profile.id === defaultProfile.id && profile.provider === 'gemini' && profile.baseUrl === defaultProfile.baseUrl) {
    return { ...profile, apiKey: process.env.GEMINI_API_KEY || process.env.API_KEY };
  }
  return profile;
}

const normalizeMaxContextTokens = (value?: number): number | undefined => {
  if (!Number.isFinite(value) || value === undefined) {
    return undefined;
  }
  const normalized = Math.floor(value);
  return normalized > 0 ? normalized : undefined;
};

function chatGPTSettings(input: TranslationProfileInput) {
  if (input.provider !== 'chatgpt') return {};
  return {
    reasoningEffort: efforts.includes(input.reasoningEffort) ? input.reasoningEffort : undefined,
    parallelism: parallelism(input.parallelism),
  };
}

export class ProfileStore {
  constructor(private readonly filePath: string) {}

  static fromEnv(): ProfileStore {
    const dataDir = process.env.AA_TRANSLATOR_DATA_DIR || join(process.cwd(), 'data');
    return new ProfileStore(join(dataDir, 'profiles.json'));
  }

  async list(): Promise<PublicTranslationProfile[]> {
    return (await this.load()).profiles.map(publicProfile);
  }

  async get(id?: string): Promise<StoredTranslationProfile> {
    const { profiles } = await this.load();
    const profile = id ? profiles.find((item) => item.id === id) : profiles.find((item) => item.isDefault);
    if (!profile) {
      throw new Error(id ? `Profile not found: ${id}` : 'Default profile not found.');
    }
    return withDefaultKey(profile);
  }

  async save(input: TranslationProfileInput): Promise<PublicTranslationProfile> {
    return this.upsert(undefined, input);
  }

  async update(id: string, input: TranslationProfileInput): Promise<PublicTranslationProfile> {
    return this.upsert(id, input);
  }

  private upsert(id: string | undefined, input: TranslationProfileInput) {
    return this.change((profiles) => {
      const existing = profiles.find((item) => item.id === id);
      if (id !== undefined && !existing) throw new Error(`Profile not found: ${id}`);
      if (existing && existing.provider !== input.provider && (existing.provider === 'chatgpt' || input.provider === 'chatgpt')) {
        throw new Error('ChatGPT는 별도 프로필로 등록하세요.');
      }
      const profile: StoredTranslationProfile = {
        id: id ?? globalThis.crypto.randomUUID(),
        ...chatGPTSettings(input),
        name: input.name.trim(),
        provider: input.provider,
        baseUrl: input.baseUrl.trim(),
        model: input.model.trim(),
        maxContextTokens: normalizeMaxContextTokens(input.maxContextTokens),
        apiKey: input.provider === 'chatgpt' ? undefined : input.apiKey?.trim() ||
          (existing && sameEndpoint(existing, input) ? existing.apiKey : undefined),
        isDefault: input.isDefault ?? existing?.isDefault ?? false,
      };
      if (profile.isDefault) for (const item of profiles) item.isDefault = false;
      if (existing) profiles[profiles.indexOf(existing)] = profile;
      else profiles.push(profile);
      return publicProfile(profile);
    });
  }

  async delete(id: string): Promise<void> {
    await this.change((profiles) => {
      const index = profiles.findIndex((item) => item.id === id);
      if (index < 0) throw new Error(`Profile not found: ${id}`);
      profiles.splice(index, 1);
      if (profiles.length && !profiles.some((item) => item.isDefault)) profiles[0].isDefault = true;
    });
  }

  private async load() {
    const raw = await readFile(this.filePath).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    const parsed = raw ? parseProfiles(new TextDecoder('utf-8', { fatal: true }).decode(raw)) : [];
    const profiles = parsed.length ? parsed.map(normalizeProfile) : [{ ...defaultProfile }];
    return { raw, profiles };
  }

  private async change<T>(mutate: (profiles: StoredTranslationProfile[]) => T): Promise<T> {
    await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 });
    return withFileLock(this.filePath, async () => {
      const { raw, profiles } = await this.load();
      const result = mutate(profiles);
      const data = JSON.stringify(profiles, null, 2);
      parseProfiles(data);
      if (raw) await writePrivateFile(this.filePath + '.bak', raw);
      await writePrivateFile(this.filePath, data);
      return result;
    });
  }
}

const publicProfile = (profile: StoredTranslationProfile): PublicTranslationProfile => ({
  id: profile.id,
  name: profile.name,
  provider: profile.provider,
  baseUrl: profile.baseUrl,
  model: profile.model.trim(),
  maxContextTokens: profile.maxContextTokens,
  ...chatGPTSettings(profile),
  hasApiKey: Boolean(withDefaultKey(profile).apiKey),
  isDefault: profile.isDefault,
});

const normalizeProfile = (profile: StoredTranslationProfile): StoredTranslationProfile => ({
  ...profile,
  ...chatGPTSettings(profile),
  model: profile.model.trim(),
});
