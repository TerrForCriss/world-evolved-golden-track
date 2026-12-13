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
import { PURSUIT_TE_ICON } from './pursuit-te-icon'
import { RACES_STATS } from './races-stats'

const MATCHMAKING_FRAGMENT = 'https://world-evolved.ru/stats/matchmaking/?raw=y'
const WORLDMAP_API = 'https://core.world-evolved.ru:9000/WorldMap'
const REFRESH_EVENTS_MS = 5 * 60 * 1000
// Список открытых лобби меняется часто — обновляем его каждые 10 секунд.
const LOBBY_REFRESH_MS = 10 * 1000
// «Золотой заезд» проверяем редко — каждые полчаса по часам (в HH:00:01 и HH:30:01),
// привязано к времени суток, а не к моменту запуска.
const GOLDEN_PERIOD_MS = 30 * 60 * 1000
const GOLDEN_TICK_OFFSET_MS = 1000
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

interface ManualRace {
  id: number
  name: string
  mode: string
  cls: string
  lat: number
  lng: number
}

// Трассы, которых нет в событиях карты сайта, но они есть в базе трасс (id = id трассы).
// Позицию задаём вручную в режиме ?we-edit=1 (перетащить значок) — она сохраняется в localStorage.
const MANUAL_RACES: ManualRace[] = [
  { id: 339, name: 'Lincoln Circuit', mode: 'CIRCUIT', cls: 'ALL', lat: 443.3, lng: 5347.5 },
]
const MANUAL_KEY = 'we-manual-races'
const manualEdit: ManualRace[] = MANUAL_RACES.map((r) => ({ ...r }))

function readManualPositions(): void {
  try {
    const raw = localStorage.getItem(MANUAL_KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as Record<string, { lat?: number; lng?: number }>
    for (const r of manualEdit) {
      const p = saved[String(r.id)]
      if (p && typeof p.lat === 'number' && typeof p.lng === 'number') {
        r.lat = p.lat
        r.lng = p.lng
      }
    }
  } catch {
    /* ignore */
  }
}

function saveManualPositions(): void {
  try {
    const out: Record<string, { lat: number; lng: number }> = {}
    for (const r of manualEdit) out[String(r.id)] = { lat: Number(r.lat.toFixed(1)), lng: Number(r.lng.toFixed(1)) }
    localStorage.setItem(MANUAL_KEY, JSON.stringify(out))
  } catch {
    /* ignore */
  }
}
readManualPositions()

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
  setView(latlng: LatLng, zoom?: number, options?: unknown): unknown
  getZoom(): number
  setMaxBounds?(bounds: unknown): void
  options?: { maxBoundsViscosity?: number; maxBounds?: unknown }
}

interface LeafletLayerGroup {
  addLayer(layer: unknown): unknown
}

interface LeafletMarker {
  _icon?: HTMLElement | null
  _map?: LeafletMapLike
  options?: { EventId?: number }
  getLatLng(): LatLng
  bindTooltip?(content: string | HTMLElement, options?: unknown): LeafletMarker
  openTooltip?(): void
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

// Ручные трассы (значок на карте + статистика из базы по id).
let manualLayer: LeafletLayerGroup | null = null
let manualLayerOnMap = false
let manualSaveTimer = 0
const manualMarkers: Array<{ r: ManualRace; marker: LeafletMarker }> = []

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
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.08)
    drop-shadow(0 0 6px rgba(255, 190, 0, .9));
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
/* «Дыхание» значков: одно и то же для всех типов — среднее между прежним «золотым»
   (медленным и слабым) и «наведением» (быстрым и сильным). Анимируем свойство scale,
   чтобы базовый размер (у золотого +25% через transform) не сбивался. */
@keyframes we-breathe {
  0%, 100% { scale: 1; }
  50%      { scale: 1.2; }
}
.leaflet-marker-icon.event-marker.we-focus { z-index: 100002 !important; }
.leaflet-marker-icon.event-marker.we-focus > span,
.leaflet-marker-icon.event-marker.we-gold:not(.we-pursuit) > span,
.leaflet-marker-icon.event-marker.we-pursuit-gold > span {
  transform-origin: center center;
  animation: we-breathe 1.8s ease-in-out infinite;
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
/* Золотой заезд крупнее остальных на 25% (базовый размер через transform; дыхание — через scale). */
.leaflet-marker-icon.event-marker.we-gold:not(.we-pursuit) > span,
.leaflet-marker-icon.event-marker.we-pursuit-gold > span {
  transform-origin: center center;
  transform: scale(1.25);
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

/* Ручные трассы (которых нет в событиях карты сайта): значок как у обычной гонки. */
.leaflet-marker-icon.event-marker.we-manual { z-index: 100001 !important; }
.leaflet-tooltip.we-manual-tip { white-space: normal; width: 236px; }
.we-manual-details { display: none; margin-top: 6px; }
.we-manual-body.we-manual-open .we-manual-details { display: block; }
.we-manual-footer { display: flex; align-items: center; gap: 6px; margin-top: 5px; }
.we-manual-toggle {
  background: none; border: 0; color: #ddd; font: inherit; font-size: 20px; line-height: 12px;
  padding: 0 8px 6px 0; cursor: pointer;
}
.we-manual-toggle:hover { color: #ffd54a; }
.we-manual-stats {
  display: block; box-sizing: content-box; width: 110px; height: 14px; font-size: 11px; color: #ddd;
  text-decoration: none; text-align: center; line-height: 14px; padding: 1px 5px 0; margin-left: auto;
  background: linear-gradient(to top, rgba(146, 148, 148, .2), rgba(10, 5, 0, .7) 30%, rgba(146, 148, 148, .6));
  border: 1px solid rgba(70, 70, 70, .5); border-radius: 6px; cursor: pointer;
}
.we-manual-stats:hover { filter: brightness(1.3); }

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
/* «HIDE ALL» — небольшой текст в конце ряда классов: выключает все включённые классы. */
#we-classes .we-hide-all {
  align-self: center; cursor: pointer; font-size: 10px; letter-spacing: .07em;
  color: #9fd8e0; text-transform: uppercase; white-space: nowrap; user-select: none;
  padding: 0 2px; transition: color .12s;
}
#we-classes .we-hide-all:hover { color: #ffd54a; text-decoration: underline; }
#we-classes .we-hide-all.we-hide-all-active { color: #ffd54a; }

/* Поиск гонок: строка рядом с кнопкой вкл/выкл (внизу справа), список выпадает вверх. */
#we-search {
  position: fixed; right: 56px; bottom: 14px; z-index: 2147483000;
  width: 200px; display: flex; flex-direction: column; align-items: stretch;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif;
}
#we-search .we-search-list {
  margin-bottom: 6px; max-height: 42vh; overflow-y: auto; padding: 4px 0;
  background-image: radial-gradient(at 100% 0%, rgba(48, 70, 82, .5), rgba(60, 100, 100, .7), rgba(48, 70, 82, .5));
  border-radius: 5px;
  box-shadow: rgb(68, 68, 68) 0 0 1px 0, rgba(60, 130, 120, .6) 0 0 1px 0 inset, rgb(0, 0, 0) 0 0 10px 0;
}
#we-search .we-search-list[hidden] { display: none; }
#we-search .we-search-item {
  padding: 4px 10px; font-size: 11px; letter-spacing: .03em; text-transform: uppercase; color: #f9fafb;
  cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
