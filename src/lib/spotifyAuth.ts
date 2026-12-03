/**
 * Read-only Spotify OAuth Authorization Code + PKCE client & Playback State reader.
 * - Scope strictly limited to `user-read-playback-state` (GET /v1/me/player only).
 * - Completely isolated from Tide / Supabase Auth (distinct `tide_sp_pkce_` state prefix).
 * - Tokens are stored ONLY in device-local localStorage under `tide_spotify_session_v1`,
 *   never logged, never synced to Cloud, and never included in Tide JSON backups.
 */

export const SPOTIFY_SCOPE = 'user-read-playback-state';
export const SPOTIFY_STATE_PREFIX = 'tide_sp_pkce_';

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_PLAYER_URL = 'https://api.spotify.com/v1/me/player';

const SESSION_STORAGE_KEY = 'tide_spotify_session_v1';
const PKCE_VERIFIER_KEY = 'tide_spotify_pkce_verifier_v1';
const PKCE_STATE_KEY = 'tide_spotify_pkce_state_v1';
const RETURN_TO_RELAX_KEY = 'tide_spotify_return_relax_v1';

export interface SpotifySession {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number; // epoch ms
}

export interface SpotifyNowPlayingTrack {
  title: string;
  artists: string;
  albumName: string;
  coverUrl: string | null;
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  deviceName: string | null;
  deviceType: string | null;
  externalUrl: string;
  fetchedAt: number;
}

export type SpotifyPlaybackResult =
  | { status: 'unconfigured' }
  | { status: 'disconnected' }
  | { status: 'idle'; fetchedAt: number }
  | { status: 'playing'; track: SpotifyNowPlayingTrack }
  | { status: 'paused'; track: SpotifyNowPlayingTrack }
  | { status: 'rate_limited'; retryAfterSec: number }
  | { status: 'offline' }
  | { status: 'expired' }
  | { status: 'error'; message: string };

interface PendingSpotifyCallback {
  code: string | null;
  state: string;
  error: string | null;
}

let pendingCallback: PendingSpotifyCallback | null = null;

export function getSpotifyClientId(): string {
  const raw = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined;
  return raw?.trim() ?? '';
}

export function isSpotifyOAuthConfigured(): boolean {
  return getSpotifyClientId().length >= 8;
}

export function getSpotifyRedirectUri(): string {
  const configured = (import.meta.env.VITE_SPOTIFY_REDIRECT_URI as string | undefined)?.trim();
  if (configured) return configured;
  if (typeof window === 'undefined') return 'http://127.0.0.1:5173/';
  return `${window.location.origin}/`;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateRandomString(byteLength = 48): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function createPkceChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function loadSpotifySession(): SpotifySession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SpotifySession>;
    if (typeof parsed.accessToken !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : null,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function saveSpotifySession(session: SpotifySession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

export function disconnectSpotify(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    window.sessionStorage.removeItem(PKCE_STATE_KEY);
    window.sessionStorage.removeItem(RETURN_TO_RELAX_KEY);
  } catch {
    // ignore
  }
  pendingCallback = null;
}

/**
 * MUST run synchronously before Supabase Auth initializes (top of src/main.tsx)
 * so Spotify's `?code=&state=tide_sp_pkce_...` callback is never mistaken for Google OAuth.
 */
export function captureSpotifyOAuthCallbackFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const url = new URL(window.location.href);
    const state = url.searchParams.get('state');
    if (!state || !state.startsWith(SPOTIFY_STATE_PREFIX)) {
      return false;
    }

    pendingCallback = {
      code: url.searchParams.get('code'),
      state,
      error: url.searchParams.get('error'),
    };

    // Strip OAuth query parameters immediately so URL stays clean & Supabase never inspects them
    url.searchParams.delete('code');
    url.searchParams.delete('state');
    url.searchParams.delete('error');
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', cleanUrl || '/');
    return true;
  } catch {
    return false;
  }
}

export function consumeReturnToRelaxSpotifyFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const flagged = window.sessionStorage.getItem(RETURN_TO_RELAX_KEY) === '1';
    if (flagged) window.sessionStorage.removeItem(RETURN_TO_RELAX_KEY);
    return flagged || pendingCallback !== null;
  } catch {
    return pendingCallback !== null;
  }
}

export async function startSpotifyPkceLogin(): Promise<void> {
  const clientId = getSpotifyClientId();
  if (!clientId) {
    throw new Error('Spotify Client ID chưa được cấu hình.');
  }

  const verifier = generateRandomString(48);
  const challenge = await createPkceChallenge(verifier);
  const state = `${SPOTIFY_STATE_PREFIX}${generateRandomString(16)}`;
  const redirectUri = getSpotifyRedirectUri();

  window.sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  window.sessionStorage.setItem(PKCE_STATE_KEY, state);
  window.sessionStorage.setItem(RETURN_TO_RELAX_KEY, '1');

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SPOTIFY_SCOPE,
    redirect_uri: redirectUri,
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });

  window.location.assign(`${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`);
}

export async function completePendingSpotifyOAuth(
  fetchImpl: typeof fetch = fetch
): Promise<{ status: 'none' | 'connected' | 'error'; message?: string }> {
  const cb = pendingCallback;
  if (!cb) return { status: 'none' };
  pendingCallback = null;

  const expectedState = window.sessionStorage.getItem(PKCE_STATE_KEY);
  const verifier = window.sessionStorage.getItem(PKCE_VERIFIER_KEY);
  window.sessionStorage.removeItem(PKCE_STATE_KEY);
  window.sessionStorage.removeItem(PKCE_VERIFIER_KEY);

  if (cb.error) {
    return { status: 'error', message: cb.error === 'access_denied' ? 'cancelled' : cb.error };
  }

  if (!cb.code || !verifier || !expectedState || cb.state !== expectedState) {
    return { status: 'error', message: 'invalid_state' };
  }

  const clientId = getSpotifyClientId();
  if (!clientId) {
    return { status: 'error', message: 'unconfigured' };
  }

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code: cb.code,
      redirect_uri: getSpotifyRedirectUri(),
      code_verifier: verifier,
    });

    const res = await fetchImpl(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!res.ok) {
      return { status: 'error', message: `token_${res.status}` };
    }

    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!data.access_token) {
      return { status: 'error', message: 'missing_token' };
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
    saveSpotifySession({
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresAt: Date.now() + expiresInSec * 1000,
    });

    return { status: 'connected' };
  } catch {
    return { status: 'error', message: 'network' };
  }
}

export async function refreshSpotifySession(
  session: SpotifySession,
  fetchImpl: typeof fetch = fetch
): Promise<SpotifySession | null> {
  const clientId = getSpotifyClientId();
  if (!clientId || !session.refreshToken) return null;

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
    });

    const res = await fetchImpl(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!res.ok) return null;

    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!data.access_token) return null;

    const next: SpotifySession = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? session.refreshToken,
      expiresAt: Date.now() + (typeof data.expires_in === 'number' ? data.expires_in : 3600) * 1000,
    };
    saveSpotifySession(next);
    return next;
  } catch {
    return null;
  }
}

interface RawSpotifyPlayerResponse {
  is_playing?: boolean;
  progress_ms?: number | null;
  device?: {
    name?: string;
    type?: string;
  } | null;
  item?: {
    name?: string;
    duration_ms?: number;
    external_urls?: { spotify?: string };
    artists?: { name?: string }[];
    album?: {
      name?: string;
      images?: { url?: string; width?: number }[];
    };
    show?: {
      name?: string;
      publisher?: string;
      images?: { url?: string; width?: number }[];
    };
    images?: { url?: string; width?: number }[];
  } | null;
}

