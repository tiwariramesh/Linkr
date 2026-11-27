// The player address for YouTube and Vimeo links, or null for anything else.
// YouTube plays from its no-cookie domain; a start time (?t=90 or t=1m30s) carries over.
export function videoEmbedUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, '');
  const seconds = (value: string | null) => {
    if (!value) return 0;
    const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value);
    return match ? Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0) : 0;
  };

  const video = youtubeId(link);
  if (video) {
    const start = seconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
    // enablejsapi lets the transcript panel move the player to a line (see lib/player.ts).
    return `https://www.youtube-nocookie.com/embed/${video}?rel=0&enablejsapi=1${start ? `&start=${start}` : ''}`;
  }

  const vimeoId = host === 'vimeo.com' ? /^\/(\d+)/.exec(url.pathname)?.[1] : null;
  if (vimeoId) return `https://player.vimeo.com/video/${vimeoId}`;
  return null;
}

// The ID of a YouTube video link, or null.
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
