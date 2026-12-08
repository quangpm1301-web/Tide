import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    {
      name: 'tide-dev-clean-urls',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const [pathname, query] = (req.url ?? '').split('?');
          const suffix = query ? `?${query}` : '';
          if (pathname === '/help' || pathname === '/help/') req.url = `/help.html${suffix}`;
          else if (pathname === '/privacy' || pathname === '/privacy/') req.url = `/privacy.html${suffix}`;
          else if (pathname === '/terms' || pathname === '/terms/') req.url = `/terms.html${suffix}`;
          next();
        });
      },
    },
    {
      name: 'tide-emit-welcome-html',
      closeBundle() {
        const distDir = resolve(__dirname, 'dist');
        const indexPath = resolve(distDir, 'index.html');
        try {
          const baseHtml = readFileSync(indexPath, 'utf8');
          const welcomeHtml = baseHtml
            .replace(
              '<link rel="canonical" href="https://tide-bobby.vercel.app/" />',
              '<link rel="canonical" href="https://tide-bobby.vercel.app/welcome" />'
            )
            .replace(
              '<meta property="og:url" content="https://tide-bobby.vercel.app/" />',
              '<meta property="og:url" content="https://tide-bobby.vercel.app/welcome" />'
            );
          writeFileSync(resolve(distDir, 'welcome.html'), welcomeHtml, 'utf8');

          const feedbackHtml = baseHtml
            .replace(
              '<link rel="canonical" href="https://tide-bobby.vercel.app/" />',
              '<link rel="canonical" href="https://tide-bobby.vercel.app/feedback" />'
            )
            .replace(
              '<meta property="og:url" content="https://tide-bobby.vercel.app/" />',
              '<meta property="og:url" content="https://tide-bobby.vercel.app/feedback" />'
            );
          writeFileSync(resolve(distDir, 'feedback.html'), feedbackHtml, 'utf8');
        } catch {
          // skip during non-build contexts (e.g. vitest)
        }
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'favicon-light.svg',
        'favicon-dark.svg',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'og-tide.png',
        'og-tide-v2.png',
        'boot-theme.js',
      ],
      manifest: {
        name: 'Tide',
        short_name: 'Tide',
        description: 'Nhẹ nhàng theo nhịp riêng của bạn. Lên kế hoạch, lời nhắc, ghi chú, sơ đồ dự án và tài chính trên không gian biển tĩnh lặng.',
        theme_color: '#cedee6',
        background_color: '#0b1929',
        display: 'standalone',
        lang: 'vi',
        start_url: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['landing/**', 'welcome.html', 'feedback.html'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/help/, /^\/privacy/, /^\/terms/, /^\/404/, /^\/robots\.txt$/, /^\/sitemap\.xml$/],
      },
    }),
  ],
  test: {
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts'],
  },
});
