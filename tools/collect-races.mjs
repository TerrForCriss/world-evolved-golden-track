// Сбор базы трасс со страницы https://world-evolved.ru/stats/races/
// - обходит список всех трасс (?all), затем каждую страницу трассы;
// - для открытых трасс собирает статистику по каждому классу машин (?c=<CLASS>&b=n);
// - сохраняет data/races.json и data/races.csv.
// Запуск: node tools/collect-races.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'https://world-evolved.ru'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(root, 'data')
mkdirSync(outDir, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LIMIT = Number(process.env.WE_LIMIT || 0)

async function newSession() {
  const r1 = await fetch(`${BASE}/stats/races/`)
  const t1 = await r1.text()
  const rawCookies = typeof r1.headers.getSetCookie === 'function' ? r1.headers.getSetCookie().join('; ') : (r1.headers.get('set-cookie') || '')
  const sid = (/PHPSESSID=([a-f0-9]+)/.exec(rawCookies) || [])[1]
  if (!sid) throw new Error('не удалось получить PHPSESSID (cookie: ' + rawCookies + ')')
  const token = (/X-Requested-With['"]?\s*:\s*['"]([a-f0-9]+)['"]/.exec(t1) || [])[1]
  await fetch(`${BASE}/stats/races/`, { headers: { 'X-Requested-With': token, Cookie: `PHPSESSID=${sid}` } })
  return sid
}

async function get(sid, path) {
  const r = await fetch(`${BASE}${path}`, { headers: { Cookie: `PHPSESSID=${sid}` } })
  return await r.text()
}

function parseList(html) {
  const m = new Map()
  for (const a of html.matchAll(/<a[^>]*href="\/stats\/races\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const id = Number(a[1])
    const name = a[2].replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
    if (name) m.set(id, name)
  }
  return m
}

function parseRow(fragment) {
  if (!fragment || !fragment.includes('data__time')) return null
  const g = (re) => (re.exec(fragment) || [])[1]?.trim() ?? null
  const time = g(/data__time">([^<]+)</)
  const driver = g(/\/stats\/profiles\/([^/]+)\//)
  const car = g(/class-icon class-[A-Za-z0-9]+"[^>]*><\/div>\s*<span>([^<]+)</)
  const carCls = g(/class-icon class-([A-Za-z0-9]+)"/)
  const speed = g(/data__avg_speed">([^<]+)</)
  const place = g(/col-lg-1 place[^>]*>\s*(\d+)/)
  const date = g(/>(\d{2}\.\d{2}\.\d{4})</)
  const mode = g(/status mode-([a-z]+)/)
  if (!time && !driver) return null
  return { place: place ? Number(place) : null, time, driver, car, carCls, speed, date, mode }
}

function parseTrack(html) {
  const name = (/id="race-name"[^>]*>([^<]+)</.exec(html) || [])[1]?.trim() ?? null
  const mode = (/id="race-type"[^>]*class="[^"]*race-([a-z]+)/.exec(html) || [])[1] ?? null
  const classes = [...new Set([...html.matchAll(/car-class car-class-([A-Za-z0-9]+)/g)].map((m) => m[1]))]
  const open = /car-class car-class-[A-Za-z0-9]+"\s+href="\/stats\/races\//.test(html)
  const parts = html.split(/<div class="row tops-line[^"]*">/)
  let best = null
  for (const part of parts.slice(1)) {
    const row = parseRow(part)
    if (row) {
      best = row
      break
    }
  }
  const pages = Math.max(1, ...[...html.matchAll(/[?&]page=(\d+)/g)].map((m) => Number(m[1])))
  return { name, mode, classes, open, best, pages }
}

async function main() {
  const sid = await newSession()
  console.log('session ok')
  const listHtml = await get(sid, '/stats/races/?all')
  const list = parseList(listHtml)
  console.log('tracks in list:', list.size)
  const ids = [...list.keys()]
  const work = LIMIT > 0 ? ids.slice(0, LIMIT) : ids

  const tracks = []
  let n = 0
  for (const id of work) {
    n++
    const defHtml = await get(sid, `/stats/races/${id}`)
    const t = parseTrack(defHtml)
    const item = {
      id,
      name: t.name ?? list.get(id) ?? null,
      mode: t.mode,
      open: t.open,
      classes: t.classes,
      stats: {},
    }
    if (t.open && t.classes.length) {
      for (const cls of t.classes) {
        const h = await get(sid, `/stats/races/${id}?c=${encodeURIComponent(cls)}&b=n`)
        const tt = parseTrack(h)
        item.stats[cls] = { best: tt.best, pages: tt.pages }
        await sleep(150)
      }
    } else {
      const only = t.classes[0] ?? null
      if (only) item.stats[only] = { best: t.best, pages: t.pages }
    }
    tracks.push(item)
    if (n % 10 === 0 || n === work.length) console.log(`  ${n}/${work.length} (last: ${item.name})`)
    await sleep(150)
  }

  const json = { generatedAt: new Date().toISOString(), source: `${BASE}/stats/races/`, count: tracks.length, tracks }
  writeFileSync(resolve(outDir, 'races.json'), JSON.stringify(json, null, 2), 'utf8')

  const header = 'track_id,track_name,mode,open,class,place,time,driver,car,car_class,speed,date,pages'
  const lines = [header]
  for (const t of tracks) {
    for (const [cls, st] of Object.entries(t.stats)) {
      const b = st.best ?? {}
      const esc = (v) => (v == null ? '' : String(v).replace(/[";,]/g, ' ').replace(/\s+/g, ' ').trim())
      lines.push([t.id, esc(t.name), t.mode, t.open, cls, b.place ?? '', esc(b.time), esc(b.driver), esc(b.car), esc(b.carCls), esc(b.speed), esc(b.date), st.pages].join(','))
    }
  }
  writeFileSync(resolve(outDir, 'races.csv'), lines.join('\n') + '\n', 'utf8')

  console.log('DONE tracks:', tracks.length)
}

await main()
