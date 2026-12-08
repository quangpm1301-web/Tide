export interface SpotifyPlaybackUpdateData {
  isPaused: boolean;
  isBuffering?: boolean;
  position?: number;
  duration?: number;
  playingURI?: string;
}

export interface SpotifyPlaybackUpdateEvent {
  data: SpotifyPlaybackUpdateData;
}

export interface SpotifyEmbedController {
  loadEntity?: (uriOrUrl: string, preferVideo?: boolean, startAt?: number) => void;
  loadUri?: (uri: string) => void;
  play?: () => void;
  resume?: () => void;
  pause: () => void;
  togglePlay: () => void;
  destroy?: () => void;
  addListener: (
    event: 'ready' | 'playback_update' | 'playback_started',
    cb: (event: SpotifyPlaybackUpdateEvent) => void
  ) => void;
  removeListener?: (
    event: 'ready' | 'playback_update' | 'playback_started',
    cb?: (event: SpotifyPlaybackUpdateEvent) => void
  ) => void;
}

export interface SpotifyIFrameAPI {
  createController: (
    element: HTMLElement,
    options: { uri: string; width?: string | number; height?: string | number },
    callback: (controller: SpotifyEmbedController) => void
  ) => void;
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyIFrameAPI) => void;
    __tideSpotifyIFrameApi?: SpotifyIFrameAPI;
  }
}

const SPOTIFY_IFRAME_API_SRC = 'https://open.spotify.com/embed/iframe-api/v1';

let apiPromise: Promise<SpotifyIFrameAPI> | null = null;

/**
 * Lazily loads the official Spotify iFrame API script only when Playlist mode is opened.
 */
export function loadSpotifyIframeApi(): Promise<SpotifyIFrameAPI> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required'));
  }

  if (window.__tideSpotifyIFrameApi) {
    return Promise.resolve(window.__tideSpotifyIFrameApi);
  }

  if (apiPromise) return apiPromise;

  apiPromise = new Promise<SpotifyIFrameAPI>((resolve, reject) => {
    let settled = false;
    const removeDeadScript = () => {
      document
        .querySelector<HTMLScriptElement>(`script[src="${SPOTIFY_IFRAME_API_SRC}"]`)
        ?.remove();
    };
    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        apiPromise = null;
        removeDeadScript();
        reject(new Error('Spotify Embed iFrame API timed out'));
      }
    }, 12_000);

    const finish = (api: SpotifyIFrameAPI) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      window.__tideSpotifyIFrameApi = api;
      resolve(api);
    };

    const prevHandler = window.onSpotifyIframeApiReady;
    window.onSpotifyIframeApiReady = (api: SpotifyIFrameAPI) => {
      prevHandler?.(api);
      finish(api);
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${SPOTIFY_IFRAME_API_SRC}"]`
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = SPOTIFY_IFRAME_API_SRC;
      script.async = true;
      script.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeoutId);
          apiPromise = null;
          script.remove();
          reject(new Error('Failed to load Spotify Embed iFrame API'));
        }
      };
      document.head.appendChild(script);
    }
  });

  return apiPromise;
}

/**
 * Switches the active playlist on an existing Spotify EmbedController using loadEntity()
 * (with safe fallback to loadUri() if needed), without recreating the iframe.
 */
export function loadPlaylistEntity(controller: SpotifyEmbedController, uri: string): void {
  if (typeof controller.loadEntity === 'function') {
    controller.loadEntity(uri);
  } else if (typeof controller.loadUri === 'function') {
    controller.loadUri(uri);
  }
}
