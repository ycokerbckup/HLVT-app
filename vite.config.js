import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  build: {
    rollupOptions: { output: { manualChunks(id) { if (!id.includes('node_modules')) return; if (id.includes('@supabase')) return 'supabase'; if (/react-dom|react-router|[\\/]react[\\/]|scheduler/.test(id)) return 'react'; } } },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      workbox: { importScripts: ['push-sw.js'], globIgnores: ['**/*-@(cyrillic|cyrillic-ext|vietnamese|latin-ext|greek)*.woff2'] },
      includeAssets: ['favicon.ico', 'favicon.png', 'apple-touch-icon.png', 'logo-mark.png'],
      manifest: {
        name: 'HLVT',
        short_name: 'HLVT',
        description: 'Harvesters Lekki Videography Team',
        theme_color: '#0b0b0b',
        background_color: '#f6f5f2',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
    }),
  ],
});
