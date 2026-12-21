/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: {
        name: 'Chess Tutor',
        short_name: 'Chess Tutor',
        description: 'Play, analyze and learn the ideas behind strong moves.',
        theme_color: '#f9f5ec',
        background_color: '#f9f5ec',
        display: 'standalone',
        orientation: 'portrait',
        // Relative, so the installed app opens correctly when hosted under a sub-path (GitHub Pages).
        start_url: '.',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,wasm,json,txt}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // Maia (ONNX model + ONNX Runtime WASM, ~57 MB) is downloaded on demand into its own cache.
        globIgnores: ['**/maia/**', '**/ort/**', '**/ort-wasm*.wasm'],
        // Never cache AI calls.
        navigateFallbackDenylist: [/^\/api\//],
        // Staunton theme fonts: cached after the first visit so the app keeps its look offline.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css' },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            handler: 'CacheFirst',
            options: { cacheName: 'google-fonts', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
