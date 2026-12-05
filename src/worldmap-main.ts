/**
 * «Золотой заезд часа»
 *
 * Content script в MAIN-мире страницы карты мира world-evolved.ru.
 *
 *  1) подсвечивает трассу «Золотого заезда часа»;
 *  2) плашка золотого заезда (класс + тип + имя);
 *  3) живой список открытых лобби;
 *  4) свои значки «погонь» (Team Escape) на карте + переключатель «ПОГОНИ» в настройках;
 *  5) наведение на имя трассы — значок увеличивается и «дышит».
 *
 * Состояние включено/выключено приходит из расширения (фон + мост) через window.postMessage.
 */

import { PURSUIT_ICON } from './pursuit-icon'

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

// Значки со страницы «Поиск гонок».
const MM_IMG = 'https://world-evolved.ru/templates/statistics/images/'
const GAMEMODE_ICONS: Record<string, string> = {
  SPRINT: `${MM_IMG}gamemode/SPRINT.png`,
  CIRCUIT: `${MM_IMG}gamemode/CIRCUIT.png`,
  DRAG: `${MM_IMG}gamemode/DRAG.png`,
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

interface Pursuit {
  name: string
  km: number
  time: string
  cls: string
  lat: number
  lng: number
}

// Трассы погонь (Team Escape) — координаты откалиброваны вручную на карте.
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

// Режим калибровки: ?we-edit=1 — значки погонь можно перетаскивать и править имена.
function editModeFromUrl(): boolean {
  try {
    return new URLSearchParams(location.search).has('we-edit') || location.hash.includes('we-edit')
  } catch {
    return false
  }
}
let editMode = editModeFromUrl()
// Рабочая копия для калибровки (её экспортируем).
const pursuitEdit: Pursuit[] = PURSUITS.map((p) => ({ ...p }))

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
  getLatLng(): LatLng
  setZIndexOffset(offset: number): void
  bindTooltip?(content: string, options?: unknown): LeafletMarker
  setTooltipContent?(content: string): LeafletMarker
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
let targets: LatLng[] = []

let lastEvents: WeEvent[] = []
let lobbies: LobbyRow[] = []
// Координаты значков сайта, которые нужно скрыть (дубли погонь, показанные как гонки).
let hiddenCoords: LatLng[] = []

let leafletMap: LeafletMapLike | null = null
let focusedMarker: LeafletMarker | null = null
let pursuitLayer: LeafletLayerGroup | null = null
let pursuitLayerOnMap = false
let pursuitsShown = true
const pursuitMarkers: Array<{ p: Pursuit; marker: LeafletMarker }> = []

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
/* Гоночные трассы: значок перекрашивается из голубого в золотой (форма исходная). */
.leaflet-marker-icon.event-marker.we-gold:not(.we-pursuit) > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.08);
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
.leaflet-marker-icon.event-marker.we-gold.we-focus > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.16)
    drop-shadow(0 0 8px rgba(255, 190, 0, .95));
}

/* Окно погони использует классы сайта (.map-ui__popup-event) — задаём только позицию. */
#we-pursuit-popup { position: fixed; z-index: 2147483002; }
#we-pursuit-popup::before,
#we-pursuit-popup::after { display: none !important; }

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
/* «Дышащие» углы убраны. */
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
  } else if (el.classList.contains('we-gold') && !el.classList.contains('we-pursuit')) {
    el.classList.remove('we-gold')
    try {
      marker.setZIndexOffset(0)
    } catch {
      /* ignore */
    }
  }
}

function decorateAll(): void {
  for (const marker of allMarkers) decorate(marker)
  applyHidden()
  updatePursuitGold()
}

/** Скрываем значки сайта там, где мы показываем свою погоню (совпало имя). */
function applyHidden(): void {
  for (const marker of allMarkers) {
    const el = marker._icon
    if (!el || el.classList.contains('we-pursuit')) continue
    let ll: LatLng
    try {
      ll = marker.getLatLng()
    } catch {
      continue
    }
    const hide = enabled && hiddenCoords.some((h) => sameCoords(h, ll))
    el.style.display = hide ? 'none' : ''
  }
}

function clearHighlights(): void {
  for (const marker of allMarkers) {
    marker._icon?.classList.remove('we-gold')
    marker._icon?.classList.remove('we-focus')
    try {
      marker.setZIndexOffset(0)
    } catch {
      /* ignore */
    }
  }
  if (focusedMarker) {
    try {
      focusedMarker.setZIndexOffset(0)
    } catch {
      /* ignore */
    }
    focusedMarker = null
  }
}

/** Подсвечиваем значок трассы/погони на карте (при наведении на имя). */
function setFocus(name: string | null): void {
  for (const marker of allMarkers) marker._icon?.classList.remove('we-focus')
  if (focusedMarker) {
    try {
      focusedMarker.setZIndexOffset(0)
    } catch {
      /* ignore */
    }
    focusedMarker = null
  }
  if (!name) return

  const clean = name.replace(/\s*\(TR\)\s*$/i, '').trim()

  // Сначала погоня (её имя приоритетнее дубликата-гонки в API).
  let marker: LeafletMarker | undefined = pursuitMarkers.find((x) => matchesName(x.p.name, clean))?.marker

  if (!marker) {
    const event = lastEvents.find((e) => matchesName(e.EventName, clean))
    if (event) {
      const ll = { lat: event.PosY, lng: event.PosX }
      marker = allMarkers.find((m) => {
        try {
          return !!m._icon && m._icon.style.display !== 'none' && sameCoords(m.getLatLng(), ll)
        } catch {
          return false
        }
      })
    }
  }

  if (!marker || !marker._icon) return
  marker._icon.classList.add('we-focus')
  focusedMarker = marker
  try {
    marker.setZIndexOffset(20000)
  } catch {
    /* ignore */
  }
}