#we-search .we-search-item:hover,
#we-search .we-search-item.is-active { background: rgba(127, 220, 255, .18); color: #ffd54a; }
#we-search .we-search-empty { padding: 4px 10px; font-size: 11px; color: #94a3b8; }
#we-search .we-search-input {
  box-sizing: border-box; width: 100%; padding: 6px 9px; font: inherit; font-size: 12px;
  color: #f9fafb; background: rgba(10, 14, 20, .85);
  border: 1px solid rgb(38, 206, 213); border-radius: 6px; box-shadow: rgb(0, 0, 0) 0 0 10px 0; outline: none;
}
#we-search .we-search-input::placeholder { color: #94a3b8; }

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

/* ---- Дополнение к поп-апу трассы сайта: блок «ПОДРОБНЕЕ» ---- */
.map-ui__popup-event.we-pp .map-ui__popup-event__leaderboard_list { display: none !important; }
.map-ui__popup-event.we-pp-open { height: auto !important; }
.we-pp-details { display: none; margin-top: 4px; margin-bottom: 9px; }
.map-ui__popup-event.we-pp-open .we-pp-details { display: block; }
.we-pp-classes {
  display: flex; justify-content: space-around; gap: 2px; padding: 4px 2px; margin: 2px 0 4px;
  background: rgba(10, 25, 30, .9); border: 1px solid rgba(38, 106, 173, .2); border-radius: 2px;
}
.we-pp-cls { border: 1px solid transparent; width: 22px; height: 21px; border-radius: 3px; padding: 0; background: none; cursor: pointer; }
.we-pp-cls img { display: block; width: 21px; height: 21px; pointer-events: none; }
.we-pp-cls:hover { filter: drop-shadow(black 0 0 4px) brightness(70%); }
.we-pp-cls.we-on { filter: drop-shadow(black 0 0 4px); border: 1px solid rgba(245, 210, 25, .8); box-shadow: rgba(245, 210, 25, .8) 0 0 5px, rgb(245, 210, 25) 0 0 5px inset; }
.we-pp-row { display: flex; align-items: center; gap: 7px; font-size: 16px; line-height: 1.25; }
.we-pp-ico { width: 20px; text-align: center; flex: 0 0 auto; }
.we-pp-cup { color: #f5d219; text-shadow: rgba(245, 210, 25, .5) 0 0 4px; }
.we-pp-sigma { color: #f5d219; font-weight: 700; }
.we-pp-time { color: rgb(76, 178, 255); letter-spacing: .3px; }
.we-pp-popular { color: #f5d219; margin-top: 5px; letter-spacing: .5px; text-transform: uppercase; }
.we-pp-car { display: block; overflow: hidden; white-space: nowrap; color: #e6e6e6; font-style: italic; letter-spacing: .3px; text-transform: uppercase; }
.we-pp-car .we-marquee-content { display: inline-block; white-space: nowrap; will-change: transform; }
.we-pp-car.is-scrolling .we-marquee-content { animation: we-pursuit-marquee 8s linear 1s infinite; }
.we-pp-car .we-marquee-item { display: inline-block; white-space: nowrap; padding-right: 44px; }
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
  // Значки погоней класс-фильтром не трогаем: их видимостью управляет только кнопка «TE»
  // (включение/выключение слоя погоней). Иначе после «HIDE ALL» погони не вернуть.
  syncManualVisibility()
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

/** Находим маркер трассы/погони по имени (для подсветки и центрирования). */
function findMarkerByName(name: string | null): LeafletMarker | null {
  if (!name) return null
  const clean = name.replace(/\s*\(TR\)\s*$/i, '').trim()
  // Сначала погоня (её имя приоритетнее дубликата-гонки в API).
  const pursuit = pursuitMarkers.find((x) => matchesName(x.p.name, clean))?.marker
  if (pursuit) return pursuit
  // Ручная трасса (если сайт её не отдаёт).
  const manual = manualMarkers.find((x) => matchesName(x.r.name, clean))?.marker
  if (manual && manual._icon && manual._icon.style.display !== 'none') return manual
  const event = lastEvents.find((e) => matchesName(e.EventName, clean))
  if (event && event.EventId !== undefined) {
    for (const m of allMarkers) {
      if (markerEventId(m) === event.EventId && m._icon && m._icon.style.display !== 'none') return m
    }
  }
  return null
}

/** Подсвечиваем значок трассы/погони на карте (при наведении на имя). */
function setFocus(name: string | null): void {
  for (const marker of allMarkers) marker._icon?.classList.remove('we-focus')
  const marker = findMarkerByName(name)
  if (marker?._icon) marker._icon.classList.add('we-focus')
}

/** Центрируем карту на маркере, увеличиваем масштаб примерно в 1,5 раза и показываем
 *  выделение (кружок) и поп-ап — как при наведении/клике мышью. */
function centerOnMarker(marker: LeafletMarker | null): void {
  if (!marker || !leafletMap) return
  try {
    const ll = marker.getLatLng()
    const zoom = leafletMap.getZoom() + Math.log2(1.5)
    leafletMap.setView(ll, zoom, { animate: true })

    const el = marker._icon
    el?.classList.add('event-marker-active')
    const own = !!el && (el.classList.contains('we-pursuit') || el.classList.contains('we-manual'))
    if (own) {
      marker.openTooltip?.()
    } else {
      // Маркер сайта: «клик» открывает его поп-ап (наш блок статистики подхватится автоматически).
      ;(marker as unknown as { fire?: (type: string, data?: unknown, propagate?: boolean) => void }).fire?.('click', {}, true)
    }
  } catch {
    /* ignore */
  }
}

/** Ограничение панорамирования: оставляем, но расширяем исходные границы примерно в 1,5 раза,
 *  чтобы крайние поп-апы (напр. Rockport Turnpike) помещались на экране. */
const BOUNDS_EXPAND = 1.5
// Расширенные на 50% границы сайта [[-2664,50],[4475,11200]] — запасной вариант, если не удалось
// прочитать исходные границы с карты Leaflet.
const BOUNDS_FALLBACK: [[number, number], [number, number]] = [
  [-4448.75, -2737.5],
  [6259.75, 13987.5],
]
let boundsExpanded = false

function relaxMapBounds(): void {
  if (!leafletMap || boundsExpanded) return
  try {
    const w = window as unknown as {
      L?: { latLngBounds?: (a: unknown, b?: unknown) => unknown }
    }
    const orig = leafletMap.options?.maxBounds as
      | { getSouthWest?: () => LatLng; getNorthEast?: () => LatLng }
      | undefined
    const sw = orig?.getSouthWest?.()
    const ne = orig?.getNorthEast?.()
    if (w.L?.latLngBounds && sw && ne) {
      const dLat = ((ne.lat - sw.lat) * (BOUNDS_EXPAND - 1)) / 2
      const dLng = ((ne.lng - sw.lng) * (BOUNDS_EXPAND - 1)) / 2
      const expanded = w.L.latLngBounds(
        [sw.lat - dLat, sw.lng - dLng],
        [ne.lat + dLat, ne.lng + dLng],
      )
      leafletMap.setMaxBounds?.(expanded)
    } else {
      leafletMap.setMaxBounds?.(BOUNDS_FALLBACK)
    }
    boundsExpanded = true
  } catch {
    /* ignore */
  }
}

// Авто-смена ротации отключена: оставляем ротацию, выбранную на сайте (переключаем вручную).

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
  // Сбрасываем возможное устаревшее скрытие значков погоней (напр. после «HIDE ALL»).
  if (visible) {
    for (const { marker } of pursuitMarkers) {
      if (marker._icon && marker._icon.style.display === 'none') marker._icon.style.display = ''
    }
  }
}

// ------------------------------------------------------ ручные трассы (калибровка)

/** Значок режима гонки: берём реальный файл сайта с уже отрисованного маркера. */
function mapModeIcon(mode: string): string {
  const want = mode.toUpperCase()
  for (const sp of document.querySelectorAll<HTMLElement>('.leaflet-marker-icon.event-marker > span')) {
    const m = /url\(["']?([^"')]+)["']?\)/i.exec(getComputedStyle(sp).backgroundImage || '')
    if (!m) continue
    const url = m[1]
    const upper = url.toUpperCase()
    if (upper.includes('/' + want + '-') || upper.includes('/' + want + '.')) return url
  }
  const known: Record<string, string> = {
    CIRCUIT: 'https://world-evolved.ru/worldmap/assets/CIRCUIT-78a8dc78.png',
  }
  return known[want] ?? GAMEMODE_ICONS[mode] ?? ''
}

/** Блок статистики для ручной трассы (классы + лучшее/среднее + популярные машины). */
function buildManualDetails(
  data: Record<string, [string | null, string | null, number[]]>,
  classes: string[],
): HTMLElement {
  const box = document.createElement('div')
  box.className = 'we-manual-details'

  const rowCls = document.createElement('div')
  rowCls.className = 'we-pp-classes'
  const buttons = new Map<string, HTMLElement>()

  const bestRow = document.createElement('div')
  bestRow.className = 'we-pp-row'
  const bestIco = document.createElement('span')
  bestIco.className = 'we-pp-ico we-pp-cup'
  bestIco.textContent = '\u{1F3C6}'
  const bestVal = document.createElement('span')
  bestVal.className = 'we-pp-time'
  bestRow.append(bestIco, bestVal)

  const avgRow = document.createElement('div')
  avgRow.className = 'we-pp-row'
  const avgIco = document.createElement('span')
  avgIco.className = 'we-pp-ico we-pp-sigma'
  avgIco.textContent = '\u03A3'
  const avgVal = document.createElement('span')
  avgVal.className = 'we-pp-time'
  avgRow.append(avgIco, avgVal)

  const popTitle = document.createElement('div')
  popTitle.className = 'we-pp-popular'
  popTitle.textContent = 'POPULAR CARS:'
  const carsBox = document.createElement('div')
  carsBox.className = 'we-pp-cars'

  box.append(rowCls, bestRow, avgRow, popTitle, carsBox)

  function show(cls: string): void {
    for (const [c, b] of buttons) b.classList.toggle('we-on', c === cls)
    const st = data[cls] ?? [null, null, []]
    bestVal.textContent = st[0] ?? '\u2014'
    avgVal.textContent = st[1] ?? '\u2014'
    carsBox.textContent = ''
    for (const idx of st[2].slice(0, 3)) {
      const carName = RACES_STATS.cars[idx]
      if (!carName) continue
      const el = document.createElement('div')
      el.className = 'we-pp-car'
      el.textContent = carName
      carsBox.appendChild(el)
    }
    window.requestAnimationFrame(() => {
      for (const el of carsBox.querySelectorAll<HTMLElement>('.we-pp-car')) setupCarMarquee(el)
    })
  }

  for (const c of classes) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'we-pp-cls'
    b.title = c
    const img = document.createElement('img')
    img.src = CLASS_ICONS[c]
    img.alt = c
    img.width = 21
    b.appendChild(img)
    b.addEventListener('click', () => show(c))
    buttons.set(c, b)
    rowCls.appendChild(b)
  }

  show(classes[0])
  return box
}

/** Окно ручной трассы: свёрнутый вид (как у сайта) + «...» и ссылка «Статистика». */
function manualPopup(r: ManualRace): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'we-manual-body'

  const head = document.createElement('div')
  head.className = 'map-ui__popup-event__header'
  const classImg = document.createElement('img')
  classImg.className = 'map-ui__popup-event__header-car-class-icon'
  classImg.src = CLASS_ICONS[r.cls] ?? CLASS_ICONS.ALL ?? ''
  classImg.width = 24
  classImg.alt = ''
  const marque = document.createElement('div')
  marque.className = 'map-ui__popup-event__header_marque'
  const nameEl = document.createElement('span')
  nameEl.className = 'map-ui__popup-event__header_marque-name'
  nameEl.textContent = r.name
  marque.appendChild(nameEl)
  head.append(classImg, marque)

  const info = document.createElement('div')
  info.className = 'map-ui__popup-event__info'
  info.style.marginBottom = '0'
  const infoImg = document.createElement('img')
  infoImg.className = 'map-ui__popup-event__info-event-img'
  infoImg.src = `https://world-evolved.ru/content/tracks/${r.id}.png`
  infoImg.height = 100
  infoImg.width = 100
  infoImg.alt = ''
  infoImg.addEventListener('error', () => {
    infoImg.style.display = 'none'
  })
  const infoText = document.createElement('div')
  infoText.className = 'map-ui__popup-event__info_text'
  infoText.style.marginLeft = 'auto'
  const modeEl = document.createElement('div')
  modeEl.textContent = r.mode === 'CIRCUIT' ? 'КРУГОВАЯ' : r.mode
  infoText.appendChild(modeEl)
  info.append(infoImg, infoText)

  const statsHref = (cls: string): string =>
    `https://world-evolved.ru/stats/races/${r.id}?c=${encodeURIComponent(cls)}`

  const stats = document.createElement('a')
  stats.className = 'we-manual-stats'
  stats.textContent = 'СТАТИСТИКА'
  stats.target = '_blank'
  stats.rel = 'noopener'
  stats.href = statsHref('ALL')
  stats.addEventListener('click', (e) => e.stopPropagation())

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'we-manual-toggle'
  toggle.textContent = '...'
  toggle.title = 'Показать/скрыть подробности'

  const footer = document.createElement('div')
  footer.className = 'we-manual-footer'
  footer.append(toggle, stats)

  let details: HTMLElement | null = null
  const data = RACES_STATS.tracks[String(r.id)]
  if (data) {
    const ordered = ['X', 'S', 'A', 'B', 'C', 'D', 'E'].filter((c) => data[c] && CLASS_ICONS[c])
    if (ordered.length) {
      details = buildManualDetails(data, ordered)
      // Ссылка «Статистика» ведёт на страницу трассы с выбранным классом.
      const initBtn = details.querySelector<HTMLElement>('.we-pp-cls.we-on')
      stats.href = statsHref(initBtn?.title || ordered[0])
      details.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('.we-pp-cls')
        if (btn?.title) stats.href = statsHref(btn.title)
      })
    }
  }

  toggle.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    wrap.classList.toggle('we-manual-open')
    if (wrap.classList.contains('we-manual-open') && details) {
      window.requestAnimationFrame(() => {
        for (const el of details!.querySelectorAll<HTMLElement>('.we-pp-car')) setupCarMarquee(el)
      })
    }
  })

  wrap.append(head, info)
  if (details) wrap.append(details)
  wrap.append(footer)
  return wrap
}

