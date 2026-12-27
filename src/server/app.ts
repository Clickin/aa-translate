import { ChatGPTAccounts } from './chatgpt-auth.js';
import { Hono } from 'hono';
import type {
  TranslateBatchRequest,
  TranslateRequest,
  TranslationJobRequest,
  TranslationJobStatus,
  TranslationProfileInput,
} from '../../types.js';
import { DEFAULT_SYSTEM_PROMPT } from '../shared/prompts.js';
import { listModelsWithProvider, translateBatchWithProvider, translateWithProvider } from './providers/index.js';
import { ProfileStore } from './profiles/store.js';

export interface AppOptions {
  profiles?: ProfileStore;
  localChatGPT?: boolean;
}

interface TranslationJob {
  id: string;
  status: TranslationJobStatus;
  result?: unknown;
  error?: string;
  createdAt: number;
}

const MAX_TRANSLATION_JOBS = 100;

export const createApp = (options: AppOptions = {}) => {
  const app = new Hono();
  const profiles = options.profiles ?? ProfileStore.fromEnv();
  const translationJobs = new Map<string, TranslationJob>();
  const chatgpt = options.localChatGPT ? new ChatGPTAccounts() : undefined;

  if (chatgpt) {
    app.use('*', async (c, next) => {
      c.header('X-Frame-Options', 'DENY');
      await next();
    });
    app.use('/api/*', async (c, next) => {
      const origin = new URL(c.req.url).origin;
      const source = c.req.header('origin');
      if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin) ||
          (source && source !== origin) || c.req.header('sec-fetch-site') === 'cross-site') {
        return c.json({ error: '로컬 앱에서만 접근 가능합니다.' }, 403);
      }
      await next();
    });
    app.post('/api/chatgpt/:id/:action', async (c) => {
      const {id, action} = c.req.param();
      const url = new URL(c.req.url);
      if (url.hostname !== '127.0.0.1' || c.req.header('origin') !== url.origin ||
          (await profiles.get(id)).provider !== 'chatgpt') return c.json({error:'127.0.0.1에서 ChatGPT 프로필을 선택하세요.'},403);
      c.header('Cache-Control', 'no-store');
      if (action === 'login') {
        try {
          return c.redirect(await chatgpt.begin(id, url.origin), 303);
        } catch {
          return c.text('ChatGPT 로그인 준비 실패. 사용자 홈 폴더의 파일 권한을 확인하세요.', 500);
        }
      }
      if (action === 'status') return c.json(await chatgpt.status(id));
      if (action === 'logout') return c.json({revoked:await chatgpt.logout(id)});
      return c.notFound();
    });
    app.get('/auth/callback', async (c) => {
      c.header('Cache-Control','no-store');
      c.header('Referrer-Policy','no-referrer');
      try {
        await chatgpt.complete(new URL(c.req.url));
        return c.text('ChatGPT 연결 완료. 이 탭을 닫고 AA Translator에서 모델을 선택하세요.');
      } catch {
        return c.text('ChatGPT 연결 실패. 구독 사용 권한과 계정을 확인하고 AA Translator에서 다시 시도하세요.',400);
      }
    });
  }

  const rememberJob = (job: TranslationJob) => {
    translationJobs.set(job.id, job);
    if (translationJobs.size <= MAX_TRANSLATION_JOBS) {
      return;
    }

    const oldest = [...translationJobs.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
    if (oldest) {
      translationJobs.delete(oldest.id);
    }
  };

  const runTranslationJob = async (job: TranslationJob, body: TranslationJobRequest) => {
    job.status = 'running';
    try {
      const profile = await profiles.get(body.profileId);
      if (body.mode === 'single') {
        if (!body.text) {
          throw new Error('Translation text is required.');
        }
        job.result = await translateWithProvider({
          profile, chatgpt,
          text: body.text,
          customDictionary: body.customDictionary ?? [],
          useDefaultDictionary: body.useDefaultDictionary ?? true,
          systemInstruction: body.systemInstruction ?? DEFAULT_SYSTEM_PROMPT,
        });
      } else {
        if (!body.texts) {
          throw new Error('Batch translation texts are required.');
        }
        job.result = await translateBatchWithProvider({
          profile, chatgpt,
          texts: body.texts,
          customDictionary: body.customDictionary ?? [],
          useDefaultDictionary: body.useDefaultDictionary ?? true,
          systemInstruction: body.systemInstruction ?? DEFAULT_SYSTEM_PROMPT,
        });
      }
      job.status = 'completed';
    } catch (error: any) {
      job.error = error.message || 'Translation job failed.';
      job.status = 'failed';
    }
  };

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.get('/api/profiles', async (c) => c.json({ profiles: await profiles.list() }));

  app.post('/api/profiles', async (c) => {
    const input = await c.req.json<TranslationProfileInput>();
    return c.json({ profile: await profiles.save(input) }, 201);
  });

  app.put('/api/profiles/:id', async (c) => {
    const input = await c.req.json<TranslationProfileInput>();
    return c.json({ profile: await profiles.update(c.req.param('id'), input) });
  });

  app.delete('/api/profiles/:id', async (c) => {
    if (chatgpt && (await profiles.get(c.req.param('id'))).provider === 'chatgpt') await chatgpt.logout(c.req.param('id'));
    await profiles.delete(c.req.param('id'));
    return c.body(null, 204);
  });

  app.post('/api/profiles/:id/test', async (c) => {
    const profile = await profiles.get(c.req.param('id'));
    await translateWithProvider({
      profile, chatgpt,
      text: 'テストです。',
      customDictionary: [],
      useDefaultDictionary: false,
      systemInstruction: DEFAULT_SYSTEM_PROMPT,
    });
    return c.json({ ok: true });
  });

  app.get('/api/profiles/:id/models', async (c) => {
    const profile = await profiles.get(c.req.param('id'));
    return c.json({ models: await listModelsWithProvider({ profile, chatgpt }) });
  });

  app.post('/api/translate', async (c) => {
    const body = await c.req.json<TranslateRequest>();
    const profile = await profiles.get(body.profileId);
    const result = await translateWithProvider({
      profile, chatgpt,
      text: body.text,
      customDictionary: body.customDictionary ?? [],
      useDefaultDictionary: body.useDefaultDictionary ?? true,
      systemInstruction: body.systemInstruction ?? DEFAULT_SYSTEM_PROMPT,
    });
    return c.json(result);
  });

  app.post('/api/translate/batch', async (c) => {
    const body = await c.req.json<TranslateBatchRequest>();
    const profile = await profiles.get(body.profileId);
    const result = await translateBatchWithProvider({
      profile, chatgpt,
      texts: body.texts,
      customDictionary: body.customDictionary ?? [],
      useDefaultDictionary: body.useDefaultDictionary ?? true,
      systemInstruction: body.systemInstruction ?? DEFAULT_SYSTEM_PROMPT,
    });
    return c.json(result);
  });

  app.post('/api/translation-jobs', async (c) => {
    const body = await c.req.json<TranslationJobRequest>();
    const job: TranslationJob = {
      id: globalThis.crypto.randomUUID(),
      status: 'queued',
      createdAt: Date.now(),
    };
    rememberJob(job);
    void runTranslationJob(job, body);
    return c.json({ id: job.id, status: job.status }, 202);
  });

  app.get('/api/translation-jobs/:id', (c) => {
    const job = translationJobs.get(c.req.param('id'));
    if (!job) {
      return c.json({ error: 'Translation job not found.' }, 404);
    }
    return c.json({
      id: job.id,
      status: job.status,
      result: job.result,
      error: job.error,
    });
  });

  app.onError((error, c) => {
    return c.json({ error: error.message || 'Internal server error' }, 500);
  });

  return app;
};