// ------------------------------------------------------------- значки погонь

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

let pursPopup: HTMLElement | null = null

/** Окно погони: используем классы сайта, поэтому вид совпадает с поп-апом трассы. */
function ensurePursPopup(): HTMLElement | null {
  if (pursPopup && document.documentElement.contains(pursPopup)) return pursPopup
  if (!document.documentElement) return null
  const el = document.createElement('div')
  el.id = 'we-pursuit-popup'
  el.className = 'map-ui__popup-event popup-event'
  el.style.border = '1px solid rgb(38, 206, 213)'
  el.style.boxShadow = 'rgba(93, 185, 198, .2) 1px 1px 2px 0, rgba(93, 185, 198, .3) -1px -1px 2px 0'
  el.style.fontSize = '12.8px'
  el.style.fontFamily = 'NFSWSubHeadline, Prototype, Arial'
  el.style.padding = '8px 10px 5px'
  el.style.width = 'auto'
  el.style.height = 'auto'
  el.style.display = 'none'
  document.documentElement.appendChild(el)
  pursPopup = el
  return el
}

function showPursPopup(p: Pursuit, marker: LeafletMarker): void {
  const el = ensurePursPopup()
  if (!el) return
  el.innerHTML = popupHtml(p)
  const icon = marker._icon
  if (icon) {
    const r = icon.getBoundingClientRect()
    // Верхний левый угол окна — у правого верхнего края значка.
    el.style.left = `${Math.round(r.right + 6)}px`
    el.style.top = `${Math.round(r.top - 6)}px`
  }
  el.style.display = 'block'
}

function hidePursPopup(): void {
  if (pursPopup) pursPopup.style.display = 'none'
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
    marker.on?.('mouseover', () => {
      marker._icon?.classList.add('event-marker-active')
      showPursPopup(p, marker)
    })
    marker.on?.('mouseout', () => {
      marker._icon?.classList.remove('event-marker-active')
      hidePursPopup()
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
      allMarkers.push(marker)
      queueMicrotask(() => {
        if (!leafletMap && marker._map) leafletMap = marker._map
        decorate(marker)
        applyHidden()
        if (enabled) {
          ensurePursuitToggle()
          setupPursuits()
        }
      })
      return marker
    }) as LeafletGlobal['marker']

    L.__weHooked = true
    console.log(LOG, 'перехват маркеров карты установлен')
    decorateAll()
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

/** Пересчитываем состояние золотого заезда из имени и загруженных событий карты. */
function resolveGolden(): void {
  if (!goldenName) {
    targets = []
    goldenClass = null
    goldenMode = null
    goldenPursuit = null
    return
  }

  // Сначала проверяем, погоня ли это (по нашему списку TE) — это важнее дубликата в API,
  // потому что сайт иногда показывает погоню как обычную гонку (например, Montezumas Check-In).
  const pursuit = PURSUITS.find((p) => matchesName(p.name, goldenName)) ?? null
  if (pursuit) {
    goldenPursuit = pursuit
    targets = []
    goldenClass = pursuit.cls
    goldenMode = 'TE'
    return
  }

  goldenPursuit = null
  const matched = lastEvents.filter((e) => matchesName(e.EventName, goldenName))
  targets = matched.map((e) => ({ lat: e.PosY, lng: e.PosX }))
  goldenClass = matched.length ? matched[0].CarClass ?? null : null
  goldenMode = matched.length ? matched[0].EventMode ?? null : null
}

/** Ищем на карте события, которые на самом деле погони (совпали имена) — их значки сайта скрываем. */
function computeHidden(): void {
  hiddenCoords = []
  for (const e of lastEvents) {
    if (PURSUITS.some((p) => matchesName(p.name, e.EventName))) {
      hiddenCoords.push({ lat: e.PosY, lng: e.PosX })
    }
  }
}

async function updateEvents(): Promise<void> {
  try {
    lastEvents = await fetchEvents()
    computeHidden()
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
    else if (goldenPursuit) text.textContent = `${goldenName} (TE)`
    else text.textContent = goldenName
  }

  const icons = el.querySelectorAll<HTMLImageElement>('#we-golden-badge .we-ico')
  setIcon(icons[0] ?? null, goldenClass ? CLASS_ICONS[goldenClass] ?? null : null)
  const modeUrl = goldenPursuit ? GAMEMODE_ICONS.TE : goldenMode ? GAMEMODE_ICONS[goldenMode] ?? null : null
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
  title.textContent = 'Калибровка погонь'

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
  } else {
    clearHighlights()
    removePursuitToggle()
  }
  setPursuitLayerVisible(enabled && pursuitsShown)
  applyHidden()
  applyPanelState()
}

let stateReceived = false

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
  // Спрашиваем состояние, пока мост не ответит (он мог ещё не встать на document_start).
  const request = (): void => window.postMessage({ source: MSG_SOURCE, type: 'request' }, '*')
  request()
  const timer = window.setInterval(() => {
    if (stateReceived) {
      window.clearInterval(timer)
      return
    }
    request()
  }, 500)
  window.setTimeout(() => window.clearInterval(timer), 15000)
}

// -------------------------------------------------------------------- запуск

function init(): void {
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
  applyPanelState()

  void (async () => {
    await Promise.all([updateEvents(), updateGoldenAndLobbies()])
  })()
  window.setInterval(() => void updateEvents(), REFRESH_EVENTS_MS)
  window.setInterval(() => void updateGoldenAndLobbies(), REFRESH_LOBBY_MS)
  // Панель настроек карты и карта могут появиться позже — добиваем настройку.
  window.setInterval(() => {
    if (enabled) ensurePursuitToggle()
    setupPursuits()
  }, 1000)
}

init()

export {}
