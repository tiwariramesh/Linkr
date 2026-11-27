import { eq } from 'drizzle-orm';
import { db, nowIso } from '../db/client.ts';
import { itemTexts, items } from '../db/schema.ts';
import { readLimited, safeFetch } from './safe-fetch.ts';

// YouTube transcripts, read once per video and kept in item_texts. YouTube has no public captions
// API, so this does what the player does: read the caption tracks listed in the player's data, pick
// the best one, and fetch its timed text. YouTube changes these details now and then, so every step
// fails softly: a video without captions is "none", anything unexpected is "failed" (tried again later).

type ItemRow = typeof items.$inferSelect;

export type Segment = { start: number; dur: number; text: string };

export type CaptionTrack = { baseUrl: string; languageCode: string; name: string; auto: boolean };

export type Transcript = {
  status: 'ready' | 'none' | 'failed';
  // 'no-captions', 'unavailable' (private, removed, age-gated) or 'error'
  reason: string | null;
  language: string | null;
  languageName: string | null;
  // Made by YouTube's speech recognition rather than written by a person.
  auto: boolean;
  segments: Segment[];
  updatedAt: string;
};

// A failed fetch (network, YouTube changed) is tried again after this long.
const RETRY_FAILED_MS = 10 * 60 * 1000;
const MAX_PAGE_BYTES = 6 * 1024 * 1024;
const MAX_CAPTION_BYTES = 8 * 1024 * 1024;
const MAX_SEGMENTS = 20_000;
// Browsers' look, so YouTube serves the normal page; and the EU consent page is skipped.
const BROWSER_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  cookie: 'CONSENT=YES+cb; SOCS=CAI',
};
// The Android app's client: its caption links work without the web player's proof-of-origin token.
const INNERTUBE_CLIENT = { clientName: 'ANDROID', clientVersion: '20.10.38' };

// ---- Parsing (pure, so it can be tested on saved pages) ----

