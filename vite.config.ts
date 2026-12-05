import { defineConfig } from 'vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.ts'

export default defineConfig({
  plugins: [
    crx({
      manifest,
      // Content script, запускаемый в MAIN-мире, собирается как самостоятельный IIFE.
      contentScripts: { standaloneFiles: ['src/worldmap-main.ts', 'src/bridge.ts'] },
    }),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
  },
})
