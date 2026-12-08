import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  AudioLines,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FolderOpen,
  Music2,
  Pause,
  Play,
  Plus,
  Radio,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Volume2,
  Waves,
  Youtube,
} from 'lucide-react';
import { handleTabListKeyDown } from '../../lib/a11y';
import { extractLocalAudioMetadata } from '../../lib/audioMetadata';
import { useI18n } from '../../lib/i18n';
import {
  cleanCaptureTrackLabel,
  computeAudioMeterLevels,
  fetchYouTubeMeta,
  loadCaptureLabel,
  loadNowListeningTab,
  loadSavedYouTubeTracks,
  loadSelectedYouTubeId,
  parseYouTubeUrl,
  saveCaptureLabel,
  saveNowListeningTab,
  saveSelectedYouTubeId,
  saveYouTubeTracks,
  type NowListeningTab,
  type SavedYouTubeTrack,
} from '../../lib/relaxAudioSources';
import { loadYouTubeIframeApi, type YouTubePlayerInstance } from '../../lib/youtubeIframe';
import { SpinningVinyl } from './SpinningVinyl';

const TABS: readonly NowListeningTab[] = ['capture', 'local', 'youtube'];
const VISUALIZER_BAR_COUNT = 12;
const SILENCE_HOLD_MS = 900;

interface LocalTrack {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  objectUrl: string;
}

export interface RelaxAmbientSummary {
  active: boolean;
  title: string;
  subtitle: string;
}

interface NowListeningCardProps {
  leaving: boolean;
  ambientSummary: RelaxAmbientSummary;
  useCustomPosition?: boolean;
  maxCardHeight?: number;
  topHandle?: ReactNode;
  onExpandedChange?: (expanded: boolean) => void;
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function RhythmBars({ active }: { active: boolean }) {
  return (
    <span className="inline-flex items-end gap-[2.5px] h-3.5 shrink-0" aria-hidden="true">
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-3 tide-eq-bar' : 'h-1.5 opacity-40'}`}
        style={active ? { animationDelay: '0ms' } : undefined}
      />
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-3.5 tide-eq-bar' : 'h-2 opacity-40'}`}
        style={active ? { animationDelay: '180ms' } : undefined}
      />
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-2.5 tide-eq-bar' : 'h-1 opacity-40'}`}
        style={active ? { animationDelay: '320ms' } : undefined}
      />
      <span
        className={`w-[2.5px] rounded-full bg-current ${active ? 'h-3 tide-eq-bar' : 'h-1.5 opacity-40'}`}
        style={active ? { animationDelay: '460ms' } : undefined}
      />
    </span>
  );
}

export function NowListeningCard({
  leaving,
  ambientSummary,
  useCustomPosition = false,
  maxCardHeight,
  topHandle,
  onExpandedChange,
}: NowListeningCardProps) {
  const { pick } = useI18n();

  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<NowListeningTab>(loadNowListeningTab);

  useEffect(() => {
    onExpandedChange?.(expanded);
  }, [expanded, onExpandedChange]);

  // -------------------------------------------------------------------------
  // Mode 1: Tab / System Live Audio Capture (getDisplayMedia + Web Audio FFT)
  // -------------------------------------------------------------------------
  const supportsDisplayCapture =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  const [captureActive, setCaptureActive] = useState(false);
  const [captureAudible, setCaptureAudible] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [detectedCaptureLabel, setDetectedCaptureLabel] = useState<string | null>(null);
  const [captureCustomLabel, setCaptureCustomLabel] = useState<string>(loadCaptureLabel);

  const captureStreamRef = useRef<MediaStream | null>(null);
  const captureAudioCtxRef = useRef<AudioContext | null>(null);
  const captureAnalyserRef = useRef<AnalyserNode | null>(null);
  const captureRafRef = useRef<number | null>(null);
  const captureLastAudibleTsRef = useRef<number>(0);
  const captureAudibleRef = useRef<boolean>(false);
  const captureBarRefs = useRef<(HTMLSpanElement | null)[]>(Array(VISUALIZER_BAR_COUNT).fill(null));

  // -------------------------------------------------------------------------
  // Mode 2: Local Audio Files (MP3 / WAV / FLAC / M4A + ID3 metadata)
  // -------------------------------------------------------------------------
  const [localTracks, setLocalTracks] = useState<LocalTrack[]>([]);
  const [localTrackId, setLocalTrackId] = useState<string | null>(null);
  const [localPlaying, setLocalPlaying] = useState(false);
  const [localCurrentSec, setLocalCurrentSec] = useState(0);
  const [localDurationSec, setLocalDurationSec] = useState(0);
  const [localVolume, setLocalVolume] = useState(85);
  const [localDragOver, setLocalDragOver] = useState(false);

  const localTracksRef = useRef<LocalTrack[]>([]);
  localTracksRef.current = localTracks;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localAudioRef = useRef<HTMLAudioElement>(null);
  const localAudioCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const localSourceConnectedRef = useRef(false);
  const localRafRef = useRef<number | null>(null);
  const localBarRefs = useRef<(HTMLSpanElement | null)[]>(Array(VISUALIZER_BAR_COUNT).fill(null));

  const selectedLocalTrack =
    localTracks.find((t) => t.id === localTrackId) ?? localTracks[0] ?? null;

  // -------------------------------------------------------------------------
  // Mode 3: YouTube Links (IFrame Player API + noembed metadata)
  // -------------------------------------------------------------------------
  const [ytTracks, setYtTracks] = useState<SavedYouTubeTrack[]>(loadSavedYouTubeTracks);
  const [ytSelectedId, setYtSelectedId] = useState<string | null>(() =>
    loadSelectedYouTubeId(loadSavedYouTubeTracks())
  );
  const [ytFormOpen, setYtFormOpen] = useState(false);
  const [ytUrlInput, setYtUrlInput] = useState('');
  const [ytNameInput, setYtNameInput] = useState('');
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytAdding, setYtAdding] = useState(false);

