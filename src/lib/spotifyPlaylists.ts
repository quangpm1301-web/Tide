export interface ParsedSpotifyPlaylist {
  playlistId: string;
  uri: string;
  url: string;
}

export interface SavedSpotifyPlaylist {
  id: string;
  playlistId: string;
  uri: string;
  url: string;
  name: string;
  createdAt: string;
}

export type SpotifyPlayerMode = 'playlist' | 'now-playing';

const PLAYLISTS_STORAGE_KEY = 'tide_spotify_playlists_v1';
const SELECTED_ID_STORAGE_KEY = 'tide_spotify_selected_playlist_v1';
const MODE_STORAGE_KEY = 'tide_spotify_mode_v1';

const PLAYLIST_ID_RE = /^[A-Za-z0-9]{16,32}$/;

export const DEFAULT_STARTER_PLAYLISTS: SavedSpotifyPlaylist[] = [
  {
    id: 'starter-peaceful-piano',
    playlistId: '37i9dQZF1DX4sWSpwq3LiO',
    uri: 'spotify:playlist:37i9dQZF1DX4sWSpwq3LiO',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO',
    name: 'Peaceful Piano',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-deep-focus',
    playlistId: '37i9dQZF1DWZeKCadgRdKQ',
    uri: 'spotify:playlist:37i9dQZF1DWZeKCadgRdKQ',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ',
    name: 'Deep Focus',
    createdAt: '2026-01-01T00:00:01.000Z',
  },
];

/**
 * Strictly validates an HTTPS playlist link on open.spotify.com
 * (supports localized paths like /intl-vi/playlist/<id> and legacy /user/<name>/playlist/<id>).
 */
export function parseSpotifyPlaylistUrl(rawInput: string): ParsedSpotifyPlaylist | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname.toLowerCase() !== 'open.spotify.com') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  const playlistIdx = segments.findIndex((seg) => seg === 'playlist');
  if (playlistIdx === -1) return null;

  // Allow /playlist/<id>, /intl-xx/playlist/<id>, /user/<uId>/playlist/<id>
  if (playlistIdx === 1 && !segments[0]?.startsWith('intl-')) return null;
  if (playlistIdx === 2 && segments[0] !== 'user') return null;
  if (playlistIdx > 2) return null;

  const playlistId = segments[playlistIdx + 1];
  if (!playlistId || !PLAYLIST_ID_RE.test(playlistId)) return null;

  return {
    playlistId,
    uri: `spotify:playlist:${playlistId}`,
    url: `https://open.spotify.com/playlist/${playlistId}`,
  };
}

export function loadSavedSpotifyPlaylists(): SavedSpotifyPlaylist[] {
  if (typeof window === 'undefined') return [...DEFAULT_STARTER_PLAYLISTS];
  try {
    const raw = window.localStorage.getItem(PLAYLISTS_STORAGE_KEY);
    if (raw === null) return [...DEFAULT_STARTER_PLAYLISTS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_STARTER_PLAYLISTS];
    return parsed.filter(
      (item): item is SavedSpotifyPlaylist =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as SavedSpotifyPlaylist).id === 'string' &&
            typeof (item as SavedSpotifyPlaylist).playlistId === 'string' &&
            typeof (item as SavedSpotifyPlaylist).uri === 'string' &&
            typeof (item as SavedSpotifyPlaylist).url === 'string' &&
            typeof (item as SavedSpotifyPlaylist).name === 'string'
        )
    );
  } catch {
    return [...DEFAULT_STARTER_PLAYLISTS];
  }
}

export function saveSpotifyPlaylists(playlists: SavedSpotifyPlaylist[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(playlists));
  } catch {
    // ignore quota errors
  }
}

export function loadSelectedPlaylistId(playlists: SavedSpotifyPlaylist[]): string | null {
  if (typeof window === 'undefined') return playlists[0]?.id ?? null;
  try {
    const saved = window.localStorage.getItem(SELECTED_ID_STORAGE_KEY);
    if (saved && playlists.some((p) => p.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return playlists[0]?.id ?? null;
}

export function saveSelectedPlaylistId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) window.localStorage.setItem(SELECTED_ID_STORAGE_KEY, id);
    else window.localStorage.removeItem(SELECTED_ID_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function loadSpotifyPlayerMode(): SpotifyPlayerMode {
  if (typeof window === 'undefined') return 'playlist';
  try {
    const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (saved === 'now-playing' || saved === 'playlist') return saved;
  } catch {
    // ignore
  }
  return 'playlist';
}

export function saveSpotifyPlayerMode(mode: SpotifyPlayerMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}
