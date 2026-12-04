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
          if (req.url === '/help' || req.url === '/help/') req.url = '/help.html';
          else if (req.url === '/privacy' || req.url === '/privacy/') req.url = '/privacy.html';
          next();
        });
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
        'qr-mbbank.png',
        'qr-momo.png',
        'boot-theme.js',
      ],
      manifest: {
        name: 'Tide — Không gian làm việc tĩnh lặng',
        short_name: 'Tide',
        description: 'Nhẹ nhàng theo nhịp riêng của bạn. Lên kế hoạch, lời nhắc, ghi chú, sơ đồ dự án và tài chính trên không gian biển tĩnh lặng.',
        theme_color: '#d8ebf0',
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
        globIgnores: ['landing/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/help/, /^\/privacy/, /^\/404/, /^\/robots\.txt$/, /^\/sitemap\.xml$/],
      },
    }),
  ],
  test: {
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts'],
  },
});
