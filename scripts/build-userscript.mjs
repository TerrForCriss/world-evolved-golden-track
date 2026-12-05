// Собирает userscript-версию (world-evolved-golden-track.user.js) из уже собранного движка.
// Движок (dist/src/worldmap-main.js) — самодостаточный IIFE в page-контексте; добавляем
// только шапку userscript и «мост» состояния (localStorage + кнопка вкл/выкл + postMessage).
// Запуск: npm run build && npm run userscript
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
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
const rawBase = 'https://raw.githubusercontent.com/TerrForCriss/world-evolved-golden-track/main'

const bridge = `/* --- Мост состояния и кнопка включения/выключения (userscript) --- */
(function () {
  var KEY = 'we-golden-enabled';
  var MSG = 'we-golden';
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
    b.textContent = v ? '\\u2605 \\u0417\\u0417\\u0427: \\u0432\\u043a\\u043b' : '\\u2605 \\u0417\\u0417\\u0427: \\u0432\\u044b\\u043a\\u043b';
    b.title = v ? '\\u041d\\u0430\\u0436\\u043c\\u0438\\u0442\\u0435, \\u0447\\u0442\\u043e\\u0431\\u044b \\u0432\\u044b\\u043a\\u043b\\u044e\\u0447\\u0438\\u0442\\u044c' : '\\u041d\\u0430\\u0436\\u043c\\u0438\\u0442\\u0435, \\u0447\\u0442\\u043e\\u0431\\u044b \\u0432\\u043a\\u043b\\u044e\\u0447\\u0438\\u0442\\u044c';
    b.style.opacity = v ? '1' : '.75';
  }
  function set(v) { try { localStorage.setItem(KEY, v ? 'true' : 'false'); } catch (e) {} post(v); paint(v); }
  function makeButton() {
    if (location.hostname === 'www.world-evolved.ru' || document.getElementById('we-us-toggle')) return;
    var b = document.createElement('button');
    b.id = 'we-us-toggle';
    b.type = 'button';
    b.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483000;cursor:pointer;'
      + 'font-family:NFSWSubHeadline,Prototype,Arial,sans-serif;font-size:12px;letter-spacing:.04em;color:#f9fafb;'
      + 'background-image:radial-gradient(at 100% 0%, rgba(48,70,82,.5), rgba(60,100,100,.7), rgba(48,70,82,.5));'
      + 'border:1px solid rgb(38,206,213);border-radius:5px;padding:6px 10px;box-shadow:rgb(0,0,0) 0 0 10px 0;white-space:nowrap;';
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

const out = `${header}\n${bridge}\n${engine}\n`
writeFileSync(outPath, out, 'utf8')
console.log(`✓ ${outPath} (${Buffer.byteLength(out)} байт, версия ${pkg.version})`)