export function parseSpotifyPlayerPayload(
  payload: RawSpotifyPlayerResponse,
  nowMs = Date.now()
): SpotifyPlaybackResult {
  const item = payload.item;
  if (!item || !item.name) {
    return { status: 'idle', fetchedAt: nowMs };
  }

  const artists =
    item.artists && item.artists.length > 0
      ? item.artists.map((a) => a.name).filter(Boolean).join(', ')
      : item.show?.publisher || item.show?.name || 'Spotify';

  const images = item.album?.images ?? item.images ?? item.show?.images ?? [];
  // Prefer a crisp medium thumbnail (~300px) if available, otherwise first image
  const sorted = [...images].filter((img) => typeof img.url === 'string');
  const preferred =
    sorted.find((img) => (img.width ?? 0) >= 160 && (img.width ?? 0) <= 400) ?? sorted[0];

  const isPlaying = Boolean(payload.is_playing);
  const track: SpotifyNowPlayingTrack = {
    title: item.name,
    artists,
    albumName: item.album?.name ?? item.show?.name ?? '',
    coverUrl: preferred?.url ?? null,
    isPlaying,
    progressMs: Math.max(0, payload.progress_ms ?? 0),
    durationMs: Math.max(0, item.duration_ms ?? 0),
    deviceName: payload.device?.name ?? null,
    deviceType: payload.device?.type ?? null,
    externalUrl: item.external_urls?.spotify ?? 'https://open.spotify.com/',
    fetchedAt: nowMs,
  };

  return isPlaying ? { status: 'playing', track } : { status: 'paused', track };
}

export function parseRetryAfterSeconds(headerVal: string | null): number {
  if (!headerVal) return 15;
  const parsed = Number.parseInt(headerVal.trim(), 10);
  if (Number.isFinite(parsed) && parsed > 0) return Math.min(parsed, 300);
  return 15;
}

/**
 * Strictly read-only fetch of GET /v1/me/player.
 * Handles 204 idle, 200 playing/paused, 401 refresh/expired, 429 Retry-After, and offline states.
 */
export async function fetchSpotifyPlaybackState(
  opts?: { fetchImpl?: typeof fetch; sessionOverride?: SpotifySession | null; configuredOverride?: boolean }
): Promise<SpotifyPlaybackResult> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const configured = opts?.configuredOverride ?? isSpotifyOAuthConfigured();
  if (!configured) return { status: 'unconfigured' };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline' };
  }

  let session = opts?.sessionOverride !== undefined ? opts.sessionOverride : loadSpotifySession();
  if (!session) return { status: 'disconnected' };

  // Proactively refresh if token expires within 60 seconds
  if (session.expiresAt - Date.now() < 60_000) {
    const refreshed = await refreshSpotifySession(session, fetchImpl);
    if (refreshed) {
      session = refreshed;
    } else if (Date.now() >= session.expiresAt) {
      disconnectSpotify();
      return { status: 'expired' };
    }
  }

  const doRequest = (token: string) =>
    fetchImpl(SPOTIFY_PLAYER_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

  try {
    let res = await doRequest(session.accessToken);

    if (res.status === 401) {
      const refreshed = await refreshSpotifySession(session, fetchImpl);
      if (refreshed) {
        res = await doRequest(refreshed.accessToken);
      } else {
        disconnectSpotify();
        return { status: 'expired' };
      }
    }

    if (res.status === 401) {
      disconnectSpotify();
      return { status: 'expired' };
    }

    if (res.status === 429) {
      const waitSec = parseRetryAfterSeconds(res.headers.get('Retry-After'));
      return { status: 'rate_limited', retryAfterSec: waitSec };
    }

    if (res.status === 204) {
      return { status: 'idle', fetchedAt: Date.now() };
    }

    if (!res.ok) {
      return { status: 'error', message: `HTTP ${res.status}` };
    }

    const payload = (await res.json()) as RawSpotifyPlayerResponse;
    return parseSpotifyPlayerPayload(payload);
  } catch {
    return { status: 'offline' };
  }
}
