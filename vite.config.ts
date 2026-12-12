import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// For GitHub Pages set BASE_PATH=/<repo-name>/ when building.
const base = process.env.BASE_PATH ?? '/';
// Where the sync server runs during `npm run dev` (the app calls /api/... and Vite forwards it).
// Android app shortcuts (long-press the icon) need an icon each.
const shortcutIcon = { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' };
const devApi = process.env.DEV_API_URL ?? 'http://localhost:8787';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: base,
        name: 'My Private Diary',
        short_name: 'Diary',
        description: 'Private diary, expense tracker and notes. Encrypted on your device. Works offline.',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#f6f5f2',
        theme_color: '#4f46e5',
        categories: ['lifestyle', 'productivity', 'finance'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'New diary entry', short_name: 'Write', url: base + '#/entry/new', icons: [shortcutIcon] },
          { name: 'Add expense', short_name: 'Expense', url: base + '#/expense/new', icons: [shortcutIcon] },
          { name: 'New note', short_name: 'Note', url: base + '#/note/new', icons: [shortcutIcon] },
        ],
        // "Share" from other Android apps straight into a new diary entry.
        share_target: {
          action: base,
          method: 'GET',
          params: { title: 'share_title', text: 'share_text', url: 'share_url' },
        },
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        cleanupOutdatedCaches: true,
        // Push notifications (daily writing reminder) are handled here.
        importScripts: ['push-sw.js'],
        // Let /api and the APK download go to the network, not to the app shell.
        navigateFallbackDenylist: [/^\/api\//, /\/download\//],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: { '/api': { target: devApi, changeOrigin: true } },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: devApi, changeOrigin: true } },
  },
});
