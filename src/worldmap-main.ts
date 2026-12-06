/**
 * «Золотой заезд часа»
 *
 * Content script в MAIN-мире страницы карты мира world-evolved.ru.
 *
 *  1) подсвечивает трассу «Золотого заезда часа»;
 *  2) плашка золотого заезда (класс + тип + имя);
 *  3) живой список открытых лобби;
 *  4) свои значки «погоней» (Team Escape) на карте + переключатель «ПОГОНИ» в настройках;
 *  5) наведение на имя трассы — значок увеличивается и «дышит».
 *
 * Состояние включено/выключено приходит из расширения (фон + мост) через window.postMessage
 * (плюс синхронная «подсказка» через document.documentElement.dataset).
 */

import { PURSUIT_ICON } from './pursuit-icon'

const MATCHMAKING_FRAGMENT = 'https://world-evolved.ru/stats/matchmaking/?raw=y'
const WORLDMAP_API = 'https://core.world-evolved.ru:9000/WorldMap'
const REFRESH_EVENTS_MS = 5 * 60 * 1000
const REFRESH_LOBBY_MS = 15 * 1000
// Страховочный «добивающий» интервал (карта/настройки могут появиться позже).
const RESYNC_MS = 10 * 1000
const FETCH_TIMEOUT_MS = 10 * 1000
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

