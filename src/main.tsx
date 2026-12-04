import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { captureSpotifyOAuthCallbackFromUrl } from './lib/spotifyAuth';
import { RootApp } from './RootApp';

// Intercept Spotify PKCE callback synchronously before Supabase Auth inspects URL params
captureSpotifyOAuthCallbackFromUrl();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootApp />
  </StrictMode>
);
