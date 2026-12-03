import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Tide — Ocean Calm Productivity Workspace',
        short_name: 'Tide',
        description: 'Nhẹ nhàng theo nhịp riêng của bạn. Lên kế hoạch, lời nhắc và ghi chú trên không gian biển tĩnh lặng.',
        theme_color: '#d8ebf0',
        background_color: '#d8ebf0',
        display: 'standalone',
        lang: 'vi',
        start_url: '/',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
      },
    }),
  ],
  test: {
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts'],
  },
});
