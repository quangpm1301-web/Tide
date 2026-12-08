export type NowListeningTab = 'capture' | 'local' | 'youtube';

export interface SavedYouTubeTrack {
  id: string;
  videoId: string;
  url: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

export interface ParsedYouTubeLink {
  videoId: string;
  url: string;
  thumbnailUrl: string;
}

export interface AudioMeterSample {
  rms: number;
  bars: number[];
  isAudible: boolean;
}

const YOUTUBE_STORAGE_KEY = 'tide_relax_youtube_tracks_v2';
const YOUTUBE_SELECTED_KEY = 'tide_relax_youtube_selected_v2';
const LISTENING_TAB_KEY = 'tide_relax_listening_tab_v1';
const CAPTURE_LABEL_KEY = 'tide_relax_capture_label_v1';

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

export const DEFAULT_YOUTUBE_TRACKS: SavedYouTubeTrack[] = [
  {
    id: 'yt-lTRiuFIWV54',
    videoId: 'lTRiuFIWV54',
    url: 'https://www.youtube.com/watch?v=lTRiuFIWV54',
    title: '1 A.M Study Session [lofi hip hop]',
    author: 'Lofi Girl',
    thumbnailUrl: 'https://i.ytimg.com/vi/lTRiuFIWV54/hqdefault.jpg',
  },
  {
    id: 'yt-n61ULEU7CO0',
    videoId: 'n61ULEU7CO0',
    url: 'https://www.youtube.com/watch?v=n61ULEU7CO0',
    title: 'Best of lofi hip hop — beats to relax/study to',
    author: 'Lofi Girl',
    thumbnailUrl: 'https://i.ytimg.com/vi/n61ULEU7CO0/hqdefault.jpg',
  },
];

export function parseYouTubeUrl(rawInput: string): ParsedYouTubeLink | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Accept bare 11-char video ID only if no spaces/slashes
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (candidate.startsWith('youtube.com/') || candidate.startsWith('www.youtube.com/') || candidate.startsWith('youtu.be/') || candidate.startsWith('music.youtube.com/')) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) return null;

  let videoId: string | null = null;
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = segments[0] ?? null;
  } else if (segments[0] === 'watch' || parsed.searchParams.has('v')) {
    videoId = parsed.searchParams.get('v');
  } else if (
    (segments[0] === 'live' || segments[0] === 'shorts' || segments[0] === 'embed') &&
    segments[1]
  ) {
    videoId = segments[1];
  }

  if (!videoId || !YOUTUBE_ID_RE.test(videoId)) return null;

  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

const ytMetaCache = new Map<string, { title: string; author: string }>();

export function clearYouTubeMetaCache(): void {
  ytMetaCache.clear();
}

export async function fetchYouTubeMeta(
  videoId: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ title: string; author: string } | null> {
  if (!YOUTUBE_ID_RE.test(videoId)) return null;
  const cached = ytMetaCache.get(videoId);
  if (cached) return cached;

  try {
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const res = await fetchImpl(
      `https://noembed.com/embed?url=${encodeURIComponent(watchUrl)}`,
      { method: 'GET' }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: unknown; author_name?: unknown };
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const author = typeof data.author_name === 'string' ? data.author_name.trim() : '';
    if (!title) return null;
    const result = { title, author: author || 'YouTube' };
    ytMetaCache.set(videoId, result);
    return result;
  } catch {
    return null;
  }
}

export function loadSavedYouTubeTracks(): SavedYouTubeTrack[] {
  if (typeof window === 'undefined') return DEFAULT_YOUTUBE_TRACKS;
  try {
    const raw = window.localStorage.getItem(YOUTUBE_STORAGE_KEY);
    if (!raw) return DEFAULT_YOUTUBE_TRACKS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_YOUTUBE_TRACKS;
    const valid = parsed.filter(
      (item): item is SavedYouTubeTrack =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SavedYouTubeTrack).id === 'string' &&
        typeof (item as SavedYouTubeTrack).videoId === 'string' &&
        YOUTUBE_ID_RE.test((item as SavedYouTubeTrack).videoId) &&
        typeof (item as SavedYouTubeTrack).title === 'string' &&
        typeof (item as SavedYouTubeTrack).url === 'string' &&
        typeof (item as SavedYouTubeTrack).thumbnailUrl === 'string'
    );
    return valid;
  } catch {
    return DEFAULT_YOUTUBE_TRACKS;
  }
}

