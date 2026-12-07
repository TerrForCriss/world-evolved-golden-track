// Детальная база: по каждой трассе и классу — лучшее время, среднее (по топ-50), топ-3 машины (из первых 20).
// Берёт список (id, class) из data/races.json и дозапрашивает страницы результатов.
// Запуск: node tools/collect-races-detail.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'https://world-evolved.ru'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TOP_N = 50
const CARS_FROM = 20
const LIMIT = Number(process.env.WE_LIMIT || 0)

async function newSession() {
  const r1 = await fetch(`${BASE}/stats/races/`)
  const t1 = await r1.text()
  const raw = typeof r1.headers.getSetCookie === 'function' ? r1.headers.getSetCookie().join('; ') : (r1.headers.get('set-cookie') || '')
  const sid = (/PHPSESSID=([a-f0-9]+)/.exec(raw) || [])[1]
  if (!sid) throw new Error('no sid')
  const token = (/X-Requested-With['"]?\s*:\s*['"]([a-f0-9]+)['"]/.exec(t1) || [])[1]
  await fetch(`${BASE}/stats/races/`, { headers: { 'X-Requested-With': token, Cookie: `PHPSESSID=${sid}` } })
  return sid
}
const get = (sid, p) => fetch(`${BASE}${p}`, { headers: { Cookie: `PHPSESSID=${sid}` } }).then((r) => r.text())

function toSec(t) {
  const m = /^(\d+):(\d{2})(?:\.(\d+))?$/.exec((t || '').trim())
  if (!m) return null
  const ms = m[3] ? Number(('0.' + m[3])) : 0
  return Number(m[1]) * 60 + Number(m[2]) + ms
}
function fmt(sec) {
  if (sec == null || !isFinite(sec)) return null
  const m = Math.floor(sec / 60)
  const s = sec - m * 60
  const ss = s.toFixed(3).padStart(6, '0')
  return `${String(m).padStart(2, '0')}:${ss}`
}
function parseRows(html) {
  const parts = html.split(/<div class="row tops-line[^"]*">/)
  const rows = []
  for (const p of parts.slice(1)) {
    if (!p.includes('data__time')) continue
    const g = (re) => (re.exec(p) || [])[1]?.trim() ?? null
    rows.push({
      time: g(/col-lg-1 center">([^<]+)</),
      car: g(/class-icon class-[A-Za-z0-9]+"[^>]*><\/div>\s*<span>([^<]+)</),
      carCls: g(/class-icon class-([A-Za-z0-9]+)"/),
    })
  }
  return rows
}

async function main() {
  const src = JSON.parse(readFileSync(resolve(root, 'data/races.json'), 'utf8'))
  const pairs = []
  for (const t of src.tracks) {
    for (const cls of Object.keys(t.stats || {})) pairs.push({ id: t.id, name: t.name, mode: t.mode, cls })
  }
  console.log('pairs:', pairs.length)
  const work = LIMIT > 0 ? pairs.slice(0, LIMIT) : pairs

  const sid = await newSession()
  console.log('session ok')

  const out = []
  let n = 0
  for (const pr of work) {
    n++
    const rows = []
    for (let page = 1; page <= 3 && rows.length < TOP_N; page++) {
      const h = await get(sid, `/stats/races/${pr.id}?c=${encodeURIComponent(pr.cls)}&b=n&page=${page}`)
      const got = parseRows(h)
      rows.push(...got)
      if (got.length < 20) break
      await sleep(120)
    }
    const top = rows.slice(0, TOP_N)
    const secs = top.map((r) => toSec(r.time)).filter((x) => x != null && x > 0)
    const best = secs.length ? Math.min(...secs) : null
    const avg = secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : null
    const counts = new Map()
    for (const r of rows.slice(0, CARS_FROM)) {
      if (!r.car) continue
      counts.set(r.car, (counts.get(r.car) || 0) + 1)
    }
    const cars = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([car, count]) => ({ car, count }))
    out.push({
      id: pr.id, name: pr.name, mode: pr.mode, cls: pr.cls,
      best: fmt(best), avg: fmt(avg), n: secs.length, cars,
    })
    if (n % 50 === 0 || n === work.length) console.log(`  ${n}/${work.length} (last: ${pr.name} ${pr.cls})`)
    await sleep(120)
  }

  writeFileSync(resolve(root, 'data/races-detail.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), source: `${BASE}/stats/races/`, avgOver: TOP_N, carsFrom: CARS_FROM, count: out.length, tracks: out }, null, 2), 'utf8')

  const esc = (v) => (v == null ? '' : String(v).replace(/[";,]/g, ' ').replace(/\s+/g, ' ').trim())
  const lines = ['track_id,track_name,mode,class,best,avg,n,cars_top3']
  for (const r of out) {
    lines.push([r.id, esc(r.name), r.mode, r.cls, r.best ?? '', r.avg ?? '', r.n, esc(r.cars.map((c) => `${c.car} x${c.count}`).join(' | '))].join(','))
  }
  writeFileSync(resolve(root, 'data/races-detail.csv'), lines.join('\n') + '\n', 'utf8')
  console.log('DONE detail:', out.length)
}

await main()