function setManualLayerVisible(visible: boolean): void {
  if (!manualLayer || !leafletMap) return
  if (visible && !manualLayerOnMap) {
    try {
      leafletMap.addLayer(manualLayer)
      manualLayerOnMap = true
    } catch {
      /* ignore */
    }
  } else if (!visible && manualLayerOnMap) {
    try {
      leafletMap.removeLayer(manualLayer)
      manualLayerOnMap = false
    } catch {
      /* ignore */
    }
  }
}

/** Прячем ручной значок, если сайт уже показывает такую трассу (чтобы не дублировать). */
function syncManualVisibility(): void {
  for (const { r, marker } of manualMarkers) {
    const el = marker._icon
    if (!el) continue
    const dup = !editMode && lastEvents.some((e) => matchesName(e.EventName, r.name))
    const clsOff = disabledClasses.has(r.cls)
    const next = dup || clsOff ? 'none' : ''
    if (el.style.display !== next) el.style.display = next
  }
}

/** Создаём слой ручных трасс (один раз, когда карта готова). */
function setupManualRaces(): void {
  const w = window as unknown as { L?: LeafletGlobal }
  const L = w.L
  if (!L || !L.divIcon || !L.layerGroup || !leafletMap || manualLayer) return

  const iconUrl = mapModeIcon('CIRCUIT')
  const spanStyle = `width:45px;height:45px;border-radius:50%;display:block;position:relative;background-image:url(${iconUrl});background-repeat:no-repeat;background-size:contain;`
  manualLayer = L.layerGroup()

  for (const r of manualEdit) {
    const marker = L.marker([r.lat, r.lng], {
      icon: L.divIcon({
        className: 'leaflet-marker-icon event-marker we-manual',
        html: `<span style="${spanStyle}"></span>`,
        iconSize: [45, 45],
        iconAnchor: [22.5, 22.5],
      }),
      draggable: true,
      riseOnHover: true,
    })
    const opts = marker.options ?? {}
    opts.EventId = r.id
    marker.options = opts

    marker.bindTooltip?.(manualPopup(r), {
      direction: 'auto',
      offset: [16, -10],
      className: 'we-pursuit-tip we-manual-tip',
      opacity: 1,
      sticky: false,
      interactive: true,
    })
    marker.on?.('mouseover', () => marker._icon?.classList.add('event-marker-active'))
    marker.on?.('mouseout', () => marker._icon?.classList.remove('event-marker-active'))
    marker.on?.('tooltipopen', (e: unknown) => {
      const tip = (e as { tooltip?: { getElement?: () => HTMLElement | undefined } }).tooltip?.getElement?.()
      if (!tip) return
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => {
          setupMarquee(tip)
          for (const el of tip.querySelectorAll<HTMLElement>('.we-pp-car')) setupCarMarquee(el)
        }),
      )
    })
    marker.on?.('drag', () => {
      const ll = marker.getLatLng()
      r.lat = ll.lat
      r.lng = ll.lng
      // Сохраняем с небольшой задержкой после остановки — позиция не потеряется даже без dragend.
      window.clearTimeout(manualSaveTimer)
      manualSaveTimer = window.setTimeout(() => saveManualPositions(), 300)
    })
    marker.on?.('dragend', () => {
      const ll = marker.getLatLng()
      r.lat = ll.lat
      r.lng = ll.lng
      saveManualPositions()
      renderEditPanel()
    })

    manualMarkers.push({ r, marker })
    manualLayer.addLayer(marker)
  }

  setManualLayerVisible(enabled)
  syncManualVisibility()
}