export function saveYouTubeTracks(tracks: SavedYouTubeTrack[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(YOUTUBE_STORAGE_KEY, JSON.stringify(tracks.slice(0, 30)));
  } catch {
    // ignore storage errors
  }
}

export function loadSelectedYouTubeId(tracks: SavedYouTubeTrack[]): string | null {
  if (tracks.length === 0) return null;
  if (typeof window === 'undefined') return tracks[0]!.id;
  try {
    const saved = window.localStorage.getItem(YOUTUBE_SELECTED_KEY);
    if (saved && tracks.some((t) => t.id === saved)) return saved;
  } catch {
    // ignore
  }
  return tracks[0]!.id;
}

export function saveSelectedYouTubeId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) window.localStorage.setItem(YOUTUBE_SELECTED_KEY, id);
    else window.localStorage.removeItem(YOUTUBE_SELECTED_KEY);
  } catch {
    // ignore
  }
}

export function loadNowListeningTab(): NowListeningTab {
  if (typeof window === 'undefined') return 'capture';
  try {
    const saved = window.localStorage.getItem(LISTENING_TAB_KEY);
    if (saved === 'capture' || saved === 'local' || saved === 'youtube') return saved;
  } catch {
    // ignore
  }
  return 'capture';
}

export function saveNowListeningTab(tab: NowListeningTab): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LISTENING_TAB_KEY, tab);
  } catch {
    // ignore
  }
}

export function loadCaptureLabel(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(CAPTURE_LABEL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCaptureLabel(label: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = label.trim().slice(0, 80);
    if (clean) window.localStorage.setItem(CAPTURE_LABEL_KEY, clean);
    else window.localStorage.removeItem(CAPTURE_LABEL_KEY);
  } catch {
    // ignore
  }
}

/**
 * Cleans browser-provided MediaStreamTrack labels (which Chromium often masks as
 * "tab:1234", "window:5678", "screen:0:0", or "System Audio").
 */
export function cleanCaptureTrackLabel(rawLabel: string | null | undefined): string | null {
  if (!rawLabel) return null;
  const trimmed = rawLabel.trim();
  if (!trimmed) return null;
  if (/^(tab|window|screen|web-contents-media-stream):/i.test(trimmed)) return null;
  if (/^(system audio|tab audio|monitor|default)$/i.test(trimmed)) return null;
  return trimmed.slice(0, 80);
}

/**
 * Computes normalized 0..1 audio visualizer bars and RMS loudness from Web Audio FFT bins.
 */
export function computeAudioMeterLevels(
  freqData: Uint8Array,
  barCount = 12,
  audibleThreshold = 0.028
): AudioMeterSample {
  if (freqData.length === 0 || barCount <= 0) {
    return { rms: 0, bars: Array(Math.max(0, barCount)).fill(0), isAudible: false };
  }

  // Focus on musical range (skip DC bin 0 and ultra-high nyquist tail)
  const usableBins = Math.max(barCount, Math.floor(freqData.length * 0.72));
  const bars: number[] = [];
  let sumSq = 0;

  for (let b = 0; b < barCount; b++) {
    const startRatio = Math.pow(b / barCount, 1.35);
    const endRatio = Math.pow((b + 1) / barCount, 1.35);
    const startIdx = Math.max(1, Math.floor(startRatio * usableBins));
    const endIdx = Math.max(startIdx + 1, Math.min(freqData.length, Math.floor(endRatio * usableBins)));

    let peak = 0;
    let avg = 0;
    const count = endIdx - startIdx;
    for (let i = startIdx; i < endIdx; i++) {
      const norm = (freqData[i] ?? 0) / 255;
      avg += norm;
      if (norm > peak) peak = norm;
    }
    avg /= count;
    // Blend average and peak for lively yet smooth motion
    const level = Math.min(1, avg * 0.65 + peak * 0.35);
    bars.push(level);
    sumSq += level * level;
  }

  const rms = Math.sqrt(sumSq / barCount);
  return {
    rms,
    bars,
    isAudible: rms >= audibleThreshold,
  };
}
