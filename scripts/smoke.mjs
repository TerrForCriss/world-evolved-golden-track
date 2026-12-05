// Быстрая проверка, что публичные эндпоинты сайта ещё отдают то, на что опирается расширение.
// Запуск: npm run smoke
// Ловит изменения чужого API/DOM до того, как о них сообщат игроки.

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
    check('matchmaking: .lobby-item-inner', html.includes('lobby-item-inner'))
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

  const failed = checks.filter((c) => !c.ok)
  if (failed.length) {
    console.error(`\nПровалено проверок: ${failed.length}`)
    process.exitCode = 1
  } else {
    console.log('\nВсе проверки пройдены.')
  }
}

await main()
