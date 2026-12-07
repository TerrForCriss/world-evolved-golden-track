// Быстрая проверка, что публичные эндпоинты сайта ещё отдают то, на что опирается расширение,
// и что собранный userscript содержит нужные метаданные.
// Запуск: npm run smoke
// Ловит изменения чужого API/DOM до того, как о них сообщат игроки.
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MATCHMAKING_FRAGMENT = 'https://world-evolved.ru/stats/matchmaking/?raw=y'
const WORLDMAP_API = 'https://core.world-evolved.ru:9000/WorldMap'

const checks = []
function check(name, ok, extra = '') {
  checks.push({ name, ok, extra })
  console.log(`${ok ? '✓' : '✗'} ${name}${extra ? ` — ${extra}` : ''}`)
}

async function main() {
  // 1) Фрагмент matchmaking: должен быть элемент #boosted_event_name и строки лобби.
  try {
    const res = await fetch(MATCHMAKING_FRAGMENT, { cache: 'no-store' })
    const html = await res.text()
    check('matchmaking: HTTP ok', res.ok, `HTTP ${res.status}`)
    check('matchmaking: #boosted_event_name', html.includes('boosted_event_name'))
    check('matchmaking: контейнер lobby-list', html.includes('lobby-list'))
    // Список лобби может быть пустым — тогда .lobby-item-inner отсутствует законно.
    const hasLobbyEntry = html.includes('lobby-item')
    check(
      'matchmaking: разметка лобби',
      !hasLobbyEntry || html.includes('lobby-item-inner'),
      hasLobbyEntry ? '.lobby-item-inner' : 'лобби сейчас нет',
    )
  } catch (e) {
    check('matchmaking: доступен', false, String(e))
  }

  // 2) WorldMap: должны быть регионы и у событий — ключи, нужные расширению.
  try {
    const res = await fetch(WORLDMAP_API, { cache: 'no-store' })
    const data = await res.json()
    let events = []
    for (const region of data.MapRegions ?? []) for (const e of region.RegionEvents ?? []) events.push(e)
    check('worldmap: HTTP ok', res.ok, `HTTP ${res.status}`)
    check('worldmap: есть события', events.length > 0, `${events.length} шт.`)
    const keys = ['EventId', 'EventName', 'PosX', 'PosY', 'Rotation', 'EventMode', 'CarClass']
    const sample = events[0] ?? {}
    const missing = keys.filter((k) => !(k in sample))
    check('worldmap: ключи события', missing.length === 0, missing.length ? `нет: ${missing.join(', ')}` : 'все на месте')
  } catch (e) {
    check('worldmap: доступен', false, String(e))
  }

  // 3) Userscript: проверяем собранный файл (если он есть).
  const usPath = resolve(root, 'world-evolved-golden-track.user.js')
  if (!existsSync(usPath)) {
    console.warn('⚠ userscript не собран — запусти: npm run userscript')
  } else {
    const js = readFileSync(usPath, 'utf8')
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    check('userscript: версия совпадает', js.includes(`@version      ${pkg.version}`), pkg.version)
    check('userscript: @match world-evolved.ru', js.includes('// @match        https://world-evolved.ru/worldmap*'))
    check('userscript: @match www', js.includes('// @match        https://www.world-evolved.ru/worldmap*'))
    check('userscript: @run-at document-start', js.includes('// @run-at       document-start'))
    check('userscript: @grant none', js.includes('// @grant        none'))
    check('userscript: кнопка we-us-toggle', js.includes('we-us-toggle'))
    check('userscript: нет sourceMappingURL', !js.includes('sourceMappingURL'))
    check('userscript: AbortController и EventId', js.includes('AbortController') && js.includes('EventId'))

    // Userscript должен быть собран из текущего dist (иначе ZIP и userscript разойдутся).
    const enginePath = resolve(root, 'dist/src/worldmap-main.js')
    if (existsSync(enginePath)) {
      const engine = readFileSync(enginePath, 'utf8').replace(/\/\/# sourceMappingURL=.*$/m, '').trim()
      const engineHash = createHash('sha256').update(engine).digest('hex')
      check(
        'userscript: собран из текущего dist',
        js.includes(`engine-sha256=${engineHash}`),
        `engine-sha256=${engineHash.slice(0, 12)}…`,
      )
    } else {
      console.warn('⚠ dist не собран — сверку userscript с dist пропускаю (запусти: npm run build)')
    }
  }

  const failed = checks.filter((c) => !c.ok)
  if (failed.length) {
    console.error(`\nПровалено проверок: ${failed.length}`)
    process.exitCode = 1
  } else {
    console.log('\nВсе проверки пройдены.')
  }
}

await main()
