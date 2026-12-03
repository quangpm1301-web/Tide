import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { ensureWorkspaceDefaults, TideDatabase } from '../../db/dexie';
import { exportBackupJson } from '../backup';
import {
  createPkceChallenge,
  fetchSpotifyPlaybackState,
  parseRetryAfterSeconds,
  parseSpotifyPlayerPayload,
  SPOTIFY_SCOPE,
  SPOTIFY_STATE_PREFIX,
  type SpotifySession,
} from '../../lib/spotifyAuth';
import { loadPlaylistEntity, type SpotifyEmbedController } from '../../lib/spotifyIframe';
import {
  clearSpotifyArtworkCache,
  fetchSpotifyOembedArtwork,
  spotifyUriToOpenUrl,
} from '../../lib/spotifyArtwork';
import {
  normalizeAngle,
  shortestAngleDelta,
  stepVinylPhysics,
  VINYL_AUTO_SPIN_DEG_PER_SEC,
} from '../../lib/vinylPhysics';
import { parseSpotifyPlaylistUrl } from '../../lib/spotifyPlaylists';

describe('Spotify Playlist URL parsing & validation', () => {
  it('accepts valid HTTPS open.spotify.com playlist links in standard, intl, and user formats', () => {
    const standard = parseSpotifyPlaylistUrl(
      'https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO?si=abc123'
    );
    expect(standard).toEqual({
      playlistId: '37i9dQZF1DX4sWSpwq3LiO',
      uri: 'spotify:playlist:37i9dQZF1DX4sWSpwq3LiO',
      url: 'https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO',
    });

    const intl = parseSpotifyPlaylistUrl(
      'https://open.spotify.com/intl-vi/playlist/37i9dQZF1DWZeKCadgRdKQ?si=xyz'
    );
    expect(intl?.playlistId).toBe('37i9dQZF1DWZeKCadgRdKQ');
    expect(intl?.uri).toBe('spotify:playlist:37i9dQZF1DWZeKCadgRdKQ');

    const legacyUser = parseSpotifyPlaylistUrl(
      'https://open.spotify.com/user/spotify/playlist/37i9dQZF1DX4sWSpwq3LiO'
    );
    expect(legacyUser?.playlistId).toBe('37i9dQZF1DX4sWSpwq3LiO');
  });

  it('rejects HTTP links, wrong domains, non-playlist resources, and malformed IDs', () => {
    expect(parseSpotifyPlaylistUrl('http://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO')).toBeNull();
    expect(parseSpotifyPlaylistUrl('https://evil.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO')).toBeNull();
    expect(parseSpotifyPlaylistUrl('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT')).toBeNull();
    expect(parseSpotifyPlaylistUrl('https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3')).toBeNull();
    expect(parseSpotifyPlaylistUrl('https://open.spotify.com/playlist/short')).toBeNull();
    expect(parseSpotifyPlaylistUrl('not a url')).toBeNull();
  });
});

describe('Spotify iFrame controller entity switching', () => {
  it('calls loadEntity() when available and falls back to loadUri()', () => {
    const loadEntity = vi.fn();
    const loadUri = vi.fn();
    const ctrl: SpotifyEmbedController = {
      loadEntity,
      loadUri,
      play: vi.fn(),
      pause: vi.fn(),
      togglePlay: vi.fn(),
      addListener: vi.fn(),
    };
    loadPlaylistEntity(ctrl, 'spotify:playlist:37i9dQZF1DWZeKCadgRdKQ');
    expect(loadEntity).toHaveBeenCalledWith('spotify:playlist:37i9dQZF1DWZeKCadgRdKQ');
    expect(loadUri).not.toHaveBeenCalled();

    const fallbackCtrl: SpotifyEmbedController = {
      loadUri,
      play: vi.fn(),
      pause: vi.fn(),
      togglePlay: vi.fn(),
      addListener: vi.fn(),
    };
    loadPlaylistEntity(fallbackCtrl, 'spotify:playlist:37i9dQZF1DX4sWSpwq3LiO');
    expect(loadUri).toHaveBeenCalledWith('spotify:playlist:37i9dQZF1DX4sWSpwq3LiO');
  });
});

