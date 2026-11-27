import { useEffect, type RefObject } from 'react';

// Moving an item's YouTube player to a moment, from the transcript panel. The player (in Preview)
// listens for the request and tells the embedded player through YouTube's postMessage API.

const EVENT = 'linkr:seek';
type SeekDetail = { itemId: string; seconds: number; handled: boolean };

// True if a player on screen took the request.
export function seekVideo(itemId: string, seconds: number): boolean {
  const detail: SeekDetail = { itemId, seconds, handled: false };
  window.dispatchEvent(new CustomEvent(EVENT, { detail }));
  return detail.handled;
}

const command = (frame: HTMLIFrameElement, func: string, args: unknown[] = []) =>
  frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');

// Makes this iframe (a YouTube embed with enablejsapi=1) answer seek requests for the item.
export function useSeekable(itemId: string, frame: RefObject<HTMLIFrameElement | null>) {
  useEffect(() => {
    const onSeek = (event: Event) => {
      const detail = (event as CustomEvent<SeekDetail>).detail;
      if (detail.itemId !== itemId || !frame.current?.isConnected) return;
      command(frame.current, 'seekTo', [detail.seconds, true]);
      command(frame.current, 'playVideo');
      detail.handled = true;
    };
    window.addEventListener(EVENT, onSeek);
    return () => window.removeEventListener(EVENT, onSeek);
  }, [itemId, frame]);
}
