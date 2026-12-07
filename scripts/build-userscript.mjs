// Собирает userscript-версию (world-evolved-golden-track.user.js) из уже собранного движка.
// Движок (dist/src/worldmap-main.js) — самодостаточный IIFE в page-контексте; добавляем
// только шапку userscript и «мост» состояния (localStorage + кнопка вкл/выкл + postMessage).
// Запуск: npm run build && npm run userscript
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const enginePath = resolve(root, 'dist/src/worldmap-main.js')
const outPath = resolve(root, 'world-evolved-golden-track.user.js')

if (!existsSync(enginePath)) {
  console.error('Не найден dist/src/worldmap-main.js. Сначала выполни: npm run build')
  process.exit(1)
}

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const engine = readFileSync(enginePath, 'utf8').replace(/\/\/# sourceMappingURL=.*$/m, '').trim()
// Отпечаток движка — по нему smoke проверяет, что userscript собран из текущего dist.
const engineHash = createHash('sha256').update(engine).digest('hex')
const rawBase = 'https://raw.githubusercontent.com/TerrForCriss/world-evolved-golden-track/main'

// Значок кнопки вкл/выкл (голубой символ питания с дымкой) — берём из design/.
const iconPath = resolve(root, 'design/btn-power-blue.png')
if (!existsSync(iconPath)) {
  console.error('Не найден design/btn-power-blue.png (значок кнопки).')
  process.exit(1)
}
const BTN_ICON = 'data:image/png;base64,' + readFileSync(iconPath).toString('base64')

const bridge = `/* --- Мост состояния и кнопка включения/выключения (userscript) --- */
(function () {
  var KEY = 'we-golden-enabled';
  var MSG = 'we-golden';
  var ICON = '${BTN_ICON}';
  function read() { try { return localStorage.getItem(KEY) !== 'false'; } catch (e) { return true; } }
  function post(v) { try { window.postMessage({ source: MSG, type: 'state', enabled: v }, location.origin); } catch (e) {} }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin) return;
    var d = e.data;
    if (d && d.source === MSG && d.type === 'request') post(read());
  });
  function paint(v) {
    var b = document.getElementById('we-us-toggle');
    if (!b) return;
    b.title = v ? 'Золотой заезд часа — включено (нажмите, чтобы выключить)' : 'Золотой заезд часа — выключено (нажмите, чтобы включить)';
    b.style.opacity = v ? '1' : '.45';
    b.setAttribute('aria-pressed', v ? 'true' : 'false');
  }
  function set(v) { try { localStorage.setItem(KEY, v ? 'true' : 'false'); } catch (e) {} post(v); paint(v); }
  function makeButton() {
    if (location.hostname === 'www.world-evolved.ru' || document.getElementById('we-us-toggle')) return;
    var b = document.createElement('button');
    b.id = 'we-us-toggle';
    b.type = 'button';
    b.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483000;cursor:pointer;'
      + 'width:34px;height:34px;display:flex;align-items:center;justify-content:center;padding:0;'
      + 'background-image:radial-gradient(at 100% 0%, rgba(48,70,82,.5), rgba(60,100,100,.7), rgba(48,70,82,.5));'
      + 'border:1px solid rgb(38,206,213);border-radius:8px;box-shadow:rgb(0,0,0) 0 0 10px 0;';
    b.innerHTML = '<img src="' + ICON + '" width="24" height="24" alt="" style="display:block">';
    b.addEventListener('click', function () { set(!read()); });
    (document.body || document.documentElement).appendChild(b);
    // Для старых браузеров: как только появится body — переносим кнопку туда.
    if (!document.body) document.addEventListener('DOMContentLoaded', function () {
      var x = document.getElementById('we-us-toggle');
      if (x && document.body && x.parentNode !== document.body) document.body.appendChild(x);
    }, { once: true });
    paint(read());
  }
  window.__weSetEnabled = set;
  if (document.documentElement) makeButton();
  else document.addEventListener('DOMContentLoaded', makeButton, { once: true });
  post(read());
})();
`

const header = `// ==UserScript==
// @name         Золотой заезд часа
// @namespace    https://github.com/TerrForCriss/world-evolved-golden-track
// @version      ${pkg.version}
// @description  Подсвечивает золотым трассу «Золотого заезда часа» на карте мира world-evolved.ru, значки погоней и список открытых лобби.
// @author       TerrForCriss
// @match        https://world-evolved.ru/worldmap*
// @match        https://www.world-evolved.ru/worldmap*
// @run-at       document-start
// @grant        none
// @updateURL    ${rawBase}/world-evolved-golden-track.user.js
// @downloadURL  ${rawBase}/world-evolved-golden-track.user.js
// @supportURL   https://github.com/TerrForCriss/world-evolved-golden-track
// ==/UserScript==
`

const out = `${header}// we-build: version=${pkg.version} engine-sha256=${engineHash}\n${bridge}\n${engine}\n`
writeFileSync(outPath, out, 'utf8')
// Копия для отладочного загрузчика (tools/dev-userscript) — чтобы расширение-загрузчик всегда было свежим.
const devCopy = resolve(root, 'tools/dev-userscript/us.js')
if (existsSync(dirname(devCopy))) writeFileSync(devCopy, out, 'utf8')
// Контрольная сумма всегда пересчитывается вместе с userscript — не остаётся устаревшей.
const outHash = createHash('sha256').update(out, 'utf8').digest('hex')
const shaPath = resolve(root, 'world-evolved-golden-track.user.js.sha256')
writeFileSync(shaPath, `${outHash}  world-evolved-golden-track.user.js\n`, 'utf8')
console.log(`✓ ${outPath} (${Buffer.byteLength(out)} байт, версия ${pkg.version})`)
console.log(`✓ ${shaPath} (sha256 ${outHash})`)
