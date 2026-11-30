import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { videoEmbedUrl } from '@/lib/embed';
import { hostOf } from '@/lib/format';
import type { Item } from '@/lib/types';

// Whether a link has anything Linkr can show: a reader copy, or a live page that may be framed.
// Sign-in pages and web apps (mail, calendars, chats) have neither, so the link opens as a card
// with ways to open it and notes beside it, never as scraped text from a login form.

export type ReaderCopy = { html: string; byline: string | null; words: number; fetchedAt: string };

// One request per link and fetch: the reader and the no-text check share it.
const copies = new Map<string, Promise<ReaderCopy | null>>();
export function loadReaderCopy(item: Pick<Item, 'id' | 'fetchStatus'>): Promise<ReaderCopy | null> {
  const key = `${item.id}:${item.fetchStatus}`;
  let copy = copies.get(key);
  if (!copy) {
    copy = api.get<ReaderCopy>(`/items/${item.id}/content`).catch((error) => {
      if (!(error instanceof ApiError) || error.status !== 404) {
        console.warn(error);
        copies.delete(key);
      }
      return null;
    });
    copies.set(key, copy);
  }
  return copy;
}

// Apps that need an account and show nothing worth reading to a fetcher.
const APP_HOSTS = [
  'mail.google.com',
  'calendar.google.com',
  'drive.google.com',
  'keep.google.com',
  'meet.google.com',
  'chat.google.com',
  'contacts.google.com',
  'photos.google.com',
  'outlook.live.com',
  'outlook.office.com',
  'outlook.office365.com',
  'teams.microsoft.com',
  'teams.live.com',
  'web.whatsapp.com',
  'web.telegram.org',
  'app.slack.com',
  'discord.com',
  'messenger.com',
  'mail.yahoo.com',
  'mail.proton.me',
  'app.asana.com',
  'trello.com',
];
const SIGN_IN = /\b(sign[\s-]?in|log[\s-]?in|signin|sso|authenticate|verify it'?s you|access denied)\b/i;
const SIGN_IN_PATH = /\/(login|signin|sign-in|sso|auth|oauth2?|accounts?\/(login|signin))(\/|$|\?)/i;

export type NoTextReason = 'sign-in' | 'blocked' | 'failed';

export function noTextReason(item: Item, hasCopy: boolean): NoTextReason | null {
  if (item.kind !== 'link' || !item.url || videoEmbedUrl(item.url) || item.fetchStatus === 'pending') return null;
  const host = hostOf(item.url);
  let path = '';
  try {
    path = new URL(item.url).pathname;
  } catch {
    // not a web address
  }
  const app = APP_HOSTS.some((name) => host === name || host.endsWith(`.${name}`)) || /^accounts?\./.test(host);
  if (app || (!hasCopy && (SIGN_IN.test(item.title) || SIGN_IN_PATH.test(path)))) return 'sign-in';
  if (hasCopy) return null;
  if (item.fetchStatus === 'failed') return 'failed';
  if (item.frameable === false) return 'blocked';
  return null;
}

export const NO_TEXT_LINE: Record<NoTextReason, string> = {
  'sign-in': 'This page needs you signed in, so Linkr can’t show or read it here.',
  blocked: 'This site doesn’t let other apps show it, and it has no text Linkr could read.',
  failed: 'Linkr couldn’t reach this page, so there’s nothing to show or read here.',
};
export const NO_TEXT_STATUS: Record<NoTextReason, string> = {
  'sign-in': 'Sign-in page: opens in your browser',
  blocked: 'Can’t be shown here: opens in your browser',
  failed: 'Couldn’t be fetched: opens in your browser',
};

// undefined while finding out.
export function useNoText(item: Item | undefined): NoTextReason | null | undefined {
  const quick = item ? noTextReason(item, false) : null;
  // Apps are known by their address; only the rest need the reader copy to decide.
  const needsCopy = !!item && item.kind === 'link' && quick !== 'sign-in' && !videoEmbedUrl(item.url);
  const [state, setState] = useState<{ key: string; reason: NoTextReason | null } | null>(null);
  const key = item ? `${item.id}:${item.fetchStatus}:${item.frameable}:${item.title}` : '';
  useEffect(() => {
    if (!item || !needsCopy) return;
    let live = true;
    void loadReaderCopy(item).then((copy) => live && setState({ key, reason: noTextReason(item, !!copy) }));
    return () => {
      live = false;
    };
    // The key holds what the answer depends on.
  }, [key, needsCopy]);
  if (!item) return null;
  if (!needsCopy) return quick;
  return state?.key === key ? state.reason : undefined;
}

// How often a link was opened from Linkr on this device: a small local count.
const OPENS_KEY = 'linkr-link-opens';
type Opens = Record<string, { n: number; last: string }>;
function readOpens(): Opens {
  try {
    return JSON.parse(localStorage.getItem(OPENS_KEY) ?? '{}') as Opens;
  } catch {
    return {};
  }
}
export const opensOf = (itemId: string) => readOpens()[itemId];
export function countOpen(itemId: string) {
  try {
    const opens = readOpens();
    const entry = opens[itemId] ?? { n: 0, last: '' };
    delete opens[itemId];
    opens[itemId] = { n: entry.n + 1, last: new Date().toISOString() };
    localStorage.setItem(OPENS_KEY, JSON.stringify(Object.fromEntries(Object.entries(opens).slice(-500))));
  } catch {
    // storage blocked
  }
}
