import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// For GitHub Pages set BASE_PATH=/<repo-name>/ when building.
const base = process.env.BASE_PATH ?? '/';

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
          { name: 'New diary entry', short_name: 'Write', url: base + '#/entry/new' },
          { name: 'Add expense', short_name: 'Expense', url: base + '#/expense/new' },
          { name: 'New note', short_name: 'Note', url: base + '#/note/new' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { port: 5173 },
  preview: { port: 4173 },
});
