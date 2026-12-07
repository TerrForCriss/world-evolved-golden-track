// Генерирует src/races-stats.ts из data/races-detail.json — компактно, для вложения в расширение.
// Формат: словарь машин + по id трассы: класс -> [best, avg, [индексы машин]].
// Запуск: npm run stats:embed  (автоматически вызывается перед сборкой)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(root, 'data/races-detail.json')
const out = resolve(root, 'src/races-stats.ts')

if (!existsSync(src)) {
  console.warn('нет data/races-detail.json — оставляю src/races-stats.ts как есть')
  process.exit(0)
}

const detail = JSON.parse(readFileSync(src, 'utf8'))
const cars = []
const carIndex = new Map()
const carId = (name) => {
  if (!name) return -1
  if (!carIndex.has(name)) {
    carIndex.set(name, cars.length)
    cars.push(name)
  }
  return carIndex.get(name)
}

const tracks = {}
for (const r of detail.tracks) {
  if (r.cls === 'OR') continue // в поп-апе сайта классы E..X, OR не используется
  const entry = (tracks[r.id] ??= {})
  entry[r.cls] = [r.best ?? null, r.avg ?? null, (r.cars ?? []).map((c) => carId(c.car)).filter((i) => i >= 0)]
}

const json = JSON.stringify({ cars, tracks })
const content =
  '// АВТОГЕНЕРАЦИЯ из data/races-detail.json (npm run stats:embed). Не редактировать вручную.\n' +
  '// cars — словарь названий машин; tracks[id][class] = [best, avg, [индексы машин из cars]]\n' +
  `export const RACES_STATS = ${json} as {\n` +
  '  cars: string[]\n' +
  '  tracks: Record<string, Record<string, [string | null, string | null, number[]]>>\n' +
  '}\n'

writeFileSync(out, content, 'utf8')
const kb = (Buffer.byteLength(content) / 1024).toFixed(1)
console.log(`✓ ${out} (${kb} КБ; трасс ${Object.keys(tracks).length}, машин ${cars.length})`)
