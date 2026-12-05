import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json' with { type: 'json' }

export default defineManifest({
  manifest_version: 3,
  name: 'Золотой заезд часа',
  description:
    'Подсвечивает золотым на карте мира трассу, которая сейчас является «Золотым заездом часа» на world-evolved.ru.',
  version: pkg.version,

  icons: {
    16: 'icons/icon-16.png',
    32: 'icons/icon-32.png',
    48: 'icons/icon-48.png',
    128: 'icons/icon-128.png',
  },

  // Значок на панели расширений: клик включает/выключает подсветку.
  action: {
    default_title: 'Золотой заезд часа',
    default_icon: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png',
    },
  },

  background: {
    service_worker: 'src/background.ts',
    type: 'module',
  },

  content_scripts: [
    {
      // Мост в изолированном мире: читает состояние из chrome.storage.
      matches: ['https://world-evolved.ru/worldmap*', 'https://www.world-evolved.ru/worldmap*'],
      js: ['src/bridge.ts'],
      run_at: 'document_start',
    },
    {
      // Основная логика в MAIN-мире страницы (доступ к Leaflet).
      matches: ['https://world-evolved.ru/worldmap*', 'https://www.world-evolved.ru/worldmap*'],
      js: ['src/worldmap-main.ts'],
      run_at: 'document_start',
      world: 'MAIN',
    },
  ],

  permissions: ['storage'],
})
