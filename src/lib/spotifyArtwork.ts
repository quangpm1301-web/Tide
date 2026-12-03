/**
 * Lightweight, zero-auth artwork resolver for Spotify tracks, episodes, albums, and playlists
 * via Spotify's public CORS-enabled oEmbed endpoint (`https://open.spotify.com/oembed`).
 */

export interface SpotifyArtworkMeta {
  thumbnailUrl: string | null;
  title: string | null;
}

const artworkCache = new Map<string, SpotifyArtworkMeta>();

const ALLOWED_TYPES = new Set(['track', 'playlist', 'album', 'episode', 'show']);

/**
 * Converts a Spotify URI (`spotify:track:...`, `spotify:playlist:...`) or
 * `https://open.spotify.com/...` URL into a canonical open.spotify.com URL.
 */
export function spotifyUriToOpenUrl(uriOrUrl: string): string | null {
  const trimmed = uriOrUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('spotify:')) {
    const parts = trimmed.split(':');
    // Handles `spotify:track:<id>` and `spotify:user:<user>:playlist:<id>`
    if (parts.length === 3) {
      const type = parts[1];
      const id = parts[2];
      if (type && ALLOWED_TYPES.has(type) && id && /^[A-Za-z0-9]{10,40}$/.test(id)) {
        return `https://open.spotify.com/${type}/${id}`;
      }
    } else if (parts.length === 5 && parts[1] === 'user' && parts[3] === 'playlist') {
      const id = parts[4];
      if (id && /^[A-Za-z0-9]{10,40}$/.test(id)) {
        return `https://open.spotify.com/playlist/${id}`;
      }
    }
    return null;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'open.spotify.com') {
      return null;
    }
    const segments = url.pathname.split('/').filter(Boolean);
    const cleaned = segments[0]?.startsWith('intl-') ? segments.slice(1) : segments;
    const type = cleaned[0];
    const id = cleaned[1];
    if (type && ALLOWED_TYPES.has(type) && id && /^[A-Za-z0-9]{10,40}$/.test(id)) {
      return `https://open.spotify.com/${type}/${id}`;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchSpotifyOembedArtwork(
  uriOrUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<SpotifyArtworkMeta> {
  const openUrl = spotifyUriToOpenUrl(uriOrUrl);
  if (!openUrl) {
    return { thumbnailUrl: null, title: null };
  }

  const cached = artworkCache.get(openUrl);
  if (cached) return cached;

  try {
    const endpoint = `https://open.spotify.com/oembed?url=${encodeURIComponent(openUrl)}`;
    const res = await fetchImpl(endpoint, { method: 'GET' });
    if (!res.ok) {
      return { thumbnailUrl: null, title: null };
    }

    const data = (await res.json()) as {
      thumbnail_url?: unknown;
      title?: unknown;
    };

    const meta: SpotifyArtworkMeta = {
      thumbnailUrl:
        typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')
          ? data.thumbnail_url
          : null,
      title: typeof data.title === 'string' ? data.title : null,
    };

    artworkCache.set(openUrl, meta);
    return meta;
  } catch {
    return { thumbnailUrl: null, title: null };
  }
}

export function clearSpotifyArtworkCache(): void {
  artworkCache.clear();
}
