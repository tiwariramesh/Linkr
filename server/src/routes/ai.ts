import { and, asc, eq, isNull } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import { config } from '../config.ts';
import { db, nowIso } from '../db/client.ts';
import { aiChats, aiSettings, items, user } from '../db/schema.ts';
import { HttpError, parseInput, rateLimiter, type AppEnv } from '../http.ts';
import { loadFolder, loadItem, requireRole } from '../lib/access.ts';
import { folderBrief, folderSource, itemSource } from '../lib/ai/context.ts';
import { ASK_SYSTEM, FOCUS, suggestPrompt, SUGGEST_SYSTEM, WRITE_SYSTEM, writePrompt } from '../lib/ai/prompts.ts';
import {
  complete,
  DEFAULT_OLLAMA_URL,
  listModels,
  PROVIDERS,
  research,
  streamChat,
  type AiConfig,
  type Provider,
} from '../lib/ai/providers.ts';
import { checkSuggestions, parseSuggestions } from '../lib/ai/suggest.ts';
import { idSchema } from '../lib/ids.ts';
import { decryptSecret, encryptSecret } from '../lib/secrets.ts';
import { requireSession, urlVariants } from './extension.ts';

// AI features, each account with its own provider and key: writing notes, asking about a saved
// resource, and finding resources on a topic. Off until the account turns it on in Settings.

const providerSchema = z.enum(['anthropic', 'openai', 'openrouter', 'ollama']);
type KeyedProvider = Exclude<Provider, 'ollama'>;
const KEYED: KeyedProvider[] = ['anthropic', 'openai', 'openrouter'];

const limitAi = rateLimiter(40, 60_000);

// The person running the server: the first account created.
function isServerOwner(userId: string) {
  const first = db.select({ id: user.id }).from(user).orderBy(asc(user.createdAt)).limit(1).get();
  return first?.id === userId;
}

const localAllowed = (userId: string) =>
  config.aiLocalModels === 'everyone' || (config.aiLocalModels === 'owner' && isServerOwner(userId));

function loadSettings(userId: string) {
  return (
    db.select().from(aiSettings).where(eq(aiSettings.userId, userId)).get() ?? {
      userId,
      enabled: false,
      provider: null,
      model: null,
      keys: {} as Partial<Record<string, string>>,
      ollamaUrl: null,
      updatedAt: nowIso(),
    }
  );
}
type Settings = ReturnType<typeof loadSettings>;

const savedKey = (settings: Settings, provider: Provider) => {
  const stored = settings.keys[provider];
  return stored ? decryptSecret(stored) : null;
};

// "sk-ant-…7Qx2": enough to recognise a key without revealing it.
const keyHint = (key: string | null) => (key ? `${key.slice(0, Math.min(6, key.length - 4))}…${key.slice(-4)}` : null);

function settingsWire(settings: Settings, userId: string) {
  const keys = Object.fromEntries(KEYED.map((provider) => [provider, keyHint(savedKey(settings, provider))]));
  const provider = settings.provider;
  const ready = !!provider && !!settings.model && (provider === 'ollama' || !!keys[provider]);
  return {
    enabled: settings.enabled,
    provider,
    model: settings.model,
    keys,
    ollamaUrl: settings.ollamaUrl ?? DEFAULT_OLLAMA_URL,
    localAllowed: localAllowed(userId),
    // Set up enough to use.
    ready,
    webSearch: provider ? PROVIDERS[provider].webSearch : false,
  };
}

function configFor(
  userId: string,
  settings: Settings,
  provider: Provider,
  model: string,
  key?: string | null
): AiConfig {
  return {
    provider,
    model,
    apiKey: key ?? savedKey(settings, provider),
    ollamaUrl: settings.ollamaUrl ?? DEFAULT_OLLAMA_URL,
    allowLocal: localAllowed(userId),
  };
}

// The account's AI, ready to use, or a message saying what's missing.
function activeConfig(userId: string): AiConfig {
  const settings = loadSettings(userId);
  if (!settings.enabled) throw new HttpError(422, 'AI is turned off. Turn it on in Settings → AI.');
  if (!settings.provider || !settings.model)
    throw new HttpError(422, 'Choose an AI provider and model in Settings → AI.');
  const ai = configFor(userId, settings, settings.provider, settings.model);
  if (PROVIDERS[ai.provider].needsKey && !ai.apiKey) {
    throw new HttpError(422, `Add your ${PROVIDERS[ai.provider].name} API key in Settings → AI.`);
  }
  return ai;
}

// Mid-stream failures can't change the status any more, so they follow this marker in the text.
const STREAM_ERROR = '\u001e';

