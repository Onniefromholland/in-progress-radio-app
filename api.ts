import { CONFIG } from './config';

export type Track = { artist: string; title: string };
export type NowPlaying = { current: Track | null; history: Track[] };
export type Slot = { day: number; hour: number; show: string; dj: string; photo?: string };
export type Episode = { title: string; date: string; url: string; image?: string; duration?: string };

const url = (file: string) => CONFIG.apiBase + file + (file.includes('?') ? '&' : '?') + 't=' + Date.now();

async function getJson(file: string) {
  const r = await fetch(url(file), { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(file + ' ' + r.status);
  return r.json();
}

export async function fetchNowPlaying(): Promise<NowPlaying> {
  const d = await getJson('now-playing.php');
  const clean = (t: any): Track | null =>
    t && (t.artist || t.title) ? { artist: String(t.artist || ''), title: String(t.title || '') } : null;
  return {
    current: clean(d?.current),
    history: Array.isArray(d?.history) ? (d.history.map(clean).filter(Boolean) as Track[]) : [],
  };
}

// day: 1 = maandag ... 7 = zondag, hour: 0-23 (slot van 1 uur)
export async function fetchSchedule(): Promise<Slot[]> {
  const d = await getJson('schedule-feed.php');
  return (d?.slots || [])
    .map((s: any) => ({
      day: Number(s.day),
      hour: Number(s.hour),
      show: String(s.show || ''),
      dj: String(s.dj || ''),
      photo: typeof s.photo === 'string' && s.photo.startsWith('https://') ? s.photo : undefined,
    }))
    .filter((s: Slot) => s.day >= 1 && s.day <= 7 && s.hour >= 0 && s.hour <= 23);
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();

export async function fetchPodcasts(): Promise<Episode[]> {
  const r = await fetch(url('podcast-feed.php'));
  const xml = await r.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  return items
    .map((it) => {
      const tag = (n: string) => decode((it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)) || [])[1] || '');
      const enc = (it.match(/<enclosure[^>]*url="([^"]+)"/) || [])[1];
      const img = (it.match(/<itunes:image[^>]*href="([^"]+)"/) || [])[1];
      const raw = tag('pubDate');
      let date = '';
      try {
        date = raw ? new Date(raw).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      } catch {}
      return { title: tag('title'), date, url: enc ? decode(enc) : '', image: img ? decode(img) : undefined, duration: tag('itunes:duration') };
    })
    .filter((e) => e.url);
}

// Huidige dag in feed-formaat (1 = maandag)
export const todayIndex = (d = new Date()) => ((d.getDay() + 6) % 7) + 1;

export function currentSlot(slots: Slot[], now = new Date()) {
  return slots.find((s) => s.day === todayIndex(now) && s.hour === now.getHours());
}

export function nextSlot(slots: Slot[], now = new Date()) {
  const cur = currentSlot(slots, now);
  for (let i = 1; i <= 168; i++) {
    const t = new Date(now.getTime() + i * 3600000);
    const s = slots.find((x) => x.day === todayIndex(t) && x.hour === t.getHours());
    if (s && (!cur || s.show !== cur.show)) return s;
  }
  return undefined;
}

// Opeenvolgende uren van dezelfde show samenvoegen
export type Block = { day: number; start: number; end: number; show: string; dj: string; photo?: string };
export function toBlocks(slots: Slot[], day: number): Block[] {
  const list = slots.filter((s) => s.day === day).sort((a, b) => a.hour - b.hour);
  const out: Block[] = [];
  for (const s of list) {
    const last = out[out.length - 1];
    if (last && last.show === s.show && last.end === s.hour) last.end = s.hour + 1;
    else out.push({ day, start: s.hour, end: s.hour + 1, show: s.show, dj: s.dj, photo: s.photo });
  }
  return out;
}
