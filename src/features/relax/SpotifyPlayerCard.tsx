import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  ExternalLink,
  Headphones,
  ListMusic,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { handleTabListKeyDown } from '../../lib/a11y';
import { useI18n } from '../../lib/i18n';
import {
  completePendingSpotifyOAuth,
  disconnectSpotify,
  fetchSpotifyPlaybackState,
  isSpotifyOAuthConfigured,
  loadSpotifySession,
  startSpotifyPkceLogin,
  type SpotifyPlaybackResult,
} from '../../lib/spotifyAuth';
import {
  loadPlaylistEntity,
  loadSpotifyIframeApi,
  type SpotifyEmbedController,
} from '../../lib/spotifyIframe';
import { fetchSpotifyOembedArtwork } from '../../lib/spotifyArtwork';
import { SpinningVinyl } from './SpinningVinyl';
import {
  loadSavedSpotifyPlaylists,
  loadSelectedPlaylistId,
  loadSpotifyPlayerMode,
  parseSpotifyPlaylistUrl,
  saveSelectedPlaylistId,
  saveSpotifyPlayerMode,
  saveSpotifyPlaylists,
  type SavedSpotifyPlaylist,
  type SpotifyPlayerMode,
} from '../../lib/spotifyPlaylists';

const MODES: readonly SpotifyPlayerMode[] = ['playlist', 'now-playing'];
const POLL_INTERVAL_MS = 12_000;

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function RhythmBars({ active }: { active: boolean }) {
  return (
    <span className="inline-flex items-end gap-[2.5px] h-3.5 shrink-0" aria-hidden="true">
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-3 tide-eq-bar' : 'h-1.5 opacity-45'}`}
        style={active ? { animationDelay: '0ms' } : undefined}
      />
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-3.5 tide-eq-bar' : 'h-2 opacity-45'}`}
        style={active ? { animationDelay: '180ms' } : undefined}
      />
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-2.5 tide-eq-bar' : 'h-1 opacity-45'}`}
        style={active ? { animationDelay: '320ms' } : undefined}
      />
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-3 tide-eq-bar' : 'h-1.5 opacity-45'}`}
        style={active ? { animationDelay: '460ms' } : undefined}
      />
    </span>
  );
}

interface SpotifyPlayerCardProps {
  leaving: boolean;
  initialOpenNowPlaying?: boolean;
  defaultDockClearance?: number;
  useCustomPosition?: boolean;
  maxCardHeight?: number;
  topHandle?: ReactNode;
  onExpandedChange?: (expanded: boolean) => void;
}