/** Убираем старый тумблер «ПОГОНИ» из панели настроек карты (теперь он в ряду классов). */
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
            setupPursuits()
            setupManualRaces()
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

let eventsInflight: Promise<void> | null = null
async function updateEvents(): Promise<void> {
  if (eventsInflight) return eventsInflight
  eventsInflight = (async () => {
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
    } finally {
      eventsInflight = null
    }
  })()
  return eventsInflight
}

// ------------------------------------ кэш matchmaking в браузере (общий для вкладок)

const MM_CACHE_KEY = 'we-cache-matchmaking'
// Свежее этого — переиспользуем кэш без сети. Заодно дедуплицирует запросы между вкладками:
// первая вкладка, увидевшая устаревший кэш, ходит в сеть и обновляет его; остальные берут готовое.
const MM_CACHE_TTL = LOBBY_REFRESH_MS

interface MmCache {
  t: number
  golden: { found: boolean; name: string | null }
  lobbies: LobbyRow[]
}

let mmInflight: Promise<void> | null = null
let mmFailCount = 0
let mmNextAllowedAt = 0

function readMmCache(): MmCache | null {
  try {
    const raw = localStorage.getItem(MM_CACHE_KEY)
    if (!raw) return null
    const c = JSON.parse(raw) as MmCache
    if (typeof c?.t !== 'number' || !c.golden || !Array.isArray(c.lobbies)) return null
    return c
  } catch {
    return null
  }
}