  const [ytActivated, setYtActivated] = useState(false);
  const [ytStatus, setYtStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [ytPlaying, setYtPlaying] = useState(false);
  const [ytRetryNonce, setYtRetryNonce] = useState(0);

  const ytHostRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YouTubePlayerInstance | null>(null);
  const ytLoadedVideoIdRef = useRef<string | null>(null);
  const ytReadyRef = useRef(false);
  const mountedRef = useRef(true);

  const selectedYtTrack = ytTracks.find((t) => t.id === ytSelectedId) ?? ytTracks[0] ?? null;

  // -------------------------------------------------------------------------
  // Helpers: Cleanup & Pause Cross-Sources
  // -------------------------------------------------------------------------
  const resetBars = useCallback((refs: (HTMLSpanElement | null)[]) => {
    for (let i = 0; i < refs.length; i++) {
      const el = refs[i];
      if (el) el.style.transform = 'scaleY(0.14)';
    }
  }, []);

  const stopCapture = useCallback(() => {
    if (captureRafRef.current !== null) {
      window.cancelAnimationFrame(captureRafRef.current);
      captureRafRef.current = null;
    }
    if (captureStreamRef.current) {
      captureStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      captureStreamRef.current = null;
    }
    if (captureAudioCtxRef.current) {
      void captureAudioCtxRef.current.close().catch(() => {});
      captureAudioCtxRef.current = null;
    }
    captureAnalyserRef.current = null;
    captureAudibleRef.current = false;
    setCaptureActive(false);
    setCaptureAudible(false);
    setDetectedCaptureLabel(null);
    resetBars(captureBarRefs.current);
  }, [resetBars]);

  const pauseLocalAudio = useCallback(() => {
    const audio = localAudioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    setLocalPlaying(false);
  }, []);

  const pauseYouTube = useCallback(() => {
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // ignore
      }
    }
    setYtPlaying(false);
  }, []);

  // Unmount cleanup (tracks, AudioContexts, object URLs, YouTube player)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCapture();
      if (localRafRef.current !== null) {
        window.cancelAnimationFrame(localRafRef.current);
        localRafRef.current = null;
      }
      if (localAudioCtxRef.current) {
        void localAudioCtxRef.current.close().catch(() => {});
        localAudioCtxRef.current = null;
      }
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      localTracksRef.current.forEach((t) => {
        URL.revokeObjectURL(t.objectUrl);
        if (t.artworkUrl) URL.revokeObjectURL(t.artworkUrl);
      });
    };
  }, [stopCapture]);

  // -------------------------------------------------------------------------
  // Mode 1 Implementation: Start Live Tab / System Audio Capture
  // -------------------------------------------------------------------------
  const startCapture = useCallback(async () => {
    if (!supportsDisplayCapture) {
      setCaptureError(
        pick(
          'Trình duyệt này chưa hỗ trợ bắt âm thanh từ tab/máy (dùng Chrome hoặc Edge trên máy tính).',
          'This browser does not support tab/system audio capture (use Chrome or Edge on desktop).'
        )
      );
      return;
    }

    setCaptureError(null);
    stopCapture();
    pauseLocalAudio();
    pauseYouTube();

    try {
      const options = {
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        preferCurrentTab: false,
        selfBrowserSurface: 'exclude',
        systemAudio: 'include',
      } as DisplayMediaStreamOptions;

      const stream = await navigator.mediaDevices.getDisplayMedia(options);
      const audioTracks = stream.getAudioTracks();

      if (audioTracks.length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        setCaptureError(
          pick(
            'Chưa bật "Chia sẻ âm thanh". Hãy thử lại và đánh dấu ô Chia sẻ âm thanh tab hoặc hệ thống.',
            'No audio track shared. Try again and check "Share tab audio" or "Share system audio".'
          )
        );
        return;
      }

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const audioOnlyStream = new MediaStream(audioTracks);
      const source = ctx.createMediaStreamSource(audioOnlyStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      // Intentionally NOT connected to ctx.destination so there is zero audio echo!
      source.connect(analyser);

      captureStreamRef.current = stream;
      captureAudioCtxRef.current = ctx;
      captureAnalyserRef.current = analyser;
      captureLastAudibleTsRef.current = 0;

      const labelFromTrack =
        cleanCaptureTrackLabel(audioTracks[0]?.label) ??
        cleanCaptureTrackLabel(stream.getVideoTracks()[0]?.label);
      setDetectedCaptureLabel(labelFromTrack);
      setCaptureActive(true);

      const handleEnded = () => {
        if (mountedRef.current) stopCapture();
      };
      stream.getTracks().forEach((t) => {
        t.onended = handleEnded;
      });

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const loop = (now: number) => {
        if (!captureAnalyserRef.current || !mountedRef.current) {
          captureRafRef.current = null;
          return;
        }
        captureAnalyserRef.current.getByteFrequencyData(freqData);
        const sample = computeAudioMeterLevels(freqData, VISUALIZER_BAR_COUNT);

        for (let i = 0; i < VISUALIZER_BAR_COUNT; i++) {
          const el = captureBarRefs.current[i];
          if (el) {
            const h = Math.max(0.14, Math.min(1, sample.bars[i] ?? 0));
            el.style.transform = `scaleY(${h.toFixed(3)})`;
          }
        }

        if (sample.isAudible) {
          captureLastAudibleTsRef.current = now;
          if (!captureAudibleRef.current) {
            captureAudibleRef.current = true;
            setCaptureAudible(true);
          }
        } else if (
          captureAudibleRef.current &&
          now - captureLastAudibleTsRef.current > SILENCE_HOLD_MS
        ) {
          captureAudibleRef.current = false;
          setCaptureAudible(false);
        }

        captureRafRef.current = window.requestAnimationFrame(loop);
      };

      captureRafRef.current = window.requestAnimationFrame(loop);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        // User dismissed the picker — keep quiet without error clutter
        return;
      }
      setCaptureError(
        pick(
          'Không thể bắt âm thanh lúc này. Hãy thử chọn lại tab đang phát nhạc.',
          'Could not start audio capture. Try selecting a tab playing audio.'
        )
      );
    }
  }, [supportsDisplayCapture, pick, stopCapture, pauseLocalAudio, pauseYouTube]);

  // -------------------------------------------------------------------------
  // Mode 2 Implementation: Local Audio Files + Live Visualizer + MediaSession
  // -------------------------------------------------------------------------
  const ensureLocalAnalyser = useCallback(() => {
    const audio = localAudioRef.current;
    if (!audio || localSourceConnectedRef.current) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      localAudioCtxRef.current = ctx;
      localAnalyserRef.current = analyser;
      localSourceConnectedRef.current = true;
    } catch {
      // Fallback: <audio> still plays normally even if Web Audio graph fails
    }
  }, []);

  // Run 60fps local audio visualizer ONLY while localPlaying is true
  useEffect(() => {
    if (!localPlaying || !localAnalyserRef.current) {
      if (localRafRef.current !== null) {
        window.cancelAnimationFrame(localRafRef.current);
        localRafRef.current = null;
      }
      resetBars(localBarRefs.current);
      return;
    }

    const analyser = localAnalyserRef.current;
    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!localAnalyserRef.current || !mountedRef.current) {
        localRafRef.current = null;
        return;
      }
      localAnalyserRef.current.getByteFrequencyData(freqData);
      const sample = computeAudioMeterLevels(freqData, VISUALIZER_BAR_COUNT);
      for (let i = 0; i < VISUALIZER_BAR_COUNT; i++) {
        const el = localBarRefs.current[i];
        if (el) {
          const h = Math.max(0.14, Math.min(1, sample.bars[i] ?? 0));
          el.style.transform = `scaleY(${h.toFixed(3)})`;
        }
      }
      localRafRef.current = window.requestAnimationFrame(tick);
    };

    localRafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (localRafRef.current !== null) {
        window.cancelAnimationFrame(localRafRef.current);
        localRafRef.current = null;
      }
    };
  }, [localPlaying, resetBars]);

  // Sync local audio volume
  useEffect(() => {
    if (localAudioRef.current) {
      localAudioRef.current.volume = Math.max(0, Math.min(1, localVolume / 100));
    }
  }, [localVolume]);

  const playLocalTrackById = useCallback(
    async (track: LocalTrack) => {
      stopCapture();
      pauseYouTube();
      setLocalTrackId(track.id);
      const audio = localAudioRef.current;
      if (!audio) return;

      ensureLocalAnalyser();
      if (localAudioCtxRef.current?.state === 'suspended') {
        await localAudioCtxRef.current.resume().catch(() => {});
      }

      if (audio.src !== track.objectUrl) {
        audio.src = track.objectUrl;
        audio.load();
      }
      try {
        await audio.play();
        setLocalPlaying(true);
      } catch {
        setLocalPlaying(false);
      }
    },
    [stopCapture, pauseYouTube, ensureLocalAnalyser]
  );

  const toggleLocalPlay = useCallback(async () => {
    if (!selectedLocalTrack) {
      fileInputRef.current?.click();
      return;
    }
    const audio = localAudioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      setLocalPlaying(false);
    } else {
      await playLocalTrackById(selectedLocalTrack);
    }
  }, [selectedLocalTrack, playLocalTrackById]);

  const stepLocalTrack = useCallback(
    (delta: -1 | 1) => {
      const list = localTracksRef.current;
      if (list.length === 0) return;
      const curIdx = list.findIndex((t) => t.id === localTrackId);
      const nextIdx = curIdx === -1 ? 0 : (curIdx + delta + list.length) % list.length;
      const next = list[nextIdx];
      if (next) void playLocalTrackById(next);
    },
    [localTrackId, playLocalTrackById]
  );

  const addLocalFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus|webm)$/i.test(f.name)
      );
      if (list.length === 0) return;

      const added: LocalTrack[] = [];
      for (const file of list) {
        const meta = await extractLocalAudioMetadata(file);
        added.push({
          id: `loc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title: meta.title,
          artist: meta.artist,
          artworkUrl: meta.artworkUrl,
          objectUrl: URL.createObjectURL(file),
        });
      }

      setLocalTracks((prev) => [...prev, ...added]);
      if (!selectedLocalTrack && added[0]) {
        void playLocalTrackById(added[0]);
      } else if (added[0]) {
        setLocalTrackId(added[0].id);
        void playLocalTrackById(added[0]);
      }
    },
    [selectedLocalTrack, playLocalTrackById]
  );

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      void addLocalFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleRemoveLocalTrack = (id: string) => {
    const target = localTracks.find((t) => t.id === id);
    if (!target) return;

    const remaining = localTracks.filter((t) => t.id !== id);
    if (localTrackId === id) {
      pauseLocalAudio();
      if (localAudioRef.current) {
        localAudioRef.current.removeAttribute('src');
        localAudioRef.current.load();
      }
      setLocalCurrentSec(0);
      setLocalDurationSec(0);
      setLocalTrackId(remaining[0]?.id ?? null);
    }

    URL.revokeObjectURL(target.objectUrl);
    if (target.artworkUrl) URL.revokeObjectURL(target.artworkUrl);
    setLocalTracks(remaining);
  };

  // Wire OS MediaSession metadata & hardware keys for Local Audio
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!selectedLocalTrack) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: selectedLocalTrack.title,
        artist: selectedLocalTrack.artist || 'Tide',
        artwork: selectedLocalTrack.artworkUrl
          ? [{ src: selectedLocalTrack.artworkUrl }]
          : undefined,
      });
      navigator.mediaSession.setActionHandler('play', () => void toggleLocalPlay());
      navigator.mediaSession.setActionHandler('pause', () => pauseLocalAudio());
      navigator.mediaSession.setActionHandler('previoustrack', () => stepLocalTrack(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => stepLocalTrack(1));
    } catch {
      // ignore unsupported MediaSession handlers
    }
  }, [selectedLocalTrack, toggleLocalPlay, pauseLocalAudio, stepLocalTrack]);

  // -------------------------------------------------------------------------
  // Mode 3 Implementation: YouTube IFrame Player
  // -------------------------------------------------------------------------
  const selectedYtVideoId = selectedYtTrack?.videoId ?? null;

  useEffect(() => {
    if (!ytActivated || !selectedYtVideoId) return;
    const host = ytHostRef.current;
    if (!host) return;

    // If player already exists, switch video smoothly
    if (ytPlayerRef.current && ytReadyRef.current) {
      if (ytLoadedVideoIdRef.current !== selectedYtVideoId) {
        ytLoadedVideoIdRef.current = selectedYtVideoId;
        setYtStatus('ready');
        try {
          ytPlayerRef.current.loadVideoById(selectedYtVideoId);
        } catch {
          // ignore
        }
      }
      return;
    }

    let cancelled = false;
    setYtStatus('loading');

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !mountedRef.current || !ytHostRef.current) return;
        ytHostRef.current.innerHTML = '';
        const targetDiv = document.createElement('div');
        ytHostRef.current.appendChild(targetDiv);
        ytLoadedVideoIdRef.current = selectedYtVideoId;

        ytPlayerRef.current = new YT.Player(targetDiv, {
          videoId: selectedYtVideoId,
          width: '100%',
          height: '184',
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (!mountedRef.current) return;
              ytReadyRef.current = true;
              setYtStatus('ready');
            },
            onStateChange: (ev) => {
              if (!mountedRef.current) return;
              const playing = ev.data === YT.PlayerState.PLAYING;
              setYtPlaying(playing);
              if (playing) {
                stopCapture();
                pauseLocalAudio();
              }
            },
            onError: () => {
              if (!mountedRef.current) return;
              setYtPlaying(false);
              setYtStatus('error');
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) {
          setYtStatus('error');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [ytActivated, selectedYtVideoId, ytRetryNonce, stopCapture, pauseLocalAudio]);

  // Activate YouTube player automatically when user opens YouTube tab
  useEffect(() => {
    if (expanded && tab === 'youtube' && selectedYtVideoId && !ytActivated) {
      setYtActivated(true);
    }
  }, [expanded, tab, selectedYtVideoId, ytActivated]);

  const handleToggleYouTubePlay = () => {
    if (!selectedYtTrack) {
      setExpanded(true);
      setTab('youtube');
      setYtFormOpen(true);
      return;
    }
    if (!ytActivated) {
      setExpanded(true);
      setTab('youtube');
      setYtActivated(true);
      return;
    }
    if (!ytReadyRef.current || !ytPlayerRef.current) return;
    try {
      if (ytPlaying) {
        ytPlayerRef.current.pauseVideo();
      } else {
        stopCapture();
        pauseLocalAudio();
        ytPlayerRef.current.playVideo();
      }
    } catch {
      // ignore
    }
  };

  const handleAddYouTubeLink = async (e: FormEvent) => {
    e.preventDefault();
    setYtError(null);
    const parsed = parseYouTubeUrl(ytUrlInput);
    if (!parsed) {
      setYtError(
        pick(
          'Vui lòng dán link YouTube hợp lệ (youtube.com/watch?v=... hoặc youtu.be/...).',
          'Please paste a valid YouTube URL (youtube.com/watch?v=... or youtu.be/...).'
        )
      );
      return;
    }

    const existing = ytTracks.find((t) => t.videoId === parsed.videoId);
    if (existing) {
      setYtSelectedId(existing.id);
      saveSelectedYouTubeId(existing.id);
      setYtActivated(true);
      setYtUrlInput('');
      setYtNameInput('');
      setYtFormOpen(false);
      return;
    }

    setYtAdding(true);
    try {
      const fetched = await fetchYouTubeMeta(parsed.videoId);
      const customName = ytNameInput.trim();
      const newTrack: SavedYouTubeTrack = {
        id: `yt-${parsed.videoId}`,
        videoId: parsed.videoId,
        url: parsed.url,
        title: customName || fetched?.title || `YouTube (${parsed.videoId})`,
        author: fetched?.author || 'YouTube',
        thumbnailUrl: parsed.thumbnailUrl,
      };
      const next = [newTrack, ...ytTracks];
      setYtTracks(next);
      saveYouTubeTracks(next);
      setYtSelectedId(newTrack.id);
      saveSelectedYouTubeId(newTrack.id);
      setYtActivated(true);
      setYtUrlInput('');
      setYtNameInput('');
      setYtFormOpen(false);
    } finally {
      setYtAdding(false);
    }
  };

  const handleRemoveYouTubeTrack = (id: string) => {
    const next = ytTracks.filter((t) => t.id !== id);
    setYtTracks(next);
    saveYouTubeTracks(next);
    if (ytSelectedId === id) {
      const fallback = next[0]?.id ?? null;
      setYtSelectedId(fallback);
      saveSelectedYouTubeId(fallback);
      if (!fallback) pauseYouTube();
    }
  };

  // -------------------------------------------------------------------------
  // Unified "What are you listening to right now?" Display State
  // -------------------------------------------------------------------------
  const handleSelectTab = (next: NowListeningTab) => {
    setTab(next);
    saveNowListeningTab(next);
  };

  const captureDisplayTitle =
    captureCustomLabel.trim() ||
    detectedCaptureLabel ||
    pick('Âm thanh từ tab / máy', 'Tab / System Audio');

  let headerTitle: string;
  let headerSubtitle: string;
  let activeArtworkUrl: string | null = null;
  let isAnySoundActive = false;
  let activeSourceKind: 'capture' | 'local' | 'youtube' | 'ambient' | 'idle' = 'idle';

  if (localPlaying && selectedLocalTrack) {
    activeSourceKind = 'local';
    headerTitle = selectedLocalTrack.title;
    headerSubtitle = selectedLocalTrack.artist || pick('File nhạc trên máy', 'Local audio file');
    activeArtworkUrl = selectedLocalTrack.artworkUrl;
    isAnySoundActive = true;
  } else if (ytPlaying && selectedYtTrack) {
    activeSourceKind = 'youtube';
    headerTitle = selectedYtTrack.title;
    headerSubtitle = selectedYtTrack.author || 'YouTube';
    activeArtworkUrl = selectedYtTrack.thumbnailUrl;
    isAnySoundActive = true;
  } else if (captureActive) {
    activeSourceKind = 'capture';
    headerTitle = captureDisplayTitle;
    headerSubtitle = captureAudible
      ? pick('Đang nghe trực tiếp từ tab / máy', 'Listening live from tab / system')
      : pick('Đã kết nối · đang chờ âm thanh...', 'Connected · waiting for audio...');
    isAnySoundActive = captureAudible;
  } else if (tab === 'local' && selectedLocalTrack) {
    activeSourceKind = 'local';
    headerTitle = selectedLocalTrack.title;
    headerSubtitle = selectedLocalTrack.artist || pick('Đã tạm dừng · File nhạc', 'Paused · Local audio');
    activeArtworkUrl = selectedLocalTrack.artworkUrl;
    isAnySoundActive = false;
  } else if (tab === 'youtube' && selectedYtTrack) {
    activeSourceKind = 'youtube';
    headerTitle = selectedYtTrack.title;
    headerSubtitle = selectedYtTrack.author || 'YouTube';
    activeArtworkUrl = selectedYtTrack.thumbnailUrl;
    isAnySoundActive = false;
  } else if (ambientSummary.active) {
    activeSourceKind = 'ambient';
    headerTitle = ambientSummary.title;
    headerSubtitle = ambientSummary.subtitle;
    isAnySoundActive = true;
  } else {
    activeSourceKind = 'idle';
    headerTitle = pick('Âm thanh đang nghe', 'Now Listening');
    headerSubtitle = pick('Bắt âm thanh máy, file nhạc hoặc YouTube', 'Tab audio, local file, or YouTube');
    isAnySoundActive = false;
  }

  const handleHeaderPrimaryAction = () => {
    if (activeSourceKind === 'local') {
      void toggleLocalPlay();
    } else if (activeSourceKind === 'youtube') {
      handleToggleYouTubePlay();
    } else if (captureActive) {
      stopCapture();
    } else if (tab === 'capture') {
      setExpanded(true);
      void startCapture();
    } else if (tab === 'local') {
      setExpanded(true);
      void toggleLocalPlay();
    } else {
      handleToggleYouTubePlay();
    }
  };

  const handleDropLocalFiles = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setLocalDragOver(false);
    if (e.dataTransfer.files?.length) {
      setTab('local');
      saveNowListeningTab('local');
      void addLocalFiles(e.dataTransfer.files);
    }
  };

  const vinylAlt = pick(`Đĩa vinyl: ${headerTitle}`, `Vinyl record: ${headerTitle}`);

  return (
    <div
      className={
        useCustomPosition
          ? 'w-full'
          : `fixed z-30 right-3 sm:right-6 top-16 sm:top-[68px] w-[calc(100vw-24px)] sm:w-[356px] max-w-[calc(100vw-24px)] transition-opacity duration-200 ${
              leaving ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`
      }
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setLocalDragOver(true);
        }
      }}
      onDragLeave={() => setLocalDragOver(false)}
      onDrop={handleDropLocalFiles}
    >
      {/* Persistent hidden <audio> element & file picker so local playback continues even when card collapses */}
      <audio
        ref={localAudioRef}
        preload="metadata"
        onTimeUpdate={(e) => setLocalCurrentSec(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setLocalDurationSec(e.currentTarget.duration || 0)}
        onPlay={() => setLocalPlaying(true)}
        onPause={() => setLocalPlaying(false)}
        onEnded={() => {
          if (localTracksRef.current.length > 1) {
            stepLocalTrack(1);
          } else {
            setLocalPlaying(false);
          }
        }}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.opus"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      <div
        className="rounded-3xl glass-panel-strong shadow-lg flex flex-col overflow-visible transition-[border-color] duration-200"
        style={{
          maxHeight: maxCardHeight ? `${maxCardHeight}px` : undefined,
          borderColor: localDragOver ? 'var(--accent-teal)' : undefined,
        }}
      >
        {topHandle}

        {/* Compact Always-Visible Header: Shows Exactly What You're Listening To */}
        <div className="px-3.5 py-2.5 flex items-center gap-2.5">
          {/* Source Artwork / Live Indicator Badge */}
          <div
            className="w-10 h-10 rounded-2xl overflow-hidden flex items-center justify-center shrink-0 border"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            {activeArtworkUrl ? (
              <img
                src={activeArtworkUrl}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover"
              />
            ) : activeSourceKind === 'capture' ? (
              <Radio
                className="w-4 h-4"
                style={{ color: captureAudible ? 'var(--accent-teal)' : 'var(--muted)' }}
                aria-hidden="true"
              />
            ) : activeSourceKind === 'ambient' ? (
              <Waves className="w-4 h-4" style={{ color: 'var(--accent-teal)' }} aria-hidden="true" />
            ) : activeSourceKind === 'youtube' ? (
              <Youtube className="w-4 h-4 text-rose-500" aria-hidden="true" />
            ) : (
              <AudioLines className="w-4 h-4 opacity-75" aria-hidden="true" />
            )}
          </div>

          {/* Track / Sound Title + Source Subtitle */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-title font-bold text-[0.9375rem] leading-tight truncate">
                {headerTitle}
              </span>
              <span style={{ color: isAnySoundActive ? 'var(--accent-teal)' : 'var(--muted)' }}>
                <RhythmBars active={isAnySoundActive} />
              </span>
            </div>
            <div className="text-[0.75rem] leading-tight truncate mt-0.5" style={{ color: 'var(--muted)' }}>
              {headerSubtitle}
            </div>
          </button>

          {/* Primary Play/Pause or Stop Capture Button */}
          <button
            type="button"
            onClick={handleHeaderPrimaryAction}
            aria-label={
              captureActive
                ? pick('Dừng bắt âm thanh', 'Stop audio capture')
                : localPlaying || ytPlaying
                ? pick('Tạm dừng', 'Pause')
                : pick('Phát hoặc bắt âm thanh', 'Play or capture audio')
            }
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
            style={{
              background: 'var(--active-pill-bg)',
              color: 'var(--active-pill-ink)',
            }}
          >
            {captureActive ? (
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            ) : localPlaying || ytPlaying ? (
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          {/* Expand / Collapse Chevron */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={
              expanded
                ? pick('Thu gọn thẻ âm thanh đang nghe', 'Collapse now listening card')
                : pick('Mở rộng thẻ âm thanh đang nghe', 'Expand now listening card')
            }
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {/* Pinned 3-Source Tab Switcher (always visible when expanded) */}
        {expanded && (
          <div className="px-3.5 pt-2 pb-1.5 border-t shrink-0" style={{ borderColor: 'var(--line)' }}>
            <div
              role="tablist"
              aria-label={pick('Nguồn âm thanh đang nghe', 'Now listening audio source')}
              onKeyDown={(e) => handleTabListKeyDown(e, TABS, tab, handleSelectTab)}
              className="grid grid-cols-3 gap-1 p-1 rounded-full border"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              {[
                { id: 'capture' as const, label: pick('Tab / Máy', 'Tab / PC'), icon: Radio },
                { id: 'local' as const, label: pick('File nhạc', 'Local'), icon: Music2 },
                { id: 'youtube' as const, label: 'YouTube', icon: Youtube },
              ].map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => handleSelectTab(t.id)}
                    className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-full text-[0.78rem] font-semibold cursor-pointer transition-colors whitespace-nowrap"
                    style={
                      active
                        ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                        : { color: 'var(--muted)' }
                    }
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Scrollable Body (keeps YouTube iframe mounted even when collapsed so audio keeps playing) */}
        <div
          className={
            expanded
              ? 'px-3.5 pb-3.5 pt-1.5 space-y-2.5 overflow-y-auto min-h-0 tide-no-scrollbar rounded-b-3xl'
              : 'sr-only pointer-events-none'
          }
          aria-hidden={!expanded}
        >
          {/* YouTube player host — shown cleanly inside Tab 3, hidden on error or other tabs */}
          <div
            className={
              expanded && tab === 'youtube' && selectedYtTrack && ytActivated && ytStatus !== 'error'
                ? 'w-full overflow-hidden rounded-2xl border bg-black/90'
                : 'sr-only pointer-events-none'
            }
            style={{
              borderColor: 'var(--line)',
              minHeight:
                expanded && tab === 'youtube' && selectedYtTrack && ytActivated && ytStatus !== 'error'
                  ? '176px'
                  : undefined,
            }}
          >
            <div ref={ytHostRef} className="w-full" />
          </div>

          {expanded && (
            <>
              {/* TAB 1: Live Tab / System Audio Capture */}
              {tab === 'capture' && (
                <div className="space-y-2.5">
                  <div
                    className="rounded-2xl p-3 border space-y-2.5"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    {/* Real-time 12-bar GPU Frequency Visualizer */}
                    <div
                      className="h-7 flex items-end justify-center gap-1.5 px-2"
                      aria-hidden="true"
                    >
                      {Array.from({ length: VISUALIZER_BAR_COUNT }).map((_, idx) => (
                        <span
                          key={idx}
                          ref={(el) => {
                            captureBarRefs.current[idx] = el;
                          }}
                          className="w-1.5 h-full rounded-full origin-bottom"
                          style={{
                            background: captureAudible ? 'var(--accent-teal)' : 'var(--muted)',
                            opacity: captureActive ? 0.9 : 0.25,
                            transform: 'scaleY(0.14)',
                            willChange: 'transform',
                          }}
                        />
                      ))}
                    </div>

                    <div className="flex items-center justify-center">
                      {captureActive ? (
                        <button
                          type="button"
                          onClick={stopCapture}
                          className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[0.8125rem] font-bold cursor-pointer border transition-transform active:scale-95"
                          style={{
                            borderColor: 'var(--accent-coral)',
                            color: 'var(--accent-coral)',
                            background: 'color-mix(in srgb, var(--accent-coral) 10%, transparent)',
                          }}
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>{pick('Dừng bắt âm thanh', 'Stop capturing')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void startCapture()}
                          disabled={!supportsDisplayCapture}
                          className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[0.8125rem] font-bold cursor-pointer transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                          style={{
                            background: 'var(--active-pill-bg)',
                            color: 'var(--active-pill-ink)',
                          }}
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span>{pick('Bắt âm thanh đang phát', 'Capture playing audio')}</span>
                        </button>
                      )}
                    </div>

                    {captureError && (
                      <p
                        role="alert"
                        className="text-[0.75rem] leading-relaxed text-center font-medium"
                        style={{ color: 'var(--accent-coral)' }}
                      >
                        {captureError}
                      </p>
                    )}

                    <p className="text-[0.74rem] leading-snug text-center" style={{ color: 'var(--muted)' }}>
                      {supportsDisplayCapture
                        ? pick(
                            'Chọn tab trình duyệt hoặc đánh dấu "Chia sẻ âm thanh hệ thống". Đĩa vinyl & sóng nhạc chạy theo nhịp thật, không bị vọng tiếng.',
                            'Pick any browser tab or enable "Share system audio". Vinyl & bars react live with zero audio echo.'
                          )
                        : pick(
                            'Trình duyệt di động không hỗ trợ bắt âm thanh hệ thống — hãy dùng tab File nhạc hoặc YouTube nhé.',
                            'Mobile browsers do not support system audio capture — use Local files or YouTube instead.'
                          )}
                    </p>
                  </div>

                  {/* Optional quick label so user can name what they're listening to */}
                  <div
                    className="rounded-xl px-3 py-1.5 border tide-focus-shell"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <label htmlFor="tide-capture-label" className="sr-only">
                      {pick('Tên âm thanh đang nghe (tùy chọn)', 'Now listening label (optional)')}
                    </label>
                    <input
                      id="tide-capture-label"
                      type="text"
                      maxLength={80}
                      value={captureCustomLabel}
                      onChange={(e) => {
                        setCaptureCustomLabel(e.target.value);
                        saveCaptureLabel(e.target.value);
                      }}
                      placeholder={pick(
                        'Tên bài / nguồn đang nghe (tùy chọn)...',
                        'Label what you are listening to (optional)...'
                      )}
                      className="w-full bg-transparent outline-none text-[0.8125rem] tide-bare-input"
                    />
                  </div>
                </div>
              )}

            {/* TAB 2: Local Audio Files */}
            {tab === 'local' && (
              <div className="space-y-3">
                {selectedLocalTrack ? (
                  <div
                    className="rounded-2xl p-3 border space-y-2.5"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    {/* Live FFT bars for Local File */}
                    <div
                      className="h-7 flex items-end justify-center gap-1 px-2"
                      aria-hidden="true"
                    >
                      {Array.from({ length: VISUALIZER_BAR_COUNT }).map((_, idx) => (
                        <span
                          key={idx}
                          ref={(el) => {
                            localBarRefs.current[idx] = el;
                          }}
                          className="w-1.5 h-full rounded-full origin-bottom"
                          style={{
                            background: 'var(--accent-teal)',
                            opacity: localPlaying ? 0.9 : 0.25,
                            transform: 'scaleY(0.14)',
                            willChange: 'transform',
                          }}
                        />
                      ))}
                    </div>

                    {/* Scrubbable Progress Bar */}
                    <div className="space-y-1">
                      <input
                        type="range"
                        aria-label={pick('Tiến độ bài hát', 'Track progress')}
                        min={0}
                        max={Math.max(1, Math.floor(localDurationSec))}
                        value={Math.floor(localCurrentSec)}
                        onChange={(e) => {
                          const nextSec = Number(e.target.value);
                          setLocalCurrentSec(nextSec);
                          if (localAudioRef.current) {
                            localAudioRef.current.currentTime = nextSec;
                          }
                        }}
                        className="w-full accent-sky-600 cursor-pointer h-1.5"
                      />
                      <div
                        className="flex items-center justify-between text-[0.72rem] tabular-nums"
                        style={{ color: 'var(--muted)' }}
                      >
                        <span>{formatSec(localCurrentSec)}</span>
                        <span>{formatSec(localDurationSec)}</span>
                      </div>
                    </div>

                    {/* Transport & Volume */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => stepLocalTrack(-1)}
                          disabled={localTracks.length < 2}
                          aria-label={pick('Bài trước', 'Previous track')}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35"
                        >
                          <SkipBack className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleLocalPlay()}
                          aria-label={localPlaying ? pick('Tạm dừng', 'Pause') : pick('Phát', 'Play')}
                          className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                          style={{
                            background: 'var(--active-pill-bg)',
                            color: 'var(--active-pill-ink)',
                          }}
                        >
                          {localPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => stepLocalTrack(1)}
                          disabled={localTracks.length < 2}
                          aria-label={pick('Bài tiếp theo', 'Next track')}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35"
                        >
                          <SkipForward className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 w-28">
                        <Volume2 className="w-3.5 h-3.5 opacity-70 shrink-0" aria-hidden="true" />
                        <input
                          type="range"
                          aria-label={pick('Âm lượng nhạc', 'Music volume')}
                          min={0}
                          max={100}
                          value={localVolume}
                          onChange={(e) => setLocalVolume(Number(e.target.value))}
                          className="w-full accent-sky-600 cursor-pointer h-1.5"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-2xl border border-dashed px-4 py-5 text-center space-y-1.5 cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
                    style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                  >
                    <FolderOpen className="w-5 h-5 mx-auto opacity-75" aria-hidden="true" />
                    <div className="text-[0.875rem] font-semibold">
                      {pick('Chọn hoặc kéo thả file nhạc vào đây', 'Pick or drop audio files here')}
                    </div>
                    <div className="text-[0.75rem]" style={{ color: 'var(--muted)' }}>
                      {pick('Hỗ trợ MP3, WAV, FLAC, M4A · Tự đọc tên bài & ảnh bìa', 'Supports MP3, WAV, FLAC, M4A · Reads title & cover art')}
                    </div>
                  </button>
                )}

                {/* Local Track List Header */}
                <div className="flex items-center justify-between px-0.5">
                  <span
                    className="text-[0.72rem] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--muted)' }}
                  >
                    {pick(`Danh sách (${localTracks.length})`, `Tracks (${localTracks.length})`)}
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[0.78rem] font-semibold cursor-pointer hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{pick('Thêm file', 'Add files')}</span>
                  </button>
                </div>

                {localTracks.length > 0 && (
                  <ul className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                    {localTracks.map((t) => {
                      const active = selectedLocalTrack?.id === t.id;
                      return (
                        <li
                          key={t.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[0.8125rem] transition-colors"
                          style={{
                            background: active ? 'var(--soft)' : 'transparent',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => void playLocalTrackById(t)}
                            className="min-w-0 flex-1 text-left truncate font-semibold cursor-pointer"
                          >
                            {t.title}
                            {t.artist && (
                              <span className="font-normal opacity-65"> · {t.artist}</span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveLocalTrack(t.id)}
                            aria-label={pick(`Xóa ${t.title}`, `Remove ${t.title}`)}
                            className="p-1 rounded-lg opacity-65 hover:opacity-100 hover:text-red-500 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* TAB 3: YouTube Links */}
            {tab === 'youtube' && (
              <div className="space-y-3">
                {ytStatus === 'error' && (
                  <div
                    className="rounded-2xl p-3 border text-[0.78rem] space-y-2"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)', color: 'var(--muted)' }}
                  >
                    <p>
                      {pick(
                        'Không tải được trình phát YouTube (video có thể tắt nhúng hoặc tạm mất mạng).',
                        'Could not load YouTube player (video may disallow embedding or you are offline).'
                      )}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (ytPlayerRef.current) {
                            try {
                              ytPlayerRef.current.destroy();
                            } catch {
                              // ignore
                            }
                            ytPlayerRef.current = null;
                            ytReadyRef.current = false;
                          }
                          setYtRetryNonce((n) => n + 1);
                        }}
                        className="px-3 py-1 rounded-full border text-[0.75rem] font-semibold cursor-pointer"
                        style={{ borderColor: 'var(--line-strong)', color: 'var(--ink)' }}
                      >
                        {pick('Thử lại', 'Retry')}
                      </button>
                      {selectedYtTrack && (
                        <a
                          href={selectedYtTrack.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[0.75rem] font-semibold underline"
                          style={{ color: 'var(--ink)' }}
                        >
                          <span>{pick('Mở YouTube', 'Open YouTube')}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between px-0.5">
                  <span
                    className="text-[0.72rem] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--muted)' }}
                  >
                    {pick(`Link đã lưu (${ytTracks.length})`, `Saved links (${ytTracks.length})`)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setYtFormOpen((v) => !v);
                      setYtError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[0.78rem] font-semibold cursor-pointer hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{pick('Thêm link', 'Add link')}</span>
                  </button>
                </div>

                {ytFormOpen && (
                  <form
                    onSubmit={(e) => void handleAddYouTubeLink(e)}
                    className="rounded-2xl p-3 border space-y-2"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <input
                      type="url"
                      value={ytUrlInput}
                      onChange={(e) => {
                        setYtUrlInput(e.target.value);
                        if (ytError) setYtError(null);
                      }}
                      placeholder="https://www.youtube.com/watch?v=..."
                      aria-label={pick('Link YouTube', 'YouTube URL')}
                      className="w-full rounded-xl px-3 py-2 text-[0.8125rem] border bg-transparent outline-none"
                      style={{ borderColor: 'var(--line)' }}
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={ytNameInput}
                      onChange={(e) => setYtNameInput(e.target.value)}
                      placeholder={pick('Tên gợi nhớ (để trống = tự lấy tiêu đề)', 'Custom name (blank = auto title)')}
                      aria-label={pick('Tên gợi nhớ', 'Custom label')}
                      className="w-full rounded-xl px-3 py-2 text-[0.8125rem] border bg-transparent outline-none"
                      style={{ borderColor: 'var(--line)' }}
                    />
                    {ytError && (
                      <p role="alert" className="text-[0.75rem] font-medium" style={{ color: 'var(--accent-coral)' }}>
                        {ytError}
                      </p>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setYtFormOpen(false)}
                        className="px-3 py-1.5 rounded-full text-[0.75rem] font-semibold cursor-pointer"
                        style={{ color: 'var(--muted)' }}
                      >
                        {pick('Hủy', 'Cancel')}
                      </button>
                      <button
                        type="submit"
                        disabled={ytAdding || !ytUrlInput.trim()}
                        className="px-3.5 py-1.5 rounded-full text-[0.75rem] font-bold cursor-pointer disabled:opacity-45"
                        style={{
                          background: 'var(--active-pill-bg)',
                          color: 'var(--active-pill-ink)',
                        }}
                      >
                        {ytAdding ? pick('Đang lấy...', 'Saving...') : pick('Lưu', 'Save')}
                      </button>
                    </div>
                  </form>
                )}

                {ytTracks.length > 0 && (
                  <ul className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                    {ytTracks.map((t) => {
                      const active = selectedYtTrack?.id === t.id;
                      return (
                        <li
                          key={t.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[0.8125rem] transition-colors"
                          style={{
                            background: active ? 'var(--soft)' : 'transparent',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setYtSelectedId(t.id);
                              saveSelectedYouTubeId(t.id);
                              setYtActivated(true);
                            }}
                            className="min-w-0 flex-1 text-left truncate font-semibold cursor-pointer"
                          >
                            {t.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveYouTubeTrack(t.id)}
                            aria-label={pick(`Xóa ${t.title}`, `Remove ${t.title}`)}
                            className="p-1 rounded-lg opacity-65 hover:opacity-100 hover:text-red-500 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* Always-Centered Interactive Vinyl Disc synced to live audio */}
            <div className="pt-0.5">
              <SpinningVinyl
                artworkUrl={activeArtworkUrl}
                artworkAlt={vinylAlt}
                isPlaying={isAnySoundActive}
              />
            </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