// Значки со страницы «Поиск гонок».
const MM_IMG = 'https://world-evolved.ru/templates/statistics/images/'
const GAMEMODE_ICONS: Record<string, string> = {
  SPRINT: `${MM_IMG}gamemode/SPRINT.png`,
  CIRCUIT: `${MM_IMG}gamemode/CIRCUIT.png`,
  DRAG: `${MM_IMG}gamemode/DRAG.png`,
  ESCAPE: `${MM_IMG}gamemode/PURSUIT_MP.png`,
  TEAM_ESCAPE: `${MM_IMG}gamemode/PURSUIT_MP.png`,
  MEETING: `${MM_IMG}gamemode/MEETINGPLACE.png`,
  // Для списка лобби/плашки — исходный значок со страницы «Поиск гонок».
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
// Режимы, у которых значок на карте красный (погоня), а не голубой — нужен другой фильтр золота.
const RED_MODES = new Set(['ESCAPE', 'TEAM_ESCAPE'])

// Ряд классов машин (как на странице «Поиск гонок»): кликами включаем/выключаем показ трасс класса.
const CLASS_FILTER: Array<{ cls: string; icon: string }> = [
  { cls: 'X', icon: `${MM_IMG}carclasses/X.png` },
  { cls: 'S', icon: `${MM_IMG}carclasses/S.png` },
  { cls: 'A', icon: `${MM_IMG}carclasses/A.png` },
  { cls: 'B', icon: `${MM_IMG}carclasses/B.png` },
  { cls: 'C', icon: `${MM_IMG}carclasses/C.png` },
  { cls: 'D', icon: `${MM_IMG}carclasses/D.png` },
  { cls: 'E', icon: `${MM_IMG}carclasses/E.png` },
  { cls: 'ALL', icon: `${MM_IMG}carclasses/OR.png` },
]
const CLASS_FILTER_KEY = 'we-golden-classes-off'

interface Pursuit {
  name: string
  km: number
  time: string
  cls: string
  lat: number
  lng: number
}

// Трассы погоней (Team Escape) — координаты откалиброваны вручную на карте.
const PURSUITS: Pursuit[] = [
  { name: 'COMPROMISED', km: 19.09, time: '7:30', cls: 'B', lat: 1046.5, lng: 1002.3 },
  { name: 'HIGH STAKES', km: 7.35, time: '3:30', cls: 'ALL', lat: 684.8, lng: 1850.0 },
  { name: 'HOTEL HEIST', km: 18.0, time: '7:30', cls: 'ALL', lat: -746.8, lng: 3444.8 },
  { name: 'TRIP AROUND', km: 26.32, time: '10:30', cls: 'C', lat: -1526.0, lng: 3265.0 },
  { name: 'OUTLAWS', km: 13.57, time: '6:00', cls: 'D', lat: 259.5, lng: 4420.5 },
  { name: 'MONTEZUMAS CHECK-IN', km: 11.9, time: '4:40', cls: 'ALL', lat: 2680.3, lng: 2911.3 },
  { name: 'OVERHEAT', km: 31.7, time: '9:30', cls: 'X', lat: 2761.6, lng: 3778.1 },
  { name: 'ALL IN', km: 11.38, time: '4:45', cls: 'E', lat: 2488.5, lng: 4632.5 },
  { name: 'LATE DEPARTURE', km: 16.49, time: '6:30', cls: 'A', lat: -948.5, lng: 5852.5 },
  { name: 'UNDERGROUND', km: 8.16, time: '4:00', cls: 'ALL', lat: 125.5, lng: 6557.3 },
  { name: 'HOME RUN', km: 15.65, time: '6:30', cls: 'C', lat: 3080.9, lng: 7842.5 },
  { name: 'CAMPING GONE WRONG', km: 14.76, time: '6:10', cls: 'ALL', lat: 2772.6, lng: 8958.3 },
  { name: 'MOST WANTED', km: 17.08, time: '6:45', cls: 'S', lat: 1965.5, lng: 10172.5 },
]

const PURSUIT_SPAN_STYLE = `width:45px;height:45px;border-radius:50%;display:block;position:relative;background-image:url(${PURSUIT_ICON});background-repeat:no-repeat;background-size:contain;`

// Режим калибровки: ?we-edit=1 — значки погоней можно перетаскивать и править имена.
function editModeFromUrl(): boolean {
  try {
    return new URLSearchParams(location.search).has('we-edit') || location.hash.includes('we-edit')
  } catch {
    return false
  }
}
const editMode = editModeFromUrl()
// Рабочая копия для калибровки (её экспортируем и по ней же ищем погони).
const pursuitEdit: Pursuit[] = PURSUITS.map((p) => ({ ...p }))

interface WeEvent {
  EventId: number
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

interface LeafletMapLike {
  addLayer(layer: unknown): unknown
  removeLayer(layer: unknown): unknown
}

interface LeafletLayerGroup {
  addLayer(layer: unknown): unknown
}

interface LeafletMarker {
  _icon?: HTMLElement | null
  _map?: LeafletMapLike
  options?: { EventId?: number }
  getLatLng(): LatLng
  bindTooltip?(content: string, options?: unknown): LeafletMarker
  closeTooltip?(): void
  on?(event: string, handler: (e: unknown) => void): LeafletMarker
}

interface LeafletGlobal {
  marker: (...args: unknown[]) => LeafletMarker
  divIcon?: (options: unknown) => unknown
  layerGroup?: () => LeafletLayerGroup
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
let goldenPursuit: Pursuit | null = null
// Имя буста пришло из данных карты (а не «трасса есть, но не в текущей ротации / новая»).
let goldenInApi = false
// Последний запрос к сайту не удался — показываем прошлое значение приглушённо.
let goldenStale = false
// EventId-ы трасс, которые сейчас «золотой заезд» (точное сопоставление вместо координат).
const targetEventIds = new Set<number>()

let lastEvents: WeEvent[] = []
const eventById = new Map<number, WeEvent>()
let lobbies: LobbyRow[] = []
// EventId-ы значков сайта, которые нужно скрыть (дубли погоней, показанные как гонки).
const hiddenEventIds = new Set<number>()

// Классы машин, показ которых выключен пользователем (по умолчанию включены все).
const disabledClasses = new Set<string>(readDisabledClasses())

function readDisabledClasses(): string[] {
  try {
    const raw = localStorage.getItem(CLASS_FILTER_KEY)
    if (!raw) return []
    const list = JSON.parse(raw) as unknown
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function writeDisabledClasses(): void {
  try {
    localStorage.setItem(CLASS_FILTER_KEY, JSON.stringify([...disabledClasses]))
  } catch {
    /* ignore */
  }
}

let leafletMap: LeafletMapLike | null = null
let pursuitLayer: LeafletLayerGroup | null = null
let pursuitLayerOnMap = false
let pursuitsShown = true
const pursuitMarkers: Array<{ p: Pursuit; marker: LeafletMarker }> = []

// Только «живые» маркеры (появляются на карте) — на 'remove' удаляем, роста памяти нет.
const allMarkers = new Set<LeafletMarker>()
const decorateRetries = new WeakMap<LeafletMarker, number>()

// Запросы «в полёте» — отменяем их при выключении расширения, чтобы не тянуть сеть впустую.
const inflight = new Set<AbortController>()

function trackAbort(controller: AbortController): void {
  inflight.add(controller)
  controller.signal.addEventListener('abort', () => inflight.delete(controller), { once: true })
}

function abortAllInFlight(): void {
  for (const controller of inflight) {
    try {
      controller.abort('disabled')
    } catch {
      /* ignore */
    }
  }
  inflight.clear()
}

// --------------------------------------------------------------------- стили

const STYLE_ID = 'we-golden-style'

/** Выполнить колбэк, когда появится documentElement (при document-start его может ещё не быть). */
function whenDomReady(callback: () => void): void {
  if (document.documentElement) {
    callback()
    return
  }
  const timer = window.setInterval(() => {
    if (document.documentElement) {
      window.clearInterval(timer)
      callback()
    }
  }, 10)
}

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const root = document.head || document.documentElement
  if (!root) {
    // DOM ещё не готов (например, userscript на document-start) — повторим позже.
    whenDomReady(injectStyle)
    return
  }
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
.leaflet-marker-icon.event-marker.we-gold { z-index: 100000 !important; }
/* Гоночные трассы: значок перекрашивается из голубого в золотой (форма исходная). */
.leaflet-marker-icon.event-marker.we-gold:not(.we-pursuit) > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.08);
}
/* Погоня-гонка (красный исходник, напр. TEAM_ESCAPE): перекрас из красного. */
.leaflet-marker-icon.event-marker.we-gold.we-gold-red:not(.we-pursuit) > span {
  filter: hue-rotate(48deg) saturate(1.6) brightness(1.12)
    drop-shadow(0 0 6px rgba(255, 190, 0, .9));
}
/* Погони: золотой вариант (из красного). */
.leaflet-marker-icon.event-marker.we-pursuit-gold > span {
  filter: hue-rotate(48deg) saturate(1.6) brightness(1.12)
    drop-shadow(0 0 6px rgba(255, 190, 0, .9));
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
.leaflet-marker-icon.event-marker.we-focus:not(.we-gold):not(.we-pursuit) > span {
  filter: drop-shadow(0 0 6px rgba(90, 200, 240, .95));
}
.leaflet-marker-icon.event-marker.we-pursuit.we-focus > span {
  filter: drop-shadow(0 0 6px rgba(255, 90, 90, .95));
}
/* Золотая погоня в фокусе: «дышит» золотым, а не красным. */
.leaflet-marker-icon.event-marker.we-pursuit.we-pursuit-gold.we-focus > span {
  filter: hue-rotate(48deg) saturate(1.6) brightness(1.2)
    drop-shadow(0 0 8px rgba(255, 190, 0, .95));
}
.leaflet-marker-icon.event-marker.we-gold.we-focus > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.16)
    drop-shadow(0 0 8px rgba(255, 190, 0, .95));
}

/* Окно погони — это Leaflet-тултип (сам следит за значком при зуме/сдвиге);
   внутри используем классы сайта, поэтому вид совпадает с поп-апом трассы. */
.leaflet-tooltip.we-pursuit-tip {
  background: rgba(0, 0, 0, .8);
  border: 1px solid rgb(38, 206, 213);
  border-radius: 0;
  box-shadow: rgba(93, 185, 198, .2) 1px 1px 2px 0, rgba(93, 185, 198, .3) -1px -1px 2px 0;
  color: #f9fafb;
  padding: 8px 10px 5px;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif;
  font-size: 12.8px;
  white-space: nowrap;
}
.leaflet-tooltip.we-pursuit-tip::before { display: none !important; }
/* Имя трассы: если не помещается — плавно «едет» влево (бегущая строка) с задержкой старта 1 с. */
.leaflet-tooltip.we-pursuit-tip .we-marquee-content { display: inline-block; white-space: nowrap; will-change: transform; }
.leaflet-tooltip.we-pursuit-tip .we-marquee-content.is-scrolling { animation: we-pursuit-marquee 8s linear 1s infinite; }
.leaflet-tooltip.we-pursuit-tip .we-marquee-item { display: inline-block; white-space: nowrap; padding-right: 44px; }
@keyframes we-pursuit-marquee {
  from { transform: translateX(0); }
  to   { transform: translateX(-50%); }
}

#we-panels {
  position: fixed; left: 14px; bottom: 14px; z-index: 2147483000;
  display: flex; flex-direction: column; gap: 8px; max-width: 370px;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif;
}
.we-panel {
  position: relative;
  background-image: radial-gradient(at 100% 0%, rgba(48, 70, 82, .5), rgba(60, 100, 100, .7), rgba(48, 70, 82, .5));
  color: #f9fafb;
  border: 0;
  border-radius: 5px;
  box-shadow: rgb(68, 68, 68) 0 0 1px 0, rgba(60, 130, 120, .6) 0 0 1px 0 inset, rgb(0, 0, 0) 0 0 10px 0;
  padding: 8px 13px;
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

#we-classes .we-classes-row { display: flex; flex-wrap: wrap; gap: 6px; }
#we-classes .we-cls {
  width: 24px; height: 24px; display: block; cursor: pointer; object-fit: contain;
  border-radius: 4px; transition: filter .12s, opacity .12s, transform .12s;
}
#we-classes .we-cls:hover { transform: translateY(-1px); }
#we-classes .we-cls.we-cls-off { filter: grayscale(1); opacity: .4; }

/* Режим калибровки */
#we-edit {
  position: fixed; right: 14px; top: 14px; z-index: 2147483001; width: 320px; max-height: 82vh; overflow: auto;
  background: rgba(10, 14, 20, .95); color: #f9fafb;
  border: 1px solid rgba(255, 213, 74, .45); border-radius: 10px; padding: 10px 12px;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif; font-size: 12px;
  box-shadow: 0 6px 22px rgba(0, 0, 0, .5);
}
#we-edit h3 { margin: 0 0 6px; font-size: 13px; color: #ffd54a; text-transform: uppercase; letter-spacing: .08em; }
#we-edit .we-edit-hint { color: #94a3b8; font-size: 11px; margin-bottom: 6px; }
#we-edit .we-edit-row { display: flex; gap: 6px; align-items: center; margin-bottom: 3px; }
#we-edit .we-edit-row input {
  flex: 1 1 auto; min-width: 0; background: #0b1020; color: #e5e7eb;
  border: 1px solid #334155; border-radius: 4px; padding: 2px 4px; font: inherit;
}
#we-edit .we-edit-row code { color: #9fd8e0; font-size: 11px; white-space: nowrap; }
#we-edit textarea {
  width: 100%; height: 130px; background: #0b1020; color: #cbd5e1;
  border: 1px solid #334155; border-radius: 4px; font: 11px monospace;
}
#we-edit .we-edit-btns { display: flex; gap: 6px; margin: 6px 0; }
#we-edit button {
  flex: 1; cursor: pointer; background: #1f2937; color: #fff;
  border: 1px solid #475569; border-radius: 6px; padding: 5px; font: inherit;
}
#we-edit button:hover { background: #374151; }
`
  ;root.appendChild(style)
}

// -------------------------------------------------------------- работа с картой

/** EventId маркера, если сайт его проставил (иначе undefined — не наша трасса). */
function markerEventId(marker: LeafletMarker): number | undefined {
  const id = marker.options?.EventId
  return typeof id === 'number' ? id : undefined
}

function isTarget(marker: LeafletMarker): boolean {
  const id = markerEventId(marker)
  return id !== undefined && targetEventIds.has(id)
}

function decorate(marker: LeafletMarker): void {
  if (!enabled) return

  const el = marker._icon
  const target = isTarget(marker)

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
    const id = markerEventId(marker)
    const mode = id !== undefined ? eventById.get(id)?.EventMode : undefined
    if (mode && RED_MODES.has(mode)) el.classList.add('we-gold-red')
    else el.classList.remove('we-gold-red')
  } else if (el.classList.contains('we-gold') && !el.classList.contains('we-pursuit')) {
    el.classList.remove('we-gold')
    el.classList.remove('we-gold-red')
    el.removeAttribute('title')
  }
}

function decorateAll(): void {
  for (const marker of allMarkers) decorate(marker)
  applyHidden()
  updatePursuitGold()
}

/** Скрываем значки сайта там, где мы показываем свою погоню (совпал EventId), и трассы выключенных классов. */
function applyHidden(): void {
  for (const marker of allMarkers) {
    const el = marker._icon
    if (!el || el.classList.contains('we-pursuit')) continue
    const id = markerEventId(marker)
    const ev = id !== undefined ? eventById.get(id) : undefined
    const cls = ev?.CarClass ?? null
    const dup = enabled && id !== undefined && hiddenEventIds.has(id)
    const clsOff = enabled && cls !== null && disabledClasses.has(cls)
    const next = dup || clsOff ? 'none' : ''
    if (el.style.display !== next) el.style.display = next
  }
  // Значки погоней прячем по классу так же.
  for (const { p, marker } of pursuitMarkers) {
    const el = marker._icon
    if (!el) continue
    const next = enabled && disabledClasses.has(p.cls) ? 'none' : ''
    if (el.style.display !== next) el.style.display = next
  }
}

function clearHighlights(): void {
  for (const marker of allMarkers) {
    const el = marker._icon
    if (!el) continue
    el.classList.remove('we-gold')
    el.classList.remove('we-gold-red')
    el.classList.remove('we-focus')
    el.classList.remove('event-marker-active')
    el.removeAttribute('title')
  }
  for (const { marker } of pursuitMarkers) marker.closeTooltip?.()
}

/** Подсвечиваем значок трассы/погони на карте (при наведении на имя). */
function setFocus(name: string | null): void {
  for (const marker of allMarkers) marker._icon?.classList.remove('we-focus')
  if (!name) return

  const clean = name.replace(/\s*\(TR\)\s*$/i, '').trim()

  // Сначала погоня (её имя приоритетнее дубликата-гонки в API).
  let marker: LeafletMarker | undefined = pursuitMarkers.find((x) => matchesName(x.p.name, clean))?.marker

  if (!marker) {
    const event = lastEvents.find((e) => matchesName(e.EventName, clean))
    if (event && event.EventId !== undefined) {
      const id = event.EventId
      for (const m of allMarkers) {
        if (markerEventId(m) === id && m._icon && m._icon.style.display !== 'none') {
          marker = m
          break
        }
      }
    }
  }

  if (marker?._icon) marker._icon.classList.add('we-focus')
}

// ------------------------------------------------------------- значки погоней

function popupHtml(p: Pursuit): string {
  const cls = CLASS_ICONS[p.cls] ?? CLASS_ICONS.ALL ?? ''
  return `<div class="map-ui__popup-event__header">
      <img class="map-ui__popup-event__header-car-class-icon" src="${cls}" width="24px" alt="">
      <div class="map-ui__popup-event__header_marque"><span class="map-ui__popup-event__header_marque-name">${p.name} (TE)</span></div>
    </div>
    <div class="map-ui__popup-event__info" style="margin-bottom:0">
      <div class="map-ui__popup-event__info_text" style="margin-left:auto">
        <div>ПОГОНЯ</div>
        <div>${p.km.toFixed(1)} KM</div>
        <div>${p.time}</div>
      </div>
    </div>`
}

/** Если имя не помещается в окне — превращаем его в бегущую строку (плавно влево). */
function setupMarquee(tip: HTMLElement): void {
  const name = tip.querySelector<HTMLElement>('.map-ui__popup-event__header_marque-name')
  const marque = tip.querySelector<HTMLElement>('.map-ui__popup-event__header_marque')
  if (!name || !marque) return

  const text = name.dataset.text ?? name.textContent ?? ''
  name.dataset.text = text
  // Сброс к обычному тексту (на случай повторного открытия).
  if (name.querySelector('.we-marquee-content')) {
    name.textContent = text
    name.classList.remove('we-marquee')
  }

  // Помещается — ничего не делаем.
  if (name.scrollWidth <= marque.clientWidth + 1) return

  // Запоминаем «естественную» ширину окна (по одному имени): копии для бегущей строки
  // не должны растягивать окно.
  if (!tip.dataset.weWidth) tip.dataset.weWidth = String(Math.round(tip.getBoundingClientRect().width))
  tip.style.boxSizing = 'border-box'
  tip.style.width = `${Number(tip.dataset.weWidth)}px`

  // Не помещается — две копии подряд для бесшовного цикла.
  name.classList.add('we-marquee')
  name.textContent = ''
  const content = document.createElement('span')
  content.className = 'we-marquee-content is-scrolling'
  for (let i = 0; i < 2; i++) {
    const item = document.createElement('span')
    item.className = 'we-marquee-item'
    item.textContent = text
    content.appendChild(item)
  }
  name.appendChild(content)
  const item = content.firstElementChild
  const itemW = item instanceof HTMLElement ? item.scrollWidth : name.scrollWidth
  content.style.animationDuration = `${Math.max(4, itemW / 45)}s`
}

function setupPursuits(): void {
  const w = window as unknown as { L?: LeafletGlobal }
  const L = w.L
  if (!L || !L.divIcon || !L.layerGroup || !leafletMap || pursuitLayer) return

  pursuitLayer = L.layerGroup()
  for (const p of pursuitEdit) {
    const marker = L.marker([p.lat, p.lng], {
      icon: L.divIcon({
        className: 'leaflet-marker-icon event-marker we-pursuit',
        html: `<span style="${PURSUIT_SPAN_STYLE}"></span>`,
        iconSize: [45, 45],
        iconAnchor: [22.5, 22.5],
      }),
      draggable: editMode,
      riseOnHover: true,
    })
    // Тултип Leaflet сам позиционирует и скрывает окно при зуме/сдвиге/съёме значка.
    marker.bindTooltip?.(popupHtml(p), {
      direction: 'auto',
      offset: [14, -10],
      className: 'we-pursuit-tip',
      opacity: 1,
      sticky: false,
    })
    marker.on?.('mouseover', () => marker._icon?.classList.add('event-marker-active'))
    marker.on?.('mouseout', () => marker._icon?.classList.remove('event-marker-active'))
    // Длинное имя не помещается — включаем бегущую строку.
    marker.on?.('tooltipopen', (e: unknown) => {
      const tip = (e as { tooltip?: { getElement?: () => HTMLElement | undefined } }).tooltip?.getElement?.()
      if (tip) {
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => setupMarquee(tip)),
        )
      }
    })
    marker.on?.('dragend', () => {
      const ll = marker.getLatLng()
      p.lat = ll.lat
      p.lng = ll.lng
      renderEditPanel()
    })
    pursuitMarkers.push({ p, marker })
    pursuitLayer.addLayer(marker)
  }
  setPursuitLayerVisible(enabled && pursuitsShown)
  updatePursuitGold()
}

function updatePursuitGold(): void {
  for (const { p, marker } of pursuitMarkers) {
    const el = marker._icon
    if (!el) continue
    if (goldenPursuit && matchesName(goldenPursuit.name, p.name)) el.classList.add('we-pursuit-gold')
    else el.classList.remove('we-pursuit-gold')
  }
}

function setPursuitLayerVisible(visible: boolean): void {
  if (!pursuitLayer || !leafletMap) return
  if (visible && !pursuitLayerOnMap) {
    try {
      leafletMap.addLayer(pursuitLayer)
      pursuitLayerOnMap = true
    } catch {
      /* ignore */
    }
  } else if (!visible && pursuitLayerOnMap) {
    try {
      leafletMap.removeLayer(pursuitLayer)
      pursuitLayerOnMap = false
    } catch {
      /* ignore */
    }
  }
}

/** Добавляем в панель настроек карты строку «ПОГОНИ» в том же стиле. */
function ensurePursuitToggle(): void {
  if (document.getElementById('toggle-pursuits')) return
  const container = document.querySelector('.map-ui__options_list_layer_toggle')
  if (!container) return

  const input = document.createElement('input')
  input.className = 'map-control toggle'
  input.id = 'toggle-pursuits'
  input.type = 'checkbox'
  input.checked = pursuitsShown

  const label = document.createElement('label')
  label.id = 'toggle-pursuits-label'
  label.htmlFor = 'toggle-pursuits'
  label.textContent = 'ПОГОНИ'

  input.addEventListener('change', () => {
    pursuitsShown = input.checked
    setPursuitLayerVisible(enabled && pursuitsShown)
  })

  container.append(input, label)
}

function removePursuitToggle(): void {
  document.getElementById('toggle-pursuits')?.remove()
  document.getElementById('toggle-pursuits-label')?.remove()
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
      // Отслеживаем только «живые» (на карте) маркеры: на add — начинаем, на remove — забываем.
      if (typeof marker.on === 'function') {
        marker.on('add', () => {
          allMarkers.add(marker)
          if (!leafletMap && marker._map) leafletMap = marker._map
          decorate(marker)
          applyHidden()
          if (enabled) {
            ensurePursuitToggle()
            setupPursuits()
          }
        })
        marker.on('remove', () => allMarkers.delete(marker))
      } else {
        allMarkers.add(marker)
      }
      return marker
    }) as LeafletGlobal['marker']

    L.__weHooked = true
    console.log(LOG, 'перехват маркеров карты установлен')
    return true
  }

  if (install()) return
  let attempts = 0
  const timer = window.setInterval(() => {
    if (install() || ++attempts > 1500) window.clearInterval(timer)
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

function matchesName(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? '').trim().toLowerCase()
  const y = (b ?? '').trim().toLowerCase()
  if (!x || !y) return false
  if (x === y) return true
  return normalize(x) === normalize(y)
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

/** Имя золотого заезда из фрагмента. found=false — фрагмент «сломан» (нет элемента). */
function parseGolden(doc: Document): { found: boolean; name: string | null } {
  const el = doc.querySelector('#boosted_event_name')
  if (!el) return { found: false, name: null }
  const name = el.textContent?.trim() ?? ''
  return { found: true, name: name || null }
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

/** Запрос со «страховкой»: таймаут и проверка статуса (иначе сайт 500 → тихий сбой). */
async function fetchDoc(url: string): Promise<Document> {
  const controller = new AbortController()
  trackAbort(controller)
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return new DOMParser().parseFromString(await res.text(), 'text/html')
  } finally {
    window.clearTimeout(timer)
  }
}

/** События карты: сначала из кэша сайта (localStorage.MapRegions), иначе сеть. */
async function loadEvents(): Promise<WeEvent[]> {
  try {
    const raw = localStorage.getItem('MapRegions')
    if (raw) {
      const regions = JSON.parse(raw) as Array<{ RegionEvents?: WeEvent[] }>
      const list: WeEvent[] = []
      for (const region of regions ?? []) for (const event of region.RegionEvents ?? []) list.push(event)
      if (list.length) return list
    }
  } catch {
    /* кэш недоступен/другого формата — падаем на сеть */
  }

  const controller = new AbortController()
  trackAbort(controller)
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(WORLDMAP_API, { cache: 'no-store', signal: controller.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { MapRegions?: Array<{ RegionEvents?: WeEvent[] }> }
    const list: WeEvent[] = []
    for (const region of data.MapRegions ?? []) {
      for (const event of region.RegionEvents ?? []) list.push(event)
    }
    return list
  } finally {
    window.clearTimeout(timer)
  }
}

/** Пересчитываем состояние золотого заезда из имени и загруженных событий карты. */
function resolveGolden(): void {
  targetEventIds.clear()
  goldenPursuit = null
  goldenInApi = false

  if (!goldenName) {
    goldenClass = null
    goldenMode = null
    return
  }

  // Сначала проверяем, погоня ли это (по нашему списку TE) — это важнее дубликата в API,
  // потому что сайт иногда показывает погоню как обычную гонку (например, Montezumas Check-In).
  const pursuit = pursuitEdit.find((p) => matchesName(p.name, goldenName)) ?? null
  if (pursuit) {
    goldenPursuit = pursuit
    goldenClass = pursuit.cls
    goldenMode = 'TE'
    return
  }

  const matched = lastEvents.filter((e) => matchesName(e.EventName, goldenName))
  for (const e of matched) {
    if (e.EventId !== undefined) targetEventIds.add(e.EventId)
  }
  goldenInApi = matched.length > 0
  goldenClass = matched.length ? matched[0].CarClass ?? null : null
  goldenMode = matched.length ? matched[0].EventMode ?? null : null
}

/** События карты, которые на самом деле погони (совпали имена) — их значки сайта скрываем. */
function computeHidden(): void {
  hiddenEventIds.clear()
  for (const e of lastEvents) {
    if (e.EventId === undefined) continue
    if (pursuitEdit.some((p) => matchesName(p.name, e.EventName))) hiddenEventIds.add(e.EventId)
  }
}

async function updateEvents(): Promise<void> {
  try {
    lastEvents = await loadEvents()
    eventById.clear()
    for (const e of lastEvents) if (e.EventId !== undefined) eventById.set(e.EventId, e)
    computeHidden()
    resolveGolden()
    decorateAll()
  } catch (error) {
    if (!enabled) return
    console.warn(LOG, 'не удалось получить события карты', error)
  }
}

async function updateGoldenAndLobbies(): Promise<void> {
  try {
    const doc = await fetchDoc(MATCHMAKING_FRAGMENT)
    const override = goldenOverrideFromUrl()
    if (override) {
      goldenName = override
      goldenStale = false
    } else {
      const golden = parseGolden(doc)
      if (golden.found) {
        // Элемент есть: либо имя буста, либо пусто (буста сейчас нет).
        goldenName = golden.name
        goldenStale = false
      } else {
        // Элемента нет — сайт отдал не тот фрагмент: не сбрасываем прошлое значение.
        goldenStale = true
      }
    }
    lobbies = parseLobbies(doc)
    resolveGolden()
    decorateAll()
  } catch (error) {
    if (!enabled) return
    console.warn(LOG, 'не удалось обновить «золотой заезд»/лобби', error)
    goldenStale = true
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

/** Обновляем вид кнопок классов: включён — цветной, выключен — серый. */
function updateClassButtons(): void {
  const row = document.getElementById('we-classes-row')
  if (!row) return
  for (const img of row.querySelectorAll<HTMLElement>('.we-cls')) {
    img.classList.toggle('we-cls-off', disabledClasses.has(img.dataset.cls ?? ''))
  }
}

function ensurePanels(): HTMLElement | null {
  if (panelsEl && document.documentElement.contains(panelsEl)) return panelsEl
  if (!document.documentElement) return null

  const container = document.createElement('div')
  container.id = PANEL_ID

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

  const lobby = document.createElement('div')
  lobby.id = 'we-lobby'
  lobby.className = 'we-panel'
  const lTitle = document.createElement('div')
  lTitle.className = 'we-lobby-title'
  lTitle.textContent = 'Открытые лобби'
  const lList = document.createElement('div')
  lList.className = 'we-lobby-list'
  lList.id = 'we-lobby-list'
  // Делегирование: строки пересоздаются, а слушатель на контейнере живёт.
  lList.addEventListener('mouseover', (e) => {
    const row = (e.target as HTMLElement | null)?.closest('.we-lobby-name')
    if (row) setFocus(row.textContent)
  })
  lList.addEventListener('mouseout', (e) => {
    const row = (e.target as HTMLElement | null)?.closest('.we-lobby-name')
    if (row && !row.contains(e.relatedTarget as Node | null)) setFocus(null)
  })
  lobby.append(lTitle, lList)

  const classes = document.createElement('div')
  classes.id = 'we-classes'
  classes.className = 'we-panel'
  const cRow = document.createElement('div')
  cRow.className = 'we-classes-row'
  cRow.id = 'we-classes-row'
  for (const item of CLASS_FILTER) {
    const img = document.createElement('img')
    img.className = 'we-cls'
    img.dataset.cls = item.cls
    img.alt = item.cls
    img.title = `Показать/скрыть трассы класса ${item.cls}`
    img.src = item.icon
    img.addEventListener('click', () => {
      if (disabledClasses.has(item.cls)) disabledClasses.delete(item.cls)
      else disabledClasses.add(item.cls)
      writeDisabledClasses()
      updateClassButtons()
      applyHidden()
    })
    cRow.appendChild(img)
  }
  classes.append(cRow)

  container.append(golden, lobby, classes)
  document.documentElement.appendChild(container)
  panelsEl = container
  updateClassButtons()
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

  const text = el.querySelector<HTMLElement>('#we-golden-name')
  if (text) {
    if (!goldenName) text.textContent = '—'
    else if (goldenPursuit) text.textContent = `${goldenName} (TE)`
    else text.textContent = goldenName
    text.style.opacity = goldenStale ? '0.5' : ''
    text.title = goldenStale
      ? 'Нет связи с сайтом — показано последнее известное значение'
      : !goldenName || goldenPursuit || goldenInApi
        ? ''
        : 'Трассы нет в текущих событиях карты (возможно, новая или не в текущей ротации)'
  }

  const icons = el.querySelectorAll<HTMLImageElement>('#we-golden-badge .we-ico')
  setIcon(icons[0] ?? null, goldenClass ? CLASS_ICONS[goldenClass] ?? null : null)
  const modeUrl = goldenPursuit ? GAMEMODE_ICONS.TE : goldenMode ? GAMEMODE_ICONS[goldenMode] ?? null : null
  setIcon(icons[1] ?? null, modeUrl)

  applyPanelState()
}

let lobbySignature = ''

function renderLobbies(): void {
  const el = ensurePanels()
  if (!el) return
  const list = el.querySelector<HTMLElement>('#we-lobby-list')
  if (!list) return

  // Не пересобираем DOM без изменения — не сбиваем наведение/скролл.
  const signature = lobbies.map((r) => `${r.name}|${r.classIcon ?? ''}|${r.modeIcon ?? ''}`).join(';')
  if (signature === lobbySignature && list.childElementCount > 0) return
  lobbySignature = signature
  setFocus(null)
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

    rowEl.append(classImg, modeImg, name)
    list.appendChild(rowEl)
  }
}

// ------------------------------------------------------ режим калибровки

function exportJson(): string {
  return JSON.stringify(
    pursuitEdit.map((p) => ({
      name: p.name,
      km: p.km,
      time: p.time,
      cls: p.cls,
      lat: Number(p.lat.toFixed(1)),
      lng: Number(p.lng.toFixed(1)),
    })),
    null,
    2,
  )
}

function ensureEditPanel(): HTMLElement | null {
  const existing = document.getElementById('we-edit')
  if (existing) return existing
  if (!document.documentElement) return null

  const el = document.createElement('div')
  el.id = 'we-edit'

  const title = document.createElement('h3')
  title.textContent = 'Калибровка погоней'

  const hint = document.createElement('div')
  hint.className = 'we-edit-hint'
  hint.textContent = 'Перетаскивай значки на карте; имена можно править. Затем «Скопировать» или «Скачать».'

  const list = document.createElement('div')
  list.id = 'we-edit-list'

  const btnRow = document.createElement('div')
  btnRow.className = 'we-edit-btns'

  const copyBtn = document.createElement('button')
  copyBtn.textContent = 'Скопировать'
  copyBtn.addEventListener('click', () => {
    void navigator.clipboard
      ?.writeText(exportJson())
      .then(() => {
        copyBtn.textContent = 'Скопировано ✓'
        window.setTimeout(() => (copyBtn.textContent = 'Скопировать'), 1500)
      })
      .catch(() => {
        copyBtn.textContent = 'Ошибка'
        window.setTimeout(() => (copyBtn.textContent = 'Скопировать'), 1500)
      })
  })

  const dlBtn = document.createElement('button')
  dlBtn.textContent = 'Скачать'
  dlBtn.addEventListener('click', () => {
    const blob = new Blob([exportJson()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'pursuits.json'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  })

  btnRow.append(copyBtn, dlBtn)

  const ta = document.createElement('textarea')
  ta.id = 'we-edit-json'
  ta.readOnly = true

  el.append(title, hint, list, btnRow, ta)
  document.documentElement.appendChild(el)
  return el
}

function renderEditPanel(): void {
  if (!editMode) return
  const el = ensureEditPanel()
  if (!el) return

  const list = el.querySelector('#we-edit-list')
  if (list) {
    list.textContent = ''
    pursuitEdit.forEach((p) => {
      const row = document.createElement('div')
      row.className = 'we-edit-row'

      const input = document.createElement('input')
      input.value = p.name
      input.addEventListener('input', () => {
        p.name = input.value
      })

      const code = document.createElement('code')
      code.textContent = `${p.lat.toFixed(1)}, ${p.lng.toFixed(1)}`

      row.append(input, code)
      list.appendChild(row)
    })
  }

  const ta = el.querySelector<HTMLTextAreaElement>('#we-edit-json')
  if (ta) ta.value = exportJson()
}

// ------------------------------------------------ включение/выключение

function setEnabled(value: boolean): void {
  if (value === enabled) return
  enabled = value
  if (enabled) {
    decorateAll()
    ensurePursuitToggle()
    startPolling()
    startResync()
    // Сразу подтягиваем свежие данные после включения.
    void refresh()
  } else {
    // Выключили: останавливаем таймеры, отменяем запросы «в полёте», снимаем подсветку и тумблеры.
    stopPolling()
    stopResync()
    abortAllInFlight()
    clearHighlights()
    removePursuitToggle()
  }
  setPursuitLayerVisible(enabled && pursuitsShown)
  applyHidden()
  applyPanelState()
}

let stateReceived = false

/** Синхронная подсказка состояния из dataset (мост пишет её на document_start). */
function datasetState(): boolean | null {
  const raw = document.documentElement?.dataset?.weEnabled
  if (raw === '1') return true
  if (raw === '0') return false
  return null
}

function listenForState(): void {
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return
    const data = event.data as { source?: string; type?: string; enabled?: boolean } | null
    if (!data || data.source !== MSG_SOURCE) return
    if (data.type === 'state') {
      stateReceived = true
      setEnabled(data.enabled !== false)
    }
  })

  const hint = datasetState()
  if (hint !== null) {
    stateReceived = true
    setEnabled(hint)
  }

  const request = (): void => window.postMessage({ source: MSG_SOURCE, type: 'request' }, '*')
  request()
  // Частые опросы в начале…
  const fast = window.setInterval(() => {
    if (stateReceived) {
      window.clearInterval(fast)
      return
    }
    request()
  }, 500)
  // …и редкий «вечный» повтор, если мост так и не ответил (не застреваем на enabled=true).
  window.setTimeout(() => {
    window.clearInterval(fast)
    if (stateReceived) return
    const slow = window.setInterval(() => {
      request()
      if (stateReceived) window.clearInterval(slow)
    }, 30000)
  }, 15000)
}

// -------------------------------------------------------------------- запуск

/** Панель-подсказка на www-хосте (там фрагмент сайта недоступен из-за CORS). */
function renderWwwHint(): void {
  injectStyle()
  if (!document.documentElement) return
  const el = document.createElement('div')
  el.className = 'we-panel'
  el.style.cssText =
    'position:fixed;left:14px;bottom:14px;z-index:2147483000;max-width:340px;font-family:NFSWSubHeadline,Prototype,Arial,sans-serif;'
  el.innerHTML =
    '★ Золотой заезд часа работает на странице <a href="https://world-evolved.ru/worldmap/" style="color:#7fdcff">world-evolved.ru/worldmap</a>'
  document.documentElement.appendChild(el)
}

let lobbyTimer = 0
let eventsTimer = 0
let resyncTimer = 0

function startPolling(): void {
  if (lobbyTimer || !enabled || document.hidden) return
  lobbyTimer = window.setInterval(() => void updateGoldenAndLobbies(), REFRESH_LOBBY_MS)
  eventsTimer = window.setInterval(() => void updateEvents(), REFRESH_EVENTS_MS)
}

function stopPolling(): void {
  if (lobbyTimer) {
    window.clearInterval(lobbyTimer)
    lobbyTimer = 0
  }
  if (eventsTimer) {
    window.clearInterval(eventsTimer)
    eventsTimer = 0
  }
}

/** Страховочный таймер: панель настроек и слой погоней могли появиться позже. */
function startResync(): void {
  if (resyncTimer || !enabled) return
  resyncTimer = window.setInterval(() => {
    if (!enabled) return
    ensurePursuitToggle()
    setupPursuits()
  }, RESYNC_MS)
}

function stopResync(): void {
  if (resyncTimer) {
    window.clearInterval(resyncTimer)
    resyncTimer = 0
  }
}

async function refresh(): Promise<void> {
  await Promise.all([updateEvents(), updateGoldenAndLobbies()])
}

function init(): void {
  if (location.hostname === 'www.world-evolved.ru') {
    renderWwwHint()
    return
  }
  if (editMode) {
    pursuitsShown = true
    const w = window as unknown as {
      __weGoldenPursuits?: () => string
      __weGoldenMarkers?: () => unknown[]
    }
    w.__weGoldenPursuits = exportJson
    w.__weGoldenMarkers = () => pursuitMarkers.map((x) => x.marker)
  }
  injectStyle()
  listenForState()
  hookLeaflet()
  ensurePanels()
  ensurePursuitToggle()
  if (editMode) renderEditPanel()
  // Диагностика: ?we-debug=1 — посмотреть, какие EventId сейчас подсвечены.
  if (new URLSearchParams(location.search).has('we-debug')) {
    ;(window as unknown as { __weGold?: () => unknown }).__weGold = () =>
      [...allMarkers]
        .filter((m) => m._icon?.classList.contains('we-gold'))
        .map((m) => ({ id: markerEventId(m), title: m._icon?.title ?? '' }))
  }
  applyPanelState()

  // Сайт сам сообщает о конце рендера событий — мгновенно перекрашиваем после смены ротации.
  window.addEventListener('onEventsRendered', () => {
    decorateAll()
    if (enabled) {
      ensurePursuitToggle()
      setupPursuits()
    }
  })

  if (enabled) {
    void refresh()
    startPolling()
    startResync()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopPolling()
    } else if (enabled) {
      startPolling()
      void refresh()
    }
  })
}

init()

export {}