// Streams the model's text to the browser as plain text. The first piece is awaited before answering,
// so a refused key or unknown model is a normal error response rather than half a stream.
async function streamText(
  c: Context<AppEnv>,
  start: (signal: AbortSignal) => AsyncGenerator<string>,
  onDone?: (text: string) => void
) {
  const controller = new AbortController();
  c.req.raw.signal.addEventListener('abort', () => controller.abort(), { once: true });
  const chunks = start(controller.signal);
  const first = await chunks.next();
  c.header('content-type', 'text/plain; charset=utf-8');
  c.header('cache-control', 'no-store');
  return stream(c, async (out) => {
    out.onAbort(() => controller.abort());
    let text = first.done ? '' : first.value;
    try {
      if (text) await out.write(text);
      for await (const chunk of chunks) {
        text += chunk;
        await out.write(chunk);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof HttpError ? error.message : 'The AI stopped unexpectedly';
        await out.write(`${STREAM_ERROR}${message}`);
      }
    } finally {
      if (text.trim()) onDone?.(text);
    }
  });
}

const MAX_CHAT_MESSAGES = 60;

function loadChat(itemId: string, userId: string) {
  return (
    db
      .select()
      .from(aiChats)
      .where(and(eq(aiChats.itemId, itemId), eq(aiChats.userId, userId)))
      .get()?.messages ?? []
  );
}

