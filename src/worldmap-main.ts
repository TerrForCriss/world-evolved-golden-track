/**
 * «Золотой заезд часа»
 *
 * Content script в MAIN-мире страницы карты мира world-evolved.ru.
 *
 * Делает на карте:
 *  1) подсвечивает трассу «Золотого заезда часа» (данные со страницы «Поиск гонок»);
 *  2) показывает плашку золотого заезда (класс + тип трассы + имя);
 *  3) показывает живой список открытых лобби (как на странице «Поиск гонок»);
 *  4) по клику на имя трассы центрирует карту и подсвечивает её значок.
 *
 * Состояние включено/выключено приходит из расширения (фон + изолированный скрипт-мост)
 * через window.postMessage: MAIN-мир не имеет доступа к chrome.* API.
 */

const MATCHMAKING_FRAGMENT = 'https://world-evolved.ru/stats/matchmaking/?raw=y'
const WORLDMAP_API = 'https://core.world-evolved.ru:9000/WorldMap'
const REFRESH_EVENTS_MS = 5 * 60 * 1000
const REFRESH_LOBBY_MS = 15 * 1000
const COORD_EPSILON = 0.75
const MSG_SOURCE = 'we-golden'
const LOG = '[WE Golden]'

// Значки классов в стиле карты (рисуются в поп-апе трассы на самой карте).
const CLASS_ICON_BASE = 'https://world-evolved.ru/worldmap/assets/'
const CLASS_ICONS: Record<string, string> = {
  A: `${CLASS_ICON_BASE}A-d34c9c20.png`,
  ALL: `${CLASS_ICON_BASE}ALL-22e68b49.png`,
  B: `${CLASS_ICON_BASE}B-bb8388f4.png`,
  C: `${CLASS_ICON_BASE}C-2af9fae3.png`,
  D: `${CLASS_ICON_BASE}D-09268bfe.png`,
  E: `${CLASS_ICON_BASE}E-d79bb701.png`,
  S: `${CLASS_ICON_BASE}S-83044dd2.png`,
  X: `${CLASS_ICON_BASE}X-dfc02453.png`,
}

// Значки со страницы «Поиск гонок» (классы и типы трасс).
const MM_IMG = 'https://world-evolved.ru/templates/statistics/images/'
const GAMEMODE_ICONS: Record<string, string> = {
  SPRINT: `${MM_IMG}gamemode/SPRINT.png`,
  CIRCUIT: `${MM_IMG}gamemode/CIRCUIT.png`,
  DRAG: `${MM_IMG}gamemode/DRAG.png`,
  TE: `${MM_IMG}gamemode/PURSUIT_MP.png`,
}
const MM_MODE_ICONS: Record<string, string> = {
  'icon-gamemode-sprint': GAMEMODE_ICONS.SPRINT,
  'icon-gamemode-circuit': GAMEMODE_ICONS.CIRCUIT,
  'icon-gamemode-drag': GAMEMODE_ICONS.DRAG,
  'icon-gamemode-team_escape': GAMEMODE_ICONS.TE,
  'icon-gamemode-pursuit-outrun': `${MM_IMG}gamemode/PURSUIT_SP.png`,
  'icon-gamemode-interceptor': `${MM_IMG}gamemode/INTERCEPTOR.png`,
  'icon-gamemode-meeting_place': `${MM_IMG}gamemode/MEETINGPLACE.png`,
}

interface WeEvent {
  EventName: string
  Rotation: number
  IsTR: boolean
  PosX: number
  PosY: number
  EventMode?: string
  CarClass?: string
}

interface LatLng {
  lat: number
  lng: number
}

interface LeafletMarker {
  _icon?: HTMLElement | null
  getLatLng(): LatLng
  setZIndexOffset(offset: number): void
}

interface LeafletGlobal {
  marker: (...args: unknown[]) => LeafletMarker
  __weHooked?: boolean
}

interface LobbyRow {
  name: string
  classIcon: string | null
  modeIcon: string | null
}

// ------------------------------------------------------------------ состояние

