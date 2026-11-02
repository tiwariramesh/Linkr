import net from 'node:net';
import { Agent, fetch, type Response } from 'undici';
import { HttpError } from '../../http.ts';
import { guardedLookup, isPublicAddress } from '../safe-fetch.ts';

// One small client for four AI providers. Claude speaks the Anthropic Messages API; OpenAI, OpenRouter
// and Ollama all speak OpenAI's Chat Completions, so they share one path. Web search (for finding
// resources) is provider-specific: Claude's web search tool, OpenAI's Responses API web_search tool and
// OpenRouter's web plugin. Ollama has none, so its suggestions come from the model's own knowledge.

export type Provider = 'anthropic' | 'openai' | 'openrouter' | 'ollama';
export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type AiConfig = {
  provider: Provider;
  model: string;
  apiKey: string | null;
  ollamaUrl: string;
  // Whether this account may reach addresses on the server's own network (see config.aiLocalModels).
  allowLocal: boolean;
};
export type Model = { id: string; name: string };

export const PROVIDERS: Record<Provider, { name: string; needsKey: boolean; webSearch: boolean }> = {
  anthropic: { name: 'Claude', needsKey: true, webSearch: true },
  openai: { name: 'OpenAI', needsKey: true, webSearch: true },
  openrouter: { name: 'OpenRouter', needsKey: true, webSearch: true },
  ollama: { name: 'Ollama', needsKey: false, webSearch: false },
};

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';

// Models can take a while to start answering (a local model loading, a web search running), so the
// timeouts are long. Unless the account may use local models, private addresses are refused as they
// are for saved links.
const timeouts = { headersTimeout: 180_000, bodyTimeout: 120_000 };
const publicAgent = new Agent({ connect: { lookup: guardedLookup, timeout: 15_000 }, ...timeouts });
const localAgent = new Agent({ connect: { timeout: 15_000 }, ...timeouts });

function endpoint(ai: AiConfig): { base: string; headers: Record<string, string> } {
  const key = ai.apiKey ?? '';
  switch (ai.provider) {
    case 'anthropic':
      return { base: 'https://api.anthropic.com/v1', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } };
    case 'openai':
      return { base: 'https://api.openai.com/v1', headers: { authorization: `Bearer ${key}` } };
    case 'openrouter':
      return {
        base: 'https://openrouter.ai/api/v1',
        headers: {
          authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://github.com/tiwariramesh/Linkr',
          'X-Title': 'Linkr',
        },
      };
    case 'ollama':
      return { base: ai.ollamaUrl.replace(/\/+$/, ''), headers: {} };
  }
}