export function SpotifyPlayerCard({
  leaving,
  initialOpenNowPlaying = false,
  defaultDockClearance = 0,
  useCustomPosition = false,
  maxCardHeight,
  topHandle,
  onExpandedChange,
}: SpotifyPlayerCardProps) {
  const { pick } = useI18n();

  const [expanded, setExpanded] = useState(initialOpenNowPlaying);
  const [mode, setMode] = useState<SpotifyPlayerMode>(() =>
    initialOpenNowPlaying ? 'now-playing' : loadSpotifyPlayerMode()
  );

  useEffect(() => {
    onExpandedChange?.(expanded);
  }, [expanded, onExpandedChange]);

  // Mode 1: Saved Playlists & Single Persistent EmbedController
  const [playlists, setPlaylists] = useState<SavedSpotifyPlaylist[]>(() => loadSavedSpotifyPlaylists());
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(() =>
    loadSelectedPlaylistId(loadSavedSpotifyPlaylists())
  );
  const [playlistUrlInput, setPlaylistUrlInput] = useState('');
  const [playlistNameInput, setPlaylistNameInput] = useState('');
  const [playlistFormOpen, setPlaylistFormOpen] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);

  const [embedStatus, setEmbedStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [embedRetryNonce, setEmbedRetryNonce] = useState(0);
  const [embedPlaying, setEmbedPlaying] = useState(false);
  const [playlistActivated, setPlaylistActivated] = useState(false);
  const [activeTrackUri, setActiveTrackUri] = useState<string | null>(null);
  const [playlistArtworkUrl, setPlaylistArtworkUrl] = useState<string | null>(null);
  const [trackArtworkUrl, setTrackArtworkUrl] = useState<string | null>(null);
  const [embedArtworkTitle, setEmbedArtworkTitle] = useState<string | null>(null);
  const embedHostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<SpotifyEmbedController | null>(null);
  const embedReadyRef = useRef(false);
  const embedPlayingRef = useRef(false);
  const loadedUriRef = useRef<string | null>(null);
  const pendingUriRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const readyFallbackTimerRef = useRef<number | null>(null);

  // Mode 2: Spotify Now Playing (Read-Only PKCE)
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const [playback, setPlayback] = useState<SpotifyPlaybackResult>(() => {
    if (!isSpotifyOAuthConfigured()) return { status: 'unconfigured' };
    return loadSpotifySession() ? { status: 'idle', fetchedAt: Date.now() } : { status: 'disconnected' };
  });
  const [refreshingNowPlaying, setRefreshingNowPlaying] = useState(false);
  const [liveProgressMs, setLiveProgressMs] = useState(0);
  const retryBlockedUntilRef = useRef<number>(0);

  const selectedPlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null;
  const hasSelectedPlaylist = Boolean(selectedPlaylist);
  const selectedPlaylistUriRef = useRef<string | null>(selectedPlaylist?.uri ?? null);
  selectedPlaylistUriRef.current = selectedPlaylist?.uri ?? null;

  // Persist mode selection
  const handleSelectMode = (nextMode: SpotifyPlayerMode) => {
    if (nextMode === mode) return;
    // Pause Tide Embed immediately when switching from Playlist to Now Playing (only if actually playing)
    if (mode === 'playlist' && nextMode === 'now-playing') {
      if (embedReadyRef.current && embedPlayingRef.current) {
        try {
          controllerRef.current?.pause();
        } catch {
          // ignore if controller not ready
        }
      }
      embedPlayingRef.current = false;
      setEmbedPlaying(false);
    }
    setMode(nextMode);
    saveSpotifyPlayerMode(nextMode);
  };

  // Pause Tide Embed cleanly whenever leaving Relax
  useEffect(() => {
    if (!leaving) return;
    if (embedReadyRef.current && embedPlayingRef.current) {
      try {
        controllerRef.current?.pause();
      } catch {
        // ignore
      }
    }
    embedPlayingRef.current = false;
    setEmbedPlaying(false);
  }, [leaving]);

  // Activate Spotify iFrame API lazily ONLY once the user actually opens Playlist mode
  useEffect(() => {
    if (expanded && mode === 'playlist') {
      setPlaylistActivated(true);
    }
  }, [expanded, mode]);

  // Lazily initialize a SINGLE Spotify EmbedController ONLY when Playlist mode is opened
  useEffect(() => {
    if (!playlistActivated || mode !== 'playlist' || !hasSelectedPlaylist) return;
    if (controllerRef.current) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setEmbedStatus('error');
      return;
    }

    let cancelled = false;
    setEmbedStatus('loading');

    void loadSpotifyIframeApi()
      .then((api) => {
        const targetUri = selectedPlaylistUriRef.current;
        if (cancelled || !mountedRef.current || !embedHostRef.current || controllerRef.current || !targetUri) return;
        loadedUriRef.current = targetUri;

        // Pass an imperative child slot so Spotify's replaceChild(iframe, slot) stays isolated from React reconciliation
        const slot = document.createElement('div');
        embedHostRef.current.replaceChildren(slot);

        api.createController(
          slot,
          {
            uri: targetUri,
            width: '100%',
            height: 152,
          },
          (controller) => {
            if (!mountedRef.current || controllerRef.current) {
              try {
                controller.destroy?.();
              } catch {
                // ignore
              }
              return;
            }
            controllerRef.current = controller;

            const markReady = () => {
              if (!mountedRef.current || embedReadyRef.current) return;
              embedReadyRef.current = true;
              if (readyFallbackTimerRef.current !== null) {
                window.clearTimeout(readyFallbackTimerRef.current);
                readyFallbackTimerRef.current = null;
              }
              setEmbedStatus('ready');
              const desiredUri = pendingUriRef.current ?? selectedPlaylistUriRef.current;
              if (desiredUri && desiredUri !== loadedUriRef.current) {
                pendingUriRef.current = null;
                loadedUriRef.current = desiredUri;
                try {
                  loadPlaylistEntity(controller, desiredUri);
                } catch {
                  setEmbedStatus('error');
                }
              }
            };

            controller.addListener('ready', markReady);
            // Safe fallback if a Spotify Embed build omits the ready event
            if (readyFallbackTimerRef.current !== null) {
              window.clearTimeout(readyFallbackTimerRef.current);
            }
            readyFallbackTimerRef.current = window.setTimeout(markReady, 5000);

            controller.addListener('playback_update', (evt) => {
              if (!mountedRef.current || !evt?.data) return;
              const nowPlaying = !evt.data.isPaused;
              if (nowPlaying || (evt.data.duration ?? 0) > 0) {
                markReady();
              }
              embedPlayingRef.current = nowPlaying;
              setEmbedPlaying(nowPlaying);
              if (evt.data.playingURI) {
                setActiveTrackUri(evt.data.playingURI);
              }
            });

            controller.addListener('playback_started', (evt) => {
              if (!mountedRef.current || !evt?.data) return;
              markReady();
              embedPlayingRef.current = true;
              setEmbedPlaying(true);
              if (evt.data.playingURI) {
                setActiveTrackUri(evt.data.playingURI);
              }
            });
          }
        );
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) setEmbedStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [playlistActivated, mode, hasSelectedPlaylist, embedRetryNonce]);

  // Switch playlist using loadEntity() on the SAME controller (never auto-plays!)
  useEffect(() => {
    setActiveTrackUri(null);
    setTrackArtworkUrl(null);
    const ctrl = controllerRef.current;
    if (!ctrl || !selectedPlaylist) return;
    if (loadedUriRef.current === selectedPlaylist.uri) return;

    setEmbedPlaying(false);
    if (!embedReadyRef.current) {
      pendingUriRef.current = selectedPlaylist.uri;
      return;
    }

    loadedUriRef.current = selectedPlaylist.uri;
    pendingUriRef.current = null;
    try {
      loadPlaylistEntity(ctrl, selectedPlaylist.uri);
    } catch {
      setEmbedStatus('error');
    }
  }, [selectedPlaylist?.uri]);

  // Resolve playlist fallback artwork via public Spotify oEmbed when expanded in Playlist mode
  useEffect(() => {
    const uri = selectedPlaylist?.uri;
    if (!expanded || mode !== 'playlist' || !uri) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    let cancelled = false;
    void fetchSpotifyOembedArtwork(uri).then((meta) => {
      if (cancelled) return;
      setPlaylistArtworkUrl(meta.thumbnailUrl);
      if (meta.title && !activeTrackUri) {
        setEmbedArtworkTitle(meta.title);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [expanded, mode, selectedPlaylist?.uri, activeTrackUri]);

  // Resolve currently playing track artwork (falls back to playlistArtworkUrl if unavailable)
  useEffect(() => {
    if (!expanded || mode !== 'playlist' || !activeTrackUri) return;
    if (activeTrackUri === selectedPlaylist?.uri) {
      setTrackArtworkUrl(null);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    let cancelled = false;
    void fetchSpotifyOembedArtwork(activeTrackUri).then((meta) => {
      if (cancelled) return;
      setTrackArtworkUrl(meta.thumbnailUrl);
      if (meta.title) {
        setEmbedArtworkTitle(meta.title);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [expanded, mode, activeTrackUri, selectedPlaylist?.uri]);

  // Clean up controller ONLY when leaving Relax completely (unmount)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (readyFallbackTimerRef.current !== null) {
        window.clearTimeout(readyFallbackTimerRef.current);
        readyFallbackTimerRef.current = null;
      }
      try {
        if (embedReadyRef.current && embedPlayingRef.current) {
          controllerRef.current?.pause();
        }
        controllerRef.current?.destroy?.();
      } catch {
        // ignore
      }
      controllerRef.current = null;
      embedReadyRef.current = false;
      embedPlayingRef.current = false;
      loadedUriRef.current = null;
      pendingUriRef.current = null;
    };
  }, []);

  const handleToggleEmbedPlay = () => {
    const ctrl = controllerRef.current;
    if (!ctrl || !embedReadyRef.current) {
      setPlaylistActivated(true);
      setExpanded(true);
      return;
    }
    try {
      ctrl.togglePlay();
    } catch {
      setEmbedStatus('error');
    }
  };

  const handleAddPlaylist = () => {
    setPlaylistError(null);
    const parsed = parseSpotifyPlaylistUrl(playlistUrlInput);
    if (!parsed) {
      setPlaylistError(
        pick(
          'Vui lòng dán link playlist HTTPS hợp lệ trên open.spotify.com.',
          'Please paste a valid HTTPS playlist link on open.spotify.com.'
        )
      );
      return;
    }

    const existing = playlists.find((p) => p.playlistId === parsed.playlistId);
    if (existing) {
      setSelectedPlaylistId(existing.id);
      saveSelectedPlaylistId(existing.id);
      setPlaylistUrlInput('');
      setPlaylistNameInput('');
      setPlaylistFormOpen(false);
      return;
    }

    const cleanName =
      playlistNameInput.trim() ||
      pick(`Playlist ${playlists.length + 1}`, `Playlist ${playlists.length + 1}`);
    const created: SavedSpotifyPlaylist = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      playlistId: parsed.playlistId,
      uri: parsed.uri,
      url: parsed.url,
      name: cleanName,
      createdAt: new Date().toISOString(),
    };

    const next = [created, ...playlists];
    setPlaylists(next);
    saveSpotifyPlaylists(next);
    setSelectedPlaylistId(created.id);
    saveSelectedPlaylistId(created.id);
    setPlaylistUrlInput('');
    setPlaylistNameInput('');
    setPlaylistFormOpen(false);
  };

  const handleSelectPlaylist = (pl: SavedSpotifyPlaylist) => {
    setSelectedPlaylistId(pl.id);
    saveSelectedPlaylistId(pl.id);
  };

  const handleDeletePlaylist = (pl: SavedSpotifyPlaylist) => {
    const next = playlists.filter((item) => item.id !== pl.id);
    setPlaylists(next);
    saveSpotifyPlaylists(next);
    if (selectedPlaylistId === pl.id) {
      const fallbackId = next[0]?.id ?? null;
      setSelectedPlaylistId(fallbackId);
      saveSelectedPlaylistId(fallbackId);
      if (!fallbackId) {
        try {
          controllerRef.current?.pause();
        } catch {
          // ignore
        }
        embedPlayingRef.current = false;
        setEmbedPlaying(false);
        setActiveTrackUri(null);
        setPlaylistArtworkUrl(null);
        setTrackArtworkUrl(null);
        setEmbedArtworkTitle(null);
      }
    }
  };

  // --- Mode 2: Spotify Now Playing (Read-Only) ---
  const pollNowPlaying = useCallback(async (force = false) => {
    if (!isSpotifyOAuthConfigured()) {
      setPlayback({ status: 'unconfigured' });
      return;
    }
    if (!loadSpotifySession()) {
      setPlayback({ status: 'disconnected' });
      return;
    }
    if (!force && Date.now() < retryBlockedUntilRef.current) {
      return;
    }

    setRefreshingNowPlaying(true);
    const result = await fetchSpotifyPlaybackState();
    setRefreshingNowPlaying(false);

    if (result.status === 'rate_limited') {
      retryBlockedUntilRef.current = Date.now() + result.retryAfterSec * 1000;
    }
    if (result.status === 'playing' || result.status === 'paused') {
      setLiveProgressMs(result.track.progressMs);
    }
    setPlayback(result);
  }, []);

  // Complete any pending Spotify OAuth PKCE callback on mount
  useEffect(() => {
    let active = true;
    void completePendingSpotifyOAuth().then((res) => {
      if (!active) return;
      if (res.status === 'connected') {
        setMode('now-playing');
        saveSpotifyPlayerMode('now-playing');
        setExpanded(true);
        setOauthNotice(null);
        void pollNowPlaying(true);
      } else if (res.status === 'error') {
        setMode('now-playing');
        setExpanded(true);
        setOauthNotice(
          res.message === 'cancelled'
            ? pick('Bạn đã hủy kết nối Spotify.', 'Spotify connection was cancelled.')
            : pick('Không thể hoàn tất kết nối Spotify. Hãy thử kết nối lại.', 'Could not complete Spotify login. Please try again.')
        );
      }
    });
    return () => {
      active = false;
    };
  }, [pollNowPlaying]);

  // Refresh on mode switch, card reopen, tab focus, visibilitychange, and gentle 12s interval
  useEffect(() => {
    if (mode !== 'now-playing') return;
    void pollNowPlaying(false);

    const onFocus = () => {
      if (!document.hidden) void pollNowPlaying(false);
    };
    const onVisibility = () => {
      if (!document.hidden) void pollNowPlaying(false);
    };
    const onOnline = () => void pollNowPlaying(true);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        void pollNowPlaying(false);
      }
    }, POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.clearInterval(intervalId);
    };
  }, [mode, expanded, pollNowPlaying]);

  // Smoothly tick local progress readout while Spotify reports playing
  useEffect(() => {
    if (playback.status !== 'playing') return;
    const duration = playback.track.durationMs;
    const timer = window.setInterval(() => {
      setLiveProgressMs((prev) => Math.min(duration, prev + 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playback]);

  const handleConnectSpotify = async () => {
    setOauthNotice(null);
    try {
      await startSpotifyPkceLogin();
    } catch {
      setOauthNotice(
        pick(
          'Chưa cấu hình VITE_SPOTIFY_CLIENT_ID cho ứng dụng.',
          'VITE_SPOTIFY_CLIENT_ID is not configured yet.'
        )
      );
    }
  };

  const handleDisconnectSpotify = () => {
    disconnectSpotify();
    retryBlockedUntilRef.current = 0;
    setOauthNotice(null);
    setPlayback(isSpotifyOAuthConfigured() ? { status: 'disconnected' } : { status: 'unconfigured' });
  };

  const nowPlayingTrack =
    playback.status === 'playing' || playback.status === 'paused' ? playback.track : null;
  const isNowPlayingActive = playback.status === 'playing';
  const showActiveRhythm = mode === 'playlist' ? embedPlaying : isNowPlayingActive;

  const progressPct =
    nowPlayingTrack && nowPlayingTrack.durationMs > 0
      ? Math.min(100, Math.round((liveProgressMs / nowPlayingTrack.durationMs) * 100))
      : 0;

  const vinylArtworkUrl = mode === 'now-playing' ? (nowPlayingTrack?.coverUrl ?? null) : trackArtworkUrl;
  const vinylFallbackArtworkUrl = mode === 'now-playing' ? null : playlistArtworkUrl;
  const vinylArtworkAlt =
    mode === 'now-playing'
      ? nowPlayingTrack
        ? `${nowPlayingTrack.title} - ${nowPlayingTrack.artists}`
        : pick('Đĩa vinyl Spotify', 'Spotify Vinyl Record')
      : embedArtworkTitle || selectedPlaylist?.name || pick('Đĩa vinyl Spotify', 'Spotify Vinyl Record');
  const showVinylInCard =
    mode === 'playlist' ? Boolean(selectedPlaylist) : Boolean(nowPlayingTrack);

  const computedCardMaxHeight =
    typeof maxCardHeight === 'number' && maxCardHeight > 0
      ? useCustomPosition || defaultDockClearance <= 0
        ? maxCardHeight
        : Math.max(220, Math.min(maxCardHeight, maxCardHeight - defaultDockClearance))
      : undefined;

  return (
    <aside
      aria-label={pick('Trình phát Spotify cho Thư giãn', 'Spotify Player for Relax')}
      className="w-full pointer-events-auto"
    >
      <div
        className="rounded-[24px] glass-panel-strong shadow-lg flex flex-col overflow-visible"
        style={
          expanded && computedCardMaxHeight
            ? { maxHeight: `${computedCardMaxHeight}px` }
            : undefined
        }
      >
        {/* Dedicated Drag Handle Bar (when rendered inside draggable Relax shell) */}
        {topHandle}

        {/* Compact Header Bar (Always Visible — Collapsed & Expanded) */}
        <div className="px-3 py-1.5 flex items-center gap-2.5 shrink-0">
          {/* Leading Artwork / Disc Icon */}
          {mode === 'now-playing' && nowPlayingTrack?.coverUrl ? (
            <img
              src={nowPlayingTrack.coverUrl}
              alt={nowPlayingTrack.albumName || nowPlayingTrack.title}
              className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-xs ring-1 ring-black/10 dark:ring-white/15"
            />
          ) : (
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: 'linear-gradient(135deg, rgba(29, 185, 84, 0.2), rgba(14, 165, 233, 0.18))',
                border: '1px solid var(--line)',
                color: '#1db954',
              }}
            >
              {mode === 'playlist' ? <Disc3 className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
            </div>
          )}

          {/* Primary Title + Subtitle (Adapts cleanly per active mode) */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            {mode === 'playlist' ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[0.9375rem] font-bold truncate">
                    {selectedPlaylist
                      ? selectedPlaylist.name
                      : pick('Playlist Spotify', 'Spotify Playlist')}
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    <RhythmBars active={embedPlaying} />
                  </span>
                </div>
                <div className="text-[0.75rem] font-medium truncate" style={{ color: 'var(--muted)' }}>
                  {embedPlaying
                    ? pick('Đang phát trong Tide', 'Playing in Tide')
                    : embedStatus === 'loading'
                    ? pick('Đang tải Spotify...', 'Loading Spotify...')
                    : pick('Playlist trong Tide', 'In-Tide Playlist')}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[0.9375rem] font-bold truncate">
                    {nowPlayingTrack
                      ? nowPlayingTrack.title
                      : playback.status === 'disconnected' || playback.status === 'unconfigured'
                      ? pick('Đang nghe trên Spotify', 'Spotify Now Playing')
                      : playback.status === 'offline'
                      ? pick('Đang ngoại tuyến', 'Offline')
                      : playback.status === 'expired'
                      ? pick('Phiên Spotify đã hết hạn', 'Spotify session expired')
                      : pick('Chưa có bài đang phát', 'Nothing playing')}
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    <RhythmBars active={showActiveRhythm} />
                  </span>
                </div>
                <div className="text-[0.75rem] font-medium truncate" style={{ color: 'var(--muted)' }}>
                  {nowPlayingTrack
                    ? `${nowPlayingTrack.artists}${
                        nowPlayingTrack.deviceName ? ` (${nowPlayingTrack.deviceName})` : ''
                      }`
                    : playback.status === 'disconnected'
                    ? pick('Bấm để kết nối tài khoản Spotify', 'Tap to connect Spotify')
                    : playback.status === 'unconfigured'
                    ? pick('Cần Client ID Spotify (Playlist vẫn dùng được)', 'Needs Spotify Client ID')
                    : pick('Chỉ đọc từ app Spotify', 'Read-only from Spotify app')}
                </div>
              </>
            )}
          </button>

          {/* Compact Action Controls */}
          <div className="flex items-center gap-1 shrink-0">
            {mode === 'playlist' && selectedPlaylist && (
              <button
                type="button"
                onClick={handleToggleEmbedPlay}
                disabled={embedStatus === 'loading'}
                aria-label={
                  embedPlaying
                    ? pick('Tạm dừng playlist Spotify', 'Pause Spotify playlist')
                    : pick('Phát playlist Spotify', 'Play Spotify playlist')
                }
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shadow-xs transition-transform active:scale-95 disabled:opacity-50"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                {embedPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label={
                expanded
                  ? pick('Thu gọn thẻ nhạc Spotify', 'Collapse Spotify card')
                  : pick('Mở rộng thẻ nhạc Spotify', 'Expand Spotify card')
              }
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Expanded Body — smooth opacity transition & inner scroll without EVER remounting embedHostRef */}
        <div
          className={
            expanded
              ? 'flex-1 min-h-0 opacity-100 border-t overflow-y-auto overflow-x-hidden tide-no-scrollbar rounded-b-[24px] transition-opacity duration-200'
              : 'max-h-0 opacity-0 overflow-hidden pointer-events-none transition-opacity duration-150'
          }
          style={{ borderColor: 'var(--line)' }}
        >
          <div className="px-3 pt-2.5 pb-2 space-y-2">
            {/* Two-Mode Segmented Tablist */}
            <div
              role="tablist"
              aria-label={pick('Chế độ Spotify trong Thư giãn', 'Relax Spotify mode')}
              onKeyDown={(e) => handleTabListKeyDown(e, MODES, mode, handleSelectMode)}
              className="grid grid-cols-2 p-0.5 rounded-full border gap-1"
              style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'playlist'}
                tabIndex={mode === 'playlist' ? 0 : -1}
                onClick={() => handleSelectMode('playlist')}
                className="inline-flex items-center justify-center gap-1.5 py-1 px-2 rounded-full text-[0.78rem] font-semibold cursor-pointer transition-colors"
                style={
                  mode === 'playlist'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { color: 'var(--muted)' }
                }
              >
                <ListMusic className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{pick('Playlist trong Tide', 'In-Tide Playlist')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'now-playing'}
                tabIndex={mode === 'now-playing' ? 0 : -1}
                onClick={() => handleSelectMode('now-playing')}
                className="inline-flex items-center justify-center gap-1.5 py-1 px-2 rounded-full text-[0.78rem] font-semibold cursor-pointer transition-colors"
                style={
                  mode === 'now-playing'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { color: 'var(--muted)' }
                }
              >
                <Headphones className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{pick('Đang nghe Spotify', 'Now Playing')}</span>
              </button>
            </div>

            {/* MODE 1: PLAYLIST IN TIDE */}
            <div className={mode === 'playlist' ? 'space-y-2 tide-fade-soft' : 'hidden'}>
              {selectedPlaylist ? (
                <div className="space-y-1.5">
                  {/* Action row: Play/Pause + Open in Spotify */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleToggleEmbedPlay}
                      disabled={embedStatus === 'loading'}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[0.78rem] font-semibold cursor-pointer transition-transform active:scale-95 disabled:opacity-50"
                      style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                    >
                      {embedPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{embedPlaying ? pick('Tạm dừng', 'Pause') : pick('Phát', 'Play')}</span>
                    </button>

                    <a
                      href={selectedPlaylist.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[0.78rem] font-semibold border hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ borderColor: 'var(--line-strong)' }}
                    >
                      <span>{pick('Mở trong Spotify', 'Open in Spotify')}</span>
                      <ExternalLink className="w-3 h-3 opacity-75" />
                    </a>
                  </div>

                  {embedStatus === 'error' && (
                    <div
                      className="rounded-2xl p-3 text-[0.8125rem] border space-y-1.5"
                      style={{ borderColor: 'var(--line)', background: 'var(--soft)', color: 'var(--muted)' }}
                    >
                      <div>
                        {pick(
                          'Không tải được trình phát Spotify (có thể do mất mạng hoặc nội dung bị giới hạn). Tiếng biển & mưa của Tide vẫn dùng ngoại tuyến bình thường.',
                          'Could not load Spotify Embed (offline or restricted content). Tide ocean & rain audio still works offline.'
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              controllerRef.current?.destroy?.();
                            } catch {
                              // ignore
                            }
                            controllerRef.current = null;
                            embedReadyRef.current = false;
                            loadedUriRef.current = null;
                            setEmbedRetryNonce((n) => n + 1);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                          style={{ borderColor: 'var(--line-strong)', color: 'var(--ink)' }}
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{pick('Thử lại', 'Retry')}</span>
                        </button>
                        <a
                          href={selectedPlaylist.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold underline"
                          style={{ color: 'var(--ink)' }}
                        >
                          {pick('Mở trực tiếp trong Spotify', 'Open directly in Spotify')}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className="rounded-2xl p-4 text-center text-[0.875rem] border"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)', color: 'var(--muted)' }}
                >
                  {pick(
                    'Chưa có playlist nào. Dán link playlist từ open.spotify.com để bắt đầu.',
                    'No playlists saved yet. Paste an open.spotify.com playlist link to begin.'
                  )}
                </div>
              )}

              {/* Saved Favorite Playlists */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[0.75rem] font-bold uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                    {pick('Playlist đã lưu', 'Saved Playlists')} ({playlists.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPlaylistFormOpen((v) => !v);
                      setPlaylistError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold px-2.5 py-1 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {pick('Thêm link', 'Add link')}
                  </button>
                </div>

                <div
                  className="tide-collapse-grid"
                  data-open={playlistFormOpen ? 'true' : 'false'}
                  aria-hidden={!playlistFormOpen}
                >
                  <div className="tide-collapse-inner">
                    <div
                      className="rounded-2xl p-3 border space-y-2"
                      style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                    >
                      <input
                        type="url"
                        value={playlistUrlInput}
                        onChange={(e) => setPlaylistUrlInput(e.target.value)}
                        placeholder="https://open.spotify.com/playlist/..."
                        aria-label={pick('Link playlist Spotify', 'Spotify playlist URL')}
                        className="w-full rounded-xl px-3 py-2 text-[0.875rem] border bg-white/90 dark:bg-slate-900/85"
                        style={{ borderColor: 'var(--line-strong)' }}
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={playlistNameInput}
                          onChange={(e) => setPlaylistNameInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              handleAddPlaylist();
                            }
                          }}
                          placeholder={pick('Tên gợi nhớ (tùy chọn)...', 'Display name (optional)...')}
                          aria-label={pick('Tên playlist yêu thích', 'Favorite playlist name')}
                          className="flex-1 min-w-0 rounded-xl px-3 py-1.5 text-[0.875rem] border bg-white/90 dark:bg-slate-900/85"
                          style={{ borderColor: 'var(--line-strong)' }}
                        />
                        <button
                          type="button"
                          onClick={handleAddPlaylist}
                          className="px-3.5 py-1.5 rounded-xl text-[0.8125rem] font-semibold cursor-pointer shrink-0"
                          style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                        >
                          {pick('Lưu', 'Save')}
                        </button>
                      </div>
                      {playlistError && (
                        <div role="alert" className="text-[0.75rem] font-medium text-red-600 dark:text-red-400">
                          {playlistError}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {playlists.length > 0 && (
                  <ul className="space-y-0.5 max-h-[96px] overflow-y-auto tide-no-scrollbar">
                    {playlists.map((pl) => {
                      const active = selectedPlaylist?.id === pl.id;
                      return (
                        <li
                          key={pl.id}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl transition-colors ${
                            active
                              ? 'bg-black/8 dark:bg-white/12'
                              : 'hover:bg-black/5 dark:hover:bg-white/6'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectPlaylist(pl)}
                            className="flex-1 min-w-0 text-left text-[0.8125rem] font-semibold truncate cursor-pointer"
                          >
                            {pl.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePlaylist(pl)}
                            aria-label={pick(`Xóa playlist ${pl.name}`, `Delete playlist ${pl.name}`)}
                            className="p-1 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* MODE 2: NOW PLAYING ON SPOTIFY (READ-ONLY) */}
            {mode === 'now-playing' && (
              <div className="space-y-3 tide-view-enter">
                {oauthNotice && (
                  <div
                    role="status"
                    className="rounded-xl px-3 py-2 text-[0.8125rem] font-medium border"
                    style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                  >
                    {oauthNotice}
                  </div>
                )}

                {playback.status === 'unconfigured' && (
                  <div
                    className="rounded-2xl p-3.5 border space-y-2 text-[0.8125rem]"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="font-bold text-[0.875rem]">
                      {pick('Chưa cấu hình Spotify Developer App', 'Spotify Developer App Not Configured')}
                    </div>
                    <p style={{ color: 'var(--muted)' }}>
                      {pick(
                        'Cần đặt biến môi trường VITE_SPOTIFY_CLIENT_ID để kết nối PKCE đọc bài đang phát. Trong lúc đó bạn vẫn dùng thoải mái chế độ "Playlist trong Tide" và tiếng biển ngoại tuyến.',
                        'Set VITE_SPOTIFY_CLIENT_ID to enable read-only PKCE playback status. You can still use "In-Tide Playlist" and offline ocean audio anytime.'
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleSelectMode('playlist')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold cursor-pointer"
                      style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                    >
                      <ListMusic className="w-3.5 h-3.5" />
                      {pick('Chuyển sang Playlist trong Tide', 'Switch to In-Tide Playlist')}
                    </button>
                  </div>
                )}

                {(playback.status === 'disconnected' || playback.status === 'expired') && (
                  <div
                    className="rounded-2xl p-4 border space-y-3 text-center"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="font-bold text-[0.9375rem]">
                      {playback.status === 'expired'
                        ? pick('Phiên Spotify đã hết hạn', 'Spotify Session Expired')
                        : pick('Hiển thị bài bạn đang nghe trên Spotify', 'Show What You Are Playing on Spotify')}
                    </div>
                    <p className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                      {pick(
                        'Chỉ xin quyền đọc trạng thái phát (user-read-playback-state). Âm thanh vẫn phát trực tiếp trên điện thoại hoặc máy tính của bạn.',
                        'Uses minimal read-only scope (user-read-playback-state). Audio keeps playing on your Spotify device.'
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleConnectSpotify()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[0.875rem] font-bold text-white cursor-pointer shadow-sm transition-transform active:scale-95"
                      style={{ background: '#1db954' }}
                    >
                      <Headphones className="w-4 h-4" />
                      {playback.status === 'expired'
                        ? pick('Kết nối lại Spotify', 'Reconnect Spotify')
                        : pick('Kết nối Spotify', 'Connect Spotify')}
                    </button>
                  </div>
                )}

                {playback.status === 'offline' && (
                  <div
                    className="rounded-2xl p-3.5 border space-y-2 text-[0.8125rem]"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="flex items-center gap-2 font-bold">
                      <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>{pick('Đang mất kết nối mạng', 'You Are Offline')}</span>
                    </div>
                    <p style={{ color: 'var(--muted)' }}>
                      {pick(
                        'Không thể đọc trạng thái từ Spotify khi ngoại tuyến. Bạn vẫn có thể bật tiếng sóng và mưa của Tide bên dưới.',
                        'Cannot poll Spotify while offline. Tide ocean & rain soundscape remains available below.'
                      )}
                    </p>
                  </div>
                )}

                {playback.status === 'rate_limited' && (
                  <div
                    className="rounded-2xl p-3.5 border space-y-1.5 text-[0.8125rem]"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="font-bold">
                      {pick('Spotify đang giới hạn tần suất (429)', 'Spotify Rate Limited (429)')}
                    </div>
                    <p style={{ color: 'var(--muted)' }}>
                      {pick(
                        `Tide sẽ tự động tạm dừng làm mới trong ${playback.retryAfterSec} giây theo yêu cầu từ Spotify.`,
                        `Tide paused refresh for ${playback.retryAfterSec}s per Spotify Retry-After.`
                      )}
                    </p>
                  </div>
                )}

                {playback.status === 'error' && (
                  <div
                    className="rounded-2xl p-3.5 border space-y-1.5 text-[0.8125rem]"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="font-bold">
                      {pick('Không đọc được trạng thái từ Spotify', 'Could Not Read Spotify State')}
                    </div>
                    <p style={{ color: 'var(--muted)' }}>
                      {pick(
                        `Spotify phản hồi lỗi (${playback.message}). Nếu ứng dụng đang ở Development Mode, hãy kiểm tra tài khoản đã được thêm vào danh sách thử nghiệm trên Spotify Dashboard.`,
                        `Spotify returned an error (${playback.message}). In Development Mode, verify your account is added to User Management in Spotify Dashboard.`
                      )}
                    </p>
                  </div>
                )}

                {playback.status === 'idle' && (
                  <div
                    className="rounded-2xl p-4 border space-y-2.5 text-center"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="font-bold text-[0.9375rem]">
                      {pick('Chưa có nội dung đang phát', 'Nothing Playing Right Now')}
                    </div>
                    <p className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                      {pick(
                        'Hãy mở một bài hát trên app Spotify ở điện thoại hoặc máy tính rồi bấm Làm mới.',
                        'Start playing a track on your Spotify app, then tap Refresh.'
                      )}
                    </p>
                  </div>
                )}

                {nowPlayingTrack && (
                  <div
                    className="rounded-2xl p-3.5 border space-y-3"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {nowPlayingTrack.coverUrl ? (
                        <img
                          src={nowPlayingTrack.coverUrl}
                          alt={nowPlayingTrack.albumName || nowPlayingTrack.title}
                          className="w-14 h-14 rounded-xl object-cover shrink-0 shadow-sm"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl flex items-center justify-center shrink-0 bg-emerald-500/15 text-emerald-500">
                          <Headphones className="w-6 h-6" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[0.6875rem] font-bold ${
                              nowPlayingTrack.isPlaying
                                ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                                : 'bg-black/10 dark:bg-white/15'
                            }`}
                          >
                            {nowPlayingTrack.isPlaying
                              ? pick('Đang phát', 'Playing')
                              : pick('Tạm dừng', 'Paused')}
                          </span>
                          {nowPlayingTrack.deviceName && (
                            <span
                              className="inline-flex items-center gap-1 text-[0.75rem] truncate"
                              style={{ color: 'var(--muted)' }}
                            >
                              <Smartphone className="w-3 h-3 shrink-0" />
                              <span className="truncate">{nowPlayingTrack.deviceName}</span>
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-[0.9375rem] truncate mt-1">
                          {nowPlayingTrack.title}
                        </div>
                        <div className="text-[0.8125rem] truncate" style={{ color: 'var(--muted)' }}>
                          {nowPlayingTrack.artists}
                        </div>
                      </div>
                    </div>

                    {/* Read-only Progress Bar */}
                    {nowPlayingTrack.durationMs > 0 && (
                      <div className="space-y-1">
                        <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-[width] duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div
                          className="flex justify-between text-[0.75rem] tabular-nums font-medium"
                          style={{ color: 'var(--muted)' }}
                        >
                          <span>{formatMs(liveProgressMs)}</span>
                          <span>{formatMs(nowPlayingTrack.durationMs)}</span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[0.75rem]" style={{ color: 'var(--muted)' }}>
                        {pick('Chỉ đọc — điều khiển trên app Spotify', 'Read-only — control in Spotify app')}
                      </span>
                      <a
                        href={nowPlayingTrack.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold hover:underline shrink-0"
                      >
                        {pick('Mở trong Spotify', 'Open in Spotify')}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Connected utility footer: Refresh + Disconnect */}
                {playback.status !== 'unconfigured' &&
                  playback.status !== 'disconnected' &&
                  playback.status !== 'expired' && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void pollNowPlaying(true)}
                        disabled={refreshingNowPlaying}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-50"
                        style={{ borderColor: 'var(--line-strong)' }}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingNowPlaying ? 'animate-spin' : ''}`} />
                        {pick('Làm mới', 'Refresh')}
                      </button>

                      <button
                        type="button"
                        onClick={handleDisconnectSpotify}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        {pick('Ngắt kết nối', 'Disconnect')}
                      </button>
                    </div>
                  )}
              </div>
            )}
          </div>
          {/* Single Persistent Spotify Embed Host — stays mounted inside collapsible panel so playback never interrupts! */}
          <div
            className={
              expanded && mode === 'playlist' && selectedPlaylist && embedStatus !== 'error'
                ? 'px-3 pt-0.5'
                : 'h-0 overflow-hidden opacity-0 pointer-events-none'
            }
            aria-hidden={!(expanded && mode === 'playlist')}
          >
            <div
              ref={embedHostRef}
              className="w-full min-h-[152px] rounded-2xl overflow-hidden bg-black/5 dark:bg-white/5"
            />
          </div>

          {/* Interactive Decorative Vinyl inside the same card, cleanly below the Spotify player */}
          {showVinylInCard && (
            <div className="mt-2.5 pb-2.5 px-3 flex justify-center">
              <SpinningVinyl
                artworkUrl={vinylArtworkUrl}
                fallbackArtworkUrl={vinylFallbackArtworkUrl}
                artworkAlt={vinylArtworkAlt}
                isPlaying={expanded && showActiveRhythm}
              />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
