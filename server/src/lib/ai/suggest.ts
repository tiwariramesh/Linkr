import { z } from 'zod';
import { HttpError } from '../../http.ts';
import { extractMetadata } from '../metadata.ts';
import { readLimited, safeFetch } from '../safe-fetch.ts';

// Suggested resources come from a model, and models can make up links. Each one is opened before it is
// shown: dead or unreachable links are dropped, and the page's own title, description and image
// replace the model's guesses.

const TYPES = ['article', 'tutorial', 'video', 'docs', 'course', 'book', 'paper', 'tool', 'other'] as const;
const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;

const suggestionSchema = z.object({
  url: z.string().trim().max(2000),
  title: z.string().trim().max(300).catch(''),
  type: z.enum(TYPES).catch('other'),
  level: z.enum(LEVELS).nullable().catch(null),
  why: z.string().trim().max(600).catch(''),
});

export type Suggestion = z.infer<typeof suggestionSchema> & {
  description: string;
  image: string;
  siteName: string;
};

// The JSON array in the model's reply, tolerating prose or a code fence around it.
export function parseSuggestions(text: string) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  let raw: unknown;
  try {
    raw = start >= 0 && end > start ? JSON.parse(text.slice(start, end + 1)) : null;
  } catch {
    raw = null;
  }
  if (!Array.isArray(raw)) {
    throw new HttpError(502, 'The model didn’t reply with a list of links. Try again, or choose another model.');
  }
  return raw.flatMap((entry) => {
    const parsed = suggestionSchema.safeParse(entry);
    if (!parsed.success) return [];
    try {
      const url = new URL(parsed.data.url);
      return url.protocol === 'https:' || url.protocol === 'http:' ? [{ ...parsed.data, url: url.toString() }] : [];
    } catch {
      return [];
    }
  });
}

const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

// null when the link is dead or can't be reached.
async function check(suggestion: z.infer<typeof suggestionSchema>): Promise<Suggestion | null> {
  const fallback = { ...suggestion, description: '', image: '', siteName: host(suggestion.url) };
  let response;
  try {
    response = await safeFetch(suggestion.url, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5');
  } catch {
    return null;
  }
  if (response.status === 404 || response.status === 410 || response.status >= 500) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  // Sites that turn bots away (401, 403, 429) are usually fine in a browser: keep them as suggested.
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.includes('html')) {
    await response.body?.cancel().catch(() => {});
    return fallback;
  }
  try {
    const html = (await readLimited(response, MAX_PAGE_BYTES)).toString('utf8');
    const meta = extractMetadata(html, response.url || suggestion.url);
    return {
      ...suggestion,
      title: meta.title || suggestion.title || host(suggestion.url),
      description: meta.description ?? '',
      image: meta.image ?? '',
      siteName: meta.siteName,
    };
  } catch {
    return fallback;
  }
}

export async function checkSuggestions(list: z.infer<typeof suggestionSchema>[]): Promise<Suggestion[]> {
  const results: (Suggestion | null)[] = new Array(list.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const index = next++;
      // A slow site is kept as suggested rather than holding up the rest.
      const slow = new Promise<Suggestion>((resolve) =>
        setTimeout(
          () => resolve({ ...list[index], description: '', image: '', siteName: host(list[index].url) }),
          12_000
        )
      );
      results[index] = await Promise.race([check(list[index]), slow]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, list.length) }, worker));
  return results.filter((result): result is Suggestion => result !== null);
}