// The provider's own explanation of an error, from whichever shape it uses.
function errorMessage(text: string): string {
  try {
    const data = JSON.parse(text) as { error?: string | { message?: string }; message?: string };
    const message = typeof data.error === 'string' ? data.error : (data.error?.message ?? data.message);
    if (message) return message;
  } catch {
    // not JSON
  }
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

const localRefused = () =>
  new HttpError(
    422,
    'This Linkr server doesn’t let your account use a model on its own network. Use an address on the internet.'
  );

async function call(ai: AiConfig, path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const { base, headers } = endpoint(ai);
  const name = PROVIDERS[ai.provider].name;
  // The guarded lookup only sees host names; an address typed as an IP is checked here.
  const host = new URL(base).hostname.replace(/^\[|\]$/g, '');
  if (ai.provider === 'ollama' && !ai.allowLocal && net.isIP(host) && !isPublicAddress(host)) throw localRefused();
  let response: Response;
  try {
    response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      dispatcher: ai.provider === 'ollama' && ai.allowLocal ? localAgent : publicAgent,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    const code = (error as { cause?: { code?: string } }).cause?.code;
    if (code === 'EBLOCKED') throw localRefused();
    const where = ai.provider === 'ollama' ? ` at ${new URL(base).host}. Is Ollama running?` : '.';
    throw new HttpError(502, `Can’t reach ${name}${where}`);
  }
  if (!response.ok) {
    const message = errorMessage(await response.text().catch(() => ''));
    if (response.status === 401 || response.status === 403) {
      throw new HttpError(422, `${name} didn’t accept the API key${message ? `: ${message}` : ''}`);
    }
    if (response.status === 429) {
      throw new HttpError(429, `${name} is busy or out of credit${message ? `: ${message}` : ''}`);
    }
    if (response.status === 400 || response.status === 404 || response.status === 422) {
      throw new HttpError(422, `${name}: ${message || `request refused (${response.status})`}`);
    }
    throw new HttpError(502, `${name} had a problem${message ? `: ${message}` : ` (${response.status})`}`);
  }
  return response;
}

const json = async <T>(response: Response) => (await response.json()) as T;

// ---- Models ----

const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|image|audio|realtime|transcribe|davinci|babbage|sora/i;

export async function listModels(ai: AiConfig): Promise<Model[]> {
  switch (ai.provider) {
    case 'anthropic': {
      const data = await json<{ data: { id: string; display_name?: string }[] }>(
        await call(ai, '/models?limit=1000', undefined)
      );
      return data.data.map((m) => ({ id: m.id, name: m.display_name ?? m.id }));
    }
    case 'openai': {
      const data = await json<{ data: { id: string; created?: number }[] }>(await call(ai, '/models', undefined));
      return data.data
        .filter((m) => !NOT_CHAT.test(m.id))
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((m) => ({ id: m.id, name: m.id }));
    }
    case 'openrouter': {
      const data = await json<{
        data: { id: string; name?: string; architecture?: { output_modalities?: string[] } }[];
      }>(await call(ai, '/models', undefined));
      return data.data
        .filter((m) => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'))
        .map((m) => ({ id: m.id, name: m.name ?? m.id }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    case 'ollama': {
      const data = await json<{ models?: { name: string }[] }>(await call(ai, '/api/tags', undefined));
      return (data.models ?? []).map((m) => ({ id: m.name, name: m.name }));
    }
  }
}

// ---- Chat ----

// The `data:` lines of a server-sent event stream.
async function* sseData(response: Response): AsyncGenerator<string> {
  if (!response.body) return;
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk as Uint8Array, { stream: true });
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, '');
      buffer = buffer.slice(index + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
}

export type ChatRequest = { system: string; messages: ChatMessage[]; maxTokens?: number };

// The answer as it is written, a few words at a time.
export async function* streamChat(ai: AiConfig, request: ChatRequest, signal?: AbortSignal): AsyncGenerator<string> {
  const name = PROVIDERS[ai.provider].name;
  if (ai.provider === 'anthropic') {
    const response = await call(
      ai,
      '/messages',
      {
        model: ai.model,
        max_tokens: request.maxTokens ?? 4096,
        system: request.system,
        messages: request.messages,
        stream: true,
      },
      signal
    );
    for await (const data of sseData(response)) {
      const event = JSON.parse(data) as {
        type: string;
        delta?: { type: string; text?: string };
        error?: { message?: string };
      };
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
        yield event.delta.text;
      } else if (event.type === 'error') {
        throw new HttpError(502, `${name} stopped: ${event.error?.message ?? 'unknown error'}`);
      }
    }
    return;
  }
  const path = ai.provider === 'ollama' ? '/v1/chat/completions' : '/chat/completions';
  const response = await call(
    ai,
    path,
    { model: ai.model, messages: [{ role: 'system', content: request.system }, ...request.messages], stream: true },
    signal
  );
  for await (const data of sseData(response)) {
    if (data === '[DONE]') return;
    const event = JSON.parse(data) as { choices?: { delta?: { content?: string } }[]; error?: { message?: string } };
    if (event.error) throw new HttpError(502, `${name} stopped: ${event.error.message ?? 'unknown error'}`);
    const text = event.choices?.[0]?.delta?.content;
    if (text) yield text;
  }
}

export async function complete(ai: AiConfig, request: ChatRequest, signal?: AbortSignal): Promise<string> {
  let text = '';
  for await (const chunk of streamChat(ai, request, signal)) text += chunk;
  return text;
}

// ---- Web research ----

export type Research = { text: string; sources: string[]; searched: boolean };

type AnthropicBlock = { type: string; text?: string; content?: unknown };
type ResponsesOutput = {
  type: string;
  content?: { type: string; text?: string; annotations?: { type: string; url?: string }[] }[];
}[];

// A model that can't search (an older or smaller one) is asked again without searching.
const searchUnsupported = (error: unknown) =>
  error instanceof HttpError &&
  error.status === 422 &&
  /tool|web.?search|plugin|not supported|unsupported/i.test(error.message);

export async function research(ai: AiConfig, system: string, prompt: string, signal?: AbortSignal): Promise<Research> {
  const plain = async (): Promise<Research> => ({
    text: await complete(ai, { system, messages: [{ role: 'user', content: prompt }] }, signal),
    sources: [],
    searched: false,
  });
  if (!PROVIDERS[ai.provider].webSearch) return plain();
  try {
    return await searchWith(ai, system, prompt, signal);
  } catch (error) {
    if (!searchUnsupported(error)) throw error;
    return plain();
  }
}

async function searchWith(ai: AiConfig, system: string, prompt: string, signal?: AbortSignal): Promise<Research> {
  const sources: string[] = [];
  if (ai.provider === 'anthropic') {
    const messages: { role: string; content: unknown }[] = [{ role: 'user', content: prompt }];
    // A long search turn can pause; sending it back as it is lets it carry on.
    for (let turn = 0; turn < 4; turn++) {
      const response = await json<{ content: AnthropicBlock[]; stop_reason: string }>(
        await call(
          ai,
          '/messages',
          {
            model: ai.model,
            max_tokens: 6000,
            system,
            messages,
            tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }],
          },
          signal
        )
      );
      for (const block of response.content) {
        if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
          for (const result of block.content as { url?: string }[]) if (result.url) sources.push(result.url);
        }
      }
      if (response.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: response.content });
        continue;
      }
      const text = response.content
        .flatMap((block) => (block.type === 'text' && block.text ? [block.text] : []))
        .join('');
      return { text, sources, searched: true };
    }
    throw new HttpError(502, 'Claude took too long searching. Try a narrower topic.');
  }
  if (ai.provider === 'openai') {
    const response = await json<{ output: ResponsesOutput }>(
      await call(
        ai,
        '/responses',
        { model: ai.model, instructions: system, input: prompt, tools: [{ type: 'web_search' }] },
        signal
      )
    );
    let text = '';
    for (const item of response.output) {
      for (const part of item.type === 'message' ? (item.content ?? []) : []) {
        if (part.type !== 'output_text') continue;
        text += part.text ?? '';
        for (const note of part.annotations ?? []) if (note.type === 'url_citation' && note.url) sources.push(note.url);
      }
    }
    return { text, sources, searched: true };
  }
  // OpenRouter's web plugin searches first and hands the results to whichever model is chosen.
  const response = await json<{
    choices?: { message?: { content?: string; annotations?: { type: string; url_citation?: { url?: string } }[] } }[];
  }>(
    await call(
      ai,
      '/chat/completions',
      {
        model: ai.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        plugins: [{ id: 'web', max_results: 8 }],
      },
      signal
    )
  );
  const message = response.choices?.[0]?.message;
  for (const note of message?.annotations ?? []) if (note.url_citation?.url) sources.push(note.url_citation.url);
  return { text: message?.content ?? '', sources, searched: true };
}