let enabled = true

let goldenName: string | null = null
let goldenClass: string | null = null
let goldenMode: string | null = null
let targets: LatLng[] = []
let notFound = false

let lastEvents: WeEvent[] = []
let lobbies: LobbyRow[] = []

const allMarkers: LeafletMarker[] = []
const decorateRetries = new WeakMap<LeafletMarker, number>()

// --------------------------------------------------------------------- стили

const STYLE_ID = 'we-golden-style'

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
.leaflet-marker-icon.event-marker.we-gold { z-index: 100000 !important; }
/* Золотой заезд: значок перекрашивается из голубого в золотой (форма исходная). */
.leaflet-marker-icon.event-marker.we-gold > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.08);
}
/* Наведение на имя: значок плавно увеличивается и «дышит» размером. */
.leaflet-marker-icon.event-marker.we-focus { z-index: 100002 !important; }
.leaflet-marker-icon.event-marker.we-focus > span {
  transform-origin: center center;
  animation: we-focus-breathe 1.1s ease-in-out infinite;
}
@keyframes we-focus-breathe {
  0%, 100% { transform: scale(1); }
  50%      { transform: scale(1.4); }
}
/* Открытые лобби — голубые с лёгким свечением. */
.leaflet-marker-icon.event-marker.we-focus:not(.we-gold) > span {
  filter: drop-shadow(0 0 6px rgba(90, 200, 240, .95));
}
/* Золотой заезд — золотой со свечением. */
.leaflet-marker-icon.event-marker.we-gold.we-focus > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.16)
    drop-shadow(0 0 8px rgba(255, 190, 0, .95));
}

#we-panels {
  position: fixed; left: 14px; bottom: 14px; z-index: 2147483000;
  display: flex; flex-direction: column; gap: 8px; max-width: 370px;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif;
}
.we-panel {
  background: rgba(10, 14, 20, .88); color: #f9fafb;
  border: 1px solid rgba(255, 213, 74, .45); border-radius: 10px;
  padding: 8px 12px; box-shadow: 0 6px 22px rgba(0, 0, 0, .5);
}
#we-golden-badge { display: flex; flex-direction: column; gap: 3px; }
#we-golden-badge .we-title {
  font-size: 12px; letter-spacing: .09em; color: #ffd54a; text-transform: uppercase;
}
#we-golden-badge .we-name {
  display: flex; align-items: center; gap: 7px;
  font-size: 18px; letter-spacing: .04em; text-transform: uppercase;
}
.we-ico { width: 20px; height: 20px; display: block; flex: 0 0 auto; object-fit: contain; }
.we-ico[hidden] { display: none; }
.we-click { cursor: pointer; }
.we-click:hover { text-decoration: underline; }

