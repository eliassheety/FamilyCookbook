import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

const shared = fileURLToPath(new URL('../shared', import.meta.url));
const src = fileURLToPath(new URL('./src', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@shared': shared,
      '@': src,
      // Firestore bundles re2js only for client-side Pipeline regex evaluation, which we don't use (see the stub).
      re2js: fileURLToPath(new URL('./src/lib/re2js-stub.ts', import.meta.url)),
    },
  },
  server: { fs: { allow: ['..'] } },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      devOptions: { enabled: false, type: 'module' },
      manifest: {
        name: 'Family Cookbook',
        short_name: 'Family Cookbook',
        description: 'Family Cookbook – share, collect and cook recipes together.',
        lang: 'de',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F4F5EF',
        theme_color: '#2F5D43',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [
              { name: 'images', accept: ['image/*'] },
              { name: 'pdfs', accept: ['application/pdf', '.pdf'] },
              {
                name: 'audio',
                accept: ['audio/*', 'application/ogg', '.opus', '.ogg', '.oga', '.m4a', '.mp3', '.aac', '.wav', '.webm', '.3gp', '.flac'],
              },
            ],
          },
        },
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // The Functions and Storage SDKs stay out of this startup chunk: loaded lazily on first call/upload (src/firebase.ts).
            { name: 'firebase', test: /node_modules[\\/](@firebase|firebase)[\\/](?!functions|storage)/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler|i18next|react-i18next)[\\/]/ },
            { name: 'ui', test: /src[\\/]components[\\/](States|Icon|Layout|Toast|Modal|InstallApp)\./ },
            { name: 'recipe-core', test: /src[\\/](lib[\\/](filter|recipeText|image|seen)|components[\\/](StorageImage|LabelChip))\./ },
          ],
        },
      },
    },
  },
});