function writeMmCache(c: MmCache): void {
  try {
    localStorage.setItem(MM_CACHE_KEY, JSON.stringify(c))
  } catch {
    /* ignore */
  }
}

/** Применяем разобранные (или закэшированные) данные золотого/лобби к состоянию и панели. */
function applyGoldenLobbies(
  golden: { found: boolean; name: string | null },
  lobs: LobbyRow[],
  prevGolden: string | null,
): void {
  const override = goldenOverrideFromUrl()
  if (override) {
    goldenName = override
    goldenStale = false
  } else if (golden.found) {
    goldenName = golden.name
    goldenStale = false
  } else {
    // Элемента нет — сайт отдал не тот фрагмент: не сбрасываем прошлое значение.
    goldenStale = true
  }
  lobbies = lobs
  resolveGolden()
  // Перекрашиваем карту только когда золотой реально сменился.
  if (goldenName !== prevGolden) decorateAll()
  renderGolden()
  renderLobbies()
}

/**
 * Обновляем «золотой заезд» и список лобби из фрагмента matchmaking.
 * Оба берутся из одного запроса; результат кэшируется в localStorage (общий для вкладок),
 * поэтому повторные/параллельные опросы и другие вкладки не плодят лишние запросы.
 */
async function updateGoldenAndLobbies(force = false): Promise<void> {
  if (mmInflight) return mmInflight
  const now = Date.now()
  if (!force && now < mmNextAllowedAt) return // backoff после серии ошибок
  const cache = readMmCache()
  if (!force && cache && now - cache.t < MM_CACHE_TTL) {
    applyGoldenLobbies(cache.golden, cache.lobbies, goldenName)
    return
  }
  const prevGolden = goldenName
  mmInflight = (async () => {
    try {
      const doc = await fetchDoc(MATCHMAKING_FRAGMENT)
      const g = parseGolden(doc)
      const lobs = parseLobbies(doc)
      writeMmCache({ t: Date.now(), golden: g, lobbies: lobs })
      mmFailCount = 0
      mmNextAllowedAt = 0
      applyGoldenLobbies(g, lobs, prevGolden)
    } catch (error) {
      if (!enabled) return
      mmFailCount += 1
      mmNextAllowedAt = Date.now() + Math.min(60000, LOBBY_REFRESH_MS * 2 ** mmFailCount)
      console.warn(LOG, 'не удалось обновить «золотой заезд»/лобби', error)
      goldenStale = true
      renderGolden()
      renderLobbies()
    } finally {
      mmInflight = null
    }
  })()
  return mmInflight
}

// ------------------------------------ поп-ап трассы сайта: блок подробностей

let popRaf = 0
let popResizeObs: ResizeObserver | null = null

/** Убираем наши дополнения из поп-апа (при выключении). */
function cleanupPopup(): void {
  popResizeObs?.disconnect()
  popResizeObs = null
  const pop = document.querySelector<HTMLElement>('.map-ui__popup-event')
  if (pop) {
    pop.classList.remove('we-pp', 'we-pp-open')
    pop.querySelector('.we-pp-details')?.remove()
    delete pop.dataset.weName
  }
}

/** Дополняем поп-ап сайта блоком подробностей (данные встроены из базы трасс). */
function enhancePopup(): void {
  if (!enabled) return
  const pop = document.querySelector<HTMLElement>('.map-ui__popup-event')
  if (!pop || !document.documentElement.contains(pop)) return
  const nameEl = pop.querySelector('.map-ui__popup-event__header_marque-name')
  const name = nameEl?.textContent?.trim() ?? ''
  if (!name) return
  if (pop.dataset.weName === name && pop.querySelector('.we-pp-details')) return

  pop.dataset.weName = name
  pop.classList.remove('we-pp', 'we-pp-open')
  pop.querySelector('.we-pp-details')?.remove()

  const img = pop.querySelector<HTMLImageElement>('.map-ui__popup-event__info-event-img')
  const trackId = /\/content\/tracks\/(\d+)\.png/.exec(img?.getAttribute('src') ?? '')?.[1]
  const data = trackId ? RACES_STATS.tracks[trackId] : null
  if (!data) return
  const classes = Object.keys(data).filter((c) => CLASS_ICONS[c])
  if (!classes.length) return

  pop.classList.add('we-pp')
  buildPopupDetails(pop, data, classes)
}