export const aiRoutes = new Hono<AppEnv>()
  // ---- Settings (only from the website; the browser extension can't see or change them) ----
  .use('/ai/settings', async (c, next) => {
    requireSession(c);
    await next();
  })
  .use('/ai/models', async (c, next) => {
    requireSession(c);
    await next();
  })
  .get('/ai/settings', (c) => c.json(settingsWire(loadSettings(c.var.user.id), c.var.user.id)))
  .put('/ai/settings', async (c) => {
    const userId = c.var.user.id;
    const input = parseInput(
      z.object({
        enabled: z.boolean().optional(),
        provider: providerSchema.nullable().optional(),
        model: z.string().trim().max(200).nullable().optional(),
        // A new key for a provider; null removes it.
        keys: z.partialRecord(z.enum(KEYED), z.string().trim().max(500).nullable()).optional(),
        ollamaUrl: z
          .url({ protocol: /^https?$/ })
          .max(500)
          .nullable()
          .optional(),
      }),
      await c.req.json()
    );
    const settings = loadSettings(userId);
    const keys = { ...settings.keys };
    for (const [provider, key] of Object.entries(input.keys ?? {})) {
      if (key) keys[provider] = encryptSecret(key);
      else delete keys[provider];
    }
    const next = {
      enabled: input.enabled ?? settings.enabled,
      provider: input.provider === undefined ? settings.provider : input.provider,
      model: input.model === undefined ? settings.model : input.model || null,
      keys,
      ollamaUrl: input.ollamaUrl === undefined ? settings.ollamaUrl : input.ollamaUrl?.replace(/\/+$/, '') || null,
      updatedAt: nowIso(),
    };
    db.insert(aiSettings)
      .values({ userId, ...next })
      .onConflictDoUpdate({ target: aiSettings.userId, set: next })
      .run();
    return c.json(settingsWire(loadSettings(userId), userId));
  })
  // The models a provider offers, with a key being tried out or the saved one.
  .post('/ai/models', async (c) => {
    limitAi(c);
    const userId = c.var.user.id;
    const input = parseInput(
      z.object({
        provider: providerSchema,
        key: z.string().trim().max(500).optional(),
        ollamaUrl: z
          .url({ protocol: /^https?$/ })
          .max(500)
          .optional(),
      }),
      await c.req.json()
    );
    const settings = loadSettings(userId);
    const ai = configFor(userId, settings, input.provider, '', input.key || undefined);
    if (input.ollamaUrl) ai.ollamaUrl = input.ollamaUrl.replace(/\/+$/, '');
    // OpenRouter lists its models without a key.
    if (PROVIDERS[ai.provider].needsKey && !ai.apiKey && ai.provider !== 'openrouter') {
      throw new HttpError(422, `Enter your ${PROVIDERS[ai.provider].name} API key first`);
    }
    return c.json({ models: await listModels(ai) });
  })
  // A one-word reply proves the key, model and connection all work.
  .post('/ai/test', async (c) => {
    requireSession(c);
    limitAi(c);
    const ai = activeConfig(c.var.user.id);
    const reply = await complete(ai, {
      system: 'You are checking a connection. Reply with exactly: Ready',
      messages: [{ role: 'user', content: 'Are you there?' }],
      maxTokens: 20,
    });
    return c.json({ reply: reply.trim().slice(0, 200), model: ai.model, provider: PROVIDERS[ai.provider].name });
  })

  // ---- Writing notes ----
  .post('/ai/write', async (c) => {
    limitAi(c);
    const userId = c.var.user.id;
    const input = parseInput(
      z
        .object({
          itemId: idSchema.optional(),
          folderId: idSchema.optional(),
          instruction: z.string().trim().min(1, 'Say what to write').max(4000),
          // What's in the editor now (it may not be saved yet), as Markdown.
          current: z.string().max(60_000).optional(),
          selection: z.string().max(20_000).optional(),
        })
        .refine((value) => !!value.itemId !== !!value.folderId, 'Give an item or a folder'),
      await c.req.json()
    );
    const ai = activeConfig(userId);
    const source = input.itemId
      ? await itemSource(loadItem(userId, input.itemId, 'viewer'), input.instruction)
      : folderSource(loadFolder(userId, input.folderId!, 'viewer'));
    const content = writePrompt({ source, ...input });
    return streamText(c, (signal) =>
      streamChat(ai, { system: WRITE_SYSTEM, messages: [{ role: 'user', content }], maxTokens: 4096 }, signal)
    );
  })

  // ---- Asking about a resource: one private conversation per item ----
  .get('/ai/items/:id/chat', (c) => {
    const item = loadItem(c.var.user.id, c.req.param('id'), 'viewer');
    return c.json({ messages: loadChat(item.id, c.var.user.id) });
  })
  .delete('/ai/items/:id/chat', (c) => {
    const item = loadItem(c.var.user.id, c.req.param('id'), 'viewer');
    db.delete(aiChats)
      .where(and(eq(aiChats.itemId, item.id), eq(aiChats.userId, c.var.user.id)))
      .run();
    return c.body(null, 204);
  })
  .post('/ai/items/:id/ask', async (c) => {
    limitAi(c);
    const userId = c.var.user.id;
    const { question } = parseInput(
      z.object({ question: z.string().trim().min(1, 'Ask a question').max(4000) }),
      await c.req.json()
    );
    const item = loadItem(userId, c.req.param('id'), 'viewer');
    const ai = activeConfig(userId);
    const history = loadChat(item.id, userId);
    const source = await itemSource(item, question);
    // The source rides on the first question, so a long conversation doesn't repeat it.
    const recent = history.slice(-20).map((message) => ({ role: message.role, content: message.content }));
    while (recent[0]?.role === 'assistant') recent.shift();
    const messages = [...recent, { role: 'user' as const, content: question }];
    messages[0] = { ...messages[0], content: `${source}\n\n${messages[0].content}` };
    return streamText(
      c,
      (signal) => streamChat(ai, { system: ASK_SYSTEM, messages, maxTokens: 2048 }, signal),
      (answer) => {
        const at = nowIso();
        const saved = [
          ...history,
          { role: 'user' as const, content: question, at },
          { role: 'assistant' as const, content: answer, at },
        ].slice(-MAX_CHAT_MESSAGES);
        db.insert(aiChats)
          .values({ itemId: item.id, userId, messages: saved, updatedAt: at })
          .onConflictDoUpdate({ target: [aiChats.itemId, aiChats.userId], set: { messages: saved, updatedAt: at } })
          .run();
      }
    );
  })

  // ---- Finding resources on a topic ----
  .post('/ai/suggest', async (c) => {
    limitAi(c);
    const userId = c.var.user.id;
    const input = parseInput(
      z.object({
        spaceId: idSchema,
        folderId: idSchema.nullable().default(null),
        topic: z.string().trim().min(2, 'Enter a topic').max(300),
        focus: z.enum(Object.keys(FOCUS) as [keyof typeof FOCUS]).default('any'),
        // Links already shown in this round, so "Find more" brings new ones.
        exclude: z.array(z.string().max(2000)).max(200).default([]),
      }),
      await c.req.json()
    );
    requireRole(userId, input.spaceId, 'editor');
    const folder = input.folderId ? loadFolder(userId, input.folderId, 'editor') : null;
    if (folder && folder.spaceId !== input.spaceId) throw new HttpError(422, 'Folder not found in this space');
    const ai = activeConfig(userId);
    const brief = folder ? folderBrief(folder) : null;
    const exclude = [...new Set([...input.exclude, ...(brief?.urls ?? [])])];
    const searching = PROVIDERS[ai.provider].webSearch;
    const found = await research(
      ai,
      SUGGEST_SYSTEM,
      suggestPrompt({ topic: input.topic, focus: input.focus, folder: brief, exclude, searching }),
      c.req.raw.signal
    );
    // Nothing already in this folder (or Inbox), nothing seen this round, no repeats.
    const skip = new Set(exclude.flatMap(urlVariants));
    const savedHere = db
      .select({ url: items.url })
      .from(items)
      .where(
        and(
          eq(items.spaceId, input.spaceId),
          input.folderId ? eq(items.folderId, input.folderId) : isNull(items.folderId),
          isNull(items.deletedAt)
        )
      )
      .all();
    for (const row of savedHere) for (const variant of urlVariants(row.url)) skip.add(variant);
    const fresh = parseSuggestions(found.text).filter((suggestion) => {
      if (urlVariants(suggestion.url).some((variant) => skip.has(variant))) return false;
      for (const variant of urlVariants(suggestion.url)) skip.add(variant);
      return true;
    });
    const suggestions = await checkSuggestions(fresh.slice(0, 12));
    return c.json({ suggestions, searched: found.searched, dropped: fresh.length - suggestions.length });
  });
