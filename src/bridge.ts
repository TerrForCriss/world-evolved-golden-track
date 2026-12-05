/**
 * Мост между расширением и MAIN-миром страницы карты.
 *
 * Content script в изолированном мире: имеет доступ к chrome.* API.
 * Читает состояние включено/выключено из chrome.storage и передаёт его
 * page-скрипту через window.postMessage, а также отвечает на запросы состояния.
 *
 * (MAIN-мир страницы не может обращаться к chrome.* напрямую.)
 */
const ENABLED_KEY = 'enabled'
const MSG_SOURCE = 'we-golden'

async function isEnabled(): Promise<boolean> {
  const stored = await chrome.storage.local.get(ENABLED_KEY)
  return stored[ENABLED_KEY] !== false
}

function postState(value: boolean): void {
  window.postMessage({ source: MSG_SOURCE, type: 'state', enabled: value }, location.origin)
}

function applyState(value: boolean): void {
  // Синхронная «подсказка» для MAIN-мира: он читает её без почтового обмена.
  try {
    if (document.documentElement) document.documentElement.dataset.weEnabled = value ? '1' : '0'
  } catch {
    /* ignore */
  }
  postState(value)
}

// Отправляем текущее состояние сразу при загрузке.
void (async () => {
  applyState(await isEnabled())
})()

// Реагируем на переключение значка на панели расширений.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ENABLED_KEY in changes) {
    applyState(changes[ENABLED_KEY].newValue !== false)
  }
})

// Отвечаем на явный запрос состояния от page-скрипта.
window.addEventListener('message', (event) => {
  if (event.origin !== location.origin) return
  const data = event.data as { source?: string; type?: string } | null
  if (data && data.source === MSG_SOURCE && data.type === 'request') {
    void (async () => postState(await isEnabled()))()
  }
})

export {}