describe('Spotify PKCE OAuth & Read-Only Playback State', () => {
  it('enforces minimal read-only scope, isolated state prefix, and RFC 7636 S256 PKCE challenge', async () => {
    expect(SPOTIFY_SCOPE).toBe('user-read-playback-state');
    expect(SPOTIFY_STATE_PREFIX).toBe('tide_sp_pkce_');

    // RFC 7636 Appendix B test vector
    const challenge = await createPkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(challenge).not.toMatch(/[+/=]/);
  });

  it('parses Retry-After safely and maps Spotify playback payloads accurately', () => {
    expect(parseRetryAfterSeconds('42')).toBe(42);
    expect(parseRetryAfterSeconds('999')).toBe(300);
    expect(parseRetryAfterSeconds(null)).toBe(15);

    const parsed = parseSpotifyPlayerPayload(
      {
        is_playing: true,
        progress_ms: 45_000,
        device: { name: 'iPhone 16', type: 'Smartphone' },
        item: {
          name: 'River Flows in You',
          duration_ms: 190_000,
          artists: [{ name: 'Yiruma' }],
          album: {
            name: 'First Love',
            images: [
              { url: 'https://i.scdn.co/image/large', width: 640 },
              { url: 'https://i.scdn.co/image/med', width: 300 },
            ],
          },
          external_urls: { spotify: 'https://open.spotify.com/track/xyz' },
        },
      },
      1_700_000_000_000
    );

    expect(parsed.status).toBe('playing');
    if (parsed.status === 'playing') {
      expect(parsed.track.title).toBe('River Flows in You');
      expect(parsed.track.artists).toBe('Yiruma');
      expect(parsed.track.coverUrl).toBe('https://i.scdn.co/image/med');
      expect(parsed.track.deviceName).toBe('iPhone 16');
      expect(parsed.track.progressMs).toBe(45_000);
      expect(parsed.track.durationMs).toBe(190_000);
    }

    const empty = parseSpotifyPlayerPayload({ is_playing: false, item: null });
    expect(empty.status).toBe('idle');
  });

  it('handles unconfigured, disconnected, 204 idle, 200 playing, 429 Retry-After, 401 expired, and offline via GET only', async () => {
    const validSession: SpotifySession = {
      accessToken: 'fake-access-token',
      refreshToken: null,
      expiresAt: Date.now() + 3_600_000,
    };

    expect(await fetchSpotifyPlaybackState({ configuredOverride: false })).toEqual({
      status: 'unconfigured',
    });

    expect(
      await fetchSpotifyPlaybackState({ configuredOverride: true, sessionOverride: null })
    ).toEqual({ status: 'disconnected' });

    // 204 No Content -> idle
    const mock204 = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const res204 = await fetchSpotifyPlaybackState({
      configuredOverride: true,
      sessionOverride: validSession,
      fetchImpl: mock204,
    });
    expect(res204.status).toBe('idle');
    expect(mock204).toHaveBeenCalledTimes(1);
    expect(mock204.mock.calls[0]?.[0]).toBe('https://api.spotify.com/v1/me/player');
    expect(mock204.mock.calls[0]?.[1]?.method).toBe('GET');

    // 200 OK -> paused
    const mock200 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          is_playing: false,
          progress_ms: 12000,
          device: { name: 'MacBook Air', type: 'Computer' },
          item: {
            name: 'Clair de Lune',
            duration_ms: 300000,
            artists: [{ name: 'Claude Debussy' }],
            external_urls: { spotify: 'https://open.spotify.com/track/abc' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const res200 = await fetchSpotifyPlaybackState({
      configuredOverride: true,
      sessionOverride: validSession,
      fetchImpl: mock200,
    });
    expect(res200.status).toBe('paused');

    // 429 Rate Limit -> respects Retry-After
    const mock429 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 429, headers: { 'Retry-After': '27' } })
    );
    const res429 = await fetchSpotifyPlaybackState({
      configuredOverride: true,
      sessionOverride: validSession,
      fetchImpl: mock429,
    });
    expect(res429).toEqual({ status: 'rate_limited', retryAfterSec: 27 });

    // 401 Unauthorized -> expired
    const mock401 = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }));
    const res401 = await fetchSpotifyPlaybackState({
      configuredOverride: true,
      sessionOverride: validSession,
      fetchImpl: mock401,
    });
    expect(res401).toEqual({ status: 'expired' });

    // Network failure -> offline
    const mockOffline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const resOffline = await fetchSpotifyPlaybackState({
      configuredOverride: true,
      sessionOverride: validSession,
      fetchImpl: mockOffline,
    });
    expect(resOffline).toEqual({ status: 'offline' });
  });

  it('never leaks Spotify tokens into Tide JSON backup exports', async () => {
    const db = new TideDatabase(`spotify_backup_check_${Math.random().toString(36).slice(2)}`);
    try {
      await ensureWorkspaceDefaults(db);
      const json = await exportBackupJson(db);
      expect(json).not.toContain('tide_spotify_session_v1');
      expect(json).not.toContain('accessToken');
      expect(json).not.toContain('refreshToken');
    } finally {
      db.close();
      await db.delete();
    }
  });
});