function buildPopupDetails(
  pop: HTMLElement,
  data: Record<string, [string | null, string | null, number[]]>,
  classes: string[],
): void {
  const details = document.createElement('div')
  details.className = 'we-pp-details'

  const rowCls = document.createElement('div')
  rowCls.className = 'we-pp-classes'
  const buttons = new Map<string, HTMLElement>()
  for (const c of classes) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'we-pp-cls'
    b.title = c
    const img = document.createElement('img')
    img.src = CLASS_ICONS[c]
    img.alt = c
    img.width = 21
    b.appendChild(img)
    b.addEventListener('click', () => show(c))
    buttons.set(c, b)
    rowCls.appendChild(b)
  }

  const bestRow = document.createElement('div')
  bestRow.className = 'we-pp-row'
  const bestIco = document.createElement('span')
  bestIco.className = 'we-pp-ico we-pp-cup'
  bestIco.textContent = '\u{1F3C6}'
  const bestVal = document.createElement('span')
  bestVal.className = 'we-pp-time'
  bestRow.append(bestIco, bestVal)

  const avgRow = document.createElement('div')
  avgRow.className = 'we-pp-row'
  const avgIco = document.createElement('span')
  avgIco.className = 'we-pp-ico we-pp-sigma'
  avgIco.textContent = '\u03A3'
  const avgVal = document.createElement('span')
  avgVal.className = 'we-pp-time'
  avgRow.append(avgIco, avgVal)

  const popTitle = document.createElement('div')
  popTitle.className = 'we-pp-popular'
  popTitle.textContent = 'POPULAR CARS:'
  const carsBox = document.createElement('div')
  carsBox.className = 'we-pp-cars'

  details.append(rowCls, bestRow, avgRow, popTitle, carsBox)
  const control = pop.querySelector('.map-ui__popup-event__control-leaderboard')
  if (control) pop.insertBefore(details, control)
  else pop.appendChild(details)

  function show(cls: string): void {
    for (const [c, b] of buttons) b.classList.toggle('we-on', c === cls)
    const st = data[cls] ?? [null, null, []]
    bestVal.textContent = st[0] ?? '\u2014'
    avgVal.textContent = st[1] ?? '\u2014'
    carsBox.textContent = ''
    for (const idx of st[2].slice(0, 3)) {
      const carName = RACES_STATS.cars[idx]
      if (!carName) continue
      const el = document.createElement('div')
      el.className = 'we-pp-car'
      el.textContent = carName
      carsBox.appendChild(el)
    }
    window.requestAnimationFrame(() => {
      for (const el of carsBox.querySelectorAll<HTMLElement>('.we-pp-car')) setupCarMarquee(el)
    })
  }

  // Бегущая строка машин: пересобираем, когда блок подробностей реально виден
  // (в свёрнутом виде ширина = 0, поэтому раньше строку не получалось измерить).
  const refreshCarMarquees = (): void => {
    window.requestAnimationFrame(() => {
      for (const el of carsBox.querySelectorAll<HTMLElement>('.we-pp-car')) setupCarMarquee(el)
    })
  }

  // Как только блок стал видимым (раскрытие поп-апа), ширина появляется — настраиваем строку.
  if (typeof ResizeObserver !== 'undefined') {
    popResizeObs?.disconnect()
    popResizeObs = new ResizeObserver(() => {
      if (carsBox.clientWidth > 0) refreshCarMarquees()
    })
    popResizeObs.observe(carsBox)
  }

  // Разворачивание/сворачивание — по оригинальной кнопке «...».
  pop.querySelector('label[for="toggle-leaderboard-block"]')?.addEventListener('click', () => {
    pop.classList.toggle('we-pp-open')
    if (pop.classList.contains('we-pp-open')) refreshCarMarquees()
  })

  // стартовый класс: из значка класса в шапке поп-апа, иначе первый доступный
  const headIcon = pop.querySelector<HTMLImageElement>('.map-ui__popup-event__header-car-class-icon')
  const hc = /\/([A-Za-z]+)-[0-9a-f]+\.png/.exec(headIcon?.getAttribute('src') ?? '')?.[1]?.toUpperCase() ?? null
  show(hc && data[hc] ? hc : classes[0])
}

