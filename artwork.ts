import { useEffect, useState } from 'react';

// Albumhoes opzoeken via Apple (iTunes Search API), net als de radio-app-speler op de website.
const cache = new Map<string, string | null>();

export async function findArtwork(artist: string, title: string): Promise<string | null> {
  const key = `${artist}|${title}`.toLowerCase();
  if (cache.has(key)) return cache.get(key)!;
  try {
    // "feat. ..." en mixnamen tussen haakjes weglaten voor een betere match
    const clean = (s: string) => s.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\bfeat\.?.*$/i, ' ').trim();
    const term = encodeURIComponent(`${clean(artist)} ${clean(title)}`.replace(/\s+/g, ' '));
    const r = await fetch(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=1`);
    const d = await r.json();
    const url: string | undefined = d?.results?.[0]?.artworkUrl100;
    const big = url && url.startsWith('https://') ? url.replace(/\/\d+x\d+bb\./, '/600x600bb.') : null;
    cache.set(key, big);
    return big;
  } catch {
    return null; // niet cachen, dan proberen we het later opnieuw
  }
}

export function useArtwork(artist?: string, title?: string, enabled = true) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (!enabled || !artist || !title) return;
    findArtwork(artist, title).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [artist, title, enabled]);
  return url;
}