// The 11-character ID of a YouTube video link, or null.
export function youtubeId(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (['youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    id =
      url.pathname === '/watch'
        ? url.searchParams.get('v')
        : (/^\/(?:shorts|live|embed)\/([\w-]+)/.exec(url.pathname)?.[1] ?? null);
  }
  return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}

// The JSON value that starts at `from` ('{' or '['), found by matching brackets outside strings.
function jsonAt(text: string, from: number): unknown {
  const open = text[from];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) {
      try {
        return JSON.parse(text.slice(from, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

// The player's data embedded in a watch page (ytInitialPlayerResponse).
export function playerResponseFrom(html: string): Record<string, any> | null {
  const marker = /ytInitialPlayerResponse\s*=\s*\{/.exec(html);
  if (!marker) return null;
  const value = jsonAt(html, marker.index + marker[0].length - 1);
  return value && typeof value === 'object' ? (value as Record<string, any>) : null;
}

export const innertubeKeyFrom = (html: string) => /"INNERTUBE_API_KEY"\s*:\s*"([\w-]+)"/.exec(html)?.[1] ?? null;

const textOf = (name: any): string =>
  typeof name?.simpleText === 'string'
    ? name.simpleText
    : Array.isArray(name?.runs)
      ? name.runs.map((run: any) => run?.text ?? '').join('')
      : '';

// The caption tracks a player response lists, and why there are none if so.
export function captionTracks(player: Record<string, any> | null): {
  tracks: CaptionTrack[];
  defaultLanguage: string | null;
  unplayable: boolean;
} {
  const status = player?.playabilityStatus?.status;
  const renderer = player?.captions?.playerCaptionsTracklistRenderer;
  const list: any[] = Array.isArray(renderer?.captionTracks) ? renderer.captionTracks : [];
  const tracks = list
    .filter((track) => typeof track?.baseUrl === 'string' && typeof track?.languageCode === 'string')
    .map((track) => ({
      baseUrl: track.baseUrl as string,
      languageCode: track.languageCode as string,
      name: textOf(track.name) || track.languageCode,
      auto: track.kind === 'asr' || String(track.vssId ?? '').startsWith('a.'),
    }));
  // The track the player would turn on by default for the main audio track.
  const audio = Array.isArray(renderer?.audioTracks) ? renderer.audioTracks : [];
  const defaultIndex = audio[renderer?.defaultAudioTrackIndex ?? 0]?.defaultCaptionTrackIndex;
  const defaultLanguage = typeof defaultIndex === 'number' ? (list[defaultIndex]?.languageCode ?? null) : null;
  return { tracks, defaultLanguage, unplayable: !!status && status !== 'OK' && tracks.length === 0 };
}

const base = (language: string) => language.toLowerCase().split(/[-_]/)[0];

// The best track: in the video's own language (the language of its automatic captions, which follow
// the speech) or English, written by a person rather than generated, in that order of importance.
export function chooseTrack(tracks: CaptionTrack[], defaultLanguage: string | null = null): CaptionTrack | null {
  if (tracks.length === 0) return null;
  const spoken = tracks.find((track) => track.auto)?.languageCode ?? defaultLanguage ?? tracks[0].languageCode;
  const score = (track: CaptionTrack) => {
    const language = base(track.languageCode);
    const fit = language === base(spoken) ? 3 : language === 'en' ? 2 : 0;
    return fit * 2 + (track.auto ? 0 : 1);
  };
  return [...tracks].sort((a, b) => score(b) - score(a))[0];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point < 0x110000 ? String.fromCodePoint(point) : '';
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

// Tags out, entities decoded (captions are often encoded twice), spaces tidied.
const cleanText = (raw: string) =>
  decodeEntities(decodeEntities(raw.replace(/<[^>]*>/g, '')))
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const seconds = (value: number) => Math.round(value * 100) / 100;

// Timed text in any of the formats YouTube serves: json3 ({ events }), srv1 XML (<text start dur>)
// or srv3 XML (<p t d>, in milliseconds).
export function parseTimedText(body: string): Segment[] {
  const trimmed = body.trim();
  const segments: Segment[] = [];
  const push = (start: number, dur: number, raw: string) => {
    const text = cleanText(raw);
    if (text && Number.isFinite(start) && segments.length < MAX_SEGMENTS) {
      segments.push({ start: seconds(Math.max(0, start)), dur: seconds(Math.max(0, dur || 0)), text });
    }
  };
  if (trimmed.startsWith('{')) {
    let parsed: any;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
    for (const event of Array.isArray(parsed?.events) ? parsed.events : []) {
      if (!Array.isArray(event?.segs)) continue;
      push(
        Number(event.tStartMs) / 1000,
        Number(event.dDurationMs) / 1000,
        event.segs.map((seg: any) => seg?.utf8 ?? '').join('')
      );
    }
    return segments;
  }
  for (const match of trimmed.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const start = /\bstart="([\d.]+)"/.exec(match[1])?.[1];
    const dur = /\bdur="([\d.]+)"/.exec(match[1])?.[1];
    push(Number(start), Number(dur ?? 0), match[2]);
  }
  if (segments.length) return segments;
  for (const match of trimmed.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const start = /\bt="(\d+)"/.exec(match[1])?.[1];
    const dur = /\bd="(\d+)"/.exec(match[1])?.[1];
    push(Number(start) / 1000, Number(dur ?? 0) / 1000, match[2]);
  }
  return segments;
}

// "1:05:09", "4:07"
export function timestamp(totalSeconds: number): string {
  const whole = Math.floor(totalSeconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// The transcript as paragraphs of about a minute, each starting with its time, for the AI and search.
export function transcriptText(segments: Segment[], every = 60): string {
  const paragraphs: string[] = [];
  let current: string[] = [];
  let since = -Infinity;
  for (const segment of segments) {
    if (segment.start - since >= every) {
      if (current.length) paragraphs.push(current.join(' '));
      current = [`[${timestamp(segment.start)}]`];
      since = segment.start;
    }
    current.push(segment.text);
  }
  if (current.length) paragraphs.push(current.join(' '));
  return paragraphs.join('\n');
}

// ---- Fetching ----

export type Http = (
  url: string,
  init?: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string> }
) => Promise<{ status: number; text: string }>;

// Through safe-fetch like every outbound request, with a cap on how much is read.
const defaultHttp: Http = async (url, init) => {
  const response = await safeFetch(url, '*/*', init);
  const limit = url.includes('/timedtext') ? MAX_CAPTION_BYTES : MAX_PAGE_BYTES;
  return { status: response.status, text: (await readLimited(response, limit)).toString('utf8') };
};

const isYouTubeUrl = (raw: string) => {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && /(^|\.)youtube\.com$/.test(url.hostname);
  } catch {
    return false;
  }
};

type Fetched = Omit<Transcript, 'updatedAt'>;

const none = (reason: string): Fetched => ({
  status: reason === 'error' ? 'failed' : 'none',
  reason,
  language: null,
  languageName: null,
  auto: false,
  segments: [],
});

// Fetches a video's transcript from YouTube. Never throws: problems come back as a status.
export async function fetchTranscript(videoId: string, http: Http = defaultHttp): Promise<Fetched> {
  try {
    const page = await http(`https://www.youtube.com/watch?v=${videoId}&hl=en`, { headers: BROWSER_HEADERS });
    if (page.status >= 400) return none('error');
    const web = captionTracks(playerResponseFrom(page.text));

    // The app client's tracks first (their links work as they are), then the web page's.
    const candidates: { tracks: CaptionTrack[]; defaultLanguage: string | null }[] = [];
    const key = innertubeKeyFrom(page.text);
    if (key) {
      try {
        const reply = await http(`https://www.youtube.com/youtubei/v1/player?key=${key}&prettyPrint=false`, {
          method: 'POST',
          body: JSON.stringify({ context: { client: INNERTUBE_CLIENT }, videoId }),
          headers: { 'content-type': 'application/json' },
        });
        if (reply.status < 400) candidates.push(captionTracks(JSON.parse(reply.text)));
      } catch {
        // fall back on the web page's tracks
      }
    }
    candidates.push(web);
    if (candidates.every((found) => found.tracks.length === 0)) {
      return none(web.unplayable ? 'unavailable' : 'no-captions');
    }
    for (const found of candidates) {
      const track = chooseTrack(found.tracks, found.defaultLanguage);
      if (!track || !isYouTubeUrl(track.baseUrl)) continue;
      for (const url of [
        track.baseUrl.replace(/&fmt=[^&]*/, ''),
        `${track.baseUrl.replace(/&fmt=[^&]*/, '')}&fmt=json3`,
      ]) {
        const reply = await http(url, { headers: BROWSER_HEADERS });
        const segments = reply.status < 400 ? parseTimedText(reply.text) : [];
        if (segments.length) {
          return {
            status: 'ready',
            reason: null,
            language: track.languageCode,
            languageName: track.name,
            auto: track.auto,
            segments,
          };
        }
      }
    }
    return none('error');
  } catch {
    return none('error');
  }
}

// ---- Cache ----

const inFlight = new Map<string, Promise<Transcript>>();

function fromRow(row: typeof itemTexts.$inferSelect): Transcript {
  const data = (row.data ?? {}) as Partial<Transcript>;
  return {
    status: row.status,
    reason: row.reason,
    language: data.language ?? null,
    languageName: data.languageName ?? null,
    auto: !!data.auto,
    segments: Array.isArray(data.segments) ? data.segments : [],
    updatedAt: row.updatedAt,
  };
}

// The saved transcript for this video, if it is still current.
export function cachedTranscript(item: ItemRow): Transcript | null {
  const videoId = youtubeId(item.url);
  const row = db.select().from(itemTexts).where(eq(itemTexts.itemId, item.id)).get();
  if (!videoId || !row || row.source !== 'transcript' || row.ref !== videoId) return null;
  return fromRow(row);
}

export function saveTranscript(itemId: string, videoId: string, found: Fetched): Transcript {
  const updatedAt = nowIso();
  const { status, reason, segments, ...about } = found;
  const row = {
    source: 'transcript' as const,
    ref: videoId,
    status,
    reason,
    text: status === 'ready' ? transcriptText(segments) : '',
    data: { ...about, segments },
    updatedAt,
  };
  db.insert(itemTexts)
    .values({ itemId, ...row })
    .onConflictDoUpdate({ target: itemTexts.itemId, set: row })
    .run();
  return { ...found, updatedAt };
}

// A YouTube item's transcript: the saved one, or fetched now (once, however many ask at the same time).
// Null for anything that isn't a YouTube video. `refresh` fetches again even if one is saved.
export async function getTranscript(
  item: ItemRow,
  options: { refresh?: boolean; http?: Http } = {}
): Promise<Transcript | null> {
  const videoId = youtubeId(item.url);
  if (!videoId) return null;
  const cached = cachedTranscript(item);
  const stale = cached?.status === 'failed' && Date.now() - Date.parse(cached.updatedAt) > RETRY_FAILED_MS;
  if (cached && !options.refresh && !stale) return cached;
  const key = `${item.id}:${videoId}`;
  let pending = inFlight.get(key);
  if (!pending) {
    pending = fetchTranscript(videoId, options.http)
      .then((found) => {
        // Edited to another video meanwhile: don't save this one under it.
        const current = db.select({ url: items.url }).from(items).where(eq(items.id, item.id)).get();
        if (!current || youtubeId(current.url) !== videoId) return { ...found, updatedAt: nowIso() };
        return saveTranscript(item.id, videoId, found);
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}
