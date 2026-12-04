import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// In dev, /api and /socket.io are proxied to the API so there are no CORS issues.
// API_URL is set by docker-compose (http://server:4000); default is local dev.
const apiTarget = process.env.API_URL ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'TaskBoard',
        short_name: 'TaskBoard',
        description: 'Real-time collaborative task board',
        theme_color: '#4f46e5',
        background_color: '#f4f5f9',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api/, /^\/socket\.io/],
        runtimeCaching: [
          {
            // Last-seen boards stay readable offline.
            urlPattern: ({ url }) => url.pathname.startsWith('/api/boards'),
            handler: 'NetworkFirst',
            options: { cacheName: 'api-boards', networkTimeoutSeconds: 4, expiration: { maxEntries: 30 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/socket.io': { target: apiTarget, ws: true, changeOrigin: true },
    },
  },
});