/** Бегущая строка названия машины (старт через 1 с), если не помещается. */
function setupCarMarquee(el: HTMLElement): void {
  const text = el.dataset.text ?? el.textContent ?? ''
  el.dataset.text = text
  if (el.querySelector('.we-marquee-content')) {
    el.textContent = text
    el.classList.remove('is-scrolling')
  }
  if (el.scrollWidth <= el.clientWidth + 1) return
  el.textContent = ''
  const content = document.createElement('span')
  content.className = 'we-marquee-content'
  for (let i = 0; i < 2; i++) {
    const item = document.createElement('span')
    item.className = 'we-marquee-item'
    item.textContent = text
    content.appendChild(item)
  }
  el.appendChild(content)
  const item = content.firstElementChild
  const w = item instanceof HTMLElement ? item.scrollWidth : el.scrollWidth
  content.style.animationDuration = `${Math.max(4, w / 45)}s`
  el.classList.add('is-scrolling')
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
    // Значок погоней отражает их видимость, а не класс машины.
    if (img.classList.contains('we-cls-pursuit')) {
      img.classList.toggle('we-cls-off', !pursuitsShown)
      continue
    }
    img.classList.toggle('we-cls-off', disabledClasses.has(img.dataset.cls ?? ''))
  }
  // Подсвечиваем «HIDE ALL», когда скрыты все классы (повторный клик вернёт всё обратно).
  const hideAll = row.querySelector<HTMLElement>('.we-hide-all')
  if (hideAll) {
    const allOff = CLASS_FILTER.every((i) => disabledClasses.has(i.cls)) && !pursuitsShown
    hideAll.classList.toggle('we-hide-all-active', allOff)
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
  gText.addEventListener('click', () => centerOnMarker(findMarkerByName(goldenName)))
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
  // Клик по трассе лобби — центрируем карту на ней (с лёгким приближением).
  lList.addEventListener('click', (e) => {
    const row = (e.target as HTMLElement | null)?.closest('.we-lobby-name')
    if (row) centerOnMarker(findMarkerByName(row.textContent))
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
  // Значок погоней: переключатель видимости трасс Team Escape прямо в ряду классов.
  const pImg = document.createElement('img')
  pImg.className = 'we-cls we-cls-pursuit'
  pImg.dataset.cls = '__pursuits'
  pImg.alt = 'ПОГОНИ'
  pImg.title = 'Показать/скрыть трассы погоней'
  pImg.src = PURSUIT_TE_ICON
  pImg.addEventListener('click', () => {
    pursuitsShown = !pursuitsShown
    setPursuitLayerVisible(enabled && pursuitsShown)
    updateClassButtons()
  })
  cRow.appendChild(pImg)

  // «HIDE ALL»: выключает все кнопки классов; повторное нажатие включает все обратно.
  const hideAll = document.createElement('span')
  hideAll.className = 'we-hide-all'
  hideAll.id = 'we-hide-all'
  hideAll.textContent = 'HIDE ALL'
  hideAll.title = 'Скрыть/показать трассы всех классов'
  hideAll.addEventListener('click', () => {
    const allOff =
      CLASS_FILTER.every((i) => disabledClasses.has(i.cls)) && !pursuitsShown
    for (const item of CLASS_FILTER) {
      if (allOff) disabledClasses.delete(item.cls)
      else disabledClasses.add(item.cls)
    }
    // HIDE ALL прячет и погони (значок TE тоже гаснет); повторный клик возвращает всё.
    pursuitsShown = allOff
    writeDisabledClasses()
    setPursuitLayerVisible(enabled && pursuitsShown)
    updateClassButtons()
    applyHidden()
  })
  cRow.appendChild(hideAll)

  classes.append(cRow)

  container.append(golden, lobby, classes)
  document.documentElement.appendChild(container)
  panelsEl = container
  updateClassButtons()
  return container
}

function applyPanelState(): void {
  const el = ensurePanels()
  if (el) el.style.display = enabled ? 'flex' : 'none'
  const search = ensureSearch()
  if (search) search.style.display = enabled ? 'flex' : 'none'
}

// ------------------------------------------------------------------ поиск гонок

const SEARCH_ID = 'we-search'
let searchEl: HTMLElement | null = null
let searchListEl: HTMLElement | null = null
let searchInputEl: HTMLInputElement | null = null
let searchIndex = -1
let searchItems: string[] = []

/** Имена трасс/погоней, которые сейчас реально есть на карте (по ним можно центрироваться). */
function onMapNames(): string[] {
  const names = new Set<string>()
  for (const marker of allMarkers) {
    const el = marker._icon
    if (!el || el.style.display === 'none' || el.classList.contains('we-pursuit')) continue
    const id = markerEventId(marker)
    const ev = id !== undefined ? eventById.get(id) : undefined
    if (ev?.EventName) names.add(ev.EventName)
  }
  for (const { p, marker } of pursuitMarkers) {
    const el = marker._icon
    if (el && el.style.display !== 'none') names.add(p.name)
  }
  for (const { r, marker } of manualMarkers) {
    const el = marker._icon
    if (el && el.style.display !== 'none') names.add(r.name)
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'ru'))
}

function highlightSearch(): void {
  if (!searchListEl) return
  const nodes = searchListEl.querySelectorAll<HTMLElement>('.we-search-item')
  nodes.forEach((n, i) => n.classList.toggle('is-active', i === searchIndex))
  nodes[searchIndex]?.scrollIntoView({ block: 'nearest' })
}

function hideSearchList(): void {
  if (searchListEl) searchListEl.hidden = true
  searchIndex = -1
}

function selectSearch(name: string): void {
  if (searchInputEl) searchInputEl.value = name
  hideSearchList()
  // Центрируем карту на найденной трассе (с лёгким приближением).
  centerOnMarker(findMarkerByName(name))
}

/** Фильтруем список по первым символам (совпадение с начала названия). */
function renderSearchList(query: string): void {
  if (!searchListEl) return
  const q = query.trim().toUpperCase()
  const all = onMapNames()
  searchItems = q ? all.filter((n) => n.toUpperCase().startsWith(q)) : all

  searchListEl.textContent = ''
  if (!searchItems.length) {
    searchIndex = -1
    const empty = document.createElement('div')
    empty.className = 'we-search-empty'
    empty.textContent = 'Ничего не найдено'
    searchListEl.appendChild(empty)
  } else {
    searchIndex = 0
    searchItems.forEach((name, i) => {
      const item = document.createElement('div')
      item.className = 'we-search-item' + (i === 0 ? ' is-active' : '')
      item.textContent = name
      item.title = name
      // mousedown, чтобы выбрать до потери фокуса полем ввода.
      item.addEventListener('mousedown', (e) => {
        e.preventDefault()
        selectSearch(name)
      })
      searchListEl!.appendChild(item)
    })
  }
  searchListEl.hidden = false
}

/** Создаём строку поиска рядом с кнопкой вкл/выкл (один раз). */
function ensureSearch(): HTMLElement | null {
  if (searchEl && document.documentElement.contains(searchEl)) return searchEl
  if (!document.documentElement) return null

  const wrap = document.createElement('div')
  wrap.id = SEARCH_ID

  const list = document.createElement('div')
  list.className = 'we-search-list'
  list.hidden = true

  const input = document.createElement('input')
  input.type = 'text'
  input.className = 'we-search-input'
  input.placeholder = 'Поиск гонки…'
  input.autocomplete = 'off'
  input.spellcheck = false

  input.addEventListener('focus', () => renderSearchList(input.value))
  input.addEventListener('input', () => renderSearchList(input.value))
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (searchItems.length) {
        searchIndex = (searchIndex + 1) % searchItems.length
        highlightSearch()
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (searchItems.length) {
        searchIndex = (searchIndex - 1 + searchItems.length) % searchItems.length
        highlightSearch()
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const name = searchItems[searchIndex] ?? searchItems[0]
      if (name) selectSearch(name)
    } else if (e.key === 'Escape') {
      hideSearchList()
      input.blur()
    }
  })

  wrap.append(list, input)
  document.documentElement.appendChild(wrap)

  // Клик вне поиска — прячем список.
  document.addEventListener('mousedown', (e) => {
    if (!wrap.contains(e.target as Node)) hideSearchList()
  })

  searchEl = wrap
  searchListEl = list
  searchInputEl = input
  return wrap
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

    // Ручные трассы: позиция сохраняется автоматически при перетаскивании значка.
    if (manualEdit.length) {
      const sep = document.createElement('div')
      sep.className = 'we-edit-hint'
      sep.textContent = 'Ручные трассы (перетащи значок на карте — позиция сохранится):'
      list.appendChild(sep)

      manualEdit.forEach((r) => {
        const row = document.createElement('div')
        row.className = 'we-edit-row'

        const label = document.createElement('input')
        label.value = `${r.name} #${r.id}`
        label.readOnly = true

        const code = document.createElement('code')
        code.textContent = `${r.lat.toFixed(1)}, ${r.lng.toFixed(1)}`

        row.append(label, code)
        list.appendChild(row)
      })
    }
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
    updateClassButtons()
    setupManualRaces()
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
    cleanupPopup()
  }
  setPursuitLayerVisible(enabled && pursuitsShown)
  setManualLayerVisible(enabled)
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
let lobbyPollTimer = 0
let eventsTimer = 0
let resyncTimer = 0

/** Сколько миллисекунд до ближайшей проверки «золотого заезда» (HH:00:01 или HH:30:01 по местному времени). */
function goldenTickDelay(from: number): number {
  const period = GOLDEN_PERIOD_MS
  let target = Math.floor(from / period) * period + GOLDEN_TICK_OFFSET_MS
  if (target <= from) target += period
  return target - from
}