describe('Spotify Vinyl Artwork oEmbed Resolver', () => {
  it('converts Spotify track/playlist URIs and URLs safely', () => {
    expect(spotifyUriToOpenUrl('spotify:track:4cOdK2wGLETKBW3PvgPWqT')).toBe(
      'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'
    );
    expect(spotifyUriToOpenUrl('spotify:playlist:37i9dQZF1DX4sWSpwq3LiO')).toBe(
      'https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO'
    );
    expect(
      spotifyUriToOpenUrl('https://open.spotify.com/intl-vi/track/4cOdK2wGLETKBW3PvgPWqT?si=1')
    ).toBe('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');
    expect(spotifyUriToOpenUrl('http://evil.example/track/1234567890123')).toBeNull();
  });

  it('fetches and caches thumbnail_url from Spotify oEmbed', async () => {
    clearSpotifyArtworkCache();
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          title: 'Peaceful Piano',
          thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/image/sample-cover',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const first = await fetchSpotifyOembedArtwork('spotify:playlist:37i9dQZF1DX4sWSpwq3LiO', mockFetch);
    const second = await fetchSpotifyOembedArtwork('spotify:playlist:37i9dQZF1DX4sWSpwq3LiO', mockFetch);

    expect(first).toEqual({
      thumbnailUrl: 'https://image-cdn-ak.spotifycdn.com/image/sample-cover',
      title: 'Peaceful Piano',
    });
    expect(second).toEqual(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('Interactive Vinyl Physics (0°/360° wrapping, inertia, reduced-motion)', () => {
  it('computes shortest signed delta across the 0°/360° and -180°/+180° seam without jumping', () => {
    expect(shortestAngleDelta(355, 5)).toBe(10);
    expect(shortestAngleDelta(5, 355)).toBe(-10);
    expect(shortestAngleDelta(175, -175)).toBe(10);
    expect(shortestAngleDelta(-175, 175)).toBe(-10);
    expect(normalizeAngle(-15)).toBe(345);
    expect(normalizeAngle(375)).toBe(15);
  });

  it('blends flick inertia smoothly back into steady clockwise auto-spin when playing', () => {
    let state = { angle: 120, velocity: 260 };
    for (let i = 0; i < 120; i++) {
      const next = stepVinylPhysics({
        angle: state.angle,
        velocity: state.velocity,
        dtSec: 1 / 60,
        isPlaying: true,
        reducedMotion: false,
      });
      expect(next.shouldContinue).toBe(true);
      state = { angle: next.angle, velocity: next.velocity };
    }
    expect(state.velocity).toBeCloseTo(VINYL_AUTO_SPIN_DEG_PER_SEC, 0);
  });

  it('decelerates flick inertia cleanly to a full stop and halts rAF when paused', () => {
    let angle = 45;
    let velocity = 180;
    let shouldContinue = true;
    let frames = 0;

    while (shouldContinue && frames < 300) {
      const next = stepVinylPhysics({
        angle,
        velocity,
        dtSec: 1 / 60,
        isPlaying: false,
        reducedMotion: false,
      });
      angle = next.angle;
      velocity = next.velocity;
      shouldContinue = next.shouldContinue;
      frames++;
    }

    expect(shouldContinue).toBe(false);
    expect(velocity).toBe(0);
    expect(frames).toBeGreaterThan(20);
    expect(frames).toBeLessThan(200);
  });

  it('disables auto-spin and inertia under reduced motion while preserving current angle', () => {
    const res = stepVinylPhysics({
      angle: 137.5,
      velocity: 300,
      dtSec: 1 / 60,
      isPlaying: true,
      reducedMotion: true,
    });
    expect(res.angle).toBe(137.5);
    expect(res.velocity).toBe(0);
    expect(res.shouldContinue).toBe(false);
  });
});
