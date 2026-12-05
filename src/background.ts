/**
 * Фоновый service worker.
 * Переключает расширение включено/выключено по клику на его значок
 * и поддерживает значок и подсказку в актуальном состоянии.
 */
const ENABLED_KEY = 'enabled'

const ICONS_ON = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' }
const ICONS_OFF = { 16: 'icons/off-16.png', 32: 'icons/off-32.png', 48: 'icons/off-48.png', 128: 'icons/off-128.png' }

async function isEnabled(): Promise<boolean> {
  const stored = await chrome.storage.local.get(ENABLED_KEY)
  return stored[ENABLED_KEY] !== false
}

async function updateIcon(value: boolean): Promise<void> {
  try {
    // Включено — цветной (золотой) значок, выключено — серый.
    await chrome.action.setIcon({ path: value ? ICONS_ON : ICONS_OFF })
    await chrome.action.setBadgeText({ text: '' })
    await chrome.action.setTitle({
      title: value
        ? 'Золотой заезд часа — включено (нажмите, чтобы выключить)'
        : 'Золотой заезд часа — выключено (нажмите, чтобы включить)',
    })
  } catch {
    /* ignore */
  }
}

async function ensureDefault(): Promise<void> {
  const stored = await chrome.storage.local.get(ENABLED_KEY)
  if (stored[ENABLED_KEY] === undefined) {
    await chrome.storage.local.set({ [ENABLED_KEY]: true })
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    await ensureDefault()
    await updateIcon(await isEnabled())
  })()
})

chrome.runtime.onStartup.addListener(() => {
  void (async () => updateIcon(await isEnabled()))()
})

// Клик по значку на панели расширений — переключить включено/выключено.
// Цепочкой промисов защищаемся от быстрых двойных нажатий (гонка read-modify-write).
let toggleChain: Promise<void> = Promise.resolve()

chrome.action.onClicked.addListener(() => {
  toggleChain = toggleChain.then(async () => {
    const next = !(await isEnabled())
    await chrome.storage.local.set({ [ENABLED_KEY]: next })
    await updateIcon(next)
  })
})

// При старте service worker'а привести значок в порядок.
void (async () => updateIcon(await isEnabled()))()

export {}