/** Планируем следующую проверку «золотого заезда»/лобби точно на границе получаса (с задержкой 1 с). */
function scheduleGolden(): void {
  if (!enabled) return
  window.clearTimeout(lobbyTimer)
  const delay = goldenTickDelay(Date.now())
  lobbyTimer = window.setTimeout(() => {
    lobbyTimer = 0
    if (!enabled) return
    if (!document.hidden) void updateGoldenAndLobbies()
    scheduleGolden()
  }, delay)
}

function startPolling(): void {
  if (!enabled || document.hidden) return
  if (!lobbyTimer) scheduleGolden()
  // Частый опрос фрагмента: обновляет и лобби, и «золотой заезд» (он из того же ответа),
  // поэтому золотой больше не отстаёт до получаса. Получасовой таймер остаётся страховкой.
  if (!lobbyPollTimer) {
    lobbyPollTimer = window.setInterval(() => {
      if (!enabled || document.hidden) return
      void updateGoldenAndLobbies()
    }, LOBBY_REFRESH_MS)
  }
  if (!eventsTimer) eventsTimer = window.setInterval(() => void updateEvents(), REFRESH_EVENTS_MS)
}

function stopPolling(): void {
  if (lobbyTimer) {
    window.clearTimeout(lobbyTimer)
    lobbyTimer = 0
  }
  if (lobbyPollTimer) {
    window.clearInterval(lobbyPollTimer)
    lobbyPollTimer = 0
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
    removePursuitToggle()
    setupPursuits()
    setupManualRaces()
    enhancePopup()
    relaxMapBounds()
  }, RESYNC_MS)
}

function stopResync(): void {
  if (resyncTimer) {
    window.clearInterval(resyncTimer)
    resyncTimer = 0
  }
}

async function refresh(): Promise<void> {
  // Мгновенная отрисовка из общего кэша (если есть), затем обновление при устаревании.
  const cache = readMmCache()
  if (cache) applyGoldenLobbies(cache.golden, cache.lobbies, goldenName)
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
  ensureSearch()
  removePursuitToggle()
  if (editMode) renderEditPanel()
  // Диагностика: ?we-debug=1 — посмотреть, какие EventId сейчас подсвечены.
  if (new URLSearchParams(location.search).has('we-debug')) {
    ;(window as unknown as { __weGold?: () => unknown }).__weGold = () =>
      [...allMarkers]
        .filter((m) => m._icon?.classList.contains('we-gold'))
        .map((m) => ({ id: markerEventId(m), title: m._icon?.title ?? '' }))
    const dbg = window as unknown as {
      __weMap?: () => unknown
      __weRot?: () => string | null
    }
    dbg.__weMap = () => {
      if (!leafletMap) return null
      const mb = (leafletMap as unknown as { getMaxBounds?: () => unknown }).getMaxBounds?.()
      const opt = leafletMap.options as { maxBounds?: unknown; maxBoundsViscosity?: number } | undefined
      const ub = opt?.maxBounds as
        | { getSouthWest?: () => LatLng; getNorthEast?: () => LatLng }
        | undefined
      return {
        zoom: leafletMap.getZoom(),
        maxBounds: mb ?? null,
        center: (leafletMap as unknown as { getCenter?: () => unknown }).getCenter?.() ?? null,
        boundsCorners:
          ub?.getSouthWest && ub?.getNorthEast
            ? { sw: ub.getSouthWest(), ne: ub.getNorthEast() }
            : null,
        dbg: {
          hasSetMaxBounds: typeof leafletMap.setMaxBounds,
          viscosity: opt?.maxBoundsViscosity,
          optBoundsType: typeof opt?.maxBounds,
          hasLBounds: !!(window as unknown as { L?: { latLngBounds?: unknown } }).L?.latLngBounds,
          expanded: boundsExpanded,
        },
      }
    }
    dbg.__weRot = () => localStorage.getItem('Rotation')
    ;(window as unknown as { __weMarkers?: () => unknown[] }).__weMarkers = () => [...allMarkers]
    ;(window as unknown as { __weGoldenTimer?: () => unknown }).__weGoldenTimer = () => {
      const now = Date.now()
      const delay = goldenTickDelay(now)
      return {
        now: new Date(now).toLocaleTimeString(),
        next: new Date(now + delay).toLocaleTimeString(),
        delayMs: delay,
        scheduled: lobbyTimer !== 0,
      }
    }
  }
  applyPanelState()

  // Следим за поп-апом трассы сайта и дополняем его блоком «ПОДРОБНЕЕ».
  // Наблюдаем весь документ, но реагируем только на изменения, связанные с поп-апом,
  // чтобы не просыпаться на каждое изменение DOM карты.
  window.requestAnimationFrame(() => enhancePopup())
  whenDomReady(() => {
    const touchesPopup = (n: Node | null): boolean => {
      if (!n || n.nodeType !== 1) return false
      const el = n as Element
      return (
        el.classList.contains('map-ui__popup-event') ||
        !!el.querySelector('.map-ui__popup-event')
      )
    }
    const relevantPopupMutation = (m: MutationRecord): boolean => {
      const t = m.target
      if (t && t.nodeType === 1 && (t as Element).closest?.('.map-ui__popup-event')) return true
      return Array.from(m.addedNodes).some(touchesPopup) || Array.from(m.removedNodes).some(touchesPopup)
    }
    const popObserver = new MutationObserver((mutations) => {
      if (!mutations.some(relevantPopupMutation)) return
      if (popRaf) return
      popRaf = window.requestAnimationFrame(() => {
        popRaf = 0
        enhancePopup()
      })
    })
    popObserver.observe(document.documentElement, { childList: true, subtree: true })
  })

  // Сайт сам сообщает о конце рендера событий — мгновенно перекрашиваем после смены ротации.
  window.addEventListener('onEventsRendered', () => {
    decorateAll()
    if (enabled) {
      removePursuitToggle()
      setupPursuits()
      setupManualRaces()
      setManualLayerVisible(enabled)
      relaxMapBounds()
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
  // Другие вкладки обновили общий кэш matchmaking — применяем сразу, без своего запроса.
  window.addEventListener('storage', (e) => {
    if (e.key !== MM_CACHE_KEY || !e.newValue || !enabled) return
    const c = readMmCache()
    if (c) applyGoldenLobbies(c.golden, c.lobbies, goldenName)
  })
}

// Защита от двойного запуска (например, расширение + userscript в одном окне).
const engineWindow = window as unknown as { __weEngineLoaded?: boolean }
if (!engineWindow.__weEngineLoaded) {
  engineWindow.__weEngineLoaded = true
  init()
}

export {}
