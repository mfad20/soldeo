import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['logo.svg', 'offline.html', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Soldeo',
        short_name: 'Soldeo',
        description: 'Suivez vos prêts, emprunts et dépenses partagées en FCFA.',
        lang: 'fr-CI',
        start_url: '/app',
        scope: '/',
        display: 'standalone',
        background_color: '#F7F7F2',
        theme_color: '#0E5E4F',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Les exports PDF (lourds) ne sont téléchargés qu'à l'usage, pas à l'installation.
        globIgnores: ['**/jspdf*', '**/html2canvas*', '**/purify*', '**/index.es-*'],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: { sourcemap: false, chunkSizeWarningLimit: 900 },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/unit/setup.ts'],
  },
});