#we-lobby .we-lobby-title {
  font-size: 11px; letter-spacing: .09em; color: #9fd8e0; text-transform: uppercase; margin-bottom: 4px;
}
#we-lobby .we-lobby-list { display: flex; flex-direction: column; gap: 2px; max-height: 40vh; overflow-y: auto; }
.we-lobby-row {
  display: flex; align-items: center; gap: 6px;
  font-size: 13px; letter-spacing: .03em; text-transform: uppercase;
}
.we-lobby-row .we-lobby-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.we-lobby-empty { font-size: 12px; color: #cbd5e1; }
`
  ;(document.head || document.documentElement).appendChild(style)
}

// -------------------------------------------------------------- работа с картой

function sameCoords(a: LatLng, b: LatLng): boolean {
  return Math.abs(a.lat - b.lat) <= COORD_EPSILON && Math.abs(a.lng - b.lng) <= COORD_EPSILON
}

function isTarget(ll: LatLng): boolean {
  return targets.some((t) => sameCoords(t, ll))
}

function decorate(marker: LeafletMarker): void {
  if (!enabled || !targets.length) return

  let ll: LatLng
  try {
    ll = marker.getLatLng()
  } catch {
    return
  }

  const el = marker._icon
  const target = isTarget(ll)

  if (!el) {
    if (target) {
      const attempt = (decorateRetries.get(marker) ?? 0) + 1
      if (attempt <= 25) {
        decorateRetries.set(marker, attempt)
        window.setTimeout(() => decorate(marker), 100)
      }
    }
    return
  }

  if (target) {
    el.classList.add('we-gold')
    el.title = `Золотой заезд часа: ${goldenName ?? ''}`
    try {
      marker.setZIndexOffset(10000)
    } catch {
      /* ignore */
    }
  } else if (el.classList.contains('we-gold')) {
    el.classList.remove('we-gold')
  }
}

function decorateAll(): void {
  for (const marker of allMarkers) decorate(marker)
}

function clearHighlights(): void {
  for (const marker of allMarkers) {
    marker._icon?.classList.remove('we-gold')
    marker._icon?.classList.remove('we-focus')
  }
}

/** Подсвечиваем значок трассы на карте (при наведении на имя в плашке). */
function setFocus(name: string | null): void {
  for (const marker of allMarkers) marker._icon?.classList.remove('we-focus')
  if (!name) return

  const clean = name.replace(/\s*\(TR\)\s*$/i, '').trim()
  const event = lastEvents.find((e) => matchesName(e.EventName, clean))
  if (!event) return
  const ll = { lat: event.PosY, lng: event.PosX }

  const marker = allMarkers.find((m) => {
    try {
      return !!m._icon && sameCoords(m.getLatLng(), ll)
    } catch {
      return false
    }
  })
  if (!marker || !marker._icon) return
  marker._icon.classList.add('we-focus')
  try {
    marker.setZIndexOffset(20000)
  } catch {
    /* ignore */
  }
}

/** Перехватываем L.marker, как только Leaflet станет доступен на странице. */
function hookLeaflet(): void {
  const w = window as unknown as { L?: LeafletGlobal }

  const install = (): boolean => {
    const L = w.L
    if (!L || typeof L.marker !== 'function') return false
    if (L.__weHooked) return true

    const original = L.marker.bind(L)
    L.marker = ((...args: unknown[]) => {
      const marker = original(...args)
      allMarkers.push(marker)
      queueMicrotask(() => decorate(marker))
      return marker
    }) as LeafletGlobal['marker']

    L.__weHooked = true
    console.log(LOG, 'перехват маркеров карты установлен')
    decorateAll()
    return true
  }

  if (install()) return
  const timer = window.setInterval(() => {
    if (install()) window.clearInterval(timer)
  }, 20)
}

// ----------------------------------------------------------------- данные

/** Тест-хук: ?we-golden-test=ИмяТрассы (или #we-golden-test=...) подставляет имя вручную. */
function goldenOverrideFromUrl(): string | null {
  try {
    const fromQuery = new URLSearchParams(location.search).get('we-golden-test')
    if (fromQuery) return fromQuery
  } catch {
    /* ignore */
  }
  const match = location.hash.match(/we-golden-test=([^&]+)/)
  return match ? decodeURIComponent(match[1]) : null
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function matchesName(a: string, b: string): boolean {
  if (a === b) return true
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true
  return normalize(a) === normalize(b)
}

function mmClassIcon(className: string | undefined): string | null {
  if (!className || className.includes('class-icons')) return null
  const group = /class-group-([A-Za-z0-9]+)/.exec(className)
  if (group) return `${MM_IMG}carclasses/groups_${group[1].toLowerCase()}.png`
  const single = /class-([A-Za-z0-9]+)/.exec(className)
  if (single && single[1].toLowerCase() !== 'icons') return `${MM_IMG}carclasses/${single[1].toUpperCase()}.png`
  return null
}

function mmModeIcon(className: string | undefined): string | null {
  if (!className) return null
  const key = Object.keys(MM_MODE_ICONS).find((k) => className.includes(k))
  return key ? MM_MODE_ICONS[key] : null
}

function parseGoldenName(doc: Document): string | null {
  const name = doc.querySelector('#boosted_event_name')?.textContent?.trim() ?? ''
  return name || null
}

function parseLobbies(doc: Document): LobbyRow[] {
  const rows: LobbyRow[] = []
  for (const row of doc.querySelectorAll('.lobby-item-inner')) {
    const name = row.querySelector('span')?.textContent?.trim() ?? ''
    if (!name) continue
    const classes = [...row.querySelectorAll('i')].map((i) => i.className)
    const cls = classes.find((c) => /(^|\s)class-(group-)?[A-Za-z0-9]+(\s|$)/.test(c))
    const mode = classes.find((c) => c.includes('icon-gamemode-'))
    rows.push({ name, classIcon: mmClassIcon(cls), modeIcon: mmModeIcon(mode) })
  }
  return rows
}

async function fetchMatchmakingDoc(): Promise<Document> {
  const response = await fetch(MATCHMAKING_FRAGMENT, { cache: 'no-store' })
  const html = await response.text()
  return new DOMParser().parseFromString(html, 'text/html')
}

async function fetchEvents(): Promise<WeEvent[]> {
  const response = await fetch(WORLDMAP_API, { cache: 'no-store' })
  const data = (await response.json()) as { MapRegions?: Array<{ RegionEvents?: WeEvent[] }> }
  const list: WeEvent[] = []
  for (const region of data.MapRegions ?? []) {
    for (const event of region.RegionEvents ?? []) list.push(event)
  }
  return list
}

/** Пересчитываем состояние золотого заезда из имени и уже загруженных событий карты. */
function resolveGolden(): void {
  if (!goldenName) {
    targets = []
    notFound = false
    goldenClass = null
    goldenMode = null
    return
  }
  const matched = lastEvents.filter((e) => matchesName(e.EventName, goldenName as string))
  targets = matched.map((e) => ({ lat: e.PosY, lng: e.PosX }))
  notFound = matched.length === 0
  goldenClass = matched.length ? matched[0].CarClass ?? null : null
  goldenMode = matched.length ? matched[0].EventMode ?? null : null
}

async function updateEvents(): Promise<void> {
  try {
    lastEvents = await fetchEvents()
    resolveGolden()
    decorateAll()
  } catch (error) {
    console.warn(LOG, 'не удалось получить события карты', error)
  }
}

async function updateGoldenAndLobbies(): Promise<void> {
  try {
    const doc = await fetchMatchmakingDoc()
    goldenName = goldenOverrideFromUrl() ?? parseGoldenName(doc)
    lobbies = parseLobbies(doc)
    resolveGolden()
    decorateAll()
  } catch (error) {
    console.warn(LOG, 'не удалось обновить «золотой заезд»/лобби', error)
  } finally {
    renderGolden()
    renderLobbies()
  }
}

// ------------------------------------------------------------------ панель

const PANEL_ID = 'we-panels'
let panelsEl: HTMLElement | null = null

function makeIcon(): HTMLImageElement {
  const img = document.createElement('img')
  img.className = 'we-ico'
  img.alt = ''
  img.hidden = true
  img.addEventListener('error', () => {
    img.hidden = true
  })
  return img
}

function setIcon(img: HTMLImageElement | null, url: string | null): void {
  if (!img) return
  if (url) {
    if (img.getAttribute('src') !== url) img.src = url
    img.hidden = false
  } else {
    img.hidden = true
    img.removeAttribute('src')
  }
}

function ensurePanels(): HTMLElement | null {
  if (panelsEl && document.documentElement.contains(panelsEl)) return panelsEl
  if (!document.documentElement) return null

  const container = document.createElement('div')
  container.id = PANEL_ID

  // --- плашка золотого заезда ---
  const golden = document.createElement('div')
  golden.id = 'we-golden-badge'
  golden.className = 'we-panel'

  const gTitle = document.createElement('span')
  gTitle.className = 'we-title'
  gTitle.textContent = '★ Золотой заезд часа'

  const gName = document.createElement('span')
  gName.className = 'we-name'
  const gClass = makeIcon()
  const gMode = makeIcon()
  const gText = document.createElement('span')
  gText.id = 'we-golden-name'
  gText.className = 'we-click'
  gText.textContent = '—'
  gText.addEventListener('mouseenter', () => setFocus(goldenName))
  gText.addEventListener('mouseleave', () => setFocus(null))
  gName.append(gClass, gMode, gText)
  golden.append(gTitle, gName)

  // --- список открытых лобби ---
  const lobby = document.createElement('div')
  lobby.id = 'we-lobby'
  lobby.className = 'we-panel'
  const lTitle = document.createElement('div')
  lTitle.className = 'we-lobby-title'
  lTitle.textContent = 'Открытые лобби'
  const lList = document.createElement('div')
  lList.className = 'we-lobby-list'
  lList.id = 'we-lobby-list'
  lobby.append(lTitle, lList)

  container.append(golden, lobby)
  document.documentElement.appendChild(container)
  panelsEl = container
  return container
}

function applyPanelState(): void {
  const el = ensurePanels()
  if (!el) return
  el.style.display = enabled ? 'flex' : 'none'
}

function renderGolden(): void {
  const el = ensurePanels()
  if (!el) return

  const text = el.querySelector('#we-golden-name')
  if (text) {
    if (!goldenName) text.textContent = '—'
    // Трассы командной погони (Team Escape) отсутствуют на карте — помечаем их «(TE)».
    else text.textContent = notFound ? `${goldenName} (TE)` : goldenName
  }

  const icons = el.querySelectorAll<HTMLImageElement>('#we-golden-badge .we-ico')
  setIcon(icons[0] ?? null, goldenClass ? CLASS_ICONS[goldenClass] ?? null : null)
  const modeUrl = notFound ? GAMEMODE_ICONS.TE : goldenMode ? GAMEMODE_ICONS[goldenMode] ?? null : null
  setIcon(icons[1] ?? null, modeUrl)

  applyPanelState()
}

function renderLobbies(): void {
  const el = ensurePanels()
  if (!el) return
  const list = el.querySelector('#we-lobby-list')
  if (!list) return
  list.textContent = ''

  if (!lobbies.length) {
    const empty = document.createElement('div')
    empty.className = 'we-lobby-empty'
    empty.textContent = 'Сейчас никто не ищет гонку'
    list.appendChild(empty)
    return
  }

  for (const row of lobbies) {
    const rowEl = document.createElement('div')
    rowEl.className = 'we-lobby-row'

    const classImg = makeIcon()
    setIcon(classImg, row.classIcon)
    const modeImg = makeIcon()
    setIcon(modeImg, row.modeIcon)

    const name = document.createElement('span')
    name.className = 'we-lobby-name we-click'
    name.textContent = row.name
    name.addEventListener('mouseenter', () => setFocus(row.name))
    name.addEventListener('mouseleave', () => setFocus(null))

    rowEl.append(classImg, modeImg, name)
    list.appendChild(rowEl)
  }
}

// ------------------------------------------------ включение/выключение

function setEnabled(value: boolean): void {
  if (value === enabled) return
  enabled = value
  if (enabled) {
    decorateAll()
  } else {
    clearHighlights()
  }
  applyPanelState()
}

function listenForState(): void {
  window.addEventListener('message', (event) => {
    const data = event.data as { source?: string; type?: string; enabled?: boolean } | null
    if (!data || data.source !== MSG_SOURCE) return
    if (data.type === 'state') setEnabled(data.enabled !== false)
  })
  // Спрашиваем текущее состояние у изолированного скрипта-моста.
  window.postMessage({ source: MSG_SOURCE, type: 'request' }, '*')
}

// -------------------------------------------------------------------- запуск

function init(): void {
  injectStyle()
  listenForState()
  hookLeaflet()
  ensurePanels()
  applyPanelState()

  void (async () => {
    await updateEvents()
    await updateGoldenAndLobbies()
  })()
  window.setInterval(() => void updateEvents(), REFRESH_EVENTS_MS)
  window.setInterval(() => void updateGoldenAndLobbies(), REFRESH_LOBBY_MS)
}

init()

export {}
